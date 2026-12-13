import crypto from "crypto";
import {
  BookingStatus,
  JournalDirection,
  JournalTransactionType,
  LedgerAccountType,
  PaymentProvider,
  PaymentStatus,
  Prisma,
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
  claimAvailableAsSoldInventory,
  commitReservedInventory,
  PrismaTransactionClient,
  releaseReservedInventory,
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
import { assertTicketSalesOpen } from "@/config/sales-pause";
import { verifyGateRepOrderPayment } from "@/lib/staff/gate-rep-service";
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
  guestAccessToken?: string;
  /**
   * When true (all public API callers), rejects requests lacking valid actor
   * or matching guestAccessToken so a payment reference alone never grants access.
   */
  requireOwnership?: boolean;
  providerOverride?: SupportedGatewayProvider;
  providerTransactionId?: string;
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
    userId: string | null,
    input: InitializePaymentInput & { guestAccessToken?: string },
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

    if (booking.userId) {
      if (booking.userId !== userId) {
        throw new ForbiddenError(
          "Access denied: You can only pay for your own bookings."
        );
      }
    } else {
      // Guest booking: Must verify guest access token
      const token = input.guestAccessToken;
      if (!token || token !== booking.guestAccessToken) {
        throw new ForbiddenError(
          "Access denied: Valid guest access token is required to pay for this booking."
        );
      }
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

    // Block initializing any brand-new payment checkout while sales are paused
    // (already-initiated pending sessions above are allowed to complete without interruption)
    assertTicketSalesOpen();

    // Resolve & validate organizer payment account
    const accountResolution = await this.resolveOrganizerPaymentAccount(
      booking.event.organizerId,
      input.provider,
      booking.currency
    );

    const referenceSuffix = crypto.randomBytes(4).toString("hex").toUpperCase();
    const providerReference = `${booking.bookingReference}-${input.provider.slice(0, 3)}-${referenceSuffix}`;
    const idempotencyKey = `init:${booking.id}:${input.provider}:${referenceSuffix}`;

    const customerEmail =
      booking.customerEmail || booking.user?.email || "";
    const customerName =
      booking.customerName ||
      (booking.user
        ? `${booking.user.firstName} ${booking.user.lastName}`.trim()
        : "Valued Customer");

    const isGuest = !booking.userId;
    const callbackUrl =
      isGuest && booking.guestAccessToken
        ? `${appBaseUrl.replace(/\/+$/, "")}/bookings/guest?token=${booking.guestAccessToken}&verify=1&provider=${input.provider}&reference=${encodeURIComponent(providerReference)}`
        : `${appBaseUrl.replace(/\/+$/, "")}/bookings/${booking.id}?verify=1&provider=${input.provider}&reference=${encodeURIComponent(providerReference)}`;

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
    actorOrUserId: string | { userId?: string | null; guestAccessToken?: string },
    options?: TicketIssuanceOptions
  ) {
    assertTicketSalesOpen();

    const actor =
      typeof actorOrUserId === "string"
        ? { userId: actorOrUserId }
        : actorOrUserId;
    const now = new Date();
    const booking = await prisma.booking.findUnique({
      where: { id: bookingId },
      include: { items: true },
    });

    if (!booking) {
      throw new NotFoundError("Booking not found.");
    }
    if (booking.userId) {
      if (booking.userId !== actor.userId) {
        throw new ForbiddenError("You do not own this booking.");
      }
    } else {
      if (
        !actor.guestAccessToken ||
        actor.guestAccessToken !== booking.guestAccessToken
      ) {
        throw new ForbiddenError("Valid guest access token required to confirm this booking.");
      }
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

    if (options?.requireOwnership && !options.actor && !options.guestAccessToken) {
      throw new UnauthorizedError(
        "Authentication or a valid guest access token is required to verify payment."
      );
    }

    if (!payment) {
      throw new NotFoundError(
        `No payment record found for reference "${reference}".`
      );
    }

    if (options?.actor) {
      const isAdmin =
        options.actor.role === UserRole.ADMIN ||
        options.actor.role === UserRole.SUPER_ADMIN;
      const matchesUser =
        Boolean(payment.booking.userId) &&
        payment.booking.userId === options.actor.id;
      const matchesGuestToken =
        Boolean(options.guestAccessToken) &&
        Boolean(payment.booking.guestAccessToken) &&
        payment.booking.guestAccessToken === options.guestAccessToken;

      if (!isAdmin && !matchesUser && !matchesGuestToken) {
        throw new ForbiddenError(
          "Access denied: You do not have permission to verify this payment."
        );
      }
    } else if (options?.guestAccessToken) {
      if (
        !payment.booking.guestAccessToken ||
        payment.booking.guestAccessToken !== options.guestAccessToken
      ) {
        throw new ForbiddenError(
          "Access denied: Invalid guest access token for this payment."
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
    if (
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

      if (payment.booking.userId) {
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
      }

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
      // JMBTickets policy: NO REFUNDS. Never transition bookings/payments to REFUNDED
      // or restore ticket inventory via active verification or webhook flows.
      throw new BadRequestError(
        "JMBTickets does not support automated refund processing.",
        "REFUNDS_NOT_SUPPORTED"
      );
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
      const eventRecord = await this.postConfirmedBookingLedgerEntries(tx, {
        eventId: freshBooking.eventId,
        bookingId: freshBooking.id,
        bookingReference: freshBooking.bookingReference,
        paymentId: payment.id,
        reference: verifyRes.reference,
        platformCommissionKobo,
        organizerProceedsKobo,
        paystackFeeKobo,
        createdById: freshBooking.userId ?? undefined,
      });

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

      if (txOutcome.customerUserId) {
        await NotificationService.notifyTicketsIssued({
          bookingId: payment.bookingId,
          bookingReference: txOutcome.bookingReference,
          customerUserId: txOutcome.customerUserId,
          eventTitle: txOutcome.eventRecord.title,
          ticketCount: issuance.tickets.length,
        }).catch(() => undefined);
      }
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

    // Never allow pending, unknown, or refund webhook events to mutate bookings/inventory
    if (
      !parsed.reference ||
      parsed.eventType.startsWith("refund.") ||
      (parsed.webhookStatus !== "success" &&
        parsed.webhookStatus !== "failed")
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
      // Gate Representative Hire orders (prefix JMB-REP-) are verified via GateRepOrder flow
      if (parsed.reference.startsWith("JMB-REP-")) {
        const repResult = await verifyGateRepOrderPayment(parsed.reference);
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
          result: repResult,
        };
      }

      // Always verify authoritatively with the gateway (never blindly trust webhook amount)
      const result = await this.verifyAndProcessPayment(parsed.reference, {
        ...options,
        providerOverride: provider,
        providerTransactionId: parsed.providerTransactionId,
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
   * Shared idempotent double-entry ledger poster for confirmed booking payments.
   */
  private static async postConfirmedBookingLedgerEntries(
    tx: PrismaTransactionClient,
    params: {
      eventId: string;
      bookingId: string;
      bookingReference: string;
      paymentId: string;
      reference: string;
      platformCommissionKobo: bigint;
      organizerProceedsKobo: bigint;
      paystackFeeKobo: bigint;
      createdById?: string;
    }
  ) {
    const eventRecord = await tx.event.findUnique({
      where: { id: params.eventId },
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

    if (!eventRecord) {
      return null;
    }

    const sysAccts = await LedgerService.ensureSystemAccounts(tx);
    const orgMemoCode = getOrganizerSubaccountMemoCode(eventRecord.organizerId);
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

    if (params.platformCommissionKobo > 0n) {
      journalEntries.push(
        {
          ledgerAccountId:
            sysAccts[SYSTEM_LEDGER_ACCOUNTS.PAYSTACK_UNSETTLED_RECEIVABLE.code]
              .id,
          direction: JournalDirection.DEBIT,
          amountKobo: params.platformCommissionKobo,
        },
        {
          ledgerAccountId:
            sysAccts[SYSTEM_LEDGER_ACCOUNTS.PLATFORM_COMMISSION_REVENUE.code]
              .id,
          direction: JournalDirection.CREDIT,
          amountKobo: params.platformCommissionKobo,
        }
      );
    }

    if (params.organizerProceedsKobo > 0n) {
      journalEntries.push(
        {
          ledgerAccountId: orgClearingAcct.id,
          direction: JournalDirection.DEBIT,
          amountKobo: params.organizerProceedsKobo,
        },
        {
          ledgerAccountId: orgMemoAcct.id,
          direction: JournalDirection.CREDIT,
          amountKobo: params.organizerProceedsKobo,
        }
      );
    }

    if (journalEntries.length >= 2) {
      await LedgerService.postJournalTransaction(
        {
          idempotencyKey: `pay:booking:${params.paymentId}`,
          transactionType: JournalTransactionType.BOOKING_PAYMENT,
          bookingId: params.bookingId,
          paymentId: params.paymentId,
          organizerId: eventRecord.organizerId,
          description: `Verified Paystack payment ${params.reference} for ${params.bookingReference}`,
          createdById: params.createdById,
          entries: journalEntries,
        },
        tx
      );
    }

    if (params.paystackFeeKobo > 0n) {
      await LedgerService.postPaystackFeeJournal(
        {
          idempotencyKey: `pay:fee:${params.paymentId}`,
          paymentId: params.paymentId,
          bookingId: params.bookingId,
          organizerId: eventRecord.organizerId,
          platformCommissionKobo: params.platformCommissionKobo,
          paystackFeeKobo: params.paystackFeeKobo,
          excessStatus: "unknown_status",
          createdById: params.createdById,
        },
        tx
      );
    }

    return eventRecord;
  }

  /**
   * Allows an ADMIN or SUPER_ADMIN to recover ticket issuance for:
   * - An already-CONFIRMED booking with missing tickets or manual-review flags.
   * - An EXPIRED or CANCELLED (or late PENDING) booking whose payment is COMPLETED.
   * Atomically reclaims available capacity, confirms the booking, posts missing
   * ledger entries, records an AuditLog entry, issues signed QR tickets, and emails the buyer.
   */
  static async adminRecoverPaidBooking(
    bookingId: string,
    adminUserId: string,
    options?: TicketIssuanceOptions & {
      manualPaystackReference?: string;
    }
  ) {
    const now = new Date();

    const recoveryPrep = await prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT id FROM "Booking" WHERE id = ${bookingId} FOR UPDATE`;

        const booking = await tx.booking.findUnique({
          where: { id: bookingId },
          include: {
            items: true,
            payments: {
              orderBy: { createdAt: "desc" },
            },
          },
        });

        if (!booking) {
          throw new NotFoundError("Booking not found.");
        }

        if (booking.status === BookingStatus.REFUNDED) {
          throw new ConflictError(
            "Cannot recover tickets for a refunded booking.",
            "BOOKING_REFUNDED"
          );
        }

        const completedPayment = booking.payments.find(
          (p) => p.status === PaymentStatus.COMPLETED
        );
        const isFreeBooking = Number(booking.totalAmount) <= 0;
        const cleanManualRef = options?.manualPaystackReference?.trim();

        if (booking.status === BookingStatus.CONFIRMED) {
          let resolvedPaymentId = completedPayment?.id ?? null;

          if (!completedPayment && !isFreeBooking) {
            if (!cleanManualRef) {
              throw new BadRequestError(
                "Cannot recover tickets: no completed payment record found.",
                "NO_COMPLETED_PAYMENT"
              );
            }

            const existingByRef = await tx.payment.findUnique({
              where: { providerReference: cleanManualRef },
            });
            if (existingByRef && existingByRef.bookingId !== booking.id) {
              throw new ConflictError(
                "That Paystack reference is already attached to another booking.",
                "DUPLICATE_PAYMENT_REFERENCE"
              );
            }

            const totalKobo = BigInt(toMinorUnits(Number(booking.totalAmount)));
            if (existingByRef) {
              const updatedPayment = await tx.payment.update({
                where: { id: existingByRef.id },
                data: {
                  status: PaymentStatus.COMPLETED,
                  verifiedAt: existingByRef.verifiedAt ?? now,
                  paymentMethod:
                    existingByRef.paymentMethod || "Paystack (Admin Verified)",
                },
              });
              resolvedPaymentId = updatedPayment.id;
            } else {
              const createdPayment = await tx.payment.create({
                data: {
                  bookingId: booking.id,
                  provider: PaymentProvider.PAYSTACK,
                  providerReference: cleanManualRef,
                  idempotencyKey: `admin-recover:${booking.id}:${cleanManualRef}`,
                  amount: booking.totalAmount,
                  amountKobo: totalKobo,
                  platformCommissionKobo: booking.platformFeeKobo ?? 0n,
                  organizerProceedsKobo:
                    booking.organizerProceedsKobo ?? totalKobo,
                  currency: booking.currency,
                  status: PaymentStatus.COMPLETED,
                  paymentMethod: "Paystack (Admin Verified)",
                  verifiedAt: now,
                },
              });
              resolvedPaymentId = createdPayment.id;
            }

            await tx.booking.update({
              where: { id: booking.id },
              data: {
                requiresManualReview: false,
                issuanceError: null,
              },
            });

            await tx.auditLog.create({
              data: {
                userId: adminUserId,
                action: "ADMIN_BOOKING_RECOVERED",
                entityType: "Booking",
                entityId: booking.id,
                metadata: {
                  bookingReference: booking.bookingReference,
                  previousStatus: booking.status,
                  paymentId: resolvedPaymentId,
                  manualPaystackReference: cleanManualRef,
                  recoveredByAdminId: adminUserId,
                },
              },
            });
          }

          return {
            transitionedFromStatus: null as BookingStatus | null,
            bookingReference: booking.bookingReference,
            customerUserId: booking.userId,
            customerEmail: booking.customerEmail || "",
            customerName: booking.customerName || "Customer",
            expectedTicketCount: booking.expectedTicketCount,
            completedPaymentId: resolvedPaymentId,
            amountKobo: completedPayment
              ? BigInt(toMinorUnits(Number(completedPayment.amount)))
              : BigInt(toMinorUnits(Number(booking.totalAmount))),
            organizerProceedsKobo:
              completedPayment?.organizerProceedsKobo ??
              booking.organizerProceedsKobo ??
              0n,
            eventRecord: null as Awaited<
              ReturnType<typeof PaymentService.postConfirmedBookingLedgerEntries>
            >,
          };
        }

        if (!completedPayment) {
          throw new BadRequestError(
            "Cannot approve booking: no completed payment found. Click 'Verify Paystack' first if the buyer completed payment.",
            "NO_COMPLETED_PAYMENT"
          );
        }

        const itemQuantities = booking.items.map((item) => ({
          ticketTypeId: item.ticketTypeId,
          quantity: item.quantity,
        }));

        if (itemQuantities.length > 0) {
          if (booking.status === BookingStatus.PENDING) {
            await commitReservedInventory(tx, itemQuantities);
          } else {
            // EXPIRED or CANCELLED bookings already released their reservation hold;
            // atomically move available capacity directly into sold capacity.
            await claimAvailableAsSoldInventory(tx, itemQuantities);
          }
        }

        const expectedMinor = toMinorUnits(Number(completedPayment.amount));
        const platformCommissionKobo =
          completedPayment.platformCommissionKobo ??
          booking.platformFeeKobo ??
          0n;
        const organizerProceedsKobo =
          completedPayment.organizerProceedsKobo ??
          booking.organizerProceedsKobo ??
          BigInt(expectedMinor) - platformCommissionKobo;
        const paystackFeeKobo = completedPayment.paystackFeeKobo ?? 0n;

        await tx.booking.update({
          where: { id: booking.id },
          data: {
            status: BookingStatus.CONFIRMED,
            confirmedAt: booking.confirmedAt ?? now,
            requiresManualReview: false,
            issuanceError: null,
          },
        });

        await tx.payment.update({
          where: { id: completedPayment.id },
          data: {
            amountKobo: completedPayment.amountKobo ?? BigInt(expectedMinor),
            platformCommissionKobo,
            organizerProceedsKobo,
          },
        });

        const eventRecord = await this.postConfirmedBookingLedgerEntries(tx, {
          eventId: booking.eventId,
          bookingId: booking.id,
          bookingReference: booking.bookingReference,
          paymentId: completedPayment.id,
          reference:
            completedPayment.providerReference || booking.bookingReference,
          platformCommissionKobo,
          organizerProceedsKobo,
          paystackFeeKobo,
          createdById: adminUserId,
        });

        await tx.auditLog.create({
          data: {
            userId: adminUserId,
            action: "ADMIN_BOOKING_RECOVERED",
            entityType: "Booking",
            entityId: booking.id,
            metadata: {
              bookingReference: booking.bookingReference,
              previousStatus: booking.status,
              paymentId: completedPayment.id,
              providerReference: completedPayment.providerReference,
              providerTransactionId: completedPayment.providerTransactionId,
              recoveredByAdminId: adminUserId,
            },
          },
        });

        return {
          transitionedFromStatus: booking.status,
          bookingReference: booking.bookingReference,
          customerUserId: booking.userId,
          customerEmail: booking.customerEmail || "",
          customerName: booking.customerName || "Customer",
          expectedTicketCount: booking.expectedTicketCount,
          completedPaymentId: completedPayment.id,
          amountKobo: BigInt(expectedMinor),
          organizerProceedsKobo,
          eventRecord,
        };
      },
      { maxWait: 10000, timeout: 30000 }
    );

    const issuance = await TicketIssuanceService.issueTicketsForConfirmedBooking(
      bookingId,
      options
    );

    if (recoveryPrep.transitionedFromStatus && recoveryPrep.eventRecord) {
      if (recoveryPrep.completedPaymentId) {
        await NotificationService.notifyPaymentSucceeded({
          paymentId: recoveryPrep.completedPaymentId,
          bookingId,
          bookingReference: recoveryPrep.bookingReference,
          customerUserId: recoveryPrep.customerUserId,
          customerEmail: recoveryPrep.customerEmail,
          customerName: recoveryPrep.customerName,
          eventTitle: recoveryPrep.eventRecord.title,
          organizerId: recoveryPrep.eventRecord.organizerId,
          organizerUserId: recoveryPrep.eventRecord.organizer.userId,
          organizerEmail: recoveryPrep.eventRecord.organizer.contactEmail,
          organizerName: recoveryPrep.eventRecord.organizer.organizationName,
          amountKobo: recoveryPrep.amountKobo,
          organizerProceedsKobo: recoveryPrep.organizerProceedsKobo,
          ticketCount:
            issuance.tickets.length || recoveryPrep.expectedTicketCount,
        }).catch(() => undefined);
      }

      if (recoveryPrep.customerUserId) {
        await NotificationService.notifyTicketsIssued({
          bookingId,
          bookingReference: recoveryPrep.bookingReference,
          customerUserId: recoveryPrep.customerUserId,
          eventTitle: recoveryPrep.eventRecord.title,
          ticketCount: issuance.tickets.length,
        }).catch(() => undefined);
      }
    }

    return {
      ...issuance,
      previousStatus: recoveryPrep.transitionedFromStatus ?? BookingStatus.CONFIRMED,
      bookingStatus: BookingStatus.CONFIRMED,
      emailDispatch: "emailDispatch" in issuance ? issuance.emailDispatch : null,
    };
  }

  /**
   * RETIRED: JMBTickets does not offer refunds.
   * Active refund initiation and verification are permanently disabled.
   */
  static async initiateAndVerifyRefund(_input: {
    bookingId: string;
    paymentReference: string;
    providerRefundReference?: string;
    actorUserId: string;
    reason?: string;
  }): Promise<never> {
    void _input;
    throw new BadRequestError(
      "JMBTickets does not offer refunds. All ticket sales are final.",
      "REFUNDS_NOT_SUPPORTED"
    );
  }

  /**
   * RETIRED: JMBTickets does not offer refunds.
   * Active refund completion and refund-based inventory restoration are permanently disabled.
   */
  static async confirmVerifiedRefund(_input: {
    bookingId: string;
    paymentReference: string;
    providerRefundReference: string;
    actorUserId?: string;
    reason?: string;
  }): Promise<never> {
    void _input;
    throw new BadRequestError(
      "JMBTickets does not offer refunds. All ticket sales are final.",
      "REFUNDS_NOT_SUPPORTED"
    );
  }
}
