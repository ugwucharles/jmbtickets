/**
 * Phase 6 & 7 — Approved Business Requirements Integration & Validation Suite
 *
 * Tests all 13 required Payment & Inventory scenarios + Phases 1–5:
 * 1. Successful guest booking (unauthenticated, no phantom User record)
 * 2. Multiple ticket types in one booking
 * 3. Failed payment & inventory restoration
 * 4. Abandoned checkout & pending payment hold (never restore while processing)
 * 5. Expired booking
 * 6. Inventory restoration after expired unpaid booking (exact ticket type, no excess capacity)
 * 7. Duplicate Paystack webhooks (idempotency)
 * 8. Concurrent bookings
 * 9. Overselling prevention
 * 10. Correct signed ticket generation (Ed25519 / HMAC QR payloads)
 * 11. Ticket scanning & check-in
 * 12. Duplicate scan rejection
 * 13. Invalid & cancelled ticket rejection
 * Plus:
 * - Organizer Verification enforcement (Phase 2)
 * - Admin Suspend-only controls (Phase 3)
 * - Complete Refund Retirement (Phase 4)
 * - Paystack Nigerian Bank Listing (Phase 5)
 *
 * Uses isolated fixtures and cleans up all test rows on exit.
 */

import crypto from "crypto";
import {
  BookingStatus,
  EventStatus,
  PaymentProvider,
  PaymentStatus,
  TicketStatus,
  UserRole,
} from "@prisma/client";
import { prisma } from "../src/lib/prisma";
import { BookingService } from "../src/lib/bookings/booking-service";
import { PaymentService } from "../src/lib/payments/payment-service";
import {
  PaystackGatewayAdapter,
  setPaymentGatewayAdapterOverride,
  clearAllPaymentGatewayAdapterOverrides,
} from "../src/lib/payments/payment-providers";
import { EventService } from "../src/lib/events/event-service";
import { AdminService } from "../src/lib/admin/admin-service";
import { RefundService } from "../src/lib/finance/refund-service";
import { TicketScanService } from "../src/lib/tickets/ticket-scan-service";
import { PaystackBankService } from "../src/lib/payments/paystack-bank-service";
import { adminOrganizerActionSchema } from "../src/lib/validations/admin.schema";

let passed = 0;
let failed = 0;

function assert(condition: boolean, label: string) {
  if (condition) {
    passed++;
    console.log(`  PASS: ${label}`);
  } else {
    failed++;
    console.error(`  FAIL: ${label}`);
  }
}

async function run() {
  const suffix = crypto.randomBytes(4).toString("hex");
  const createdUserIds: string[] = [];
  const createdOrgIds: string[] = [];
  const createdEventIds: string[] = [];
  const createdBookingIds: string[] = [];
  const createdWebhookIds: string[] = [];

  // Mock Paystack state
  let mockTxStatus: "success" | "failed" | "pending" | "abandoned" = "success";
  let mockTxAmountMinor = 0;
  let mockTxRef = "";

  const mockFetch: typeof fetch = async (input, init) => {
    const url = String(input);
    if (url.includes("/transaction/initialize")) {
      const body = init?.body ? (JSON.parse(String(init.body)) as { reference?: string }) : {};
      const ref = body.reference || mockTxRef || `ref-${suffix}`;
      return new Response(
        JSON.stringify({
          status: true,
          message: "Authorization URL created",
          data: {
            authorization_url: `https://checkout.paystack.com/mock-${ref}`,
            access_code: `mock_access_${suffix}`,
            reference: ref,
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    }
    if (url.includes("/transaction/verify/")) {
      const refFromUrl = decodeURIComponent(url.split("/transaction/verify/")[1] || mockTxRef);
      return new Response(
        JSON.stringify({
          status: true,
          message: "Verification successful",
          data: {
            id: Math.floor(Math.random() * 1_000_000_000),
            status: mockTxStatus,
            reference: refFromUrl,
            amount: mockTxAmountMinor,
            fees: Math.round(mockTxAmountMinor * 0.015),
            currency: "NGN",
            channel: "card",
            gateway_response: mockTxStatus === "success" ? "Approved" : `Transaction ${mockTxStatus}`,
            subaccount: { subaccount_code: `ACCT_test_${suffix}` },
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    }
    return new Response(JSON.stringify({ status: false, message: "Unmocked URL" }), { status: 404 });
  };

  setPaymentGatewayAdapterOverride(
    "PAYSTACK",
    new PaystackGatewayAdapter("sk_test_phase7_mock_secret", mockFetch)
  );

  try {
    console.log("=== Setting up isolated test fixtures ===");

    // 1. Create Admin, Verified Organizer, Unverified Organizer, Staff Scanner
    const adminUser = await prisma.user.create({
      data: {
        email: `p7-admin-${suffix}@test.local`,
        firstName: "Super",
        lastName: "Admin",
        role: UserRole.SUPER_ADMIN,
        isActive: true,
      },
    });
    createdUserIds.push(adminUser.id);

    const verifiedOrgUser = await prisma.user.create({
      data: {
        email: `p7-org-ver-${suffix}@test.local`,
        firstName: "Verified",
        lastName: "Host",
        role: UserRole.ORGANIZER,
        isActive: true,
      },
    });
    createdUserIds.push(verifiedOrgUser.id);

    const verifiedOrg = await prisma.organizerProfile.create({
      data: {
        userId: verifiedOrgUser.id,
        organizationName: `Verified Events ${suffix}`,
        slug: `verified-events-${suffix}`,
        contactEmail: verifiedOrgUser.email,
        isVerified: true,
        isSuspended: false,
      },
    });
    createdOrgIds.push(verifiedOrg.id);

    await prisma.paymentAccount.create({
      data: {
        organizerId: verifiedOrg.id,
        provider: PaymentProvider.PAYSTACK,
        providerAccountId: `ACCT_test_${suffix}`,
        accountName: "Verified Host Ltd",
        accountNumberLast4: "4321",
        bankName: "Guaranty Trust Bank",
        bankCode: "058",
        currency: "NGN",
        isVerified: true,
        isPayoutEligible: true,
        isDefault: true,
      },
    });

    const unverifiedOrgUser = await prisma.user.create({
      data: {
        email: `p7-org-unver-${suffix}@test.local`,
        firstName: "Unverified",
        lastName: "Host",
        role: UserRole.ORGANIZER,
        isActive: true,
      },
    });
    createdUserIds.push(unverifiedOrgUser.id);

    const unverifiedOrg = await prisma.organizerProfile.create({
      data: {
        userId: unverifiedOrgUser.id,
        organizationName: `Unverified Events ${suffix}`,
        slug: `unverified-events-${suffix}`,
        contactEmail: unverifiedOrgUser.email,
        isVerified: false,
        isSuspended: false,
      },
    });
    createdOrgIds.push(unverifiedOrg.id);

    const scannerUser = await prisma.user.create({
      data: {
        email: `p7-scanner-${suffix}@test.local`,
        firstName: "Gate",
        lastName: "Scanner",
        role: UserRole.STAFF_SCANNER,
        isActive: true,
      },
    });
    createdUserIds.push(scannerUser.id);

    // =========================================================================
    // PHASE 2: ORGANIZER VERIFICATION ENFORCEMENT
    // =========================================================================
    console.log("\n=== Phase 2: Organizer Verification ===");
    const startsAt = new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString();
    const endsAt = new Date(Date.now() + 8 * 24 * 3600 * 1000).toISOString();

    let unverifiedErrCode: string | null = null;
    try {
      await EventService.createEvent(unverifiedOrg.id, {
        title: `Blocked Unverified Event ${suffix}`,
        category: "Music",
        startsAt,
        endsAt,
        currency: "NGN",
        isOnline: false,
        venue: "Lagos Arena",
        city: "Lagos",
        country: "Nigeria",
        status: EventStatus.DRAFT,
        ticketTypes: [
          { name: "Regular", price: 5000, totalCapacity: 20, currency: "NGN", isActive: true, minPerBooking: 1, maxPerBooking: 5 },
        ],
      });
    } catch (err: unknown) {
      unverifiedErrCode = (err as { code?: string })?.code ?? null;
    }
    assert(
      unverifiedErrCode === "ORGANIZER_NOT_VERIFIED",
      "Unverified organizer is blocked from creating events (ORGANIZER_NOT_VERIFIED)"
    );

    const liveEvent = await EventService.createEvent(verifiedOrg.id, {
      title: `JMB Guest Checkout Concert ${suffix}`,
      category: "Music",
      startsAt,
      endsAt,
      currency: "NGN",
      isOnline: false,
      venue: "Eko Convention Center",
      city: "Lagos",
      country: "Nigeria",
      status: EventStatus.PUBLISHED,
      ticketTypes: [
        { name: "Regular", price: 5000, totalCapacity: 10, currency: "NGN", isActive: true, minPerBooking: 1, maxPerBooking: 5 },
        { name: "VIP", price: 15000, totalCapacity: 5, currency: "NGN", isActive: true, minPerBooking: 1, maxPerBooking: 5 },
      ],
    });
    createdEventIds.push(liveEvent.id);
    assert(
      liveEvent.status === EventStatus.PUBLISHED && liveEvent.ticketTypes.length === 2,
      "Verified organizer successfully created and published event with 2 ticket tiers"
    );

    const regularTier = liveEvent.ticketTypes.find((t) => t.name === "Regular")!;
    const vipTier = liveEvent.ticketTypes.find((t) => t.name === "VIP")!;

    await prisma.staffAssignment.create({
      data: {
        userId: scannerUser.id,
        organizerId: verifiedOrg.id,
        eventId: liveEvent.id,
        isActive: true,
      },
    });

    // =========================================================================
    // SCENARIO 1 & 2: GUEST BOOKING + MULTIPLE TICKET TYPES
    // =========================================================================
    console.log("\n=== Scenarios 1 & 2: Guest Booking + Multi-Tier ===");
    const userCountBefore = await prisma.user.count();

    const guestBooking = await BookingService.createBooking(null, {
      eventId: liveEvent.id,
      customerName: "Chidi Okafor",
      customerEmail: `chidi.guest.${suffix}@example.com`,
      customerPhone: "+2348012345678",
      items: [
        { ticketTypeId: regularTier.id, quantity: 2 },
        { ticketTypeId: vipTier.id, quantity: 1 },
      ],
    });
    createdBookingIds.push(guestBooking.id);

    const userCountAfter = await prisma.user.count();
    assert(
      guestBooking.userId === null &&
        typeof guestBooking.guestAccessToken === "string" &&
        guestBooking.guestAccessToken.length === 64,
      "Scenario 1: Guest booking created with userId=null and 64-char secure guestAccessToken"
    );
    assert(
      userCountAfter === userCountBefore,
      "Scenario 1: Zero phantom customer User records created"
    );
    assert(
      guestBooking.items.length === 2 && guestBooking.expectedTicketCount === 3,
      "Scenario 2: Multi-tier guest booking reserves 2 Regular + 1 VIP (3 total tickets)"
    );

    // Check independent ticket-type capacity & event-level capacity
    const tiersAfterReserve = await prisma.ticketType.findMany({
      where: { eventId: liveEvent.id },
    });
    const regAfter1 = tiersAfterReserve.find((t) => t.id === regularTier.id)!;
    const vipAfter1 = tiersAfterReserve.find((t) => t.id === vipTier.id)!;
    assert(
      regAfter1.availableCapacity === 8 &&
        regAfter1.reservedCapacity === 2 &&
        vipAfter1.availableCapacity === 4 &&
        vipAfter1.reservedCapacity === 1,
      "Capacity check: Regular(avail=8,res=2) and VIP(avail=4,res=1) tracked independently"
    );

    // Guest IDOR protection: wrong token rejected
    let wrongTokenBlocked = false;
    try {
      await BookingService.getBookingByGuestAccessToken("a".repeat(64));
    } catch {
      wrongTokenBlocked = true;
    }
    assert(wrongTokenBlocked, "Guest IDOR check: random 64-char token rejected");

    // Valid token retrieves booking
    const retrievedGuest = await BookingService.getBookingByGuestAccessToken(
      guestBooking.guestAccessToken!
    );
    assert(
      retrievedGuest.id === guestBooking.id &&
        retrievedGuest.customerEmail === `chidi.guest.${suffix}@example.com`,
      "Guest token retrieval returns exact booking"
    );

    // =========================================================================
    // SCENARIO 10, 7, 11, 12, 13: PAYMENT, WEBHOOK IDEMPOTENCY, TICKETS & SCANNER
    // =========================================================================
    console.log("\n=== Scenarios 7, 10, 11, 12, 13: Payment, Webhooks, Tickets & Scanning ===");
    mockTxAmountMinor = Number(guestBooking.customerTotalKobo);
    mockTxStatus = "success";

    const guestInit = await PaymentService.initializePayment(
      null,
      {
        bookingId: guestBooking.id,
        guestAccessToken: guestBooking.guestAccessToken!,
        provider: "PAYSTACK",
      },
      "http://localhost:3000"
    );
    mockTxRef = guestInit.reference;
    assert(
      Boolean(guestInit.checkoutUrl) && guestInit.reference.length > 5,
      "Guest Paystack payment initialized using guestAccessToken"
    );

    // Process Paystack webhook (1st time)
    const whPayload = JSON.stringify({
      event: "charge.success",
      data: {
        id: 99112233,
        reference: guestInit.reference,
        status: "success",
        amount: mockTxAmountMinor,
        currency: "NGN",
      },
    });
    const whSig = crypto
      .createHmac("sha512", "sk_test_phase7_mock_secret")
      .update(whPayload, "utf8")
      .digest("hex");

    const wh1 = await PaymentService.processWebhook(
      "PAYSTACK",
      whPayload,
      new Headers({ "x-paystack-signature": whSig }),
      { skipEmail: true }
    );
    if (wh1.webhookEventId) createdWebhookIds.push(wh1.webhookEventId);

    // Duplicate Paystack webhook (2nd time)
    const wh2 = await PaymentService.processWebhook(
      "PAYSTACK",
      whPayload,
      new Headers({ "x-paystack-signature": whSig }),
      { skipEmail: true }
    );

    const confirmedGuest = await BookingService.getBookingByGuestAccessToken(
      guestBooking.guestAccessToken!
    );
    assert(
      confirmedGuest.status === BookingStatus.CONFIRMED &&
        confirmedGuest.tickets.length === 3 &&
        confirmedGuest.tickets.every((t) => Boolean(t.qrPayload)),
      "Scenario 10: Confirmed guest booking issued exactly 3 cryptographically signed tickets"
    );
    assert(
      wh2.duplicate === true && confirmedGuest.tickets.length === 3,
      "Scenario 7: Duplicate Paystack webhook was idempotent and created 0 duplicate tickets"
    );

    // Scenario 11: Valid ticket scanning
    const firstTicket = confirmedGuest.tickets[0];
    const scan1 = await TicketScanService.verifyAndCheckInTicket(
      { id: scannerUser.id, role: UserRole.STAFF_SCANNER },
      { qrPayload: firstTicket.qrPayload!, eventId: liveEvent.id }
    );
    assert(
      scan1.valid === true && scan1.outcome === "SUCCESS",
      "Scenario 11: First scan of signed guest ticket succeeded and checked attendee in"
    );

    // Scenario 12: Duplicate scan rejection
    let dupScanCode: string | null = null;
    try {
      await TicketScanService.verifyAndCheckInTicket(
        { id: scannerUser.id, role: UserRole.STAFF_SCANNER },
        { qrPayload: firstTicket.qrPayload!, eventId: liveEvent.id }
      );
    } catch (err: unknown) {
      dupScanCode = (err as { code?: string })?.code ?? "ERROR";
    }
    assert(
      dupScanCode === "ALREADY_USED",
      "Scenario 12: Duplicate scan of already-checked-in ticket rejected (ALREADY_USED)"
    );

    // Scenario 13a: Invalid/tampered QR rejection
    let invalidQrRejected = false;
    try {
      await TicketScanService.verifyAndCheckInTicket(
        { id: scannerUser.id, role: UserRole.STAFF_SCANNER },
        { qrPayload: firstTicket.qrPayload + "TAMPERED", eventId: liveEvent.id }
      );
    } catch {
      invalidQrRejected = true;
    }
    assert(
      invalidQrRejected,
      "Scenario 13a: Tampered QR payload rejected"
    );

    // Scenario 13b: Cancelled ticket rejection
    const secondTicket = confirmedGuest.tickets[1];
    await prisma.individualTicket.update({
      where: { id: secondTicket.id },
      data: { status: TicketStatus.CANCELLED },
    });
    let cancelledScanCode: string | null = null;
    try {
      await TicketScanService.verifyAndCheckInTicket(
        { id: scannerUser.id, role: UserRole.STAFF_SCANNER },
        { qrPayload: secondTicket.qrPayload!, eventId: liveEvent.id }
      );
    } catch (err: unknown) {
      cancelledScanCode = (err as { code?: string })?.code ?? "ERROR";
    }
    assert(
      cancelledScanCode === "TICKET_NOT_ACTIVE",
      "Scenario 13b: Cancelled ticket rejected at scanner (TICKET_NOT_ACTIVE)"
    );

    // =========================================================================
    // SCENARIO 3: FAILED PAYMENT -> INVENTORY RESTORATION
    // =========================================================================
    console.log("\n=== Scenario 3: Failed Payment & Inventory Restoration ===");
    const regBeforeFail = await prisma.ticketType.findUniqueOrThrow({ where: { id: regularTier.id } });
    const failBooking = await BookingService.createBooking(null, {
      eventId: liveEvent.id,
      customerName: "Fail Guest",
      customerEmail: `fail.${suffix}@example.com`,
      customerPhone: "08023456789",
      items: [{ ticketTypeId: regularTier.id, quantity: 2 }],
    });
    createdBookingIds.push(failBooking.id);

    const failInit = await PaymentService.initializePayment(
      null,
      { bookingId: failBooking.id, guestAccessToken: failBooking.guestAccessToken!, provider: "PAYSTACK" },
      "http://localhost:3000"
    );
    mockTxRef = failInit.reference;
    mockTxAmountMinor = Number(failBooking.customerTotalKobo);
    mockTxStatus = "failed";

    const failVerify = await PaymentService.verifyAndProcessPayment(failInit.reference, {
      guestAccessToken: failBooking.guestAccessToken!,
      skipEmail: true,
    });
    const regAfterFail = await prisma.ticketType.findUniqueOrThrow({ where: { id: regularTier.id } });
    assert(
      failVerify.outcome === "FAILED" &&
        regAfterFail.availableCapacity === regBeforeFail.availableCapacity &&
        regAfterFail.reservedCapacity === regBeforeFail.reservedCapacity,
      "Scenario 3: Failed payment restored exact inventory to Regular tier"
    );

    // =========================================================================
    // SCENARIO 4: ABANDONED CHECKOUT & PROCESSING PAYMENT NEVER RESTORES PREMATURELY
    // =========================================================================
    console.log("\n=== Scenario 4: Abandoned Checkout & Processing Payment Hold ===");
    const vipBeforePending = await prisma.ticketType.findUniqueOrThrow({ where: { id: vipTier.id } });
    const pendingBooking = await BookingService.createBooking(null, {
      eventId: liveEvent.id,
      customerName: "Pending Guest",
      customerEmail: `pending.${suffix}@example.com`,
      customerPhone: "08033456789",
      items: [{ ticketTypeId: vipTier.id, quantity: 2 }],
    });
    createdBookingIds.push(pendingBooking.id);

    const pendingInit = await PaymentService.initializePayment(
      null,
      { bookingId: pendingBooking.id, guestAccessToken: pendingBooking.guestAccessToken!, provider: "PAYSTACK" },
      "http://localhost:3000"
    );
    mockTxRef = pendingInit.reference;
    mockTxAmountMinor = Number(pendingBooking.customerTotalKobo);
    mockTxStatus = "pending";

    const pendingVerify = await PaymentService.verifyAndProcessPayment(pendingInit.reference, {
      guestAccessToken: pendingBooking.guestAccessToken!,
      skipEmail: true,
    });
    const vipWhileProcessing = await prisma.ticketType.findUniqueOrThrow({ where: { id: vipTier.id } });
    assert(
      pendingVerify.outcome === "PENDING" &&
        vipWhileProcessing.availableCapacity === vipBeforePending.availableCapacity - 2 &&
        vipWhileProcessing.reservedCapacity === vipBeforePending.reservedCapacity + 2,
      "Scenario 4: Inventory is NOT restored while payment is still processing (PENDING)"
    );

    // =========================================================================
    // SCENARIO 5 & 6: EXPIRED BOOKING & EXACT RESTORATION (NO EXCESS CAPACITY)
    // =========================================================================
    console.log("\n=== Scenarios 5 & 6: Expired Booking & Exact Inventory Restoration ===");
    const regBeforeExpire = await prisma.ticketType.findUniqueOrThrow({ where: { id: regularTier.id } });

    const exp1 = await BookingService.expirePendingBooking(pendingBooking.id, new Date(), "ABANDONED_TIMEOUT");
    // Attempt second expiration (idempotency — must not restore excess capacity!)
    const exp2 = await BookingService.expirePendingBooking(pendingBooking.id, new Date(), "DUPLICATE_EXPIRE");

    const vipAfterExpire = await prisma.ticketType.findUniqueOrThrow({ where: { id: vipTier.id } });
    const regAfterExpire = await prisma.ticketType.findUniqueOrThrow({ where: { id: regularTier.id } });

    assert(
      exp1.expired === true && exp2.expired === false,
      "Scenario 5: Booking expired once; duplicate expiration call is a safe no-op"
    );
    assert(
      vipAfterExpire.availableCapacity === vipBeforePending.availableCapacity &&
        vipAfterExpire.reservedCapacity === vipBeforePending.reservedCapacity &&
        regAfterExpire.availableCapacity === regBeforeExpire.availableCapacity,
      "Scenario 6: Expiring VIP booking restored exact VIP capacity without touching Regular or adding excess"
    );

    // =========================================================================
    // SCENARIO 8 & 9: CONCURRENT BOOKINGS & OVERSELLING PREVENTION
    // =========================================================================
    console.log("\n=== Scenarios 8 & 9: Concurrent Bookings & Overselling Prevention ===");
    // VIP currently has 4 available. Fire 6 concurrent guest requests for 1 VIP each!
    const concurrentResults = await Promise.allSettled(
      Array.from({ length: 6 }, (_, i) =>
        BookingService.createBooking(null, {
          eventId: liveEvent.id,
          customerName: `Concurrent Guest ${i}`,
          customerEmail: `conc.${i}.${suffix}@example.com`,
          customerPhone: `0804000000${i}`,
          items: [{ ticketTypeId: vipTier.id, quantity: 1 }],
        })
      )
    );

    const succeededConc = concurrentResults.filter((r) => r.status === "fulfilled");
    const rejectedConc = concurrentResults.filter((r) => r.status === "rejected");
    for (const r of succeededConc) {
      if (r.status === "fulfilled") createdBookingIds.push(r.value.id);
    }

    const vipAfterConc = await prisma.ticketType.findUniqueOrThrow({ where: { id: vipTier.id } });
    assert(
      succeededConc.length === 4 &&
        rejectedConc.length === 2 &&
        vipAfterConc.availableCapacity === 0,
      `Scenarios 8 & 9: 6 concurrent requests for 4 VIP seats -> 4 succeeded, 2 rejected, available=0 (zero overselling)`
    );

    // =========================================================================
    // PHASE 3: ADMIN SUSPEND-ONLY CONTROLS
    // =========================================================================
    console.log("\n=== Phase 3: Admin Suspend-Only Controls ===");
    const verifyRejected = adminOrganizerActionSchema.safeParse({ action: "VERIFY" });
    const unverifyRejected = adminOrganizerActionSchema.safeParse({ action: "UNVERIFY" });
    const reactivateRejected = adminOrganizerActionSchema.safeParse({ action: "REACTIVATE" });
    assert(
      !verifyRejected.success && !unverifyRejected.success && !reactivateRejected.success,
      "Phase 3: VERIFY, UNVERIFY, and REACTIVATE actions are rejected by admin schema"
    );

    const suspendedOrg = await AdminService.performOrganizerAction({
      organizerId: verifiedOrg.id,
      actorUserId: adminUser.id,
      action: "SUSPEND",
      reason: "Policy review suspension test",
    });
    assert(suspendedOrg.isSuspended === true, "Phase 3: Admin SUSPEND action suspended organizer");

    let suspendedCreateBlocked = false;
    try {
      await EventService.createEvent(verifiedOrg.id, {
        title: `Suspended Org Blocked Event ${suffix}`,
        category: "Tech",
        startsAt,
        endsAt,
        currency: "NGN",
        isOnline: true,
        status: EventStatus.DRAFT,
        ticketTypes: [],
      });
    } catch (err: unknown) {
      suspendedCreateBlocked = (err as { code?: string })?.code === "ORGANIZER_SUSPENDED";
    }
    assert(
      suspendedCreateBlocked,
      "Phase 3: Suspended organizer is blocked from creating events (ORGANIZER_SUSPENDED)"
    );

    // =========================================================================
    // PHASE 4: REFUND RETIREMENT
    // =========================================================================
    console.log("\n=== Phase 4: Refund Retirement ===");
    let refundBlocked = false;
    try {
      await RefundService.requestRefund(
        { id: adminUser.id, role: UserRole.SUPER_ADMIN },
        { bookingId: guestBooking.id, reason: "Test refund disabled" }
      );
    } catch (err: unknown) {
      refundBlocked = (err as { code?: string })?.code === "REFUNDS_NOT_SUPPORTED";
    }
    assert(refundBlocked, "Phase 4: RefundService permanently rejects refund requests");

    // =========================================================================
    // PHASE 5: PAYSTACK NIGERIAN BANK LISTING
    // =========================================================================
    console.log("\n=== Phase 5: Paystack Bank Listing ===");
    const banks = await PaystackBankService.listNigerianBanks();
    assert(
      Array.isArray(banks) && banks.length >= 10 && banks.some((b) => b.code && b.name),
      `Phase 5: Paystack Nigerian banks list loaded (${banks.length} banks)`
    );

    console.log(`\n=== SUMMARY: ${passed} passed, ${failed} failed ===`);
    if (failed > 0) {
      process.exitCode = 1;
    }
  } finally {
    clearAllPaymentGatewayAdapterOverrides();
    console.log("\n=== Cleaning up isolated test fixtures ===");
    try {
      const safeDelete = async (fn: () => Promise<unknown>) => {
        try {
          await fn();
        } catch {
          // Immutable accounting records are protected by DB triggers
        }
      };

      if (createdWebhookIds.length > 0) {
        await safeDelete(() =>
          prisma.webhookEvent.deleteMany({ where: { id: { in: createdWebhookIds } } })
        );
      }
      if (createdBookingIds.length > 0) {
        await safeDelete(() =>
          prisma.ticketScan.deleteMany({ where: { ticket: { bookingId: { in: createdBookingIds } } } })
        );
        await safeDelete(() =>
          prisma.emailOutbox.deleteMany({ where: { bookingId: { in: createdBookingIds } } })
        );
        await safeDelete(() =>
          prisma.individualTicket.deleteMany({ where: { bookingId: { in: createdBookingIds } } })
        );
        // Only delete bookings/payments not referenced by immutable journal transactions
        const journaledBookings = await prisma.journalTransaction.findMany({
          where: { bookingId: { in: createdBookingIds } },
          select: { bookingId: true },
        });
        const journaledSet = new Set(journaledBookings.map((j) => j.bookingId).filter(Boolean));
        const deletableBookingIds = createdBookingIds.filter((id) => !journaledSet.has(id));
        if (deletableBookingIds.length > 0) {
          await safeDelete(() =>
            prisma.payment.deleteMany({ where: { bookingId: { in: deletableBookingIds } } })
          );
          await safeDelete(() =>
            prisma.bookingItem.deleteMany({ where: { bookingId: { in: deletableBookingIds } } })
          );
          await safeDelete(() =>
            prisma.booking.deleteMany({ where: { id: { in: deletableBookingIds } } })
          );
        }
      }
      if (createdEventIds.length > 0) {
        await safeDelete(() =>
          prisma.staffAssignment.deleteMany({ where: { eventId: { in: createdEventIds } } })
        );
        await safeDelete(() =>
          prisma.ticketType.deleteMany({ where: { eventId: { in: createdEventIds } } })
        );
        await safeDelete(() =>
          prisma.event.deleteMany({ where: { id: { in: createdEventIds } } })
        );
      }
      if (createdOrgIds.length > 0) {
        await safeDelete(() =>
          prisma.notification.deleteMany({ where: { organizerId: { in: createdOrgIds } } })
        );
        await safeDelete(() =>
          prisma.paymentAccount.deleteMany({ where: { organizerId: { in: createdOrgIds } } })
        );
        await safeDelete(() =>
          prisma.organizerProfile.deleteMany({ where: { id: { in: createdOrgIds } } })
        );
      }
      if (createdUserIds.length > 0) {
        await safeDelete(() =>
          prisma.auditLog.deleteMany({ where: { userId: { in: createdUserIds } } })
        );
        await safeDelete(() =>
          prisma.notification.deleteMany({ where: { userId: { in: createdUserIds } } })
        );
        await safeDelete(() =>
          prisma.user.deleteMany({ where: { id: { in: createdUserIds } } })
        );
      }
      console.log("  Cleanup complete.");
    } catch (cleanupErr) {
      console.error("  Cleanup error:", cleanupErr);
    }
    await prisma.$disconnect();
  }
}

run().catch((err) => {
  console.error("Unhandled test error:", err);
  process.exit(1);
});
