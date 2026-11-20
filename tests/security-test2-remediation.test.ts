import crypto from "crypto";
import { NextRequest } from "next/server";
import {
  BookingStatus,
  EventStatus,
  Prisma,
  PrismaClient,
  TicketStatus,
  UserRole,
} from "@prisma/client";
import { hashPassword } from "../src/lib/auth/password";
import { createSession } from "../src/lib/auth/session";
import { generateRandomToken, hashToken } from "../src/lib/auth/token";
import {
  clearInMemoryRateLimits,
  rateLimitAuth,
  resetAuthRateLimit,
} from "../src/lib/auth/rate-limiter";
import { getClientIp } from "../src/lib/auth/client-ip";
import { handleApiError } from "../src/lib/api/error-handler";
import {
  mockEmailProvider,
  retryBookingTicketEmail,
} from "../src/lib/email/email-service";
import {
  getServerSigningKeyPair,
  signTicketData,
} from "../src/lib/crypto/ticket-signer";
import { buildTicketQrPayload } from "../src/lib/tickets/ticket-issuance-service";
import { POST as loginPost } from "../src/app/api/auth/login/route";
import {
  GET as verifyEmailGet,
  POST as verifyEmailPost,
} from "../src/app/api/auth/verify-email/route";
import { POST as scannerScanPost } from "../src/app/api/scanner/scan/route";
import { POST as retryEmailPost } from "../src/app/api/bookings/[id]/retry-email/route";
import {
  GET as bookingByIdGet,
  DELETE as bookingByIdDelete,
} from "../src/app/api/bookings/[id]/route";
import { GET as ticketByIdGet } from "../src/app/api/tickets/[id]/route";
import { POST as bannerUploadPost } from "../src/app/api/organizer/events/banner/route";
import { POST as organizerPaymentAccountsPost } from "../src/app/api/organizer/payment-accounts/route";
import { PATCH as organizerEventPatch } from "../src/app/api/organizer/events/[id]/route";
import { POST as bookingsPost } from "../src/app/api/bookings/route";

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

function makeJsonRequest(
  path: string,
  options: {
    method?: string;
    token?: string;
    body?: unknown;
    rawBody?: string;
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
  if (options.body !== undefined || options.rawBody !== undefined) {
    headers["content-type"] = "application/json";
  }
  if (options.ip) {
    headers["x-forwarded-for"] = options.ip;
  }

  return new NextRequest(`http://localhost:3000${path}`, {
    method: options.method || "GET",
    headers,
    body:
      options.rawBody !== undefined
        ? options.rawBody
        : options.body !== undefined
        ? JSON.stringify(options.body)
        : undefined,
  });
}

// Valid 1x1 transparent PNG bytes (magic bytes + minimal IHDR/IDAT/IEND)
const MINIMAL_PNG_BYTES = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64"
);

function makeBannerUploadRequest(token: string, ip = "10.88.4.1"): NextRequest {
  const form = new FormData();
  const file = new File([MINIMAL_PNG_BYTES], "banner.png", {
    type: "image/png",
  });
  form.append("file", file);

  return new NextRequest("http://localhost:3000/api/organizer/events/banner", {
    method: "POST",
    headers: {
      origin: "http://localhost:3000",
      host: "localhost:3000",
      authorization: `Bearer ${token}`,
      "x-forwarded-for": ip,
    },
    body: form,
  });
}

async function run() {
  console.log("=================================================================");
  console.log("  JMBTicket — Security Audit Test 2 Remediation Regression Suite");
  console.log("=================================================================\n");

  const prisma = new PrismaClient();
  // Ensure deterministic in-memory rate limiter even after Prisma loads .env
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;
  const runId = `sec2_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
  const validPassword = "Sec2Password123!";
  const passwordHash = await hashPassword(validPassword);

  const createdUserIds: string[] = [];
  const createdOrganizerIds: string[] = [];
  const createdEventIds: string[] = [];
  const createdBookingIds: string[] = [];
  const createdPaymentAccountIds: string[] = [];

  try {
    clearInMemoryRateLimits();

    // =========================================================================
    // SETUP ISOLATED TEST FIXTURES IN SUPABASE DEV DB
    // =========================================================================
    const orgAUser = await prisma.user.create({
      data: {
        email: `${runId}_orga@example.com`,
        firstName: "Org",
        lastName: "Alpha",
        passwordHash,
        role: UserRole.ORGANIZER,
        isActive: true,
        emailVerified: new Date(),
      },
    });
    createdUserIds.push(orgAUser.id);

    const orgAProfile = await prisma.organizerProfile.create({
      data: {
        userId: orgAUser.id,
        organizationName: `Org Alpha ${runId}`,
        slug: `org-alpha-${runId}`,
        contactEmail: orgAUser.email,
        isVerified: true,
        isSuspended: false,
      },
    });
    createdOrganizerIds.push(orgAProfile.id);

    const orgBUser = await prisma.user.create({
      data: {
        email: `${runId}_orgb@example.com`,
        firstName: "Org",
        lastName: "Beta",
        passwordHash,
        role: UserRole.ORGANIZER,
        isActive: true,
        emailVerified: new Date(),
      },
    });
    createdUserIds.push(orgBUser.id);

    const orgBProfile = await prisma.organizerProfile.create({
      data: {
        userId: orgBUser.id,
        organizationName: `Org Beta ${runId}`,
        slug: `org-beta-${runId}`,
        contactEmail: orgBUser.email,
        isVerified: true,
        isSuspended: false,
      },
    });
    createdOrganizerIds.push(orgBProfile.id);

    const customer1 = await prisma.user.create({
      data: {
        email: `${runId}_cust1@example.com`,
        firstName: "Cust",
        lastName: "One",
        passwordHash,
        role: UserRole.CUSTOMER,
        isActive: true,
        emailVerified: new Date(),
      },
    });
    createdUserIds.push(customer1.id);

    const customer2 = await prisma.user.create({
      data: {
        email: `${runId}_cust2@example.com`,
        firstName: "Cust",
        lastName: "Two",
        passwordHash,
        role: UserRole.CUSTOMER,
        isActive: true,
        emailVerified: new Date(),
      },
    });
    createdUserIds.push(customer2.id);

    const staffAssigned = await prisma.user.create({
      data: {
        email: `${runId}_staff1@example.com`,
        firstName: "Staff",
        lastName: "Assigned",
        passwordHash,
        role: UserRole.STAFF_SCANNER,
        isActive: true,
        emailVerified: new Date(),
      },
    });
    createdUserIds.push(staffAssigned.id);

    const staffUnassigned = await prisma.user.create({
      data: {
        email: `${runId}_staff2@example.com`,
        firstName: "Staff",
        lastName: "Unassigned",
        passwordHash,
        role: UserRole.STAFF_SCANNER,
        isActive: true,
        emailVerified: new Date(),
      },
    });
    createdUserIds.push(staffUnassigned.id);

    const adminUser = await prisma.user.create({
      data: {
        email: `${runId}_admin@example.com`,
        firstName: "Admin",
        lastName: "User",
        passwordHash,
        role: UserRole.ADMIN,
        isActive: true,
        emailVerified: new Date(),
      },
    });
    createdUserIds.push(adminUser.id);

    const sessOrgA = await createSession(orgAUser.id);
    const sessOrgB = await createSession(orgBUser.id);
    const sessCust1 = await createSession(customer1.id);
    const sessCust2 = await createSession(customer2.id);
    const sessStaffAssigned = await createSession(staffAssigned.id);
    const sessStaffUnassigned = await createSession(staffUnassigned.id);
    const sessAdmin = await createSession(adminUser.id);

    const startsAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    const endsAt = new Date(startsAt.getTime() + 4 * 60 * 60 * 1000);

    const eventA = await prisma.event.create({
      data: {
        organizerId: orgAProfile.id,
        title: `Event Alpha ${runId}`,
        slug: `event-alpha-${runId}`,
        description: "Test event for Security Audit Test 2 remediation.",
        category: "Music",
        venue: "Main Hall",
        city: "Lagos",
        country: "Nigeria",
        startsAt,
        endsAt,
        status: EventStatus.PUBLISHED,
        currency: "NGN",
      },
    });
    createdEventIds.push(eventA.id);

    const tierA = await prisma.ticketType.create({
      data: {
        eventId: eventA.id,
        name: "General Admission",
        price: new Prisma.Decimal("5000.00"),
        currency: "NGN",
        totalCapacity: 100,
        availableCapacity: 79,
        minPerBooking: 1,
        maxPerBooking: 10,
        isActive: true,
      },
    });

    const eventB = await prisma.event.create({
      data: {
        organizerId: orgBProfile.id,
        title: `Event Beta ${runId}`,
        slug: `event-beta-${runId}`,
        description: "Second organizer event.",
        category: "Tech",
        venue: "Beta Arena",
        city: "Abuja",
        country: "Nigeria",
        startsAt,
        endsAt,
        status: EventStatus.PUBLISHED,
        currency: "NGN",
      },
    });
    createdEventIds.push(eventB.id);

    const staffAssignment = await prisma.staffAssignment.create({
      data: {
        eventId: eventA.id,
        organizerId: orgAProfile.id,
        userId: staffAssigned.id,
        isActive: true,
      },
    });

    // Confirmed booking + 21 tickets for high-throughput scanner & oracle tests
    const booking1 = await prisma.booking.create({
      data: {
        bookingReference: `JMB-${runId.toUpperCase()}-001`,
        userId: customer1.id,
        eventId: eventA.id,
        status: BookingStatus.CONFIRMED,
        totalAmount: new Prisma.Decimal("105000.00"),
        currency: "NGN",
        customerName: "Cust One",
        customerEmail: customer1.email,
        expectedTicketCount: 21,
        ticketsIssued: true,
        confirmedAt: new Date(),
      },
    });
    createdBookingIds.push(booking1.id);

    const keyPair = getServerSigningKeyPair();
    const ticketsForEventA: Array<{
      id: string;
      ticketNumber: string;
      qrPayload: string;
    }> = [];

    for (let i = 0; i < 21; i++) {
      const ticketNumber = `TKT-${runId.toUpperCase()}-${String(i + 1).padStart(3, "0")}`;
      const sig = signTicketData(
        {
          ticketNumber,
          eventId: eventA.id,
          bookingId: booking1.id,
          ticketTypeId: tierA.id,
          keyId: keyPair.keyId,
        },
        keyPair.privateKeyPem
      );
      const createdTicket = await prisma.individualTicket.create({
        data: {
          bookingId: booking1.id,
          eventId: eventA.id,
          ticketTypeId: tierA.id,
          ticketNumber,
          secureHash: crypto
            .createHash("sha256")
            .update(`${ticketNumber}:${sig}`)
            .digest("hex"),
          signature: sig,
          keyId: keyPair.keyId,
          status: TicketStatus.VALID,
          attendeeName: `Attendee ${i + 1}`,
          attendeeEmail: customer1.email,
          pricePaid: new Prisma.Decimal("5000.00"),
        },
      });
      ticketsForEventA.push({
        id: createdTicket.id,
        ticketNumber,
        qrPayload: buildTicketQrPayload(createdTicket),
      });
    }

    // =========================================================================
    // FINDING 1 (T2-M-01): LOGIN PASSWORD-SPRAYING RATE-LIMIT BYPASS
    // =========================================================================
    console.log("[Finding 1 — T2-M-01] Login IP-Wide & Account Rate Limiting");

    // 1.1 Legitimate users behind shared IP do NOT consume the IP-wide failure budget
    const sharedNatIp = "10.88.1.10";
    let natSuccessCount = 0;
    for (let i = 0; i < 28; i++) {
      const res = await loginPost(
        makeJsonRequest("/api/auth/login", {
          method: "POST",
          ip: sharedNatIp,
          body: { email: customer1.email, password: validPassword },
        })
      );
      if (res.status === 200) natSuccessCount++;
    }
    assert(
      natSuccessCount === 28,
      "28 legitimate logins behind shared NAT IP succeed without triggering IP-wide failure lockout"
    );

    // 1.2 Password spraying across 26 distinct emails from one IP -> 26th throttled with 429 + Retry-After
    const sprayIp = "10.88.1.20";
    const sprayStatuses: number[] = [];
    for (let i = 0; i < 25; i++) {
      const res = await loginPost(
        makeJsonRequest("/api/auth/login", {
          method: "POST",
          ip: sprayIp,
          body: {
            email: `${runId}_spray_${i}@example.com`,
            password: "WrongPassword123!",
          },
        })
      );
      sprayStatuses.push(res.status);
    }
    assert(
      sprayStatuses.every((s) => s === 401),
      "First 25 distinct-email failed logins from single IP return 401"
    );

    const spray26 = await loginPost(
      makeJsonRequest("/api/auth/login", {
        method: "POST",
        ip: sprayIp,
        body: {
          email: `${runId}_spray_26_brandnew@example.com`,
          password: "WrongPassword123!",
        },
      })
    );
    const sprayRetryAfter = Number(spray26.headers.get("retry-after"));
    assert(
      spray26.status === 429 && Number.isFinite(sprayRetryAfter) && sprayRetryAfter > 0,
      "[REPLAY T2-RATE-01] 26th distinct-email login from same IP blocked with HTTP 429 + Retry-After"
    );

    // 1.3 Requests from a different IP still succeed
    const otherIpRes = await loginPost(
      makeJsonRequest("/api/auth/login", {
        method: "POST",
        ip: "10.88.1.21",
        body: { email: customer1.email, password: validPassword },
      })
    );
    assert(
      otherIpRes.status === 200,
      "Legitimate login from a different IP succeeds while spraying IP is throttled"
    );

    // 1.4 Repeated incorrect passwords against one account -> 6th blocked by per-account limit (5/5m)
    const bruteIp = "10.88.1.30";
    for (let i = 0; i < 5; i++) {
      const r = await loginPost(
        makeJsonRequest("/api/auth/login", {
          method: "POST",
          ip: bruteIp,
          body: { email: customer2.email, password: "WrongPassword123!" },
        })
      );
      assert(r.status === 401, `Account brute-force attempt #${i + 1} returns 401`);
    }
    const brute6 = await loginPost(
      makeJsonRequest("/api/auth/login", {
        method: "POST",
        ip: bruteIp,
        body: { email: customer2.email, password: "WrongPassword123!" },
      })
    );
    assert(
      brute6.status === 429 && Number(brute6.headers.get("retry-after")) > 0,
      "6th failed attempt on same account returns 429 + Retry-After"
    );

    // 1.5 Verify no account lockout or privilege mutation occurred
    const cust2Db = await prisma.user.findUnique({ where: { id: customer2.id } });
    assert(
      cust2Db?.isActive === true && cust2Db?.role === UserRole.CUSTOMER,
      "Rate-limited account remains active with unchanged CUSTOMER role"
    );

    // 1.6 Production fail-closed when Upstash Redis is unavailable
    const prevNodeEnv = process.env.NODE_ENV;
    try {
      (process.env as Record<string, string | undefined>).NODE_ENV = "production";
      const failClosedRes = await loginPost(
        makeJsonRequest("/api/auth/login", {
          method: "POST",
          ip: "10.88.1.99",
          body: { email: customer1.email, password: validPassword },
        })
      );
      assert(
        failClosedRes.status === 429 && failClosedRes.headers.get("retry-after") === "60",
        "Production login rate limiter fails closed (429 + Retry-After: 60) when Redis is unconfigured"
      );
    } finally {
      (process.env as Record<string, string | undefined>).NODE_ENV = prevNodeEnv;
    }

    // 1.7 Defense-in-depth: strict loginSchema rejects extra privileged fields
    const strictLoginRes = await loginPost(
      makeJsonRequest("/api/auth/login", {
        method: "POST",
        ip: "10.88.1.40",
        body: {
          email: customer1.email,
          password: validPassword,
          role: "SUPER_ADMIN",
          bypassRateLimit: true,
        },
      })
    );
    assert(
      strictLoginRes.status === 422,
      "Strict loginSchema rejects unexpected privileged fields with HTTP 422"
    );

    // 1.8 Concurrency TOCTOU defense: 35 simultaneous distinct-email failed logins from one IP
    // must be hard-capped at 25 (zero bypass through parallel pre-checks)
    const concurrentSprayIp = "10.88.1.55";
    const concurrentSprayResponses = await Promise.all(
      Array.from({ length: 35 }, (_, idx) =>
        loginPost(
          makeJsonRequest("/api/auth/login", {
            method: "POST",
            ip: concurrentSprayIp,
            body: {
              email: `${runId}_conc_spray_${idx}@example.com`,
              password: "WrongPassword123!",
            },
          })
        )
      )
    );
    const conc401Count = concurrentSprayResponses.filter((r) => r.status === 401).length;
    const conc429Responses = concurrentSprayResponses.filter((r) => r.status === 429);
    assert(
      conc401Count === 25 &&
        conc429Responses.length === 10 &&
        conc429Responses.every((r) => Number(r.headers.get("retry-after")) > 0),
      `Concurrent login IP spray (35 simultaneous requests) strictly capped: 25 x 401, 10 x 429 + Retry-After (got ${conc401Count} x 401, ${conc429Responses.length} x 429)`
    );

    // =========================================================================
    // FINDING 2 (T2-M-02): SCANNER RATE LIMITING
    // =========================================================================
    console.log("\n[Finding 2 — T2-M-02] Scanner Rate Limiting & High-Throughput Check-In");
    clearInMemoryRateLimits();

    // 2.1 Legitimate rapid successful scans (20 distinct valid tickets) all succeed
    // and do NOT trip the 15-request failed-lookup limit
    let rapidSuccessCount = 0;
    for (let i = 0; i < 20; i++) {
      const res = await scannerScanPost(
        makeJsonRequest("/api/scanner/scan", {
          method: "POST",
          token: sessStaffAssigned.rawToken,
          body: {
            eventId: eventA.id,
            qrPayload: ticketsForEventA[i].qrPayload,
          },
        })
      );
      if (res.status === 200) rapidSuccessCount++;
    }
    assert(
      rapidSuccessCount === 20,
      "20 rapid legitimate QR scans succeed without triggering failed-lookup rate limit"
    );

    // 2.2 Duplicate check-in protection remains intact (409)
    const dupScanRes = await scannerScanPost(
      makeJsonRequest("/api/scanner/scan", {
        method: "POST",
        token: sessStaffAssigned.rawToken,
        body: {
          eventId: eventA.id,
          qrPayload: ticketsForEventA[0].qrPayload,
        },
      })
    );
    assert(
      dupScanRes.status === 409,
      "Duplicate ticket check-in remains rejected with HTTP 409"
    );

    // 2.3 Rapid invalid ticketNumber enumeration throttled after 15 failed lookups
    const invalidScanStatuses: number[] = [];
    for (let i = 0; i < 15; i++) {
      const res = await scannerScanPost(
        makeJsonRequest("/api/scanner/scan", {
          method: "POST",
          token: sessStaffAssigned.rawToken,
          body: {
            eventId: eventA.id,
            ticketNumber: `TKT-FAKE-${runId}-${i}`,
          },
        })
      );
      invalidScanStatuses.push(res.status);
    }
    assert(
      invalidScanStatuses.every((s) => s === 404),
      "First 15 invalid manual ticket-number lookups return 404"
    );

    const scansBeforeThrottle = await prisma.ticketScan.count({
      where: { eventId: eventA.id },
    });
    const invalid16 = await scannerScanPost(
      makeJsonRequest("/api/scanner/scan", {
        method: "POST",
        token: sessStaffAssigned.rawToken,
        body: {
          eventId: eventA.id,
          ticketNumber: ticketsForEventA[20].ticketNumber, // even a valid ticket is blocked once throttled
        },
      })
    );
    const scansAfterThrottle = await prisma.ticketScan.count({
      where: { eventId: eventA.id },
    });
    const ticket21Db = await prisma.individualTicket.findUnique({
      where: { id: ticketsForEventA[20].id },
    });
    assert(
      invalid16.status === 429 &&
        Number(invalid16.headers.get("retry-after")) > 0 &&
        scansAfterThrottle === scansBeforeThrottle &&
        ticket21Db?.status === TicketStatus.VALID,
      "[REPLAY T2-RATE-02] 16th lookup blocked with HTTP 429 + Retry-After and creates zero check-ins"
    );

    // 2.4 General scan rate limit (120/min) throttles excess requests for an active scanner
    await resetAuthRateLimit("scanner-failed-lookup", staffAssigned.id);
    await resetAuthRateLimit("scanner-scan", staffAssigned.id);
    // Pre-fill 119 scans within the current 60s window so remote DB latency doesn't outlast the 60s window
    for (let i = 0; i < 119; i++) {
      const r = await rateLimitAuth("scanner-scan", staffAssigned.id);
      if (!r.success) throw new Error(`Expected scan #${i + 1} to be allowed`);
    }
    const scan120 = await scannerScanPost(
      makeJsonRequest("/api/scanner/scan", {
        method: "POST",
        token: sessStaffAssigned.rawToken,
        body: {
          eventId: eventA.id,
          qrPayload: ticketsForEventA[0].qrPayload, // already USED -> 409 (allowed through rate limit)
        },
      })
    );
    const scan121 = await scannerScanPost(
      makeJsonRequest("/api/scanner/scan", {
        method: "POST",
        token: sessStaffAssigned.rawToken,
        body: {
          eventId: eventA.id,
          qrPayload: ticketsForEventA[0].qrPayload,
        },
      })
    );
    assert(
      scan120.status === 409 &&
        scan121.status === 429 &&
        Number(scan121.headers.get("retry-after")) > 0,
      "General scanner-scan rate limit allows 120th request and throttles 121st request/min with HTTP 429 + Retry-After"
    );

    // 2.4b Concurrency TOCTOU defense: 25 simultaneous invalid manual ticketNumber lookups
    // must be hard-capped at 15 (zero bypass through parallel pre-checks)
    await resetAuthRateLimit("scanner-failed-lookup", staffAssigned.id);
    await resetAuthRateLimit("scanner-scan", staffAssigned.id);
    const scansBeforeConcManual = await prisma.ticketScan.count({
      where: { eventId: eventA.id },
    });
    const concurrentManualResponses = await Promise.all(
      Array.from({ length: 25 }, (_, idx) =>
        scannerScanPost(
          makeJsonRequest("/api/scanner/scan", {
            method: "POST",
            token: sessStaffAssigned.rawToken,
            body: {
              eventId: eventA.id,
              ticketNumber: `TKT-CONC-FAKE-${runId}-${idx}`,
            },
          })
        )
      )
    );
    const concManual404 = concurrentManualResponses.filter((r) => r.status === 404).length;
    const concManual429 = concurrentManualResponses.filter((r) => r.status === 429);
    const scansAfterConcManual = await prisma.ticketScan.count({
      where: { eventId: eventA.id },
    });
    assert(
      concManual404 === 15 &&
        concManual429.length === 10 &&
        concManual429.every((r) => Number(r.headers.get("retry-after")) > 0) &&
        scansAfterConcManual === scansBeforeConcManual,
      `Concurrent manual scanner enumeration (25 simultaneous requests) strictly capped: 15 x 404, 10 x 429 + Retry-After, 0 scans created (got ${concManual404} x 404, ${concManual429.length} x 429)`
    );

    // 2.5 Unassigned scanner, cross-organizer scan, and revoked scanner remain denied (403)
    clearInMemoryRateLimits();
    const unassignedScan = await scannerScanPost(
      makeJsonRequest("/api/scanner/scan", {
        method: "POST",
        token: sessStaffUnassigned.rawToken,
        body: {
          eventId: eventA.id,
          qrPayload: ticketsForEventA[20].qrPayload,
        },
      })
    );
    assert(unassignedScan.status === 403, "Unassigned STAFF_SCANNER remains denied with HTTP 403");

    const crossOrgScan = await scannerScanPost(
      makeJsonRequest("/api/scanner/scan", {
        method: "POST",
        token: sessOrgB.rawToken,
        body: {
          eventId: eventA.id,
          qrPayload: ticketsForEventA[20].qrPayload,
        },
      })
    );
    assert(crossOrgScan.status === 403, "Cross-organizer scan remains denied with HTTP 403");

    await prisma.staffAssignment.delete({ where: { id: staffAssignment.id } });
    const revokedScan = await scannerScanPost(
      makeJsonRequest("/api/scanner/scan", {
        method: "POST",
        token: sessStaffAssigned.rawToken,
        body: {
          eventId: eventA.id,
          qrPayload: ticketsForEventA[20].qrPayload,
        },
      })
    );
    assert(revokedScan.status === 403, "Revoked STAFF_SCANNER assignment remains denied with HTTP 403");

    // =========================================================================
    // FINDING 3 (T2-M-03): RETRY-EMAIL ABUSE, BACKOFF, CONCURRENCY & 404
    // =========================================================================
    console.log("\n[Finding 3 — T2-M-03] Retry-Email Rate Limits, Backoff, Concurrency & 404");
    clearInMemoryRateLimits();
    mockEmailProvider.outbox = [];
    mockEmailProvider.simulateFailure = false;

    // 3.1 Missing outbox record returns 404 (NOT 500!)
    const missingOutboxRes = await retryEmailPost(
      makeJsonRequest(`/api/bookings/${booking1.id}/retry-email`, {
        method: "POST",
        token: sessCust1.rawToken,
      }),
      { params: Promise.resolve({ id: booking1.id }) }
    );
    assert(
      missingOutboxRes.status === 404,
      "[REPLAY T2-RATE-03a] Missing outbox record returns HTTP 404 (no longer HTTP 500)"
    );

    // 3.2 Unauthorized customer cannot retry another customer's email (uniform 404)
    const unauthRetryRes = await retryEmailPost(
      makeJsonRequest(`/api/bookings/${booking1.id}/retry-email`, {
        method: "POST",
        token: sessCust2.rawToken,
      }),
      { params: Promise.resolve({ id: booking1.id }) }
    );
    assert(
      unauthRetryRes.status === 404,
      "Unauthorized customer cannot retry another customer's email (HTTP 404)"
    );

    // 3.3 Retry before nextAttemptAt is rejected with HTTP 429 + Retry-After
    clearInMemoryRateLimits();
    const emailPayload = {
      bookingId: booking1.id,
      bookingReference: booking1.bookingReference,
      customerName: "Cust One",
      customerEmail: customer1.email,
      eventTitle: eventA.title,
      eventStartsAt: startsAt.toISOString(),
      eventVenue: "Main Hall",
      totalAmount: "105000.00",
      currency: "NGN",
      tickets: [],
    };
    const outbox1 = await prisma.emailOutbox.create({
      data: {
        idempotencyKey: `ticket-email:${booking1.id}`,
        bookingId: booking1.id,
        recipientEmail: customer1.email,
        recipientName: "Cust One",
        subject: "Your Tickets",
        emailType: "TICKET_CONFIRMATION",
        payload: emailPayload as unknown as Prisma.InputJsonValue,
        status: "FAILED",
        attempts: 1,
        maxAttempts: 3,
        nextAttemptAt: new Date(Date.now() + 120_000), // 2 minutes in future
      },
    });

    const cooldownRes = await retryEmailPost(
      makeJsonRequest(`/api/bookings/${booking1.id}/retry-email`, {
        method: "POST",
        token: sessCust1.rawToken,
      }),
      { params: Promise.resolve({ id: booking1.id }) }
    );
    const cooldownRetryAfter = Number(cooldownRes.headers.get("retry-after"));
    assert(
      cooldownRes.status === 429 &&
        cooldownRetryAfter >= 60 &&
        mockEmailProvider.outbox.length === 0,
      "Retry before nextAttemptAt is rejected with HTTP 429 + Retry-After and sends 0 emails"
    );

    // 3.4 Retry after maxAttempts is rejected with HTTP 409
    await prisma.emailOutbox.update({
      where: { id: outbox1.id },
      data: {
        attempts: 3,
        maxAttempts: 3,
        nextAttemptAt: new Date(Date.now() - 5_000),
      },
    });
    const maxAttemptsRes = await retryEmailPost(
      makeJsonRequest(`/api/bookings/${booking1.id}/retry-email`, {
        method: "POST",
        token: sessCust1.rawToken,
      }),
      { params: Promise.resolve({ id: booking1.id }) }
    );
    assert(
      maxAttemptsRes.status === 409 && mockEmailProvider.outbox.length === 0,
      "Retry after maxAttempts is rejected with HTTP 409 and sends 0 emails"
    );

    // 3.5 Per-booking rate limit throttles 4th call on same booking (3 / 15m)
    const booking3rdRes = await retryEmailPost(
      makeJsonRequest(`/api/bookings/${booking1.id}/retry-email`, {
        method: "POST",
        token: sessCust1.rawToken,
      }),
      { params: Promise.resolve({ id: booking1.id }) }
    );
    assert(booking3rdRes.status === 409, "3rd retry request within per-booking window is evaluated");
    const booking4thRes = await retryEmailPost(
      makeJsonRequest(`/api/bookings/${booking1.id}/retry-email`, {
        method: "POST",
        token: sessCust1.rawToken,
      }),
      { params: Promise.resolve({ id: booking1.id }) }
    );
    assert(
      booking4thRes.status === 429 && Number(booking4thRes.headers.get("retry-after")) > 0,
      "[REPLAY T2-RATE-03b] 4th request on same booking blocked by per-booking rate limit (429 + Retry-After)"
    );

    // 3.6 Changing booking IDs cannot bypass the per-user cap (10 / 15m)
    clearInMemoryRateLimits();
    let userCapHitAt = -1;
    for (let i = 1; i <= 11; i++) {
      const res = await retryEmailPost(
        makeJsonRequest(`/api/bookings/nonexistent-booking-${i}/retry-email`, {
          method: "POST",
          token: sessCust1.rawToken,
        }),
        { params: Promise.resolve({ id: `nonexistent-booking-${i}` }) }
      );
      if (res.status === 429) {
        userCapHitAt = i;
        break;
      }
    }
    assert(
      userCapHitAt === 11,
      "Changing booking IDs cannot bypass per-user retry-email cap (11th request returns 429)"
    );

    // 3.7 Concurrent retry requests cannot exceed maxAttempts or dispatch duplicate emails
    clearInMemoryRateLimits();
    mockEmailProvider.outbox = [];
    await prisma.emailOutbox.update({
      where: { id: outbox1.id },
      data: {
        status: "FAILED",
        attempts: 2,
        maxAttempts: 3,
        nextAttemptAt: new Date(Date.now() - 5_000),
      },
    });
    const concurrentResults = await Promise.allSettled(
      Array.from({ length: 5 }, () => retryBookingTicketEmail(booking1.id))
    );
    const outboxAfterConcurrency = await prisma.emailOutbox.findUnique({
      where: { id: outbox1.id },
    });
    assert(
      outboxAfterConcurrency?.status === "SENT" &&
        outboxAfterConcurrency?.attempts === 3 &&
        mockEmailProvider.outbox.length === 1,
      `5 concurrent retry calls at attempts=2/max=3 result in exactly 1 email dispatch and attempts=3 (settled: ${concurrentResults.length})`
    );

    // 3.8 Eligible retry on SENT outbox does not generate duplicate dispatch
    const postSentRes = await retryEmailPost(
      makeJsonRequest(`/api/bookings/${booking1.id}/retry-email`, {
        method: "POST",
        token: sessCust1.rawToken,
      }),
      { params: Promise.resolve({ id: booking1.id }) }
    );
    assert(
      postSentRes.status === 200 && mockEmailProvider.outbox.length === 1,
      "Retrying an already-SENT booking returns 200 without generating duplicate email dispatch"
    );

    // =========================================================================
    // FINDING 4 (T2-L-01): VERIFY-EMAIL & BANNER UPLOAD RATE LIMITS
    // =========================================================================
    console.log("\n[Finding 4 — T2-L-01] Verify-Email & Banner Upload Rate Limits");
    clearInMemoryRateLimits();

    // 4.1 Repeated invalid verify-email requests throttled after 15 attempts
    const verifyIp = "10.88.4.50";
    for (let i = 0; i < 15; i++) {
      const res = await verifyEmailPost(
        makeJsonRequest("/api/auth/verify-email", {
          method: "POST",
          ip: verifyIp,
          body: { token: `invalid-token-${i}` },
        })
      );
      assert(res.status === 400, `Invalid verify-email probe #${i + 1} returns 400`);
    }
    const verify16Post = await verifyEmailPost(
      makeJsonRequest("/api/auth/verify-email", {
        method: "POST",
        ip: verifyIp,
        body: { token: "invalid-token-16" },
      })
    );
    const verify16Get = await verifyEmailGet(
      makeJsonRequest("/api/auth/verify-email?token=invalid-token-16", {
        method: "GET",
        ip: verifyIp,
      })
    );
    assert(
      verify16Post.status === 429 &&
        Number(verify16Post.headers.get("retry-after")) > 0 &&
        verify16Get.status === 429 &&
        Number(verify16Get.headers.get("retry-after")) > 0,
      "[REPLAY T2-RATE-04] Both POST and GET /api/auth/verify-email throttle at 16th request (429 + Retry-After)"
    );

    // 4.2 Valid GET remains strictly read-only, valid POST consumes token, reuse rejected
    const rawVerifyToken = generateRandomToken();
    const verifyTokenRow = await prisma.emailVerificationToken.create({
      data: {
        userId: customer2.id,
        email: customer2.email,
        tokenHash: hashToken(rawVerifyToken),
        expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      },
    });

    const validGetRes = await verifyEmailGet(
      makeJsonRequest(`/api/auth/verify-email?token=${rawVerifyToken}`, {
        method: "GET",
        ip: "10.88.4.51",
      })
    );
    const tokenAfterGet = await prisma.emailVerificationToken.findUnique({
      where: { id: verifyTokenRow.id },
    });
    assert(
      validGetRes.status === 200 && tokenAfterGet?.usedAt === null,
      "Valid GET /api/auth/verify-email returns 200 and remains strictly read-only (usedAt=null)"
    );

    const validPostRes = await verifyEmailPost(
      makeJsonRequest("/api/auth/verify-email", {
        method: "POST",
        ip: "10.88.4.51",
        body: { token: rawVerifyToken },
      })
    );
    assert(validPostRes.status === 200, "Valid POST /api/auth/verify-email succeeds (200)");

    const reusePostRes = await verifyEmailPost(
      makeJsonRequest("/api/auth/verify-email", {
        method: "POST",
        ip: "10.88.4.51",
        body: { token: rawVerifyToken },
      })
    );
    assert(reusePostRes.status === 400, "Reused verification token is rejected (400)");

    // 4.3 Banner upload: unauthorized customer denied (403), valid upload succeeds (201), 11th throttled (429)
    const custBannerRes = await bannerUploadPost(
      makeBannerUploadRequest(sessCust1.rawToken, "10.88.4.60")
    );
    assert(custBannerRes.status === 403, "Unauthorized CUSTOMER cannot upload event banner (403)");

    let bannerSuccessCount = 0;
    for (let i = 0; i < 10; i++) {
      const res = await bannerUploadPost(
        makeBannerUploadRequest(sessOrgA.rawToken, "10.88.4.61")
      );
      if (res.status === 201) bannerSuccessCount++;
    }
    assert(bannerSuccessCount === 10, "10 valid PNG banner uploads by organizer succeed (201)");

    const banner11Res = await bannerUploadPost(
      makeBannerUploadRequest(sessOrgA.rawToken, "10.88.4.61")
    );
    assert(
      banner11Res.status === 429 && Number(banner11Res.headers.get("retry-after")) > 0,
      "11th banner upload by organizer is throttled with HTTP 429 + Retry-After"
    );

    // 4.4 Banner upload IP-wide cap prevents multi-organizer abuse from a single IP (30 / 15m)
    const sharedUploadIp = "10.88.4.77";
    for (let i = 0; i < 29; i++) {
      await rateLimitAuth("banner-upload-ip", sharedUploadIp);
    }
    const orgBBanner30 = await bannerUploadPost(
      makeBannerUploadRequest(sessOrgB.rawToken, sharedUploadIp)
    );
    const orgBBanner31 = await bannerUploadPost(
      makeBannerUploadRequest(sessOrgB.rawToken, sharedUploadIp)
    );
    const orgBBannerOtherIp = await bannerUploadPost(
      makeBannerUploadRequest(sessOrgB.rawToken, "10.88.4.78")
    );
    assert(
      orgBBanner30.status === 201 &&
        orgBBanner31.status === 429 &&
        Number(orgBBanner31.headers.get("retry-after")) > 0 &&
        orgBBannerOtherIp.status === 201,
      "Banner upload IP-wide limit blocks multi-organizer flooding from one IP at 31st upload (429 + Retry-After) while other IPs succeed (201)"
    );

    // =========================================================================
    // FINDING 5 (T2-L-02): UNBOUNDED PAYMENT-ACCOUNT METADATA
    // =========================================================================
    console.log("\n[Finding 5 — T2-L-02] Strict Payment-Account Schema (No Unbounded Metadata)");

    const hugeMetadata: Record<string, string> = {};
    for (let i = 0; i < 200; i++) {
      hugeMetadata[`k_${i}`] = "X".repeat(500);
    }

    const hugeMetaRes = await organizerPaymentAccountsPost(
      makeJsonRequest("/api/organizer/payment-accounts", {
        method: "POST",
        token: sessOrgA.rawToken,
        body: {
          provider: "PAYSTACK",
          providerAccountId: `ACCT_${runId}_META`,
          accountName: "Test Account",
          currency: "NGN",
          metadata: hugeMetadata,
        },
      })
    );
    assert(
      hugeMetaRes.status === 422,
      "[REPLAY T2-VAL-06] 100 KB metadata payload on POST /api/organizer/payment-accounts rejected with HTTP 422"
    );

    const privTamperRes = await organizerPaymentAccountsPost(
      makeJsonRequest("/api/organizer/payment-accounts", {
        method: "POST",
        token: sessOrgA.rawToken,
        body: {
          provider: "PAYSTACK",
          providerAccountId: `ACCT_${runId}_PRIV`,
          accountName: "Tamper Account",
          currency: "NGN",
          isVerified: true,
          isPayoutEligible: true,
        },
      })
    );
    assert(
      privTamperRes.status === 422,
      "Unexpected privileged fields (isVerified, isPayoutEligible) rejected with HTTP 422"
    );

    const validPayAccRes = await organizerPaymentAccountsPost(
      makeJsonRequest("/api/organizer/payment-accounts", {
        method: "POST",
        token: sessOrgA.rawToken,
        body: {
          provider: "PAYSTACK",
          providerAccountId: `ACCT_${runId}_OK`,
          accountName: "Legit Account",
          accountNumberLast4: "4321",
          bankName: "GTBank",
          currency: "NGN",
          isDefault: true,
        },
      })
    );
    const validPayAccJson = await validPayAccRes.json();
    if (validPayAccJson?.data?.id) {
      createdPaymentAccountIds.push(validPayAccJson.data.id);
    }
    assert(
      validPayAccRes.status === 201 &&
        validPayAccJson?.data?.isVerified === false &&
        validPayAccJson?.data?.isPayoutEligible === false,
      "Valid payment-account creation succeeds (201) with server-controlled isVerified=false, isPayoutEligible=false"
    );

    // =========================================================================
    // FINDING 6 (T2-L-03): RESOURCE EXISTENCE ORACLE (UNIFORM 404)
    // =========================================================================
    console.log("\n[Finding 6 — T2-L-03] Resource Existence Oracle Remediation");

    const foreignBookingGet = await bookingByIdGet(
      makeJsonRequest(`/api/bookings/${booking1.id}`, {
        method: "GET",
        token: sessCust2.rawToken,
      }),
      { params: Promise.resolve({ id: booking1.id }) }
    );
    const missingBookingGet = await bookingByIdGet(
      makeJsonRequest("/api/bookings/nonexistent-booking-id-9999", {
        method: "GET",
        token: sessCust2.rawToken,
      }),
      { params: Promise.resolve({ id: "nonexistent-booking-id-9999" }) }
    );
    const foreignBookingJson = await foreignBookingGet.json();
    const missingBookingJson = await missingBookingGet.json();
    assert(
      foreignBookingGet.status === 404 &&
        missingBookingGet.status === 404 &&
        foreignBookingJson?.error?.message === missingBookingJson?.error?.message,
      "[REPLAY T2-ERR-01a] Foreign booking ID and nonexistent booking ID return identical HTTP 404 response"
    );

    const foreignBookingDelete = await bookingByIdDelete(
      makeJsonRequest(`/api/bookings/${booking1.id}`, {
        method: "DELETE",
        token: sessCust2.rawToken,
      }),
      { params: Promise.resolve({ id: booking1.id }) }
    );
    const missingBookingDelete = await bookingByIdDelete(
      makeJsonRequest("/api/bookings/nonexistent-booking-id-9999", {
        method: "DELETE",
        token: sessCust2.rawToken,
      }),
      { params: Promise.resolve({ id: "nonexistent-booking-id-9999" }) }
    );
    assert(
      foreignBookingDelete.status === 404 && missingBookingDelete.status === 404,
      "DELETE /api/bookings/[id] returns uniform HTTP 404 for foreign and nonexistent booking IDs"
    );

    const foreignTicketGet = await ticketByIdGet(
      makeJsonRequest(`/api/tickets/${ticketsForEventA[0].id}`, {
        method: "GET",
        token: sessCust2.rawToken,
      }),
      { params: Promise.resolve({ id: ticketsForEventA[0].id }) }
    );
    const missingTicketGet = await ticketByIdGet(
      makeJsonRequest("/api/tickets/nonexistent-ticket-id-9999", {
        method: "GET",
        token: sessCust2.rawToken,
      }),
      { params: Promise.resolve({ id: "nonexistent-ticket-id-9999" }) }
    );
    const foreignTicketJson = await foreignTicketGet.json();
    const missingTicketJson = await missingTicketGet.json();
    assert(
      foreignTicketGet.status === 404 &&
        missingTicketGet.status === 404 &&
        foreignTicketJson?.error?.message === missingTicketJson?.error?.message,
      "[REPLAY T2-ERR-01b] Foreign ticket ID and nonexistent ticket ID return identical HTTP 404 response"
    );

    // Legitimate owner, active event organizer, cross-organizer, and admin access
    const ownerBookingGet = await bookingByIdGet(
      makeJsonRequest(`/api/bookings/${booking1.id}`, {
        method: "GET",
        token: sessCust1.rawToken,
      }),
      { params: Promise.resolve({ id: booking1.id }) }
    );
    const ownerTicketGet = await ticketByIdGet(
      makeJsonRequest(`/api/tickets/${ticketsForEventA[0].id}`, {
        method: "GET",
        token: sessCust1.rawToken,
      }),
      { params: Promise.resolve({ id: ticketsForEventA[0].id }) }
    );
    assert(
      ownerBookingGet.status === 200 && ownerTicketGet.status === 200,
      "Customer retains full access to their own booking (200) and ticket (200)"
    );

    const orgABookingGet = await bookingByIdGet(
      makeJsonRequest(`/api/bookings/${booking1.id}`, {
        method: "GET",
        token: sessOrgA.rawToken,
      }),
      { params: Promise.resolve({ id: booking1.id }) }
    );
    const orgATicketGet = await ticketByIdGet(
      makeJsonRequest(`/api/tickets/${ticketsForEventA[0].id}`, {
        method: "GET",
        token: sessOrgA.rawToken,
      }),
      { params: Promise.resolve({ id: ticketsForEventA[0].id }) }
    );
    assert(
      orgABookingGet.status === 200 && orgATicketGet.status === 200,
      "Active event organizer retains access to their event's booking (200) and ticket (200)"
    );

    const orgBBookingGet = await bookingByIdGet(
      makeJsonRequest(`/api/bookings/${booking1.id}`, {
        method: "GET",
        token: sessOrgB.rawToken,
      }),
      { params: Promise.resolve({ id: booking1.id }) }
    );
    const orgBEventPatch = await organizerEventPatch(
      makeJsonRequest(`/api/organizer/events/${eventA.id}`, {
        method: "PATCH",
        token: sessOrgB.rawToken,
        body: { title: "Hijacked" },
      }),
      { params: Promise.resolve({ id: eventA.id }) }
    );
    assert(
      orgBBookingGet.status === 404 && orgBEventPatch.status === 403,
      "Cross-organizer booking access (404) and event mutation (403) remain blocked"
    );

    const adminBookingGet = await bookingByIdGet(
      makeJsonRequest(`/api/bookings/${booking1.id}`, {
        method: "GET",
        token: sessAdmin.rawToken,
      }),
      { params: Promise.resolve({ id: booking1.id }) }
    );
    const adminTicketGet = await ticketByIdGet(
      makeJsonRequest(`/api/tickets/${ticketsForEventA[0].id}`, {
        method: "GET",
        token: sessAdmin.rawToken,
      }),
      { params: Promise.resolve({ id: ticketsForEventA[0].id }) }
    );
    assert(
      adminBookingGet.status === 200 && adminTicketGet.status === 200,
      "Authorized ADMIN retains intended read access to bookings (200) and tickets (200)"
    );

    // =========================================================================
    // DEFENSE-IN-DEPTH & AFFECTED PASSING-TEST REPLAYS
    // =========================================================================
    console.log("\n[Defense-in-Depth & Original Passing-Test Replays]");

    // D1: Prisma P2002 error does not leak internal DB column names
    const fakeP2002 = new Prisma.PrismaClientKnownRequestError(
      "Unique constraint failed on the fields: (`email`)",
      {
        code: "P2002",
        clientVersion: "5.22.0",
        meta: { target: ["email", "providerAccountId"] },
      }
    );
    const p2002Res = handleApiError(fakeP2002);
    const p2002Text = await p2002Res.text();
    assert(
      p2002Res.status === 409 &&
        !p2002Text.includes("providerAccountId") &&
        !p2002Text.includes("fields"),
      "Prisma P2002 error returns sanitized HTTP 409 without exposing internal column names"
    );

    // D2: Non-Vercel production getClientIp ignores attacker-controlled User-Agent rotation
    const prevEnv = process.env.NODE_ENV;
    try {
      (process.env as Record<string, string | undefined>).NODE_ENV = "production";
      const ua1 = getClientIp(
        new NextRequest("http://localhost:3000/api/auth/login", {
          headers: { "user-agent": "Bot/1.0", "accept-language": "en-US" },
        })
      );
      const ua2 = getClientIp(
        new NextRequest("http://localhost:3000/api/auth/login", {
          headers: { "user-agent": "Bot/2.0", "accept-language": "fr-FR" },
        })
      );
      const vercelTrusted = getClientIp(
        new NextRequest("http://localhost:3000/api/auth/login", {
          headers: {
            "x-vercel-forwarded-for": "198.51.100.77",
            "user-agent": "Bot/2.0",
          },
        })
      );
      assert(
        ua1 === "untrusted-ip:unidentified" &&
          ua2 === "untrusted-ip:unidentified" &&
          vercelTrusted === "198.51.100.77",
        "Production client-IP ignores User-Agent/Accept-Language rotation while preserving x-vercel-forwarded-for"
      );
    } finally {
      (process.env as Record<string, string | undefined>).NODE_ENV = prevEnv;
    }

    // D3: Replay malformed JSON & invalid quantity on POST /api/bookings
    const badJsonBooking = await bookingsPost(
      makeJsonRequest("/api/bookings", {
        method: "POST",
        token: sessCust1.rawToken,
        rawBody: "{malformed-json",
      })
    );
    assert(badJsonBooking.status === 400, "[REPLAY T2-VAL-03] Malformed JSON on POST /api/bookings returns 400");

    const badQtyBooking = await bookingsPost(
      makeJsonRequest("/api/bookings", {
        method: "POST",
        token: sessCust1.rawToken,
        body: {
          eventId: eventA.id,
          items: [{ ticketTypeId: tierA.id, quantity: -2 }],
        },
      })
    );
    assert(badQtyBooking.status === 422, "[REPLAY T2-VAL-05b] Negative quantity on POST /api/bookings returns 422");

    const cancelConfirmed = await bookingByIdDelete(
      makeJsonRequest(`/api/bookings/${booking1.id}`, {
        method: "DELETE",
        token: sessCust1.rawToken,
      }),
      { params: Promise.resolve({ id: booking1.id }) }
    );
    assert(
      cancelConfirmed.status === 409,
      "[REPLAY T2-BIZ-05] Owner DELETE on CONFIRMED booking still returns 409"
    );

    console.log(`\n=================================================================`);
    console.log(`  ALL ${passedCount} SECURITY TEST 2 REMEDIATION ASSERTIONS PASSED!`);
    console.log(`=================================================================\n`);
  } finally {
    // Clean up all isolated test records
    clearInMemoryRateLimits();
    mockEmailProvider.outbox = [];
    mockEmailProvider.simulateFailure = false;

    if (createdPaymentAccountIds.length > 0) {
      await prisma.paymentAccount.deleteMany({
        where: { id: { in: createdPaymentAccountIds } },
      });
    }
    if (createdBookingIds.length > 0) {
      await prisma.emailOutbox.deleteMany({
        where: { bookingId: { in: createdBookingIds } },
      });
      await prisma.ticketScan.deleteMany({
        where: { eventId: { in: createdEventIds } },
      });
      await prisma.individualTicket.deleteMany({
        where: { bookingId: { in: createdBookingIds } },
      });
      await prisma.booking.deleteMany({
        where: { id: { in: createdBookingIds } },
      });
    }
    if (createdEventIds.length > 0) {
      await prisma.staffAssignment.deleteMany({
        where: { eventId: { in: createdEventIds } },
      });
      await prisma.ticketType.deleteMany({
        where: { eventId: { in: createdEventIds } },
      });
      await prisma.event.deleteMany({
        where: { id: { in: createdEventIds } },
      });
    }
    if (createdOrganizerIds.length > 0) {
      await prisma.organizerProfile.deleteMany({
        where: { id: { in: createdOrganizerIds } },
      });
    }
    if (createdUserIds.length > 0) {
      await prisma.auditLog.deleteMany({
        where: { userId: { in: createdUserIds } },
      });
      await prisma.emailVerificationToken.deleteMany({
        where: { userId: { in: createdUserIds } },
      });
      await prisma.session.deleteMany({
        where: { userId: { in: createdUserIds } },
      });
      await prisma.user.deleteMany({
        where: { id: { in: createdUserIds } },
      });
    }

    const remainingUsers = await prisma.user.count({
      where: { id: { in: createdUserIds } },
    });
    if (remainingUsers !== 0) {
      throw new Error(`Cleanup incomplete: ${remainingUsers} test users remain.`);
    }
    console.log("[CLEANUP] All Security Test 2 remediation test records removed (0 remaining).");
    await prisma.$disconnect();
  }
}

run().catch((err) => {
  console.error("Security Test 2 remediation suite failed:", err);
  process.exit(1);
});
