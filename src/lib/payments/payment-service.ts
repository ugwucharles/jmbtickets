import crypto from "crypto";
import {
  BookingStatus,
  JournalDirection,
  JournalTransactionType,
  LedgerAccountType,
  PaymentProvider,
  PaymentStatus,
  Prisma,
  TicketStatus,
  UserRole,
} from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
} from "@/lib/api/api-error";
import {
  commitReservedInventory,
  releaseReservedInventory,
  restoreRefundedInventory,
} from "@/lib/inventory/inventory-manager";
import { BookingService } from "@/lib/bookings/booking-service";
import {
  TicketIssuanceService,
  TicketIssuanceOptions,
} from "@/lib/tickets/ticket-issuance-service";
import {
  getPaymentGatewayAdapter,
  SupportedGatewayProvider,
} from "@/lib/payments/payment-providers";
import { toMinorUnits } from "@/lib/utils";
import { InitializePaymentInput } from "@/lib/validations/payment.schema";
import {
  LedgerService,
  SYSTEM_LEDGER_ACCOUNTS,
  getOrganizerSubaccountMemoCode,
} from "@/lib/finance/ledger-service";
import { NotificationService } from "@/lib/notifications/notification-service";

export interface PaymentVerificationOptions extends TicketIssuanceOptions {
  actor?: {
    id: string;
    role: UserRole;
    organizerProfile?: { id: string } | null;
  };
  providerOverride?: SupportedGatewayProvider;
  providerTransactionId?: string;
  checkRefundStatus?: boolean;
  now?: Date;
}

export class PaymentService {
  /**
   * Resolves the organizer's payment account for the selected provider.
   * - Strictly verifies ownership (`organizerId`), provider match, verification, payout eligibility, and currency.
   * - Never routes to another organizer's account or a mismatched provider.
   */
  static async resolveOrganizerPaymentAccount(
    organizerId: string,
    provider: SupportedGatewayProvider,
    currency: string
  ): Promise<{
    paymentAccountId: string | null;
    subaccountCode: string | null;
    routingMode: "ORGANIZER_SUBACCOUNT" | "PLATFORM_ESCROW_UNCONFIGURED_ORGANIZER";
  }> {
    const allAccounts = await prisma.paymentAccount.findMany({
      where: { organizerId },
      orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
    });

    if (allAccounts.length === 0) {
      return {
        paymentAccountId: null,
        subaccountCode: null,
        routingMode: "PLATFORM_ESCROW_UNCONFIGURED_ORGANIZER",
      };
    }

    const matchingProviderAccounts = allAccounts.filter(
      (acc) => acc.provider === provider
    );

    if (matchingProviderAccounts.length === 0) {
      throw new BadRequestError(
        `This event's organizer has configured payout accounts on another gateway, not ${provider}. Please choose a supported gateway configured by the organizer.`,
        "ORGANIZER_PAYMENT_ACCOUNT_PROVIDER_MISMATCH"
      );
    }

    const eligibleAccount = matchingProviderAccounts.find(
      (acc) =>
        acc.isVerified &&
        acc.isPayoutEligible &&
        acc.currency.toUpperCase() === currency.toUpperCase()
    );

    if (!eligibleAccount) {
      const hasWrongCurrency = matchingProviderAccounts.some(
        (acc) =>
          acc.isVerified &&
          acc.isPayoutEligible &&
          acc.currency.toUpperCase() !== currency.toUpperCase()
      );
      if (hasWrongCurrency) {
        throw new BadRequestError(
          `Organizer's ${provider} account currency does not match booking currency (${currency}).`,
          "ORGANIZER_PAYMENT_ACCOUNT_CURRENCY_MISMATCH"
        );
      }

      throw new BadRequestError(
        `Organizer's ${provider} payment account is not verified or eligible to receive payments yet.`,
        "ORGANIZER_PAYMENT_ACCOUNT_INELIGIBLE"
      );
    }

    return {
      paymentAccountId: eligibleAccount.id,
      subaccountCode: eligibleAccount.providerAccountId,
      routingMode: "ORGANIZER_SUBACCOUNT",
    };
  }

  /**
   * Initializes a Paystack or Flutterwave checkout session for a PENDING booking.
   * - Enforces ownership, expiry, authoritative server-side totals, and idempotency on repeated refreshes.
   */
  static async initializePayment(
    userId: string,
    input: InitializePaymentInput,
    appBaseUrl: string,
    now: Date = new Date()
  ) {
    const booking = await prisma.booking.findUnique({
      where: { id: input.bookingId },
      include: {
        user: {
          select: { id: true, email: true, firstName: true, lastName: true },
        },
        event: {
          select: {
            id: true,
            title: true,
            organizerId: true,
            currency: true,
          },
        },
        items: true,
        payments: {
          orderBy: { createdAt: "desc" },
        },
      },
    });

    if (!booking) {
      throw new NotFoundError("Booking not found.");
    }

    if (booking.userId !== userId) {
      throw new ForbiddenError(
        "Access denied: You can only pay for your own bookings."
      );
    }

    if (booking.status === BookingStatus.CONFIRMED) {
      throw new ConflictError(
        "This booking has already been paid and confirmed.",
        "BOOKING_ALREADY_CONFIRMED"
      );
    }

    if (booking.status !== BookingStatus.PENDING) {
      throw new ConflictError(
        `Cannot initialize payment for a booking in ${booking.status} status.`,
        "INVALID_BOOKING_STATUS"
      );
    }

    if (booking.expiresAt && new Date(booking.expiresAt) <= now) {
      await BookingService.expirePendingBooking(
        booking.id,
        now,
        "EXPIRED_BEFORE_PAYMENT_INIT"
      );
      throw new ConflictError(
        "Your booking hold has expired and the reserved tickets have been released. Please start a new booking.",
        "BOOKING_EXPIRED"
      );
    }

    if (booking.items.length === 0 || booking.expectedTicketCount <= 0) {
      throw new BadRequestError("Booking has no ticket items to pay for.");
    }

    const amountMinorUnits = toMinorUnits(booking.totalAmount.toString());
    if (amountMinorUnits <= 0) {
      throw new BadRequestError(
        "This booking has zero payable balance. Confirm as a free booking instead of initializing a payment gateway.",
        "ZERO_AMOUNT_BOOKING"
      );
    }

    // Reuse active pending payment session for the same booking + provider (prevents duplicates on page refresh)
    const existingPending = booking.payments.find(
      (p) =>
        p.provider === input.provider &&
        p.status === PaymentStatus.PENDING &&
        Boolean(p.checkoutUrl) &&
        toMinorUnits(p.amount.toString()) === amountMinorUnits &&
        p.currency === booking.currency
    );

    if (existingPending && existingPending.checkoutUrl) {
      return {
        paymentId: existingPending.id,
        bookingId: booking.id,
        bookingReference: booking.bookingReference,
        provider: existingPending.provider,
        reference: existingPending.providerReference || existingPending.idempotencyKey,
        checkoutUrl: existingPending.checkoutUrl,
        amount: Number(existingPending.amount).toFixed(2),
        currency: existingPending.currency,
        reusedExistingSession: true,
      };
    }

    // Resolve & validate organizer payment account
    const accountResolution = await this.resolveOrganizerPaymentAccount(
      booking.event.organizerId,
      input.provider,
      booking.currency
    );

    const referenceSuffix = crypto.randomBytes(4).toString("hex").toUpperCase();
    const providerReference = `${booking.bookingReference}-${input.provider.slice(0, 3)}-${referenceSuffix}`;
    const idempotencyKey = `init:${booking.id}:${input.provider}:${referenceSuffix}`;

    const customerEmail = booking.customerEmail || booking.user.email;
    const customerName =
      booking.customerName ||
      `${booking.user.firstName} ${booking.user.lastName}`.trim();

    const callbackUrl = `${appBaseUrl.replace(/\/+$/, "")}/bookings/${booking.id}?verify=1&provider=${input.provider}&reference=${encodeURIComponent(providerReference)}`;

    const paymentRecord = await prisma.payment.create({
      data: {
        bookingId: booking.id,
        amount: booking.totalAmount,
        amountKobo: BigInt(amountMinorUnits),
        feePayer: booking.feePayer ?? null,
        commissionRateBps: booking.commissionRateBps ?? null,
        commissionFlatFeeKobo: booking.commissionFlatFeeKobo ?? null,
        platformCommissionKobo: booking.platformFeeKobo ?? 0n,
        organizerProceedsKobo: booking.organizerProceedsKobo ?? BigInt(amountMinorUnits),
        paystackBearer: "account",
        routingMode: accountResolution.routingMode,
        currency: booking.currency,
        provider: input.provider as PaymentProvider,
        providerReference,
        idempotencyKey,
        paymentAccountId: accountResolution.paymentAccountId,
        subaccountCode: accountResolution.subaccountCode,
        status: PaymentStatus.PENDING,
        metadata: {
          routingMode: accountResolution.routingMode,
          bookingReference: booking.bookingReference,
          eventId: booking.eventId,
        },
      },
    });

    const adapter = getPaymentGatewayAdapter(input.provider);

    try {
      const initRes = await adapter.initializeTransaction({
        reference: providerReference,
        amountMinorUnits,
        currency: booking.currency,
        customerEmail,
        customerName,
        customerPhone: booking.customerPhone || undefined,
        callbackUrl,
        subaccountCode: accountResolution.subaccountCode || undefined,
        transactionChargeMinorUnits:
          booking.platformFeeKobo !== null
            ? Number(booking.platformFeeKobo)
            : undefined,
        bearer: accountResolution.subaccountCode ? "account" : undefined,
        metadata: {
          bookingId: booking.id,
          bookingReference: booking.bookingReference,
          eventId: booking.eventId,
          organizerId: booking.event.organizerId,
          expectedTicketCount: booking.expectedTicketCount,
        },
      });

      const updatedPayment = await prisma.payment.update({
        where: { id: paymentRecord.id },
        data: {
          providerReference: initRes.reference,
          checkoutUrl: initRes.checkoutUrl,
          metadata: {
            routingMode: accountResolution.routingMode,
            bookingReference: booking.bookingReference,
            eventId: booking.eventId,
            accessCode: initRes.accessCode || null,
          },
        },
      });

      return {
        paymentId: updatedPayment.id,
        bookingId: booking.id,
        bookingReference: booking.bookingReference,
        provider: updatedPayment.provider,
        reference: updatedPayment.providerReference || providerReference,
        checkoutUrl: initRes.checkoutUrl,
        amount: Number(updatedPayment.amount).toFixed(2),
        currency: updatedPayment.currency,
        organizerRoutingMode: accountResolution.routingMode,
        reusedExistingSession: false,
      };
    } catch (err) {
      const failureReason =
        err instanceof Error ? err.message : "Gateway initialization error";
      await prisma.payment.update({
        where: { id: paymentRecord.id },
        data: {
          status: PaymentStatus.FAILED,
          failureReason,
        },
      });
      throw err;
    }
  }

  /**
   * Confirms a zero-amount (Free Admission) PENDING booking and issues IndividualTicket records.
   */
  static async confirmFreeBooking(
    bookingId: string,
    userId: string,
    options?: TicketIssuanceOptions
  ) {
    const now = new Date();
    const booking = await prisma.booking.findUnique({
      where: { id: bookingId },
      include: { items: true },
    });

    if (!booking) {
      throw new NotFoundError("Booking not found.");
    }
    if (booking.userId !== userId) {
      throw new ForbiddenError("You do not own this booking.");
    }
    if (toMinorUnits(booking.totalAmount.toString()) !== 0) {
      throw new BadRequestError(
        "Paid bookings cannot be confirmed without verified payment.",
        "PAYMENT_REQUIRED"
      );
    }

    if (booking.status === BookingStatus.PENDING) {
      if (booking.expiresAt && booking.expiresAt <= now) {
        await BookingService.expirePendingBooking(booking.id, now);
        throw new ConflictError("Booking hold expired.", "BOOKING_EXPIRED");
      }

      await prisma.$transaction(async (tx) => {
        const updated = await tx.booking.updateMany({
          where: { id: booking.id, status: BookingStatus.PENDING },
          data: { status: BookingStatus.CONFIRMED, confirmedAt: now },
        });
        if (updated.count === 1 && booking.items.length > 0) {
          await commitReservedInventory(
            tx,
            booking.items.map((item) => ({
              ticketTypeId: item.ticketTypeId,
              quantity: item.quantity,
            }))
          );
        }
      }, { maxWait: 10000, timeout: 15000 });
    } else if (booking.status !== BookingStatus.CONFIRMED) {
      throw new ConflictError(`Booking is ${booking.status}.`);
    }

    return TicketIssuanceService.issueTicketsForConfirmedBooking(
      booking.id,
      options
    );
  }

  /**
   * Server-side payment verification & idempotent confirmation-to-ticket pipeline.
   * - Never trusts browser redirect parameters alone; always verifies directly against the provider API.
   * - Validates reference, transaction status, amount, currency, booking metadata, and subaccount.
   * - Preserves successful payment even if ticket issuance throws, enabling safe recovery.
   */
  static async verifyAndProcessPayment(
    reference: string,
    options?: PaymentVerificationOptions
  ) {
    const now = options?.now || new Date();

    const payment = await prisma.payment.findFirst({
      where: {
        OR: [
          { providerReference: reference },
          ...(options?.providerTransactionId
            ? [{ providerTransactionId: options.providerTransactionId }]
            : []),
        ],
      },
      include: {
        booking: {
          include: {
            items: true,
            tickets: true,
          },
        },
      },
    });

    if (!payment) {
      throw new NotFoundError(
        `No payment record found for reference "${reference}".`
      );
    }

    if (options?.actor) {
      const isAdmin =
        options.actor.role === UserRole.ADMIN ||
        options.actor.role === UserRole.SUPER_ADMIN;
      if (!isAdmin && payment.booking.userId !== options.actor.id) {
        throw new ForbiddenError(
          "Access denied: You do not have permission to verify this payment."
        );
      }
    }

    if (
      options?.providerOverride &&
      payment.provider !== options.providerOverride
    ) {
      throw new BadRequestError(
        `Payment provider mismatch: expected ${payment.provider}, got ${options.providerOverride}.`,
        "PROVIDER_MISMATCH"
      );
    }

    // Idempotent fast-path if already completed and all tickets issued
    // (Bypassed when explicitly checking for an incoming refund/reversal event)
    if (
      !options?.checkRefundStatus &&
      payment.status === PaymentStatus.COMPLETED &&
      payment.booking.status === BookingStatus.CONFIRMED &&
      payment.booking.ticketsIssued
    ) {
      return {
        outcome: "CONFIRMED_AND_ISSUED" as const,
        paymentId: payment.id,
        bookingId: payment.bookingId,
        bookingReference: payment.booking.bookingReference,
        paymentStatus: PaymentStatus.COMPLETED,
        bookingStatus: BookingStatus.CONFIRMED,
        ticketsIssued: true,
        ticketCount: payment.booking.tickets.length,
        alreadyProcessed: true,
      };
    }

    // Recovery fast-path: Payment already verified COMPLETED, but ticket issuance previously failed
    if (
      payment.status === PaymentStatus.COMPLETED &&
      payment.booking.status === BookingStatus.CONFIRMED &&
      !payment.booking.ticketsIssued
    ) {
      const issuance = await TicketIssuanceService.issueTicketsForConfirmedBooking(
        payment.bookingId,
        options
      );
      return {
        outcome: "CONFIRMED_AND_ISSUED" as const,
        paymentId: payment.id,
        bookingId: payment.bookingId,
        bookingReference: payment.booking.bookingReference,
        paymentStatus: PaymentStatus.COMPLETED,
        bookingStatus: BookingStatus.CONFIRMED,
        ticketsIssued: true,
        ticketCount: issuance.tickets.length,
        recoveredFromFailure: true,
        emailDispatch: issuance.emailDispatch,
      };
    }

    const gatewayProvider = payment.provider as SupportedGatewayProvider;
    const adapter = getPaymentGatewayAdapter(gatewayProvider);

    const verifyRes = await adapter.verifyTransaction(
      payment.providerReference || reference,
      options?.providerTransactionId || payment.providerTransactionId || undefined
    );

    // 1. Verify provider reference matches
    if (
      payment.providerReference &&
      verifyRes.reference !== payment.providerReference
    ) {
      throw new BadRequestError(
        `Transaction reference mismatch: expected ${payment.providerReference}, received ${verifyRes.reference}.`,
        "REFERENCE_MISMATCH"
      );
    }

    // 2. Verify currency matches
    if (verifyRes.currency.toUpperCase() !== payment.currency.toUpperCase()) {
      await prisma.auditLog.create({
        data: {
          userId: payment.booking.userId,
          action: "PAYMENT_CURRENCY_MISMATCH",
          entityType: "Payment",
          entityId: payment.id,
          metadata: {
            expectedCurrency: payment.currency,
            actualCurrency: verifyRes.currency,
            reference: verifyRes.reference,
          },
        },
      });
      throw new BadRequestError(
        `Payment currency mismatch: expected ${payment.currency}, received ${verifyRes.currency}.`,
        "CURRENCY_MISMATCH"
      );
    }

    // 3. Verify metadata booking identifiers if returned by gateway
    if (
      verifyRes.bookingIdFromMeta &&
      verifyRes.bookingIdFromMeta !== payment.bookingId
    ) {
      throw new BadRequestError(
        "Verified transaction bookingId metadata does not match target booking.",
        "BOOKING_METADATA_MISMATCH"
      );
    }

    if (
      verifyRes.bookingReferenceFromMeta &&
      verifyRes.bookingReferenceFromMeta !== payment.booking.bookingReference
    ) {
      throw new BadRequestError(
        "Verified transaction bookingReference metadata does not match target booking.",
        "BOOKING_REFERENCE_MISMATCH"
      );
    }

    // 4. Verify organizer subaccount destination when subaccount routing was configured
    if (
      payment.subaccountCode &&
      verifyRes.subaccountCode &&
      verifyRes.subaccountCode !== payment.subaccountCode
    ) {
      throw new BadRequestError(
        "Verified transaction destination subaccount does not match expected organizer payment account.",
        "SUBACCOUNT_MISMATCH"
      );
    }

    // Handle non-success statuses cleanly
    if (verifyRes.status === "pending") {
      return {
        outcome: "PENDING" as const,
        paymentId: payment.id,
        bookingId: payment.bookingId,
        bookingReference: payment.booking.bookingReference,
        paymentStatus: PaymentStatus.PENDING,
        bookingStatus: payment.booking.status,
        ticketsIssued: false,
      };
    }

    if (verifyRes.status === "failed" || verifyRes.status === "abandoned") {
      await prisma.$transaction(async (tx) => {
        await tx.payment.updateMany({
          where: {
            id: payment.id,
            status: PaymentStatus.PENDING,
          },
          data: {
            status: PaymentStatus.FAILED,
            providerTransactionId: verifyRes.providerTransactionId,
            paymentMethod: verifyRes.paymentMethod || null,
            failureReason:
              verifyRes.failureReason || `Payment ${verifyRes.status}`,
          },
        });

        // Release reserved inventory if booking is still PENDING
        const updatedBooking = await tx.booking.updateMany({
          where: {
            id: payment.bookingId,
            status: BookingStatus.PENDING,
          },
          data: {
            status: BookingStatus.EXPIRED,
            expiredAt: now,
          },
        });

        if (updatedBooking.count === 1 && payment.booking.items.length > 0) {
          await releaseReservedInventory(
            tx,
            payment.booking.items.map((item) => ({
              ticketTypeId: item.ticketTypeId,
              quantity: item.quantity,
            }))
          );
        }
      }, { maxWait: 10000, timeout: 15000 });

      await NotificationService.notifyPaymentFailed({
        paymentId: payment.id,
        bookingId: payment.bookingId,
        bookingReference: payment.booking.bookingReference,
        customerUserId: payment.booking.userId,
        customerEmail: payment.booking.customerEmail || "",
        customerName: payment.booking.customerName || "Customer",
        eventTitle: "your event booking",
        amountKobo: BigInt(toMinorUnits(payment.amount.toString())),
        reason: verifyRes.failureReason || `Payment ${verifyRes.status}`,
      }).catch(() => undefined);

      return {
        outcome: "FAILED" as const,
        paymentId: payment.id,
        bookingId: payment.bookingId,
        bookingReference: payment.booking.bookingReference,
        paymentStatus: PaymentStatus.FAILED,
        bookingStatus: BookingStatus.EXPIRED,
        ticketsIssued: false,
        failureReason: verifyRes.failureReason || `Payment ${verifyRes.status}`,
      };
    }

    if (verifyRes.status === "refunded") {
      const refunded = await this.confirmVerifiedRefund({
        bookingId: payment.bookingId,
        paymentReference: payment.providerReference || reference,
        providerRefundReference: verifyRes.providerTransactionId,
        actorUserId: options?.actor?.id,
        reason: "Verified refunded status from payment provider",
      });
      return {
        outcome: "REFUNDED" as const,
        paymentId: payment.id,
        bookingId: payment.bookingId,
        bookingReference: payment.booking.bookingReference,
        paymentStatus: PaymentStatus.REFUNDED,
        bookingStatus: refunded.bookingStatus,
        ticketsIssued: false,
      };
    }

    // 5. Status === "success": Strictly verify exact minor-unit amount
    const expectedMinor = toMinorUnits(payment.amount.toString());
    if (verifyRes.amountMinorUnits !== expectedMinor) {
      await prisma.$transaction(async (tx) => {
        await tx.payment.update({
          where: { id: payment.id },
          data: {
            status: PaymentStatus.DISPUTED,
            providerTransactionId: verifyRes.providerTransactionId,
            failureReason: `Amount mismatch: expected ${expectedMinor} minor units, provider reported ${verifyRes.amountMinorUnits}.`,
          },
        });
        await tx.booking.update({
          where: { id: payment.bookingId },
          data: {
            requiresManualReview: true,
            issuanceError: "Payment amount verification mismatch.",
          },
        });
        await tx.auditLog.create({
          data: {
            userId: payment.booking.userId,
            action: "PAYMENT_AMOUNT_MISMATCH",
            entityType: "Payment",
            entityId: payment.id,
            metadata: {
              expectedMinor,
              actualMinor: verifyRes.amountMinorUnits,
              currency: payment.currency,
            },
          },
        });
      }, { maxWait: 10000, timeout: 15000 });

      throw new BadRequestError(
        `Payment amount verification failed: expected ${expectedMinor} minor units, received ${verifyRes.amountMinorUnits}.`,
        "AMOUNT_MISMATCH"
      );
    }

    // 6 & 7. Atomically lock Booking row to serialize against concurrent expiration or cancellation,
    // then either flag post-expiry/post-cancel payment OR confirm booking & commit inventory.
    const txOutcome = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT id FROM "Booking" WHERE id = ${payment.bookingId} FOR UPDATE`;

      const freshBooking = await tx.booking.findUniqueOrThrow({
        where: { id: payment.bookingId },
        include: { items: true },
      });

      const bookingIsAlreadyExpiredOrCancelled =
        freshBooking.status === BookingStatus.EXPIRED ||
        freshBooking.status === BookingStatus.CANCELLED ||
        (freshBooking.status === BookingStatus.PENDING &&
          freshBooking.expiresAt !== null &&
          new Date(freshBooking.expiresAt) <= now);

      if (bookingIsAlreadyExpiredOrCancelled) {
        // If still PENDING past expiresAt, expire it and release reserved inventory once
        if (freshBooking.status === BookingStatus.PENDING) {
          const expiredRes = await tx.booking.updateMany({
            where: { id: payment.bookingId, status: BookingStatus.PENDING },
            data: { status: BookingStatus.EXPIRED, expiredAt: now },
          });
          if (expiredRes.count === 1 && freshBooking.items.length > 0) {
            await releaseReservedInventory(
              tx,
              freshBooking.items.map((item) => ({
                ticketTypeId: item.ticketTypeId,
                quantity: item.quantity,
              }))
            );
          }
        }

        await tx.payment.update({
          where: { id: payment.id },
          data: {
            status: PaymentStatus.COMPLETED,
            providerTransactionId: verifyRes.providerTransactionId,
            paymentMethod: verifyRes.paymentMethod || null,
            verifiedAt: now,
          },
        });

        await tx.booking.update({
          where: { id: payment.bookingId },
          data: {
            requiresManualReview: true,
            issuanceError:
              freshBooking.status === BookingStatus.CANCELLED
                ? "Payment succeeded after booking was cancelled. Tickets were NOT auto-issued; manual recovery or refund required."
                : "Payment succeeded after booking expired. Tickets were NOT auto-issued; manual recovery or refund required.",
          },
        });

        await tx.auditLog.create({
          data: {
            userId: freshBooking.userId,
            action: "PAYMENT_AFTER_EXPIRY_ALERT",
            entityType: "Booking",
            entityId: payment.bookingId,
            metadata: {
              paymentId: payment.id,
              bookingStatusAtVerification: freshBooking.status,
              providerReference: payment.providerReference,
              providerTransactionId: verifyRes.providerTransactionId,
              amount: Number(payment.amount).toFixed(2),
              currency: payment.currency,
            },
          },
        });

        return {
          postExpiryOrCancel: true as const,
          bookingStatus:
            freshBooking.status === BookingStatus.CANCELLED
              ? BookingStatus.CANCELLED
              : BookingStatus.EXPIRED,
        };
      }

      const paystackFeeKobo =
        verifyRes.feesMinorUnits !== undefined
          ? BigInt(verifyRes.feesMinorUnits)
          : 0n;
      const platformCommissionKobo =
        payment.platformCommissionKobo ??
        freshBooking.platformFeeKobo ??
        0n;
      const organizerProceedsKobo =
        payment.organizerProceedsKobo ??
        freshBooking.organizerProceedsKobo ??
        BigInt(expectedMinor) - platformCommissionKobo;

      const feeExceedsCommission =
        paystackFeeKobo > 0n && paystackFeeKobo > platformCommissionKobo;

      const paymentUpdated = await tx.payment.updateMany({
        where: {
          id: payment.id,
          status: { in: [PaymentStatus.PENDING, PaymentStatus.FAILED] },
        },
        data: {
          status: PaymentStatus.COMPLETED,
          providerTransactionId: verifyRes.providerTransactionId,
          paymentMethod: verifyRes.paymentMethod || null,
          paystackFeeKobo,
          platformCommissionKobo,
          organizerProceedsKobo,
          amountKobo: BigInt(expectedMinor),
          reconciliationStatus: feeExceedsCommission
            ? "PENDING_REVIEW"
            : "NONE",
          reconciliationNote: feeExceedsCommission
            ? `Paystack processing fee (${paystackFeeKobo} kobo) exceeded platform commission (${platformCommissionKobo} kobo).`
            : null,
          verifiedAt: now,
          failureReason: null,
        },
      });

      if (paymentUpdated.count === 0) {
        const latest = await tx.payment.findUnique({
          where: { id: payment.id },
          select: { status: true },
        });
        if (latest?.status !== PaymentStatus.COMPLETED) {
          throw new ConflictError("Payment state changed concurrently.");
        }
      }

      const bookingUpdated = await tx.booking.updateMany({
        where: {
          id: payment.bookingId,
          status: BookingStatus.PENDING,
        },
        data: {
          status: BookingStatus.CONFIRMED,
          confirmedAt: now,
        },
      });

      if (bookingUpdated.count === 1 && freshBooking.items.length > 0) {
        await commitReservedInventory(
          tx,
          freshBooking.items.map((item) => ({
            ticketTypeId: item.ticketTypeId,
            quantity: item.quantity,
          }))
        );
      }

      // Post double-entry ledger entries idempotently inside the atomic transaction
      const eventRecord = await tx.event.findUnique({
        where: { id: freshBooking.eventId },
        select: {
          title: true,
          organizerId: true,
          organizer: {
            select: {
              id: true,
              userId: true,
              organizationName: true,
              contactEmail: true,
            },
          },
        },
      });

      if (eventRecord) {
        const sysAccts = await LedgerService.ensureSystemAccounts(tx);
        const orgMemoCode = getOrganizerSubaccountMemoCode(
          eventRecord.organizerId
        );
        const orgMemoAcct = await LedgerService.ensureAccount(
          {
            code: orgMemoCode,
            name: `Organizer Subaccount Proceeds (${eventRecord.organizer.organizationName})`,
            accountType: LedgerAccountType.MEMORANDUM,
            organizerId: eventRecord.organizerId,
          },
          tx
        );
        const orgClearingAcct = await LedgerService.ensureAccount(
          {
            code: "MEMORANDUM:ORGANIZER_CLEARING",
            name: "Organizer Direct Subaccount Clearing",
            accountType: LedgerAccountType.MEMORANDUM,
          },
          tx
        );

        const journalEntries: Array<{
          ledgerAccountId: string;
          direction: JournalDirection;
          amountKobo: bigint;
        }> = [];

        if (platformCommissionKobo > 0n) {
          journalEntries.push(
            {
              ledgerAccountId:
                sysAccts[SYSTEM_LEDGER_ACCOUNTS.PAYSTACK_UNSETTLED_RECEIVABLE.code]
                  .id,
              direction: JournalDirection.DEBIT,
              amountKobo: platformCommissionKobo,
            },
            {
              ledgerAccountId:
                sysAccts[SYSTEM_LEDGER_ACCOUNTS.PLATFORM_COMMISSION_REVENUE.code]
                  .id,
              direction: JournalDirection.CREDIT,
              amountKobo: platformCommissionKobo,
            }
          );
        }

        if (organizerProceedsKobo > 0n) {
          journalEntries.push(
            {
              ledgerAccountId: orgClearingAcct.id,
              direction: JournalDirection.DEBIT,
              amountKobo: organizerProceedsKobo,
            },
            {
              ledgerAccountId: orgMemoAcct.id,
              direction: JournalDirection.CREDIT,
              amountKobo: organizerProceedsKobo,
            }
          );
        }

        if (journalEntries.length >= 2) {
          await LedgerService.postJournalTransaction(
            {
              idempotencyKey: `pay:booking:${payment.id}`,
              transactionType: JournalTransactionType.BOOKING_PAYMENT,
              bookingId: freshBooking.id,
              paymentId: payment.id,
              organizerId: eventRecord.organizerId,
              description: `Verified Paystack payment ${verifyRes.reference} for ${freshBooking.bookingReference}`,
              createdById: freshBooking.userId,
              entries: journalEntries,
            },
            tx
          );
        }

        if (paystackFeeKobo > 0n) {
          await LedgerService.postPaystackFeeJournal(
            {
              idempotencyKey: `pay:fee:${payment.id}`,
              paymentId: payment.id,
              bookingId: freshBooking.id,
              organizerId: eventRecord.organizerId,
              platformCommissionKobo,
              paystackFeeKobo,
              excessStatus: "unknown_status",
              createdById: freshBooking.userId,
            },
            tx
          );
        }
      }

      await tx.auditLog.create({
        data: {
          userId: freshBooking.userId,
          action: "PAYMENT_VERIFIED",
          entityType: "Payment",
          entityId: payment.id,
          metadata: {
            provider: payment.provider,
            reference: verifyRes.reference,
            providerTransactionId: verifyRes.providerTransactionId,
            amount: Number(payment.amount).toFixed(2),
            paystackFeeKobo: paystackFeeKobo.toString(),
            platformCommissionKobo: platformCommissionKobo.toString(),
            organizerProceedsKobo: organizerProceedsKobo.toString(),
            currency: payment.currency,
          },
        },
      });

      return {
        postExpiryOrCancel: false as const,
        amountKobo: BigInt(expectedMinor),
        organizerProceedsKobo,
        eventRecord,
        customerUserId: freshBooking.userId,
        customerEmail: freshBooking.customerEmail || "",
        customerName: freshBooking.customerName || "Customer",
        bookingReference: freshBooking.bookingReference,
        expectedTicketCount: freshBooking.expectedTicketCount,
      };
    }, { maxWait: 10000, timeout: 30000 });

    if (txOutcome.postExpiryOrCancel) {
      return {
        outcome: "PAYMENT_AFTER_EXPIRY" as const,
        paymentId: payment.id,
        bookingId: payment.bookingId,
        bookingReference: payment.booking.bookingReference,
        paymentStatus: PaymentStatus.COMPLETED,
        bookingStatus: txOutcome.bookingStatus,
        ticketsIssued: false,
        requiresManualReview: true,
        message:
          "Payment was received after booking expiration or cancellation. Tickets were not issued automatically; the booking has been flagged for administrator review/refund.",
      };
    }

    // 8. Issue IndividualTickets idempotently (if this throws, Payment remains COMPLETED & recoverable!)
    const issuance = await TicketIssuanceService.issueTicketsForConfirmedBooking(
      payment.bookingId,
      options
    );

    if (txOutcome.eventRecord) {
      await NotificationService.notifyPaymentSucceeded({
        paymentId: payment.id,
        bookingId: payment.bookingId,
        bookingReference: txOutcome.bookingReference,
        customerUserId: txOutcome.customerUserId,
        customerEmail: txOutcome.customerEmail,
        customerName: txOutcome.customerName,
        eventTitle: txOutcome.eventRecord.title,
        organizerId: txOutcome.eventRecord.organizerId,
        organizerUserId: txOutcome.eventRecord.organizer.userId,
        organizerEmail: txOutcome.eventRecord.organizer.contactEmail,
        organizerName: txOutcome.eventRecord.organizer.organizationName,
        amountKobo: txOutcome.amountKobo,
        organizerProceedsKobo: txOutcome.organizerProceedsKobo,
        ticketCount: issuance.tickets.length || txOutcome.expectedTicketCount,
      }).catch(() => undefined);

      await NotificationService.notifyTicketsIssued({
        bookingId: payment.bookingId,
        bookingReference: txOutcome.bookingReference,
        customerUserId: txOutcome.customerUserId,
        eventTitle: txOutcome.eventRecord.title,
        ticketCount: issuance.tickets.length,
      }).catch(() => undefined);
    }

    return {
      outcome: "CONFIRMED_AND_ISSUED" as const,
      paymentId: payment.id,
      bookingId: payment.bookingId,
      bookingReference: payment.booking.bookingReference,
      paymentStatus: PaymentStatus.COMPLETED,
      bookingStatus: BookingStatus.CONFIRMED,
      ticketsIssued: true,
      ticketCount: issuance.tickets.length,
      emailDispatch: issuance.emailDispatch,
    };
  }

  /**
   * Processes verified provider webhooks with signature validation and durable idempotency.
   */
  static async processWebhook(
    provider: SupportedGatewayProvider,
    rawBody: string,
    headers: Headers,
    options?: TicketIssuanceOptions
  ) {
    const adapter = getPaymentGatewayAdapter(provider);

    // 1. Verify official provider signature before trusting any payload content
    const isValidSig = adapter.verifyWebhookSignature(rawBody, headers);
    if (!isValidSig) {
      throw new UnauthorizedError(`Invalid ${provider} webhook signature.`);
    }

    let parsed;
    try {
      parsed = adapter.parseWebhookEvent(rawBody);
    } catch {
      throw new BadRequestError("Malformed webhook JSON payload.");
    }

    // 2. Durable idempotency check in WebhookEvent table
    let webhookRecord = await prisma.webhookEvent.findUnique({
      where: {
        provider_externalEventId: {
          provider: provider as PaymentProvider,
          externalEventId: parsed.externalEventId,
        },
      },
    });

    if (webhookRecord && webhookRecord.status === "PROCESSED") {
      return {
        accepted: true,
        duplicate: true,
        webhookEventId: webhookRecord.id,
        eventType: parsed.eventType,
      };
    }

    if (!webhookRecord) {
      try {
        webhookRecord = await prisma.webhookEvent.create({
          data: {
            provider: provider as PaymentProvider,
            externalEventId: parsed.externalEventId,
            eventType: parsed.eventType,
            reference: parsed.reference,
            signatureValid: true,
            status: "RECEIVED",
            payload: parsed.rawPayload as Prisma.InputJsonValue,
          },
        });
      } catch (err) {
        if (
          err instanceof Prisma.PrismaClientKnownRequestError &&
          err.code === "P2002"
        ) {
          const existing = await prisma.webhookEvent.findUnique({
            where: {
              provider_externalEventId: {
                provider: provider as PaymentProvider,
                externalEventId: parsed.externalEventId,
              },
            },
          });
          if (
            existing?.status === "PROCESSED" ||
            existing?.status === "PROCESSING"
          ) {
            return {
              accepted: true,
              duplicate: true,
              inProgress: existing.status === "PROCESSING",
              webhookEventId: existing.id,
              eventType: parsed.eventType,
            };
          }
          webhookRecord = existing;
        } else {
          throw err;
        }
      }
    }

    if (!webhookRecord) {
      throw new ConflictError("Failed to acquire webhook event record.");
    }

    // Atomically claim the webhook event so simultaneous duplicate deliveries
    // cannot execute verifyAndProcessPayment concurrently.
    const claimed = await prisma.webhookEvent.updateMany({
      where: {
        id: webhookRecord.id,
        status: { in: ["RECEIVED", "FAILED"] },
      },
      data: { status: "PROCESSING" },
    });

    if (claimed.count !== 1) {
      return {
        accepted: true,
        duplicate: true,
        inProgress: true,
        webhookEventId: webhookRecord.id,
        eventType: parsed.eventType,
      };
    }

    // Never allow pending/unknown events to confirm bookings
    if (
      !parsed.reference ||
      (parsed.webhookStatus !== "success" &&
        parsed.webhookStatus !== "failed" &&
        parsed.webhookStatus !== "refunded")
    ) {
      await prisma.webhookEvent.update({
        where: { id: webhookRecord.id },
        data: {
          status: "IGNORED",
          processedAt: new Date(),
        },
      });
      return {
        accepted: true,
        duplicate: false,
        ignored: true,
        webhookEventId: webhookRecord.id,
        eventType: parsed.eventType,
      };
    }

    try {
      // Always verify authoritatively with the gateway (never blindly trust webhook amount)
      const result = await this.verifyAndProcessPayment(parsed.reference, {
        ...options,
        providerOverride: provider,
        providerTransactionId: parsed.providerTransactionId,
        checkRefundStatus: parsed.webhookStatus === "refunded",
      });

      await prisma.webhookEvent.update({
        where: { id: webhookRecord.id },
        data: {
          status: "PROCESSED",
          errorMessage: null,
          processedAt: new Date(),
        },
      });

      return {
        accepted: true,
        duplicate: false,
        webhookEventId: webhookRecord.id,
        eventType: parsed.eventType,
        result,
      };
    } catch (err) {
      const errorMessage =
        err instanceof Error ? err.message : "Webhook processing error";
      await prisma.webhookEvent.update({
        where: { id: webhookRecord.id },
        data: {
          status: "FAILED",
          errorMessage,
        },
      });
      throw err;
    }
  }

  /**
   * Initiates or verifies a refund directly with the payment gateway API (Paystack / Flutterwave).
   * - Never marks Booking/Payment REFUNDED or restores inventory until the provider verifies
   *   that the refund status is `processed` / `completed`.
   */
  static async initiateAndVerifyRefund(input: {
    bookingId: string;
    paymentReference: string;
    providerRefundReference?: string;
    actorUserId: string;
    reason?: string;
  }) {
    const payment = await prisma.payment.findFirst({
      where: {
        bookingId: input.bookingId,
        OR: [
          { providerReference: input.paymentReference },
          { providerTransactionId: input.paymentReference },
        ],
      },
      include: {
        booking: true,
      },
    });

    if (!payment) {
      throw new NotFoundError("Matching payment record not found for refund.");
    }

    if (
      payment.status === PaymentStatus.REFUNDED &&
      payment.booking.status === BookingStatus.REFUNDED
    ) {
      return {
        bookingId: payment.bookingId,
        bookingStatus: BookingStatus.REFUNDED,
        paymentStatus: PaymentStatus.REFUNDED,
        alreadyRefunded: true,
      };
    }

    if (payment.status !== PaymentStatus.COMPLETED) {
      throw new ConflictError(
        `Cannot refund payment in ${payment.status} status. Only COMPLETED payments can be refunded.`,
        "PAYMENT_NOT_COMPLETED"
      );
    }

    const expectedMinor = toMinorUnits(payment.amount.toString());
    const adapter = getPaymentGatewayAdapter(
      payment.provider as SupportedGatewayProvider
    );

    const refundRes = input.providerRefundReference
      ? await adapter.verifyRefund(input.providerRefundReference)
      : await adapter.initiateRefund({
          reference: payment.providerReference || input.paymentReference,
          providerTransactionId: payment.providerTransactionId,
          amountMinorUnits: expectedMinor,
          currency: payment.currency,
          reason: input.reason,
        });

    if (
      refundRes.currency.toUpperCase() !== payment.currency.toUpperCase() ||
      (refundRes.amountMinorUnits > 0 &&
        refundRes.amountMinorUnits !== expectedMinor)
    ) {
      throw new BadRequestError(
        `Provider refund amount/currency mismatch: expected ${expectedMinor} ${payment.currency}, got ${refundRes.amountMinorUnits} ${refundRes.currency}.`,
        "REFUND_VERIFICATION_MISMATCH"
      );
    }

    if (refundRes.status === "failed") {
      await prisma.auditLog.create({
        data: {
          userId: input.actorUserId,
          action: "REFUND_FAILED",
          entityType: "Booking",
          entityId: payment.bookingId,
          metadata: {
            paymentId: payment.id,
            refundReference: refundRes.refundReference,
            reason: refundRes.failureReason || input.reason || null,
          },
        },
      });
      throw new BadRequestError(
        `Provider refund failed: ${refundRes.failureReason || "Unknown provider error"}`,
        "PROVIDER_REFUND_FAILED"
      );
    }

    if (refundRes.status === "pending") {
      await prisma.$transaction(async (tx) => {
        await tx.payment.update({
          where: { id: payment.id },
          data: {
            metadata: {
              ...((payment.metadata as Record<string, unknown>) || {}),
              pendingRefundReference: refundRes.refundReference,
              refundInitiatedAt: new Date().toISOString(),
            },
          },
        });
        await tx.auditLog.create({
          data: {
            userId: input.actorUserId,
            action: "REFUND_PENDING_VERIFICATION",
            entityType: "Booking",
            entityId: payment.bookingId,
            metadata: {
              paymentId: payment.id,
              refundReference: refundRes.refundReference,
              reason: input.reason || null,
            },
          },
        });
      });

      return {
        bookingId: payment.bookingId,
        bookingStatus: payment.booking.status,
        paymentStatus: payment.status,
        refundStatus: "PENDING_PROVIDER_VERIFICATION" as const,
        refundReference: refundRes.refundReference,
        inventoryRestored: false,
      };
    }

    // Provider confirmed refund is "processed" -> apply DB refund and restore inventory atomically
    return this.confirmVerifiedRefund({
      bookingId: payment.bookingId,
      paymentReference: payment.providerReference || input.paymentReference,
      providerRefundReference: refundRes.refundReference,
      actorUserId: input.actorUserId,
      reason: input.reason || "Provider refund verified as processed",
    });
  }

  /**
   * Processes a verified refund completion:
   * - Updates Payment -> REFUNDED, Booking -> REFUNDED, and IndividualTickets -> REFUNDED.
   * - Restores ticket inventory to `availableCapacity` if booking was CONFIRMED.
   */
  static async confirmVerifiedRefund(input: {
    bookingId: string;
    paymentReference: string;
    providerRefundReference: string;
    actorUserId?: string;
    reason?: string;
  }) {
    const now = new Date();

    return prisma.$transaction(async (tx) => {
      const booking = await tx.booking.findUnique({
        where: { id: input.bookingId },
        include: {
          items: true,
          payments: true,
        },
      });

      if (!booking) {
        throw new NotFoundError("Booking not found for refund.");
      }

      const payment = booking.payments.find(
        (p) =>
          p.providerReference === input.paymentReference ||
          p.providerTransactionId === input.paymentReference
      );

      if (!payment) {
        throw new NotFoundError("Matching payment record not found for refund.");
      }

      if (payment.status === PaymentStatus.REFUNDED && booking.status === BookingStatus.REFUNDED) {
        return {
          bookingId: booking.id,
          bookingStatus: BookingStatus.REFUNDED,
          paymentStatus: PaymentStatus.REFUNDED,
          alreadyRefunded: true,
        };
      }

      if (payment.status !== PaymentStatus.COMPLETED) {
        throw new ConflictError(
          `Cannot refund payment in ${payment.status} status. Only COMPLETED payments can be refunded.`,
          "PAYMENT_NOT_COMPLETED"
        );
      }

      const paymentUpdated = await tx.payment.updateMany({
        where: {
          id: payment.id,
          status: PaymentStatus.COMPLETED,
        },
        data: {
          status: PaymentStatus.REFUNDED,
          refundedAt: now,
          failureReason: input.reason || "Refund verified and completed",
        },
      });

      if (paymentUpdated.count !== 1) {
        throw new ConflictError("Payment refund state changed concurrently.");
      }

      const wasConfirmed = booking.status === BookingStatus.CONFIRMED;

      const bookingUpdated = await tx.booking.updateMany({
        where: {
          id: booking.id,
          status: { in: [BookingStatus.CONFIRMED, BookingStatus.EXPIRED] },
        },
        data: {
          status: BookingStatus.REFUNDED,
          refundedAt: now,
          requiresManualReview: false,
        },
      });

      if (bookingUpdated.count !== 1) {
        throw new ConflictError(
          `Cannot refund booking in ${booking.status} status.`
        );
      }

      // Invalidate all tickets belonging to this booking
      await tx.individualTicket.updateMany({
        where: { bookingId: booking.id },
        data: { status: TicketStatus.REFUNDED },
      });

      // Restore inventory only if booking was CONFIRMED (EXPIRED bookings already released capacity)
      if (wasConfirmed && booking.items.length > 0) {
        await restoreRefundedInventory(
          tx,
          booking.items.map((item) => ({
            ticketTypeId: item.ticketTypeId,
            quantity: item.quantity,
          }))
        );
      }

      await tx.auditLog.create({
        data: {
          userId: input.actorUserId || booking.userId,
          action: "BOOKING_REFUNDED",
          entityType: "Booking",
          entityId: booking.id,
          metadata: {
            paymentId: payment.id,
            providerRefundReference: input.providerRefundReference,
            reason: input.reason || null,
            inventoryRestored: wasConfirmed,
          },
        },
      });

      return {
        bookingId: booking.id,
        bookingStatus: BookingStatus.REFUNDED,
        paymentStatus: PaymentStatus.REFUNDED,
        inventoryRestored: wasConfirmed,
      };
    }, { maxWait: 10000, timeout: 15000 });
  }
}
