import crypto from "crypto";
import { NextRequest } from "next/server";
import {
  BookingStatus,
  EventStatus,
  PaymentProvider,
  PaymentStatus,
  Prisma,
  PrismaClient,
  TicketStatus,
  UserRole,
} from "@prisma/client";
import { hashPassword } from "../src/lib/auth/password";
import { createSession } from "../src/lib/auth/session";
import { resetAuthRateLimit } from "../src/lib/auth/rate-limiter";
import { provisionSuperAdmin } from "../src/lib/auth/super-admin-provisioning";
import {
  getServerSigningKeyPair,
  signTicketData,
} from "../src/lib/crypto/ticket-signer";
import { POST as registerPost } from "../src/app/api/auth/register/route";
import { POST as organizerProfilePost } from "../src/app/api/organizer/profile/route";
import { POST as organizerEventsPost } from "../src/app/api/organizer/events/route";
import { PATCH as organizerEventPatch } from "../src/app/api/organizer/events/[id]/route";
import { PATCH as organizerEventStatusPatch } from "../src/app/api/organizer/events/[id]/status/route";
import { POST as organizerEventTicketsPost } from "../src/app/api/organizer/events/[id]/tickets/route";
import { DELETE as organizerEventTicketDelete } from "../src/app/api/organizer/events/[id]/tickets/[ticketId]/route";
import { POST as organizerPaymentAccountsPost } from "../src/app/api/organizer/payment-accounts/route";
import {
  GET as bookingsGet,
  POST as bookingsPost,
} from "../src/app/api/bookings/route";
import { GET as bookingByIdGet } from "../src/app/api/bookings/[id]/route";
import { GET as ticketByIdGet } from "../src/app/api/tickets/[id]/route";
import { GET as scannerEventsGet } from "../src/app/api/scanner/events/route";
import { GET as scannerEventScansGet } from "../src/app/api/scanner/events/[id]/scans/route";
import { POST as scannerScanPost } from "../src/app/api/scanner/scan/route";

// Keep rate limiter in-memory & deterministic for route handler tests
delete process.env.UPSTASH_REDIS_REST_URL;
delete process.env.UPSTASH_REDIS_REST_TOKEN;

let passedCount = 0;

function assert(condition: boolean, message: string) {
  if (!condition) {
    console.error(`  ❌ FAILED: ${message}`);
    throw new Error(`Assertion failed: ${message}`);
  }
  passedCount++;
  console.log(`  ✓ PASSED: ${message}`);
}

function makeRequest(
  path: string,
  options: {
    method?: string;
    token?: string;
    body?: unknown;
    ip?: string;
  } = {}
): NextRequest {
  const headers: Record<string, string> = {
    origin: "http://localhost:3000",
    host: "localhost:3000",
  };
  if (options.token) {
    headers["authorization"] = `Bearer ${options.token}`;
  }
  if (options.body !== undefined) {
    headers["content-type"] = "application/json";
  }
  if (options.ip) {
    headers["x-forwarded-for"] = options.ip;
  }

  return new NextRequest(`http://localhost:3000${path}`, {
    method: options.method || "GET",
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
}

async function runSecurityTest1RemediationSuite() {
  console.log("\n=================================================================");
  console.log("  JMBTicket Security Test 1 Remediation & Attack Replay Suite    ");
  console.log("=================================================================\n");

  const prisma = new PrismaClient();
  const runId = `rem${Date.now().toString(36)}`;
  const createdUserIds: string[] = [];
  const createdEventIds: string[] = [];
  const createdPaymentAccountIds: string[] = [];

  try {
    const pwHash = await hashPassword("RemTestPass!123");

    const createActor = async (tag: string, role: UserRole) => {
      const user = await prisma.user.create({
        data: {
          email: `${runId}-${tag}@sec1.jmbticket.test`,
          passwordHash: pwHash,
          firstName: tag,
          lastName: "Tester",
          role,
          isActive: true,
          emailVerified: new Date(),
        },
      });
      createdUserIds.push(user.id);
      const sess = await createSession(user.id);
      return { user, token: sess.rawToken };
    };

    const superAdmin = await createActor("superadmin", UserRole.SUPER_ADMIN);
    const orgA = await createActor("orga", UserRole.ORGANIZER);
    const orgB = await createActor("orgb", UserRole.ORGANIZER);
    const scanner = await createActor("scanner", UserRole.STAFF_SCANNER);
    const cust = await createActor("cust", UserRole.CUSTOMER);

    const profileA = await prisma.organizerProfile.create({
      data: {
        userId: orgA.user.id,
        organizationName: `Sec1 Org A ${runId}`,
        slug: `sec1-org-a-${runId}`,
        contactEmail: orgA.user.email,
        isVerified: true,
      },
    });
    const profileB = await prisma.organizerProfile.create({
      data: {
        userId: orgB.user.id,
        organizationName: `Sec1 Org B ${runId}`,
        slug: `sec1-org-b-${runId}`,
        contactEmail: orgB.user.email,
        isVerified: true,
      },
    });

    const startsAt = new Date(Date.now() + 7 * 86400_000);
    const endsAt = new Date(Date.now() + 8 * 86400_000);

    const eventA = await prisma.event.create({
      data: {
        organizerId: profileA.id,
        title: `Sec1 Event A ${runId}`,
        slug: `sec1-event-a-${runId}`,
        startsAt,
        endsAt,
        status: EventStatus.PUBLISHED,
        currency: "NGN",
        ticketTypes: {
          create: {
            name: "Standard A",
            price: new Prisma.Decimal("10000.00"),
            currency: "NGN",
            totalCapacity: 50,
            availableCapacity: 49,
            minPerBooking: 1,
            maxPerBooking: 5,
            isActive: true,
          },
        },
      },
      include: { ticketTypes: true },
    });
    createdEventIds.push(eventA.id);

    await prisma.paymentAccount.create({
      data: {
        organizerId: profileA.id,
        provider: "PAYSTACK",
        providerAccountId: `ACCT_sec1_${runId}`,
        accountName: "Sec1 Org A",
        accountNumberLast4: "1111",
        bankName: "GTBank",
        currency: "NGN",
        isVerified: true,
        isPayoutEligible: true,
        isDefault: true,
      },
    });

    const eventB = await prisma.event.create({
      data: {
        organizerId: profileB.id,
        title: `Sec1 Event B ${runId}`,
        slug: `sec1-event-b-${runId}`,
        startsAt,
        endsAt,
        status: EventStatus.PUBLISHED,
        currency: "NGN",
        ticketTypes: {
          create: {
            name: "Standard B",
            price: new Prisma.Decimal("15000.00"),
            currency: "NGN",
            totalCapacity: 50,
            availableCapacity: 49,
            minPerBooking: 1,
            maxPerBooking: 5,
            isActive: true,
          },
        },
      },
      include: { ticketTypes: true },
    });
    createdEventIds.push(eventB.id);

    const ttA = eventA.ticketTypes[0];
    const ttB = eventB.ticketTypes[0];

    const keyPair = getServerSigningKeyPair();
    const mkBookingAndTicket = async (
      tag: string,
      ev: typeof eventA,
      tt: typeof ttA
    ) => {
      const booking = await prisma.booking.create({
        data: {
          bookingReference: `SEC1-${runId.toUpperCase()}-${tag}`,
          userId: cust.user.id,
          eventId: ev.id,
          customerName: "Real Attendee PII",
          customerEmail: cust.user.email,
          totalAmount: tt.price,
          currency: "NGN",
          status: BookingStatus.CONFIRMED,
          expectedTicketCount: 1,
          ticketsIssued: true,
          confirmedAt: new Date(),
          items: {
            create: {
              ticketTypeId: tt.id,
              eventId: ev.id,
              quantity: 1,
              unitPrice: tt.price,
              subtotal: tt.price,
              currency: "NGN",
            },
          },
          payments: {
            create: {
              amount: tt.price,
              currency: "NGN",
              provider: PaymentProvider.PAYSTACK,
              providerReference: `sec1-pay-${runId}-${tag}`,
              idempotencyKey: `sec1-idem-${runId}-${tag}`,
              status: PaymentStatus.COMPLETED,
              verifiedAt: new Date(),
            },
          },
        },
      });
      const tNum = `SEC1-TKT-${runId.toUpperCase()}-${tag}`;
      const sig = signTicketData(
        {
          ticketNumber: tNum,
          eventId: ev.id,
          bookingId: booking.id,
          ticketTypeId: tt.id,
          keyId: keyPair.keyId,
        },
        keyPair.privateKeyPem
      );
      const ticket = await prisma.individualTicket.create({
        data: {
          ticketNumber: tNum,
          secureHash: crypto
            .createHash("sha256")
            .update(`${tNum}:${sig}`)
            .digest("hex"),
          signature: sig,
          keyId: keyPair.keyId,
          bookingId: booking.id,
          ticketTypeId: tt.id,
          eventId: ev.id,
          attendeeName: "Real Attendee PII",
          attendeeEmail: cust.user.email,
          pricePaid: tt.price,
          status: TicketStatus.VALID,
        },
      });
      return { booking, ticket };
    };

    const dataA = await mkBookingAndTicket("A", eventA, ttA);
    const dataB = await mkBookingAndTicket("B", eventB, ttB);

    await prisma.staffAssignment.create({
      data: {
        userId: scanner.user.id,
        organizerId: profileA.id,
        eventId: eventA.id,
        isActive: true,
      },
    });

    // =========================================================================
    // FINDING 1: ADMINISTRATIVE EVENT SUSPENSION ENFORCEMENT
    // =========================================================================
    console.log("[Finding 1] Administrative Event Suspension Enforcement");

    // Organizer cannot self-suspend an event
    const selfSuspendRes = await organizerEventStatusPatch(
      makeRequest(`/api/organizer/events/${eventA.id}/status`, {
        method: "PATCH",
        token: orgA.token,
        body: { status: "SUSPENDED" },
      }),
      { params: Promise.resolve({ id: eventA.id }) }
    );
    assert(
      selfSuspendRes.status === 403,
      "Organizer cannot mark an event SUSPENDED -> 403"
    );

    // Super Admin suspends Event A -> recorded in AuditLog
    const adminSuspendRes = await organizerEventStatusPatch(
      makeRequest(`/api/organizer/events/${eventA.id}/status`, {
        method: "PATCH",
        token: superAdmin.token,
        body: { status: "SUSPENDED" },
      }),
      { params: Promise.resolve({ id: eventA.id }) }
    );
    assert(
      adminSuspendRes.status === 200,
      "SUPER_ADMIN suspends Event A -> 200"
    );

    const suspendAudit = await prisma.auditLog.findFirst({
      where: {
        entityType: "Event",
        entityId: eventA.id,
        action: "EVENT_ADMIN_SUSPENDED",
      },
    });
    assert(
      Boolean(suspendAudit),
      "Administrative event suspension logged in AuditLog (EVENT_ADMIN_SUSPENDED)"
    );

    // Replay T-TAMP-01: Organizer cannot publish suspended event
    const orgPublishSuspended = await organizerEventStatusPatch(
      makeRequest(`/api/organizer/events/${eventA.id}/status`, {
        method: "PATCH",
        token: orgA.token,
        body: { status: "PUBLISHED" },
      }),
      { params: Promise.resolve({ id: eventA.id }) }
    );
    assert(
      orgPublishSuspended.status === 403 &&
        (await prisma.event.findUnique({ where: { id: eventA.id } }))?.status ===
          EventStatus.SUSPENDED,
      "[REPLAY T-TAMP-01] Organizer blocked from publishing suspended event -> 403, DB stays SUSPENDED"
    );

    // Organizer cannot change suspended event to DRAFT or ARCHIVED
    const orgDraftSuspended = await organizerEventStatusPatch(
      makeRequest(`/api/organizer/events/${eventA.id}/status`, {
        method: "PATCH",
        token: orgA.token,
        body: { status: "DRAFT" },
      }),
      { params: Promise.resolve({ id: eventA.id }) }
    );
    assert(
      orgDraftSuspended.status === 403,
      "Organizer blocked from moving suspended event to DRAFT -> 403"
    );

    // Organizer cannot bypass suspension via PATCH /api/organizer/events/[id]
    const orgEditSuspended = await organizerEventPatch(
      makeRequest(`/api/organizer/events/${eventA.id}`, {
        method: "PATCH",
        token: orgA.token,
        body: { title: "Bypassed Title", status: "PUBLISHED" },
      }),
      { params: Promise.resolve({ id: eventA.id }) }
    );
    assert(
      orgEditSuspended.status === 403 &&
        (await prisma.event.findUnique({ where: { id: eventA.id } }))?.title ===
          eventA.title,
      "Organizer blocked from editing or status-mutating suspended event via PATCH -> 403"
    );

    // Organizer cannot mutate ticket types on a suspended event
    const orgTicketUpsertSuspended = await organizerEventTicketsPost(
      makeRequest(`/api/organizer/events/${eventA.id}/tickets`, {
        method: "POST",
        token: orgA.token,
        body: {
          name: "Bypass Tier",
          price: 5000,
          currency: "NGN",
          totalCapacity: 20,
        },
      }),
      { params: Promise.resolve({ id: eventA.id }) }
    );
    assert(
      orgTicketUpsertSuspended.status === 403,
      "Organizer blocked from upserting ticket tier on suspended event -> 403"
    );

    const orgTicketDeleteSuspended = await organizerEventTicketDelete(
      makeRequest(`/api/organizer/events/${eventA.id}/tickets/${ttA.id}`, {
        method: "DELETE",
        token: orgA.token,
      }),
      { params: Promise.resolve({ id: eventA.id, ticketId: ttA.id }) }
    );
    assert(
      orgTicketDeleteSuspended.status === 403,
      "Organizer blocked from deleting ticket tier on suspended event -> 403"
    );

    // Super Admin reinstates Event A -> recorded in AuditLog
    const adminReinstateRes = await organizerEventStatusPatch(
      makeRequest(`/api/organizer/events/${eventA.id}/status`, {
        method: "PATCH",
        token: superAdmin.token,
        body: { status: "PUBLISHED" },
      }),
      { params: Promise.resolve({ id: eventA.id }) }
    );
    assert(
      adminReinstateRes.status === 200 &&
        (await prisma.event.findUnique({ where: { id: eventA.id } }))?.status ===
          EventStatus.PUBLISHED,
      "SUPER_ADMIN reinstates suspended Event A back to PUBLISHED -> 200"
    );

    const reinstateAudit = await prisma.auditLog.findFirst({
      where: {
        entityType: "Event",
        entityId: eventA.id,
        action: "EVENT_ADMIN_REINSTATED",
      },
    });
    assert(
      Boolean(reinstateAudit),
      "Administrative event reinstatement logged in AuditLog (EVENT_ADMIN_REINSTATED)"
    );

    // Normal organizer lifecycle still works for unaffected events
    const normalDraftRes = await organizerEventStatusPatch(
      makeRequest(`/api/organizer/events/${eventA.id}/status`, {
        method: "PATCH",
        token: orgA.token,
        body: { status: "DRAFT" },
      }),
      { params: Promise.resolve({ id: eventA.id }) }
    );
    const normalPubRes = await organizerEventStatusPatch(
      makeRequest(`/api/organizer/events/${eventA.id}/status`, {
        method: "PATCH",
        token: orgA.token,
        body: { status: "PUBLISHED" },
      }),
      { params: Promise.resolve({ id: eventA.id }) }
    );
    assert(
      normalDraftRes.status === 200 && normalPubRes.status === 200,
      "Normal organizer event lifecycle (PUBLISHED <-> DRAFT) still works"
    );

    // =========================================================================
    // FINDINGS 2 & 3: SUSPENDED ORGANIZER BOOKING, TICKET & SCANNER BLOCKING
    // =========================================================================
    console.log("\n[Findings 2 & 3] Suspended Organizer Booking, Ticket & Scanner Enforcement");

    // Active organizer CAN access own event booking & ticket, CANNOT access Org B's
    const activeOrgOwnBooking = await bookingByIdGet(
      makeRequest(`/api/bookings/${dataA.booking.id}`, { token: orgA.token }),
      { params: Promise.resolve({ id: dataA.booking.id }) }
    );
    assert(
      activeOrgOwnBooking.status === 200,
      "Active organizer can access booking for own event -> 200"
    );

    const activeOrgOwnTicket = await ticketByIdGet(
      makeRequest(`/api/tickets/${dataA.ticket.id}`, { token: orgA.token }),
      { params: Promise.resolve({ id: dataA.ticket.id }) }
    );
    assert(
      activeOrgOwnTicket.status === 200,
      "Active organizer can access ticket for own event -> 200"
    );

    const activeOrgForeignBooking = await bookingByIdGet(
      makeRequest(`/api/bookings/${dataB.booking.id}`, { token: orgA.token }),
      { params: Promise.resolve({ id: dataB.booking.id }) }
    );
    assert(
      activeOrgForeignBooking.status === 404,
      "Active organizer cannot access another organizer's booking -> 404 (uniform oracle protection)"
    );

    // Suspend Org A
    await prisma.organizerProfile.update({
      where: { id: profileA.id },
      data: {
        isSuspended: true,
        suspendedAt: new Date(),
        suspendedReason: "Security remediation test suspension",
      },
    });

    // Replay T-SUSP-06: Suspended organizer blocked from GET /api/bookings/[id]
    const suspBookingRes = await bookingByIdGet(
      makeRequest(`/api/bookings/${dataA.booking.id}`, { token: orgA.token }),
      { params: Promise.resolve({ id: dataA.booking.id }) }
    );
    const suspBookingJson = await suspBookingRes.json();
    assert(
      suspBookingRes.status === 403 &&
        suspBookingJson.error?.code === "ORGANIZER_SUSPENDED" &&
        !JSON.stringify(suspBookingJson).includes("Real Attendee PII"),
      "[REPLAY T-SUSP-06] Suspended organizer blocked from GET /api/bookings/[id] -> 403, zero PII leaked"
    );

    // Replay T-SUSP-07: Suspended organizer blocked from GET /api/tickets/[id]
    const suspTicketRes = await ticketByIdGet(
      makeRequest(`/api/tickets/${dataA.ticket.id}`, { token: orgA.token }),
      { params: Promise.resolve({ id: dataA.ticket.id }) }
    );
    const suspTicketJson = await suspTicketRes.json();
    assert(
      suspTicketRes.status === 403 &&
        suspTicketJson.error?.code === "ORGANIZER_SUSPENDED" &&
        !JSON.stringify(suspTicketJson).includes("qrPayload"),
      "[REPLAY T-SUSP-07] Suspended organizer blocked from GET /api/tickets/[id] -> 403, zero QR payload leaked"
    );

    // Customer STILL accesses own booking & ticket while organizer is suspended!
    const custBookingWhileSusp = await bookingByIdGet(
      makeRequest(`/api/bookings/${dataA.booking.id}`, { token: cust.token }),
      { params: Promise.resolve({ id: dataA.booking.id }) }
    );
    const custTicketWhileSusp = await ticketByIdGet(
      makeRequest(`/api/tickets/${dataA.ticket.id}`, { token: cust.token }),
      { params: Promise.resolve({ id: dataA.ticket.id }) }
    );
    assert(
      custBookingWhileSusp.status === 200 && custTicketWhileSusp.status === 200,
      "Customer retains access to own booking & ticket even when organizer is suspended"
    );

    // Replay T-SUSP-03: Suspended organizer blocked from GET /api/scanner/events
    const suspScanEventsRes = await scannerEventsGet(
      makeRequest("/api/scanner/events", { token: orgA.token })
    );
    assert(
      suspScanEventsRes.status === 403,
      "[REPLAY T-SUSP-03] Suspended organizer blocked from GET /api/scanner/events -> 403"
    );

    const suspScanLogsRes = await scannerEventScansGet(
      makeRequest(`/api/scanner/events/${eventA.id}/scans`, { token: orgA.token }),
      { params: Promise.resolve({ id: eventA.id }) }
    );
    assert(
      suspScanLogsRes.status === 403,
      "Suspended organizer blocked from GET /api/scanner/events/[id]/scans -> 403"
    );

    const suspCheckInRes = await scannerScanPost(
      makeRequest("/api/scanner/scan", {
        method: "POST",
        token: orgA.token,
        body: { eventId: eventA.id, ticketNumber: dataA.ticket.ticketNumber },
      })
    );
    assert(
      suspCheckInRes.status === 403,
      "Suspended organizer blocked from POST /api/scanner/scan -> 403"
    );

    // Active authorized STAFF_SCANNER retains scanner access
    const staffEventsRes = await scannerEventsGet(
      makeRequest("/api/scanner/events", { token: scanner.token })
    );
    const staffScansRes = await scannerEventScansGet(
      makeRequest(`/api/scanner/events/${eventA.id}/scans`, { token: scanner.token }),
      { params: Promise.resolve({ id: eventA.id }) }
    );
    const staffCheckInRes = await scannerScanPost(
      makeRequest("/api/scanner/scan", {
        method: "POST",
        token: scanner.token,
        body: { eventId: eventA.id, ticketNumber: dataA.ticket.ticketNumber },
      })
    );
    assert(
      staffEventsRes.status === 200 &&
        staffScansRes.status === 200 &&
        staffCheckInRes.status === 200,
      "Authorized STAFF_SCANNER retains access to events, scan summaries, and check-in"
    );

    // Reactivate Org A for remaining tests
    await prisma.organizerProfile.update({
      where: { id: profileA.id },
      data: { isSuspended: false, suspendedAt: null, suspendedReason: null },
    });

    // =========================================================================
    // FINDING 4: REGISTRATION ROLE TAMPERING
    // =========================================================================
    console.log("\n[Finding 4] Registration Role Tampering Protection");
    await resetAuthRateLimit("register", "127.0.0.1");

    // Replay T-ROLE-02: CUSTOMER + role=ORGANIZER must create CUSTOMER, NOT ORGANIZER
    const emailTamperOrg = `${runId}-tamper-org@sec1.jmbticket.test`;
    const regTamperOrg = await registerPost(
      makeRequest("/api/auth/register", {
        method: "POST",
        ip: "10.0.1.1",
        body: {
          firstName: "Tamper",
          lastName: "Org",
          email: emailTamperOrg,
          password: "Password123",
          passwordConfirmation: "Password123",
          accountType: "CUSTOMER",
          role: "ORGANIZER",
        },
      })
    );
    const userTamperOrg = await prisma.user.findUnique({
      where: { email: emailTamperOrg },
      include: { organizerProfile: true },
    });
    if (userTamperOrg) createdUserIds.push(userTamperOrg.id);
    assert(
      regTamperOrg.status === 201 &&
        userTamperOrg?.role === UserRole.CUSTOMER &&
        userTamperOrg.organizerProfile === null,
      "[REPLAY T-ROLE-02] accountType=CUSTOMER + role=ORGANIZER strictly creates CUSTOMER without OrganizerProfile"
    );

    // CUSTOMER + role=SUPER_ADMIN & role=ADMIN -> CUSTOMER
    for (const badRole of ["SUPER_ADMIN", "ADMIN"] as const) {
      const emailBad = `${runId}-bad-${badRole.toLowerCase()}@sec1.jmbticket.test`;
      const resBad = await registerPost(
        makeRequest("/api/auth/register", {
          method: "POST",
          ip: badRole === "ADMIN" ? "10.0.1.2" : "10.0.1.3",
          body: {
            firstName: "Bad",
            lastName: badRole,
            email: emailBad,
            password: "Password123",
            passwordConfirmation: "Password123",
            accountType: "CUSTOMER",
            role: badRole,
          },
        })
      );
      const uBad = await prisma.user.findUnique({ where: { email: emailBad } });
      if (uBad) createdUserIds.push(uBad.id);
      assert(
        resBad.status === 201 && uBad?.role === UserRole.CUSTOMER,
        `accountType=CUSTOMER + role=${badRole} strictly creates CUSTOMER`
      );
    }

    // Missing organizationName for organizer registration -> 422
    const emailMissingOrg = `${runId}-missing-org@sec1.jmbticket.test`;
    const resMissingOrg = await registerPost(
      makeRequest("/api/auth/register", {
        method: "POST",
        ip: "10.0.1.4",
        body: {
          firstName: "No",
          lastName: "OrgName",
          email: emailMissingOrg,
          password: "Password123",
          passwordConfirmation: "Password123",
          accountType: "ORGANIZER",
        },
      })
    );
    assert(
      resMissingOrg.status === 422 &&
        !(await prisma.user.findUnique({ where: { email: emailMissingOrg } })),
      "Organizer registration missing organizationName rejected -> 422, no user created"
    );

    // Valid organizer registration
    const emailValidOrg = `${runId}-valid-org@sec1.jmbticket.test`;
    const resValidOrg = await registerPost(
      makeRequest("/api/auth/register", {
        method: "POST",
        ip: "10.0.1.5",
        body: {
          firstName: "Valid",
          lastName: "Host",
          email: emailValidOrg,
          password: "Password123",
          passwordConfirmation: "Password123",
          accountType: "ORGANIZER",
          organizationName: `Legit Events ${runId}`,
        },
      })
    );
    const uValidOrg = await prisma.user.findUnique({
      where: { email: emailValidOrg },
      include: { organizerProfile: true },
    });
    if (uValidOrg) createdUserIds.push(uValidOrg.id);
    assert(
      resValidOrg.status === 201 &&
        uValidOrg?.role === UserRole.ORGANIZER &&
        Boolean(uValidOrg.organizerProfile),
      "Valid organizer registration creates ORGANIZER + OrganizerProfile -> 201"
    );

    // Valid customer registration
    const emailValidCust = `${runId}-valid-cust@sec1.jmbticket.test`;
    const resValidCust = await registerPost(
      makeRequest("/api/auth/register", {
        method: "POST",
        ip: "10.0.1.6",
        body: {
          firstName: "Valid",
          lastName: "Cust",
          email: emailValidCust,
          password: "Password123",
          passwordConfirmation: "Password123",
          accountType: "CUSTOMER",
        },
      })
    );
    const uValidCust = await prisma.user.findUnique({
      where: { email: emailValidCust },
      include: { organizerProfile: true },
    });
    if (uValidCust) createdUserIds.push(uValidCust.id);
    assert(
      resValidCust.status === 201 &&
        uValidCust?.role === UserRole.CUSTOMER &&
        uValidCust.organizerProfile === null,
      "Valid customer registration creates CUSTOMER -> 201"
    );

    // Super admin provisioning rejects wrong key
    let superAdminBlocked = false;
    try {
      await provisionSuperAdmin({
        email: `${runId}-fake-sa@sec1.jmbticket.test`,
        firstName: "Fake",
        lastName: "SA",
        password: "Password123",
        setupKey: "wrong-key-value-that-must-be-rejected",
      });
    } catch {
      superAdminBlocked = true;
    }
    assert(
      superAdminBlocked,
      "provisionSuperAdmin strictly rejects invalid setup key"
    );

    // =========================================================================
    // FINDING 5: BOOKING CREATION PERMISSION ENFORCEMENT
    // =========================================================================
    console.log("\n[Finding 5] Booking Permission Enforcement");

    // Replay T-TAMP-02: STAFF_SCANNER blocked from POST /api/bookings
    const bookingsBeforeStaff = await prisma.booking.count({
      where: { userId: scanner.user.id },
    });
    const staffBookingPost = await bookingsPost(
      makeRequest("/api/bookings", {
        method: "POST",
        token: scanner.token,
        body: {
          eventId: eventA.id,
          items: [{ ticketTypeId: ttA.id, quantity: 1 }],
        },
      })
    );
    const bookingsAfterStaff = await prisma.booking.count({
      where: { userId: scanner.user.id },
    });
    assert(
      staffBookingPost.status === 403 &&
        bookingsAfterStaff === bookingsBeforeStaff,
      "[REPLAY T-TAMP-02] STAFF_SCANNER blocked from POST /api/bookings -> 403, zero DB records created"
    );

    const staffBookingGet = await bookingsGet(
      makeRequest("/api/bookings", { token: scanner.token })
    );
    assert(
      staffBookingGet.status === 403,
      "STAFF_SCANNER blocked from GET /api/bookings -> 403"
    );

    // ORGANIZER blocked from POST /api/bookings (lacks bookings:create in ROLE_PERMISSIONS)
    const bookingsBeforeOrg = await prisma.booking.count({
      where: { userId: orgA.user.id },
    });
    const orgBookingPost = await bookingsPost(
      makeRequest("/api/bookings", {
        method: "POST",
        token: orgA.token,
        body: {
          eventId: eventA.id,
          items: [{ ticketTypeId: ttA.id, quantity: 1 }],
        },
      })
    );
    const bookingsAfterOrg = await prisma.booking.count({
      where: { userId: orgA.user.id },
    });
    assert(
      orgBookingPost.status === 403 && bookingsAfterOrg === bookingsBeforeOrg,
      "ORGANIZER blocked from POST /api/bookings -> 403, zero DB records created"
    );

    // Legitimate CUSTOMER can create a booking
    const custBookingPost = await bookingsPost(
      makeRequest("/api/bookings", {
        method: "POST",
        token: cust.token,
        body: {
          eventId: eventA.id,
          items: [{ ticketTypeId: ttA.id, quantity: 1 }],
        },
      })
    );
    const custBookingJson = await custBookingPost.json();
    assert(
      custBookingPost.status === 201 && Boolean(custBookingJson.data?.id),
      "CUSTOMER creates legitimate booking -> 201"
    );

    // =========================================================================
    // FINDING 6: STRICT MUTATION SCHEMAS REJECT PRIVILEGED FIELDS
    // =========================================================================
    console.log("\n[Finding 6] Strict Schema Rejection of Privileged Fields");

    const strictOrgProfile = await organizerProfilePost(
      makeRequest("/api/organizer/profile", {
        method: "POST",
        token: orgA.token,
        body: {
          organizationName: `Sec1 Org A ${runId}`,
          contactEmail: orgA.user.email,
          role: "SUPER_ADMIN",
          isVerified: true,
        },
      })
    );
    assert(
      strictOrgProfile.status === 422,
      "POST /api/organizer/profile rejects tampered role/isVerified -> 422"
    );

    const strictCreateEvent = await organizerEventsPost(
      makeRequest("/api/organizer/events", {
        method: "POST",
        token: orgA.token,
        body: {
          title: `Strict Test ${runId}`,
          startsAt: startsAt.toISOString(),
          endsAt: endsAt.toISOString(),
          currency: "NGN",
          organizerId: profileB.id,
        },
      })
    );
    assert(
      strictCreateEvent.status === 422,
      "POST /api/organizer/events rejects tampered organizerId -> 422"
    );

    const strictPatchEvent = await organizerEventPatch(
      makeRequest(`/api/organizer/events/${eventA.id}`, {
        method: "PATCH",
        token: orgA.token,
        body: {
          title: "Legit Title",
          organizerId: profileB.id,
        },
      }),
      { params: Promise.resolve({ id: eventA.id }) }
    );
    assert(
      strictPatchEvent.status === 422,
      "PATCH /api/organizer/events/[id] rejects tampered organizerId -> 422"
    );

    const strictPayAcct = await organizerPaymentAccountsPost(
      makeRequest("/api/organizer/payment-accounts", {
        method: "POST",
        token: orgA.token,
        body: {
          provider: "PAYSTACK",
          providerAccountId: `ACCT_STRICT_${runId}`,
          currency: "NGN",
          isVerified: true,
          isPayoutEligible: true,
        },
      })
    );
    assert(
      strictPayAcct.status === 410 || strictPayAcct.status === 422,
      "POST /api/organizer/payment-accounts rejects isVerified/isPayoutEligible (HTTP 410 retired)"
    );

    const strictBooking = await bookingsPost(
      makeRequest("/api/bookings", {
        method: "POST",
        token: cust.token,
        body: {
          eventId: eventA.id,
          items: [{ ticketTypeId: ttA.id, quantity: 1 }],
          userId: orgA.user.id,
          totalAmount: 0,
          status: "CONFIRMED",
        },
      })
    );
    assert(
      strictBooking.status === 422,
      "POST /api/bookings rejects tampered userId/totalAmount/status -> 422"
    );

    console.log(
      `\n🎉 ALL ${passedCount} SECURITY TEST 1 REMEDIATION ASSERTIONS PASSED!\n`
    );
  } finally {
    if (createdPaymentAccountIds.length > 0) {
      await prisma.paymentAccount.deleteMany({
        where: { id: { in: createdPaymentAccountIds } },
      });
    }
    if (createdEventIds.length > 0) {
      await prisma.ticketScan.deleteMany({
        where: { eventId: { in: createdEventIds } },
      });
      await prisma.individualTicket.deleteMany({
        where: { eventId: { in: createdEventIds } },
      });
      await prisma.payment.deleteMany({
        where: { booking: { eventId: { in: createdEventIds } } },
      });
      await prisma.bookingItem.deleteMany({
        where: { eventId: { in: createdEventIds } },
      });
      await prisma.booking.deleteMany({
        where: { eventId: { in: createdEventIds } },
      });
      await prisma.staffAssignment.deleteMany({
        where: { eventId: { in: createdEventIds } },
      });
      await prisma.auditLog.deleteMany({
        where: { entityType: "Event", entityId: { in: createdEventIds } },
      });
      await prisma.event.deleteMany({
        where: { id: { in: createdEventIds } },
      });
    }
    if (createdUserIds.length > 0) {
      await prisma.auditLog.deleteMany({
        where: { userId: { in: createdUserIds } },
      });
      await prisma.staffAssignment.deleteMany({
        where: { userId: { in: createdUserIds } },
      });
      await prisma.emailVerificationToken.deleteMany({
        where: { userId: { in: createdUserIds } },
      });
      await prisma.session.deleteMany({
        where: { userId: { in: createdUserIds } },
      });
      await prisma.organizerProfile.deleteMany({
        where: { userId: { in: createdUserIds } },
      });
      await prisma.user.deleteMany({
        where: { id: { in: createdUserIds } },
      });
    }
    await prisma.$disconnect();
    console.log("[CLEANUP] All Security Test 1 remediation test records removed.");
  }
}

runSecurityTest1RemediationSuite().catch((err) => {
  console.error("\n💥 Security remediation suite failed:", err);
  process.exit(1);
});
