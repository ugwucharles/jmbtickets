import crypto from "crypto";
import {
  BookingStatus,
  EventStatus,
  IndividualTicket,
  ScanResult,
  TicketStatus,
  UserRole,
} from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from "@/lib/api/api-error";
import {
  decodeTicketQRPayload,
  TrustedKeyRegistryOptions,
  verifyTicketQRPayloadServerSide,
} from "@/lib/crypto/ticket-signer";
import { buildTicketQrPayload } from "./ticket-issuance-service";

export interface ScannerActor {
  id: string;
  role: UserRole;
  organizerProfile?: {
    id: string;
    isSuspended?: boolean;
    suspendedReason?: string | null;
  } | null;
}

export interface VerifyAndCheckInInput {
  eventId?: string;
  qrPayload?: string;
  ticketNumber?: string;
  deviceId?: string;
  location?: string;
  notes?: string;
}

export interface ScanCheckInSuccess {
  valid: true;
  outcome: "SUCCESS";
  message: string;
  scanId: string;
  ticket: {
    id: string;
    ticketNumber: string;
    status: TicketStatus;
    checkedInAt: string;
    attendeeName: string | null;
    attendeeEmail: string | null;
    tierName: string;
    bookingReference: string;
    eventTitle: string;
  };
}

type ScannedTicketRecord = IndividualTicket & {
  ticketType: { id: string; name: string };
  event: { id: string; title: string; organizerId?: string; status?: EventStatus };
  booking: {
    id: string;
    bookingReference: string;
    status: BookingStatus;
    requiresManualReview?: boolean;
  };
};

export const LEGACY_QR_REGEX = /^([A-Za-z0-9_-]+)__([A-Za-z0-9_-]+)$/;

export class TicketScanService {
  /**
   * Lists events the authenticated scanner actor is permitted to check in tickets for.
   */
  static async listScannableEvents(actor: ScannerActor) {
    if (actor.role === UserRole.CUSTOMER) {
      throw new ForbiddenError(
        "Unauthorized scanner: Customer accounts cannot access ticket scanning.",
        "UNAUTHORIZED_SCANNER"
      );
    }

    const baseSelect = {
      id: true,
      title: true,
      slug: true,
      startsAt: true,
      endsAt: true,
      venue: true,
      city: true,
      status: true,
      organizerId: true,
      organizer: {
        select: { id: true, organizationName: true },
      },
      _count: {
        select: {
          tickets: true,
          scans: true,
        },
      },
    } as const;

    if (actor.role === UserRole.SUPER_ADMIN || actor.role === UserRole.ADMIN) {
      return prisma.event.findMany({
        where: {
          status: { in: [EventStatus.PUBLISHED, EventStatus.COMPLETED] },
        },
        orderBy: { startsAt: "asc" },
        select: baseSelect,
      });
    }

    if (actor.role === UserRole.ORGANIZER) {
      if (!actor.organizerProfile?.id) {
        return [];
      }
      const orgProfile = await prisma.organizerProfile.findUnique({
        where: { id: actor.organizerProfile.id },
        select: { isSuspended: true, suspendedReason: true },
      });
      if (orgProfile?.isSuspended) {
        throw new ForbiddenError(
          orgProfile.suspendedReason
            ? `Organizer account is suspended: ${orgProfile.suspendedReason}`
            : "Your organizer account is suspended and cannot access scanner event listings.",
          "ORGANIZER_SUSPENDED"
        );
      }
      return prisma.event.findMany({
        where: {
          organizerId: actor.organizerProfile.id,
          status: {
            in: [EventStatus.PUBLISHED, EventStatus.COMPLETED, EventStatus.DRAFT],
          },
        },
        orderBy: { startsAt: "asc" },
        select: baseSelect,
      });
    }

    if (actor.role === UserRole.STAFF_SCANNER) {
      const assignments = await prisma.staffAssignment.findMany({
        where: {
          userId: actor.id,
          isActive: true,
        },
        select: {
          organizerId: true,
          eventId: true,
        },
      });

      if (assignments.length === 0) {
        return [];
      }

      const globalOrganizerIds = assignments
        .filter((a) => !a.eventId)
        .map((a) => a.organizerId);
      const specificEventIds = assignments
        .filter((a) => Boolean(a.eventId))
        .map((a) => a.eventId as string);

      return prisma.event.findMany({
        where: {
          status: { in: [EventStatus.PUBLISHED, EventStatus.COMPLETED] },
          OR: [
            ...(globalOrganizerIds.length > 0
              ? [{ organizerId: { in: globalOrganizerIds } }]
              : []),
            ...(specificEventIds.length > 0
              ? [{ id: { in: specificEventIds } }]
              : []),
          ],
        },
        orderBy: { startsAt: "asc" },
        select: baseSelect,
      });
    }

    throw new ForbiddenError(
      "Unauthorized scanner role.",
      "UNAUTHORIZED_SCANNER"
    );
  }

  /**
   * Lists recent scan history for a specific event after verifying scanner authorization.
   */
  static async listRecentEventScans(actor: ScannerActor, eventId: string, limit = 20) {
    const event = await this.assertAuthorizedScannerForEvent(actor, eventId);

    const [scans, totalTickets, checkedInTickets] = await Promise.all([
      prisma.ticketScan.findMany({
        where: { eventId: event.id },
        take: Math.min(50, Math.max(1, limit)),
        orderBy: { scannedAt: "desc" },
        include: {
          ticket: {
            select: {
              ticketNumber: true,
              attendeeName: true,
              ticketType: { select: { name: true } },
            },
          },
          scannedBy: {
            select: {
              firstName: true,
              lastName: true,
              email: true,
            },
          },
        },
      }),
      prisma.individualTicket.count({
        where: {
          eventId: event.id,
          status: { in: [TicketStatus.VALID, TicketStatus.USED] },
        },
      }),
      prisma.individualTicket.count({
        where: {
          eventId: event.id,
          status: TicketStatus.USED,
        },
      }),
    ]);

    return {
      event: {
        id: event.id,
        title: event.title,
        status: event.status,
      },
      summary: {
        totalValidAndUsed: totalTickets,
        checkedInCount: checkedInTickets,
      },
      scans,
    };
  }

  private static async findTicketByExactNumberFast(
    ticketNumber: string
  ): Promise<ScannedTicketRecord | null> {
    const rows = await prisma.$queryRaw<
      Array<{
        id: string;
        ticketNumber: string;
        secureHash: string;
        signature: string;
        keyId: string;
        bookingId: string;
        ticketTypeId: string;
        eventId: string;
        attendeeName: string | null;
        attendeeEmail: string | null;
        pricePaid: IndividualTicket["pricePaid"];
        faceValueKobo: bigint | null;
        platformFeeKobo: bigint | null;
        organizerProceedsKobo: bigint | null;
        status: TicketStatus;
        checkedInAt: Date | null;
        createdAt: Date;
        updatedAt: Date;
        tierName: string;
        eventTitle: string;
        eventOrganizerId: string;
        eventStatus: EventStatus;
        bookingReference: string;
        bookingStatus: BookingStatus;
        requiresManualReview: boolean;
      }>
    >`
      SELECT
        t.id,
        t."ticketNumber",
        t."secureHash",
        t.signature,
        t."keyId",
        t."bookingId",
        t."ticketTypeId",
        t."eventId",
        t."attendeeName",
        t."attendeeEmail",
        t."pricePaid",
        t."faceValueKobo",
        t."platformFeeKobo",
        t."organizerProceedsKobo",
        t.status::text AS status,
        t."checkedInAt",
        t."createdAt",
        t."updatedAt",
        tt.name AS "tierName",
        e.title AS "eventTitle",
        e."organizerId" AS "eventOrganizerId",
        e.status::text AS "eventStatus",
        b."bookingReference",
        b.status::text AS "bookingStatus",
        b."requiresManualReview"
      FROM "IndividualTicket" t
      JOIN "TicketType" tt ON tt.id = t."ticketTypeId"
      JOIN "Event" e ON e.id = t."eventId"
      JOIN "Booking" b ON b.id = t."bookingId"
      WHERE t."ticketNumber" = ${ticketNumber}
      LIMIT 1
    `;

    const r = rows[0];
    if (!r) return null;

    return {
      id: r.id,
      ticketNumber: r.ticketNumber,
      secureHash: r.secureHash,
      signature: r.signature,
      keyId: r.keyId,
      bookingId: r.bookingId,
      ticketTypeId: r.ticketTypeId,
      eventId: r.eventId,
      attendeeName: r.attendeeName,
      attendeeEmail: r.attendeeEmail,
      pricePaid: r.pricePaid,
      faceValueKobo: r.faceValueKobo,
      platformFeeKobo: r.platformFeeKobo,
      organizerProceedsKobo: r.organizerProceedsKobo,
      status: r.status,
      checkedInAt: r.checkedInAt,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
      ticketType: { id: r.ticketTypeId, name: r.tierName },
      event: {
        id: r.eventId,
        title: r.eventTitle,
        organizerId: r.eventOrganizerId,
        status: r.eventStatus,
      },
      booking: {
        id: r.bookingId,
        bookingReference: r.bookingReference,
        status: r.bookingStatus,
        requiresManualReview: r.requiresManualReview,
      },
    };
  }

  /**
   * Enforces event existence plus strict RBAC, ownership, and staff assignment scoping.
   */
  static async assertAuthorizedScannerForEvent(
    actor: ScannerActor,
    eventId: string
  ) {
    if (actor.role === UserRole.CUSTOMER) {
      throw new ForbiddenError(
        "Unauthorized scanner: Customer accounts are not permitted to scan tickets.",
        "UNAUTHORIZED_SCANNER"
      );
    }

    if (actor.role === UserRole.STAFF_SCANNER) {
      const rows = await prisma.$queryRaw<
        Array<{
          id: string;
          title: string;
          organizerId: string;
          status: EventStatus;
          hasAssignment: boolean;
        }>
      >`
        SELECT
          e.id,
          e.title,
          e."organizerId",
          e.status::text AS status,
          EXISTS (
            SELECT 1
            FROM "StaffAssignment" sa
            WHERE sa."userId" = ${actor.id}
              AND sa."organizerId" = e."organizerId"
              AND sa."isActive" = true
              AND (sa."eventId" IS NULL OR sa."eventId" = e.id)
          ) AS "hasAssignment"
        FROM "Event" e
        WHERE e.id = ${eventId}
        LIMIT 1
      `;

      const row = rows[0];
      if (!row) {
        throw new NotFoundError("Selected event was not found.", "EVENT_NOT_FOUND");
      }
      if (!row.hasAssignment) {
        throw new ForbiddenError(
          "Unauthorized scanner: You are not assigned to scan tickets for this event.",
          "UNAUTHORIZED_SCANNER"
        );
      }
      return {
        id: row.id,
        title: row.title,
        organizerId: row.organizerId,
        status: row.status,
      };
    }

    const event = await prisma.event.findUnique({
      where: { id: eventId },
      select: {
        id: true,
        title: true,
        organizerId: true,
        status: true,
      },
    });

    if (!event) {
      throw new NotFoundError("Selected event was not found.", "EVENT_NOT_FOUND");
    }

    if (actor.role === UserRole.SUPER_ADMIN || actor.role === UserRole.ADMIN) {
      return event;
    }

    if (actor.role === UserRole.ORGANIZER) {
      if (actor.organizerProfile?.id === event.organizerId) {
        // Use already-loaded organizerProfile from session when present to avoid a redundant DB round-trip;
        // fall back to DB lookup only when a partial actor (e.g. unit test) omits these fields.
        const orgProfile =
          actor.organizerProfile.isSuspended !== undefined
            ? {
                isSuspended: actor.organizerProfile.isSuspended,
                suspendedReason: actor.organizerProfile.suspendedReason ?? null,
              }
            : await prisma.organizerProfile.findUnique({
                where: { id: event.organizerId },
                select: {
                  isSuspended: true,
                  suspendedReason: true,
                },
              });
        if (orgProfile?.isSuspended) {
          throw new ForbiddenError(
            orgProfile.suspendedReason
              ? `Organizer account is suspended: ${orgProfile.suspendedReason}`
              : "Your organizer account is suspended and cannot perform organizer operations.",
            "ORGANIZER_SUSPENDED"
          );
        }
        return event;
      }
      throw new ForbiddenError(
        "Unauthorized scanner: You can only scan tickets for your own events.",
        "UNAUTHORIZED_SCANNER"
      );
    }

    throw new ForbiddenError(
      "Unauthorized scanner: Insufficient permissions.",
      "UNAUTHORIZED_SCANNER"
    );
  }

  /**
   * Server-side ticket verification & atomic check-in.
   * Never trusts client claims; validates signatures via trusted key registry,
   * event ownership / staff assignment, ticket status, and prevents concurrent double check-in.
   *
   * Latency-optimized path:
   * - CPU signature verification runs before DB I/O (errors deferred until after event authorization
   *   so unauthorized scanners never learn ticket or signature details).
   * - Event authorization and exact-index ticket lookup execute in parallel (`Promise.allSettled`).
   * - Valid check-ins commit `IndividualTicket` update + `TicketScan` insert + `AuditLog` insert
   *   in a SINGLE atomic PostgreSQL CTE round-trip (eliminating 5+ sequential transaction RTTs).
   */
  static async verifyAndCheckInTicket(
    actor: ScannerActor,
    input: VerifyAndCheckInInput,
    keyRegistryOptions?: TrustedKeyRegistryOptions
  ): Promise<ScanCheckInSuccess> {
    const qrRaw = input.qrPayload?.trim();
    const manualRaw = input.ticketNumber?.trim();
    const manualNumber = manualRaw?.toUpperCase();

    // 1. Pure-CPU pre-parse & cryptographic verification (<1ms, zero DB I/O).
    // Any parse/signature error is held until AFTER `assertAuthorizedScannerForEvent` succeeds
    // to preserve strict 403 error precedence for unauthorized scanners.
    const decodedQrEnvelope = qrRaw ? decodeTicketQRPayload(qrRaw) : null;
    const isWrappedLegacyQr = Boolean(
      decodedQrEnvelope &&
        decodedQrEnvelope.data.keyId === "legacy-v1" &&
        decodedQrEnvelope.signature === "LEGACY_TICKET_MIGRATED"
    );

    let deferredQrError: Error | null = null;
    let lookupTicketNumber: string | null = null;
    let verifiedQrData: {
      ticketNumber: string;
      eventId: string;
      bookingId: string;
      ticketTypeId: string;
      keyId: string;
      signature: string;
    } | null = null;

    if (qrRaw && !decodedQrEnvelope && qrRaw.includes("__")) {
      if (
        qrRaw.includes("___") ||
        qrRaw.split("__").length !== 2 ||
        qrRaw.startsWith("__") ||
        qrRaw.endsWith("__")
      ) {
        deferredQrError = new BadRequestError(
          "Invalid or tampered QR: Legacy QR format is malformed or contains invalid delimiters.",
          "MALFORMED_QR"
        );
      }
    }

    const legacyMatch = !deferredQrError
      ? qrRaw
        ? qrRaw.match(LEGACY_QR_REGEX)
        : manualRaw
        ? manualRaw.match(LEGACY_QR_REGEX)
        : null
      : null;
    const isLegacyQr = Boolean(legacyMatch) || isWrappedLegacyQr;

    if (!deferredQrError && !legacyMatch) {
      if (isWrappedLegacyQr && decodedQrEnvelope) {
        lookupTicketNumber = decodedQrEnvelope.data.ticketNumber.trim();
        verifiedQrData = {
          ...decodedQrEnvelope.data,
          signature: decodedQrEnvelope.signature,
        };
      } else if (qrRaw) {
        const verification = verifyTicketQRPayloadServerSide(
          qrRaw,
          keyRegistryOptions
        );

        if (!verification.valid || !verification.data) {
          if (verification.reason === "KEY_REVOKED") {
            deferredQrError = new BadRequestError(
              "Revoked signing key: This ticket was signed with a revoked key and cannot be accepted.",
              "KEY_REVOKED"
            );
          } else if (verification.reason === "UNKNOWN_KEY_ID") {
            deferredQrError = new BadRequestError(
              "Unknown signing key: Unrecognized ticket key identifier.",
              "UNKNOWN_KEY_ID"
            );
          } else if (verification.reason === "INVALID_SIGNATURE") {
            deferredQrError = new BadRequestError(
              "Invalid or tampered QR: Cryptographic signature verification failed.",
              "INVALID_SIGNATURE"
            );
          } else {
            deferredQrError = new BadRequestError(
              "Invalid or tampered QR: Payload format is malformed or unreadable.",
              "MALFORMED_QR"
            );
          }
        } else if (!decodedQrEnvelope) {
          deferredQrError = new BadRequestError(
            "Invalid or tampered QR: Payload could not be decoded.",
            "MALFORMED_QR"
          );
        } else {
          lookupTicketNumber = verification.data.ticketNumber.trim();
          verifiedQrData = {
            ...verification.data,
            signature: decodedQrEnvelope.signature,
          };
        }
      } else if (manualRaw) {
        lookupTicketNumber = manualRaw;
      }
    }

    const ticketInclude = {
      ticketType: { select: { id: true, name: true } },
      event: { select: { id: true, title: true, organizerId: true, status: true } },
      booking: {
        select: {
          id: true,
          bookingReference: true,
          status: true,
          requiresManualReview: true,
        },
      },
    } as const;

    // Basic actor role gate before any lookup in auto-detect mode (when eventId is omitted)
    if (actor.role === UserRole.CUSTOMER) {
      throw new ForbiddenError(
        "Unauthorized scanner: Customer accounts are not permitted to scan tickets.",
        "UNAUTHORIZED_SCANNER"
      );
    }
    if (
      actor.role !== UserRole.SUPER_ADMIN &&
      actor.role !== UserRole.ADMIN &&
      actor.role !== UserRole.ORGANIZER &&
      actor.role !== UserRole.STAFF_SCANNER
    ) {
      throw new ForbiddenError(
        "Unauthorized scanner: Insufficient permissions.",
        "UNAUTHORIZED_SCANNER"
      );
    }

    const explicitEventId = input.eventId?.trim() || null;

    // 2. Execute event authorization (when explicit eventId is provided) AND ticket/booking lookup in parallel.
    // Auth result is always checked first before using or disclosing any ticket data.
    const canPrefetchTicket =
      Boolean(qrRaw || manualNumber) && !deferredQrError;

    const legacyBookingRef = legacyMatch ? legacyMatch[1].trim() : null;
    const legacySuffix = legacyMatch ? legacyMatch[2].trim() : null;
    const isNumericSuffix = legacySuffix ? /^[0-9]+$/.test(legacySuffix) : false;
    const legacyIndex =
      legacySuffix && isNumericSuffix ? parseInt(legacySuffix, 10) : null;
    const validLegacyIndex =
      legacyIndex === null || (legacyIndex >= 1 && Number.isInteger(legacyIndex));

    const authPromise = explicitEventId
      ? this.assertAuthorizedScannerForEvent(actor, explicitEventId)
      : Promise.resolve(null);

    const prefetchPromise: Promise<
      | { kind: "ticket"; ticket: ScannedTicketRecord | null }
      | {
          kind: "legacyBooking";
          booking: {
            id: string;
            bookingReference: string;
            tickets: ScannedTicketRecord[];
          } | null;
        }
      | { kind: "none" }
    > = !canPrefetchTicket
      ? Promise.resolve({ kind: "none" as const })
      : legacyBookingRef && validLegacyIndex
      ? prisma.booking
          .findFirst({
            where: {
              bookingReference: {
                equals: legacyBookingRef,
                mode: "insensitive",
              },
            },
            select: {
              id: true,
              bookingReference: true,
              tickets: {
                orderBy: [{ createdAt: "asc" }, { id: "asc" }],
                include: ticketInclude,
              },
            },
          })
          .then((booking) => ({ kind: "legacyBooking" as const, booking }))
      : lookupTicketNumber
      ? this.findTicketByExactNumberFast(lookupTicketNumber).then((ticket) => ({
          kind: "ticket" as const,
          ticket,
        }))
      : Promise.resolve({ kind: "none" as const });

    const [authSettled, prefetchSettled] = await Promise.allSettled([
      authPromise,
      prefetchPromise,
    ]);

    if (authSettled.status === "rejected") {
      throw authSettled.reason;
    }
    let targetEvent = authSettled.value;

    if (!qrRaw && !manualNumber) {
      throw new BadRequestError(
        "Either a scanned QR payload or a ticket number is required.",
        "SCAN_INPUT_REQUIRED"
      );
    }

    if (deferredQrError) {
      if (deferredQrError instanceof BadRequestError) {
        if (deferredQrError.code === "INVALID_SIGNATURE") {
          console.warn("[scanner] INVALID_SIGNATURE", {
            eventId: targetEvent?.id ?? "auto",
            keyId: decodedQrEnvelope?.data.keyId,
            ticketNumber: decodedQrEnvelope?.data.ticketNumber,
          });
        } else if (deferredQrError.code === "MALFORMED_QR" && qrRaw) {
          console.warn("[scanner] MALFORMED_QR", {
            eventId: targetEvent?.id ?? "auto",
            qrLength: qrRaw.length,
            qrPreview: qrRaw.slice(0, 24),
          });
        }
      }
      throw deferredQrError;
    }

    let ticketRecord: ScannedTicketRecord | null = null;

    if (legacyMatch && legacyBookingRef && legacySuffix) {
      if (!validLegacyIndex) {
        throw new BadRequestError(
          `Invalid ticket index: "${legacySuffix}" must be a positive integer.`,
          "INVALID_TICKET_INDEX"
        );
      }

      const prefetchedBooking =
        prefetchSettled.status === "fulfilled" &&
        prefetchSettled.value.kind === "legacyBooking"
          ? prefetchSettled.value.booking
          : await prisma.booking.findFirst({
              where: {
                bookingReference: {
                  equals: legacyBookingRef,
                  mode: "insensitive",
                },
              },
              select: {
                id: true,
                bookingReference: true,
                tickets: {
                  orderBy: [{ createdAt: "asc" }, { id: "asc" }],
                  include: ticketInclude,
                },
              },
            });

      if (!prefetchedBooking) {
        throw new NotFoundError(
          `Legacy booking reference "${legacyBookingRef}" was not found.`,
          "TICKET_NOT_FOUND",
          { bookingReference: legacyBookingRef }
        );
      }

      if (
        prefetchedBooking.tickets.length === 0 ||
        (legacyIndex !== null && legacyIndex > prefetchedBooking.tickets.length)
      ) {
        throw new BadRequestError(
          `Invalid ticket index: booking "${prefetchedBooking.bookingReference}" has ${prefetchedBooking.tickets.length} ticket(s), but index ${legacySuffix} was requested.`,
          "INVALID_TICKET_INDEX",
          {
            bookingReference: prefetchedBooking.bookingReference,
            requestedIndex: legacyIndex ?? legacySuffix,
            totalTickets: prefetchedBooking.tickets.length,
          }
        );
      }

      const exactMatch = prefetchedBooking.tickets.find(
        (t) =>
          t.ticketNumber.toUpperCase() ===
            `${prefetchedBooking.bookingReference}__${legacySuffix}`.toUpperCase() ||
          t.ticketNumber.toUpperCase() ===
            `${prefetchedBooking.bookingReference}-${legacySuffix}`.toUpperCase() ||
          (legacyIndex !== null &&
            t.ticketNumber.toUpperCase() ===
              `${prefetchedBooking.bookingReference}-${String(legacyIndex).padStart(2, "0")}`.toUpperCase())
      );

      let matched = exactMatch;
      if (!matched && legacyIndex !== null) {
        matched = prefetchedBooking.tickets[legacyIndex - 1];
      }
      if (!matched && !isNumericSuffix) {
        const isMigratedBooking = prefetchedBooking.tickets.some(
          (t) => t.keyId === "legacy-v1"
        );
        if (isMigratedBooking) {
          matched =
            prefetchedBooking.tickets.find(
              (t) => t.status === TicketStatus.VALID
            ) || prefetchedBooking.tickets[0];
        }
      }

      if (!matched) {
        throw new NotFoundError(
          `Ticket "${legacyBookingRef}__${legacySuffix}" was not found.`,
          "TICKET_NOT_FOUND"
        );
      }

      ticketRecord = matched;
      lookupTicketNumber = ticketRecord.ticketNumber;
    } else if (lookupTicketNumber) {
      if (
        prefetchSettled.status === "fulfilled" &&
        prefetchSettled.value.kind === "ticket"
      ) {
        ticketRecord = prefetchSettled.value.ticket;
      }

      // Case-insensitive fallback only if exact unique-index lookup missed (e.g. lowercase manual entry)
      if (!ticketRecord) {
        ticketRecord = await prisma.individualTicket.findFirst({
          where: {
            ticketNumber: {
              equals: lookupTicketNumber,
              mode: "insensitive",
            },
          },
          include: ticketInclude,
        });
      }
    }

    if (!ticketRecord) {
      if (targetEvent && verifiedQrData && verifiedQrData.eventId !== targetEvent.id) {
        throw new ConflictError(
          "Ticket belongs to another event.",
          "WRONG_EVENT",
          { ticketEventId: verifiedQrData.eventId }
        );
      }
      throw new NotFoundError(
        `Ticket "${lookupTicketNumber}" was not found.`,
        "TICKET_NOT_FOUND"
      );
    }

    // Auto-detect mode (no explicit eventId provided): authorize the scanner strictly against
    // the ticket's own event BEFORE disclosing any ticket state or performing check-in.
    if (!targetEvent) {
      if (
        actor.role === UserRole.SUPER_ADMIN ||
        actor.role === UserRole.ADMIN
      ) {
        targetEvent = {
          id: ticketRecord.event.id,
          title: ticketRecord.event.title,
          organizerId: ticketRecord.event.organizerId ?? "",
          status: ticketRecord.event.status ?? EventStatus.PUBLISHED,
        };
      } else if (
        actor.role === UserRole.ORGANIZER &&
        ticketRecord.event.organizerId
      ) {
        if (actor.organizerProfile?.id !== ticketRecord.event.organizerId) {
          throw new ForbiddenError(
            "Unauthorized scanner: You can only scan tickets for your own events.",
            "UNAUTHORIZED_SCANNER"
          );
        }
        const orgProfile =
          actor.organizerProfile.isSuspended !== undefined
            ? {
                isSuspended: actor.organizerProfile.isSuspended,
                suspendedReason: actor.organizerProfile.suspendedReason ?? null,
              }
            : await prisma.organizerProfile.findUnique({
                where: { id: ticketRecord.event.organizerId },
                select: {
                  isSuspended: true,
                  suspendedReason: true,
                },
              });
        if (orgProfile?.isSuspended) {
          throw new ForbiddenError(
            orgProfile.suspendedReason
              ? `Organizer account is suspended: ${orgProfile.suspendedReason}`
              : "Your organizer account is suspended and cannot perform organizer operations.",
            "ORGANIZER_SUSPENDED"
          );
        }
        targetEvent = {
          id: ticketRecord.event.id,
          title: ticketRecord.event.title,
          organizerId: ticketRecord.event.organizerId,
          status: ticketRecord.event.status ?? EventStatus.PUBLISHED,
        };
      } else {
        targetEvent = await this.assertAuthorizedScannerForEvent(
          actor,
          ticketRecord.eventId
        );
      }
    }

    const isMigratedLegacyTicketRecord =
      ticketRecord.keyId === "legacy-v1" &&
      ticketRecord.signature === "LEGACY_TICKET_MIGRATED";

    // Cross-verify QR payload metadata against canonical database row
    if (verifiedQrData) {
      if (verifiedQrData.eventId !== ticketRecord.eventId) {
        throw new BadRequestError(
          "Invalid or tampered QR: QR event payload disagrees with issued ticket.",
          "INVALID_SIGNATURE"
        );
      }
      if (
        verifiedQrData.bookingId !== ticketRecord.bookingId ||
        verifiedQrData.ticketTypeId !== ticketRecord.ticketTypeId ||
        verifiedQrData.keyId !== ticketRecord.keyId ||
        verifiedQrData.signature !== ticketRecord.signature
      ) {
        throw new BadRequestError(
          "Invalid or tampered QR: QR metadata disagrees with issued ticket record.",
          "INVALID_SIGNATURE"
        );
      }
    } else if (!isLegacyQr && !isMigratedLegacyTicketRecord) {
      // Manual ticket-number lookup still enforces trusted public key registry + signature integrity
      const reconstructedPayload = buildTicketQrPayload(ticketRecord);
      const manualCryptoCheck = verifyTicketQRPayloadServerSide(
        reconstructedPayload,
        keyRegistryOptions
      );
      if (!manualCryptoCheck.valid) {
        if (manualCryptoCheck.reason === "KEY_REVOKED") {
          throw new BadRequestError(
            "Revoked signing key: Ticket signing key has been revoked.",
            "KEY_REVOKED"
          );
        }
        if (manualCryptoCheck.reason === "UNKNOWN_KEY_ID") {
          throw new BadRequestError(
            "Unknown signing key: Ticket references an unknown key ID.",
            "UNKNOWN_KEY_ID"
          );
        }
        throw new BadRequestError(
          "Invalid or tampered ticket record signature.",
          "INVALID_SIGNATURE"
        );
      }
    }

    const trimmedDeviceId = input.deviceId?.trim() || null;
    const trimmedLocation = input.location?.trim() || null;
    const trimmedNotes = input.notes?.trim() || null;

    // Event mismatch check (record wrong-event scan attempt)
    if (ticketRecord.eventId !== targetEvent.id) {
      await prisma.ticketScan.create({
        data: {
          ticketId: ticketRecord.id,
          eventId: targetEvent.id,
          scannedById: actor.id,
          result: ScanResult.WRONG_EVENT,
          deviceId: trimmedDeviceId,
          location: trimmedLocation,
          notes: `Belongs to event "${ticketRecord.event.title}" (${ticketRecord.eventId})`,
        },
      });

      throw new ConflictError(
        `Ticket belongs to another event ("${ticketRecord.event.title}").`,
        "WRONG_EVENT",
        {
          ticketNumber: ticketRecord.ticketNumber,
          ticketEventId: ticketRecord.eventId,
          ticketEventTitle: ticketRecord.event.title,
        }
      );
    }

    const now = new Date();
    const canAttemptAtomicFastCheckIn =
      ticketRecord.status === TicketStatus.VALID &&
      ticketRecord.checkedInAt === null &&
      ticketRecord.booking.status === BookingStatus.CONFIRMED &&
      !ticketRecord.booking.requiresManualReview;

    // 3. Single-statement atomic PostgreSQL CTE for valid check-ins:
    // Row-locks `IndividualTicket`, transitions VALID -> USED, inserts `TicketScan`,
    // and inserts `AuditLog` in ONE atomic DB round-trip (eliminates 6 sequential RTTs).
    if (canAttemptAtomicFastCheckIn) {
      const scanId = `scn_${crypto.randomBytes(12).toString("hex")}`;
      const auditId = `aud_${crypto.randomBytes(12).toString("hex")}`;
      const auditMetadata: Record<string, unknown> = {
        ticketNumber: ticketRecord.ticketNumber,
        eventId: targetEvent.id,
        scanId,
        verificationMode: isLegacyQr
          ? "LEGACY_QR"
          : qrRaw
          ? "QR"
          : "MANUAL_TICKET_NUMBER",
      };
      if (isLegacyQr && qrRaw) {
        auditMetadata.legacyPayload = qrRaw;
      }
      const auditMetadataJson = JSON.stringify(auditMetadata);

      const inserted = await prisma.$queryRaw<Array<{ id: string }>>`
        WITH updated_ticket AS (
          UPDATE "IndividualTicket" t
          SET status = 'USED'::"TicketStatus",
              "checkedInAt" = ${now},
              "updatedAt" = ${now}
          FROM "Booking" b
          WHERE t.id = ${ticketRecord.id}
            AND b.id = t."bookingId"
            AND t.status = 'VALID'::"TicketStatus"
            AND t."checkedInAt" IS NULL
            AND b.status = 'CONFIRMED'::"BookingStatus"
            AND b."requiresManualReview" = false
          RETURNING t.id
        ),
        inserted_scan AS (
          INSERT INTO "TicketScan" (
            id, "ticketId", "eventId", "scannedById", result, "deviceId", location, notes, "scannedAt"
          )
          SELECT
            ${scanId},
            id,
            ${targetEvent.id},
            ${actor.id},
            'SUCCESS'::"ScanResult",
            ${trimmedDeviceId},
            ${trimmedLocation},
            ${trimmedNotes},
            ${now}
          FROM updated_ticket
          RETURNING id
        ),
        inserted_audit AS (
          INSERT INTO "AuditLog" (
            id, "userId", action, "entityType", "entityId", metadata, "createdAt"
          )
          SELECT
            ${auditId},
            ${actor.id},
            'TICKET_CHECKED_IN',
            'IndividualTicket',
            id,
            CAST(${auditMetadataJson} AS jsonb),
            ${now}
          FROM updated_ticket
          RETURNING id
        )
        SELECT id FROM inserted_scan
      `;

      if (inserted.length === 1) {
        return {
          valid: true,
          outcome: "SUCCESS",
          message: "Valid ticket — check-in successful.",
          scanId: inserted[0].id,
          ticket: {
            id: ticketRecord.id,
            ticketNumber: ticketRecord.ticketNumber,
            status: TicketStatus.USED,
            checkedInAt: now.toISOString(),
            attendeeName: ticketRecord.attendeeName,
            attendeeEmail: ticketRecord.attendeeEmail,
            tierName: ticketRecord.ticketType.name,
            bookingReference: ticketRecord.booking.bookingReference,
            eventTitle: ticketRecord.event.title,
          },
        };
      }
    }

    // 4. Non-valid or concurrent-race rejection path:
    // Re-read fresh status only if fast-path CTE returned 0 rows (concurrent race);
    // otherwise we already hold the terminal ticket/booking state from step 2.
    const fresh = canAttemptAtomicFastCheckIn
      ? await prisma.individualTicket.findUnique({
          where: { id: ticketRecord.id },
          select: {
            id: true,
            status: true,
            checkedInAt: true,
            booking: {
              select: {
                status: true,
                requiresManualReview: true,
              },
            },
          },
        })
      : {
          id: ticketRecord.id,
          status: ticketRecord.status,
          checkedInAt: ticketRecord.checkedInAt,
          booking: {
            status: ticketRecord.booking.status,
            requiresManualReview: Boolean(
              ticketRecord.booking.requiresManualReview
            ),
          },
        };

    if (!fresh) {
      throw new NotFoundError("Ticket not found.", "TICKET_NOT_FOUND");
    }

    if (
      fresh.status === TicketStatus.CANCELLED ||
      fresh.status === TicketStatus.REFUNDED ||
      fresh.booking.status !== BookingStatus.CONFIRMED
    ) {
      await prisma.ticketScan.create({
        data: {
          ticketId: fresh.id,
          eventId: targetEvent.id,
          scannedById: actor.id,
          result: ScanResult.CANCELLED,
          deviceId: trimmedDeviceId,
          location: trimmedLocation,
          notes:
            trimmedNotes ||
            `Blocked: ticket=${fresh.status}, booking=${fresh.booking.status}`,
        },
      });
      throw new ConflictError(
        `Ticket is ${fresh.status} (booking ${fresh.booking.status}) and cannot be checked in.`,
        "TICKET_NOT_ACTIVE",
        {
          ticketNumber: ticketRecord.ticketNumber,
          ticketStatus: fresh.status,
          bookingStatus: fresh.booking.status,
        }
      );
    }

    if (fresh.status === TicketStatus.USED || fresh.checkedInAt !== null) {
      await prisma.ticketScan.create({
        data: {
          ticketId: fresh.id,
          eventId: targetEvent.id,
          scannedById: actor.id,
          result: ScanResult.ALREADY_USED,
          deviceId: trimmedDeviceId,
          location: trimmedLocation,
          notes:
            trimmedNotes ||
            (canAttemptAtomicFastCheckIn
              ? "Concurrent duplicate scan blocked"
              : "Duplicate scan attempt blocked"),
        },
      });
      const prevCheckedInAt = fresh.checkedInAt ?? now;
      throw new ConflictError(
        `Already used ticket. Previously checked in${
          prevCheckedInAt
            ? ` at ${new Date(prevCheckedInAt).toLocaleString()}`
            : ""
        }.`,
        "ALREADY_USED",
        {
          ticketNumber: ticketRecord.ticketNumber,
          checkedInAt: prevCheckedInAt.toISOString(),
          attendeeName: ticketRecord.attendeeName,
          tierName: ticketRecord.ticketType.name,
          bookingReference: ticketRecord.booking.bookingReference,
          eventTitle: ticketRecord.event.title,
        }
      );
    }

    if (fresh.booking.requiresManualReview) {
      await prisma.ticketScan.create({
        data: {
          ticketId: fresh.id,
          eventId: targetEvent.id,
          scannedById: actor.id,
          result: ScanResult.INVALID,
          deviceId: trimmedDeviceId,
          location: trimmedLocation,
          notes:
            trimmedNotes ||
            "Blocked: parent booking requires manual payment review",
        },
      });
      throw new ConflictError(
        `Ticket check-in blocked: Booking "${ticketRecord.booking.bookingReference}" requires manual payment review before admission.`,
        "PAYMENT_REVIEW_REQUIRED",
        {
          ticketNumber: ticketRecord.ticketNumber,
          bookingReference: ticketRecord.booking.bookingReference,
          requiresManualReview: true,
        }
      );
    }

    throw new ConflictError(
      `Ticket "${ticketRecord.ticketNumber}" could not be checked in.`,
      "ALREADY_USED",
      {
        ticketNumber: ticketRecord.ticketNumber,
        attendeeName: ticketRecord.attendeeName,
        tierName: ticketRecord.ticketType.name,
        bookingReference: ticketRecord.booking.bookingReference,
      }
    );
  }
}
