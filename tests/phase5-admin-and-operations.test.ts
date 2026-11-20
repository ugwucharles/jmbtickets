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
import {
  clearAllPaymentGatewayAdapterOverrides,
  PaymentGatewayAdapter,
  setPaymentGatewayAdapterOverride,
} from "../src/lib/payments/payment-providers";
import {
  getServerSigningKeyPair,
  signTicketData,
} from "../src/lib/crypto/ticket-signer";
import { GET as adminDashboardGet } from "../src/app/api/admin/dashboard/route";
import { GET as adminAnalyticsGet } from "../src/app/api/admin/analytics/route";
import { GET as adminOrganizersGet } from "../src/app/api/admin/organizers/route";
import {
  GET as adminOrganizerDetailGet,
  PATCH as adminOrganizerDetailPatch,
} from "../src/app/api/admin/organizers/[id]/route";
import {
  GET as adminStaffGet,
  POST as adminStaffPost,
} from "../src/app/api/admin/staff/route";
import { DELETE as adminStaffDelete } from "../src/app/api/admin/staff/[id]/route";
import { GET as adminPaymentAccountsGet } from "../src/app/api/admin/payment-accounts/route";
import { PATCH as adminPaymentAccountPatch } from "../src/app/api/admin/payment-accounts/[id]/route";
import {
  GET as organizerStaffGet,
  POST as organizerStaffPost,
} from "../src/app/api/organizer/staff/route";
import { DELETE as organizerStaffDelete } from "../src/app/api/organizer/staff/[id]/route";
import {
  GET as organizerPaymentAccountsGet,
  POST as organizerPaymentAccountsPost,
} from "../src/app/api/organizer/payment-accounts/route";
import {
  DELETE as organizerPaymentAccountDelete,
  PATCH as organizerPaymentAccountPatch,
} from "../src/app/api/organizer/payment-accounts/[id]/route";
import { POST as organizerCreateEventPost } from "../src/app/api/organizer/events/route";
import { POST as scannerScanPost } from "../src/app/api/scanner/scan/route";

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

  return new NextRequest(`http://localhost:3000${path}`, {
    method: options.method || "GET",
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
}

async function runPhase5Tests() {
  console.log("\n=================================================================");
  console.log("  JMBTicket Phase 5: Super Admin & Organizer Operations Test Suite ");
  console.log("=================================================================\n");

  const prisma = new PrismaClient();
  const runId = Date.now().toString(36);
  const createdUserIds: string[] = [];
  const createdEventIds: string[] = [];
  const createdPaymentAccountIds: string[] = [];

  try {
    const pwHash = await hashPassword("Phase5Pass!123");

    // -------------------------------------------------------------------------
    // 1. Seed Users Across Every Role + Organizers + Events + Bookings + Tickets
    // -------------------------------------------------------------------------
    const superAdmin = await prisma.user.create({
      data: {
        email: `p5-superadmin-${runId}@jmbticket.test`,
        passwordHash: pwHash,
        firstName: "Super",
        lastName: "Admin",
        role: UserRole.SUPER_ADMIN,
        isActive: true,
      },
    });
    createdUserIds.push(superAdmin.id);

    const regularAdmin = await prisma.user.create({
      data: {
        email: `p5-admin-${runId}@jmbticket.test`,
        passwordHash: pwHash,
        firstName: "Regular",
        lastName: "Admin",
        role: UserRole.ADMIN,
        isActive: true,
      },
    });
    createdUserIds.push(regularAdmin.id);

    const orgOwnerA = await prisma.user.create({
      data: {
        email: `p5-orga-${runId}@jmbticket.test`,
        passwordHash: pwHash,
        firstName: "OrgA",
        lastName: "Owner",
        role: UserRole.ORGANIZER,
        isActive: true,
      },
    });
    createdUserIds.push(orgOwnerA.id);

    const orgProfileA = await prisma.organizerProfile.create({
      data: {
        userId: orgOwnerA.id,
        organizationName: `Phase5 Org Alpha ${runId}`,
        slug: `phase5-org-alpha-${runId}`,
        contactEmail: orgOwnerA.email,
        contactPhone: "+2348000000001",
      },
    });

    const orgOwnerB = await prisma.user.create({
      data: {
        email: `p5-orgb-${runId}@jmbticket.test`,
        passwordHash: pwHash,
        firstName: "OrgB",
        lastName: "Owner",
        role: UserRole.ORGANIZER,
        isActive: true,
      },
    });
    createdUserIds.push(orgOwnerB.id);

    const orgProfileB = await prisma.organizerProfile.create({
      data: {
        userId: orgOwnerB.id,
        organizationName: `Phase5 Org Beta ${runId}`,
        slug: `phase5-org-beta-${runId}`,
        contactEmail: orgOwnerB.email,
        contactPhone: "+2348000000002",
      },
    });

    const scannerUser = await prisma.user.create({
      data: {
        email: `p5-scanner-${runId}@jmbticket.test`,
        passwordHash: pwHash,
        firstName: "Gate",
        lastName: "Scanner",
        role: UserRole.STAFF_SCANNER,
        isActive: true,
      },
    });
    createdUserIds.push(scannerUser.id);

    const customerUser = await prisma.user.create({
      data: {
        email: `p5-customer-${runId}@jmbticket.test`,
        passwordHash: pwHash,
        firstName: "Ada",
        lastName: "Buyer",
        role: UserRole.CUSTOMER,
        isActive: true,
      },
    });
    createdUserIds.push(customerUser.id);

    const [
      superAdminSession,
      adminSession,
      orgASession,
      orgBSession,
      scannerSession,
      customerSession,
    ] = await Promise.all([
      createSession(superAdmin.id),
      createSession(regularAdmin.id),
      createSession(orgOwnerA.id),
      createSession(orgOwnerB.id),
      createSession(scannerUser.id),
      createSession(customerUser.id),
    ]);

    const startsAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    const endsAt = new Date(Date.now() + 8 * 24 * 60 * 60 * 1000);

    const eventA1 = await prisma.event.create({
      data: {
        organizerId: orgProfileA.id,
        title: `Lagos Live Summit ${runId}`,
        slug: `lagos-live-summit-${runId}`,
        category: "Conference",
        venue: "Landmark Centre",
        city: "Lagos",
        country: "Nigeria",
        startsAt,
        endsAt,
        status: EventStatus.PUBLISHED,
        currency: "NGN",
        ticketTypes: {
          create: {
            name: "Standard Pass",
            price: new Prisma.Decimal("15000.00"),
            currency: "NGN",
            totalCapacity: 100,
            availableCapacity: 98,
            minPerBooking: 1,
            maxPerBooking: 5,
            isActive: true,
          },
        },
      },
      include: { ticketTypes: true },
    });
    createdEventIds.push(eventA1.id);

    const eventA2Archived = await prisma.event.create({
      data: {
        organizerId: orgProfileA.id,
        title: `Archived Gala ${runId}`,
        slug: `archived-gala-${runId}`,
        category: "Gala",
        startsAt,
        endsAt,
        status: EventStatus.ARCHIVED,
        currency: "NGN",
      },
    });
    createdEventIds.push(eventA2Archived.id);

    const eventB1 = await prisma.event.create({
      data: {
        organizerId: orgProfileB.id,
        title: `Abuja Expo ${runId}`,
        slug: `abuja-expo-${runId}`,
        category: "Expo",
        startsAt,
        endsAt,
        status: EventStatus.PUBLISHED,
        currency: "NGN",
      },
    });
    createdEventIds.push(eventB1.id);

    const ticketTypeA1 = eventA1.ticketTypes[0];

    const bookingA1 = await prisma.booking.create({
      data: {
        bookingReference: `JMB-P5-${runId.toUpperCase()}`,
        userId: customerUser.id,
        eventId: eventA1.id,
        customerName: "Ada Buyer",
        customerEmail: customerUser.email,
        totalAmount: new Prisma.Decimal("30000.00"),
        currency: "NGN",
        status: BookingStatus.CONFIRMED,
        expectedTicketCount: 2,
        ticketsIssued: true,
        confirmedAt: new Date(),
        items: {
          create: {
            ticketTypeId: ticketTypeA1.id,
            eventId: eventA1.id,
            quantity: 2,
            unitPrice: new Prisma.Decimal("15000.00"),
            subtotal: new Prisma.Decimal("30000.00"),
            currency: "NGN",
          },
        },
        payments: {
          create: {
            amount: new Prisma.Decimal("30000.00"),
            currency: "NGN",
            provider: PaymentProvider.PAYSTACK,
            providerReference: `p5-pay-${runId}`,
            idempotencyKey: `p5-idem-${runId}`,
            status: PaymentStatus.COMPLETED,
            verifiedAt: new Date(),
          },
        },
      },
    });

    const keyPair = getServerSigningKeyPair();
    const ticketNumber1 = `JMB-TKT-${runId.toUpperCase()}-1`;
    const signature1 = signTicketData(
      {
        ticketNumber: ticketNumber1,
        eventId: eventA1.id,
        bookingId: bookingA1.id,
        ticketTypeId: ticketTypeA1.id,
        keyId: keyPair.keyId,
      },
      keyPair.privateKeyPem
    );
    const secureHash1 = crypto
      .createHash("sha256")
      .update(`${ticketNumber1}:${signature1}`)
      .digest("hex");

    const ticketNumber2 = `JMB-TKT-${runId.toUpperCase()}-2`;
    const signature2 = signTicketData(
      {
        ticketNumber: ticketNumber2,
        eventId: eventA1.id,
        bookingId: bookingA1.id,
        ticketTypeId: ticketTypeA1.id,
        keyId: keyPair.keyId,
      },
      keyPair.privateKeyPem
    );
    const secureHash2 = crypto
      .createHash("sha256")
      .update(`${ticketNumber2}:${signature2}`)
      .digest("hex");

    const ticket1 = await prisma.individualTicket.create({
      data: {
        id: `tkt1-${runId}`,
        ticketNumber: ticketNumber1,
        secureHash: secureHash1,
        signature: signature1,
        keyId: keyPair.keyId,
        bookingId: bookingA1.id,
        ticketTypeId: ticketTypeA1.id,
        eventId: eventA1.id,
        attendeeName: "Ada Buyer",
        attendeeEmail: customerUser.email,
        pricePaid: new Prisma.Decimal("15000.00"),
        status: TicketStatus.VALID,
      },
    });
    const ticket2 = await prisma.individualTicket.create({
      data: {
        id: `tkt2-${runId}`,
        ticketNumber: ticketNumber2,
        secureHash: secureHash2,
        signature: signature2,
        keyId: keyPair.keyId,
        bookingId: bookingA1.id,
        ticketTypeId: ticketTypeA1.id,
        eventId: eventA1.id,
        attendeeName: "Ada Guest",
        attendeeEmail: customerUser.email,
        pricePaid: new Prisma.Decimal("15000.00"),
        status: TicketStatus.USED,
        checkedInAt: new Date(),
      },
    });

    // -------------------------------------------------------------------------
    // 2. Authorization & Role Enforcement on All Super Admin Endpoints
    // -------------------------------------------------------------------------
    console.log("[Part 1] RBAC & Authorization Enforcement");

    const unauthDash = await adminDashboardGet(makeRequest("/api/admin/dashboard"));
    assert(unauthDash.status === 401, "Unauthenticated GET /api/admin/dashboard -> 401");

    for (const [label, token] of [
      ["CUSTOMER", customerSession.rawToken],
      ["STAFF_SCANNER", scannerSession.rawToken],
      ["ORGANIZER", orgASession.rawToken],
      ["ADMIN", adminSession.rawToken],
    ] as const) {
      const r1 = await adminDashboardGet(makeRequest("/api/admin/dashboard", { token }));
      assert(r1.status === 403, `${label} blocked from GET /api/admin/dashboard -> 403`);

      const r2 = await adminOrganizersGet(makeRequest("/api/admin/organizers", { token }));
      assert(r2.status === 403, `${label} blocked from GET /api/admin/organizers -> 403`);

      const r3 = await adminOrganizerDetailPatch(
        makeRequest(`/api/admin/organizers/${orgProfileA.id}`, {
          method: "PATCH",
          token,
          body: { action: "VERIFY" },
        }),
        { params: Promise.resolve({ id: orgProfileA.id }) }
      );
      assert(r3.status === 403, `${label} blocked from PATCH /api/admin/organizers/[id] -> 403`);

      const r4 = await adminStaffGet(makeRequest("/api/admin/staff", { token }));
      assert(r4.status === 403, `${label} blocked from GET /api/admin/staff -> 403`);

      const r5 = await adminAnalyticsGet(makeRequest("/api/admin/analytics", { token }));
      assert(r5.status === 403, `${label} blocked from GET /api/admin/analytics -> 403`);

      const r6 = await adminPaymentAccountsGet(
        makeRequest("/api/admin/payment-accounts", { token })
      );
      assert(
        r6.status === 403,
        `${label} blocked from GET /api/admin/payment-accounts -> 403`
      );
    }

    // -------------------------------------------------------------------------
    // 3. Super Admin Dashboard & Analytics Real DB Queries
    // -------------------------------------------------------------------------
    console.log("\n[Part 2] Super Admin Dashboard & Platform Analytics");

    const dashRes = await adminDashboardGet(
      makeRequest("/api/admin/dashboard", { token: superAdminSession.rawToken })
    );
    assert(dashRes.status === 200, "SUPER_ADMIN accesses GET /api/admin/dashboard -> 200");
    const dashJson = await dashRes.json();
    assert(dashJson.data.metrics.totalUsers >= 6, "Dashboard reflects real user count");
    assert(dashJson.data.metrics.totalOrganizers >= 2, "Dashboard reflects real organizer count");
    assert(
      dashJson.data.metrics.eventsByStatus.archived >= 1,
      "Dashboard tracks ARCHIVED events from PostgreSQL"
    );
    assert(
      dashJson.data.metrics.ticketsIssued >= 2 && dashJson.data.metrics.ticketsCheckedIn >= 1,
      "Dashboard tracks issued and checked-in tickets"
    );
    assert(
      dashJson.data.metrics.grossTransactionVolume >= 30000,
      "Dashboard sums real NGN gross transaction volume"
    );
    assert(
      dashJson.data.metrics.platformRevenueSupported === false,
      "Dashboard explicitly flags platformRevenueSupported = false"
    );

    const analyticsRes = await adminAnalyticsGet(
      makeRequest("/api/admin/analytics?range=30d", {
        token: superAdminSession.rawToken,
      })
    );
    assert(analyticsRes.status === 200, "SUPER_ADMIN accesses GET /api/admin/analytics -> 200");
    const analyticsJson = await analyticsRes.json();
    assert(
      analyticsJson.data.summary.platformRevenueSupported === false &&
        analyticsJson.data.summary.grossTransactionVolume >= 30000,
      "Analytics distinguishes gross transaction volume from platform revenue"
    );
    assert(
      Array.isArray(analyticsJson.data.dailySeries) &&
        analyticsJson.data.eventPerformance.some(
          (e: { eventId: string }) => e.eventId === eventA1.id
        ),
      "Analytics returns daily time series and event performance from real DB"
    );

    // -------------------------------------------------------------------------
    // 4. Organizer Management: Verify / Unverify / Suspend / Reactivate
    // -------------------------------------------------------------------------
    console.log("\n[Part 3] Organizer Governance (Verify / Suspend / Reactivate + AuditLog)");

    const listOrgsRes = await adminOrganizersGet(
      makeRequest(`/api/admin/organizers?search=${encodeURIComponent(runId)}`, {
        token: superAdminSession.rawToken,
      })
    );
    assert(listOrgsRes.status === 200, "SUPER_ADMIN searches organizers");
    const listOrgsJson = await listOrgsRes.json();
    assert(listOrgsJson.data.length === 2, "Organizer search matches both test organizers");

    const verifyRes = await adminOrganizerDetailPatch(
      makeRequest(`/api/admin/organizers/${orgProfileA.id}`, {
        method: "PATCH",
        token: superAdminSession.rawToken,
        body: { action: "VERIFY" },
      }),
      { params: Promise.resolve({ id: orgProfileA.id }) }
    );
    assert(verifyRes.status === 200 && (await verifyRes.json()).data.isVerified === true, "Verify organizer succeeds");

    const unverifyRes = await adminOrganizerDetailPatch(
      makeRequest(`/api/admin/organizers/${orgProfileA.id}`, {
        method: "PATCH",
        token: superAdminSession.rawToken,
        body: { action: "UNVERIFY" },
      }),
      { params: Promise.resolve({ id: orgProfileA.id }) }
    );
    assert(
      unverifyRes.status === 200 && (await unverifyRes.json()).data.isVerified === false,
      "Unverify organizer succeeds"
    );

    // Suspend without reason should fail validation
    const suspendMissingReason = await adminOrganizerDetailPatch(
      makeRequest(`/api/admin/organizers/${orgProfileA.id}`, {
        method: "PATCH",
        token: superAdminSession.rawToken,
        body: { action: "SUSPEND" },
      }),
      { params: Promise.resolve({ id: orgProfileA.id }) }
    );
    assert(suspendMissingReason.status === 422, "Suspending organizer without reason rejected -> 422");

    // Suspend with reason succeeds
    const suspendRes = await adminOrganizerDetailPatch(
      makeRequest(`/api/admin/organizers/${orgProfileA.id}`, {
        method: "PATCH",
        token: superAdminSession.rawToken,
        body: { action: "SUSPEND", reason: "Compliance review required" },
      }),
      { params: Promise.resolve({ id: orgProfileA.id }) }
    );
    const suspendJson = await suspendRes.json();
    assert(
      suspendRes.status === 200 && suspendJson.data.isSuspended === true,
      "Suspend organizer succeeds"
    );

    // Suspended organizer blocked from organizer operations
    const suspendedCreateEvent = await organizerCreateEventPost(
      makeRequest("/api/organizer/events", {
        method: "POST",
        token: orgASession.rawToken,
        body: {
          title: "Should Be Blocked Event",
          startsAt: startsAt.toISOString(),
          endsAt: endsAt.toISOString(),
          currency: "NGN",
        },
      })
    );
    assert(
      suspendedCreateEvent.status === 403,
      "Suspended organizer blocked from creating event -> 403"
    );

    const suspendedStaffGet = await organizerStaffGet(
      makeRequest("/api/organizer/staff", { token: orgASession.rawToken })
    );
    assert(
      suspendedStaffGet.status === 403,
      "Suspended organizer blocked from organizer staff operations -> 403"
    );

    const suspendedPayGet = await organizerPaymentAccountsGet(
      makeRequest("/api/organizer/payment-accounts", {
        token: orgASession.rawToken,
      })
    );
    assert(
      suspendedPayGet.status === 403,
      "Suspended organizer blocked from payment account operations -> 403"
    );

    // Existing booking & ticket records are untouched!
    const preservedBooking = await prisma.booking.findUnique({
      where: { id: bookingA1.id },
      include: { _count: { select: { tickets: true } } },
    });
    assert(
      Boolean(preservedBooking) && preservedBooking!._count.tickets === 2,
      "Existing bookings and tickets remain intact while organizer is suspended"
    );

    // Reactivate organizer restores operations
    const reactivateRes = await adminOrganizerDetailPatch(
      makeRequest(`/api/admin/organizers/${orgProfileA.id}`, {
        method: "PATCH",
        token: superAdminSession.rawToken,
        body: { action: "REACTIVATE" },
      }),
      { params: Promise.resolve({ id: orgProfileA.id }) }
    );
    assert(
      reactivateRes.status === 200 && (await reactivateRes.json()).data.isSuspended === false,
      "Reactivating organizer succeeds"
    );

    const detailRes = await adminOrganizerDetailGet(
      makeRequest(`/api/admin/organizers/${orgProfileA.id}`, {
        token: superAdminSession.rawToken,
      }),
      { params: Promise.resolve({ id: orgProfileA.id }) }
    );
    const detailJson = await detailRes.json();
    const auditActions = (detailJson.data.auditLogs as Array<{ action: string }>).map(
      (l) => l.action
    );
    assert(
      auditActions.includes("ORGANIZER_VERIFIED") &&
        auditActions.includes("ORGANIZER_UNVERIFIED") &&
        auditActions.includes("ORGANIZER_SUSPENDED") &&
        auditActions.includes("ORGANIZER_REACTIVATED"),
      "All organizer administrative mutations recorded in AuditLog"
    );

    // -------------------------------------------------------------------------
    // 5. Staff Management, Cross-Organizer Isolation & Scanner Scoping
    // -------------------------------------------------------------------------
    console.log("\n[Part 4] Staff Management, Cross-Organizer Isolation & Scanner Access");

    // Organizer A cannot assign staff to Organizer B's event
    const crossAssignAttempt = await organizerStaffPost(
      makeRequest("/api/organizer/staff", {
        method: "POST",
        token: orgASession.rawToken,
        body: {
          email: scannerUser.email,
          eventId: eventB1.id,
        },
      })
    );
    assert(
      crossAssignAttempt.status === 403,
      "Organizer A blocked from assigning staff to Organizer B event -> 403"
    );

    // Organizer A assigns scannerUser to eventA1
    const assignRes = await organizerStaffPost(
      makeRequest("/api/organizer/staff", {
        method: "POST",
        token: orgASession.rawToken,
        body: {
          email: scannerUser.email,
          eventId: eventA1.id,
        },
      })
    );
    const assignJson = await assignRes.json();
    assert(assignRes.status === 201, "Organizer A assigns scanner staff to own event -> 201");
    const assignmentId = assignJson.data.id as string;

    // Assigned scanner CAN scan eventA1 ticket1
    const validScanRes = await scannerScanPost(
      makeRequest("/api/scanner/scan", {
        method: "POST",
        token: scannerSession.rawToken,
        body: {
          eventId: eventA1.id,
          ticketNumber: ticket1.ticketNumber,
        },
      })
    );
    assert(
      validScanRes.status === 200,
      "Assigned STAFF_SCANNER successfully checks in ticket for assigned event"
    );

    // Assigned scanner CANNOT scan Organizer B's eventB1
    const unauthEventScanRes = await scannerScanPost(
      makeRequest("/api/scanner/scan", {
        method: "POST",
        token: scannerSession.rawToken,
        body: {
          eventId: eventB1.id,
          ticketNumber: ticket2.ticketNumber,
        },
      })
    );
    assert(
      unauthEventScanRes.status === 403,
      "STAFF_SCANNER blocked from scanning unassigned Organizer B event -> 403"
    );

    // Organizer B CANNOT remove Organizer A's staff assignment
    const crossDeleteAttempt = await organizerStaffDelete(
      makeRequest(`/api/organizer/staff/${assignmentId}`, {
        method: "DELETE",
        token: orgBSession.rawToken,
      }),
      { params: Promise.resolve({ id: assignmentId }) }
    );
    assert(
      crossDeleteAttempt.status === 403,
      "Organizer B blocked from deleting Organizer A staff assignment -> 403"
    );

    // Organizer A removes assignment -> scanner access revoked immediately
    const deleteAssignRes = await organizerStaffDelete(
      makeRequest(`/api/organizer/staff/${assignmentId}`, {
        method: "DELETE",
        token: orgASession.rawToken,
      }),
      { params: Promise.resolve({ id: assignmentId }) }
    );
    assert(deleteAssignRes.status === 200, "Organizer A removes own staff assignment -> 200");

    const postRemoveScan = await scannerScanPost(
      makeRequest("/api/scanner/scan", {
        method: "POST",
        token: scannerSession.rawToken,
        body: {
          eventId: eventA1.id,
          ticketNumber: ticket2.ticketNumber,
        },
      })
    );
    assert(
      postRemoveScan.status === 403,
      "Removed staff assignment immediately revokes scanner access -> 403"
    );

    // Super Admin can provision/assign scanner staff via /api/admin/staff and remove via /api/admin/staff/[id]
    const adminProvisionEmail = `p5-admin-staff-${runId}@jmbticket.test`;
    const adminAssignRes = await adminStaffPost(
      makeRequest("/api/admin/staff", {
        method: "POST",
        token: superAdminSession.rawToken,
        body: {
          organizerId: orgProfileB.id,
          eventId: eventB1.id,
          email: adminProvisionEmail,
          firstName: "Ngozi",
          lastName: "Staff",
          password: "StaffUser!123",
        },
      })
    );
    const adminAssignJson = await adminAssignRes.json();
    assert(adminAssignRes.status === 201, "SUPER_ADMIN provisions & assigns staff -> 201");
    createdUserIds.push(adminAssignJson.data.user.id);

    const adminDeleteAssignRes = await adminStaffDelete(
      makeRequest(`/api/admin/staff/${adminAssignJson.data.id}`, {
        method: "DELETE",
        token: superAdminSession.rawToken,
      }),
      { params: Promise.resolve({ id: adminAssignJson.data.id }) }
    );
    assert(adminDeleteAssignRes.status === 200, "SUPER_ADMIN removes staff assignment -> 200");

    // -------------------------------------------------------------------------
    // 6. Payment Account Management + Secret Safety + Provider Verification
    // -------------------------------------------------------------------------
    console.log("\n[Part 5] Payment Account Management & Ownership Isolation");

    const mockPaystackAdapter: PaymentGatewayAdapter = {
      provider: "PAYSTACK",
      async initializeTransaction() {
        throw new Error("Unused");
      },
      async verifyTransaction() {
        throw new Error("Unused");
      },
      async initiateRefund() {
        throw new Error("Unused");
      },
      async verifyRefund() {
        throw new Error("Unused");
      },
      verifyWebhookSignature() {
        return false;
      },
      parseWebhookEvent() {
        throw new Error("Unused");
      },
      async verifySubaccount(code: string) {
        return {
          provider: "PAYSTACK",
          providerAccountId: code,
          verified: true,
          businessName: `Verified Biz ${runId}`,
          bankName: "GTBank",
          accountNumberMasked: "******4321",
          active: true,
          message: "Subaccount verified via mock Paystack.",
        };
      },
    };
    setPaymentGatewayAdapterOverride("PAYSTACK", mockPaystackAdapter);

    // Organizer A creates first payment account (Paystack verified)
    const payCreate1 = await organizerPaymentAccountsPost(
      makeRequest("/api/organizer/payment-accounts", {
        method: "POST",
        token: orgASession.rawToken,
        body: {
          provider: "PAYSTACK",
          providerAccountId: `ACCT_P5_A1_${runId}`,
          currency: "NGN",
          verifyWithProvider: true,
        },
      })
    );
    const payJson1 = await payCreate1.json();
    assert(
      payCreate1.status === 201 &&
        payJson1.data.isVerified === true &&
        payJson1.data.isDefault === true &&
        payJson1.data.accountNumberLast4 === "4321",
      "Organizer A creates provider-verified Paystack account as initial default"
    );
    createdPaymentAccountIds.push(payJson1.data.id);

    // Ensure no secret credential keys leak in payload
    const serializedPay = JSON.stringify(payJson1.data);
    assert(
      !serializedPay.includes("sk_test_") &&
        !serializedPay.includes("sk_live_") &&
        !serializedPay.includes("FLWSECK"),
      "Payment account response contains zero secret keys"
    );

    // Organizer A creates second account (unverified Flutterwave) and switches default
    const payCreate2 = await organizerPaymentAccountsPost(
      makeRequest("/api/organizer/payment-accounts", {
        method: "POST",
        token: orgASession.rawToken,
        body: {
          provider: "PAYSTACK",
          providerAccountId: `ACCT_P5_A2_${runId}`,
          accountName: "Backup Paystack Account",
          bankName: "Zenith Bank",
          accountNumberLast4: "9876",
          currency: "NGN",
          isDefault: true,
        },
      })
    );
    const payJson2 = await payCreate2.json();
    assert(
      payCreate2.status === 201 &&
        payJson2.data.isDefault === true &&
        payJson2.data.isVerified === false,
      "Organizer A adds unverified second payment account and switches default"
    );
    createdPaymentAccountIds.push(payJson2.data.id);

    const refetchedPay1 = await prisma.paymentAccount.findUnique({
      where: { id: payJson1.data.id },
    });
    assert(
      refetchedPay1?.isDefault === false,
      "Previous default payment account automatically unset atomically"
    );

    // Organizer B CANNOT access/patch/delete Organizer A's payment account
    const orgBPatchOrgA = await organizerPaymentAccountPatch(
      makeRequest(`/api/organizer/payment-accounts/${payJson1.data.id}`, {
        method: "PATCH",
        token: orgBSession.rawToken,
        body: { isDefault: true },
      }),
      { params: Promise.resolve({ id: payJson1.data.id }) }
    );
    assert(
      orgBPatchOrgA.status === 403,
      "Organizer B blocked from modifying Organizer A payment account -> 403"
    );

    const orgBDeleteOrgA = await organizerPaymentAccountDelete(
      makeRequest(`/api/organizer/payment-accounts/${payJson1.data.id}`, {
        method: "DELETE",
        token: orgBSession.rawToken,
      }),
      { params: Promise.resolve({ id: payJson1.data.id }) }
    );
    assert(
      orgBDeleteOrgA.status === 403,
      "Organizer B blocked from deleting Organizer A payment account -> 403"
    );

    // Super Admin approves payout eligibility on payJson2 & logs AuditLog
    const adminApprovePay = await adminPaymentAccountPatch(
      makeRequest(`/api/admin/payment-accounts/${payJson2.data.id}`, {
        method: "PATCH",
        token: superAdminSession.rawToken,
        body: {
          isVerified: true,
          isPayoutEligible: true,
          reason: "Manual KYB check passed",
        },
      }),
      { params: Promise.resolve({ id: payJson2.data.id }) }
    );
    const adminApproveJson = await adminApprovePay.json();
    assert(
      adminApprovePay.status === 200 &&
        adminApproveJson.data.isVerified === true &&
        adminApproveJson.data.isPayoutEligible === true,
      "SUPER_ADMIN approves payment account verification and payout eligibility"
    );

    // Phase 6A lock: verified Paystack subaccount cannot be deleted directly -> 409
    const removeVerifiedPay2 = await organizerPaymentAccountDelete(
      makeRequest(`/api/organizer/payment-accounts/${payJson2.data.id}`, {
        method: "DELETE",
        token: orgASession.rawToken,
      }),
      { params: Promise.resolve({ id: payJson2.data.id }) }
    );
    assert(
      removeVerifiedPay2.status === 409,
      "Verified Paystack subaccount cannot be deleted directly -> 409"
    );

    // Unverify account 2 via SUPER_ADMIN, then Organizer A removes unused account 2 -> account 1 becomes fallback default
    await adminPaymentAccountPatch(
      makeRequest(`/api/admin/payment-accounts/${payJson2.data.id}`, {
        method: "PATCH",
        token: superAdminSession.rawToken,
        body: {
          isVerified: false,
          isPayoutEligible: false,
          reason: "Reverting verification before removal",
        },
      }),
      { params: Promise.resolve({ id: payJson2.data.id }) }
    );
    const removePay2 = await organizerPaymentAccountDelete(
      makeRequest(`/api/organizer/payment-accounts/${payJson2.data.id}`, {
        method: "DELETE",
        token: orgASession.rawToken,
      }),
      { params: Promise.resolve({ id: payJson2.data.id }) }
    );
    assert(removePay2.status === 200, "Organizer A deletes unused unverified payment account -> 200");

    const fallbackPay1 = await prisma.paymentAccount.findUnique({
      where: { id: payJson1.data.id },
    });
    assert(
      fallbackPay1?.isDefault === true,
      "Remaining account promoted back to default on removal of previous default"
    );

    console.log(
      `\n🎉 ALL ${passedCount} PHASE 5 ASSERTIONS PASSED SUCCESSFULLY!\n`
    );
  } finally {
    clearAllPaymentGatewayAdapterOverrides();

    // Clean up test data cleanly in FK-safe order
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
  }
}

runPhase5Tests().catch((err) => {
  console.error("\n💥 Phase 5 test suite failed:", err);
  process.exit(1);
});
