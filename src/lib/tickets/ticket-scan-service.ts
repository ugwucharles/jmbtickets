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
  eventId: string;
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
  event: { id: string; title: string };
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
        select: { isSuspended: true, suspendedReason: true, qrAccessStatus: true },
      });
      if (orgProfile?.isSuspended) {
        throw new ForbiddenError(
          orgProfile.suspendedReason
            ? `Organizer account is suspended: ${orgProfile.suspendedReason}`
            : "Your organizer account is suspended and cannot access scanner event listings.",
          "ORGANIZER_SUSPENDED"
        );
      }
      if (!orgProfile || orgProfile.qrAccessStatus !== "APPROVED") {
        return [];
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
        const orgProfile = await prisma.organizerProfile.findUnique({
          where: { id: event.organizerId },
          select: { isSuspended: true, suspendedReason: true, qrAccessStatus: true },
        });
        if (orgProfile?.isSuspended) {
          throw new ForbiddenError(
            orgProfile.suspendedReason
              ? `Organizer account is suspended: ${orgProfile.suspendedReason}`
              : "Your organizer account is suspended and cannot perform organizer operations.",
            "ORGANIZER_SUSPENDED"
          );
        }
        if (!orgProfile || orgProfile.qrAccessStatus !== "APPROVED") {
          throw new ForbiddenError(
            "QR scanner privileges require administrator approval.",
            "QR_ACCESS_NOT_APPROVED"
          );
        }
        return event;
      }
      throw new ForbiddenError(
        "Unauthorized scanner: You can only scan tickets for your own events.",
        "UNAUTHORIZED_SCANNER"
      );
    }

    if (actor.role === UserRole.STAFF_SCANNER) {
      const assignment = await prisma.staffAssignment.findFirst({
        where: {
          userId: actor.id,
          organizerId: event.organizerId,
          isActive: true,
          OR: [{ eventId: null }, { eventId: event.id }],
        },
      });

      if (!assignment) {
        throw new ForbiddenError(
          "Unauthorized scanner: You are not assigned to scan tickets for this event.",
          "UNAUTHORIZED_SCANNER"
        );
      }

      return event;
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
   */
  static async verifyAndCheckInTicket(
    actor: ScannerActor,
    input: VerifyAndCheckInInput,
    keyRegistryOptions?: TrustedKeyRegistryOptions
  ): Promise<ScanCheckInSuccess> {
    const targetEvent = await this.assertAuthorizedScannerForEvent(
      actor,
      input.eventId
    );

    const qrRaw = input.qrPayload?.trim();
    const manualRaw = input.ticketNumber?.trim();
    const manualNumber = manualRaw?.toUpperCase();

    if (!qrRaw && !manualNumber) {
      throw new BadRequestError(
        "Either a scanned QR payload or a ticket number is required.",
        "SCAN_INPUT_REQUIRED"
      );
    }

    let lookupTicketNumber: string | null = null;
    let verifiedQrData: {
      ticketNumber: string;
      eventId: string;
      bookingId: string;
      ticketTypeId: string;
      keyId: string;
      signature: string;
    } | null = null;

    const decodedQrEnvelope = qrRaw ? decodeTicketQRPayload(qrRaw) : null;
    const isWrappedLegacyQr = Boolean(
      decodedQrEnvelope &&
        decodedQrEnvelope.data.keyId === "legacy-v1" &&
        decodedQrEnvelope.signature === "LEGACY_TICKET_MIGRATED"
    );

    if (qrRaw && !decodedQrEnvelope) {
      if (qrRaw.includes("__")) {
        if (
          qrRaw.includes("___") ||
          qrRaw.split("__").length !== 2 ||
          qrRaw.startsWith("__") ||
          qrRaw.endsWith("__")
        ) {
          throw new BadRequestError(
            "Invalid or tampered QR: Legacy QR format is malformed or contains invalid delimiters.",
            "MALFORMED_QR"
          );
        }
      }
    }

    const legacyMatch = qrRaw
      ? qrRaw.match(LEGACY_QR_REGEX)
      : manualRaw
      ? manualRaw.match(LEGACY_QR_REGEX)
      : null;
    const isLegacyQr = Boolean(legacyMatch) || isWrappedLegacyQr;

    let ticketRecord: ScannedTicketRecord | null = null;

    if (legacyMatch) {
      const legacyBookingRef = legacyMatch[1].trim();
      const legacySuffix = legacyMatch[2].trim();
      const isNumericSuffix = /^[0-9]+$/.test(legacySuffix);
      const legacyIndex = isNumericSuffix ? parseInt(legacySuffix, 10) : null;

      if (legacyIndex !== null && (legacyIndex < 1 || !Number.isInteger(legacyIndex))) {
        throw new BadRequestError(
          `Invalid ticket index: "${legacySuffix}" must be a positive integer.`,
          "INVALID_TICKET_INDEX"
        );
      }

      // Locate corresponding migrated Booking and associated tickets
      const booking = await prisma.booking.findFirst({
        where: {
          bookingReference: {
            equals: legacyBookingRef,
            mode: "insensitive",
          },
        },
        include: {
          tickets: {
            orderBy: [{ createdAt: "asc" }, { id: "asc" }],
            include: {
              ticketType: { select: { id: true, name: true } },
              event: { select: { id: true, title: true } },
              booking: {
                select: {
                  id: true,
                  bookingReference: true,
                  status: true,
                  requiresManualReview: true,
                },
              },
            },
          },
          event: { select: { id: true, title: true } },
        },
      });

      if (!booking) {
        throw new NotFoundError(
          `Legacy booking reference "${legacyBookingRef}" was not found.`,
          "TICKET_NOT_FOUND",
          { bookingReference: legacyBookingRef }
        );
      }

      if (
        booking.tickets.length === 0 ||
        (legacyIndex !== null && legacyIndex > booking.tickets.length)
      ) {
        throw new BadRequestError(
          `Invalid ticket index: booking "${booking.bookingReference}" has ${booking.tickets.length} ticket(s), but index ${legacySuffix} was requested.`,
          "INVALID_TICKET_INDEX",
          {
            bookingReference: booking.bookingReference,
            requestedIndex: legacyIndex ?? legacySuffix,
            totalTickets: booking.tickets.length,
          }
        );
      }

      // Match the specific ticket: exact ticketNumber first, then numeric 1-based index,
      // then for legacy variation alphanumeric unique_ids, pick the first un-scanned legacy ticket (or first/last ticket).
      const exactMatch = booking.tickets.find(
        (t) =>
          t.ticketNumber.toUpperCase() ===
            `${booking.bookingReference}__${legacySuffix}`.toUpperCase() ||
          t.ticketNumber.toUpperCase() ===
            `${booking.bookingReference}-${legacySuffix}`.toUpperCase() ||
          (legacyIndex !== null &&
            t.ticketNumber.toUpperCase() ===
              `${booking.bookingReference}-${String(legacyIndex).padStart(2, "0")}`.toUpperCase())
      );

      let matched = exactMatch;
      if (!matched && legacyIndex !== null) {
        matched = booking.tickets[legacyIndex - 1];
      }
      if (!matched && !isNumericSuffix) {
        const isMigratedBooking = booking.tickets.some(
          (t) => t.keyId === "legacy-v1"
        );
        if (isMigratedBooking) {
          matched =
            booking.tickets.find((t) => t.status === TicketStatus.VALID) ||
            booking.tickets[0];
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
    } else if (isWrappedLegacyQr && decodedQrEnvelope) {
      // Handles any legacy-v1 JMBT1 QR rendered before buildTicketQrPayload switched to raw legacy format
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
          throw new BadRequestError(
            "Revoked signing key: This ticket was signed with a revoked key and cannot be accepted.",
            "KEY_REVOKED"
          );
        }
        if (verification.reason === "UNKNOWN_KEY_ID") {
          throw new BadRequestError(
            "Unknown signing key: Unrecognized ticket key identifier.",
            "UNKNOWN_KEY_ID"
          );
        }
        if (verification.reason === "INVALID_SIGNATURE") {
          console.warn("[scanner] INVALID_SIGNATURE", {
            eventId: targetEvent.id,
            keyId: decodedQrEnvelope?.data.keyId,
            ticketNumber: decodedQrEnvelope?.data.ticketNumber,
          });
          throw new BadRequestError(
            "Invalid or tampered QR: Cryptographic signature verification failed.",
            "INVALID_SIGNATURE"
          );
        }
        console.warn("[scanner] MALFORMED_QR", {
          eventId: targetEvent.id,
          reason: verification.reason,
          qrLength: qrRaw.length,
          qrPreview: qrRaw.slice(0, 24),
        });
        throw new BadRequestError(
          "Invalid or tampered QR: Payload format is malformed or unreadable.",
          "MALFORMED_QR"
        );
      }

      if (!decodedQrEnvelope) {
        throw new BadRequestError(
          "Invalid or tampered QR: Payload could not be decoded.",
          "MALFORMED_QR"
        );
      }

      lookupTicketNumber = verification.data.ticketNumber.trim();
      verifiedQrData = {
        ...verification.data,
        signature: decodedQrEnvelope.signature,
      };
    } else {
      lookupTicketNumber = manualRaw!;
    }

    if (!ticketRecord && lookupTicketNumber) {
      ticketRecord = await prisma.individualTicket.findFirst({
        where: {
          ticketNumber: {
            equals: lookupTicketNumber,
            mode: "insensitive",
          },
        },
        include: {
          ticketType: { select: { id: true, name: true } },
          event: { select: { id: true, title: true } },
          booking: {
            select: {
              id: true,
              bookingReference: true,
              status: true,
              requiresManualReview: true,
            },
          },
        },
      });
    }

    if (!ticketRecord) {
      if (verifiedQrData && verifiedQrData.eventId !== targetEvent.id) {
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

    // Event mismatch check (record wrong-event scan attempt)
    if (ticketRecord.eventId !== targetEvent.id) {
      await prisma.ticketScan.create({
        data: {
          ticketId: ticketRecord.id,
          eventId: targetEvent.id,
          scannedById: actor.id,
          result: ScanResult.WRONG_EVENT,
          deviceId: input.deviceId?.trim() || null,
          location: input.location?.trim() || null,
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

    // Atomic check-in with PostgreSQL row lock to eliminate simultaneous duplicate scans
    const txResult = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT id FROM "IndividualTicket" WHERE id = ${ticketRecord.id} FOR UPDATE`;

      const fresh = await tx.individualTicket.findUnique({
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
      });

      if (!fresh) {
        return { kind: "NOT_FOUND" as const };
      }

      if (
        fresh.status === TicketStatus.CANCELLED ||
        fresh.status === TicketStatus.REFUNDED ||
        fresh.booking.status !== BookingStatus.CONFIRMED
      ) {
        await tx.ticketScan.create({
          data: {
            ticketId: fresh.id,
            eventId: targetEvent.id,
            scannedById: actor.id,
            result: ScanResult.CANCELLED,
            deviceId: input.deviceId?.trim() || null,
            location: input.location?.trim() || null,
            notes: input.notes?.trim() || `Blocked: ticket=${fresh.status}, booking=${fresh.booking.status}`,
          },
        });
        return {
          kind: "CANCELLED" as const,
          status: fresh.status,
          bookingStatus: fresh.booking.status,
        };
      }

      if (fresh.status === TicketStatus.USED || fresh.checkedInAt !== null) {
        await tx.ticketScan.create({
          data: {
            ticketId: fresh.id,
            eventId: targetEvent.id,
            scannedById: actor.id,
            result: ScanResult.ALREADY_USED,
            deviceId: input.deviceId?.trim() || null,
            location: input.location?.trim() || null,
            notes: input.notes?.trim() || "Duplicate scan attempt blocked",
          },
        });
        return {
          kind: "ALREADY_USED" as const,
          checkedInAt: fresh.checkedInAt,
          attendeeName: ticketRecord.attendeeName,
          tierName: ticketRecord.ticketType.name,
          bookingReference: ticketRecord.booking.bookingReference,
        };
      }

      if (fresh.booking.requiresManualReview) {
        await tx.ticketScan.create({
          data: {
            ticketId: fresh.id,
            eventId: targetEvent.id,
            scannedById: actor.id,
            result: ScanResult.INVALID,
            deviceId: input.deviceId?.trim() || null,
            location: input.location?.trim() || null,
            notes:
              input.notes?.trim() ||
              "Blocked: parent booking requires manual payment review",
          },
        });
        return {
          kind: "PAYMENT_REVIEW_REQUIRED" as const,
          bookingReference: ticketRecord.booking.bookingReference,
        };
      }

      const atomicTransition = await tx.individualTicket.updateMany({
        where: {
          id: fresh.id,
          status: TicketStatus.VALID,
          checkedInAt: null,
        },
        data: {
          status: TicketStatus.USED,
          checkedInAt: now,
        },
      });

      if (atomicTransition.count !== 1) {
        await tx.ticketScan.create({
          data: {
            ticketId: fresh.id,
            eventId: targetEvent.id,
            scannedById: actor.id,
            result: ScanResult.ALREADY_USED,
            deviceId: input.deviceId?.trim() || null,
            location: input.location?.trim() || null,
            notes: "Concurrent duplicate scan blocked",
          },
        });
        return {
          kind: "ALREADY_USED" as const,
          checkedInAt: fresh.checkedInAt ?? now,
          attendeeName: ticketRecord.attendeeName,
          tierName: ticketRecord.ticketType.name,
          bookingReference: ticketRecord.booking.bookingReference,
        };
      }

      const scan = await tx.ticketScan.create({
        data: {
          ticketId: fresh.id,
          eventId: targetEvent.id,
          scannedById: actor.id,
          result: ScanResult.SUCCESS,
          deviceId: input.deviceId?.trim() || null,
          location: input.location?.trim() || null,
          notes: input.notes?.trim() || null,
        },
      });

      await tx.auditLog.create({
        data: {
          userId: actor.id,
          action: "TICKET_CHECKED_IN",
          entityType: "IndividualTicket",
          entityId: fresh.id,
          metadata: {
            ticketNumber: ticketRecord.ticketNumber,
            eventId: targetEvent.id,
            scanId: scan.id,
            verificationMode: isLegacyQr
              ? "LEGACY_QR"
              : qrRaw
              ? "QR"
              : "MANUAL_TICKET_NUMBER",
            legacyPayload: isLegacyQr ? qrRaw : undefined,
          },
        },
      });

      return {
        kind: "SUCCESS" as const,
        scanId: scan.id,
        ticket: {
          id: fresh.id,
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
    }, { maxWait: 10000, timeout: 15000 });

    if (txResult.kind === "NOT_FOUND") {
      throw new NotFoundError("Ticket not found.", "TICKET_NOT_FOUND");
    }

    if (txResult.kind === "CANCELLED") {
      throw new ConflictError(
        `Ticket is ${txResult.status} (booking ${txResult.bookingStatus}) and cannot be checked in.`,
        "TICKET_NOT_ACTIVE",
        {
          ticketNumber: ticketRecord.ticketNumber,
          ticketStatus: txResult.status,
          bookingStatus: txResult.bookingStatus,
        }
      );
    }

    if (txResult.kind === "ALREADY_USED") {
      throw new ConflictError(
        `Already used ticket. Previously checked in${
          txResult.checkedInAt
            ? ` at ${new Date(txResult.checkedInAt).toLocaleString()}`
            : ""
        }.`,
        "ALREADY_USED",
        {
          ticketNumber: ticketRecord.ticketNumber,
          checkedInAt: txResult.checkedInAt?.toISOString() || null,
          attendeeName: txResult.attendeeName,
          tierName: txResult.tierName,
          bookingReference: txResult.bookingReference,
        }
      );
    }

    if (txResult.kind === "PAYMENT_REVIEW_REQUIRED") {
      throw new ConflictError(
        `Ticket check-in blocked: Booking "${txResult.bookingReference}" requires manual payment review before admission.`,
        "PAYMENT_REVIEW_REQUIRED",
        {
          ticketNumber: ticketRecord.ticketNumber,
          bookingReference: txResult.bookingReference,
          requiresManualReview: true,
        }
      );
    }

    return {
      valid: true,
      outcome: "SUCCESS",
      message: "Valid ticket — check-in successful.",
      scanId: txResult.scanId,
      ticket: txResult.ticket,
    };
  }
}
