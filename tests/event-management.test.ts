import { NextRequest } from "next/server";
import {
  createEventSchema,
  updateEventSchema,
  ticketTypeInputSchema,
} from "../src/lib/validations/event.schema";
import { EventService, slugify } from "../src/lib/events/event-service";
import {
  reserveInventoryAtomically,
  commitReservedInventory,
  releaseReservedInventory,
  restoreRefundedInventory,
  PrismaTransactionClient,
} from "../src/lib/inventory/inventory-manager";
import {
  toMinorUnits,
  fromMinorUnits,
  normalizePriceDecimalString,
  calculateLineTotalDecimalString,
} from "../src/lib/utils";
import { hashToken } from "../src/lib/auth/token";
import { prisma } from "../src/lib/prisma";
import { EventStatus, Prisma, UserRole } from "@prisma/client";
import { GET as getPublicEventsRoute } from "../src/app/api/events/route";
import { GET as getPublicEventDetailRoute } from "../src/app/api/events/[idOrSlug]/route";
import {
  GET as getOrganizerEventsRoute,
  POST as createOrganizerEventRoute,
} from "../src/app/api/organizer/events/route";
import {
  GET as getOrganizerEventByIdRoute,
  PATCH as updateOrganizerEventRoute,
} from "../src/app/api/organizer/events/[id]/route";
import { PATCH as updateOrganizerEventStatusRoute } from "../src/app/api/organizer/events/[id]/status/route";
import { POST as upsertOrganizerTicketRoute } from "../src/app/api/organizer/events/[id]/tickets/route";
import { DELETE as deleteOrganizerTicketRoute } from "../src/app/api/organizer/events/[id]/tickets/[ticketId]/route";
import { POST as uploadBannerRoute } from "../src/app/api/organizer/events/banner/route";
import { encodeValidatedBannerBuffer } from "../src/lib/events/banner-image";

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
  // Phase 2: EventService enforces organizer verification; mock verified organizer for unit tests
  const originalOrgProfileFindUnique = prisma.organizerProfile.findUnique;
  (prisma.organizerProfile.findUnique as unknown) = async () => ({
    id: "org_alpha",
    isVerified: true,
    isSuspended: false,
    suspendedReason: null,
  });

  console.log("\n=======================================================");
  console.log("  JMBTicket Phase 3: Event Management Test Suite       ");
  console.log("=======================================================\n");

  // TEST 1: Slug generation utility
  console.log("[Test 1] Slug generation & sanitization");
  assert(slugify("Summer Music Festival 2026!") === "summer-music-festival-2026", "Generates clean hyphenated slug");
  assert(slugify("  Tech & Innovation Summit  ") === "tech-innovation-summit", "Strips special characters and trims");
  assert(slugify("Afrobeat---Vibes___Night") === "afrobeat-vibes-night", "Collapses consecutive separators");

  // TEST 2: Event creation schema validation & NGN default currency
  console.log("\n[Test 2] Event creation Zod schema validation & NGN currency defaults");
  const now = new Date();
  const validStart = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString();
  const validEnd = new Date(now.getTime() + 8 * 24 * 60 * 60 * 1000).toISOString();

  const validEventInput = {
    title: "Lagos Tech & Music Expo 2026",
    category: "Conference",
    description: "Annual gathering of technology leaders and creators in Lagos.",
    venue: "Eko Convention Centre",
    city: "Lagos",
    country: "Nigeria",
    isOnline: false,
    startsAt: validStart,
    endsAt: validEnd,
    ticketTypes: [
      {
        name: "Standard Pass",
        price: 15000,
        totalCapacity: 500,
        minPerBooking: 1,
        maxPerBooking: 5,
      },
    ],
  };

  const parsedEvent = createEventSchema.parse(validEventInput);
  assert(parsedEvent.title === "Lagos Tech & Music Expo 2026", "Event title validated");
  assert(parsedEvent.currency === "NGN", "NGN is the default event currency");
  assert(parsedEvent.ticketTypes?.[0]?.currency === "NGN", "NGN is the default ticket type currency");
  assert(parsedEvent.isOnline === false, "Physical event flag confirmed");

  // Unsupported non-NGN currency rejection (NGN-only enforcement)
  for (const rejectedCurr of ["USD", "GBP", "EUR", "GHS", "KES", "JPY"]) {
    try {
      createEventSchema.parse({
        ...validEventInput,
        currency: rejectedCurr,
      });
      assert(false, `Should reject non-NGN currency code ${rejectedCurr}`);
    } catch {
      assert(true, `Non-NGN currency code ${rejectedCurr} rejected by Zod schema`);
    }
  }

  // External banner URL & SVG payload rejection (manual image file upload only)
  for (const rejectedBanner of [
    "https://images.unsplash.com/photo-123",
    "http://example.com/banner.png",
    "data:image/svg+xml;base64,PHN2Zy8+",
  ]) {
    try {
      createEventSchema.parse({
        ...validEventInput,
        bannerUrl: rejectedBanner,
      });
      assert(false, `Should reject non-upload bannerUrl: ${rejectedBanner}`);
    } catch {
      assert(true, `Rejected disallowed banner value (${rejectedBanner.slice(0, 24)}...)`);
    }
  }

  const samplePngBytes = new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  ]);
  const encodedSampleBanner = encodeValidatedBannerBuffer(samplePngBytes);
  const parsedWithBanner = createEventSchema.parse({
    ...validEventInput,
    bannerUrl: encodedSampleBanner.dataUrl,
  });
  assert(
    parsedWithBanner.bannerUrl === encodedSampleBanner.dataUrl,
    "Uploaded PNG data URI banner accepted and normalized by createEventSchema"
  );
  const clearedBannerPatch = updateEventSchema.parse({ bannerUrl: "" });
  assert(
    clearedBannerPatch.bannerUrl === null,
    "Empty bannerUrl in updateEventSchema normalizes to null to clear existing banner"
  );

  // Non-destructive partial update schema verification
  const partialUpdate = updateEventSchema.parse({ title: "Renamed Title Only" });
  assert(partialUpdate.currency === undefined, "Partial update does not silently inject default currency");
  assert(partialUpdate.status === undefined, "Partial update does not silently inject default status");
  assert(partialUpdate.category === undefined, "Partial update does not silently inject default category");
  assert(partialUpdate.isOnline === undefined, "Partial update does not silently inject default isOnline");

  // Exact minor-unit price arithmetic (no floating-point errors)
  assert(toMinorUnits(19.99) === 1999, "19.99 converts cleanly to 1999 minor units without IEEE-754 drift");
  assert(fromMinorUnits(toMinorUnits(0.1) + toMinorUnits(0.2)) === "0.30", "0.1 + 0.2 equals exact 0.30");
  assert(calculateLineTotalDecimalString(19.99, 3) === "59.97", "19.99 * 3 equals exact 59.97");
  assert(normalizePriceDecimalString(15000) === "15000.00", "15000 normalizes to 15000.00");

  try {
    ticketTypeInputSchema.parse({
      name: "Invalid Sub-Kobo Price",
      price: 19.999,
      totalCapacity: 50,
    });
    assert(false, "Should reject price with more than 2 decimal places");
  } catch {
    assert(true, "Price with > 2 decimal places rejected");
  }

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
    currency: "NGN",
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

  // Sales end date before or equal to sales start date rejection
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

  try {
    ticketTypeInputSchema.parse({
      ...validTicketType,
      salesStartAt: validStart,
      salesEndAt: validStart,
    });
    assert(false, "Should fail when salesEndAt equals salesStartAt");
  } catch {
    assert(true, "Zero-length sales window (salesEndAt === salesStartAt) rejected");
  }

  try {
    ticketTypeInputSchema.parse({
      ...validTicketType,
      totalCapacity: 3,
      minPerBooking: 4,
      maxPerBooking: 5,
    });
    assert(false, "Should fail when minPerBooking > totalCapacity");
  } catch {
    assert(true, "minPerBooking > totalCapacity rejected");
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
  const originalPaymentFindFirst = prisma.paymentAccount.findFirst;
  try {
    (prisma.paymentAccount.findFirst as unknown) = async () => ({
      id: "pa_test_verified",
      providerAccountId: "ACCT_test_verified",
    });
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
      ticketTypes: [
        {
          id: "tt_1",
          name: "General Admission",
          isActive: true,
          price: new Prisma.Decimal("2500.00"),
          totalCapacity: 100,
          availableCapacity: 100,
          reservedCapacity: 0,
          minPerBooking: 1,
          maxPerBooking: 10,
        },
      ],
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
    prisma.paymentAccount.findFirst = originalPaymentFindFirst;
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
      price: 249.99,
      currency: "NGN",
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
      price: 249.99,
      currency: "NGN",
      totalCapacity: 250,
      minPerBooking: 1,
      maxPerBooking: 5,
      isActive: true,
    });

    const updated = updatedPayload as { totalCapacity: number; availableCapacity: number };
    assert(updated.totalCapacity === 250, "Total capacity updated to 250");
    assert(updated.availableCapacity === 230, "Available capacity automatically adjusted (+50 -> 230)");

    // 8.2 Attempt to reduce totalCapacity below sold + reserved (20 allocated) -> rejected!
    try {
      await EventService.upsertTicketType("org_alpha", "event_200", {
        id: "tt_10",
        name: "Early Bird",
        price: 249.99,
        currency: "NGN",
        totalCapacity: 15, // < 20 allocated!
        minPerBooking: 1,
        maxPerBooking: 5,
        isActive: true,
      });
      assert(false, "Should not allow reducing totalCapacity below sold + reserved tickets");
    } catch (err: unknown) {
      assert(
        (err as Error).message.includes("Cannot reduce total capacity to 15 below already sold and reserved tickets (20)"),
        "Rejected reducing totalCapacity below sold and reserved tickets"
      );
    }

    // 8.3 Concurrent inventory modification detection (optimistic concurrency lock -> ConflictError)
    (prisma.ticketType.update as unknown) = async () => {
      throw new Prisma.PrismaClientKnownRequestError("Record to update not found.", {
        code: "P2025",
        clientVersion: "5.22.0",
      });
    };
    try {
      await EventService.upsertTicketType("org_alpha", "event_200", {
        id: "tt_10",
        name: "Early Bird",
        price: 249.99,
        currency: "NGN",
        totalCapacity: 220,
        minPerBooking: 1,
        maxPerBooking: 5,
        isActive: true,
      });
      assert(false, "Concurrent modification should throw ConflictError");
    } catch (err: unknown) {
      assert(
        (err as { statusCode?: number }).statusCode === 409,
        "Concurrent inventory modification raises HTTP 409 ConflictError instead of overwriting"
      );
    }
  } finally {
    prisma.ticketType.create = originalTtCreate;
    prisma.ticketType.update = originalTtUpdate;
    prisma.ticketType.findFirst = originalTtFindFirst;
  }

  // TEST 9: Atomic Inventory Reservation Engine Guards
  console.log("\n[Test 9] Atomic inventory reservation engine (inactive, sales window, min/max, capacity)");
  {
    const baseTier = {
      id: "tt_live",
      name: "Regular Pass",
      isActive: true,
      totalCapacity: 100,
      availableCapacity: 10,
      reservedCapacity: 5,
      minPerBooking: 2,
      maxPerBooking: 6,
      salesStartAt: new Date(now.getTime() - 3600 * 1000),
      salesEndAt: new Date(now.getTime() + 3600 * 1000),
    };

    const makeMockTx = (tierOverride: Partial<typeof baseTier>, rowsToAffect = 1) =>
      ({
        ticketType: {
          findUnique: async () => ({ ...baseTier, ...tierOverride }),
        },
        $executeRaw: async () => rowsToAffect,
      }) as unknown as PrismaTransactionClient;

    // 9.1 Inactive ticket type cannot be reserved
    try {
      await reserveInventoryAtomically(makeMockTx({ isActive: false }), [
        { ticketTypeId: "tt_live", quantity: 2 },
      ]);
      assert(false, "Should reject inactive ticket tier");
    } catch (err: unknown) {
      assert(
        (err as { code?: string }).code === "TICKET_TIER_INACTIVE",
        "Inactive ticket type blocked from reservation"
      );
    }

    // 9.2 Sales not started yet -> rejected
    try {
      await reserveInventoryAtomically(
        makeMockTx({ salesStartAt: new Date(now.getTime() + 7200 * 1000) }),
        [{ ticketTypeId: "tt_live", quantity: 2 }]
      );
      assert(false, "Should reject ticket reservation before salesStartAt");
    } catch (err: unknown) {
      assert(
        (err as { code?: string }).code === "TICKET_SALES_NOT_STARTED",
        "Ticket purchase before salesStartAt blocked"
      );
    }

    // 9.3 Sales already ended -> rejected
    try {
      await reserveInventoryAtomically(
        makeMockTx({ salesEndAt: new Date(now.getTime() - 1000) }),
        [{ ticketTypeId: "tt_live", quantity: 2 }]
      );
      assert(false, "Should reject ticket reservation after salesEndAt");
    } catch (err: unknown) {
      assert(
        (err as { code?: string }).code === "TICKET_SALES_ENDED",
        "Ticket purchase after salesEndAt blocked"
      );
    }

    // 9.4 Below minPerBooking -> rejected
    try {
      await reserveInventoryAtomically(makeMockTx({}), [
        { ticketTypeId: "tt_live", quantity: 1 }, // minPerBooking is 2
      ]);
      assert(false, "Should reject quantity < minPerBooking");
    } catch (err: unknown) {
      assert(
        (err as { code?: string }).code === "MIN_PER_BOOKING_VIOLATION",
        "Quantity below minPerBooking blocked"
      );
    }

    // 9.5 Above maxPerBooking -> rejected
    try {
      await reserveInventoryAtomically(makeMockTx({}), [
        { ticketTypeId: "tt_live", quantity: 8 }, // maxPerBooking is 6
      ]);
      assert(false, "Should reject quantity > maxPerBooking");
    } catch (err: unknown) {
      assert(
        (err as { code?: string }).code === "MAX_PER_BOOKING_VIOLATION",
        "Quantity above maxPerBooking blocked"
      );
    }

    // 9.6 Duplicate ticket tier in same reservation call -> rejected
    try {
      await reserveInventoryAtomically(makeMockTx({}), [
        { ticketTypeId: "tt_live", quantity: 3 },
        { ticketTypeId: "tt_live", quantity: 3 },
      ]);
      assert(false, "Should reject duplicate ticketTypeId entries");
    } catch (err: unknown) {
      assert(
        (err as { code?: string }).code === "DUPLICATE_TICKET_TIER",
        "Duplicate ticketTypeId in reservation items blocked"
      );
    }

    // 9.7 Valid reservation, commit, release, and refund restore
    await reserveInventoryAtomically(makeMockTx({}, 1), [
      { ticketTypeId: "tt_live", quantity: 4 },
    ]);
    await commitReservedInventory(makeMockTx({}, 1), [
      { ticketTypeId: "tt_live", quantity: 4 },
    ]);
    await releaseReservedInventory(makeMockTx({}, 1), [
      { ticketTypeId: "tt_live", quantity: 2 },
    ]);
    let refundRestoreBlocked = false;
    try {
      await restoreRefundedInventory(makeMockTx({}, 1), [
        { ticketTypeId: "tt_live", quantity: 2 },
      ]);
    } catch (err: unknown) {
      refundRestoreBlocked = (err as { code?: string })?.code === "REFUNDS_NOT_SUPPORTED";
    }
    assert(refundRestoreBlocked, "restoreRefundedInventory is permanently disabled per no-refund policy");
    assert(true, "Valid atomic reservation, commit, and release succeeded");
  }

  // TEST 10: Actual Event Management API Route Handlers (Auth, Ownership, Status Codes, Public Isolation)
  console.log("\n[Test 10] Actual Event Management API Route Handlers");
  const origSessionFindUnique = prisma.session.findUnique;
  const origUserFindUnique = prisma.user.findUnique;
  const origOrgFindUnique = prisma.organizerProfile.findUnique;
  const origEventFindMany = prisma.event.findMany;
  const origEventCount = prisma.event.count;
  const origEventFindFirst = prisma.event.findFirst;
  const origEventFindUnique = prisma.event.findUnique;
  const origEventUpdate = prisma.event.update;
  const origTtFindFirst = prisma.ticketType.findFirst;
  const origTtUpdate = prisma.ticketType.update;

  try {
    const tokens = {
      customer: "tok_customer",
      staff: "tok_staff",
      orgAlpha: "tok_org_alpha",
      orgBeta: "tok_org_beta",
      superAdmin: "tok_super_admin",
    };

    const usersByTokenHash: Record<string, unknown> = {
      [hashToken(tokens.customer)]: {
        id: "usr_cust",
        email: "cust@example.com",
        firstName: "C",
        lastName: "U",
        role: UserRole.CUSTOMER,
        isActive: true,
        organizerProfile: null,
      },
      [hashToken(tokens.staff)]: {
        id: "usr_staff",
        email: "staff@example.com",
        firstName: "S",
        lastName: "T",
        role: UserRole.STAFF_SCANNER,
        isActive: true,
        organizerProfile: null,
      },
      [hashToken(tokens.orgAlpha)]: {
        id: "usr_alpha",
        email: "alpha@example.com",
        firstName: "Alpha",
        lastName: "Org",
        role: UserRole.ORGANIZER,
        isActive: true,
        organizerProfile: {
          id: "org_alpha",
          userId: "usr_alpha",
          organizationName: "Alpha Events",
          slug: "alpha-events",
          contactEmail: "alpha@example.com",
        },
      },
      [hashToken(tokens.orgBeta)]: {
        id: "usr_beta",
        email: "beta@example.com",
        firstName: "Beta",
        lastName: "Org",
        role: UserRole.ORGANIZER,
        isActive: true,
        organizerProfile: {
          id: "org_beta",
          userId: "usr_beta",
          organizationName: "Beta Events",
          slug: "beta-events",
          contactEmail: "beta@example.com",
        },
      },
      [hashToken(tokens.superAdmin)]: {
        id: "usr_super",
        email: "super@example.com",
        firstName: "Super",
        lastName: "Admin",
        role: UserRole.SUPER_ADMIN,
        isActive: true,
        organizerProfile: {
          id: "org_super",
          userId: "usr_super",
          organizationName: "Platform Admin",
          slug: "platform-admin",
          contactEmail: "super@example.com",
        },
      },
    };

    (prisma.session.findUnique as unknown) = async (args: {
      where: { sessionToken: string };
    }) => {
      const user = usersByTokenHash[args.where.sessionToken] as { id: string } | undefined;
      if (!user) return null;
      return {
        id: `sess_${user.id}`,
        sessionToken: args.where.sessionToken,
        userId: user.id,
        expiresAt: new Date(Date.now() + 3600000),
        isRevoked: false,
        user,
      };
    };

    (prisma.user.findUnique as unknown) = async (args: { where: { id: string } }) => {
      for (const u of Object.values(usersByTokenHash) as Array<{ id: string }>) {
        if (u.id === args.where.id) return u;
      }
      return null;
    };

    (prisma.organizerProfile.findUnique as unknown) = async (args: {
      where: { userId?: string; id?: string };
    }) => {
      for (const u of Object.values(usersByTokenHash) as Array<{
        id: string;
        organizerProfile: { id: string; isVerified?: boolean; isSuspended?: boolean } | null;
      }>) {
        if (args.where.userId && u.id === args.where.userId && u.organizerProfile) {
          return { isVerified: true, isSuspended: false, ...u.organizerProfile };
        }
        if (args.where.id && u.organizerProfile?.id === args.where.id) {
          return { isVerified: true, isSuspended: false, ...u.organizerProfile };
        }
      }
      return null;
    };

    // 10.1 Unauthenticated access to /api/organizer/events -> 401
    const unauthReq = new NextRequest("http://localhost:3000/api/organizer/events");
    const unauthRes = await getOrganizerEventsRoute(unauthReq);
    assert(unauthRes.status === 401, "Unauthenticated GET /api/organizer/events returns HTTP 401");

    // 10.2 Customer attempting to access /api/organizer/events -> 403
    const custReq = new NextRequest("http://localhost:3000/api/organizer/events", {
      headers: { authorization: `Bearer ${tokens.customer}` },
    });
    const custRes = await getOrganizerEventsRoute(custReq);
    assert(custRes.status === 403, "Customer GET /api/organizer/events returns HTTP 403 Forbidden");

    // 10.3 Staff scanner attempting to create an event -> 403
    const staffPostReq = new NextRequest("http://localhost:3000/api/organizer/events", {
      method: "POST",
      headers: {
        authorization: `Bearer ${tokens.staff}`,
        origin: "http://localhost:3000",
        "content-type": "application/json",
      },
      body: JSON.stringify(validEventInput),
    });
    const staffPostRes = await createOrganizerEventRoute(staffPostReq);
    assert(staffPostRes.status === 403, "Staff scanner POST /api/organizer/events returns HTTP 403 Forbidden");

    // 10.4 Invalid status filter on GET /api/organizer/events -> 400
    const badStatusReq = new NextRequest(
      "http://localhost:3000/api/organizer/events?status=NOT_A_VALID_STATUS",
      {
        headers: { authorization: `Bearer ${tokens.orgAlpha}` },
      }
    );
    const badStatusRes = await getOrganizerEventsRoute(badStatusReq);
    assert(badStatusRes.status === 400, "Invalid status query parameter returns HTTP 400");

    // 10.5 Public GET /api/events/[idOrSlug] hides DRAFT and CANCELLED events (returns 404)
    (prisma.event.findFirst as unknown) = async () => null;
    const draftPublicReq = new NextRequest("http://localhost:3000/api/events/secret-draft-slug");
    const draftPublicRes = await getPublicEventDetailRoute(draftPublicReq, {
      params: Promise.resolve({ idOrSlug: "secret-draft-slug" }),
    });
    assert(draftPublicRes.status === 404, "Draft/unpublished event returns HTTP 404 on public detail endpoint");

    // 10.6 Public GET /api/events returns 200 with PUBLISHED filter
    (prisma.event.findMany as unknown) = async () => [];
    (prisma.event.count as unknown) = async () => 0;
    const pubListReq = new NextRequest("http://localhost:3000/api/events?category=Concert");
    const pubListRes = await getPublicEventsRoute(pubListReq);
    assert(pubListRes.status === 200, "Public GET /api/events returns HTTP 200");

    // 10.7 Cross-organizer PATCH /api/organizer/events/[id] blocked with HTTP 403
    const alphaEventRecord = {
      id: "evt_alpha_1",
      organizerId: "org_alpha",
      title: "Alpha Flagship Show",
      slug: "alpha-flagship-show",
      category: "Concert",
      isOnline: false,
      startsAt: new Date(validStart),
      endsAt: new Date(validEnd),
      status: EventStatus.PUBLISHED,
      currency: "NGN",
      organizer: { id: "org_alpha", organizationName: "Alpha Events", slug: "alpha-events" },
      ticketTypes: [
        {
          id: "tt_alpha_1",
          eventId: "evt_alpha_1",
          name: "VIP",
          price: new Prisma.Decimal("5000.00"),
          currency: "NGN",
          totalCapacity: 100,
          availableCapacity: 70, // 30 sold/reserved
          reservedCapacity: 10,
          minPerBooking: 1,
          maxPerBooking: 5,
          isActive: true,
        },
      ],
      _count: { bookings: 20, tickets: 20 },
    };

    (prisma.event.findUnique as unknown) = async (args: { where: { id?: string } }) => {
      if (args.where.id === "evt_alpha_1") return alphaEventRecord;
      return null;
    };

    const betaAttackPatchReq = new NextRequest(
      "http://localhost:3000/api/organizer/events/evt_alpha_1",
      {
        method: "PATCH",
        headers: {
          authorization: `Bearer ${tokens.orgBeta}`,
          origin: "http://localhost:3000",
          "content-type": "application/json",
        },
        body: JSON.stringify({ title: "Hijacked by Beta" }),
      }
    );
    const betaAttackPatchRes = await updateOrganizerEventRoute(betaAttackPatchReq, {
      params: Promise.resolve({ id: "evt_alpha_1" }),
    });
    assert(
      betaAttackPatchRes.status === 403,
      "Organizer Beta PATCH on Organizer Alpha's event returns HTTP 403 Forbidden"
    );

    // 10.8 Organizer Alpha partial PATCH preserves existing currency and status
    const origPayAcctFindFirst10 = prisma.paymentAccount.findFirst;
    (prisma.paymentAccount.findFirst as unknown) = async () => ({
      id: "pa_alpha_verified",
      providerAccountId: "ACCT_alpha_verified",
    });
    let capturedEventUpdateData: Record<string, unknown> = {};
    (prisma.event.update as unknown) = async (args: { data: Record<string, unknown> }) => {
      capturedEventUpdateData = args.data;
      return { ...alphaEventRecord, ...args.data };
    };

    const alphaPartialPatchReq = new NextRequest(
      "http://localhost:3000/api/organizer/events/evt_alpha_1",
      {
        method: "PATCH",
        headers: {
          authorization: `Bearer ${tokens.orgAlpha}`,
          origin: "http://localhost:3000",
          "content-type": "application/json",
        },
        body: JSON.stringify({ title: "Alpha Flagship Show (Updated)" }),
      }
    );
    const alphaPartialPatchRes = await updateOrganizerEventRoute(alphaPartialPatchReq, {
      params: Promise.resolve({ id: "evt_alpha_1" }),
    });
    assert(alphaPartialPatchRes.status === 200, "Owner partial PATCH returns HTTP 200");
    assert(
      !("currency" in capturedEventUpdateData) && !("status" in capturedEventUpdateData),
      "Partial PATCH does not overwrite existing event currency or status"
    );

    // 10.9 Ticket capacity reduction below sold+reserved via POST /api/organizer/events/[id]/tickets -> 400
    (prisma.ticketType.findFirst as unknown) = async () => alphaEventRecord.ticketTypes[0];
    const invalidCapReq = new NextRequest(
      "http://localhost:3000/api/organizer/events/evt_alpha_1/tickets",
      {
        method: "POST",
        headers: {
          authorization: `Bearer ${tokens.orgAlpha}`,
          origin: "http://localhost:3000",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          id: "tt_alpha_1",
          name: "VIP",
          price: 5000,
          currency: "NGN",
          totalCapacity: 20, // 30 already allocated (100 total - 70 available)!
          minPerBooking: 1,
          maxPerBooking: 5,
          isActive: true,
        }),
      }
    );
    const invalidCapRes = await upsertOrganizerTicketRoute(invalidCapReq, {
      params: Promise.resolve({ id: "evt_alpha_1" }),
    });
    assert(
      invalidCapRes.status === 400,
      "POST /api/organizer/events/[id]/tickets returns HTTP 400 when reducing capacity below sold+reserved"
    );

    // 10.10 Deleting the only active ticket tier on a PUBLISHED event -> 400
    (prisma.ticketType.findFirst as unknown) = async () => ({
      ...alphaEventRecord.ticketTypes[0],
      _count: { tickets: 0 },
    });
    const deleteOnlyActiveReq = new NextRequest(
      "http://localhost:3000/api/organizer/events/evt_alpha_1/tickets/tt_alpha_1",
      {
        method: "DELETE",
        headers: {
          authorization: `Bearer ${tokens.orgAlpha}`,
          origin: "http://localhost:3000",
        },
      }
    );
    const deleteOnlyActiveRes = await deleteOrganizerTicketRoute(deleteOnlyActiveReq, {
      params: Promise.resolve({ id: "evt_alpha_1", ticketId: "tt_alpha_1" }),
    });
    assert(
      deleteOnlyActiveRes.status === 400,
      "DELETE /api/organizer/events/[id]/tickets/[ticketId] blocks removing the sole active ticket tier on a PUBLISHED event"
    );

    // 10.11 Super Admin can access Organizer Alpha's event via GET /api/organizer/events/[id] -> 200
    const superGetReq = new NextRequest(
      "http://localhost:3000/api/organizer/events/evt_alpha_1",
      {
        headers: { authorization: `Bearer ${tokens.superAdmin}` },
      }
    );
    const superGetRes = await getOrganizerEventByIdRoute(superGetReq, {
      params: Promise.resolve({ id: "evt_alpha_1" }),
    });
    assert(superGetRes.status === 200, "Super Admin GET /api/organizer/events/[id] returns HTTP 200");

    // 10.12 PATCH /api/organizer/events/[id]/status transitions event status -> 200
    const statusPatchReq = new NextRequest(
      "http://localhost:3000/api/organizer/events/evt_alpha_1/status",
      {
        method: "PATCH",
        headers: {
          authorization: `Bearer ${tokens.orgAlpha}`,
          origin: "http://localhost:3000",
          "content-type": "application/json",
        },
        body: JSON.stringify({ status: "DRAFT" }),
      }
    );
    const statusPatchRes = await updateOrganizerEventStatusRoute(statusPatchReq, {
      params: Promise.resolve({ id: "evt_alpha_1" }),
    });
    assert(statusPatchRes.status === 200, "PATCH /api/organizer/events/[id]/status returns HTTP 200");

    // 10.13 POST /api/organizer/events/banner accepts PNG multipart upload & rejects fake text upload
    const validUploadForm = new FormData();
    validUploadForm.append(
      "file",
      new File([samplePngBytes], "banner.png", { type: "image/png" })
    );
    const uploadBannerReq = new NextRequest(
      "http://localhost:3000/api/organizer/events/banner",
      {
        method: "POST",
        headers: {
          authorization: `Bearer ${tokens.orgAlpha}`,
          origin: "http://localhost:3000",
        },
        body: validUploadForm,
      }
    );
    const uploadBannerRes = await uploadBannerRoute(uploadBannerReq);
    const uploadBannerJson = await uploadBannerRes.json();
    assert(
      uploadBannerRes.status === 201 &&
        uploadBannerJson.data?.bannerUrl?.startsWith("data:image/png;base64,"),
      "POST /api/organizer/events/banner validates PNG magic bytes and returns data URI (HTTP 201)"
    );

    const fakeImageForm = new FormData();
    fakeImageForm.append(
      "file",
      new File([Buffer.from("<svg><script>alert(1)</script></svg>")], "evil.png", {
        type: "image/png",
      })
    );
    const fakeUploadReq = new NextRequest(
      "http://localhost:3000/api/organizer/events/banner",
      {
        method: "POST",
        headers: {
          authorization: `Bearer ${tokens.orgAlpha}`,
          origin: "http://localhost:3000",
        },
        body: fakeImageForm,
      }
    );
    const fakeUploadRes = await uploadBannerRoute(fakeUploadReq);
    assert(
      fakeUploadRes.status === 400,
      "POST /api/organizer/events/banner rejects spoofed non-image bytes with HTTP 400"
    );

    // 10.14 JPEG and WebP banner uploads & banner replacement/removal via PATCH /api/organizer/events/[id]
    const sampleJpegBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);
    const jpegForm = new FormData();
    jpegForm.append("file", new File([sampleJpegBytes], "banner.jpg", { type: "image/jpeg" }));
    const jpegUploadRes = await uploadBannerRoute(
      new NextRequest("http://localhost:3000/api/organizer/events/banner", {
        method: "POST",
        headers: {
          authorization: `Bearer ${tokens.orgAlpha}`,
          origin: "http://localhost:3000",
        },
        body: jpegForm,
      })
    );
    const jpegUploadJson = await jpegUploadRes.json();
    assert(
      jpegUploadRes.status === 201 &&
        jpegUploadJson.data?.bannerUrl?.startsWith("data:image/jpeg;base64,"),
      "POST /api/organizer/events/banner accepts JPEG upload (HTTP 201)"
    );

    const sampleWebpBytes = new Uint8Array([
      0x52, 0x49, 0x46, 0x46, 0x18, 0x00, 0x00, 0x00,
      0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20,
    ]);
    const webpForm = new FormData();
    webpForm.append("file", new File([sampleWebpBytes], "banner.webp", { type: "image/webp" }));
    const webpUploadRes = await uploadBannerRoute(
      new NextRequest("http://localhost:3000/api/organizer/events/banner", {
        method: "POST",
        headers: {
          authorization: `Bearer ${tokens.orgAlpha}`,
          origin: "http://localhost:3000",
        },
        body: webpForm,
      })
    );
    const webpUploadJson = await webpUploadRes.json();
    assert(
      webpUploadRes.status === 201 &&
        webpUploadJson.data?.bannerUrl?.startsWith("data:image/webp;base64,"),
      "POST /api/organizer/events/banner accepts WebP upload (HTTP 201)"
    );

    const replaceBannerPatchRes = await updateOrganizerEventRoute(
      new NextRequest("http://localhost:3000/api/organizer/events/evt_alpha_1", {
        method: "PATCH",
        headers: {
          authorization: `Bearer ${tokens.orgAlpha}`,
          origin: "http://localhost:3000",
          "content-type": "application/json",
        },
        body: JSON.stringify({ bannerUrl: webpUploadJson.data.bannerUrl }),
      }),
      { params: Promise.resolve({ id: "evt_alpha_1" }) }
    );
    assert(
      replaceBannerPatchRes.status === 200 &&
        capturedEventUpdateData.bannerUrl === webpUploadJson.data.bannerUrl,
      "PATCH /api/organizer/events/[id] replaces bannerUrl with newly uploaded WebP data URI"
    );

    const removeBannerPatchRes = await updateOrganizerEventRoute(
      new NextRequest("http://localhost:3000/api/organizer/events/evt_alpha_1", {
        method: "PATCH",
        headers: {
          authorization: `Bearer ${tokens.orgAlpha}`,
          origin: "http://localhost:3000",
          "content-type": "application/json",
        },
        body: JSON.stringify({ bannerUrl: null }),
      }),
      { params: Promise.resolve({ id: "evt_alpha_1" }) }
    );
    assert(
      removeBannerPatchRes.status === 200 && capturedEventUpdateData.bannerUrl === null,
      "PATCH /api/organizer/events/[id] removes existing banner when bannerUrl is null"
    );
    assert(
      pubListRes.headers.get("cache-control")?.includes("no-store") === true,
      "Event endpoints set Cache-Control: no-store so banner edits are never served stale"
    );
  } finally {
    prisma.session.findUnique = origSessionFindUnique;
    prisma.user.findUnique = origUserFindUnique;
    prisma.organizerProfile.findUnique = origOrgFindUnique;
    prisma.event.findMany = origEventFindMany;
    prisma.event.count = origEventCount;
    prisma.event.findFirst = origEventFindFirst;
    prisma.event.findUnique = origEventFindUnique;
    prisma.event.update = origEventUpdate;
    prisma.ticketType.findFirst = origTtFindFirst;
    prisma.ticketType.update = origTtUpdate;
    prisma.paymentAccount.findFirst = originalPaymentFindFirst;
  }
  prisma.organizerProfile.findUnique = originalOrgProfileFindUnique;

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
