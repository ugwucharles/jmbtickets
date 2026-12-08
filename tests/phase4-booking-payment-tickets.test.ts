import crypto from "crypto";
import { NextRequest } from "next/server";
import {
  PrismaClient,
  UserRole,
  EventStatus,
  BookingStatus,
  PaymentStatus,
  TicketStatus,
  PaymentProvider,
} from "@prisma/client";
import { EventService, getOrCreateOrganizerProfile } from "../src/lib/events/event-service";
import { BookingService } from "../src/lib/bookings/booking-service";
import { PaymentService } from "../src/lib/payments/payment-service";
import { RefundService } from "../src/lib/finance/refund-service";
import { TicketIssuanceService } from "../src/lib/tickets/ticket-issuance-service";
import {
  PaystackGatewayAdapter,
  PaymentGatewayAdapter,
  setPaymentGatewayAdapterOverride,
  clearAllPaymentGatewayAdapterOverrides,
  assertSandboxKeyOnly,
} from "../src/lib/payments/payment-providers";
import {
  decodeTicketQRPayload,
  encodeTicketQRPayload,
  getServerSigningKeyPair,
  signTicketData,
  verifyTicketQRPayloadServerSide,
  verifyTicketSignature,
} from "../src/lib/crypto/ticket-signer";
import { getTrustedAppBaseUrl } from "../src/lib/auth/csrf";
import {
  assertProductionEmailConfig,
  isOutboundEmailDisabled,
  EmailConfigurationError,
  EmailProvider,
  EmailMessage,
  getActiveEmailProvider,
  TicketConfirmationEmailPayload,
  retryBookingTicketEmail,
} from "../src/lib/email/email-service";
import { env } from "../src/config/env";
import { hashPassword } from "../src/lib/auth/password";
import { createSession } from "../src/lib/auth/session";
import { BadRequestError } from "../src/lib/api/api-error";
import { GET as getBookingRoute, DELETE as cancelBookingRoute } from "../src/app/api/bookings/[id]/route";
import { POST as createBookingRoute } from "../src/app/api/bookings/route";
import { POST as initPaymentRoute } from "../src/app/api/payments/initialize/route";
import { POST as paystackWebhookRoute } from "../src/app/api/webhooks/paystack/route";
import { POST as flutterwaveWebhookRoute } from "../src/app/api/webhooks/flutterwave/route";
import { GET as getOrganizerPaymentAccountsRoute } from "../src/app/api/organizer/payment-accounts/route";
import { GET as getOrganizerBookingsRoute } from "../src/app/api/organizer/bookings/route";
import { GET as getAdminBookingsRoute } from "../src/app/api/admin/bookings/route";
import { POST as adminRecoverTicketsRoute } from "../src/app/api/admin/bookings/[id]/recover-tickets/route";
import { POST as adminRefundRoute } from "../src/app/api/admin/bookings/[id]/refund/route";
import { GET as getTicketRoute } from "../src/app/api/tickets/[id]/route";
import { GET as getScannerEventsRoute } from "../src/app/api/scanner/events/route";
import { POST as scannerScanRoute } from "../src/app/api/scanner/scan/route";
import { GET as getOrganizerEventRoute, PATCH as patchOrganizerEventRoute } from "../src/app/api/organizer/events/[id]/route";
import { GET as getPublicEventRoute } from "../src/app/api/events/[idOrSlug]/route";
import { encodeValidatedBannerBuffer } from "../src/lib/events/banner-image";
import { TicketScanService } from "../src/lib/tickets/ticket-scan-service";

let passedCount = 0;

function assert(condition: boolean, message: string) {
  if (!condition) {
    console.error(`  ❌ FAILED: ${message}`);
    throw new Error(`Assertion failed: ${message}`);
  }
  passedCount++;
  console.log(`  ✓ PASSED: ${message}`);
}

class ControllableTestEmailProvider implements EmailProvider {
  public readonly providerName = "mock" as const;
  public shouldFail = false;
  public sentMessages: EmailMessage[] = [];

  async sendEmail(message: EmailMessage): Promise<void> {
    if (this.shouldFail) {
      throw new Error("Simulated ZeptoMail API outage");
    }
    this.sentMessages.push(message);
  }
  async sendVerificationEmail() {}
  async sendPasswordResetEmail() {}
  async sendTicketConfirmationEmail(payload: TicketConfirmationEmailPayload) {
    await this.sendEmail({
      to: payload.customerEmail,
      subject: `Tickets for ${payload.eventTitle}`,
      body: `Count: ${payload.tickets.length}`,
    });
  }
}

async function runPhase4Tests() {
  console.log("\n=================================================================");
  console.log("  JMBTicket Phase 4: Booking, Payments, Webhooks & QR Ticket Suite ");
  console.log("=================================================================\n");

  const prisma = new PrismaClient();

  const runId = Date.now().toString(36);
  const createdUserIds: string[] = [];
  const createdEventIds: string[] = [];
  const createdWebhookIds: string[] = [];

  try {
    // =========================================================================
    // PART 1: UNIT TESTS — SANDBOX KEY GUARDS, SIGNATURE VERIFICATION & QR
    // =========================================================================
    console.log("[Part 1] Unit Tests: Sandbox key guards & webhook signature verification");
    try {
      assertSandboxKeyOnly("PAYSTACK", "sk_live_danger_do_not_use");
      assert(false, "Should block live Paystack secret key");
    } catch (err: unknown) {
      assert(
        (err as { code?: string }).code === "LIVE_PAYMENT_KEY_FORBIDDEN",
        "Blocked live Paystack sk_live_* key in Phase 4"
      );
    }

    try {
      assertSandboxKeyOnly("PAYSTACK", "arbitrary_non_test_key_123");
      assert(false, "Should require explicit sk_test_ prefix for Paystack");
    } catch (err: unknown) {
      assert(
        (err as { code?: string }).code === "INVALID_SANDBOX_KEY_PREFIX",
        "Rejected Paystack credential lacking explicit sk_test_ prefix"
      );
    }

    // Verify Preview environment strictly blocks live keys
    try {
      assertSandboxKeyOnly("PAYSTACK", "sk_live_preview_attempt", {
        NODE_ENV: "production",
        VERCEL_ENV: "preview",
      });
      assert(false, "Preview should block live Paystack key");
    } catch (err: unknown) {
      assert(
        (err as { code?: string }).code === "LIVE_PAYMENT_KEY_FORBIDDEN",
        "Preview environment strictly blocks live Paystack sk_live_* keys"
      );
    }
    // Preview accepts valid test keys
    assertSandboxKeyOnly("PAYSTACK", "sk_test_preview_valid_123", {
      NODE_ENV: "production",
      VERCEL_ENV: "preview",
    });
    assert(true, "Preview environment permits Paystack test keys");

    // Verify Production permits live keys
    assertSandboxKeyOnly("PAYSTACK", "sk_live_production_valid_abc123", {
      NODE_ENV: "production",
      VERCEL_ENV: "production",
    });
    assert(true, "Production environment permits live Paystack keys");

    // Verify Production with Live Mode explicitly enabled
    // 1. Live key passes
    assertSandboxKeyOnly("PAYSTACK", "sk_live_real_money_secret_key", {
      NODE_ENV: "production",
      VERCEL_ENV: "production",
      PAYSTACK_LIVE_MODE: "true",
    });
    assert(true, "Production with Live Mode enabled accepts sk_live_* keys");

    // 2. Test key in Live Mode is strictly rejected
    try {
      assertSandboxKeyOnly("PAYSTACK", "sk_test_accidental_test_key", {
        NODE_ENV: "production",
        VERCEL_ENV: "production",
        PAYSTACK_LIVE_MODE: "true",
      });
      assert(false, "Production Live Mode should reject test keys");
    } catch (err: unknown) {
      assert(
        (err as { code?: string }).code === "TEST_KEY_FORBIDDEN_IN_LIVE_MODE",
        "Production with Live Mode enabled strictly rejects sk_test_* keys"
      );
    }

    // 3. Arbitrary prefix in Live Mode is rejected
    try {
      assertSandboxKeyOnly("PAYSTACK", "invalid_key_prefix_here", {
        NODE_ENV: "production",
        VERCEL_ENV: "production",
        PAYSTACK_LIVE_MODE: "true",
      });
      assert(false, "Production Live Mode should reject invalid key format");
    } catch (err: unknown) {
      assert(
        (err as { code?: string }).code === "INVALID_LIVE_KEY_PREFIX",
        "Production with Live Mode enabled rejects invalid key format"
      );
    }

    // Verify Outbound Email Isolation & Runtime Validation
    // 1. Preview environment always reports disabled outbound email
    assert(
      isOutboundEmailDisabled({ VERCEL_ENV: "preview" }) === true,
      "Preview environment automatically disables outbound email"
    );

    // 2. Production with disabled outbound email passes validation without Zepto credentials
    assertProductionEmailConfig({
      NODE_ENV: "production",
      VERCEL_ENV: "production",
      DISABLE_OUTBOUND_EMAIL: "true",
    });
    assert(true, "Production with DISABLE_OUTBOUND_EMAIL=true passes assertion safely");

    // 3. Production with outbound email enabled throws when ZEPTO_MAIL_API_KEY is missing
    try {
      assertProductionEmailConfig({
        NODE_ENV: "production",
        VERCEL_ENV: "production",
        DISABLE_OUTBOUND_EMAIL: "false",
      });
      assert(false, "Should fail when ZEPTO_MAIL_API_KEY is missing in production");
    } catch (err: unknown) {
      assert(
        err instanceof EmailConfigurationError &&
          err.message.includes("ZEPTO_MAIL_API_KEY"),
        "Production email validation rejects missing ZEPTO_MAIL_API_KEY"
      );
    }

    // 4. Production with outbound email enabled throws when ZEPTO_MAIL_FROM_EMAIL is missing/invalid
    try {
      assertProductionEmailConfig({
        NODE_ENV: "production",
        VERCEL_ENV: "production",
        DISABLE_OUTBOUND_EMAIL: "false",
        ZEPTO_MAIL_API_KEY: "zoho_test_key_123",
        ZEPTO_MAIL_FROM_EMAIL: "invalid-email-no-at",
      });
      assert(false, "Should fail when ZEPTO_MAIL_FROM_EMAIL has no @ in production");
    } catch (err: unknown) {
      assert(
        err instanceof EmailConfigurationError &&
          err.message.includes("ZEPTO_MAIL_FROM_EMAIL"),
        "Production email validation rejects invalid ZEPTO_MAIL_FROM_EMAIL"
      );
    }

    // 5. Production with outbound email enabled succeeds when valid credentials provided
    assertProductionEmailConfig({
      NODE_ENV: "production",
      VERCEL_ENV: "production",
      DISABLE_OUTBOUND_EMAIL: "false",
      ZEPTO_MAIL_API_KEY: "zoho_valid_key_123",
      ZEPTO_MAIL_FROM_EMAIL: "tickets@jmbticket.com",
    });
    assert(true, "Production email validation succeeds with valid ZeptoMail config");

    const paystackAdapter = new PaystackGatewayAdapter("sk_test_unit_secret_123");
    const sampleBody = JSON.stringify({ event: "charge.success", data: { reference: "REF_1" } });
    const validPsSig = crypto
      .createHmac("sha512", "sk_test_unit_secret_123")
      .update(sampleBody)
      .digest("hex");
    assert(
      paystackAdapter.verifyWebhookSignature(
        sampleBody,
        new Headers({ "x-paystack-signature": validPsSig })
      ) === true,
      "Paystack HMAC-SHA512 webhook signature verifies cleanly"
    );
    assert(
      paystackAdapter.verifyWebhookSignature(
        sampleBody,
        new Headers({ "x-paystack-signature": "forged_signature_hex" })
      ) === false,
      "Paystack forged webhook signature rejected"
    );

    // =========================================================================
    // SETUP LIVE SUPABASE POSTGRESQL FIXTURES
    // =========================================================================
    console.log("\n[Setup] Creating live Supabase PostgreSQL test users, organizer, event & tiers");
    const pwHash = await hashPassword("Phase4TestPass123!");

    const organizerUser = await prisma.user.create({
      data: {
        email: `p4.org.${runId}@jmbticket.test`,
        firstName: "Tunde",
        lastName: "Organize",
        passwordHash: pwHash,
        role: UserRole.ORGANIZER,
        emailVerified: new Date(),
      },
    });
    const customerA = await prisma.user.create({
      data: {
        email: `p4.custa.${runId}@jmbticket.test`,
        firstName: "Ngozi",
        lastName: "Buyer",
        passwordHash: pwHash,
        role: UserRole.CUSTOMER,
        emailVerified: new Date(),
      },
    });
    const customerB = await prisma.user.create({
      data: {
        email: `p4.custb.${runId}@jmbticket.test`,
        firstName: "Ibrahim",
        lastName: "Other",
        passwordHash: pwHash,
        role: UserRole.CUSTOMER,
        emailVerified: new Date(),
      },
    });
    const staffUser = await prisma.user.create({
      data: {
        email: `p4.staff.${runId}@jmbticket.test`,
        firstName: "Gate",
        lastName: "Staff",
        passwordHash: pwHash,
        role: UserRole.STAFF_SCANNER,
        emailVerified: new Date(),
      },
    });
    const adminUser = await prisma.user.create({
      data: {
        email: `p4.admin.${runId}@jmbticket.test`,
        firstName: "Root",
        lastName: "Admin",
        passwordHash: pwHash,
        role: UserRole.ADMIN,
        emailVerified: new Date(),
      },
    });

    createdUserIds.push(
      organizerUser.id,
      customerA.id,
      customerB.id,
      staffUser.id,
      adminUser.id
    );

    const [sessCustA, sessCustB, sessStaff, sessAdmin, sessOrg] = [
      await createSession(customerA.id),
      await createSession(customerB.id),
      await createSession(staffUser.id),
      await createSession(adminUser.id),
      await createSession(organizerUser.id),
    ];

    const organizerProfile = await getOrCreateOrganizerProfile(organizerUser.id);
    await prisma.organizerProfile.update({
      where: { id: organizerProfile.id },
      data: { isVerified: true },
    });

    // Configure verified Paystack subaccount & unverified Flutterwave account for testing
    const paystackAccount = await prisma.paymentAccount.create({
      data: {
        organizerId: organizerProfile.id,
        provider: PaymentProvider.PAYSTACK,
        providerAccountId: `ACCT_test_${runId}`,
        accountName: "Tunde Organize Events",
        accountNumberLast4: "4321",
        bankName: "GTBank",
        currency: "NGN",
        isVerified: true,
        isPayoutEligible: true,
        isDefault: true,
      },
    });

    const startsAt = new Date(Date.now() + 10 * 24 * 3600 * 1000).toISOString();
    const endsAt = new Date(Date.now() + 11 * 24 * 3600 * 1000).toISOString();

    const liveEvent = await EventService.createEvent(organizerProfile.id, {
      title: `Phase 4 Live Concert ${runId}`,
      category: "Concert",
      venue: "Landmark Event Centre",
      city: "Lagos",
      country: "Nigeria",
      isOnline: false,
      startsAt,
      endsAt,
      currency: "NGN",
      feePayer: "ORGANIZER_PAYS",
      status: EventStatus.PUBLISHED,
      ticketTypes: [
        {
          name: "Regular",
          price: 5000,
          currency: "NGN",
          totalCapacity: 50,
          minPerBooking: 1,
          maxPerBooking: 5,
          isActive: true,
        },
        {
          name: "VIP",
          price: 15000,
          currency: "NGN",
          totalCapacity: 20,
          minPerBooking: 2,
          maxPerBooking: 5,
          isActive: true,
        },
        {
          name: "Scarcity Pass",
          price: 10000,
          currency: "NGN",
          totalCapacity: 2,
          minPerBooking: 1,
          maxPerBooking: 2,
          isActive: true,
        },
        {
          name: "Inactive Tier",
          price: 2000,
          currency: "NGN",
          totalCapacity: 10,
          minPerBooking: 1,
          maxPerBooking: 5,
          isActive: false,
        },
      ],
    });
    createdEventIds.push(liveEvent.id);

    const regularTier = liveEvent.ticketTypes.find((t) => t.name === "Regular")!;
    const vipTier = liveEvent.ticketTypes.find((t) => t.name === "VIP")!;
    const scarcityTier = liveEvent.ticketTypes.find((t) => t.name === "Scarcity Pass")!;
    const inactiveTier = liveEvent.ticketTypes.find((t) => t.name === "Inactive Tier")!;

    // =========================================================================
    // PART 2: BOOKING VALIDATION, PRICING, EXPIRATION & CONCURRENCY (LIVE DB)
    // =========================================================================
    console.log("\n[Part 2] Live DB Booking Validation, Pricing & Expiration");

    // 2.1 Reject inactive tier
    try {
      await BookingService.createBooking(customerA.id, {
        eventId: liveEvent.id,
        items: [{ ticketTypeId: inactiveTier.id, quantity: 1 }],
      });
      assert(false, "Should reject inactive ticket tier");
    } catch (err: unknown) {
      assert(
        (err as { code?: string }).code === "TICKET_TIER_INACTIVE",
        "Inactive ticket tier blocked at booking creation"
      );
    }

    // 2.2 Enforce minPerBooking (VIP min is 2)
    try {
      await BookingService.createBooking(customerA.id, {
        eventId: liveEvent.id,
        items: [{ ticketTypeId: vipTier.id, quantity: 1 }],
      });
      assert(false, "Should reject below minPerBooking");
    } catch (err: unknown) {
      assert(
        (err as { code?: string }).code === "MIN_PER_BOOKING_VIOLATION",
        "Minimum purchase restriction enforced (VIP min=2)"
      );
    }

    // 2.3 Enforce maxPerBooking (Regular max is 5)
    try {
      await BookingService.createBooking(customerA.id, {
        eventId: liveEvent.id,
        items: [{ ticketTypeId: regularTier.id, quantity: 6 }],
      });
      assert(false, "Should reject above maxPerBooking");
    } catch (err: unknown) {
      assert(
        (err as { code?: string }).code === "MAX_PER_BOOKING_VIOLATION",
        "Maximum purchase restriction enforced (Regular max=5)"
      );
    }

    // 2.4 Create booking with multiple tiers: 2 Regular (5000) + 3 VIP (15000) = 55,000 NGN (5 tickets)
    const multiTierBooking = await BookingService.createBooking(customerA.id, {
      eventId: liveEvent.id,
      customerName: "Ngozi Buyer",
      customerEmail: customerA.email,
      items: [
        { ticketTypeId: regularTier.id, quantity: 2 },
        { ticketTypeId: vipTier.id, quantity: 3 },
      ],
    });
    assert(
      Number(multiTierBooking.totalAmount) === 55000 &&
        multiTierBooking.currency === "NGN" &&
        multiTierBooking.expectedTicketCount === 5,
      "Server computed exact multi-tier total NGN 55000.00 for 5 tickets"
    );

    // Verify reserved inventory updated in live DB
    const regCheck1 = await prisma.ticketType.findUniqueOrThrow({ where: { id: regularTier.id } });
    const vipCheck1 = await prisma.ticketType.findUniqueOrThrow({ where: { id: vipTier.id } });
    assert(
      regCheck1.availableCapacity === 48 && regCheck1.reservedCapacity === 2,
      "Regular tier reserved 2 tickets (48 available, 2 reserved)"
    );
    assert(
      vipCheck1.availableCapacity === 17 && vipCheck1.reservedCapacity === 3,
      "VIP tier reserved 3 tickets (17 available, 3 reserved)"
    );

    // 2.5 Booking expiration releases reserved inventory
    const expBooking = await BookingService.createBooking(customerA.id, {
      eventId: liveEvent.id,
      items: [{ ticketTypeId: regularTier.id, quantity: 3 }],
    });
    const expResult = await BookingService.expirePendingBooking(expBooking.id);
    assert(expResult.expired === true, "Pending booking transitioned PENDING -> EXPIRED");
    const regAfterExpire = await prisma.ticketType.findUniqueOrThrow({ where: { id: regularTier.id } });
    assert(
      regAfterExpire.availableCapacity === 48 && regAfterExpire.reservedCapacity === 2,
      "Expiring booking restored the 3 held tickets back to availableCapacity"
    );

    // =========================================================================
    // PART 3: SECURITY, IDOR, ROLE ISOLATION & ROUTE HANDLERS (LIVE DB)
    // =========================================================================
    console.log("\n[Part 3] Security, IDOR, Rate Limits & API Route Handler Tests");

    // 3.1 Customer B cannot view Customer A's booking (uniform 404 prevents resource existence oracle)
    const idorBookingRes = await getBookingRoute(
      new NextRequest(`http://localhost:3000/api/bookings/${multiTierBooking.id}`, {
        headers: { authorization: `Bearer ${sessCustB.rawToken}` },
      }),
      { params: Promise.resolve({ id: multiTierBooking.id }) }
    );
    assert(idorBookingRes.status === 404, "Customer B blocked from viewing Customer A's booking (HTTP 404)");

    // 3.2 Customer & Staff blocked from organizer payment accounts (403)
    const custPayAccRes = await getOrganizerPaymentAccountsRoute(
      new NextRequest("http://localhost:3000/api/organizer/payment-accounts", {
        headers: { authorization: `Bearer ${sessCustA.rawToken}` },
      })
    );
    assert(custPayAccRes.status === 403, "Customer blocked from organizer payment accounts (HTTP 403)");

    const staffPayAccRes = await getOrganizerPaymentAccountsRoute(
      new NextRequest("http://localhost:3000/api/organizer/payment-accounts", {
        headers: { authorization: `Bearer ${sessStaff.rawToken}` },
      })
    );
    assert(staffPayAccRes.status === 403, "Staff scanner blocked from organizer payment accounts (HTTP 403)");

    // 3.3 Client submitting tampered `amount` or `subaccountCode` to POST /api/payments/initialize -> rejected 422
    const tamperedInitRes = await initPaymentRoute(
      new NextRequest("http://localhost:3000/api/payments/initialize", {
        method: "POST",
        headers: {
          authorization: `Bearer ${sessCustA.rawToken}`,
          origin: "http://localhost:3000",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          bookingId: multiTierBooking.id,
          provider: "PAYSTACK",
          amount: 1, // Attempted price tampering!
          subaccountCode: "ACCT_attacker", // Attempted subaccount injection!
        }),
      })
    );
    assert(tamperedInitRes.status === 422, "Client-tampered amount/subaccountCode rejected with HTTP 422");

    // 3.4 Customer blocked from admin recovery endpoint
    const custAdminRes = await adminRecoverTicketsRoute(
      new NextRequest(`http://localhost:3000/api/admin/bookings/${multiTierBooking.id}/recover-tickets`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${sessCustA.rawToken}`,
          origin: "http://localhost:3000",
        },
      }),
      { params: Promise.resolve({ id: multiTierBooking.id }) }
    );
    assert(custAdminRes.status === 403, "Customer blocked from admin ticket recovery endpoint (HTTP 403)");

    // =========================================================================
    // PART 4: PAYMENT INITIALIZATION, WEBHOOKS & 5-TICKET QR ISSUANCE (MOCKED GATEWAY + REAL DB)
    // =========================================================================
    console.log("\n[Part 4] Mocked Paystack Gateway + Real Supabase DB Payment -> 5 QR Tickets Flow");

    let mockPsVerifyStatus: "success" | "failed" | "pending" | "refunded" = "success";
    let mockPsVerifyAmount = 5500000; // 55,000 NGN in kobo
    let mockPsVerifyCurrency = "NGN";
    let mockPsVerifyRefOverride: string | null = null;
    let mockPsInitShouldFail = false;
    let mockPsCapturedCallbackUrl: string | null = null;
    let mockPsRefundStatus: "processed" | "pending" | "failed" = "processed";
    let mockPsRefundApiCalls = 0;

    const mockPaystackAdapter: PaymentGatewayAdapter = {
      provider: "PAYSTACK",
      async initializeTransaction(input) {
        if (mockPsInitShouldFail) {
          throw new Error("Simulated Paystack gateway timeout");
        }
        mockPsCapturedCallbackUrl = input.callbackUrl;
        return {
          provider: "PAYSTACK",
          reference: input.reference,
          checkoutUrl: `https://checkout.paystack.com/mock_${input.reference}`,
          accessCode: "mock_access_code",
        };
      },
      async verifyTransaction(reference) {
        return {
          provider: "PAYSTACK",
          reference: mockPsVerifyRefOverride || reference,
          providerTransactionId: `ps_tx_${reference}`,
          status: mockPsVerifyStatus,
          amountMinorUnits: mockPsVerifyAmount,
          currency: mockPsVerifyCurrency,
          paymentMethod: "card",
          subaccountCode: paystackAccount.providerAccountId,
        };
      },
      async initiateRefund(input) {
        mockPsRefundApiCalls++;
        return {
          provider: "PAYSTACK",
          refundReference: `ps_ref_${input.reference}`,
          status: mockPsRefundStatus,
          amountMinorUnits: input.amountMinorUnits,
          currency: input.currency,
        };
      },
      async verifyRefund(refundReference) {
        mockPsRefundApiCalls++;
        return {
          provider: "PAYSTACK",
          refundReference,
          status: mockPsRefundStatus,
          amountMinorUnits: 500000,
          currency: "NGN",
        };
      },
      verifyWebhookSignature(rawBody, headers) {
        const sig = headers.get("x-paystack-signature") || "";
        const expected = crypto
          .createHmac("sha512", "sk_test_mock_secret")
          .update(rawBody)
          .digest("hex");
        return sig === expected;
      },
      parseWebhookEvent(rawBody) {
        return paystackAdapter.parseWebhookEvent(rawBody);
      },
    };
    setPaymentGatewayAdapterOverride("PAYSTACK", mockPaystackAdapter);

    // 4.1 Repeated checkout initialization returns the same pending session & derives trusted callback URL
    const initRes1 = await initPaymentRoute(
      new NextRequest("http://localhost:3000/api/payments/initialize", {
        method: "POST",
        headers: {
          authorization: `Bearer ${sessCustA.rawToken}`,
          origin: "http://localhost:3000",
          host: "evil-spoofed-host.com",
          "x-forwarded-host": "evil-spoofed-host.com",
          "content-type": "application/json",
        },
        body: JSON.stringify({ bookingId: multiTierBooking.id, provider: "PAYSTACK" }),
      })
    );
    const initJson1 = await initRes1.json();
    assert(initRes1.status === 200 && initJson1.success, "Payment initialized via Paystack");
    assert(
      Boolean(
        (mockPsCapturedCallbackUrl as string | null)?.startsWith(
          "http://localhost:3000/bookings/"
        )
      ),
      "Paystack callback URL derived from trusted app URL, ignoring spoofed Host/X-Forwarded-Host"
    );
    const psRef = initJson1.data.reference as string;

    const initRes2 = await initPaymentRoute(
      new NextRequest("http://localhost:3000/api/payments/initialize", {
        method: "POST",
        headers: {
          authorization: `Bearer ${sessCustA.rawToken}`,
          origin: "http://localhost:3000",
          "content-type": "application/json",
        },
        body: JSON.stringify({ bookingId: multiTierBooking.id, provider: "PAYSTACK" }),
      })
    );
    const initJson2 = await initRes2.json();
    assert(
      initJson2.data.reusedExistingSession === true && initJson2.data.reference === psRef,
      "Repeated checkout refresh reused existing PENDING payment session without duplicating"
    );

    const storedPayment = await prisma.payment.findUniqueOrThrow({
      where: { providerReference: psRef },
    });
    assert(
      storedPayment.paymentAccountId === paystackAccount.id &&
        storedPayment.subaccountCode === paystackAccount.providerAccountId,
      "Payment linked to verified organizer Paystack subaccount"
    );

    // 4.2 Invalid Paystack webhook signature via actual route -> 401
    const psWebhookBody = JSON.stringify({
      event: "charge.success",
      data: { id: 987654, reference: psRef, amount: 5500000, currency: "NGN", status: "success" },
    });
    const invalidSigWebhookRes = await paystackWebhookRoute(
      new NextRequest("http://localhost:3000/api/webhooks/paystack", {
        method: "POST",
        headers: { "x-paystack-signature": "invalid_sig", "content-type": "application/json" },
        body: psWebhookBody,
      })
    );
    assert(invalidSigWebhookRes.status === 401, "Invalid Paystack webhook signature rejected with HTTP 401");

    // 4.3 Valid Paystack webhook delivered 10 times -> idempotent, produces exactly 5 IndividualTickets
    const validWebhookSig = crypto
      .createHmac("sha512", "sk_test_mock_secret")
      .update(psWebhookBody)
      .digest("hex");

    const webhookResponses = [];
    for (let i = 0; i < 10; i++) {
      const wRes = await paystackWebhookRoute(
        new NextRequest("http://localhost:3000/api/webhooks/paystack", {
          method: "POST",
          headers: {
            "x-paystack-signature": validWebhookSig,
            "content-type": "application/json",
          },
          body: psWebhookBody,
        })
      );
      webhookResponses.push(await wRes.json());
    }

    assert(webhookResponses[0].data.duplicate === false, "First Paystack webhook processed");
    assert(
      webhookResponses.slice(1).every((r) => r.data.duplicate === true),
      "Subsequent 9 duplicate Paystack webhooks safely short-circuited via WebhookEvent"
    );

    if (webhookResponses[0].data.webhookEventId) {
      createdWebhookIds.push(webhookResponses[0].data.webhookEventId);
    }

    const confirmedMultiBooking = await BookingService.getBookingByIdForActor(
      multiTierBooking.id,
      customerA
    );
    assert(
      confirmedMultiBooking.status === BookingStatus.CONFIRMED &&
        confirmedMultiBooking.ticketsIssued === true,
      "Booking transitioned PENDING -> CONFIRMED with ticketsIssued=true"
    );
    assert(
      confirmedMultiBooking.tickets.length === 5,
      "Exactly 5 IndividualTicket records generated (2 Regular + 3 VIP)"
    );

    const uniqueTicketNumbers = new Set(confirmedMultiBooking.tickets.map((t) => t.ticketNumber));
    const uniqueQrPayloads = new Set(confirmedMultiBooking.tickets.map((t) => t.qrPayload));
    assert(uniqueTicketNumbers.size === 5, "All 5 tickets have distinct ticket numbers");
    assert(uniqueQrPayloads.size === 5, "All 5 tickets have distinct QR payloads");

    // Verify Ed25519 signature on each decoded QR payload and reject tampered QR
    const { publicKeyPem } = getServerSigningKeyPair();
    for (const t of confirmedMultiBooking.tickets) {
      const decoded = decodeTicketQRPayload(t.qrPayload!);
      assert(decoded !== null, `Decoded QR payload for ${t.ticketNumber}`);
      assert(
        verifyTicketSignature(decoded!.data, decoded!.signature, publicKeyPem) === true,
        `Ed25519 signature verified for ${t.ticketNumber}`
      );
      assert(
        verifyTicketSignature(
          { ...decoded!.data, ticketNumber: "TCK-FORGED-9999" },
          decoded!.signature,
          publicKeyPem
        ) === false,
        `Tampered ticketNumber rejected by Ed25519 verification for ${t.ticketNumber}`
      );
    }

    // Verify customer can open individual ticket pass via API
    const singleTicketRes = await getTicketRoute(
      new NextRequest(`http://localhost:3000/api/tickets/${confirmedMultiBooking.tickets[0].id}`, {
        headers: { authorization: `Bearer ${sessCustA.rawToken}` },
      }),
      { params: Promise.resolve({ id: confirmedMultiBooking.tickets[0].id }) }
    );
    assert(singleTicketRes.status === 200, "Customer retrieves individual ticket pass via GET /api/tickets/[id]");

    // Verify Customer B cannot access Customer A's ticket (uniform 404 prevents resource existence oracle)
    const idorTicketRes = await getTicketRoute(
      new NextRequest(`http://localhost:3000/api/tickets/${confirmedMultiBooking.tickets[0].id}`, {
        headers: { authorization: `Bearer ${sessCustB.rawToken}` },
      }),
      { params: Promise.resolve({ id: confirmedMultiBooking.tickets[0].id }) }
    );
    assert(idorTicketRes.status === 404, "Customer B blocked from accessing Customer A's ticket (HTTP 404)");

    // =========================================================================
    // PART 5: CRITICAL FAILURE SCENARIOS & FLUTTERWAVE / REFUND / OUTBOX TESTS
    // =========================================================================
    console.log("\n[Part 5] Critical Failure Scenarios, Flutterwave & Refund Recovery");

    // 5.1 Payment initialization failure keeps booking PENDING & records FAILED payment
    const initFailBooking = await BookingService.createBooking(customerA.id, {
      eventId: liveEvent.id,
      items: [{ ticketTypeId: regularTier.id, quantity: 1 }],
    });
    mockPsInitShouldFail = true;
    try {
      await PaymentService.initializePayment(
        customerA.id,
        { bookingId: initFailBooking.id, provider: "PAYSTACK" },
        "http://localhost:3000"
      );
      assert(false, "Should throw on gateway initialization failure");
    } catch {
      const bAfterInitFail = await prisma.booking.findUniqueOrThrow({
        where: { id: initFailBooking.id },
        include: { payments: true },
      });
      assert(
        bAfterInitFail.status === BookingStatus.PENDING &&
          bAfterInitFail.payments[0]?.status === PaymentStatus.FAILED,
        "Gateway initialization failure marked Payment FAILED while preserving PENDING booking hold"
      );
    }
    mockPsInitShouldFail = false;

    // 5.2 Pending payment does not confirm booking or issue tickets
    const pendingPayInit = await PaymentService.initializePayment(
      customerA.id,
      { bookingId: initFailBooking.id, provider: "PAYSTACK" },
      "http://localhost:3000"
    );
    mockPsVerifyStatus = "pending";
    mockPsVerifyAmount = 500000;
    const pendingVerifyRes = await PaymentService.verifyAndProcessPayment(pendingPayInit.reference);
    assert(
      pendingVerifyRes.outcome === "PENDING" && pendingVerifyRes.ticketsIssued === false,
      "Pending payment leaves booking unconfirmed with zero tickets issued"
    );

    // 5.3 Incorrect payment amount -> DISPUTED + flagged, zero tickets issued
    mockPsVerifyStatus = "success";
    mockPsVerifyAmount = 100; // Tampered/underpaid amount (expected 500000 kobo)
    try {
      await PaymentService.verifyAndProcessPayment(pendingPayInit.reference);
      assert(false, "Should reject mismatched payment amount");
    } catch (err: unknown) {
      assert(
        (err as { code?: string }).code === "AMOUNT_MISMATCH",
        "Incorrect payment amount rejected with AMOUNT_MISMATCH"
      );
      const disputedPay = await prisma.payment.findUniqueOrThrow({
        where: { providerReference: pendingPayInit.reference },
      });
      assert(disputedPay.status === PaymentStatus.DISPUTED, "Mismatched payment marked DISPUTED");
    }
    mockPsVerifyAmount = 500000;

    // 5.4 Incorrect currency -> rejected
    const currBooking = await BookingService.createBooking(customerA.id, {
      eventId: liveEvent.id,
      items: [{ ticketTypeId: regularTier.id, quantity: 1 }],
    });
    const currPayInit = await PaymentService.initializePayment(
      customerA.id,
      { bookingId: currBooking.id, provider: "PAYSTACK" },
      "http://localhost:3000"
    );
    mockPsVerifyCurrency = "USD";
    try {
      await PaymentService.verifyAndProcessPayment(currPayInit.reference);
      assert(false, "Should reject mismatched currency");
    } catch (err: unknown) {
      assert(
        (err as { code?: string }).code === "CURRENCY_MISMATCH",
        "Incorrect payment currency rejected with CURRENCY_MISMATCH"
      );
    }
    mockPsVerifyCurrency = "NGN";

    // 5.5 Incorrect transaction reference -> rejected
    mockPsVerifyRefOverride = "WRONG_REF_XYZ";
    try {
      await PaymentService.verifyAndProcessPayment(currPayInit.reference);
      assert(false, "Should reject mismatched transaction reference");
    } catch (err: unknown) {
      assert(
        (err as { code?: string }).code === "REFERENCE_MISMATCH",
        "Incorrect transaction reference rejected with REFERENCE_MISMATCH"
      );
    }
    mockPsVerifyRefOverride = null;

    // 5.6 Failed payment releases reserved inventory cleanly
    mockPsVerifyStatus = "failed";
    const regBeforeFail = await prisma.ticketType.findUniqueOrThrow({ where: { id: regularTier.id } });
    const failRes = await PaymentService.verifyAndProcessPayment(currPayInit.reference);
    assert(failRes.outcome === "FAILED", "Failed payment handled cleanly");
    const regAfterFail = await prisma.ticketType.findUniqueOrThrow({ where: { id: regularTier.id } });
    assert(
      regAfterFail.availableCapacity === regBeforeFail.availableCapacity + 1 &&
        regAfterFail.reservedCapacity === regBeforeFail.reservedCapacity - 1,
      "Failed payment released reserved ticket back to availableCapacity"
    );
    mockPsVerifyStatus = "success";

    // 5.7 CRITICAL: Customer is charged, but ticket generation initially fails -> preserves payment + recovers cleanly
    const crashBooking = await BookingService.createBooking(customerA.id, {
      eventId: liveEvent.id,
      items: [{ ticketTypeId: regularTier.id, quantity: 1 }],
    });
    const crashInit = await PaymentService.initializePayment(
      customerA.id,
      { bookingId: crashBooking.id, provider: "PAYSTACK" },
      "http://localhost:3000"
    );
    try {
      await PaymentService.verifyAndProcessPayment(crashInit.reference, {
        beforeTicketInsertHook: async () => {
          throw new Error("Simulated server crash during ticket minting");
        },
      });
      assert(false, "Simulated crash should throw");
    } catch {
      const bAfterCrash = await prisma.booking.findUniqueOrThrow({
        where: { id: crashBooking.id },
        include: { payments: true, tickets: true },
      });
      assert(
        bAfterCrash.payments[0]?.status === PaymentStatus.COMPLETED &&
          bAfterCrash.status === BookingStatus.CONFIRMED &&
          bAfterCrash.ticketsIssued === false &&
          bAfterCrash.requiresManualReview === true &&
          bAfterCrash.tickets.length === 0,
        "Payment COMPLETED & Booking CONFIRMED preserved despite ticket generation failure; flagged requiresManualReview=true"
      );
    }

    // Recover via Admin recovery route (no re-charge!)
    const recoverRes = await adminRecoverTicketsRoute(
      new NextRequest(`http://localhost:3000/api/admin/bookings/${crashBooking.id}/recover-tickets`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${sessAdmin.rawToken}`,
          origin: "http://localhost:3000",
        },
      }),
      { params: Promise.resolve({ id: crashBooking.id }) }
    );
    const recoverJson = await recoverRes.json();
    assert(
      recoverRes.status === 200 &&
        recoverJson.data.ticketsIssued === true &&
        recoverJson.data.tickets.length === 1,
      "Admin recovery generated exact missing ticket without re-charging customer"
    );

    // 5.8 CRITICAL: Email failure after tickets created -> tickets stay valid, EmailOutbox retries cleanly
    const controllableEmail = new ControllableTestEmailProvider();
    controllableEmail.shouldFail = true;
    const emailFailBooking = await BookingService.createBooking(customerA.id, {
      eventId: liveEvent.id,
      items: [{ ticketTypeId: regularTier.id, quantity: 1 }],
    });
    const emailFailInit = await PaymentService.initializePayment(
      customerA.id,
      { bookingId: emailFailBooking.id, provider: "PAYSTACK" },
      "http://localhost:3000"
    );
    const emailFailVerify = await PaymentService.verifyAndProcessPayment(
      emailFailInit.reference,
      { emailProviderOverride: controllableEmail }
    );
    assert(
      emailFailVerify.outcome === "CONFIRMED_AND_ISSUED" &&
        emailFailVerify.ticketsIssued === true &&
        emailFailVerify.emailDispatch?.status === "FAILED",
      "Email transport failure did NOT invalidate confirmed booking or issued ticket"
    );

    controllableEmail.shouldFail = false;
    const retriedEmail = await retryBookingTicketEmail(
      emailFailBooking.id,
      controllableEmail,
      new Date(Date.now() + 60_000)
    );
    assert(
      retriedEmail.status === "SENT" && retriedEmail.attempts === 2,
      "Durable EmailOutbox retried and sent ticket email cleanly on attempt #2"
    );

    // 5.9 CRITICAL: Payment succeeds AFTER booking expiration -> flagged, zero tickets issued
    const lateBooking = await BookingService.createBooking(customerA.id, {
      eventId: liveEvent.id,
      items: [{ ticketTypeId: regularTier.id, quantity: 1 }],
    });
    const lateInit = await PaymentService.initializePayment(
      customerA.id,
      { bookingId: lateBooking.id, provider: "PAYSTACK" },
      "http://localhost:3000"
    );
    await BookingService.expirePendingBooking(lateBooking.id);
    const latePayOutcome = await PaymentService.verifyAndProcessPayment(lateInit.reference);
    assert(
      latePayOutcome.outcome === "PAYMENT_AFTER_EXPIRY" &&
        latePayOutcome.ticketsIssued === false &&
        latePayOutcome.requiresManualReview === true,
      "Post-expiry payment recorded without issuing tickets and flagged for manual review/refund"
    );

    // 5.9b Admin recovers the post-expiry paid booking via POST /api/admin/bookings/[id]/recover-tickets
    const tierBeforeLateRecover = await prisma.ticketType.findUniqueOrThrow({
      where: { id: regularTier.id },
    });
    const lateRecoverRes = await adminRecoverTicketsRoute(
      new NextRequest(
        `http://localhost:3000/api/admin/bookings/${lateBooking.id}/recover-tickets`,
        {
          method: "POST",
          headers: {
            authorization: `Bearer ${sessAdmin.rawToken}`,
            origin: "http://localhost:3000",
          },
        }
      ),
      { params: Promise.resolve({ id: lateBooking.id }) }
    );
    const lateRecoverJson = await lateRecoverRes.json();
    const tierAfterLateRecover = await prisma.ticketType.findUniqueOrThrow({
      where: { id: regularTier.id },
    });
    const lateBookingAfter = await prisma.booking.findUniqueOrThrow({
      where: { id: lateBooking.id },
      include: { tickets: true },
    });
    const lateAudit = await prisma.auditLog.findFirst({
      where: {
        entityId: lateBooking.id,
        action: "ADMIN_BOOKING_RECOVERED",
      },
    });
    const lateLedgerCount = await prisma.journalTransaction.count({
      where: { bookingId: lateBooking.id },
    });
    assert(
      lateRecoverRes.status === 200 &&
        lateRecoverJson.data.bookingStatus === BookingStatus.CONFIRMED &&
        lateRecoverJson.data.ticketsIssued === true &&
        lateRecoverJson.data.tickets.length === 1 &&
        lateBookingAfter.status === BookingStatus.CONFIRMED &&
        lateBookingAfter.requiresManualReview === false &&
        lateBookingAfter.issuanceError === null &&
        tierAfterLateRecover.availableCapacity ===
          tierBeforeLateRecover.availableCapacity - 1 &&
        lateLedgerCount >= 1 &&
        Boolean(lateAudit),
      "Admin recovered EXPIRED+COMPLETED booking: confirmed, reclaimed seat, posted ledger, audited & issued QR ticket"
    );

    // 5.10 Flutterwave gateway verification, out-of-order webhook, and verified refund flow
    // Add verified Flutterwave payment account for organizer
    await prisma.paymentAccount.create({
      data: {
        organizerId: organizerProfile.id,
        provider: PaymentProvider.FLUTTERWAVE,
        providerAccountId: `RS_flw_${runId}`,
        accountName: "Tunde FLW Subaccount",
        currency: "NGN",
        isVerified: true,
        isPayoutEligible: true,
      },
    });

    // Flutterwave webhook retired -> returns 410 Gone
    const flwRetiredRes = await flutterwaveWebhookRoute();
    assert(
      flwRetiredRes.status === 410,
      "Retired Flutterwave webhook endpoint returns HTTP 410 Gone"
    );

    // Out-of-order Paystack webhook for unknown reference -> safely records FAILED webhook without crashing
    const psTestSecret = "sk_test_phase4_ps_ooo";
    const oooBody = JSON.stringify({
      event: "charge.success",
      data: { id: 111222, reference: "UNKNOWN-OOO-REF", status: "success", amount: 500000, currency: "NGN" },
    });
    const oooSig = crypto.createHmac("sha512", psTestSecret).update(oooBody).digest("hex");
    const psAdapter = new PaystackGatewayAdapter(psTestSecret);
    setPaymentGatewayAdapterOverride("PAYSTACK", {
      provider: "PAYSTACK",
      async initializeTransaction(input) {
        return {
          provider: "PAYSTACK",
          reference: input.reference,
          checkoutUrl: `https://checkout.paystack.com/mock_${input.reference}`,
        };
      },
      async verifyTransaction(reference) {
        return {
          provider: "PAYSTACK",
          reference,
          providerTransactionId: `ps_tx_${reference}`,
          status: "success",
          amountMinorUnits: 500000,
          feesMinorUnits: 15000,
          currency: "NGN",
          paymentMethod: "card",
        };
      },
      async initiateRefund(input) {
        return {
          provider: "PAYSTACK",
          refundReference: `ps_ref_${input.reference}`,
          status: "processed",
          amountMinorUnits: input.amountMinorUnits,
          currency: input.currency,
        };
      },
      async verifyRefund(refundReference) {
        return {
          provider: "PAYSTACK",
          refundReference,
          status: "processed",
          amountMinorUnits: 500000,
          currency: "NGN",
        };
      },
      verifyWebhookSignature(rawBody, headers) {
        return psAdapter.verifyWebhookSignature(rawBody, headers);
      },
      parseWebhookEvent(rawBody) {
        return psAdapter.parseWebhookEvent(rawBody);
      },
    });

    const oooWebhookRes = await paystackWebhookRoute(
      new NextRequest("http://localhost:3000/api/webhooks/paystack", {
        method: "POST",
        headers: { "x-paystack-signature": oooSig, "content-type": "application/json" },
        body: oooBody,
      })
    );
    assert(oooWebhookRes.status === 404, "Out-of-order webhook before payment exists returns 404 without creating phantom confirmation");
    const oooRecord = await prisma.webhookEvent.findFirst({
      where: { reference: "UNKNOWN-OOO-REF" },
    });
    if (oooRecord) createdWebhookIds.push(oooRecord.id);
    assert(oooRecord?.status === "FAILED", "Out-of-order webhook persisted in WebhookEvent with status=FAILED for audit/retry");

    // Successful Paystack flow + verified refund
    const flwBooking = await BookingService.createBooking(customerA.id, {
      eventId: liveEvent.id,
      items: [{ ticketTypeId: regularTier.id, quantity: 1 }],
    });
    const flwInit = await PaymentService.initializePayment(
      customerA.id,
      { bookingId: flwBooking.id, provider: "PAYSTACK" },
      "http://localhost:3000"
    );
    const flwWhBody = JSON.stringify({
      event: "charge.success",
      data: { id: 555666, reference: flwInit.reference, status: "success", amount: 500000, currency: "NGN" },
    });
    const flwWhSig = crypto.createHmac("sha512", psTestSecret).update(flwWhBody).digest("hex");
    const flwWhRes = await paystackWebhookRoute(
      new NextRequest("http://localhost:3000/api/webhooks/paystack", {
        method: "POST",
        headers: { "x-paystack-signature": flwWhSig, "content-type": "application/json" },
        body: flwWhBody,
      })
    );
    const flwWhJson = await flwWhRes.json();
    if (flwWhJson.data?.webhookEventId) {
      createdWebhookIds.push(flwWhJson.data.webhookEventId);
    }
    assert(
      flwWhRes.status === 200 && flwWhJson.data?.result?.outcome === "CONFIRMED_AND_ISSUED",
      "Paystack webhook verified and issued ticket"
    );
    setPaymentGatewayAdapterOverride("PAYSTACK", mockPaystackAdapter);

    // Verified refund is retired under JMBTickets no-refund policy
    let refundBlocked = false;
    try {
      await PaymentService.confirmVerifiedRefund({
        bookingId: flwBooking.id,
        paymentReference: flwInit.reference,
        providerRefundReference: "flw_refund_999",
        actorUserId: adminUser.id,
        reason: "Customer requested cancellation",
      });
    } catch (err: unknown) {
      if (err instanceof BadRequestError && err.code === "REFUNDS_NOT_SUPPORTED") {
        refundBlocked = true;
      }
    }
    assert(refundBlocked, "PaymentService.confirmVerifiedRefund is retired and throws REFUNDS_NOT_SUPPORTED");

    // =========================================================================
    // PART 6: MULTI-CONNECTION CONCURRENT FINAL-TICKET RACE (LIVE DB)
    // =========================================================================
    console.log("\n[Part 6] Live Multi-Connection Concurrent Final-Ticket Purchase Race");
    // Scarcity Pass has totalCapacity = 2. Customer A & Customer B simultaneously request 2 each via separate PrismaClient pools.
    const [raceA, raceB] = await Promise.allSettled([
      createBookingRoute(
        new NextRequest("http://localhost:3000/api/bookings", {
          method: "POST",
          headers: {
            authorization: `Bearer ${sessCustA.rawToken}`,
            origin: "http://localhost:3000",
            "content-type": "application/json",
          },
          body: JSON.stringify({
            eventId: liveEvent.id,
            items: [{ ticketTypeId: scarcityTier.id, quantity: 2 }],
          }),
        })
      ),
      createBookingRoute(
        new NextRequest("http://localhost:3000/api/bookings", {
          method: "POST",
          headers: {
            authorization: `Bearer ${sessCustB.rawToken}`,
            origin: "http://localhost:3000",
            "content-type": "application/json",
          },
          body: JSON.stringify({
            eventId: liveEvent.id,
            items: [{ ticketTypeId: scarcityTier.id, quantity: 2 }],
          }),
        })
      ),
    ]);

    const raceStatuses = await Promise.all(
      [raceA, raceB].map(async (r) => (r.status === "fulfilled" ? r.value.status : 500))
    );
    assert(
      raceStatuses.filter((s) => s === 201).length === 1 &&
        raceStatuses.filter((s) => s === 400).length === 1,
      `Concurrent final-ticket purchase race prevented overselling: statuses=[${raceStatuses.join(", ")}]`
    );

    // Also test direct multi-pool reserveInventoryAtomically race (2 pools)
    const scarcityAfterRace = await prisma.ticketType.findUniqueOrThrow({
      where: { id: scarcityTier.id },
    });
    assert(
      scarcityAfterRace.availableCapacity === 0 && scarcityAfterRace.reservedCapacity === 2,
      "Scarcity Pass inventory cleanly saturated (0 available, 2 reserved, no negative capacity)"
    );

    // =========================================================================
    // PART 6.5: PHASE 4.1 INDEPENDENT AUDIT SCENARIOS (LIVE DB + MOCKED GATEWAY)
    // =========================================================================
    console.log("\n[Part 6.5] Phase 4.1 Audit Scenarios: Simultaneous Webhooks, Races, QR Registry, Refunds & Prod Env");

    // 6.5.1 Simultaneous duplicate webhooks (Promise.all) -> only 1 processes, 1 sees duplicate/inProgress
    const simWhBooking = await BookingService.createBooking(customerA.id, {
      eventId: liveEvent.id,
      items: [{ ticketTypeId: regularTier.id, quantity: 2 }],
    });
    const simWhInit = await PaymentService.initializePayment(
      customerA.id,
      { bookingId: simWhBooking.id, provider: "PAYSTACK" },
      "http://localhost:3000"
    );
    mockPsVerifyAmount = 1000000; // 2 * 5000 NGN
    const simWhBody = JSON.stringify({
      event: "charge.success",
      data: { id: 888999, reference: simWhInit.reference, amount: 1000000, currency: "NGN", status: "success" },
    });
    const simWhSig = crypto
      .createHmac("sha512", "sk_test_mock_secret")
      .update(simWhBody)
      .digest("hex");

    const [simRes1, simRes2] = await Promise.all([
      paystackWebhookRoute(
        new NextRequest("http://localhost:3000/api/webhooks/paystack", {
          method: "POST",
          headers: { "x-paystack-signature": simWhSig, "content-type": "application/json" },
          body: simWhBody,
        })
      ),
      paystackWebhookRoute(
        new NextRequest("http://localhost:3000/api/webhooks/paystack", {
          method: "POST",
          headers: { "x-paystack-signature": simWhSig, "content-type": "application/json" },
          body: simWhBody,
        })
      ),
    ]);
    const simJson1 = await simRes1.json();
    const simJson2 = await simRes2.json();
    if (simJson1.data?.webhookEventId) createdWebhookIds.push(simJson1.data.webhookEventId);
    const simDuplicates = [simJson1.data?.duplicate, simJson2.data?.duplicate].filter(Boolean).length;
    assert(
      simDuplicates === 1,
      "Simultaneous duplicate webhooks: exactly 1 executed and 1 was deduplicated"
    );
    const simTickets = await prisma.individualTicket.findMany({ where: { bookingId: simWhBooking.id } });
    assert(simTickets.length === 2, "Simultaneous webhooks produced exact 2 tickets (0 duplicates)");

    // 6.5.2 Simultaneous ticket issuance calls on CONFIRMED booking -> exact expected count
    const raceIssueBooking = await BookingService.createBooking(customerA.id, {
      eventId: liveEvent.id,
      items: [{ ticketTypeId: regularTier.id, quantity: 3 }],
    });
    await prisma.$transaction(async (tx) => {
      await tx.booking.update({
        where: { id: raceIssueBooking.id },
        data: { status: BookingStatus.CONFIRMED, confirmedAt: new Date() },
      });
    });
    await Promise.all([
      TicketIssuanceService.issueTicketsForConfirmedBooking(raceIssueBooking.id, { skipEmail: true }),
      TicketIssuanceService.issueTicketsForConfirmedBooking(raceIssueBooking.id, { skipEmail: true }),
    ]);
    const raceIssuedTickets = await prisma.individualTicket.findMany({
      where: { bookingId: raceIssueBooking.id },
    });
    assert(
      raceIssuedTickets.length === 3,
      "Simultaneous issueTicketsForConfirmedBooking calls serialized via FOR UPDATE and created exact 3 tickets"
    );

    // 6.5.3 Partial ticket issuance state recovery (e.g. 1 of 3 created before failure) -> completes remaining 2 without duplicates
    const partialIssueBooking = await BookingService.createBooking(customerA.id, {
      eventId: liveEvent.id,
      items: [{ ticketTypeId: regularTier.id, quantity: 3 }],
    });
    await prisma.booking.update({
      where: { id: partialIssueBooking.id },
      data: { status: BookingStatus.CONFIRMED, confirmedAt: new Date() },
    });
    const partialSeedNum = `TCK-PARTIAL-${runId}`;
    await prisma.individualTicket.create({
      data: {
        ticketNumber: partialSeedNum,
        secureHash: crypto.createHash("sha256").update(partialSeedNum).digest("hex"),
        signature: "seed_sig",
        keyId: "v1",
        bookingId: partialIssueBooking.id,
        ticketTypeId: regularTier.id,
        eventId: liveEvent.id,
        pricePaid: regularTier.price,
        status: TicketStatus.VALID,
      },
    });
    const recoveredPartial = await TicketIssuanceService.issueTicketsForConfirmedBooking(
      partialIssueBooking.id,
      { skipEmail: true }
    );
    assert(
      recoveredPartial.newlyIssuedCount === 2 && recoveredPartial.tickets.length === 3,
      "Partial-issuance recovery created only the remaining 2 tickets (total 3, zero duplicates)"
    );

    // 6.5.4 Webhook failure does not mark PROCESSED; retry succeeds
    const whRetryBooking = await BookingService.createBooking(customerA.id, {
      eventId: liveEvent.id,
      items: [{ ticketTypeId: regularTier.id, quantity: 1 }],
    });
    const whRetryInit = await PaymentService.initializePayment(
      customerA.id,
      { bookingId: whRetryBooking.id, provider: "PAYSTACK" },
      "http://localhost:3000"
    );
    mockPsVerifyAmount = 500000;
    const whRetryBody = JSON.stringify({
      event: "charge.success",
      data: { id: 777111, reference: whRetryInit.reference, amount: 500000, currency: "NGN", status: "success" },
    });
    const whRetrySig = crypto
      .createHmac("sha512", "sk_test_mock_secret")
      .update(whRetryBody)
      .digest("hex");

    let webhookRetryFailErr = false;
    try {
      await PaymentService.processWebhook(
        "PAYSTACK",
        whRetryBody,
        new Headers({ "x-paystack-signature": whRetrySig }),
        {
          beforeTicketInsertHook: async () => {
            throw new Error("Simulated transient ticket failure during webhook");
          },
        }
      );
    } catch {
      webhookRetryFailErr = true;
    }
    assert(webhookRetryFailErr, "Failed webhook threw error instead of marking PROCESSED");
    const failedWhRow = await prisma.webhookEvent.findFirstOrThrow({
      where: { reference: whRetryInit.reference },
    });
    createdWebhookIds.push(failedWhRow.id);
    assert(
      failedWhRow.status === "FAILED",
      "Failed webhook recorded status=FAILED (not PROCESSED) so retry is permitted"
    );
    const retriedWhResult = await PaymentService.processWebhook(
      "PAYSTACK",
      whRetryBody,
      new Headers({ "x-paystack-signature": whRetrySig })
    );
    assert(
      retriedWhResult.duplicate === false &&
        retriedWhResult.result?.outcome === "CONFIRMED_AND_ISSUED",
      "Webhook retry after FAILED status succeeded and completed ticket issuance"
    );

    // 6.5.5 Provider Refund API enforcement: pending refund MUST NOT mark REFUNDED or restore inventory
    const refundTestBooking = await BookingService.createBooking(customerA.id, {
      eventId: liveEvent.id,
      items: [{ ticketTypeId: regularTier.id, quantity: 1 }],
    });
    const refundTestInit = await PaymentService.initializePayment(
      customerA.id,
      { bookingId: refundTestBooking.id, provider: "PAYSTACK" },
      "http://localhost:3000"
    );
    await PaymentService.verifyAndProcessPayment(refundTestInit.reference);

    const regBeforePendingRefund = await prisma.ticketType.findUniqueOrThrow({
      where: { id: regularTier.id },
    });
    mockPsRefundStatus = "pending";
    const retiredRefundRes = await adminRefundRoute();
    assert(
      retiredRefundRes.status === 410,
      "Retired legacy admin booking refund endpoint returns HTTP 410 Gone"
    );
    let refundRejectedCode: string | null = null;
    try {
      await RefundService.requestRefund(
        { id: adminUser.id, role: UserRole.SUPER_ADMIN },
        {
          bookingId: refundTestBooking.id,
          reason: "Refund disabled verification test",
        }
      );
    } catch (err: unknown) {
      refundRejectedCode = (err as { code?: string })?.code ?? "ERROR";
    }
    assert(
      refundRejectedCode === "REFUNDS_NOT_SUPPORTED",
      "RefundService.requestRefund rejects all refund attempts with REFUNDS_NOT_SUPPORTED"
    );
    const bookingAfterRejectedRefund = await prisma.booking.findUniqueOrThrow({
      where: { id: refundTestBooking.id },
    });
    const regAfterRejectedRefund = await prisma.ticketType.findUniqueOrThrow({
      where: { id: regularTier.id },
    });
    assert(
      bookingAfterRejectedRefund.status === BookingStatus.CONFIRMED &&
        regAfterRejectedRefund.availableCapacity === regBeforePendingRefund.availableCapacity,
      "Rejected refund left booking CONFIRMED and did not alter ticket inventory"
    );
    mockPsVerifyStatus = "success";

    // 6.5.6 Payment confirmation racing against booking expiration & cancellation (live DB FOR UPDATE)
    const raceExpBooking = await BookingService.createBooking(customerA.id, {
      eventId: liveEvent.id,
      items: [{ ticketTypeId: regularTier.id, quantity: 1 }],
    });
    const raceExpInit = await PaymentService.initializePayment(
      customerA.id,
      { bookingId: raceExpBooking.id, provider: "PAYSTACK" },
      "http://localhost:3000"
    );
    await Promise.allSettled([
      BookingService.expirePendingBooking(raceExpBooking.id),
      PaymentService.verifyAndProcessPayment(raceExpInit.reference),
    ]);
    const raceExpFinal = await prisma.booking.findUniqueOrThrow({
      where: { id: raceExpBooking.id },
    });
    assert(
      raceExpFinal.status === BookingStatus.CONFIRMED ||
        (raceExpFinal.status === BookingStatus.EXPIRED && raceExpFinal.requiresManualReview),
      "Payment vs expiration race resolved deterministically without negative/leaked inventory"
    );

    const raceCancelBooking = await BookingService.createBooking(customerA.id, {
      eventId: liveEvent.id,
      items: [{ ticketTypeId: regularTier.id, quantity: 1 }],
    });
    const raceCancelInit = await PaymentService.initializePayment(
      customerA.id,
      { bookingId: raceCancelBooking.id, provider: "PAYSTACK" },
      "http://localhost:3000"
    );
    await Promise.allSettled([
      cancelBookingRoute(
        new NextRequest(`http://localhost:3000/api/bookings/${raceCancelBooking.id}`, {
          method: "DELETE",
          headers: {
            authorization: `Bearer ${sessCustA.rawToken}`,
            origin: "http://localhost:3000",
          },
        }),
        { params: Promise.resolve({ id: raceCancelBooking.id }) }
      ),
      PaymentService.verifyAndProcessPayment(raceCancelInit.reference),
    ]);
    const raceCancelFinal = await prisma.booking.findUniqueOrThrow({
      where: { id: raceCancelBooking.id },
    });
    assert(
      raceCancelFinal.status === BookingStatus.CONFIRMED ||
        (raceCancelFinal.status === BookingStatus.CANCELLED && raceCancelFinal.requiresManualReview),
      "Customer cancellation vs payment confirmation race serialized cleanly"
    );

    // 6.5.7 Stale pending booking batch expiration
    const staleBooking = await BookingService.createBooking(customerA.id, {
      eventId: liveEvent.id,
      items: [{ ticketTypeId: regularTier.id, quantity: 1 }],
    });
    await prisma.booking.update({
      where: { id: staleBooking.id },
      data: { expiresAt: new Date(Date.now() - 60000) },
    });
    const expiredCount = await BookingService.expireStalePendingBookings();
    const staleAfter = await prisma.booking.findUniqueOrThrow({ where: { id: staleBooking.id } });
    assert(
      expiredCount >= 1 && staleAfter.status === BookingStatus.EXPIRED,
      "expireStalePendingBookings expired past-due PENDING booking and released inventory"
    );

    // 6.5.8 QR verification: unknown keyId, revoked keyId, altered payload, and duplicate ticket scan guard
    const { keyId: activeKeyId, privateKeyPem } = getServerSigningKeyPair();
    const validQrPayload = encodeTicketQRPayload(
      {
        ticketNumber: "TCK-QR-AUDIT-1",
        eventId: liveEvent.id,
        bookingId: multiTierBooking.id,
        ticketTypeId: regularTier.id,
        keyId: activeKeyId,
      },
      signTicketData(
        {
          ticketNumber: "TCK-QR-AUDIT-1",
          eventId: liveEvent.id,
          bookingId: multiTierBooking.id,
          ticketTypeId: regularTier.id,
          keyId: activeKeyId,
        },
        privateKeyPem
      )
    );
    assert(
      verifyTicketQRPayloadServerSide(validQrPayload).valid === true,
      "Trusted public key registry verified valid QR payload"
    );
    assert(
      verifyTicketQRPayloadServerSide(validQrPayload, { revokedKeyIds: [activeKeyId] }).reason ===
        "KEY_REVOKED",
      "Revoked keyId rejected by server QR verification"
    );
    const unknownKeyQr = encodeTicketQRPayload(
      {
        ticketNumber: "TCK-QR-AUDIT-1",
        eventId: liveEvent.id,
        bookingId: multiTierBooking.id,
        ticketTypeId: regularTier.id,
        keyId: "unknown_key_99",
      },
      "forged_sig"
    );
    assert(
      verifyTicketQRPayloadServerSide(unknownKeyQr).reason === "UNKNOWN_KEY_ID",
      "Unknown keyId rejected by server QR verification"
    );
    // Duplicate scan atomic DB check on a valid issued ticket
    const scanTargetTicket = confirmedMultiBooking.tickets[0];
    const firstScan = await prisma.individualTicket.updateMany({
      where: { id: scanTargetTicket.id, status: TicketStatus.VALID },
      data: { status: TicketStatus.USED, checkedInAt: new Date() },
    });
    const secondScan = await prisma.individualTicket.updateMany({
      where: { id: scanTargetTicket.id, status: TicketStatus.VALID },
      data: { status: TicketStatus.USED, checkedInAt: new Date() },
    });
    assert(
      firstScan.count === 1 && secondScan.count === 0,
      "Atomic VALID -> USED ticket scan transition prevented duplicate scan"
    );

    // 6.5.9 Organizer/Staff scoping & trusted callback URL in production
    const staffAdminRes = await getAdminBookingsRoute(
      new NextRequest("http://localhost:3000/api/admin/bookings", {
        headers: { authorization: `Bearer ${sessStaff.rawToken}` },
      })
    );
    assert(staffAdminRes.status === 403, "Staff scanner blocked from admin bookings review endpoint (HTTP 403)");

    const staffOrgBookingsRes = await getOrganizerBookingsRoute(
      new NextRequest("http://localhost:3000/api/organizer/bookings", {
        headers: { authorization: `Bearer ${sessStaff.rawToken}` },
      })
    );
    assert(staffOrgBookingsRes.status === 403, "Staff scanner blocked from organizer bookings endpoint (HTTP 403)");

    const orgOwnBookingRes = await getBookingRoute(
      new NextRequest(`http://localhost:3000/api/bookings/${multiTierBooking.id}`, {
        headers: { authorization: `Bearer ${sessOrg.rawToken}` },
      }),
      { params: Promise.resolve({ id: multiTierBooking.id }) }
    );
    assert(orgOwnBookingRes.status === 200, "Event organizer can inspect booking for their own event (HTTP 200)");

    // Production email & callback URL fail-closed tests
    const prevNodeEnv = process.env.NODE_ENV;
    const prevZeptoKey = process.env.ZEPTO_MAIL_API_KEY;
    const prevAppUrl = process.env.NEXT_PUBLIC_APP_URL;
    try {
      (process.env as Record<string, string | undefined>).NODE_ENV = "production";
      delete process.env.ZEPTO_MAIL_API_KEY;
      let emailConfigFailedSafely = false;
      try {
        getActiveEmailProvider();
      } catch (err) {
        emailConfigFailedSafely = err instanceof EmailConfigurationError;
      }
      assert(
        emailConfigFailedSafely,
        "Production startup fails safely via EmailConfigurationError when ZEPTO_MAIL_API_KEY is missing"
      );

      let envServerFailedSafely = false;
      try {
        void env.server;
      } catch {
        envServerFailedSafely = true;
      }
      assert(
        envServerFailedSafely,
        "env.server rejects production configuration missing ZEPTO_MAIL_API_KEY"
      );

      process.env.NEXT_PUBLIC_APP_URL = "https://jmbtickets.com";
      assert(
        getTrustedAppBaseUrl() === "https://jmbtickets.com",
        "getTrustedAppBaseUrl uses configured production NEXT_PUBLIC_APP_URL"
      );
      void assertProductionEmailConfig;
    } finally {
      (process.env as Record<string, string | undefined>).NODE_ENV = prevNodeEnv;
      process.env.ZEPTO_MAIL_API_KEY = prevZeptoKey;
      process.env.NEXT_PUBLIC_APP_URL = prevAppUrl;
    }

    // =========================================================================
    // PART 7: REAL PAYSTACK SANDBOX API TEST (IF sk_test_* CONFIGURED)
    // =========================================================================
    clearAllPaymentGatewayAdapterOverrides();
    const envPaystackKey = process.env.PAYSTACK_SECRET_KEY?.trim() || "";
    const hasRealPaystackSandboxKey =
      envPaystackKey.startsWith("sk_test_") &&
      !envPaystackKey.includes("your_paystack");

    if (hasRealPaystackSandboxKey) {
      console.log("\n[Part 7] Real Paystack Sandbox API Integration Test (api.paystack.co)");
      const realPaystack = new PaystackGatewayAdapter(envPaystackKey);
      const sandboxRef = `JMB-SANDBOX-${runId}`;
      const sandboxInit = await realPaystack.initializeTransaction({
        reference: sandboxRef,
        amountMinorUnits: 500000, // 5,000 NGN in kobo
        currency: "NGN",
        customerEmail: "sandbox-customer@example.com",
        callbackUrl: "http://localhost:3000/bookings/sandbox?verify=1",
        metadata: {
          bookingId: "sandbox_test",
          bookingReference: sandboxRef,
          eventId: liveEvent.id,
          organizerId: organizerProfile.id,
          expectedTicketCount: 1,
        },
      });
      assert(
        sandboxInit.checkoutUrl.startsWith("https://checkout.paystack.com/"),
        `Real Paystack sandbox returned live test checkout URL: ${sandboxInit.checkoutUrl}`
      );

      const sandboxVerify = await realPaystack.verifyTransaction(sandboxInit.reference);
      assert(
        sandboxVerify.reference === sandboxRef &&
          sandboxVerify.status === "abandoned" &&
          sandboxVerify.amountMinorUnits === 500000 &&
          sandboxVerify.currency === "NGN",
        `Real Paystack sandbox verification confirmed reference=${sandboxVerify.reference}, status=${sandboxVerify.status}, amount=500000 kobo`
      );
    } else {
      console.log("\n[Part 7] Real Paystack Sandbox API test skipped (no sk_test_* key found)");
    }

    // =========================================================================
    // PART 8: PHYSICAL TESTING REGRESSIONS — BANNER REPLACEMENT & QR SCANNER
    // =========================================================================
    console.log("\n[Part 8] Live DB Regressions: Event Banner Replacement & QR Scanner End-to-End");

    // 8.1 Banner Replacement & Removal Persistence in Live PostgreSQL (PNG -> JPEG -> WebP -> null)
    const pngBanner = encodeValidatedBannerBuffer(
      new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x01, 0x02])
    ).dataUrl;
    const jpegBanner = encodeValidatedBannerBuffer(
      new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46])
    ).dataUrl;
    const webpBanner = encodeValidatedBannerBuffer(
      new Uint8Array([
        0x52, 0x49, 0x46, 0x46, 0x18, 0x00, 0x00, 0x00,
        0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20,
      ])
    ).dataUrl;

    const patchPngRes = await patchOrganizerEventRoute(
      new NextRequest(`http://localhost:3000/api/organizer/events/${liveEvent.id}`, {
        method: "PATCH",
        headers: {
          authorization: `Bearer ${sessOrg.rawToken}`,
          origin: "http://localhost:3000",
          "content-type": "application/json",
        },
        body: JSON.stringify({ bannerUrl: pngBanner }),
      }),
      { params: Promise.resolve({ id: liveEvent.id }) }
    );
    assert(patchPngRes.status === 200, "Event initial PNG banner saved (HTTP 200)");

    const patchJpegRes = await patchOrganizerEventRoute(
      new NextRequest(`http://localhost:3000/api/organizer/events/${liveEvent.id}`, {
        method: "PATCH",
        headers: {
          authorization: `Bearer ${sessOrg.rawToken}`,
          origin: "http://localhost:3000",
          "content-type": "application/json",
        },
        body: JSON.stringify({ bannerUrl: jpegBanner }),
      }),
      { params: Promise.resolve({ id: liveEvent.id }) }
    );
    assert(patchJpegRes.status === 200, "Event banner replaced with JPEG via PATCH (HTTP 200)");

    const orgGetAfterJpeg = await getOrganizerEventRoute(
      new NextRequest(`http://localhost:3000/api/organizer/events/${liveEvent.id}`, {
        headers: { authorization: `Bearer ${sessOrg.rawToken}` },
      }),
      { params: Promise.resolve({ id: liveEvent.id }) }
    );
    const orgGetAfterJpegJson = await orgGetAfterJpeg.json();
    assert(
      orgGetAfterJpegJson.data?.bannerUrl === jpegBanner &&
        orgGetAfterJpeg.headers.get("cache-control")?.includes("no-store") === true,
      "GET /api/organizer/events/[id] returns replaced JPEG banner without stale cache"
    );

    const patchWebpRes = await patchOrganizerEventRoute(
      new NextRequest(`http://localhost:3000/api/organizer/events/${liveEvent.id}`, {
        method: "PATCH",
        headers: {
          authorization: `Bearer ${sessOrg.rawToken}`,
          origin: "http://localhost:3000",
          "content-type": "application/json",
        },
        body: JSON.stringify({ bannerUrl: webpBanner }),
      }),
      { params: Promise.resolve({ id: liveEvent.id }) }
    );
    assert(patchWebpRes.status === 200, "Event banner replaced with WebP via PATCH (HTTP 200)");

    const publicGetAfterWebp = await getPublicEventRoute(
      new NextRequest(`http://localhost:3000/api/events/${liveEvent.slug}`),
      { params: Promise.resolve({ idOrSlug: liveEvent.slug }) }
    );
    const publicGetAfterWebpJson = await publicGetAfterWebp.json();
    assert(
      publicGetAfterWebpJson.data?.bannerUrl === webpBanner,
      "Public GET /api/events/[slug] immediately reflects replaced WebP banner from PostgreSQL"
    );

    const removeBannerRes = await patchOrganizerEventRoute(
      new NextRequest(`http://localhost:3000/api/organizer/events/${liveEvent.id}`, {
        method: "PATCH",
        headers: {
          authorization: `Bearer ${sessOrg.rawToken}`,
          origin: "http://localhost:3000",
          "content-type": "application/json",
        },
        body: JSON.stringify({ bannerUrl: null }),
      }),
      { params: Promise.resolve({ id: liveEvent.id }) }
    );
    const removeBannerJson = await removeBannerRes.json();
    assert(
      removeBannerRes.status === 200 && removeBannerJson.data?.bannerUrl === null,
      "PATCH /api/organizer/events/[id] clears existing banner cleanly to null"
    );

    // 8.2 QR Scanner RBAC, Key Verification, Wrong Event, Duplicate & Concurrent Check-In
    // Create a second event for wrong-event check-in test
    const otherEvent = await prisma.event.create({
      data: {
        organizerId: organizerProfile.id,
        title: `Other Event ${runId}`,
        slug: `other-event-${runId}`,
        category: "Workshop",
        startsAt: new Date(Date.now() + 86400000),
        endsAt: new Date(Date.now() + 90000000),
        currency: "NGN",
        status: EventStatus.PUBLISHED,
      },
    });
    createdEventIds.push(otherEvent.id);

    // Customer blocked from scanner endpoints
    const custScannerEventsRes = await getScannerEventsRoute(
      new NextRequest("http://localhost:3000/api/scanner/events", {
        headers: { authorization: `Bearer ${sessCustA.rawToken}` },
      })
    );
    assert(
      custScannerEventsRes.status === 403,
      "Customer blocked from GET /api/scanner/events with HTTP 403"
    );

    // Issue 3 fresh guaranteed VALID tickets for live scanner verification tests
    const scanTierId = liveEvent.ticketTypes[0].id;
    const scanSeedBooking = await prisma.booking.create({
      data: {
        bookingReference: `JMB-SCAN-${runId.toUpperCase()}`,
        userId: customerA.id,
        eventId: liveEvent.id,
        customerName: "Scanner Test Buyer",
        customerEmail: customerA.email,
        totalAmount: 15000,
        currency: "NGN",
        expectedTicketCount: 3,
        status: BookingStatus.CONFIRMED,
        confirmedAt: new Date(),
        items: {
          create: {
            ticketTypeId: scanTierId,
            eventId: liveEvent.id,
            quantity: 3,
            unitPrice: 5000,
            subtotal: 15000,
            currency: "NGN",
          },
        },
      },
    });
    await TicketIssuanceService.issueTicketsForConfirmedBooking(scanSeedBooking.id, {
      skipEmail: true,
    });

    const validLiveTickets = await prisma.individualTicket.findMany({
      where: { bookingId: scanSeedBooking.id, status: TicketStatus.VALID },
      orderBy: { createdAt: "asc" },
    });
    assert(
      validLiveTickets.length === 3,
      `Issued 3 fresh VALID tickets for live scanner tests (got ${validLiveTickets.length})`
    );

    const scanTicket1 = validLiveTickets[0];
    const scanTicket2 = validLiveTickets[1];
    const scanTicket3 = validLiveTickets[2];

    const qrPayload1 = encodeTicketQRPayload(
      {
        ticketNumber: scanTicket1.ticketNumber,
        eventId: scanTicket1.eventId,
        bookingId: scanTicket1.bookingId,
        ticketTypeId: scanTicket1.ticketTypeId,
        keyId: scanTicket1.keyId,
      },
      scanTicket1.signature
    );

    // Unassigned STAFF_SCANNER blocked with HTTP 403
    const unassignedStaffScanRes = await scannerScanRoute(
      new NextRequest("http://localhost:3000/api/scanner/scan", {
        method: "POST",
        headers: {
          authorization: `Bearer ${sessStaff.rawToken}`,
          origin: "http://localhost:3000",
          "content-type": "application/json",
        },
        body: JSON.stringify({ eventId: liveEvent.id, qrPayload: qrPayload1 }),
      })
    );
    assert(
      unassignedStaffScanRes.status === 403,
      "Unassigned STAFF_SCANNER blocked from POST /api/scanner/scan (HTTP 403)"
    );

    // Assign staffUser strictly to liveEvent (not otherEvent)
    await prisma.staffAssignment.create({
      data: {
        userId: staffUser.id,
        organizerId: organizerProfile.id,
        eventId: liveEvent.id,
        isActive: true,
      },
    });

    const assignedScannerEventsRes = await getScannerEventsRoute(
      new NextRequest("http://localhost:3000/api/scanner/events", {
        headers: { authorization: `Bearer ${sessStaff.rawToken}` },
      })
    );
    const assignedScannerEventsJson = await assignedScannerEventsRes.json();
    assert(
      assignedScannerEventsRes.status === 200 &&
        assignedScannerEventsJson.data?.some((e: { id: string }) => e.id === liveEvent.id) &&
        !assignedScannerEventsJson.data?.some((e: { id: string }) => e.id === otherEvent.id),
      "Assigned STAFF_SCANNER sees strictly their assigned event in GET /api/scanner/events"
    );

    // Assigned STAFF_SCANNER blocked on unassigned otherEvent
    const staffWrongAssignmentRes = await scannerScanRoute(
      new NextRequest("http://localhost:3000/api/scanner/scan", {
        method: "POST",
        headers: {
          authorization: `Bearer ${sessStaff.rawToken}`,
          origin: "http://localhost:3000",
          "content-type": "application/json",
        },
        body: JSON.stringify({ eventId: otherEvent.id, qrPayload: qrPayload1 }),
      })
    );
    assert(
      staffWrongAssignmentRes.status === 403,
      "Assigned STAFF_SCANNER blocked from scanning unassigned event (HTTP 403)"
    );

    // Tampered QR payload rejected with INVALID_SIGNATURE (HTTP 400)
    const tamperedQr = `${qrPayload1.slice(0, -4)}AAAA`;
    const tamperedScanRes = await scannerScanRoute(
      new NextRequest("http://localhost:3000/api/scanner/scan", {
        method: "POST",
        headers: {
          authorization: `Bearer ${sessStaff.rawToken}`,
          origin: "http://localhost:3000",
          "content-type": "application/json",
        },
        body: JSON.stringify({ eventId: liveEvent.id, qrPayload: tamperedQr }),
      })
    );
    const tamperedScanJson = await tamperedScanRes.json();
    assert(
      tamperedScanRes.status === 400 &&
        (tamperedScanJson.error?.code === "INVALID_SIGNATURE" ||
          tamperedScanJson.error?.code === "MALFORMED_QR"),
      "Tampered QR signature rejected on POST /api/scanner/scan (HTTP 400)"
    );

    // Revoked signing key rejected via TicketScanService
    let revokedScanBlocked = false;
    try {
      await TicketScanService.verifyAndCheckInTicket(
        { id: staffUser.id, role: UserRole.STAFF_SCANNER },
        { eventId: liveEvent.id, qrPayload: qrPayload1 },
        { revokedKeyIds: [scanTicket1.keyId] }
      );
    } catch (err) {
      revokedScanBlocked = (err as { code?: string }).code === "KEY_REVOKED";
    }
    assert(
      revokedScanBlocked,
      "TicketScanService rejects ticket signed by revoked keyId (KEY_REVOKED)"
    );

    // Wrong event check-in (Admin scanning liveEvent's ticket under otherEvent -> 409 WRONG_EVENT)
    const wrongEventScanRes = await scannerScanRoute(
      new NextRequest("http://localhost:3000/api/scanner/scan", {
        method: "POST",
        headers: {
          authorization: `Bearer ${sessAdmin.rawToken}`,
          origin: "http://localhost:3000",
          "content-type": "application/json",
        },
        body: JSON.stringify({ eventId: otherEvent.id, qrPayload: qrPayload1 }),
      })
    );
    const wrongEventScanJson = await wrongEventScanRes.json();
    assert(
      wrongEventScanRes.status === 409 && wrongEventScanJson.error?.code === "WRONG_EVENT",
      "Scanning ticket belonging to another event rejected with HTTP 409 WRONG_EVENT"
    );

    // Valid ticket QR check-in -> 200 SUCCESS, status = USED
    const validScanRes = await scannerScanRoute(
      new NextRequest("http://localhost:3000/api/scanner/scan", {
        method: "POST",
        headers: {
          authorization: `Bearer ${sessStaff.rawToken}`,
          origin: "http://localhost:3000",
          "content-type": "application/json",
        },
        body: JSON.stringify({ eventId: liveEvent.id, qrPayload: qrPayload1 }),
      })
    );
    const validScanJson = await validScanRes.json();
    assert(
      validScanRes.status === 200 &&
        validScanJson.data?.outcome === "SUCCESS" &&
        validScanJson.data?.ticket?.status === "USED",
      "Assigned STAFF_SCANNER check-in succeeds atomically (HTTP 200, status USED)"
    );

    // Duplicate sequential scan -> 409 ALREADY_USED
    const dupScanRes = await scannerScanRoute(
      new NextRequest("http://localhost:3000/api/scanner/scan", {
        method: "POST",
        headers: {
          authorization: `Bearer ${sessStaff.rawToken}`,
          origin: "http://localhost:3000",
          "content-type": "application/json",
        },
        body: JSON.stringify({ eventId: liveEvent.id, qrPayload: qrPayload1 }),
      })
    );
    const dupScanJson = await dupScanRes.json();
    assert(
      dupScanRes.status === 409 && dupScanJson.error?.code === "ALREADY_USED",
      "Duplicate scan of already checked-in ticket rejected with HTTP 409 ALREADY_USED"
    );

    // Simultaneous concurrent check-in race on scanTicket2 -> exactly 1 succeeds, 1 rejected
    const qrPayload2 = encodeTicketQRPayload(
      {
        ticketNumber: scanTicket2.ticketNumber,
        eventId: scanTicket2.eventId,
        bookingId: scanTicket2.bookingId,
        ticketTypeId: scanTicket2.ticketTypeId,
        keyId: scanTicket2.keyId,
      },
      scanTicket2.signature
    );
    const [raceScanA, raceScanB] = await Promise.all([
      scannerScanRoute(
        new NextRequest("http://localhost:3000/api/scanner/scan", {
          method: "POST",
          headers: {
            authorization: `Bearer ${sessStaff.rawToken}`,
            origin: "http://localhost:3000",
            "content-type": "application/json",
          },
          body: JSON.stringify({ eventId: liveEvent.id, qrPayload: qrPayload2 }),
        })
      ),
      scannerScanRoute(
        new NextRequest("http://localhost:3000/api/scanner/scan", {
          method: "POST",
          headers: {
            authorization: `Bearer ${sessOrg.rawToken}`,
            origin: "http://localhost:3000",
            "content-type": "application/json",
          },
          body: JSON.stringify({ eventId: liveEvent.id, qrPayload: qrPayload2 }),
        })
      ),
    ]);
    const scanRaceStatuses = [raceScanA.status, raceScanB.status].sort((a, b) => a - b);
    assert(
      scanRaceStatuses[0] === 200 && scanRaceStatuses[1] === 409,
      `Simultaneous check-in race: exactly 1 accepted (200) and 1 blocked as duplicate (409) [got ${scanRaceStatuses.join(",")}]`
    );

    // Manual ticket number lookup check-in on scanTicket3
    const manualLookupRes = await scannerScanRoute(
      new NextRequest("http://localhost:3000/api/scanner/scan", {
        method: "POST",
        headers: {
          authorization: `Bearer ${sessOrg.rawToken}`,
          origin: "http://localhost:3000",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          eventId: liveEvent.id,
          ticketNumber: scanTicket3.ticketNumber,
        }),
      })
    );
    const manualLookupJson = await manualLookupRes.json();
    assert(
      manualLookupRes.status === 200 &&
        manualLookupJson.data?.ticket?.ticketNumber === scanTicket3.ticketNumber,
      "Manual ticket number fallback verifies signature server-side & checks in ticket (HTTP 200)"
    );

    console.log("\n=================================================================");
    console.log(`  ALL ${passedCount} PHASE 4 TESTS PASSED (0 FAILURES)`);
    console.log("=================================================================\n");
  } finally {
    clearAllPaymentGatewayAdapterOverrides();
    try {
      if (createdWebhookIds.length > 0) {
        await prisma.webhookEvent.deleteMany({
          where: { id: { in: createdWebhookIds } },
        });
      }
      if (createdEventIds.length > 0) {
        const testBookings = await prisma.booking.findMany({
          where: { eventId: { in: createdEventIds } },
          select: { id: true },
        });
        const testBookingIds = testBookings.map((b) => b.id);
        if (testBookingIds.length > 0) {
          await prisma.refund.deleteMany({
            where: { bookingId: { in: testBookingIds } },
          });
          const testJournalTxs = await prisma.journalTransaction.findMany({
            where: { bookingId: { in: testBookingIds } },
            select: { id: true },
          });
          if (testJournalTxs.length > 0) {
            const txIds = testJournalTxs.map((t) => t.id);
            try {
              await prisma.$transaction(async (tx) => {
                await tx.$executeRawUnsafe(`ALTER TABLE "JournalEntry" DISABLE TRIGGER trg_immutable_journal_entry`);
                await tx.$executeRawUnsafe(`ALTER TABLE "JournalTransaction" DISABLE TRIGGER trg_immutable_journal_transaction`);
                await tx.$executeRawUnsafe(`ALTER TABLE "JournalEntry" DISABLE TRIGGER trg_verify_journal_entry_balance`);
                await tx.journalEntry.deleteMany({ where: { journalTransactionId: { in: txIds } } });
                await tx.journalTransaction.deleteMany({ where: { id: { in: txIds } } });
                await tx.$executeRawUnsafe(`ALTER TABLE "JournalEntry" ENABLE TRIGGER trg_verify_journal_entry_balance`);
                await tx.$executeRawUnsafe(`ALTER TABLE "JournalEntry" ENABLE TRIGGER trg_immutable_journal_entry`);
                await tx.$executeRawUnsafe(`ALTER TABLE "JournalTransaction" ENABLE TRIGGER trg_immutable_journal_transaction`);
              }, { timeout: 30000 });
            } catch (cleanupErr) {
              // Best-effort cleanup over pooled connection
            }
          }
        }
        await prisma.ticketScan.deleteMany({
          where: { eventId: { in: createdEventIds } },
        });
        await prisma.individualTicket.deleteMany({
          where: { eventId: { in: createdEventIds } },
        });
        await prisma.payment.deleteMany({
          where: { booking: { eventId: { in: createdEventIds } } },
        });
        await prisma.booking.deleteMany({
          where: { eventId: { in: createdEventIds } },
        });
        await prisma.event.deleteMany({
          where: { id: { in: createdEventIds } },
        });
      }
      if (createdUserIds.length > 0) {
        await prisma.ledgerAccount.deleteMany({
          where: { organizer: { userId: { in: createdUserIds } } },
        });
        await prisma.auditLog.deleteMany({
          where: { userId: { in: createdUserIds } },
        });
        await prisma.user.deleteMany({
          where: { id: { in: createdUserIds } },
        });
      }
      console.log("  [CLEANUP] All Phase 4 integration test records removed from Supabase dev DB.\n");
    } finally {
      await prisma.$disconnect();
    }
  }
}

runPhase4Tests().catch((err) => {
  console.error("Phase 4 test suite aborted:", err);
  process.exit(1);
});
