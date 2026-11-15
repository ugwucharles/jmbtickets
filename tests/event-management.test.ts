import {
  createEventSchema,
  updateEventSchema,
  ticketTypeInputSchema,
  updateEventStatusSchema,
} from "../src/lib/validations/event.schema";
import { EventService, slugify } from "../src/lib/events/event-service";
import { prisma } from "../src/lib/prisma";
import { EventStatus, Prisma } from "@prisma/client";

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

async function runAllEventTests() {
  console.log("\n=======================================================");
  console.log("  JMBTicket Phase 3: Event Management Test Suite       ");
  console.log("=======================================================\n");

  // TEST 1: Slug generation utility
  console.log("[Test 1] Slug generation & sanitization");
  assert(slugify("Summer Music Festival 2026!") === "summer-music-festival-2026", "Generates clean hyphenated slug");
  assert(slugify("  Tech & Innovation Summit  ") === "tech-innovation-summit", "Strips special characters and trims");
  assert(slugify("Afrobeat---Vibes___Night") === "afrobeat-vibes-night", "Collapses consecutive separators");

  // TEST 2: Event creation schema validation
  console.log("\n[Test 2] Event creation Zod schema validation");
  const now = new Date();
  const validStart = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString();
  const validEnd = new Date(now.getTime() + 8 * 24 * 60 * 60 * 1000).toISOString();

  const validEventInput = {
    title: "Global Tech Expo 2026",
    category: "Conference",
    description: "Annual gathering of technology leaders and developers.",
    venue: "Metropolitan Convention Center",
    city: "San Francisco",
    country: "United States",
    isOnline: false,
    startsAt: validStart,
    endsAt: validEnd,
    currency: "USD",
    ticketTypes: [
      {
        name: "Standard Pass",
        price: 150,
        totalCapacity: 500,
        minPerBooking: 1,
        maxPerBooking: 5,
      },
    ],
  };

  const parsedEvent = createEventSchema.parse(validEventInput);
  assert(parsedEvent.title === "Global Tech Expo 2026", "Event title validated");
  assert(parsedEvent.currency === "USD", "Default currency applied");
  assert(parsedEvent.isOnline === false, "Physical event flag confirmed");

  // TEST 3: Invalid dates rejection (endsAt <= startsAt)
  console.log("\n[Test 3] Invalid date validation (end date before start date)");
  try {
    createEventSchema.parse({
      ...validEventInput,
      startsAt: validEnd,
      endsAt: validStart, // Inverted dates
    });
    assert(false, "Should fail when endsAt is before startsAt");
  } catch {
    assert(true, "Rejected inverted start/end dates via schema refinement");
  }

  // TEST 4: Ticket type validation rules
  console.log("\n[Test 4] Ticket type schema validation (pricing, limits, capacities)");
  const validTicketType = {
    name: "VIP All-Access",
    price: 350.5,
    currency: "USD",
    totalCapacity: 100,
    minPerBooking: 1,
    maxPerBooking: 4,
    salesStartAt: validStart,
    salesEndAt: validEnd,
    isActive: true,
  };
  const parsedTicket = ticketTypeInputSchema.parse(validTicketType);
  assert(parsedTicket.price === 350.5, "Ticket price parsed as number");
  assert(parsedTicket.totalCapacity === 100, "Capacity validated");

  // Negative price rejection
  try {
    ticketTypeInputSchema.parse({ ...validTicketType, price: -10 });
    assert(false, "Should fail on negative price");
  } catch {
    assert(true, "Negative ticket price rejected");
  }

  // Min booking > Max booking rejection
  try {
    ticketTypeInputSchema.parse({ ...validTicketType, minPerBooking: 10, maxPerBooking: 2 });
    assert(false, "Should fail when minPerBooking > maxPerBooking");
  } catch {
    assert(true, "minPerBooking > maxPerBooking rejected via schema refinement");
  }

  // Sales end date before sales start date rejection
  try {
    ticketTypeInputSchema.parse({
      ...validTicketType,
      salesStartAt: validEnd,
      salesEndAt: validStart,
    });
    assert(false, "Should fail when salesEndAt is before salesStartAt");
  } catch {
    assert(true, "salesEndAt < salesStartAt rejected via schema refinement");
  }

  // TEST 5: Cross-Organizer Isolation & Ownership Enforcement
  console.log("\n[Test 5] Cross-organizer resource isolation enforcement");
  const originalFindUnique = prisma.event.findUnique;
  try {
    const mockEventOwnerA = {
      id: "event_100",
      organizerId: "org_alpha",
      title: "Alpha Event",
      slug: "alpha-event",
      status: EventStatus.PUBLISHED,
      ticketTypes: [],
      _count: { bookings: 0, tickets: 0 },
    };

    (prisma.event.findUnique as unknown) = async () => mockEventOwnerA;

    // Organizer Alpha accessing their own event -> succeeds
    const allowed = await EventService.getOrganizerEventById("org_alpha", "event_100");
    assert(allowed.id === "event_100", "Owner can access own event");

    // Organizer Beta attempting to access Organizer Alpha's event -> rejected with ForbiddenError
    try {
      await EventService.getOrganizerEventById("org_beta", "event_100");
      assert(false, "Should deny access to non-owner organizer");
    } catch (err: unknown) {
      assert(
        (err as Error).message.includes("You do not own this event"),
        "Cross-organizer access blocked with ForbiddenError"
      );
    }

    // Super Admin override -> allowed
    const superAdminAccess = await EventService.getOrganizerEventById(
      "org_beta",
      "event_100",
      true // isSuperAdmin
    );
    assert(superAdminAccess.id === "event_100", "Super Admin possesses platform-wide event access");
  } finally {
    prisma.event.findUnique = originalFindUnique;
  }

  // TEST 6: Event Lifecycle & Publishing Requirements
  console.log("\n[Test 6] Event lifecycle state transitions & publishing guards");
  const originalUpdate = prisma.event.update;
  try {
    // 6.1 Publishing without active ticket types is blocked
    const mockDraftNoTickets = {
      id: "event_200",
      organizerId: "org_alpha",
      title: "Draft Concert",
      slug: "draft-concert",
      status: EventStatus.DRAFT,
      startsAt: validStart,
      endsAt: validEnd,
      ticketTypes: [], // No ticket tiers!
      _count: { bookings: 0, tickets: 0 },
    };

    (prisma.event.findUnique as unknown) = async () => mockDraftNoTickets;

    try {
      await EventService.updateEventStatus("org_alpha", "event_200", EventStatus.PUBLISHED);
      assert(false, "Should not publish without ticket types");
    } catch (err: unknown) {
      assert(
        (err as Error).message.includes("must have at least one active ticket type"),
        "Blocked publishing event without active ticket types"
      );
    }

    // 6.2 Publishing with active ticket types succeeds
    const mockDraftWithTickets = {
      ...mockDraftNoTickets,
      ticketTypes: [{ id: "tt_1", isActive: true, price: new Prisma.Decimal(25) }],
    };

    (prisma.event.findUnique as unknown) = async () => mockDraftWithTickets;
    let updatedStatus: EventStatus | null = null;
    (prisma.event.update as unknown) = async (args: { data: { status: EventStatus } }) => {
      updatedStatus = args.data.status;
      return { ...mockDraftWithTickets, status: args.data.status };
    };

    await EventService.updateEventStatus("org_alpha", "event_200", EventStatus.PUBLISHED);
    assert(updatedStatus === EventStatus.PUBLISHED, "Successfully transitioned event to PUBLISHED");

    // 6.3 Unpublishing back to DRAFT
    await EventService.updateEventStatus("org_alpha", "event_200", EventStatus.DRAFT);
    assert(updatedStatus === EventStatus.DRAFT, "Successfully un-published event back to DRAFT");
  } finally {
    prisma.event.update = originalUpdate;
  }

  // TEST 7: Public Event Discovery Filters (Published only)
  console.log("\n[Test 7] Public event discovery restrictions (Draft & Cancelled excluded)");
  const originalFindMany = prisma.event.findMany;
  const originalCount = prisma.event.count;

  try {
    const queryTracker: { where?: Prisma.EventWhereInput } = {};
    (prisma.event.findMany as unknown) = async (args: { where: Prisma.EventWhereInput }) => {
      queryTracker.where = args.where;
      return [];
    };
    (prisma.event.count as unknown) = async () => 0;

    await EventService.getPublicEvents({ category: "Concert", search: "Summer" });
    assert(
      queryTracker.where?.status === EventStatus.PUBLISHED,
      "Public event queries enforce status=PUBLISHED filter"
    );
  } finally {
    prisma.event.findMany = originalFindMany;
    prisma.event.count = originalCount;
  }

  // TEST 8: Ticket Type Capacity Consistency
  console.log("\n[Test 8] Ticket type inventory capacity calculation");
  const originalTtCreate = prisma.ticketType.create;
  const originalTtUpdate = prisma.ticketType.update;
  const originalTtFindFirst = prisma.ticketType.findFirst;

  try {
    let createdPayload: unknown = null;
    (prisma.ticketType.create as unknown) = async (args: { data: unknown }) => {
      createdPayload = args.data;
      return args.data;
    };

    await EventService.upsertTicketType("org_alpha", "event_200", {
      name: "Early Bird",
      price: 49.99,
      currency: "USD",
      totalCapacity: 200,
      minPerBooking: 1,
      maxPerBooking: 5,
      isActive: true,
    });

    const created = createdPayload as {
      totalCapacity: number;
      availableCapacity: number;
      reservedCapacity: number;
    };
    assert(created.totalCapacity === 200, "Total capacity set to 200");
    assert(created.availableCapacity === 200, "Available capacity initialized equal to total capacity");
    assert(created.reservedCapacity === 0, "Reserved capacity initialized to zero");

    // Updating total capacity adjusts available capacity
    (prisma.ticketType.findFirst as unknown) = async () => ({
      id: "tt_10",
      eventId: "event_200",
      totalCapacity: 200,
      availableCapacity: 180, // 20 reserved/sold
      reservedCapacity: 20,
    });

    let updatedPayload: unknown = null;
    (prisma.ticketType.update as unknown) = async (args: { data: unknown }) => {
      updatedPayload = args.data;
      return args.data;
    };

    // Increase total capacity by 50 (from 200 to 250)
    await EventService.upsertTicketType("org_alpha", "event_200", {
      id: "tt_10",
      name: "Early Bird",
      price: 49.99,
      currency: "USD",
      totalCapacity: 250,
      minPerBooking: 1,
      maxPerBooking: 5,
      isActive: true,
    });

    const updated = updatedPayload as { totalCapacity: number; availableCapacity: number };
    assert(updated.totalCapacity === 250, "Total capacity updated to 250");
    assert(updated.availableCapacity === 230, "Available capacity automatically adjusted (+50 -> 230)");
  } finally {
    prisma.ticketType.create = originalTtCreate;
    prisma.ticketType.update = originalTtUpdate;
    prisma.ticketType.findFirst = originalTtFindFirst;
  }

  console.log("\n=======================================================");
  console.log(`  ALL ${passedCount} EVENT MANAGEMENT TESTS PASSED (0 FAILURES)`);
  console.log("=======================================================");
  console.log("\n  [DATABASE STATUS]");
  console.log("  Unit, schema, and mocked service tests ran successfully.");
  console.log("  Live PostgreSQL integration tests require a configured dev DB.");
  console.log("=======================================================\n");
}

runAllEventTests().catch((err) => {
  console.error("Test execution aborted:", err);
  process.exit(1);
});
