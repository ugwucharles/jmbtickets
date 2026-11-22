import fs from "fs";
import path from "path";
import { PrismaClient, TicketStatus, UserRole } from "@prisma/client";
import { TicketScanService } from "../src/lib/tickets/ticket-scan-service";

function parseEnvFile(filePath: string): Record<string, string> {
  const result: Record<string, string> = {};
  if (!fs.existsSync(filePath)) return result;
  const content = fs.readFileSync(filePath, "utf-8");
  for (const line of content.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx > 0) {
      const key = trimmed.substring(0, eqIdx).trim();
      let val = trimmed.substring(eqIdx + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.substring(1, val.length - 1);
      }
      result[key] = val;
    }
  }
  return result;
}

async function verifyStaging() {
  const stagingEnv = parseEnvFile(path.join(process.cwd(), ".env.staging"));
  const stagingDbUrl = stagingEnv.DIRECT_URL || stagingEnv.DATABASE_URL;

  if (!stagingDbUrl || !stagingDbUrl.includes("lfbuotxclwxmkqumsmhu")) {
    throw new Error("Safety guard: target is not staging database lfbuotxclwxmkqumsmhu");
  }

  process.env.DATABASE_URL = stagingDbUrl;
  const prisma = new PrismaClient({
    datasources: { db: { url: stagingDbUrl } },
  });

  console.log("=================================================================");
  console.log("  VERIFYING STAGING MIGRATION & SCANNER COMPATIBILITY");
  console.log("=================================================================");

  // 1. Check unverified organizer invariant
  const unverifiedOrgCount = await prisma.organizerProfile.count({
    where: { isVerified: false },
  });
  console.log(`[PASS] Unverified Organizer Profiles count: ${unverifiedOrgCount} (Must be >= 34)`);
  if (unverifiedOrgCount < 34) {
    throw new Error("Expected at least 34 unverified organizers");
  }

  // 2. Check 12 unverified bookings flagged for manual review
  const manualReviewBookings = await prisma.booking.findMany({
    where: { requiresManualReview: true },
    select: { bookingReference: true, totalAmount: true, customerEmail: true },
  });
  console.log(`[PASS] Bookings flagged for manual review: ${manualReviewBookings.length} (Expected: 12)`);
  if (manualReviewBookings.length !== 12) {
    throw new Error(`Expected exactly 12 bookings flagged for manual review, found ${manualReviewBookings.length}`);
  }

  // 3. Find a valid (unused) migrated ticket to test live scanning
  const validTicket = await prisma.individualTicket.findFirst({
    where: {
      status: TicketStatus.VALID,
      keyId: "legacy-v1",
    },
    include: { booking: true, event: true },
  });

  if (!validTicket) {
    throw new Error("Could not find any VALID legacy-v1 ticket in staging");
  }

  console.log(`[FOUND] Valid legacy ticket for testing: ${validTicket.ticketNumber} on event: ${validTicket.event.title}`);

  // Find an admin scanner user
  const scannerUser = await prisma.user.findFirst({
    where: { role: UserRole.ADMIN },
  });
  if (!scannerUser) {
    throw new Error("No admin scanner user found");
  }

  const scannerActor = {
    id: scannerUser.id,
    role: scannerUser.role,
  };

  const legacyQrPayload = validTicket.ticketNumber; // e.g. "6a35384be7cf1__1"
  console.log(`Testing scan for QR payload: ${legacyQrPayload}`);

  // Test 1: Scan with wrong eventId (find another event)
  const anotherEvent = await prisma.event.findFirst({
    where: { id: { not: validTicket.eventId } },
  });
  if (anotherEvent) {
    try {
      await TicketScanService.verifyAndCheckInTicket(scannerActor, {
        qrPayload: legacyQrPayload,
        eventId: anotherEvent.id,
        deviceId: "Staging Test Device",
      });
      throw new Error("Expected WRONG_EVENT error, but scan succeeded");
    } catch (err: any) {
      if (err.code === "WRONG_EVENT" || err.message?.includes("different event")) {
        console.log(`[PASS] Wrong event rejection verified: ${err.message}`);
      } else {
        throw err;
      }
    }
  }

  // Test 2: Scan with correct eventId -> should succeed
  const validScanResult = await TicketScanService.verifyAndCheckInTicket(scannerActor, {
    qrPayload: legacyQrPayload,
    eventId: validTicket.eventId,
    deviceId: "Staging Test Device",
  });
  console.log(`[PASS] Valid check-in succeeded: outcome=${validScanResult.outcome}, ticketNumber=${validScanResult.ticket.ticketNumber}`);

  // Test 3: Scan same ticket again -> should fail with ALREADY_USED
  try {
    await TicketScanService.verifyAndCheckInTicket(scannerActor, {
      qrPayload: legacyQrPayload,
      eventId: validTicket.eventId,
      deviceId: "Staging Test Device",
    });
    throw new Error("Expected ALREADY_USED error, but scan succeeded");
  } catch (err: any) {
    if (err.code === "ALREADY_USED" || err.code === "ALREADY_CHECKED_IN" || err.message?.toLowerCase().includes("already used")) {
      console.log(`[PASS] Duplicate scan rejection verified: ${err.message}`);
    } else {
      throw err;
    }
  }

  // Test 4: Scan index out of bounds
  try {
    await TicketScanService.verifyAndCheckInTicket(scannerActor, {
      qrPayload: `${validTicket.booking.bookingReference}__999`,
      eventId: validTicket.eventId,
      deviceId: "Staging Test Device",
    });
    throw new Error("Expected INVALID_TICKET_INDEX error, but scan succeeded");
  } catch (err: any) {
    if (err.code === "INVALID_TICKET_INDEX" || err.code === "TICKET_NOT_FOUND" || err.message?.toLowerCase().includes("invalid ticket index")) {
      console.log(`[PASS] Out-of-bounds index rejection verified: ${err.message}`);
    } else {
      throw err;
    }
  }

  console.log("\n=================================================================");
  console.log("  ALL STAGING VERIFICATION & SCANNER TESTS PASSED PERFECTLY!");
  console.log("=================================================================\n");

  await prisma.$disconnect();
}

verifyStaging().catch((err) => {
  console.error("FATAL: Staging verification failed:", err);
  process.exit(1);
});
