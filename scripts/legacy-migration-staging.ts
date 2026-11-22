/**
 * ==============================================================================
 * JMBTickets — Staging Legacy Data Migration Engine
 * ==============================================================================
 *
 * SAFETY INVARIANTS:
 * 1. STRICTLY TARGETS STAGING: Enforces connection to Supabase project lfbuotxclwxmkqumsmhu.
 * 2. STRICTLY FORBIDS PRODUCTION: Throws immediately if connection string points to tdpdwyaxamdfesxeesfh.
 * 3. READ-ONLY ON SOURCE: Reads SQL dump locally via LegacyMigrationDryRunner.
 * 4. IDEMPOTENT: Uses upsert and unique constraints (email, bookingReference, slug).
 * 5. INVARIANT ENFORCEMENT:
 *    - Migrated organizers: isVerified = false.
 *    - 12 unverified bookings: requiresManualReview = true.
 *    - Legacy QR tickets: deterministic ticketNumber `${bookingReference}__${index}`.
 *    - Scanned legacy tickets: status = USED + historical TicketScan record.
 *
 * USAGE:
 *   npx tsx scripts/legacy-migration-staging.ts
 * ==============================================================================
 */

import fs from "fs";
import path from "path";
import crypto from "crypto";
import {
  PrismaClient,
  UserRole,
  EventStatus,
  FeePayer,
  BookingStatus,
  TicketStatus,
  PaymentStatus,
  PaymentProvider,
  ScanResult,
} from "@prisma/client";
import { LegacyMigrationDryRunner } from "./legacy-migration-dryrun";

// 1. Manually parse .env.staging
function parseEnvFile(filePath: string): Record<string, string> {
  const content = fs.readFileSync(filePath, "utf8");
  const result: Record<string, string> = {};
  for (const line of content.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const match = trimmed.match(/^([A-Za-z0-9_]+)=(.*)$/);
    if (match) {
      let val = match[2].trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      result[match[1]] = val;
    }
  }
  return result;
}

const stagingEnvPath = path.resolve(process.cwd(), ".env.staging");
if (!fs.existsSync(stagingEnvPath)) {
  console.error("FATAL: .env.staging not found. Staging migration cannot proceed.");
  process.exit(1);
}

const stagingEnv = parseEnvFile(stagingEnvPath);
const stagingDbUrl = stagingEnv.DATABASE_URL?.trim();
const stagingDirectUrl = stagingEnv.DIRECT_URL?.trim();

const effectiveStagingUrl = stagingDirectUrl || stagingDbUrl;

if (!effectiveStagingUrl) {
  console.error("FATAL: DATABASE_URL missing in .env.staging.");
  process.exit(1);
}

// 2. Strict Target Database Assertion
const STAGING_PROJECT_REF = "lfbuotxclwxmkqumsmhu";
const PROD_PROJECT_REF = "tdpdwyaxamdfesxeesfh";

if (!effectiveStagingUrl.includes(STAGING_PROJECT_REF)) {
  console.error(
    `FATAL: Target database URL does not point to staging project (${STAGING_PROJECT_REF}). Aborting for safety.`
  );
  process.exit(1);
}

if (effectiveStagingUrl.includes(PROD_PROJECT_REF)) {
  console.error(
    `FATAL: Target database URL matches PRODUCTION project (${PROD_PROJECT_REF})! Aborting immediately.`
  );
  process.exit(1);
}

console.log("=================================================================");
console.log("  JMBTickets — Legacy Data Migration (STAGING TARGET)");
console.log("=================================================================");
console.log(`Verified Staging Database: Supabase [${STAGING_PROJECT_REF}]`);
console.log("Using Direct Connection:", Boolean(stagingDirectUrl));
console.log("Production database safety guard: ACTIVE (Production is untouched)");
console.log("=================================================================\n");

const prisma = new PrismaClient({
  datasources: {
    db: {
      url: effectiveStagingUrl,
    },
  },
});

function slugify(text: string): string {
  return text
    .toLowerCase()
    .trim()
    .replace(/[^\w\s-]/g, "")
    .replace(/[\s_-]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

async function runStagingMigration() {
  const dumpFilePath = path.resolve(process.cwd(), "./legacy_prod_dump.sql");
  if (!fs.existsSync(dumpFilePath)) {
    console.error(`FATAL: legacy_prod_dump.sql not found at: ${dumpFilePath}`);
    process.exit(1);
  }

  console.log("Phase 1: Parsing legacy production SQL dump...");
  const runner = new LegacyMigrationDryRunner(dumpFilePath);
  await runner.parseDump();
  const legacyData = (runner as unknown as { stats: any }).stats;
  console.log(`Parsed ${legacyData.bookings.length} bookings, ${legacyData.events.length} events, ${legacyData.organizers.length} organizers.\n`);

  // =========================================================================
  // STEP 1: Migrate Users, Organizers, and Profiles
  // =========================================================================
  console.log("Phase 2: Migrating Users, Organizers, and Profiles...");

  const userIdByEmail = new Map<string, string>();
  const orgProfileIdByLegacyOrgId = new Map<string, string>();
  let systemScannerUserId: string | null = null;

  // 1A. Admins (2 legacy admins)
  for (const a of legacyData.admins) {
    const email = String(a.email || "").trim().toLowerCase();
    if (!email) continue;

    const firstName = String(a.first_name || "Admin").trim();
    const lastName = String(a.last_name || "User").trim();
    const passwordHash = String(a.password || "");

    const user = await prisma.user.upsert({
      where: { email },
      update: {
        firstName,
        lastName,
        role: UserRole.ADMIN,
        emailVerified: new Date(),
        isActive: true,
      },
      create: {
        email,
        firstName,
        lastName,
        passwordHash,
        role: UserRole.ADMIN,
        emailVerified: new Date(),
        isActive: true,
      },
    });
    userIdByEmail.set(email, user.id);
    if (!systemScannerUserId) systemScannerUserId = user.id;
  }

  // 1B. Organizers (34 legacy organizers)
  console.log(`  Migrating ${legacyData.organizers.length} organizers...`);
  let orgCount = 0;
  const orgInfoByOrgId = new Map<string, any>();
  for (const info of legacyData.organizerInfos) {
    const oId = String(info.organizer_id || "");
    const langId = Number(info.language_id || 1);
    if (!orgInfoByOrgId.has(oId) || langId === 1) {
      orgInfoByOrgId.set(oId, info);
    }
  }

  for (const o of legacyData.organizers) {
    orgCount++;
    const email = String(o.email || "").trim().toLowerCase();
    const legacyOrgId = String(o.id || "");
    if (!email) continue;

    const info = orgInfoByOrgId.get(legacyOrgId) || {};
    const orgName = String(info.name || o.username || `Organizer ${legacyOrgId}`).trim();
    const phone = String(o.phone || "").trim() || null;
    const passwordHash = String(o.password || "");

    const user = await prisma.user.upsert({
      where: { email },
      update: {
        role: UserRole.ORGANIZER,
        phone,
        emailVerified: new Date(),
        isActive: true,
      },
      create: {
        email,
        firstName: orgName.split(" ")[0] || "Organizer",
        lastName: orgName.split(" ").slice(1).join(" ") || "Host",
        passwordHash,
        phone,
        role: UserRole.ORGANIZER,
        emailVerified: new Date(),
        isActive: true,
      },
    });
    userIdByEmail.set(email, user.id);

    // Provision or update OrganizerProfile
    const baseSlug = slugify(orgName) || `org-${legacyOrgId}`;
    let profile = await prisma.organizerProfile.findUnique({
      where: { userId: user.id },
    });

    if (!profile) {
      let finalSlug = baseSlug;
      let counter = 1;
      while (await prisma.organizerProfile.findUnique({ where: { slug: finalSlug } })) {
        finalSlug = `${baseSlug}-${counter++}`;
      }

      profile = await prisma.organizerProfile.create({
        data: {
          userId: user.id,
          organizationName: orgName,
          slug: finalSlug,
          contactEmail: email,
          contactPhone: phone,
          // STRICT SAFETY RULE: Migrated organizers start unverified
          isVerified: false,
        },
      });
    }
    orgProfileIdByLegacyOrgId.set(legacyOrgId, profile.id);
    if (orgCount % 10 === 0 || orgCount === legacyData.organizers.length) {
      console.log(`    - Processed ${orgCount}/${legacyData.organizers.length} organizers...`);
    }
  }

  // 1C. Registered Customers (33 legacy customers)
  for (const c of legacyData.customers) {
    const email = String(c.email || "").trim().toLowerCase();
    if (!email) continue;

    if (!userIdByEmail.has(email)) {
      const firstName = String(c.fname || "Customer").trim();
      const lastName = String(c.lname || "User").trim();
      const phone = String(c.phone || "").trim() || null;
      const passwordHash = String(c.password || "");

      const user = await prisma.user.upsert({
        where: { email },
        update: {
          phone,
          emailVerified: new Date(),
        },
        create: {
          email,
          firstName,
          lastName,
          phone,
          passwordHash,
          role: UserRole.CUSTOMER,
          emailVerified: new Date(),
          isActive: true,
        },
      });
      userIdByEmail.set(email, user.id);
    }
  }

  console.log(`  ✓ Migrated Users and ${orgProfileIdByLegacyOrgId.size} Organizer Profiles.\n`);

  // =========================================================================
  // STEP 2: Migrate Events
  // =========================================================================
  console.log("Phase 3: Migrating Events...");

  const eventContentByEventId = new Map<string, any>();
  for (const ec of legacyData.eventContents) {
    const eId = String(ec.event_id || "");
    const langId = Number(ec.language_id || 1);
    if (!eventContentByEventId.has(eId) || langId === 1) {
      eventContentByEventId.set(eId, ec);
    }
  }

  const eventDateByEventId = new Map<string, any>();
  for (const ed of legacyData.eventDates) {
    const eId = String(ed.event_id || "");
    if (!eventDateByEventId.has(eId)) {
      eventDateByEventId.set(eId, ed);
    }
  }

  const eventIdByLegacyId = new Map<string, string>();
  const fallbackOrgProfile = await prisma.organizerProfile.findFirst();

  for (const ev of legacyData.events) {
    const legacyEventId = String(ev.id || "");
    const legacyOrgId = String(ev.organizer_id || "");
    const organizerId = orgProfileIdByLegacyOrgId.get(legacyOrgId) || fallbackOrgProfile!.id;

    const content = eventContentByEventId.get(legacyEventId) || {};
    const dateRecord = eventDateByEventId.get(legacyEventId) || {};

    const title = String(content.title || ev.title || `Event ${legacyEventId}`).trim();
    const description = String(content.description || ev.description || "").trim() || "No description provided.";
    const venue = String(content.address || content.city || ev.city || "Venue TBA").trim();
    const city = String(content.city || ev.city || "Lagos").trim();
    const country = String(content.country || ev.country || "Nigeria").trim();

    let startsAt = new Date();
    if (dateRecord.start_date || ev.start_date) {
      const d = new Date(dateRecord.start_date || ev.start_date);
      if (!isNaN(d.getTime())) startsAt = d;
    }

    let endsAt = new Date(startsAt.getTime() + 4 * 3600 * 1000);
    if (dateRecord.end_date || ev.end_date) {
      const d = new Date(dateRecord.end_date || ev.end_date);
      if (!isNaN(d.getTime())) endsAt = d;
    }

    const baseSlug = slugify(title) || `event-${legacyEventId}`;
    let finalSlug = baseSlug;
    let counter = 1;
    while (await prisma.event.findFirst({ where: { slug: finalSlug, NOT: { id: legacyEventId } } })) {
      finalSlug = `${baseSlug}-${counter++}`;
    }

    const feePayer = String(ev.fee_bearer || "").toLowerCase() === "organizer"
      ? FeePayer.ORGANIZER_PAYS
      : FeePayer.CUSTOMER_PAYS;

    let modernEvent = await prisma.event.findFirst({
      where: {
        OR: [
          { slug: finalSlug },
          { title, organizerId },
        ],
      },
    });

    const thumbFilename = String(ev.thumbnail || "").trim();
    const bannerUrl =
      thumbFilename &&
      fs.existsSync(path.resolve(process.cwd(), "public", "legacy-flyers", thumbFilename))
        ? `/legacy-flyers/${thumbFilename}`
        : null;

    if (!modernEvent) {
      modernEvent = await prisma.event.create({
        data: {
          organizerId,
          title,
          slug: finalSlug,
          description,
          venue,
          city,
          country,
          startsAt,
          endsAt,
          bannerUrl,
          status: EventStatus.PUBLISHED,
          feePayer,
          currency: "NGN",
        },
      });
    } else if (!modernEvent.bannerUrl && bannerUrl) {
      modernEvent = await prisma.event.update({
        where: { id: modernEvent.id },
        data: { bannerUrl },
      });
    }
    eventIdByLegacyId.set(legacyEventId, modernEvent.id);
  }

  console.log(`  ✓ Migrated ${eventIdByLegacyId.size} Events.\n`);

  // =========================================================================
  // STEP 3: Migrate Ticket Types (Tiers)
  // =========================================================================
  console.log("Phase 4: Migrating Ticket Types (Tiers)...");

  const ticketContentByTicketId = new Map<string, any>();
  for (const tc of legacyData.ticketContents) {
    const tId = String(tc.ticket_id || "");
    const langId = Number(tc.language_id || 1);
    if (!ticketContentByTicketId.has(tId) || langId === 1) {
      ticketContentByTicketId.set(tId, tc);
    }
  }

  const ticketTypeIdByLegacyId = new Map<string, string>();

  for (const t of legacyData.tickets) {
    const legacyTicketId = String(t.id || "");
    const legacyEventId = String(t.event_id || "");
    const modernEventId = eventIdByLegacyId.get(legacyEventId);

    if (!modernEventId) continue;

    const content = ticketContentByTicketId.get(legacyTicketId) || {};
    const name = String(content.title || t.pricing || "General Admission").trim();
    const price = Number(t.price || 0);
    const capacity = Number(t.total_ticket || t.ticket_available || 100);
    const available = Number(t.ticket_available || capacity);

    let ticketType = await prisma.ticketType.findFirst({
      where: {
        eventId: modernEventId,
        name,
      },
    });

    if (!ticketType) {
      ticketType = await prisma.ticketType.create({
        data: {
          eventId: modernEventId,
          name,
          price,
          currency: "NGN",
          totalCapacity: capacity,
          availableCapacity: available,
          reservedCapacity: 0,
          isActive: true,
        },
      });
    }
    ticketTypeIdByLegacyId.set(legacyTicketId, ticketType.id);
  }

  console.log(`  ✓ Migrated ${ticketTypeIdByLegacyId.size} Ticket Tiers.\n`);

  // =========================================================================
  // STEP 4: Migrate Bookings & Individual Tickets
  // =========================================================================
  console.log("Phase 5: Migrating Bookings & Generating Deterministic Tickets...");

  const txByBookingId = new Map<string, any>();
  const txByRef = new Map<string, any>();
  for (const tx of legacyData.transactions) {
    const bId = String(tx.booking_id || "").trim();
    const ref = String(tx.transcation_id || "").trim();
    if (bId) txByBookingId.set(bId, tx);
    if (ref) txByRef.set(ref, tx);
  }

  let totalMigratedBookings = 0;
  let totalMigratedTickets = 0;
  let totalHistoricalScans = 0;
  let manualReviewCount = 0;

  console.log(`  Migrating ${legacyData.bookings.length} bookings...`);
  let bookingLoopCount = 0;
  for (const b of legacyData.bookings) {
    bookingLoopCount++;
    const legacyBookingId = String(b.id || "");
    const legacyBookingRef = String(b.booking_id || b.booking_reference || legacyBookingId).trim();
    const legacyEventId = String(b.event_id || "");
    const modernEventId = eventIdByLegacyId.get(legacyEventId);

    if (!modernEventId) continue;

    const customerName = `${String(b.fname || "Guest")} ${String(b.lname || "")}`.trim() || "Guest Attendee";
    const customerEmail = String(b.email || "").trim().toLowerCase() || `guest-${legacyBookingRef}@test.local`;
    const customerPhone = String(b.phone || "").trim() || null;

    const price = Number(b.price || b.amount || 0);
    const quantity = Math.max(1, parseInt(String(b.quantity || 1), 10));
    const pStatus = String(b.paymentStatus || b.payment_status || "").trim().toLowerCase();
    const isFree = price === 0 || pStatus === "free";

    const matchingTx = txByBookingId.get(legacyBookingId) || txByRef.get(legacyBookingRef);
    const isUnverifiedPaid = !isFree && (pStatus === "completed" || pStatus === "1") && !matchingTx;

    let bookingStatus: BookingStatus = BookingStatus.CONFIRMED;
    let requiresManualReview = false;

    if (isUnverifiedPaid) {
      bookingStatus = BookingStatus.CONFIRMED;
      requiresManualReview = true;
      manualReviewCount++;
    } else if (pStatus === "pending" || pStatus === "0") {
      bookingStatus = BookingStatus.EXPIRED;
    }

    const totalAmount = price;
    const ticketSubtotalKobo = BigInt(Math.round(price * 100));
    const platformFeeKobo = BigInt(Math.round(Number(b.commission || 0) * 100));
    const organizerProceedsKobo = ticketSubtotalKobo > platformFeeKobo ? ticketSubtotalKobo - platformFeeKobo : BigInt(0);

    const firstTicketType = await prisma.ticketType.findFirst({
      where: { eventId: modernEventId },
    });

    if (!firstTicketType) continue;

    let bookingRecord = await prisma.booking.findUnique({
      where: { bookingReference: legacyBookingRef },
      include: { tickets: true },
    });

    if (!bookingRecord) {
      const guestAccessToken = crypto.randomUUID();

      bookingRecord = await prisma.booking.create({
        data: {
          bookingReference: legacyBookingRef,
          eventId: modernEventId,
          customerName,
          customerEmail,
          customerPhone,
          guestAccessToken,
          totalAmount,
          ticketSubtotalKobo,
          platformFeeKobo,
          customerTotalKobo: ticketSubtotalKobo,
          organizerProceedsKobo,
          currency: "NGN",
          status: bookingStatus,
          expectedTicketCount: quantity,
          ticketsIssued: true,
          ticketsIssuedAt: new Date(),
          requiresManualReview,
          confirmedAt: new Date(),
          items: {
            create: [
              {
                eventId: modernEventId,
                ticketTypeId: firstTicketType.id,
                quantity,
                unitPrice: price / quantity,
                subtotal: price,
              },
            ],
          },
        },
        include: { tickets: true },
      });
    }

    totalMigratedBookings++;

    if (bookingRecord.tickets.length === 0) {
      const isScannedBooking = Number(b.scan_status || 0) === 1 || Boolean(b.scanned_tickets);

      for (let i = 1; i <= quantity; i++) {
        const ticketNumber = `${legacyBookingRef}__${i}`;
        const secureHash = crypto.createHash("sha256").update(ticketNumber).digest("hex");

        const ticket = await prisma.individualTicket.create({
          data: {
            ticketNumber,
            secureHash,
            signature: "LEGACY_TICKET_MIGRATED",
            keyId: "legacy-v1",
            bookingId: bookingRecord.id,
            ticketTypeId: firstTicketType.id,
            eventId: modernEventId,
            attendeeName: customerName,
            attendeeEmail: customerEmail,
            pricePaid: price / quantity,
            faceValueKobo: BigInt(Math.round((price / quantity) * 100)),
            platformFeeKobo: platformFeeKobo / BigInt(quantity),
            organizerProceedsKobo: organizerProceedsKobo / BigInt(quantity),
            status: isScannedBooking ? TicketStatus.USED : TicketStatus.VALID,
            checkedInAt: isScannedBooking ? new Date() : null,
          },
        });

        totalMigratedTickets++;

        if (isScannedBooking && systemScannerUserId) {
          totalHistoricalScans++;
          await prisma.ticketScan.create({
            data: {
              ticketId: ticket.id,
              eventId: modernEventId,
              scannedById: systemScannerUserId,
              result: ScanResult.SUCCESS,
              notes: "Historical check-in from legacy platform migration (scan_status=1)",
            },
          });
        }
      }
    }

    // Record Payment transaction if completed and matchingTx exists
    if (!isFree && bookingStatus === BookingStatus.CONFIRMED && matchingTx) {
      const existingPayment = await prisma.payment.findFirst({
        where: { bookingId: bookingRecord.id },
      });

      if (!existingPayment) {
        const providerTxnId = String(matchingTx.transcation_id || legacyBookingRef);
        await prisma.payment.create({
          data: {
            bookingId: bookingRecord.id,
            amount: price,
            amountKobo: ticketSubtotalKobo,
            currency: "NGN",
            provider: PaymentProvider.PAYSTACK,
            providerTransactionId: providerTxnId,
            idempotencyKey: `legacy-pay-${legacyBookingRef}`,
            status: PaymentStatus.COMPLETED,
            verifiedAt: new Date(matchingTx.created_at || Date.now()),
          },
        });
      }
    }

    if (bookingLoopCount % 50 === 0 || bookingLoopCount === legacyData.bookings.length) {
      console.log(`    - Processed ${bookingLoopCount}/${legacyData.bookings.length} bookings...`);
    }
  }

  console.log(`  ✓ Migrated ${totalMigratedBookings} Bookings.`);
  console.log(`  ✓ Generated ${totalMigratedTickets} Individual Tickets.`);
  console.log(`  ✓ Recorded ${totalHistoricalScans} Historical Check-Ins.`);
  console.log(`  ✓ Flagged ${manualReviewCount} Unverified Bookings with requiresManualReview=true.\n`);

  // =========================================================================
  // STEP 5: Reconciliation Query Against Staging DB
  // =========================================================================
  console.log("Phase 6: Running Post-Migration Reconciliation Checks...");

  const [
    dbUserCount,
    dbOrgCount,
    dbEventCount,
    dbTierCount,
    dbBookingCount,
    dbTicketCount,
    dbUsedTicketCount,
    dbScanCount,
    dbManualReviewCount,
  ] = await Promise.all([
    prisma.user.count(),
    prisma.organizerProfile.count(),
    prisma.event.count(),
    prisma.ticketType.count(),
    prisma.booking.count(),
    prisma.individualTicket.count(),
    prisma.individualTicket.count({ where: { status: TicketStatus.USED } }),
    prisma.ticketScan.count(),
    prisma.booking.count({ where: { requiresManualReview: true } }),
  ]);

  console.log("\n=================================================================");
  console.log("  STAGING MIGRATION RECONCILIATION SUMMARY");
  console.log("=================================================================");
  console.log(`Total Staging Users:               ${dbUserCount}`);
  console.log(`Total Staging Organizer Profiles:  ${dbOrgCount}`);
  console.log(`Total Staging Events:              ${dbEventCount}`);
  console.log(`Total Staging Ticket Tiers:        ${dbTierCount}`);
  console.log(`Total Staging Bookings:            ${dbBookingCount}`);
  console.log(`Total Staging Individual Tickets:  ${dbTicketCount}`);
  console.log(`  - Valid Tickets:                 ${dbTicketCount - dbUsedTicketCount}`);
  console.log(`  - Used Tickets (Historical):     ${dbUsedTicketCount}`);
  console.log(`Total Staging Ticket Scans:        ${dbScanCount}`);
  console.log(`Bookings Flagged for Manual Review:${dbManualReviewCount}`);
  console.log("=================================================================\n");

  await prisma.$disconnect();
}

runStagingMigration().catch((err) => {
  console.error("FATAL: Staging migration failed with error:", err);
  prisma.$disconnect().finally(() => process.exit(1));
});
