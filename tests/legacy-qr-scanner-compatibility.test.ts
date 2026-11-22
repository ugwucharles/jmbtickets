/**
 * JMBTickets — Legacy QR Ticket Compatibility Test Suite
 *
 * Validates dual scanner support:
 * 1. Current Ed25519-signed cryptographic QR tickets.
 * 2. Legacy PHP platform QR format: `<booking_id>__<index>` (e.g. `1683374829__1`).
 *
 * Covers all 10 required Phase 5 scenarios:
 * 1. Valid legacy QR ticket
 * 2. Already-used legacy ticket
 * 3. Unknown booking reference
 * 4. Invalid ticket index (out of range / zero)
 * 5. Malformed legacy QR
 * 6. Ticket belonging to another event (WRONG_EVENT)
 * 7. Cancelled or ineligible ticket (TICKET_NOT_ACTIVE)
 * 8. Two simultaneous scans of the same ticket (atomic lock test)
 * 9. Existing Ed25519 QR still scans correctly
 * 10. Existing duplicate-scan protection still works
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
  IndividualTicket,
  PaymentProvider,
  PaymentStatus,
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

async function runLegacyScannerSuite() {
  console.log("=================================================================");
  console.log("  JMBTickets — Legacy QR Ticket Compatibility Test Suite");
  console.log("=================================================================\n");

  const suffix = crypto.randomBytes(4).toString("hex");
  const createdUserIds: string[] = [];
  const createdOrgIds: string[] = [];
  const createdEventIds: string[] = [];
  const createdBookingIds: string[] = [];

  // Key pair for modern Ed25519 QR test
  const { publicKeyPem, privateKeyPem } = generateEd25519KeyPair();
  const testKeyId = `key_legacy_test_${suffix}`;

  try {
    console.log("=== Setting up isolated test fixtures ===");

    // 1. Organizer & Staff Scanner Users
    const orgUser = await prisma.user.create({
      data: {
        email: `org-${suffix}@test.local`,
        firstName: "Host",
        lastName: "Organizer",
        role: UserRole.ORGANIZER,
        isActive: true,
      },
    });
    createdUserIds.push(orgUser.id);

    const organizer = await prisma.organizerProfile.create({
      data: {
        userId: orgUser.id,
        organizationName: `Legacy Festival ${suffix}`,
        slug: `legacy-fest-${suffix}`,
        contactEmail: orgUser.email,
        isVerified: true,
        isSuspended: false,
      },
    });
    createdOrgIds.push(organizer.id);

    const scannerUser = await prisma.user.create({
      data: {
        email: `scanner-${suffix}@test.local`,
        firstName: "Gate",
        lastName: "Usher",
        role: UserRole.STAFF_SCANNER,
        isActive: true,
      },
    });
    createdUserIds.push(scannerUser.id);

    // 2. Events: Event A (Primary) and Event B (Other Event)
    const eventA = await prisma.event.create({
      data: {
        organizerId: organizer.id,
        title: `Afrobeats Live Fest ${suffix}`,
        slug: `afrobeats-live-${suffix}`,
        startsAt: new Date(Date.now() + 24 * 3600 * 1000),
        endsAt: new Date(Date.now() + 48 * 3600 * 1000),
        status: EventStatus.PUBLISHED,
      },
    });
    createdEventIds.push(eventA.id);

    const eventB = await prisma.event.create({
      data: {
        organizerId: organizer.id,
        title: `Lagos Tech Summit ${suffix}`,
        slug: `lagos-tech-${suffix}`,
        startsAt: new Date(Date.now() + 72 * 3600 * 1000),
        endsAt: new Date(Date.now() + 96 * 3600 * 1000),
        status: EventStatus.PUBLISHED,
      },
    });
    createdEventIds.push(eventB.id);

    // Assign scanner to both events
    await prisma.staffAssignment.create({
      data: {
        userId: scannerUser.id,
        organizerId: organizer.id,
        eventId: eventA.id,
        isActive: true,
      },
    });

    await prisma.staffAssignment.create({
      data: {
        userId: scannerUser.id,
        organizerId: organizer.id,
        eventId: eventB.id,
        isActive: true,
      },
    });

    // 3. Ticket Tier for Event A
    const tierA = await prisma.ticketType.create({
      data: {
        eventId: eventA.id,
        name: "General Admission",
        price: 5000,
        totalCapacity: 500,
        availableCapacity: 490,
      },
    });

    const tierB = await prisma.ticketType.create({
      data: {
        eventId: eventB.id,
        name: "VIP Pass",
        price: 15000,
        totalCapacity: 100,
        availableCapacity: 95,
      },
    });

    // 4. Booking 1: Migrated Legacy Booking with 3 Tickets
    const legacyBookingRef1 = `1683374${suffix}`;
    const booking1 = await prisma.booking.create({
      data: {
        bookingReference: legacyBookingRef1,
        eventId: eventA.id,
        customerName: "Amaka Obi",
        customerEmail: `amaka-${suffix}@test.local`,
        totalAmount: 15000,
        status: BookingStatus.CONFIRMED,
        confirmedAt: new Date(),
        ticketsIssued: true,
        expectedTicketCount: 3,
      },
    });
    createdBookingIds.push(booking1.id);

    // Ticket 1: Valid
    const tkt1 = await prisma.individualTicket.create({
      data: {
        ticketNumber: `${legacyBookingRef1}-01`,
        secureHash: `hash-tkt-1-${suffix}`,
        signature: "legacy-sig-1",
        keyId: "legacy-v1",
        bookingId: booking1.id,
        ticketTypeId: tierA.id,
        eventId: eventA.id,
        attendeeName: "Amaka Obi",
        attendeeEmail: `amaka-${suffix}@test.local`,
        pricePaid: 5000,
        status: TicketStatus.VALID,
      },
    });

    // Ticket 2: Valid (for other event / second scan tests)
    const tkt2 = await prisma.individualTicket.create({
      data: {
        ticketNumber: `${legacyBookingRef1}-02`,
        secureHash: `hash-tkt-2-${suffix}`,
        signature: "legacy-sig-2",
        keyId: "legacy-v1",
        bookingId: booking1.id,
        ticketTypeId: tierA.id,
        eventId: eventA.id,
        attendeeName: "Chidi Obi",
        attendeeEmail: `chidi-${suffix}@test.local`,
        pricePaid: 5000,
        status: TicketStatus.VALID,
      },
    });

    // Ticket 3: Cancelled Ticket
    const tkt3 = await prisma.individualTicket.create({
      data: {
        ticketNumber: `${legacyBookingRef1}-03`,
        secureHash: `hash-tkt-3-${suffix}`,
        signature: "legacy-sig-3",
        keyId: "legacy-v1",
        bookingId: booking1.id,
        ticketTypeId: tierA.id,
        eventId: eventA.id,
        attendeeName: "Cancelled Guest",
        attendeeEmail: `cancelled-${suffix}@test.local`,
        pricePaid: 5000,
        status: TicketStatus.CANCELLED,
      },
    });

    // 5. Booking 2: For Concurrent Double-Scan Test
    const legacyBookingRef2 = `1683375${suffix}`;
    const booking2 = await prisma.booking.create({
      data: {
        bookingReference: legacyBookingRef2,
        eventId: eventA.id,
        customerName: "Emeka Okonkwo",
        customerEmail: `emeka-${suffix}@test.local`,
        totalAmount: 5000,
        status: BookingStatus.CONFIRMED,
        confirmedAt: new Date(),
        ticketsIssued: true,
        expectedTicketCount: 1,
      },
    });
    createdBookingIds.push(booking2.id);

    const concurrentTkt = await prisma.individualTicket.create({
      data: {
        ticketNumber: `${legacyBookingRef2}-01`,
        secureHash: `hash-concurrent-${suffix}`,
        signature: "legacy-sig-concurrent",
        keyId: "legacy-v1",
        bookingId: booking2.id,
        ticketTypeId: tierA.id,
        eventId: eventA.id,
        attendeeName: "Emeka Okonkwo",
        attendeeEmail: `emeka-${suffix}@test.local`,
        pricePaid: 5000,
        status: TicketStatus.VALID,
      },
    });

    // 6. Booking 3: Modern Booking with Ed25519 Cryptographic QR
    const modernBookingRef = `JMB-MOD-${suffix}`;
    const booking3 = await prisma.booking.create({
      data: {
        bookingReference: modernBookingRef,
        eventId: eventA.id,
        customerName: "Modern Attendee",
        customerEmail: `modern-${suffix}@test.local`,
        totalAmount: 5000,
        status: BookingStatus.CONFIRMED,
        confirmedAt: new Date(),
        ticketsIssued: true,
        expectedTicketCount: 1,
      },
    });
    createdBookingIds.push(booking3.id);

    const modernTktNumber = `TKT-${suffix.toUpperCase()}-MOD`;
    const modernCanonical = {
      ticketNumber: modernTktNumber,
      eventId: eventA.id,
      bookingId: booking3.id,
      ticketTypeId: tierA.id,
      keyId: testKeyId,
    };
    const modernSig = signTicketData(modernCanonical, privateKeyPem);
    const modernEd25519Ticket = await prisma.individualTicket.create({
      data: {
        ticketNumber: modernTktNumber,
        secureHash: `hash-modern-${suffix}`,
        signature: modernSig,
        keyId: testKeyId,
        bookingId: booking3.id,
        ticketTypeId: tierA.id,
        eventId: eventA.id,
        attendeeName: "Modern Attendee",
        attendeeEmail: `modern-${suffix}@test.local`,
        pricePaid: 5000,
        status: TicketStatus.VALID,
      },
    });

    const modernQrPayloadObj: TicketQRPayload = {
      v: 1,
      t: modernTktNumber,
      e: eventA.id,
      b: booking3.id,
      y: tierA.id,
      k: testKeyId,
      s: modernSig,
    };
    const modernQrString = Buffer.from(JSON.stringify(modernQrPayloadObj)).toString("base64url");

    const keyRegistryOverride = {
      trustedPublicKeysOverride: {
        [testKeyId]: publicKeyPem,
      },
      revokedKeyIds: [],
    };

    console.log("=== Fixtures successfully established ===\n");

    const scannerActor = { id: scannerUser.id, role: UserRole.STAFF_SCANNER };

    // =========================================================================
    // Scenario 1: Valid Legacy QR Ticket Check-In
    // =========================================================================
    console.log("[Test 1] Valid Legacy QR Ticket Check-In");
    const scanResult1 = await TicketScanService.verifyAndCheckInTicket(
      scannerActor,
      {
        eventId: eventA.id,
        qrPayload: `${legacyBookingRef1}__1`,
      }
    );

    assert(
      scanResult1.valid === true && scanResult1.outcome === "SUCCESS",
      "Scenario 1: Valid legacy QR ticket accepted and checked in"
    );
    assert(
      scanResult1.ticket.ticketNumber === `${legacyBookingRef1}-01`,
      "Scenario 1: Verified ticket number matches 1st ticket of legacy booking"
    );

    const freshTkt1 = await prisma.individualTicket.findUniqueOrThrow({
      where: { id: tkt1.id },
    });
    assert(
      freshTkt1.status === TicketStatus.USED && freshTkt1.checkedInAt !== null,
      "Scenario 1: Database status atomically transitioned to USED with checkedInAt"
    );

    const scanLog1 = await prisma.ticketScan.findFirst({
      where: { ticketId: tkt1.id, result: ScanResult.SUCCESS },
    });
    assert(
      Boolean(scanLog1),
      "Scenario 1: Successful TicketScan audit record created"
    );

    // =========================================================================
    // Scenario 2: Already-Used Legacy Ticket Rejection
    // =========================================================================
    console.log("\n[Test 2] Already-Used Legacy Ticket Rejection");
    let duplicateScanError: string | null = null;
    try {
      await TicketScanService.verifyAndCheckInTicket(scannerActor, {
        eventId: eventA.id,
        qrPayload: `${legacyBookingRef1}__1`,
      });
    } catch (err: unknown) {
      duplicateScanError = (err as { code?: string })?.code ?? "ERROR";
    }

    assert(
      duplicateScanError === "ALREADY_USED",
      "Scenario 2: Already-used legacy ticket rejected with code ALREADY_USED"
    );

    const alreadyUsedLogs = await prisma.ticketScan.findMany({
      where: { ticketId: tkt1.id, result: ScanResult.ALREADY_USED },
    });
    assert(
      alreadyUsedLogs.length > 0,
      "Scenario 2: ALREADY_USED scan failure logged in TicketScan table"
    );

    // =========================================================================
    // Scenario 3: Unknown Booking Reference Rejection
    // =========================================================================
    console.log("\n[Test 3] Unknown Booking Reference Rejection");
    let unknownRefError: string | null = null;
    try {
      await TicketScanService.verifyAndCheckInTicket(scannerActor, {
        eventId: eventA.id,
        qrPayload: "UNKNOWN_BOOKING_999999__1",
      });
    } catch (err: unknown) {
      unknownRefError = (err as { code?: string })?.code ?? "ERROR";
    }

    assert(
      unknownRefError === "TICKET_NOT_FOUND",
      "Scenario 3: Non-existent booking reference rejected with TICKET_NOT_FOUND"
    );

    // =========================================================================
    // Scenario 4: Invalid Ticket Index Rejections (Out of bounds & Zero)
    // =========================================================================
    console.log("\n[Test 4] Invalid Ticket Index Rejections");
    let outOfBoundsError: string | null = null;
    try {
      // Booking only has 3 tickets; index 99 is out of bounds
      await TicketScanService.verifyAndCheckInTicket(scannerActor, {
        eventId: eventA.id,
        qrPayload: `${legacyBookingRef1}__99`,
      });
    } catch (err: unknown) {
      outOfBoundsError = (err as { code?: string })?.code ?? "ERROR";
    }

    assert(
      outOfBoundsError === "INVALID_TICKET_INDEX",
      "Scenario 4a: Out of bounds ticket index (99 of 3) rejected with INVALID_TICKET_INDEX"
    );

    let zeroIndexError: string | null = null;
    try {
      await TicketScanService.verifyAndCheckInTicket(scannerActor, {
        eventId: eventA.id,
        qrPayload: `${legacyBookingRef1}__0`,
      });
    } catch (err: unknown) {
      zeroIndexError = (err as { code?: string })?.code ?? "ERROR";
    }

    assert(
      zeroIndexError === "INVALID_TICKET_INDEX",
      "Scenario 4b: Zero index (__0) rejected with INVALID_TICKET_INDEX"
    );

    // =========================================================================
    // Scenario 5: Malformed Legacy QR Formats
    // =========================================================================
    console.log("\n[Test 5] Malformed Legacy QR Formats");
    const malformedPayloads = [
      `${legacyBookingRef1}__abc`, // non-numeric
      `${legacyBookingRef1}__`,    // missing index
      `__1`,                        // missing booking ref
      `${legacyBookingRef1}___1`,   // triple underscore
    ];

    for (const malformed of malformedPayloads) {
      let malformedError: string | null = null;
      try {
        await TicketScanService.verifyAndCheckInTicket(scannerActor, {
          eventId: eventA.id,
          qrPayload: malformed,
        });
      } catch (err: unknown) {
        malformedError = (err as { code?: string })?.code ?? "ERROR";
      }

      assert(
        malformedError === "MALFORMED_QR",
        `Scenario 5: Malformed QR payload "${malformed}" rejected as MALFORMED_QR`
      );
    }

    // =========================================================================
    // Scenario 6: Ticket Belonging to Another Event (WRONG_EVENT)
    // =========================================================================
    console.log("\n[Test 6] Ticket Belonging to Another Event (WRONG_EVENT)");
    let wrongEventError: string | null = null;
    try {
      // Scanning Event A's ticket 2 under Event B
      await TicketScanService.verifyAndCheckInTicket(scannerActor, {
        eventId: eventB.id,
        qrPayload: `${legacyBookingRef1}__2`,
      });
    } catch (err: unknown) {
      wrongEventError = (err as { code?: string })?.code ?? "ERROR";
    }

    assert(
      wrongEventError === "WRONG_EVENT",
      "Scenario 6: Cross-event scan attempt rejected with WRONG_EVENT"
    );

    const wrongEventLogs = await prisma.ticketScan.findMany({
      where: { ticketId: tkt2.id, result: ScanResult.WRONG_EVENT },
    });
    assert(
      wrongEventLogs.length > 0,
      "Scenario 6: WRONG_EVENT scan attempt logged in TicketScan table"
    );

    // =========================================================================
    // Scenario 7: Cancelled / Ineligible Ticket Rejection
    // =========================================================================
    console.log("\n[Test 7] Cancelled / Ineligible Ticket Rejection");
    let cancelledError: string | null = null;
    try {
      await TicketScanService.verifyAndCheckInTicket(scannerActor, {
        eventId: eventA.id,
        qrPayload: `${legacyBookingRef1}__3`,
      });
    } catch (err: unknown) {
      cancelledError = (err as { code?: string })?.code ?? "ERROR";
    }

    assert(
      cancelledError === "TICKET_NOT_ACTIVE",
      "Scenario 7: Cancelled legacy ticket rejected with TICKET_NOT_ACTIVE"
    );

    const cancelledLogs = await prisma.ticketScan.findMany({
      where: { ticketId: tkt3.id, result: ScanResult.CANCELLED },
    });
    assert(
      cancelledLogs.length > 0,
      "Scenario 7: Cancelled scan attempt logged in TicketScan table"
    );

    // =========================================================================
    // Scenario 8: Simultaneous Duplicate Scans (Row Lock & Atomic Concurrency)
    // =========================================================================
    console.log("\n[Test 8] Simultaneous Duplicate Scans of Same Ticket");
    const concurrentPayload = `${legacyBookingRef2}__1`;

    const [resA, resB] = await Promise.allSettled([
      TicketScanService.verifyAndCheckInTicket(scannerActor, {
        eventId: eventA.id,
        qrPayload: concurrentPayload,
      }),
      TicketScanService.verifyAndCheckInTicket(scannerActor, {
        eventId: eventA.id,
        qrPayload: concurrentPayload,
      }),
    ]);

    const successes = [resA, resB].filter((r) => r.status === "fulfilled");
    const rejections = [resA, resB].filter((r) => r.status === "rejected");

    assert(
      successes.length === 1,
      "Scenario 8: Exactly one concurrent scan succeeded"
    );
    assert(
      rejections.length === 1,
      "Scenario 8: Exactly one concurrent scan was rejected"
    );

    if (rejections[0]?.status === "rejected") {
      const rejError = rejections[0].reason as { code?: string };
      assert(
        rejError.code === "ALREADY_USED",
        "Scenario 8: Rejected concurrent scan threw code ALREADY_USED"
      );
    }

    // =========================================================================
    // Scenario 9: Existing Ed25519 QR Ticket Still Scans Correctly
    // =========================================================================
    console.log("\n[Test 9] Existing Ed25519 QR Ticket Scans Correctly");
    const modernScanResult = await TicketScanService.verifyAndCheckInTicket(
      scannerActor,
      {
        eventId: eventA.id,
        qrPayload: modernQrString,
      },
      keyRegistryOverride
    );

    assert(
      modernScanResult.valid === true && modernScanResult.outcome === "SUCCESS",
      "Scenario 9: Modern Ed25519 signed QR ticket checked in successfully"
    );
    assert(
      modernScanResult.ticket.ticketNumber === modernTktNumber,
      "Scenario 9: Modern ticket number returned accurately"
    );

    // =========================================================================
    // Scenario 10: Existing Ed25519 Duplicate-Scan Protection Still Works
    // =========================================================================
    console.log("\n[Test 10] Existing Ed25519 Duplicate-Scan Protection");
    let modernDupError: string | null = null;
    try {
      await TicketScanService.verifyAndCheckInTicket(
        scannerActor,
        {
          eventId: eventA.id,
          qrPayload: modernQrString,
        },
        keyRegistryOverride
      );
    } catch (err: unknown) {
      modernDupError = (err as { code?: string })?.code ?? "ERROR";
    }

    assert(
      modernDupError === "ALREADY_USED",
      "Scenario 10: Duplicate scan of Ed25519 ticket rejected with ALREADY_USED"
    );

    console.log("\n=================================================================");
    console.log(`  SUITE COMPLETE: ${passed} PASSED, ${failed} FAILED`);
    console.log("=================================================================\n");

    if (failed > 0) {
      throw new Error(`Legacy scanner compatibility suite failed: ${failed} failure(s)`);
    }
  } finally {
    // Clean up test data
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

runLegacyScannerSuite().catch((err) => {
  console.error("Test execution failed:", err);
  process.exit(1);
});
