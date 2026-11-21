import crypto from "crypto";
import {
  BookingStatus,
  EventStatus,
  LedgerAccountType,
  PaymentProvider,
  PaymentStatus,
  RefundStatus,
  TicketStatus,
  UserRole,
} from "@prisma/client";
import { prisma } from "../src/lib/prisma";
import { hashPassword } from "../src/lib/auth/password";
import { getOrCreateOrganizerProfile, EventService } from "../src/lib/events/event-service";
import { BookingService } from "../src/lib/bookings/booking-service";
import { PaymentService } from "../src/lib/payments/payment-service";
import { RefundService } from "../src/lib/finance/refund-service";
import {
  LedgerService,
  SYSTEM_LEDGER_ACCOUNTS,
} from "../src/lib/finance/ledger-service";
import { NotificationService } from "../src/lib/notifications/notification-service";
import {
  setPaymentGatewayAdapterOverride,
  clearAllPaymentGatewayAdapterOverrides,
  PaymentGatewayAdapter,
} from "../src/lib/payments/payment-providers";
import { POST as legacyAdminRefundPost } from "../src/app/api/admin/bookings/[id]/refund/route";

let passed = 0;

function assert(condition: boolean, message: string) {
  if (!condition) {
    console.error(`  ❌ FAILED: ${message}`);
    throw new Error(`Assertion failed: ${message}`);
  }
  passed++;
  console.log(`  ✓ PASSED: ${message}`);
}

async function assertThrows(
  fn: () => Promise<unknown>,
  message: string,
  expectedSubstring?: string
) {
  let threw = false;
  let errText = "";
  try {
    await fn();
  } catch (err) {
    threw = true;
    errText = err instanceof Error ? err.message : String(err);
  }
  if (!threw) {
    console.error(`  ❌ FAILED (did not throw): ${message}`);
    throw new Error(`Expected throw: ${message}`);
  }
  if (expectedSubstring && !errText.includes(expectedSubstring)) {
    console.error(`  ❌ FAILED (unexpected error "${errText}"): ${message}`);
    throw new Error(`Unexpected error for "${message}": ${errText}`);
  }
  passed++;
  console.log(`  ✓ PASSED: ${message}`);
}

async function run() {
  console.log("=================================================================");
  console.log("  JMBTicket — Phase 6B: Refunds, Notifications & Cancellation");
  console.log("=================================================================\n");

  const runId = `p6b_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
  const createdUserIds: string[] = [];
  const createdOrgIds: string[] = [];
  const createdEventIds: string[] = [];
  const createdBookingIds: string[] = [];

  let mockVerifyFeesMinor = 15_000;
  let mockRefundStatus: "processed" | "pending" | "failed" = "processed";
  const capturedRefundAmounts: number[] = [];

  try {
    const sysAccts = await LedgerService.ensureSystemAccounts();
    const commAcctBefore = (await prisma.ledgerAccount.findUniqueOrThrow({
      where: { id: sysAccts[SYSTEM_LEDGER_ACCOUNTS.PLATFORM_COMMISSION_REVENUE.code].id },
    })).balanceKobo;

    const pwHash = await hashPassword("Phase6BTestPass123!");
    const [superAdmin, organizerUser, customerUser] = await Promise.all([
      prisma.user.create({
        data: {
          email: `${runId}_sa@example.com`,
          passwordHash: pwHash,
          firstName: "Super",
          lastName: "Admin",
          role: UserRole.SUPER_ADMIN,
          emailVerified: new Date(),
        },
      }),
      prisma.user.create({
        data: {
          email: `${runId}_org@example.com`,
          passwordHash: pwHash,
          firstName: "Org",
          lastName: "Owner",
          role: UserRole.ORGANIZER,
          emailVerified: new Date(),
        },
      }),
      prisma.user.create({
        data: {
          email: `${runId}_cust@example.com`,
          passwordHash: pwHash,
          firstName: "Ada",
          lastName: "Buyer",
          role: UserRole.CUSTOMER,
          emailVerified: new Date(),
        },
      }),
    ]);
    createdUserIds.push(superAdmin.id, organizerUser.id, customerUser.id);

    const org = await getOrCreateOrganizerProfile(organizerUser.id);
    createdOrgIds.push(org.id);

    await prisma.paymentAccount.create({
      data: {
        organizerId: org.id,
        provider: PaymentProvider.PAYSTACK,
        providerAccountId: `ACCT_${runId}`,
        accountName: "Phase 6B Org",
        accountNumberLast4: "5678",
        bankName: "GTBank",
        currency: "NGN",
        isVerified: true,
        isPayoutEligible: true,
        isDefault: true,
      },
    });

    const startsAt = new Date(Date.now() + 10 * 24 * 3600 * 1000).toISOString();
    const endsAt = new Date(Date.now() + 11 * 24 * 3600 * 1000).toISOString();

    const event = await EventService.createEvent(org.id, {
      title: `Phase 6B Event ${runId}`,
      category: "Concert",
      venue: "Eko Hotel",
      city: "Lagos",
      country: "Nigeria",
      isOnline: false,
      startsAt,
      endsAt,
      currency: "NGN",
      feePayer: "CUSTOMER_PAYS",
      status: EventStatus.PUBLISHED,
      ticketTypes: [
        {
          name: "VIP Pass",
          price: 5000,
          currency: "NGN",
          totalCapacity: 50,
          minPerBooking: 1,
          maxPerBooking: 5,
          isActive: true,
        },
      ],
    });
    createdEventIds.push(event.id);
    const tier = event.ticketTypes[0];

    const mockAdapter: PaymentGatewayAdapter = {
      provider: "PAYSTACK",
      async initializeTransaction(input) {
        return {
          provider: "PAYSTACK",
          reference: input.reference,
          checkoutUrl: `https://checkout.paystack.com/mock_${input.reference}`,
        };
      },
      async verifyTransaction(reference) {
        const pay = await prisma.payment.findUniqueOrThrow({
          where: { providerReference: reference },
        });
        return {
          provider: "PAYSTACK",
          reference,
          providerTransactionId: `ps_tx_${reference}`,
          status: "success",
          amountMinorUnits: Number(pay.amountKobo ?? 0n),
          feesMinorUnits: mockVerifyFeesMinor,
          currency: "NGN",
          paymentMethod: "card",
        };
      },
      async initiateRefund(input) {
        capturedRefundAmounts.push(input.amountMinorUnits);
        return {
          provider: "PAYSTACK",
          refundReference: `ps_ref_${runId}_${capturedRefundAmounts.length}`,
          status: mockRefundStatus,
          amountMinorUnits: input.amountMinorUnits,
          currency: input.currency,
        };
      },
      async verifyRefund(refundReference) {
        return {
          provider: "PAYSTACK",
          refundReference,
          status: mockRefundStatus,
          amountMinorUnits:
            capturedRefundAmounts[capturedRefundAmounts.length - 1] ?? 0,
          currency: "NGN",
        };
      },
      verifyWebhookSignature() {
        return true;
      },
      parseWebhookEvent() {
        throw new Error("Unused in Phase 6B test");
      },
    };
    setPaymentGatewayAdapterOverride("PAYSTACK", mockAdapter);

    // 1. Legacy endpoint returns 410 Gone
    const legacyRes = await legacyAdminRefundPost();
    assert(
      legacyRes.status === 410,
      "Legacy POST /api/admin/bookings/[id]/refund returns HTTP 410 Gone"
    );

    // 2. Customer booking + Paystack verification + notifications + reconciliation flag
    const booking1 = await BookingService.createBooking(customerUser.id, {
      eventId: event.id,
      customerName: "Ada Buyer",
      customerEmail: customerUser.email,
      items: [{ ticketTypeId: tier.id, quantity: 1 }],
    });
    createdBookingIds.push(booking1.id);

    const init1 = await PaymentService.initializePayment(
      customerUser.id,
      { bookingId: booking1.id, provider: "PAYSTACK" },
      "http://localhost:3000"
    );
    // Simulate Paystack fee (₦500 = 50,000 kobo) > platform commission (₦350 = 35,000 kobo)
    mockVerifyFeesMinor = 50_000;
    const verify1 = await PaymentService.verifyAndProcessPayment(init1.reference);
    assert(
      verify1.outcome === "CONFIRMED_AND_ISSUED",
      "Payment verified and tickets issued"
    );

    const payment1 = await prisma.payment.findUniqueOrThrow({
      where: { id: init1.paymentId },
    });
    assert(
      payment1.reconciliationStatus === "PENDING_REVIEW" &&
        payment1.paystackFeeKobo === 50_000n,
      "Payment flagged PENDING_REVIEW when Paystack data.fees exceeds platform commission"
    );

    const custNotifsBefore = await NotificationService.listUserNotifications(
      customerUser.id
    );
    assert(
      custNotifsBefore.items.some((n) => n.type === "PAYMENT_SUCCEEDED") &&
        custNotifsBefore.items.some((n) => n.type === "TICKETS_ISSUED"),
      "Customer received PAYMENT_SUCCEEDED and TICKETS_ISSUED notifications"
    );

    const dupNotif = await NotificationService.dispatch({
      userId: customerUser.id,
      type: "PAYMENT_SUCCEEDED",
      title: "Dup",
      message: "Dup",
      idempotencyKey: `notif:pay_ok:cust:${payment1.id}`,
    });
    assert(
      dupNotif.duplicate === true,
      "Duplicate notification with same idempotencyKey is safely suppressed"
    );

    // 3. Customer refund request -> pending Paystack refund -> verified completion
    const reqRes = await RefundService.requestRefund(
      { id: customerUser.id, role: UserRole.CUSTOMER },
      { bookingId: booking1.id, reason: "Unable to attend concert" }
    );
    assert(
      reqRes.refund.status === RefundStatus.REQUESTED,
      "Customer refund request created in REQUESTED status"
    );

    mockRefundStatus = "pending";
    const approvePending = await RefundService.reviewRefund(
      superAdmin.id,
      reqRes.refund.id,
      { decision: "APPROVED" }
    );
    assert(
      approvePending.refund.status === RefundStatus.PROCESSING,
      "Pending Paystack refund keeps Refund in PROCESSING without invalidating tickets"
    );
    const ticketsWhilePending = await prisma.individualTicket.findMany({
      where: { bookingId: booking1.id },
    });
    assert(
      ticketsWhilePending.every((t) => t.status === TicketStatus.VALID),
      "Tickets remain VALID while Paystack refund is pending"
    );

    mockRefundStatus = "processed";
    const verifiedComplete = await RefundService.executeApprovedRefund(
      reqRes.refund.id,
      superAdmin.id
    );
    assert(
      verifiedComplete.refund.status === RefundStatus.COMPLETED,
      "Verified Paystack refund transitions Refund to COMPLETED"
    );
    const ticketsAfterRefund = await prisma.individualTicket.findMany({
      where: { bookingId: booking1.id },
    });
    assert(
      ticketsAfterRefund.every((t) => t.status === TicketStatus.REFUNDED),
      "Confirmed refund invalidates IndividualTickets (REFUNDED)"
    );

    await assertThrows(
      () =>
        RefundService.requestRefund(
          { id: customerUser.id, role: UserRole.CUSTOMER },
          { bookingId: booking1.id, reason: "Duplicate attempt" }
        ),
      "Duplicate refund request on already-refunded booking is blocked"
    );

    // 4. Event cancellation face-value-only refund + failed/retry + no inventory restoration
    const booking2 = await BookingService.createBooking(customerUser.id, {
      eventId: event.id,
      customerName: "Ada Buyer",
      customerEmail: customerUser.email,
      items: [{ ticketTypeId: tier.id, quantity: 2 }],
    });
    createdBookingIds.push(booking2.id);
    const init2 = await PaymentService.initializePayment(
      customerUser.id,
      { bookingId: booking2.id, provider: "PAYSTACK" },
      "http://localhost:3000"
    );
    mockVerifyFeesMinor = 15_000;
    await PaymentService.verifyAndProcessPayment(init2.reference);

    const tierBeforeCancel = await prisma.ticketType.findUniqueOrThrow({
      where: { id: tier.id },
    });
    await EventService.updateEventStatus(
      org.id,
      event.id,
      EventStatus.CANCELLED
    );

    const refundsBeforeExplicitCancel = await prisma.refund.count({
      where: { bookingId: booking2.id },
    });
    assert(
      refundsBeforeExplicitCancel === 0,
      "Transitioning event to CANCELLED does not auto-issue refunds without explicit initiation"
    );

    // Simulate transient Paystack refund failure first, then retry!
    mockRefundStatus = "failed";
    const cancelFailSummary =
      await RefundService.initiateEventCancellationRefunds(
        superAdmin.id,
        event.id,
        { reason: "Venue unavailable" }
      );
    assert(
      cancelFailSummary.failed === 1 && cancelFailSummary.completed === 0,
      "Failed Paystack cancellation refund is recorded as FAILED without invalidating tickets"
    );

    mockRefundStatus = "processed";
    const cancelRetrySummary =
      await RefundService.initiateEventCancellationRefunds(
        superAdmin.id,
        event.id,
        { reason: "Venue unavailable" }
      );
    assert(
      cancelRetrySummary.completed === 1 &&
        cancelRetrySummary.items[0]?.amountKobo === "1000000",
      "Retry of event-cancellation refund succeeds with face-value-only amount (1,000,000 kobo, excluding 70,000 kobo commission)"
    );

    const cancelRefundRow = await prisma.refund.findUniqueOrThrow({
      where: { id: cancelRetrySummary.items[0].refundId! },
    });
    assert(
      cancelRefundRow.refundPolicy === "EVENT_CANCELLATION" &&
        cancelRefundRow.platformCommissionReversedKobo === 0n,
      "Cancellation refund retains platform commission (platformCommissionReversedKobo = 0n)"
    );

    const tierAfterCancelRefund = await prisma.ticketType.findUniqueOrThrow({
      where: { id: tier.id },
    });
    assert(
      tierAfterCancelRefund.availableCapacity ===
        tierBeforeCancel.availableCapacity,
      "Cancelled-event refund does NOT restore inventory to availableCapacity"
    );

    const commAcctAfter = (await prisma.ledgerAccount.findUniqueOrThrow({
      where: { id: sysAccts[SYSTEM_LEDGER_ACCOUNTS.PLATFORM_COMMISSION_REVENUE.code].id },
    })).balanceKobo;
    assert(
      commAcctAfter - commAcctBefore === 70_000n,
      "Ledger retains ₦700 (70,000 kobo) platform commission from the 2 cancelled-event tickets"
    );

    const cancelIdemSummary =
      await RefundService.initiateEventCancellationRefunds(
        superAdmin.id,
        event.id
      );
    assert(
      cancelIdemSummary.totalBookingsScanned === 0 &&
        cancelIdemSummary.completed === 0,
      "Re-running event cancellation refunds finds 0 remaining CONFIRMED bookings and creates 0 duplicate refunds"
    );

    console.log("\n=================================================================");
    console.log(`  ALL ${passed} PHASE 6B ASSERTIONS PASSED SUCCESSFULLY!`);
    console.log("=================================================================\n");
  } finally {
    clearAllPaymentGatewayAdapterOverrides();
    if (createdBookingIds.length > 0) {
      await prisma.refund.deleteMany({
        where: { bookingId: { in: createdBookingIds } },
      });
      const jTxs = await prisma.journalTransaction.findMany({
        where: { bookingId: { in: createdBookingIds } },
        select: { id: true },
      });
      if (jTxs.length > 0) {
        const txIds = jTxs.map((t) => t.id);
        await prisma.$transaction(
          async (tx) => {
            await tx.$executeRawUnsafe(`ALTER TABLE "JournalEntry" DISABLE TRIGGER trg_immutable_journal_entry`);
            await tx.$executeRawUnsafe(`ALTER TABLE "JournalTransaction" DISABLE TRIGGER trg_immutable_journal_transaction`);
            await tx.$executeRawUnsafe(`ALTER TABLE "JournalEntry" DISABLE TRIGGER trg_verify_journal_entry_balance`);
            await tx.journalEntry.deleteMany({ where: { journalTransactionId: { in: txIds } } });
            await tx.journalTransaction.deleteMany({ where: { id: { in: txIds } } });
            await tx.$executeRawUnsafe(`ALTER TABLE "JournalEntry" ENABLE TRIGGER trg_verify_journal_entry_balance`);
            await tx.$executeRawUnsafe(`ALTER TABLE "JournalEntry" ENABLE TRIGGER trg_immutable_journal_entry`);
            await tx.$executeRawUnsafe(`ALTER TABLE "JournalTransaction" ENABLE TRIGGER trg_immutable_journal_transaction`);
          },
          { timeout: 30000, maxWait: 10000 }
        );
      }
      await prisma.individualTicket.deleteMany({
        where: { bookingId: { in: createdBookingIds } },
      });
      await prisma.payment.deleteMany({
        where: { bookingId: { in: createdBookingIds } },
      });
      await prisma.booking.deleteMany({
        where: { id: { in: createdBookingIds } },
      });
    }
    if (createdEventIds.length > 0) {
      await prisma.ticketType.deleteMany({
        where: { eventId: { in: createdEventIds } },
      });
      await prisma.event.deleteMany({
        where: { id: { in: createdEventIds } },
      });
    }
    if (createdOrgIds.length > 0) {
      await prisma.ledgerAccount.deleteMany({
        where: { organizerId: { in: createdOrgIds } },
      });
      await prisma.paymentAccount.deleteMany({
        where: { organizerId: { in: createdOrgIds } },
      });
      await prisma.organizerProfile.deleteMany({
        where: { id: { in: createdOrgIds } },
      });
    }
    if (createdUserIds.length > 0) {
      await prisma.notification.deleteMany({
        where: { userId: { in: createdUserIds } },
      });
      await prisma.auditLog.deleteMany({
        where: { userId: { in: createdUserIds } },
      });
      await prisma.user.deleteMany({
        where: { id: { in: createdUserIds } },
      });
    }
    await prisma.$disconnect();
    console.log("[CLEANUP] All Phase 6B test fixtures cleaned up.");
  }
}

run().catch((err) => {
  console.error("Phase 6B test suite failed:", err);
  process.exit(1);
});
