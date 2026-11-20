import {
  BookingStatus,
  EventStatus,
  JournalDirection,
  JournalTransactionType,
  PaymentStatus,
  Prisma,
  RefundStatus,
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
import { restoreRefundedInventory } from "@/lib/inventory/inventory-manager";
import { getPaymentGatewayAdapter } from "@/lib/payments/payment-providers";
import {
  LedgerService,
  SYSTEM_LEDGER_ACCOUNTS,
} from "@/lib/finance/ledger-service";
import { NotificationService } from "@/lib/notifications/notification-service";
import { toMinorUnits } from "@/lib/utils";

const ACTIVE_OR_COMPLETED_REFUND_STATUSES: RefundStatus[] = [
  RefundStatus.REQUESTED,
  RefundStatus.APPROVED,
  RefundStatus.PROCESSING,
  RefundStatus.COMPLETED,
];

export type RefundPolicy = "STANDARD" | "EVENT_CANCELLATION";

export interface RequestRefundInput {
  bookingId: string;
  ticketIds?: string[];
  reason: string;
  idempotencyKey?: string;
}

export interface ReviewRefundInput {
  decision: "APPROVED" | "REJECTED";
  reviewNote?: string;
  allowStartedEventOverride?: boolean;
}

export class RefundService {
  /**
   * Computes remaining refundable kobo for a payment and validates ticket eligibility.
   * - `STANDARD`: customer/admin refund of customer-paid ticket amounts + proportional commission reversal.
   * - `EVENT_CANCELLATION`: refunds ticket face value only and retains platform commission (0n reversed).
   */
  private static computeRefundAmounts(params: {
    paymentAmountKobo: bigint;
    paymentCommissionKobo: bigint;
    paymentOrganizerProceedsKobo: bigint;
    priorRefundedKobo: bigint;
    tickets: Array<{
      id: string;
      ticketTypeId: string;
      status: TicketStatus;
      checkedInAt: Date | null;
      faceValueKobo: bigint | null;
      platformFeeKobo: bigint | null;
      organizerProceedsKobo: bigint | null;
      pricePaid: Prisma.Decimal;
    }>;
    requestedTicketIds?: string[];
    feePayer: string | null;
    refundPolicy?: RefundPolicy;
  }) {
    const policy: RefundPolicy = params.refundPolicy ?? "STANDARD";
    const remainingKobo = params.paymentAmountKobo - params.priorRefundedKobo;
    if (remainingKobo <= 0n) {
      throw new ConflictError(
        "This payment has already been fully refunded or has active refund requests covering the full amount.",
        "NO_REFUNDABLE_BALANCE"
      );
    }

    const isPartial =
      Array.isArray(params.requestedTicketIds) &&
      params.requestedTicketIds.length > 0 &&
      params.requestedTicketIds.length < params.tickets.length;

    const targetTickets = isPartial
      ? params.tickets.filter((t) => params.requestedTicketIds!.includes(t.id))
      : params.tickets;

    if (
      isPartial &&
      targetTickets.length !== params.requestedTicketIds!.length
    ) {
      throw new BadRequestError(
        "One or more selected ticket IDs do not belong to this booking.",
        "INVALID_REFUND_TICKETS"
      );
    }

    for (const ticket of targetTickets) {
      if (ticket.status === TicketStatus.USED || ticket.checkedInAt !== null) {
        throw new ConflictError(
          "Scanned/checked-in tickets cannot be refunded.",
          "TICKET_ALREADY_SCANNED"
        );
      }
      if (ticket.status === TicketStatus.REFUNDED) {
        throw new ConflictError(
          "One or more selected tickets have already been refunded.",
          "TICKET_ALREADY_REFUNDED"
        );
      }
    }

    let amountKobo = 0n;
    let commissionReversedKobo = 0n;
    let organizerReversedKobo = 0n;

    if (policy === "EVENT_CANCELLATION") {
      // Event cancellation policy: refund ticket face value only; retain platform commission.
      if (targetTickets.length > 0) {
        for (const t of targetTickets) {
          const faceKobo =
            t.faceValueKobo ?? BigInt(toMinorUnits(t.pricePaid.toString()));
          amountKobo += faceKobo;
        }
      } else {
        amountKobo =
          params.paymentAmountKobo > params.paymentCommissionKobo
            ? params.paymentAmountKobo - params.paymentCommissionKobo
            : remainingKobo;
      }
      if (amountKobo > remainingKobo) {
        amountKobo = remainingKobo;
      }
      commissionReversedKobo = 0n;
      organizerReversedKobo =
        amountKobo <= params.paymentOrganizerProceedsKobo
          ? amountKobo
          : params.paymentOrganizerProceedsKobo;
    } else if (!isPartial && params.priorRefundedKobo === 0n) {
      amountKobo = params.paymentAmountKobo;
      commissionReversedKobo = params.paymentCommissionKobo;
      organizerReversedKobo = params.paymentOrganizerProceedsKobo;
    } else if (targetTickets.length > 0) {
      for (const t of targetTickets) {
        const faceKobo =
          t.faceValueKobo ?? BigInt(toMinorUnits(t.pricePaid.toString()));
        const feeKobo = t.platformFeeKobo ?? 0n;
        const orgKobo =
          t.organizerProceedsKobo ??
          (params.feePayer === "ORGANIZER_PAYS"
            ? faceKobo - feeKobo
            : faceKobo);
        const customerTicketKobo =
          params.feePayer === "CUSTOMER_PAYS" ? faceKobo + feeKobo : faceKobo;

        amountKobo += customerTicketKobo;
        commissionReversedKobo += feeKobo;
        organizerReversedKobo += orgKobo;
      }
    } else {
      amountKobo = remainingKobo;
      commissionReversedKobo =
        (params.paymentCommissionKobo * amountKobo) / params.paymentAmountKobo;
      organizerReversedKobo = amountKobo - commissionReversedKobo;
    }

    if (amountKobo <= 0n) {
      throw new BadRequestError(
        "Refund amount must be greater than zero.",
        "ZERO_REFUND_AMOUNT"
      );
    }

    if (amountKobo > remainingKobo) {
      throw new ConflictError(
        `Requested refund (${amountKobo} kobo) exceeds remaining refundable balance (${remainingKobo} kobo).`,
        "REFUND_EXCEEDS_BALANCE"
      );
    }

    return {
      refundPolicy: policy,
      isPartial: amountKobo < params.paymentAmountKobo,
      amountKobo,
      commissionReversedKobo,
      organizerReversedKobo,
      targetTicketIds: targetTickets.map((t) => t.id),
    };
  }

  /**
   * Customer or Admin submits a refund request for a CONFIRMED paid booking,
   * or an Admin submits a refund request for a post-expiry/post-cancel manual-review payment.
   */
  static async requestRefund(
    actor: { id: string; role: UserRole },
    input: RequestRefundInput,
    now: Date = new Date()
  ) {
    const reason = input.reason.trim();
    if (reason.length < 5) {
      throw new BadRequestError(
        "Please provide a clear refund reason (at least 5 characters)."
      );
    }

    const booking = await prisma.booking.findUnique({
      where: { id: input.bookingId },
      include: {
        user: { select: { id: true, email: true, firstName: true, lastName: true } },
        event: {
          include: {
            organizer: {
              select: {
                id: true,
                userId: true,
                organizationName: true,
                contactEmail: true,
              },
            },
          },
        },
        tickets: true,
        payments: {
          where: { status: PaymentStatus.COMPLETED },
          orderBy: { createdAt: "desc" },
        },
        refunds: {
          where: { status: { in: ACTIVE_OR_COMPLETED_REFUND_STATUSES } },
        },
      },
    });

    if (!booking) {
      throw new NotFoundError("Booking not found.");
    }

    const isAdmin =
      actor.role === UserRole.ADMIN || actor.role === UserRole.SUPER_ADMIN;
    if (!isAdmin && booking.userId !== actor.id) {
      throw new ForbiddenError(
        "You can only request refunds for your own bookings."
      );
    }

    const isPostExpiryManualReview =
      isAdmin &&
      booking.requiresManualReview &&
      (booking.status === BookingStatus.EXPIRED ||
        booking.status === BookingStatus.CANCELLED);

    if (booking.status !== BookingStatus.CONFIRMED && !isPostExpiryManualReview) {
      throw new ConflictError(
        `Cannot request refund for booking in ${booking.status} status.`,
        "INVALID_BOOKING_STATUS"
      );
    }

    if (!isAdmin && new Date(booking.event.startsAt) <= now) {
      throw new ConflictError(
        "Refunds cannot be requested after the event has started.",
        "EVENT_ALREADY_STARTED"
      );
    }

    const payment = booking.payments[0];
    if (!payment) {
      throw new BadRequestError(
        "No completed Paystack payment found for this booking.",
        "NO_COMPLETED_PAYMENT"
      );
    }

    if (payment.provider !== "PAYSTACK") {
      throw new BadRequestError(
        "Only Paystack payments can be refunded through this workflow.",
        "UNSUPPORTED_PAYMENT_PROVIDER"
      );
    }

    const paymentAmountKobo =
      payment.amountKobo ?? BigInt(toMinorUnits(payment.amount.toString()));
    const paymentCommissionKobo =
      payment.platformCommissionKobo ?? booking.platformFeeKobo ?? 0n;
    const paymentOrganizerProceedsKobo =
      payment.organizerProceedsKobo ??
      booking.organizerProceedsKobo ??
      paymentAmountKobo - paymentCommissionKobo;

    const priorRefundedKobo = booking.refunds.reduce(
      (sum, r) => sum + r.amountKobo,
      0n
    );

    const calc = this.computeRefundAmounts({
      paymentAmountKobo,
      paymentCommissionKobo,
      paymentOrganizerProceedsKobo,
      priorRefundedKobo,
      tickets: isPostExpiryManualReview ? [] : booking.tickets,
      requestedTicketIds: isPostExpiryManualReview ? undefined : input.ticketIds,
      feePayer: payment.feePayer ?? booking.feePayer ?? null,
      refundPolicy: "STANDARD",
    });

    const idempotencyKey =
      input.idempotencyKey ||
      `refund_req:${booking.id}:${calc.targetTicketIds.slice().sort().join(",") || "full"}:${priorRefundedKobo.toString()}`;

    const existing = await prisma.refund.findUnique({
      where: { idempotencyKey },
    });
    if (existing) {
      return { refund: existing, duplicate: true as const };
    }

    const refund = await prisma.$transaction(async (tx) => {
      const created = await tx.refund.create({
        data: {
          bookingId: booking.id,
          paymentId: payment.id,
          organizerId: booking.event.organizerId,
          requestedById: actor.id,
          amountKobo: calc.amountKobo,
          platformCommissionReversedKobo: calc.commissionReversedKobo,
          organizerProceedsReversedKobo: calc.organizerReversedKobo,
          currency: payment.currency,
          refundPolicy: calc.refundPolicy,
          isPartial: calc.isPartial,
          status: RefundStatus.REQUESTED,
          reason,
          idempotencyKey,
          ticketIds:
            calc.targetTicketIds.length > 0 ? calc.targetTicketIds : undefined,
        },
      });

      await tx.auditLog.create({
        data: {
          userId: actor.id,
          action: "REFUND_REQUESTED",
          entityType: "Refund",
          entityId: created.id,
          metadata: {
            bookingId: booking.id,
            paymentId: payment.id,
            amountKobo: calc.amountKobo.toString(),
            refundPolicy: calc.refundPolicy,
            isPartial: calc.isPartial,
            isPostExpiryManualReview,
            reason,
          },
        },
      });

      return created;
    });

    await NotificationService.notifyRefundRequested({
      refundId: refund.id,
      bookingId: booking.id,
      bookingReference: booking.bookingReference,
      customerUserId: booking.userId,
      customerEmail: booking.customerEmail || booking.user.email,
      customerName:
        booking.customerName ||
        `${booking.user.firstName} ${booking.user.lastName}`.trim(),
      organizerId: booking.event.organizerId,
      organizerUserId: booking.event.organizer.userId,
      organizerEmail: booking.event.organizer.contactEmail,
      eventTitle: booking.event.title,
      amountKobo: refund.amountKobo,
      reason,
    }).catch(() => undefined);

    return { refund, duplicate: false as const };
  }

  /**
   * SUPER_ADMIN reviews (approves or rejects) a REQUESTED refund.
   * When APPROVED, automatically initiates and verifies the Paystack refund.
   */
  static async reviewRefund(
    adminUserId: string,
    refundId: string,
    input: ReviewRefundInput,
    now: Date = new Date()
  ) {
    const refund = await prisma.refund.findUnique({
      where: { id: refundId },
      include: {
        booking: {
          include: {
            user: {
              select: { id: true, email: true, firstName: true, lastName: true },
            },
            event: {
              include: {
                organizer: {
                  select: {
                    id: true,
                    userId: true,
                    organizationName: true,
                    contactEmail: true,
                  },
                },
              },
            },
            tickets: true,
          },
        },
        payment: true,
      },
    });

    if (!refund) {
      throw new NotFoundError("Refund request not found.");
    }

    if (refund.status !== RefundStatus.REQUESTED) {
      throw new ConflictError(
        `Refund is already in ${refund.status} status and cannot be reviewed again.`,
        "INVALID_REFUND_STATUS"
      );
    }

    if (input.decision === "REJECTED") {
      const updated = await prisma.$transaction(async (tx) => {
        const res = await tx.refund.updateMany({
          where: { id: refund.id, status: RefundStatus.REQUESTED },
          data: {
            status: RefundStatus.REJECTED,
            reviewedById: adminUserId,
            reviewedAt: now,
            reviewNote: input.reviewNote?.trim() || null,
          },
        });
        if (res.count === 0) {
          throw new ConflictError("Refund status changed concurrently.");
        }
        await tx.auditLog.create({
          data: {
            userId: adminUserId,
            action: "REFUND_REJECTED",
            entityType: "Refund",
            entityId: refund.id,
            metadata: {
              bookingId: refund.bookingId,
              reviewNote: input.reviewNote?.trim() || null,
            },
          },
        });
        return tx.refund.findUniqueOrThrow({ where: { id: refund.id } });
      });

      await NotificationService.notifyRefundDecision({
        refundId: refund.id,
        bookingId: refund.bookingId,
        bookingReference: refund.booking.bookingReference,
        customerUserId: refund.booking.userId,
        customerEmail:
          refund.booking.customerEmail || refund.booking.user.email,
        customerName:
          refund.booking.customerName ||
          `${refund.booking.user.firstName} ${refund.booking.user.lastName}`.trim(),
        eventTitle: refund.booking.event.title,
        amountKobo: refund.amountKobo,
        decision: "REJECTED",
        reviewNote: input.reviewNote,
      }).catch(() => undefined);

      return { refund: updated, executed: null };
    }

    const isPostExpiry =
      refund.booking.requiresManualReview &&
      (refund.booking.status === BookingStatus.EXPIRED ||
        refund.booking.status === BookingStatus.CANCELLED);

    if (
      !isPostExpiry &&
      !input.allowStartedEventOverride &&
      new Date(refund.booking.event.startsAt) <= now
    ) {
      throw new ConflictError(
        "Event has already started. Pass allowStartedEventOverride=true to override.",
        "EVENT_ALREADY_STARTED"
      );
    }

    const ticketIdList = Array.isArray(refund.ticketIds)
      ? (refund.ticketIds as string[])
      : [];
    for (const t of refund.booking.tickets) {
      if (
        (ticketIdList.length === 0 || ticketIdList.includes(t.id)) &&
        (t.status === TicketStatus.USED || t.checkedInAt !== null)
      ) {
        throw new ConflictError(
          "Cannot approve refund because one or more tickets have already been scanned.",
          "TICKET_ALREADY_SCANNED"
        );
      }
    }

    await prisma.$transaction(async (tx) => {
      const res = await tx.refund.updateMany({
        where: { id: refund.id, status: RefundStatus.REQUESTED },
        data: {
          status: RefundStatus.APPROVED,
          reviewedById: adminUserId,
          reviewedAt: now,
          reviewNote: input.reviewNote?.trim() || null,
        },
      });
      if (res.count === 0) {
        throw new ConflictError("Refund status changed concurrently.");
      }
      await tx.auditLog.create({
        data: {
          userId: adminUserId,
          action: "REFUND_APPROVED",
          entityType: "Refund",
          entityId: refund.id,
          metadata: {
            bookingId: refund.bookingId,
            refundPolicy: refund.refundPolicy,
            reviewNote: input.reviewNote?.trim() || null,
          },
        },
      });
    });

    await NotificationService.notifyRefundDecision({
      refundId: refund.id,
      bookingId: refund.bookingId,
      bookingReference: refund.booking.bookingReference,
      customerUserId: refund.booking.userId,
      customerEmail: refund.booking.customerEmail || refund.booking.user.email,
      customerName:
        refund.booking.customerName ||
        `${refund.booking.user.firstName} ${refund.booking.user.lastName}`.trim(),
      eventTitle: refund.booking.event.title,
      amountKobo: refund.amountKobo,
      decision: "APPROVED",
      reviewNote: input.reviewNote,
    }).catch(() => undefined);

    const executed = await this.executeApprovedRefund(refund.id, adminUserId);
    return { refund: executed.refund, executed };
  }

  /**
   * Executes or verifies an APPROVED, PROCESSING, or FAILED refund with Paystack
   * and posts the corresponding double-entry ledger reversal + ticket/inventory updates.
   */
  static async executeApprovedRefund(refundId: string, actorUserId: string) {
    const refund = await prisma.refund.findUnique({
      where: { id: refundId },
      include: {
        booking: {
          include: {
            user: {
              select: { id: true, email: true, firstName: true, lastName: true },
            },
            event: {
              include: {
                organizer: {
                  select: {
                    id: true,
                    userId: true,
                    organizationName: true,
                    contactEmail: true,
                  },
                },
              },
            },
            tickets: true,
            items: true,
          },
        },
        payment: true,
      },
    });

    if (!refund) {
      throw new NotFoundError("Refund not found.");
    }

    if (refund.status === RefundStatus.COMPLETED) {
      return { refund, alreadyCompleted: true as const };
    }

    if (
      refund.status !== RefundStatus.APPROVED &&
      refund.status !== RefundStatus.PROCESSING &&
      refund.status !== RefundStatus.FAILED
    ) {
      throw new ConflictError(
        `Refund in ${refund.status} status cannot be executed.`,
        "INVALID_REFUND_STATUS"
      );
    }

    const adapter = getPaymentGatewayAdapter("PAYSTACK");
    const gatewayRes =
      refund.status === RefundStatus.PROCESSING && refund.providerRefundReference
        ? await adapter.verifyRefund(refund.providerRefundReference)
        : await adapter.initiateRefund({
            reference: refund.payment.providerReference || refund.paymentId,
            providerTransactionId: refund.payment.providerTransactionId,
            amountMinorUnits: Number(refund.amountKobo),
            currency: refund.currency,
            reason: refund.reason,
          });

    if (
      gatewayRes.currency.toUpperCase() !== refund.currency.toUpperCase() ||
      (gatewayRes.amountMinorUnits > 0 &&
        BigInt(gatewayRes.amountMinorUnits) !== refund.amountKobo)
    ) {
      throw new BadRequestError(
        `Paystack refund amount/currency mismatch: expected ${refund.amountKobo} ${refund.currency}, got ${gatewayRes.amountMinorUnits} ${gatewayRes.currency}.`,
        "REFUND_VERIFICATION_MISMATCH"
      );
    }

    if (gatewayRes.status === "failed") {
      const failed = await prisma.$transaction(async (tx) => {
        const updated = await tx.refund.update({
          where: { id: refund.id },
          data: {
            status: RefundStatus.FAILED,
            providerRefundReference:
              gatewayRes.refundReference || refund.providerRefundReference,
            failureReason:
              gatewayRes.failureReason || "Paystack refund failed",
          },
        });
        await tx.auditLog.create({
          data: {
            userId: actorUserId,
            action: "REFUND_FAILED",
            entityType: "Refund",
            entityId: refund.id,
            metadata: {
              failureReason: updated.failureReason,
              providerRefundReference: updated.providerRefundReference,
            },
          },
        });
        return updated;
      });
      return { refund: failed, gatewayStatus: "failed" as const };
    }

    if (gatewayRes.status === "pending") {
      const processing = await prisma.refund.update({
        where: { id: refund.id },
        data: {
          status: RefundStatus.PROCESSING,
          providerRefundReference: gatewayRes.refundReference,
          failureReason: null,
        },
      });
      return { refund: processing, gatewayStatus: "pending" as const };
    }

    // Gateway confirmed "processed": atomically record reversal journal, tickets, and inventory
    const now = new Date();
    const completed = await prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT id FROM "Payment" WHERE id = ${refund.paymentId} FOR UPDATE`;

        const freshRefund = await tx.refund.findUniqueOrThrow({
          where: { id: refund.id },
        });
        if (freshRefund.status === RefundStatus.COMPLETED) {
          return freshRefund;
        }

        const origJournalTx = await tx.journalTransaction.findFirst({
          where: {
            paymentId: refund.paymentId,
            transactionType: JournalTransactionType.BOOKING_PAYMENT,
          },
          include: {
            entries: {
              include: {
                ledgerAccount: { select: { code: true } },
              },
            },
          },
        });

        let reversalTxId: string | null = null;
        if (origJournalTx && origJournalTx.entries.length >= 2) {
          const isEventCancellation =
            refund.refundPolicy === "EVENT_CANCELLATION";
          const useFullReversal =
            !refund.isPartial &&
            !isEventCancellation &&
            refund.platformCommissionReversedKobo ===
              (refund.payment.platformCommissionKobo ?? 0n);

          if (useFullReversal) {
            const rev = await LedgerService.postReversalTransaction(
              {
                idempotencyKey: `rev:refund:${refund.id}`,
                originalTransactionId: origJournalTx.id,
                reversalScope: "FULL",
                description: `Full refund ${gatewayRes.refundReference} for ${refund.booking.bookingReference}`,
                createdById: actorUserId,
              },
              tx
            );
            reversalTxId = rev.transaction.id;
          } else {
            // Partial or Event-Cancellation reversal:
            // - Under EVENT_CANCELLATION, platformCommissionReversedKobo is 0n so platform commission
            //   receivable/revenue is retained and ONLY organizer legs are reversed.
            const commissionCodes = new Set<string>([
              SYSTEM_LEDGER_ACCOUNTS.PAYSTACK_UNSETTLED_RECEIVABLE.code,
              SYSTEM_LEDGER_ACCOUNTS.PLATFORM_COMMISSION_REVENUE.code,
            ]);
            const partialEntries: Array<{
              ledgerAccountId: string;
              direction: JournalDirection;
              amountKobo: bigint;
            }> = [];

            for (const oe of origJournalTx.entries) {
              const oppDir =
                oe.direction === JournalDirection.DEBIT
                  ? JournalDirection.CREDIT
                  : JournalDirection.DEBIT;
              const isCommissionLeg = commissionCodes.has(oe.ledgerAccount.code);
              const amt = isCommissionLeg
                ? refund.platformCommissionReversedKobo
                : refund.organizerProceedsReversedKobo;

              if (amt > 0n) {
                partialEntries.push({
                  ledgerAccountId: oe.ledgerAccountId,
                  direction: oppDir,
                  amountKobo: amt,
                });
              }
            }

            if (partialEntries.length >= 2) {
              const rev = await LedgerService.postReversalTransaction(
                {
                  idempotencyKey: `rev:refund:${refund.id}`,
                  originalTransactionId: origJournalTx.id,
                  reversalScope: "PARTIAL",
                  description: `${isEventCancellation ? "Event cancellation face-value" : "Partial"} refund ${gatewayRes.refundReference} for ${refund.booking.bookingReference}`,
                  createdById: actorUserId,
                  metadata: {
                    refundPolicy: refund.refundPolicy,
                    commissionRetained: isEventCancellation,
                    manualSettlementNote: isEventCancellation
                      ? "Organizer settled funds are not auto-clawed back or deducted from future bookings; reconcile manually if already settled."
                      : undefined,
                  },
                  entries: partialEntries,
                },
                tx
              );
              reversalTxId = rev.transaction.id;
            }
          }
        }

        // Invalidate affected tickets only after Paystack confirms "processed"
        const targetIds = Array.isArray(refund.ticketIds)
          ? (refund.ticketIds as string[])
          : [];
        const ticketsToRefund =
          targetIds.length > 0
            ? refund.booking.tickets.filter((t) => targetIds.includes(t.id))
            : refund.booking.tickets.filter(
                (t) => t.status !== TicketStatus.REFUNDED
              );

        if (ticketsToRefund.length > 0) {
          await tx.individualTicket.updateMany({
            where: {
              id: { in: ticketsToRefund.map((t) => t.id) },
              status: { not: TicketStatus.REFUNDED },
            },
            data: { status: TicketStatus.REFUNDED },
          });

          // Never restore inventory for CANCELLED events or EXPIRED/CANCELLED bookings
          const shouldRestoreInventory =
            refund.booking.status === BookingStatus.CONFIRMED &&
            refund.booking.event.status !== EventStatus.CANCELLED;

          if (shouldRestoreInventory) {
            const restoreByType = new Map<string, number>();
            for (const t of ticketsToRefund) {
              restoreByType.set(
                t.ticketTypeId,
                (restoreByType.get(t.ticketTypeId) ?? 0) + 1
              );
            }
            await restoreRefundedInventory(
              tx,
              Array.from(restoreByType.entries()).map(
                ([ticketTypeId, quantity]) => ({ ticketTypeId, quantity })
              )
            );
          }
        }

        const allCompleted = await tx.refund.findMany({
          where: {
            paymentId: refund.paymentId,
            status: RefundStatus.COMPLETED,
          },
          select: { amountKobo: true },
        });
        const totalCompletedAfter =
          allCompleted.reduce((s, r) => s + r.amountKobo, 0n) +
          refund.amountKobo;
        const paymentTotalKobo =
          refund.payment.amountKobo ??
          BigInt(toMinorUnits(refund.payment.amount.toString()));

        const remainingValidTickets = await tx.individualTicket.count({
          where: {
            bookingId: refund.bookingId,
            status: { not: TicketStatus.REFUNDED },
          },
        });

        const isFullyRefundedForBooking =
          totalCompletedAfter >= paymentTotalKobo ||
          (refund.booking.tickets.length > 0 && remainingValidTickets === 0) ||
          (refund.booking.requiresManualReview &&
            refund.booking.status === BookingStatus.EXPIRED);

        if (isFullyRefundedForBooking) {
          await tx.payment.update({
            where: { id: refund.paymentId },
            data: { status: PaymentStatus.REFUNDED, refundedAt: now },
          });
          await tx.booking.update({
            where: { id: refund.bookingId },
            data: {
              status: BookingStatus.REFUNDED,
              refundedAt: now,
              requiresManualReview: false,
            },
          });
        }

        const updatedRefund = await tx.refund.update({
          where: { id: refund.id },
          data: {
            status: RefundStatus.COMPLETED,
            providerRefundReference: gatewayRes.refundReference,
            journalTransactionId: reversalTxId,
            failureReason: null,
            processedAt: now,
          },
        });

        await tx.auditLog.create({
          data: {
            userId: actorUserId,
            action: "REFUND_COMPLETED",
            entityType: "Refund",
            entityId: refund.id,
            metadata: {
              bookingId: refund.bookingId,
              paymentId: refund.paymentId,
              refundPolicy: refund.refundPolicy,
              amountKobo: refund.amountKobo.toString(),
              commissionRetainedKobo:
                refund.refundPolicy === "EVENT_CANCELLATION"
                  ? (refund.payment.platformCommissionKobo ?? 0n).toString()
                  : "0",
              isPartial: refund.isPartial,
              providerRefundReference: gatewayRes.refundReference,
              journalTransactionId: reversalTxId,
            },
          },
        });

        return updatedRefund;
      },
      { maxWait: 10000, timeout: 30000 }
    );

    await NotificationService.notifyRefundCompleted({
      refundId: completed.id,
      bookingId: refund.bookingId,
      bookingReference: refund.booking.bookingReference,
      customerUserId: refund.booking.userId,
      customerEmail: refund.booking.customerEmail || refund.booking.user.email,
      customerName:
        refund.booking.customerName ||
        `${refund.booking.user.firstName} ${refund.booking.user.lastName}`.trim(),
      organizerId: refund.organizerId,
      organizerUserId: refund.booking.event.organizer.userId,
      organizerEmail: refund.booking.event.organizer.contactEmail,
      eventTitle: refund.booking.event.title,
      amountKobo: completed.amountKobo,
      providerRefundReference:
        completed.providerRefundReference || gatewayRes.refundReference,
    }).catch(() => undefined);

    return { refund: completed, gatewayStatus: "processed" as const };
  }

  /**
   * Explicitly initiated by SUPER_ADMIN for a CANCELLED event.
   * Uses the EVENT_CANCELLATION policy (ticket face value only; platform commission retained;
   * no automatic organizer clawback; cancelled-event inventory is never restored).
   * Idempotent per booking and safe to retry for failed items.
   */
  static async initiateEventCancellationRefunds(
    adminUserId: string,
    eventId: string,
    options?: { reason?: string }
  ) {
    const event = await prisma.event.findUnique({
      where: { id: eventId },
      select: {
        id: true,
        title: true,
        status: true,
        organizerId: true,
      },
    });

    if (!event) {
      throw new NotFoundError("Event not found.");
    }

    if (event.status !== EventStatus.CANCELLED) {
      throw new ConflictError(
        `Event must be in CANCELLED status before initiating cancellation refunds (current status: ${event.status}).`,
        "EVENT_NOT_CANCELLED"
      );
    }

    const bookings = await prisma.booking.findMany({
      where: {
        eventId: event.id,
        status: BookingStatus.CONFIRMED,
      },
      include: {
        tickets: true,
        payments: {
          where: {
            status: PaymentStatus.COMPLETED,
            provider: "PAYSTACK",
          },
          orderBy: { createdAt: "desc" },
        },
        refunds: true,
      },
      orderBy: { createdAt: "asc" },
    });

    const summary = {
      eventId: event.id,
      eventTitle: event.title,
      totalBookingsScanned: bookings.length,
      completed: 0,
      processing: 0,
      failed: 0,
      skipped: 0,
      items: [] as Array<{
        bookingId: string;
        bookingReference: string;
        refundId?: string;
        status: string;
        amountKobo?: string;
        error?: string;
      }>,
    };

    const reason =
      options?.reason?.trim() ||
      `Event cancelled: ${event.title} (face-value refund)`;

    for (const booking of bookings) {
      const payment = booking.payments[0];
      if (!payment) {
        summary.skipped++;
        summary.items.push({
          bookingId: booking.id,
          bookingReference: booking.bookingReference,
          status: "SKIPPED_NO_COMPLETED_PAYSTACK_PAYMENT",
        });
        continue;
      }

      const idempotencyKey = `cancel_event:${event.id}:booking:${booking.id}`;
      const existingByKey = await prisma.refund.findUnique({
        where: { idempotencyKey },
      });

      if (existingByKey) {
        if (existingByKey.status === RefundStatus.COMPLETED) {
          summary.skipped++;
          summary.items.push({
            bookingId: booking.id,
            bookingReference: booking.bookingReference,
            refundId: existingByKey.id,
            status: "ALREADY_COMPLETED",
            amountKobo: existingByKey.amountKobo.toString(),
          });
          continue;
        }
        if (
          existingByKey.status === RefundStatus.PROCESSING ||
          existingByKey.status === RefundStatus.FAILED ||
          existingByKey.status === RefundStatus.APPROVED
        ) {
          try {
            const retried = await this.executeApprovedRefund(
              existingByKey.id,
              adminUserId
            );
            if (retried.refund.status === RefundStatus.COMPLETED) {
              summary.completed++;
            } else if (retried.refund.status === RefundStatus.PROCESSING) {
              summary.processing++;
            } else {
              summary.failed++;
            }
            summary.items.push({
              bookingId: booking.id,
              bookingReference: booking.bookingReference,
              refundId: retried.refund.id,
              status: retried.refund.status,
              amountKobo: retried.refund.amountKobo.toString(),
              error: retried.refund.failureReason ?? undefined,
            });
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            summary.failed++;
            summary.items.push({
              bookingId: booking.id,
              bookingReference: booking.bookingReference,
              refundId: existingByKey.id,
              status: "FAILED",
              error: msg,
            });
          }
          continue;
        }
      }

      const eligibleTickets = booking.tickets.filter(
        (t) => t.status === TicketStatus.VALID && t.checkedInAt === null
      );

      if (booking.tickets.length > 0 && eligibleTickets.length === 0) {
        summary.skipped++;
        summary.items.push({
          bookingId: booking.id,
          bookingReference: booking.bookingReference,
          status: "SKIPPED_NO_ELIGIBLE_UNSCANNED_TICKETS",
        });
        continue;
      }

      const paymentAmountKobo =
        payment.amountKobo ?? BigInt(toMinorUnits(payment.amount.toString()));
      const paymentCommissionKobo =
        payment.platformCommissionKobo ?? booking.platformFeeKobo ?? 0n;
      const paymentOrganizerProceedsKobo =
        payment.organizerProceedsKobo ??
        booking.organizerProceedsKobo ??
        paymentAmountKobo - paymentCommissionKobo;

      const priorRefundedKobo = booking.refunds
        .filter((r) => ACTIVE_OR_COMPLETED_REFUND_STATUSES.includes(r.status))
        .reduce((s, r) => s + r.amountKobo, 0n);

      try {
        const calc = this.computeRefundAmounts({
          paymentAmountKobo,
          paymentCommissionKobo,
          paymentOrganizerProceedsKobo,
          priorRefundedKobo,
          tickets: booking.tickets,
          requestedTicketIds:
            eligibleTickets.length > 0
              ? eligibleTickets.map((t) => t.id)
              : undefined,
          feePayer: payment.feePayer ?? booking.feePayer ?? null,
          refundPolicy: "EVENT_CANCELLATION",
        });

        const now = new Date();
        const createdRefund = await prisma.$transaction(async (tx) => {
          const created = await tx.refund.create({
            data: {
              bookingId: booking.id,
              paymentId: payment.id,
              organizerId: event.organizerId,
              requestedById: adminUserId,
              reviewedById: adminUserId,
              amountKobo: calc.amountKobo,
              platformCommissionReversedKobo: 0n,
              organizerProceedsReversedKobo: calc.organizerReversedKobo,
              currency: payment.currency,
              refundPolicy: "EVENT_CANCELLATION",
              isPartial: calc.isPartial,
              status: RefundStatus.APPROVED,
              reason,
              reviewNote:
                "Event-cancellation face-value refund; platform commission retained. Settled organizer funds are not auto-deducted.",
              idempotencyKey,
              ticketIds:
                calc.targetTicketIds.length > 0
                  ? calc.targetTicketIds
                  : undefined,
              reviewedAt: now,
            },
          });

          await tx.auditLog.create({
            data: {
              userId: adminUserId,
              action: "EVENT_CANCELLATION_REFUND_INITIATED",
              entityType: "Refund",
              entityId: created.id,
              metadata: {
                eventId: event.id,
                bookingId: booking.id,
                amountKobo: calc.amountKobo.toString(),
                commissionRetainedKobo: paymentCommissionKobo.toString(),
              },
            },
          });

          return created;
        });

        const executed = await this.executeApprovedRefund(
          createdRefund.id,
          adminUserId
        );
        if (executed.refund.status === RefundStatus.COMPLETED) {
          summary.completed++;
        } else if (executed.refund.status === RefundStatus.PROCESSING) {
          summary.processing++;
        } else {
          summary.failed++;
        }
        summary.items.push({
          bookingId: booking.id,
          bookingReference: booking.bookingReference,
          refundId: executed.refund.id,
          status: executed.refund.status,
          amountKobo: executed.refund.amountKobo.toString(),
          error: executed.refund.failureReason ?? undefined,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        summary.failed++;
        summary.items.push({
          bookingId: booking.id,
          bookingReference: booking.bookingReference,
          status: "FAILED",
          error: msg,
        });
      }
    }

    return summary;
  }
}
