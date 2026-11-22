import {
  PrismaClient,
  UserRole,
  EventStatus,
  BookingStatus,
  TicketStatus,
  PaymentProvider,
  Prisma,
} from "@prisma/client";
import { EventService, getOrCreateOrganizerProfile } from "../src/lib/events/event-service";
import {
  reserveInventoryAtomically,
  commitReservedInventory,
  releaseReservedInventory,
  restoreRefundedInventory,
} from "../src/lib/inventory/inventory-manager";
import {
  generateBookingReference,
  generateTicketNumber,
  generateSecureTicketHash,
} from "../src/lib/utils";
import {
  generateEd25519KeyPair,
  signTicketData,
  verifyTicketSignature,
} from "../src/lib/crypto/ticket-signer";
import { hashPassword } from "../src/lib/auth/password";

let passedCount = 0;
let failedCount = 0;

function assert(condition: boolean, message: string) {
  if (!condition) {
    failedCount++;
    console.error(`  ❌ FAILED: ${message}`);
    throw new Error(`Assertion failed: ${message}`);
  }
  passedCount++;
  console.log(`  ✓ PASSED: ${message}`);
}

const EXPECTED_TABLES = [
  "AuditLog",
  "Booking",
  "EmailVerificationToken",
  "Event",
  "IndividualTicket",
  "OrganizerBalance",
  "OrganizerProfile",
  "PasswordResetToken",
  "Payment",
  "PaymentAccount",
  "Payout",
  "Session",
  "StaffAssignment",
  "TicketScan",
  "TicketType",
  "User",
];

const EXPECTED_ENUMS = [
  "BookingStatus",
  "EventStatus",
  "PaymentProvider",
  "PaymentStatus",
  "PayoutStatus",
  "ScanResult",
  "TicketStatus",
  "UserRole",
];

async function runLiveDatabaseIntegrationTests() {
  console.log("\n==============================================================");
  console.log("  JMBTicket Live Supabase PostgreSQL Integration Test Suite   ");
  console.log("==============================================================\n");

  const prisma = new PrismaClient();
  // Separate PrismaClient instances for genuine multi-connection concurrency testing
  const concurrentClientA = new PrismaClient();
  const concurrentClientB = new PrismaClient();

  const testRunId = Date.now().toString(36);
  const createdUserIds: string[] = [];
  const createdEventIds: string[] = [];
  const createdBookingIds: string[] = [];
  const createdPaymentAccountIds: string[] = [];

  try {
    // -------------------------------------------------------------------------
    // TEST 1: Verify Live Database Connectivity & PostgreSQL Catalog Objects
    // -------------------------------------------------------------------------
    console.log("[Test 1] Live PostgreSQL connectivity, tables, enums, indexes & foreign keys");
    const dbInfo = await prisma.$queryRawUnsafe<
      Array<{ db: string; usr: string; ver: string }>
    >("SELECT current_database() as db, current_user as usr, version() as ver");
    assert(dbInfo[0]?.db === "postgres", `Connected to Supabase database "${dbInfo[0]?.db}"`);
    assert(
      dbInfo[0]?.ver.includes("PostgreSQL"),
      `Verified live engine: ${dbInfo[0]?.ver.split(",")[0]}`
    );

    const tablesResult = await prisma.$queryRawUnsafe<Array<{ table_name: string }>>(
      "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY table_name"
    );
    const actualTables = tablesResult.map((t) => t.table_name);
    for (const expectedTable of EXPECTED_TABLES) {
      assert(
        actualTables.includes(expectedTable),
        `Table "${expectedTable}" exists in public schema`
      );
    }
    assert(
      actualTables.includes("_prisma_migrations"),
      `Table "_prisma_migrations" exists in public schema`
    );

    const enumsResult = await prisma.$queryRawUnsafe<Array<{ typname: string }>>(
      "SELECT t.typname FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace WHERE n.nspname = 'public' AND t.typtype = 'e' ORDER BY t.typname"
    );
    const actualEnums = enumsResult.map((e) => e.typname);
    for (const expectedEnum of EXPECTED_ENUMS) {
      assert(
        actualEnums.includes(expectedEnum),
        `Enum "${expectedEnum}" exists in public schema`
      );
    }

    const indexesResult = await prisma.$queryRawUnsafe<Array<{ indexname: string }>>(
      "SELECT indexname FROM pg_indexes WHERE schemaname = 'public'"
    );
    const indexNames = indexesResult.map((i) => i.indexname);
    assert(indexNames.includes("User_email_key"), "Unique index User_email_key exists");
    assert(indexNames.includes("Event_slug_key"), "Unique index Event_slug_key exists");
    assert(
      indexNames.includes("Booking_bookingReference_key"),
      "Unique index Booking_bookingReference_key exists"
    );
    assert(
      indexNames.includes("IndividualTicket_ticketNumber_key"),
      "Unique index IndividualTicket_ticketNumber_key exists"
    );
    assert(
      indexNames.includes("IndividualTicket_secureHash_key"),
      "Unique index IndividualTicket_secureHash_key exists"
    );

    const fkResult = await prisma.$queryRawUnsafe<Array<{ constraint_name: string }>>(
      "SELECT constraint_name FROM information_schema.table_constraints WHERE table_schema = 'public' AND constraint_type = 'FOREIGN KEY'"
    );
    assert(
      fkResult.length >= 20,
      `Verified ${fkResult.length} foreign key constraints in public schema`
    );

    // -------------------------------------------------------------------------
    // TEST 2: User Creation and Retrieval
    // -------------------------------------------------------------------------
    console.log("\n[Test 2] Live User creation and retrieval");
    const passwordHash = await hashPassword("IntegrationTestPass123");

    const organizerUser = await prisma.user.create({
      data: {
        email: `org.${testRunId}@jmbticket.test`,
        firstName: "Chinedu",
        lastName: "Okafor",
        phone: "+2348012345678",
        passwordHash,
        role: UserRole.ORGANIZER,
        emailVerified: new Date(),
      },
    });
    createdUserIds.push(organizerUser.id);

    const customerUser = await prisma.user.create({
      data: {
        email: `cust.${testRunId}@jmbticket.test`,
        firstName: "Amina",
        lastName: "Bello",
        phone: "+2348098765432",
        passwordHash,
        role: UserRole.CUSTOMER,
        emailVerified: new Date(),
      },
    });
    createdUserIds.push(customerUser.id);

    const fetchedCustomer = await prisma.user.findUnique({
      where: { id: customerUser.id },
    });
    assert(fetchedCustomer !== null, "Retrieved customer user from PostgreSQL");
    assert(
      fetchedCustomer?.email === `cust.${testRunId}@jmbticket.test`,
      "Customer email persisted and retrieved accurately"
    );
    assert(fetchedCustomer?.role === UserRole.CUSTOMER, "Customer default role is CUSTOMER");

    // -------------------------------------------------------------------------
    // TEST 3: Organizer Creation
    // -------------------------------------------------------------------------
    console.log("\n[Test 3] Live OrganizerProfile creation & isolation");
    const organizerProfile = await getOrCreateOrganizerProfile(organizerUser.id);
    await prisma.organizerProfile.update({
      where: { id: organizerProfile.id },
      data: { isVerified: true },
    });
    const paystackAccount = await prisma.paymentAccount.create({
      data: {
        organizerId: organizerProfile.id,
        provider: PaymentProvider.PAYSTACK,
        providerAccountId: `ACCT_test_${testRunId}`,
        accountName: "Chinedu Events",
        accountNumberLast4: "1234",
        bankName: "Access Bank",
        currency: "NGN",
        isVerified: true,
        isPayoutEligible: true,
        isDefault: true,
      },
    });
    createdPaymentAccountIds.push(paystackAccount.id);
    assert(Boolean(organizerProfile.id), "Created OrganizerProfile in PostgreSQL");
    assert(
      organizerProfile.userId === organizerUser.id,
      "OrganizerProfile linked to organizer User via foreign key"
    );

    // Confirm Customer cannot create an OrganizerProfile against live DB
    try {
      await getOrCreateOrganizerProfile(customerUser.id);
      assert(false, "Customer should be blocked from creating an OrganizerProfile");
    } catch (err: unknown) {
      assert(
        (err as { statusCode?: number }).statusCode === 403,
        "Live DB verified: CUSTOMER blocked from getOrCreateOrganizerProfile (HTTP 403)"
      );
    }

    // -------------------------------------------------------------------------
    // TEST 4: Event Creation & Ticket Type Creation (with NGN Default Currency)
    // -------------------------------------------------------------------------
    console.log("\n[Test 4] Live Event & TicketType creation (NGN currency & Decimal precision)");
    const now = new Date();
    const startsAt = new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000).toISOString();
    const endsAt = new Date(now.getTime() + 15 * 24 * 60 * 60 * 1000).toISOString();

    const createdEvent = await EventService.createEvent(organizerProfile.id, {
      title: `Lagos Afrobeats Live ${testRunId}`,
      category: "Concert",
      description: "Live integration test concert at Eko Atlantic.",
      venue: "Eko Atlantic Energy City",
      city: "Lagos",
      country: "Nigeria",
      isOnline: false,
      startsAt,
      endsAt,
      currency: "NGN",
      status: EventStatus.PUBLISHED,
      ticketTypes: [
        {
          name: "Regular Standing",
          description: "General standing area",
          price: 15000.5,
          currency: "NGN",
          totalCapacity: 50,
          minPerBooking: 1,
          maxPerBooking: 5,
          isActive: true,
        },
        {
          name: "VIP Table Pass",
          description: "Fast-track VIP lounge access",
          price: 75000,
          currency: "NGN",
          totalCapacity: 5,
          minPerBooking: 1,
          maxPerBooking: 4,
          isActive: true,
        },
      ],
    });
    createdEventIds.push(createdEvent.id);

    assert(createdEvent.currency === "NGN", "Event stored in PostgreSQL with currency NGN");
    assert(createdEvent.status === EventStatus.PUBLISHED, "Event status stored as PUBLISHED");
    assert(createdEvent.ticketTypes.length === 2, "Both initial TicketType records created in transaction");

    const regularTier = createdEvent.ticketTypes.find((t) => t.name === "Regular Standing")!;
    const vipTier = createdEvent.ticketTypes.find((t) => t.name === "VIP Table Pass")!;

    assert(
      regularTier.price.toFixed(2) === "15000.50",
      "PostgreSQL DECIMAL(10,2) stored exact price 15000.50 without float error"
    );
    assert(
      regularTier.availableCapacity === 50 && regularTier.reservedCapacity === 0,
      "Regular tier capacity initialized (50 available, 0 reserved)"
    );
    assert(
      vipTier.availableCapacity === 5 && vipTier.reservedCapacity === 0,
      "VIP tier capacity initialized (5 available, 0 reserved)"
    );

    // -------------------------------------------------------------------------
    // TEST 5: Booking Creation & IndividualTicket Relationships
    // -------------------------------------------------------------------------
    console.log("\n[Test 5] Live Booking creation & IndividualTicket relationships");
    const { privateKeyPem, publicKeyPem } = generateEd25519KeyPair();

    const booking = await prisma.$transaction(async (tx) => {
      // Reserve 2 Regular Standing tickets atomically
      await reserveInventoryAtomically(tx, [
        { ticketTypeId: regularTier.id, quantity: 2 },
      ]);

      const newBooking = await tx.booking.create({
        data: {
          bookingReference: generateBookingReference(),
          userId: customerUser.id,
          eventId: createdEvent.id,
          totalAmount: new Prisma.Decimal("30001.00"),
          currency: "NGN",
          status: BookingStatus.CONFIRMED,
          expiresAt: new Date(Date.now() + 15 * 60 * 1000),
        },
      });

      for (let i = 1; i <= 2; i++) {
        const ticketNumber = generateTicketNumber();
        const secureHash = generateSecureTicketHash(
          ticketNumber,
          createdEvent.id,
          "integration-test-salt-secret"
        );
        const signature = signTicketData(
          {
            ticketNumber,
            eventId: createdEvent.id,
            bookingId: newBooking.id,
            ticketTypeId: regularTier.id,
            keyId: "v1",
          },
          privateKeyPem
        );

        await tx.individualTicket.create({
          data: {
            ticketNumber,
            secureHash,
            signature,
            keyId: "v1",
            bookingId: newBooking.id,
            ticketTypeId: regularTier.id,
            eventId: createdEvent.id,
            attendeeName: `Attendee #${i}`,
            attendeeEmail: `attendee${i}.${testRunId}@jmbticket.test`,
            pricePaid: regularTier.price,
            status: TicketStatus.VALID,
          },
        });
      }

      // Commit the reserved inventory upon confirmation
      await commitReservedInventory(tx, [
        { ticketTypeId: regularTier.id, quantity: 2 },
      ]);

      return newBooking;
    });
    createdBookingIds.push(booking.id);

    const bookingWithTickets = await prisma.booking.findUnique({
      where: { id: booking.id },
      include: {
        user: true,
        event: true,
        tickets: {
          include: {
            ticketType: true,
          },
        },
      },
    });

    assert(bookingWithTickets !== null, "Booking persisted and retrieved with relations");
    assert(bookingWithTickets?.currency === "NGN", "Booking currency is NGN");
    assert(
      bookingWithTickets?.tickets.length === 2,
      "Booking contains 2 related IndividualTicket records"
    );
    for (const ticket of bookingWithTickets!.tickets) {
      const isSigValid = verifyTicketSignature(
        {
          ticketNumber: ticket.ticketNumber,
          eventId: ticket.eventId,
          bookingId: ticket.bookingId,
          ticketTypeId: ticket.ticketTypeId,
          keyId: ticket.keyId,
        },
        ticket.signature,
        publicKeyPem
      );
      assert(
        isSigValid,
        `IndividualTicket ${ticket.ticketNumber} Ed25519 signature verified against public key`
      );
    }

    const regularAfterBooking = await prisma.ticketType.findUniqueOrThrow({
      where: { id: regularTier.id },
    });
    assert(
      regularAfterBooking.availableCapacity === 48 &&
        regularAfterBooking.reservedCapacity === 0,
      "Regular tier inventory after 2 committed tickets: availableCapacity=48, reservedCapacity=0"
    );

    // -------------------------------------------------------------------------
    // TEST 6: Transaction Rollback Integrity
    // -------------------------------------------------------------------------
    console.log("\n[Test 6] Live PostgreSQL transaction rollback integrity");
    try {
      await prisma.$transaction(async (tx) => {
        await reserveInventoryAtomically(tx, [
          { ticketTypeId: regularTier.id, quantity: 3 },
        ]);

        // Verify inside transaction that availableCapacity was decremented to 45
        const midTxTier = await tx.ticketType.findUniqueOrThrow({
          where: { id: regularTier.id },
        });
        assert(
          midTxTier.availableCapacity === 45 && midTxTier.reservedCapacity === 3,
          "Inside uncommitted transaction: availableCapacity=45, reservedCapacity=3"
        );

        // Force transaction abort
        throw new Error("SIMULATED_DOWNSTREAM_FAILURE_TRIGGERING_ROLLBACK");
      });
      assert(false, "Transaction should have thrown and rolled back");
    } catch (err: unknown) {
      assert(
        (err as Error).message === "SIMULATED_DOWNSTREAM_FAILURE_TRIGGERING_ROLLBACK",
        "Transaction aborted on downstream error"
      );
    }

    const regularAfterRollback = await prisma.ticketType.findUniqueOrThrow({
      where: { id: regularTier.id },
    });
    assert(
      regularAfterRollback.availableCapacity === 48 &&
        regularAfterRollback.reservedCapacity === 0,
      "PostgreSQL rolled back inventory completely: availableCapacity=48, reservedCapacity=0"
    );

    // -------------------------------------------------------------------------
    // TEST 7: Inventory Reservation, Release, Refund & Capacity Constraints
    // -------------------------------------------------------------------------
    console.log("\n[Test 7] Live Inventory reservation, release, and capacity reduction protection");
    // Reserve 3 tickets and hold them
    await prisma.$transaction(async (tx) => {
      await reserveInventoryAtomically(tx, [
        { ticketTypeId: regularTier.id, quantity: 3 },
      ]);
    });

    const regularWithHold = await prisma.ticketType.findUniqueOrThrow({
      where: { id: regularTier.id },
    });
    assert(
      regularWithHold.availableCapacity === 45 &&
        regularWithHold.reservedCapacity === 3,
      "After holding 3 tickets: availableCapacity=45, reservedCapacity=3 (total allocated=5)"
    );

    // Attempt to reduce totalCapacity to 4 (below 2 sold + 3 reserved = 5 allocated) -> MUST FAIL
    try {
      await EventService.upsertTicketType(organizerProfile.id, createdEvent.id, {
        id: regularTier.id,
        name: regularTier.name,
        price: 15000.5,
        currency: "NGN",
        totalCapacity: 4, // < 5 allocated!
        minPerBooking: 1,
        maxPerBooking: 5,
        isActive: true,
      });
      assert(false, "Should block reducing totalCapacity below 5 (2 sold + 3 reserved)");
    } catch (err: unknown) {
      assert(
        (err as { code?: string }).code === "CAPACITY_BELOW_COMMITTED",
        "Live DB prevented reducing totalCapacity below sold + reserved (5)"
      );
    }

    // Release the 3 held tickets back to availableCapacity
    await prisma.$transaction(async (tx) => {
      await releaseReservedInventory(tx, [
        { ticketTypeId: regularTier.id, quantity: 3 },
      ]);
    });

    const regularAfterRelease = await prisma.ticketType.findUniqueOrThrow({
      where: { id: regularTier.id },
    });
    assert(
      regularAfterRelease.availableCapacity === 48 &&
        regularAfterRelease.reservedCapacity === 0,
      "After releasing 3 held tickets: availableCapacity=48, reservedCapacity=0"
    );

    // Verify restoreRefundedInventory is disabled under strict no-refund policy
    let refundBlocked = false;
    try {
      await prisma.$transaction(async (tx) => {
        await restoreRefundedInventory(tx, [
          { ticketTypeId: regularTier.id, quantity: 1 },
        ]);
      });
    } catch (err: unknown) {
      if ((err as { code?: string }).code === "REFUNDS_NOT_SUPPORTED") {
        refundBlocked = true;
      }
    }
    assert(
      refundBlocked,
      "restoreRefundedInventory blocked under strict no-refund policy (REFUNDS_NOT_SUPPORTED)"
    );

    // -------------------------------------------------------------------------
    // TEST 8: Multi-Connection Concurrent Inventory Updates (VIP Tier: 5 total)
    // -------------------------------------------------------------------------
    console.log(
      "\n[Test 8] Live multi-connection concurrent inventory race test (2 separate PrismaClient pools)"
    );
    // VIP Tier has totalCapacity = 5, availableCapacity = 5, maxPerBooking = 4.
    // Both concurrentClientA and concurrentClientB attempt to reserve 4 VIP tickets simultaneously.
    const [raceResultA, raceResultB] = await Promise.allSettled([
      concurrentClientA.$transaction((tx) =>
        reserveInventoryAtomically(tx, [{ ticketTypeId: vipTier.id, quantity: 4 }])
      ),
      concurrentClientB.$transaction((tx) =>
        reserveInventoryAtomically(tx, [{ ticketTypeId: vipTier.id, quantity: 4 }])
      ),
    ]);

    const fulfilledCount = [raceResultA, raceResultB].filter(
      (r) => r.status === "fulfilled"
    ).length;
    const rejectedCount = [raceResultA, raceResultB].filter(
      (r) => r.status === "rejected"
    ).length;

    assert(
      fulfilledCount === 1 && rejectedCount === 1,
      `Multi-connection race condition prevented overselling: ${fulfilledCount} succeeded, ${rejectedCount} rejected`
    );

    const vipAfterRace = await prisma.ticketType.findUniqueOrThrow({
      where: { id: vipTier.id },
    });
    assert(
      vipAfterRace.availableCapacity === 1 && vipAfterRace.reservedCapacity === 4,
      `VIP inventory remained strictly consistent in PostgreSQL: availableCapacity=${vipAfterRace.availableCapacity}, reservedCapacity=${vipAfterRace.reservedCapacity}`
    );

    console.log("\n==============================================================");
    console.log(
      `  ALL ${passedCount} LIVE SUPABASE POSTGRESQL INTEGRATION TESTS PASSED`
    );
    console.log("==============================================================\n");
  } finally {
    // Clean up all integration test records in dependency order
    try {
      if (createdBookingIds.length > 0) {
        await prisma.individualTicket.deleteMany({
          where: { bookingId: { in: createdBookingIds } },
        });
        await prisma.booking.deleteMany({
          where: { id: { in: createdBookingIds } },
        });
      }
      if (createdEventIds.length > 0) {
        await prisma.event.deleteMany({
          where: { id: { in: createdEventIds } },
        });
      }
      if (createdPaymentAccountIds.length > 0) {
        await prisma.paymentAccount.deleteMany({
          where: { id: { in: createdPaymentAccountIds } },
        });
      }
      if (createdUserIds.length > 0) {
        await prisma.user.deleteMany({
          where: { id: { in: createdUserIds } },
        });
      }
      console.log("  [CLEANUP] All temporary integration test records removed cleanly.\n");
    } finally {
      await prisma.$disconnect();
      await concurrentClientA.$disconnect();
      await concurrentClientB.$disconnect();
    }
  }
}

runLiveDatabaseIntegrationTests().catch((err) => {
  console.error("Live database integration test failed:", err);
  process.exit(1);
});
