import crypto from "crypto";
import { BookingStatus, TicketStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { BadRequestError, ConflictError, NotFoundError } from "@/lib/api/api-error";
import {
  encodeTicketQRPayload,
  getServerSigningKeyPair,
  signTicketData,
} from "@/lib/crypto/ticket-signer";
import {
  fromMinorUnits,
  generateSecureTicketHash,
  generateTicketNumber,
} from "@/lib/utils";
import {
  enqueueAndDispatchTicketEmail,
  EmailProvider,
} from "@/lib/email/email-service";
import { getEventScheduleAndDiscount } from "@/lib/events/event-schedule-and-discount";

export function buildTicketQrPayload(ticket: {
  ticketNumber: string;
  eventId: string;
  bookingId: string;
  ticketTypeId: string;
  keyId: string;
  signature: string;
}): string {
  // Migrated legacy PHP tickets use their exact legacy `<bookingRef>__<index>` payload
  // so both old PHP PDFs and newly rendered PDFs/modals scan identically at the gate.
  if (
    ticket.keyId === "legacy-v1" &&
    ticket.signature === "LEGACY_TICKET_MIGRATED"
  ) {
    return ticket.ticketNumber;
  }

  return encodeTicketQRPayload(
    {
      ticketNumber: ticket.ticketNumber,
      eventId: ticket.eventId,
      bookingId: ticket.bookingId,
      ticketTypeId: ticket.ticketTypeId,
      keyId: ticket.keyId,
    },
    ticket.signature
  );
}

export interface TicketIssuanceOptions {
  emailProviderOverride?: EmailProvider;
  skipEmail?: boolean;
  /**
   * When true (explicit admin recovery/verification), reactivate any CANCELLED tickets
   * on a CONFIRMED booking back to VALID so QR rendering and gate scanning work.
   */
  reactivateCancelledTickets?: boolean;
  /**
   * When true, force dispatching a fresh ticket confirmation email even if EmailOutbox
   * already had a prior SENT row (e.g. after reactivating a cancelled legacy ticket).
   */
  forceResendEmail?: boolean;
  /**
   * Optional test hook to deterministically simulate an unexpected server failure
   * during ticket issuance AFTER payment has already been confirmed.
   */
  beforeTicketInsertHook?: () => Promise<void>;
}

export class TicketIssuanceService {
  /**
   * Idempotently issues IndividualTicket records for a CONFIRMED booking.
   *
   * RELIABILITY GUARANTEES:
   * 1. Never issues tickets if booking.status !== CONFIRMED.
   * 2. Counts existing IndividualTicket rows per ticketTypeId so retries never produce
   *    duplicate tickets and always converge to exact `expectedTicketCount`.
   * 3. Never sets `ticketsIssued = true` until all expected tickets exist in PostgreSQL.
   * 4. If an unexpected error occurs during issuance, records `issuanceError` and sets
   *    `requiresManualReview = true` plus an AuditLog entry while preserving the COMPLETED
   *    Payment and CONFIRMED Booking so recovery can retry without re-charging the customer.
   */
  static async issueTicketsForConfirmedBooking(
    bookingId: string,
    options?: TicketIssuanceOptions
  ) {
    try {
      const issuedResult = await prisma.$transaction(async (tx) => {
        // Acquire exclusive PostgreSQL row lock on the Booking row so simultaneous
        // issuance requests (e.g. concurrent webhook + browser verify) serialize safely
        // and never mint duplicate IndividualTicket records.
        await tx.$executeRaw`SELECT id FROM "Booking" WHERE id = ${bookingId} FOR UPDATE`;

        const booking = await tx.booking.findUnique({
          where: { id: bookingId },
          include: {
            event: {
              select: {
                id: true,
                title: true,
                slug: true,
                startsAt: true,
                endsAt: true,
                venue: true,
                address: true,
                city: true,
                country: true,
                isOnline: true,
                onlineStreamUrl: true,
                bannerUrl: true,
                feePayer: true,
                organizer: {
                  select: {
                    logoUrl: true,
                  },
                },
              },
            },
            payments: {
              orderBy: { createdAt: "desc" },
              take: 1,
              select: { provider: true, status: true },
            },
            items: {
              include: {
                ticketType: {
                  select: { id: true, name: true },
                },
              },
            },
            tickets: {
              orderBy: { createdAt: "asc" },
              include: {
                ticketType: { select: { id: true, name: true } },
              },
            },
          },
        });

        if (!booking) {
          throw new NotFoundError("Booking not found for ticket issuance.");
        }

        if (booking.status !== BookingStatus.CONFIRMED) {
          throw new ConflictError(
            `Cannot issue tickets for booking in ${booking.status} status.`,
            "BOOKING_NOT_CONFIRMED"
          );
        }

        const expectedTotal = booking.items.reduce(
          (sum, item) => sum + item.quantity,
          0
        );
        const hasCancelledToReactivate =
          Boolean(options?.reactivateCancelledTickets) &&
          booking.tickets.some((t) => t.status === TicketStatus.CANCELLED);

        // Already fully issued -> idempotent return (unless reactivating cancelled tickets or forcing resend)
        if (
          booking.ticketsIssued &&
          booking.tickets.length === expectedTotal &&
          expectedTotal > 0 &&
          !hasCancelledToReactivate &&
          !options?.forceResendEmail
        ) {
          return {
            booking,
            tickets: booking.tickets,
            newlyIssuedCount: 0,
            alreadyIssued: true,
          };
        }

        if (hasCancelledToReactivate) {
          await tx.individualTicket.updateMany({
            where: {
              bookingId: booking.id,
              status: TicketStatus.CANCELLED,
            },
            data: {
              status: TicketStatus.VALID,
            },
          });
        }

        if (options?.beforeTicketInsertHook) {
          await options.beforeTicketInsertHook();
        }

        const { keyId, privateKeyPem } = getServerSigningKeyPair();
        const hashSalt =
          process.env.TICKET_SIGNING_SECRET ||
          "dev-only-jmbticket-ticket-signing-secret-32chars";

        // Tally already-issued tickets per ticketTypeId for crash-safe idempotent recovery
        const existingByType = new Map<string, number>();
        for (const existingTicket of booking.tickets) {
          existingByType.set(
            existingTicket.ticketTypeId,
            (existingByType.get(existingTicket.ticketTypeId) || 0) + 1
          );
        }

        const ticketsToCreate: Array<{
          ticketNumber: string;
          secureHash: string;
          signature: string;
          keyId: string;
          bookingId: string;
          ticketTypeId: string;
          eventId: string;
          attendeeName: string | null;
          attendeeEmail: string | null;
          pricePaid: typeof booking.items[number]["unitPrice"];
          faceValueKobo: bigint | null;
          platformFeeKobo: bigint | null;
          organizerProceedsKobo: bigint | null;
          status: TicketStatus;
        }> = [];

        for (const item of booking.items) {
          const alreadyCreatedForType = existingByType.get(item.ticketTypeId) || 0;
          const remainingForType = item.quantity - alreadyCreatedForType;

          if (remainingForType <= 0) {
            continue;
          }

          const qtyBig = BigInt(item.quantity);
          const faceValueKobo = item.unitPriceKobo ?? null;
          const platformFeePerTicketKobo =
            item.platformFeeKobo !== null && item.platformFeeKobo !== undefined
              ? item.platformFeeKobo / qtyBig
              : null;
          const organizerProceedsPerTicketKobo =
            item.organizerProceedsKobo !== null &&
            item.organizerProceedsKobo !== undefined
              ? item.organizerProceedsKobo / qtyBig
              : null;

          const attendeeList = Array.isArray(item.attendees)
            ? (item.attendees as Array<{
                attendeeName?: string;
                attendeeEmail?: string;
              }>)
            : [];

          for (let i = 0; i < remainingForType; i++) {
            const attendeeIndex = alreadyCreatedForType + i;
            const attendeeMeta = attendeeList[attendeeIndex];

            const baseNumber = generateTicketNumber();
            const randomSuffix = crypto.randomBytes(2).toString("hex").toUpperCase();
            const ticketNumber = `${baseNumber}-${randomSuffix}`;

            const secureHash = generateSecureTicketHash(
              ticketNumber,
              booking.eventId,
              hashSalt
            );

            const signature = signTicketData(
              {
                ticketNumber,
                eventId: booking.eventId,
                bookingId: booking.id,
                ticketTypeId: item.ticketTypeId,
                keyId,
              },
              privateKeyPem
            );

            ticketsToCreate.push({
              ticketNumber,
              secureHash,
              signature,
              keyId,
              bookingId: booking.id,
              ticketTypeId: item.ticketTypeId,
              eventId: booking.eventId,
              attendeeName:
                attendeeMeta?.attendeeName?.trim() ||
                booking.customerName ||
                null,
              attendeeEmail:
                attendeeMeta?.attendeeEmail?.trim().toLowerCase() ||
                booking.customerEmail ||
                null,
              pricePaid: item.unitPrice,
              faceValueKobo,
              platformFeeKobo: platformFeePerTicketKobo,
              organizerProceedsKobo: organizerProceedsPerTicketKobo,
              status: TicketStatus.VALID,
            });
          }
        }

        const newlyIssuedCount = ticketsToCreate.length;
        if (newlyIssuedCount > 0) {
          await tx.individualTicket.createMany({
            data: ticketsToCreate,
          });
        }

        const allTickets = await tx.individualTicket.findMany({
          where: { bookingId: booking.id },
          orderBy: { createdAt: "asc" },
          include: {
            ticketType: { select: { id: true, name: true } },
          },
        });

        if (allTickets.length !== expectedTotal || expectedTotal <= 0) {
          throw new BadRequestError(
            `Ticket count verification failed: expected ${expectedTotal}, found ${allTickets.length}.`,
            "TICKET_COUNT_MISMATCH"
          );
        }

        await tx.booking.updateMany({
          where: { id: booking.id },
          data: {
            expectedTicketCount: expectedTotal,
            ticketsIssued: true,
            ticketsIssuedAt: new Date(),
            issuanceError: null,
            requiresManualReview: false,
          },
        });

        await tx.auditLog.create({
          data: {
            userId: booking.userId,
            action: "TICKETS_ISSUED",
            entityType: "Booking",
            entityId: booking.id,
            metadata: {
              bookingReference: booking.bookingReference,
              expectedTotal,
              newlyIssuedCount,
              keyId,
            },
          },
        });

        return {
          booking,
          tickets: allTickets,
          newlyIssuedCount,
          alreadyIssued: false,
        };
      }, { maxWait: 10000, timeout: 15000 });

      // Dispatch ticket confirmation email via durable outbox (failures NEVER fail issuance)
      let emailDispatchResult: {
        outboxId: string;
        status: "SENT" | "FAILED";
        attempts: number;
        error?: string;
      } | null = null;

      if (!options?.skipEmail && issuedResult.booking.customerEmail) {
        const venueDisplay = issuedResult.booking.event.isOnline
          ? "Online Virtual Broadcast"
          : [
              issuedResult.booking.event.venue,
              issuedResult.booking.event.address,
              issuedResult.booking.event.city,
              issuedResult.booking.event.country,
            ]
              .filter(Boolean)
              .join(", ") || "Venue TBA";

        const totalMinor = Math.round(
          Number(issuedResult.booking.totalAmount) * 100
        );
        const serviceFeeMinor = issuedResult.booking.platformFeeKobo
          ? Number(issuedResult.booking.platformFeeKobo)
          : 0;
        const latestPayment = issuedResult.booking.payments?.[0];
        const isFree = totalMinor === 0;
        const scheduleAndDiscount = await getEventScheduleAndDiscount(
          issuedResult.booking.event.id,
          issuedResult.booking.event.slug,
          issuedResult.booking.event.title
        );

        emailDispatchResult = await enqueueAndDispatchTicketEmail(
          {
            bookingId: issuedResult.booking.id,
            bookingReference: issuedResult.booking.bookingReference,
            guestAccessToken: issuedResult.booking.guestAccessToken,
            bookedAt: issuedResult.booking.createdAt.toISOString(),
            customerName:
              issuedResult.booking.customerName || "Valued Attendee",
            customerEmail: issuedResult.booking.customerEmail,
            customerPhone: issuedResult.booking.customerPhone,
            eventTitle: issuedResult.booking.event.title,
            eventSlug: issuedResult.booking.event.slug,
            eventStartsAt: issuedResult.booking.event.startsAt.toISOString(),
            eventEndsAt: issuedResult.booking.event.endsAt.toISOString(),
            eventVenue: venueDisplay,
            eventBannerUrl: issuedResult.booking.event.bannerUrl,
            organizerLogoUrl:
              issuedResult.booking.event.organizer?.logoUrl || null,
            ticketInstructions: scheduleAndDiscount.ticketInstructions,
            meetingUrl: issuedResult.booking.event.isOnline
              ? issuedResult.booking.event.onlineStreamUrl?.trim() || null
              : null,
            websiteTitle: "JMBTickets",
            totalAmount: fromMinorUnits(totalMinor),
            serviceFee:
              serviceFeeMinor > 0 ? fromMinorUnits(serviceFeeMinor) : null,
            feePayer:
              issuedResult.booking.feePayer ||
              issuedResult.booking.event.feePayer ||
              null,
            paymentMethod: isFree
              ? "Free"
              : latestPayment?.provider === "PAYSTACK"
              ? "Paystack"
              : latestPayment?.provider || "Paystack",
            paymentStatus: isFree ? "Free" : "Completed",
            currency: issuedResult.booking.currency,
            tickets: issuedResult.tickets.map((t) => ({
              ticketId: t.id,
              ticketNumber: t.ticketNumber,
              tierName: t.ticketType.name,
              attendeeName:
                t.attendeeName ||
                issuedResult.booking.customerName ||
                "Attendee",
              attendeeEmail:
                t.attendeeEmail || issuedResult.booking.customerEmail || "",
              pricePaid: Number(t.pricePaid).toFixed(2),
              currency: issuedResult.booking.currency,
              qrPayload: buildTicketQrPayload(t),
            })),
          },
          options?.emailProviderOverride,
          { forceResend: options?.forceResendEmail }
        );
      }

      return {
        bookingId: issuedResult.booking.id,
        bookingReference: issuedResult.booking.bookingReference,
        ticketsIssued: true,
        newlyIssuedCount: issuedResult.newlyIssuedCount,
        alreadyIssued: issuedResult.alreadyIssued,
        tickets: issuedResult.tickets.map((t) => ({
          ...t,
          qrPayload: buildTicketQrPayload(t),
        })),
        emailDispatch: emailDispatchResult,
      };
    } catch (err) {
      const errorMessage =
        err instanceof Error
          ? err.message
          : "Unexpected ticket generation error";

      console.error(
        `[CRITICAL: TICKET_ISSUANCE_FAILED] bookingId=${bookingId}`,
        errorMessage
      );

      // Persist failure status & alert admin without losing payment confirmation
      try {
        await prisma.booking.updateMany({
          where: { id: bookingId, ticketsIssued: false },
          data: {
            issuanceError: errorMessage,
            requiresManualReview: true,
          },
        });
        await prisma.auditLog.create({
          data: {
            action: "TICKET_ISSUANCE_FAILED",
            entityType: "Booking",
            entityId: bookingId,
            metadata: { error: errorMessage },
          },
        });
      } catch (persistErr) {
        console.error(
          `[CRITICAL: FAILED_TO_RECORD_ISSUANCE_ERROR] bookingId=${bookingId}`,
          persistErr
        );
      }

      throw err;
    }
  }
}
