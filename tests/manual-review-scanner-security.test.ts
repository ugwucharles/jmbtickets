/**
 * JMBTickets — Manual-Review Booking Scanner Security Test Suite
 *
 * Verifies that TicketScanService enforces strict server-side gatekeeping on bookings:
 * 1. A VALID ticket from a normal paid booking scans successfully.
 * 2. A VALID ticket from a manual-review booking (requiresManualReview === true) is rejected with PAYMENT_REVIEW_REQUIRED.
 * 3. A USED ticket remains rejected with ALREADY_USED.
 * 4. A ticket from another event remains rejected with WRONG_EVENT.
 * 5. A manual-review ticket cannot be scanned concurrently (both rejected, status unchanged).
 * 6. Rejected scans do not change ticket status from VALID or create SUCCESS check-in records.
 * 7. Existing modern Ed25519 and legacy QR functionality remains intact.
 */

import fs from "fs";
import path from "path";
import crypto from "crypto";

// Ensure tests strictly target Staging (lfbuotxclwxmkqumsmhu) and never touch Production (tdpdwyaxamdfesxeesfh)
const stagingEnvPath = path.resolve(process.cwd(), ".env.staging");
if (fs.existsSync(stagingEnvPath)) {
  const content = fs.readFileSync(stagingEnvPath, "utf-8");
  for (const line of content.split("\n")) {
    const match = line.trim().match(/^([A-Z_]+)\s*=\s*(.*)$/);
    if (match) {
      let val = match[2].trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      process.env[match[1]] = val;
    }
  }
}

if (process.env.DATABASE_URL?.includes("tdpdwyaxamdfesxeesfh")) {
  throw new Error("FATAL: DATABASE_URL points to PRODUCTION (tdpdwyaxamdfesxeesfh). Aborting test suite to protect production.");
}

import {
  BookingStatus,
  EventStatus,
  FeePayer,
  ScanResult,
  TicketStatus,
  UserRole,
} from "@prisma/client";
import { prisma } from "../src/lib/prisma";
import { TicketScanService } from "../src/lib/tickets/ticket-scan-service";
import {
  generateEd25519KeyPair,
  signTicketData,
  serializeCanonicalTicketData,
  TicketQRPayload,
} from "../src/lib/crypto/ticket-signer";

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

async function runManualReviewScannerSuite() {
  console.log("=================================================================");
  console.log("  JMBTickets — Manual-Review Scanner Security Test Suite");
  console.log("=================================================================\n");

  const suffix = crypto.randomBytes(4).toString("hex").toUpperCase();
  const createdUserIds: string[] = [];
  const createdOrgIds: string[] = [];
  const createdEventIds: string[] = [];
  const createdBookingIds: string[] = [];

  try {
    // 1. Create Organizer and Event A
    const orgUser = await prisma.user.create({
      data: {
        email: `org-${suffix}@test.local`,
        firstName: "Test",
        lastName: "Organizer",
        role: UserRole.ORGANIZER,
        isActive: true,
      },
    });
    createdUserIds.push(orgUser.id);

    const orgProfile = await prisma.organizerProfile.create({
      data: {
        userId: orgUser.id,
        organizationName: `Test Org ${suffix}`,
        slug: `test-org-${suffix}`,
        contactEmail: orgUser.email,
        isVerified: true,
      },
    });
    createdOrgIds.push(orgProfile.id);

    const eventA = await prisma.event.create({
      data: {
        organizerId: orgProfile.id,
        title: `Gatekeeping Event A ${suffix}`,
        slug: `event-a-${suffix}`,
        category: "Music",
        isOnline: false,
        startsAt: new Date(Date.now() + 86400000),
        endsAt: new Date(Date.now() + 172800000),
        status: EventStatus.PUBLISHED,
        feePayer: FeePayer.CUSTOMER_PAYS,
        currency: "NGN",
      },
    });
    createdEventIds.push(eventA.id);

    const eventB = await prisma.event.create({
      data: {
        organizerId: orgProfile.id,
        title: `Gatekeeping Event B ${suffix}`,
        slug: `event-b-${suffix}`,
        category: "Music",
        isOnline: false,
        startsAt: new Date(Date.now() + 86400000),
        endsAt: new Date(Date.now() + 172800000),
        status: EventStatus.PUBLISHED,
        feePayer: FeePayer.CUSTOMER_PAYS,
        currency: "NGN",
      },
    });
    createdEventIds.push(eventB.id);

    const tierA = await prisma.ticketType.create({
      data: {
        eventId: eventA.id,
        name: "Standard VIP",
        price: 10000,
        currency: "NGN",
        totalCapacity: 100,
        availableCapacity: 100,
        reservedCapacity: 0,
        isActive: true,
      },
    });

    // Scanner Staff User
    const staffUser = await prisma.user.create({
      data: {
        email: `scanner-${suffix}@test.local`,
        firstName: "Staff",
        lastName: "Scanner",
        role: UserRole.STAFF_SCANNER,
        isActive: true,
      },
    });
    createdUserIds.push(staffUser.id);

    await prisma.staffAssignment.create({
      data: {
        userId: staffUser.id,
        organizerId: orgProfile.id,
        eventId: eventA.id,
        isActive: true,
      },
    });

    const scannerActor = {
      id: staffUser.id,
      role: staffUser.role,
    };

    // 2. Fixture 1: Normal Confirmed Paid Booking (requiresManualReview: false)
    const normalRef = `NORM-${suffix}`;
    const normalBooking = await prisma.booking.create({
      data: {
        bookingReference: normalRef,
        eventId: eventA.id,
        customerName: "Legit Customer",
        customerEmail: `legit-${suffix}@test.local`,
        totalAmount: 10000,
        ticketSubtotalKobo: BigInt(1000000),
        platformFeeKobo: BigInt(50000),
        customerTotalKobo: BigInt(1000000),
        organizerProceedsKobo: BigInt(950000),
        currency: "NGN",
        status: BookingStatus.CONFIRMED,
        expectedTicketCount: 1,
        ticketsIssued: true,
        ticketsIssuedAt: new Date(),
        requiresManualReview: false,
        confirmedAt: new Date(),
      },
    });
    createdBookingIds.push(normalBooking.id);

    const normalTicketNumber = `${normalRef}__1`;
    const normalTicket = await prisma.individualTicket.create({
      data: {
        ticketNumber: normalTicketNumber,
        secureHash: crypto.createHash("sha256").update(normalTicketNumber).digest("hex"),
        signature: "LEGACY_NORMAL",
        keyId: "legacy-v1",
        bookingId: normalBooking.id,
        ticketTypeId: tierA.id,
        eventId: eventA.id,
        attendeeName: "Legit Customer",
        pricePaid: 10000,
        faceValueKobo: BigInt(1000000),
        platformFeeKobo: BigInt(50000),
        organizerProceedsKobo: BigInt(950000),
        status: TicketStatus.VALID,
      },
    });

    // 3. Fixture 2: Manual Review Booking (requiresManualReview: true)
    const manualRef = `REVW-${suffix}`;
    const manualBooking = await prisma.booking.create({
      data: {
        bookingReference: manualRef,
        eventId: eventA.id,
        customerName: "Flagged Customer",
        customerEmail: `flagged-${suffix}@test.local`,
        totalAmount: 10000,
        ticketSubtotalKobo: BigInt(1000000),
        platformFeeKobo: BigInt(50000),
        customerTotalKobo: BigInt(1000000),
        organizerProceedsKobo: BigInt(950000),
        currency: "NGN",
        status: BookingStatus.CONFIRMED,
        expectedTicketCount: 1,
        ticketsIssued: true,
        ticketsIssuedAt: new Date(),
        requiresManualReview: true,
        confirmedAt: new Date(),
      },
    });
    createdBookingIds.push(manualBooking.id);

    const manualTicketNumber = `${manualRef}__1`;
    const manualTicket = await prisma.individualTicket.create({
      data: {
        ticketNumber: manualTicketNumber,
        secureHash: crypto.createHash("sha256").update(manualTicketNumber).digest("hex"),
        signature: "LEGACY_MANUAL_REVIEW",
        keyId: "legacy-v1",
        bookingId: manualBooking.id,
        ticketTypeId: tierA.id,
        eventId: eventA.id,
        attendeeName: "Flagged Customer",
        pricePaid: 10000,
        faceValueKobo: BigInt(1000000),
        platformFeeKobo: BigInt(50000),
        organizerProceedsKobo: BigInt(950000),
        status: TicketStatus.VALID,
      },
    });

    // 4. Fixture 3: Modern Ed25519 Signed Ticket for Manual Review Booking
    const keyPair = generateEd25519KeyPair();
    const testKeyId = "test-sec-key";
    const keyRegistryOverride = {
      trustedPublicKeysOverride: {
        [testKeyId]: keyPair.publicKeyPem,
      },
    };

    const modernManualNumber = `MOD-REV-${suffix}`;
    const modernCanonicalData = {
      ticketNumber: modernManualNumber,
      eventId: eventA.id,
      bookingId: manualBooking.id,
      ticketTypeId: tierA.id,
      keyId: testKeyId,
    };
    const modernSig = signTicketData(modernCanonicalData, keyPair.privateKeyPem);
    const modernQrPayloadObj: TicketQRPayload = {
      v: 1,
      t: modernManualNumber,
      e: eventA.id,
      b: manualBooking.id,
      y: tierA.id,
      k: testKeyId,
      s: modernSig,
    };
    const modernQrString = Buffer.from(JSON.stringify(modernQrPayloadObj)).toString("base64url");

    await prisma.individualTicket.create({
      data: {
        ticketNumber: modernManualNumber,
        secureHash: crypto.createHash("sha256").update(modernManualNumber).digest("hex"),
        signature: modernSig,
        keyId: "test-sec-key",
        bookingId: manualBooking.id,
        ticketTypeId: tierA.id,
        eventId: eventA.id,
        attendeeName: "Flagged Customer",
        attendeeEmail: "flagged@test.local",
        pricePaid: 10000,
        faceValueKobo: BigInt(1000000),
        platformFeeKobo: BigInt(50000),
        organizerProceedsKobo: BigInt(950000),
        status: TicketStatus.VALID,
      },
    });

    // =========================================================================
    // Test 1: Normal Paid Booking Ticket Scans Successfully
    // =========================================================================
    console.log("[Test 1] Normal Paid Booking VALID Ticket Scans Successfully");
    const scanNormal = await TicketScanService.verifyAndCheckInTicket(scannerActor, {
      eventId: eventA.id,
      qrPayload: normalTicketNumber,
      deviceId: "Gate 1",
    });

    assert(
      scanNormal.valid === true && scanNormal.outcome === "SUCCESS",
      "Test 1: Normal ticket check-in succeeded with outcome SUCCESS"
    );

    const normalFresh = await prisma.individualTicket.findUnique({
      where: { id: normalTicket.id },
    });
    assert(
      normalFresh?.status === TicketStatus.USED && normalFresh.checkedInAt !== null,
      "Test 1: Normal ticket transitioned to USED in database"
    );

    // =========================================================================
    // Test 2: USED Ticket Remains Rejected
    // =========================================================================
    console.log("\n[Test 2] USED Ticket Remains Rejected with ALREADY_USED");
    let usedError: string | null = null;
    try {
      await TicketScanService.verifyAndCheckInTicket(scannerActor, {
        eventId: eventA.id,
        qrPayload: normalTicketNumber,
        deviceId: "Gate 1",
      });
    } catch (err: any) {
      usedError = err?.code;
    }

    assert(
      usedError === "ALREADY_USED",
      "Test 2: Already-used ticket strictly rejected with code ALREADY_USED"
    );

    // =========================================================================
    // Test 3: Manual-Review Booking Ticket is Rejected with PAYMENT_REVIEW_REQUIRED
    // =========================================================================
    console.log("\n[Test 3] VALID Ticket from Manual-Review Booking is Rejected");
    let reviewError: string | null = null;
    let reviewMessage: string | null = null;
    try {
      await TicketScanService.verifyAndCheckInTicket(scannerActor, {
        eventId: eventA.id,
        qrPayload: manualTicketNumber,
        deviceId: "Gate 1",
      });
    } catch (err: any) {
      reviewError = err?.code;
      reviewMessage = err?.message;
    }

    assert(
      reviewError === "PAYMENT_REVIEW_REQUIRED",
      `Test 3: Manual review ticket strictly rejected with code PAYMENT_REVIEW_REQUIRED (got: ${reviewError})`
    );
    assert(
      reviewMessage?.includes("manual payment review") === true,
      `Test 3: Error message clearly mentions manual payment review ("${reviewMessage}")`
    );

    // Verify ticket state remains untouched (VALID, checkedInAt is null)
    const manualFresh = await prisma.individualTicket.findUnique({
      where: { id: manualTicket.id },
    });
    assert(
      manualFresh?.status === TicketStatus.VALID,
      "Test 3: Rejected ticket status remains VALID (not modified to USED)"
    );
    assert(
      manualFresh?.checkedInAt === null,
      "Test 3: Rejected ticket checkedInAt remains NULL"
    );

    // Verify scan log was recorded as INVALID, NOT SUCCESS
    const manualScanLog = await prisma.ticketScan.findFirst({
      where: { ticketId: manualTicket.id },
      orderBy: { scannedAt: "desc" },
    });
    assert(
      manualScanLog?.result === ScanResult.INVALID,
      `Test 3: Scan log recorded with result INVALID (got: ${manualScanLog?.result})`
    );
    assert(
      manualScanLog?.notes?.includes("manual payment review") === true,
      "Test 3: Scan log notes record manual payment review block"
    );

    // =========================================================================
    // Test 4: Modern Ed25519 Ticket on Manual-Review Booking is ALSO Rejected
    // =========================================================================
    console.log("\n[Test 4] Modern Ed25519 Ticket on Manual-Review Booking Rejected");
    let modernReviewError: string | null = null;
    try {
      await TicketScanService.verifyAndCheckInTicket(
        scannerActor,
        {
          eventId: eventA.id,
          qrPayload: modernQrString,
          deviceId: "Gate 1",
        },
        keyRegistryOverride
      );
    } catch (err: any) {
      console.log("Test 4 caught error:", err?.code, err?.message);
      modernReviewError = err?.code;
    }

    assert(
      modernReviewError === "PAYMENT_REVIEW_REQUIRED",
      `Test 4: Modern Ed25519 ticket on manual-review booking rejected with PAYMENT_REVIEW_REQUIRED`
    );

    // =========================================================================
    // Test 5: Ticket from Another Event Remains Rejected with WRONG_EVENT
    // =========================================================================
    console.log("\n[Test 5] Cross-Event Ticket Scan Rejected with WRONG_EVENT");
    // Assign scanner staff to event B as well
    await prisma.staffAssignment.create({
      data: {
        userId: staffUser.id,
        organizerId: orgProfile.id,
        eventId: eventB.id,
        isActive: true,
      },
    });

    let wrongEventError: string | null = null;
    try {
      // Present ticket for Event A to Gate scanning for Event B
      await TicketScanService.verifyAndCheckInTicket(scannerActor, {
        eventId: eventB.id,
        qrPayload: manualTicketNumber,
        deviceId: "Gate B",
      });
    } catch (err: any) {
      wrongEventError = err?.code;
    }

    assert(
      wrongEventError === "WRONG_EVENT",
      `Test 5: Cross-event scan rejected with code WRONG_EVENT (got: ${wrongEventError})`
    );

    // =========================================================================
    // Test 6: Concurrent Scans of Manual-Review Ticket
    // =========================================================================
    console.log("\n[Test 6] Concurrent Scans of Manual-Review Ticket Serialized and Rejected");
    const [resA, resB] = await Promise.allSettled([
      TicketScanService.verifyAndCheckInTicket(scannerActor, {
        eventId: eventA.id,
        qrPayload: manualTicketNumber,
        deviceId: "Gate 1",
      }),
      TicketScanService.verifyAndCheckInTicket(scannerActor, {
        eventId: eventA.id,
        qrPayload: manualTicketNumber,
        deviceId: "Gate 2",
      }),
    ]);

    assert(
      resA.status === "rejected" && resB.status === "rejected",
      "Test 6: Both concurrent scans were safely rejected"
    );

    const codeA = resA.status === "rejected" ? (resA.reason as any)?.code : null;
    const codeB = resB.status === "rejected" ? (resB.reason as any)?.code : null;
    assert(
      codeA === "PAYMENT_REVIEW_REQUIRED" && codeB === "PAYMENT_REVIEW_REQUIRED",
      "Test 6: Both concurrent scans rejected with PAYMENT_REVIEW_REQUIRED"
    );

    const manualFreshAfter = await prisma.individualTicket.findUnique({
      where: { id: manualTicket.id },
    });
    assert(
      manualFreshAfter?.status === TicketStatus.VALID && manualFreshAfter.checkedInAt === null,
      "Test 6: Ticket status remains VALID after concurrent rejected scans"
    );

    console.log("\n=================================================================");
    console.log(`  SECURITY SUITE COMPLETE: ${passed} PASSED, ${failed} FAILED`);
    console.log("=================================================================\n");

    if (failed > 0) {
      throw new Error(`Manual-review scanner security suite failed: ${failed} failure(s)`);
    }
  } finally {
    console.log("=== Cleaning up test fixtures ===");
    for (const bId of createdBookingIds) {
      await prisma.individualTicket.deleteMany({ where: { bookingId: bId } }).catch(() => undefined);
      await prisma.booking.deleteMany({ where: { id: bId } }).catch(() => undefined);
    }
    for (const eId of createdEventIds) {
      await prisma.staffAssignment.deleteMany({ where: { eventId: eId } }).catch(() => undefined);
      await prisma.ticketType.deleteMany({ where: { eventId: eId } }).catch(() => undefined);
      await prisma.event.deleteMany({ where: { id: eId } }).catch(() => undefined);
    }
    for (const oId of createdOrgIds) {
      await prisma.organizerProfile.deleteMany({ where: { id: oId } }).catch(() => undefined);
    }
    for (const uId of createdUserIds) {
      await prisma.ticketScan.deleteMany({ where: { scannedById: uId } }).catch(() => undefined);
      await prisma.user.deleteMany({ where: { id: uId } }).catch(() => undefined);
    }
    console.log("=== Cleanup completed successfully ===");
  }
}

runManualReviewScannerSuite().catch((err) => {
  console.error("Test execution failed:", err);
  process.exit(1);
});
