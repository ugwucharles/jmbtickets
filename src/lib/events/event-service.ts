import { prisma } from "@/lib/prisma";
import {
  EventStatus,
  FeePayer,
  OrganizerProfile,
  PaymentProvider,
  Prisma,
  UserRole,
} from "@prisma/client";
import {
  CreateEventInput,
  UpdateEventInput,
  TicketTypeInput,
} from "@/lib/validations/event.schema";
import {
  NotFoundError,
  ForbiddenError,
  BadRequestError,
  ConflictError,
} from "@/lib/api/api-error";
import { DEFAULT_CURRENCY, SUPPORTED_CURRENCIES } from "@/constants";
import { normalizePriceDecimalString } from "@/lib/utils";
import { validateUploadedBannerDataUrl } from "@/lib/events/banner-image";
import { fetchBannerUrlHints } from "@/lib/events/banner-hint-query";
import { toPublicBannerUrl } from "@/lib/events/public-banner-url";
import {
  calculateSingleTicketBreakdown,
  majorToKoboBigInt,
} from "@/lib/finance/fee-calculator";
import { PlatformSettingsService } from "@/lib/finance/platform-settings-service";
import { validateEarlyBirdDiscountForPrice } from "@/lib/events/early-bird-pricing";

export function slugify(text: string): string {
  return text
    .toLowerCase()
    .trim()
    .replace(/[^\w\s-]/g, "")
    .replace(/[\s_-]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

const ORGANIZER_ALLOWED_ROLES: readonly UserRole[] = [
  UserRole.ORGANIZER,
  UserRole.ADMIN,
  UserRole.SUPER_ADMIN,
];

export interface PrefetchedOrganizerUser {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: UserRole;
  isActive: boolean;
  organizerProfile?: OrganizerProfile | null;
}

/**
 * Ensures an organizer profile exists for an authorized organizer/admin user, or returns it.
 * Strictly blocks CUSTOMER and STAFF_SCANNER accounts from accessing or provisioning organizer profiles.
 *
 * When `prefetchedUser` (from `requireOrganizerRole` / `getSession`) is provided and already
 * includes `organizerProfile`, avoids 2 redundant DB queries while enforcing identical active,
 * role, and suspension invariants.
 */
export async function getOrCreateOrganizerProfile(
  userId: string,
  prefetchedUser?: PrefetchedOrganizerUser
) {
  const user =
    prefetchedUser && prefetchedUser.id === userId
      ? prefetchedUser
      : await prisma.user.findUnique({ where: { id: userId } });

  if (!user || !user.isActive) {
    throw new NotFoundError("Active user account not found.");
  }

  if (!ORGANIZER_ALLOWED_ROLES.includes(user.role)) {
    throw new ForbiddenError(
      "Access denied: Only registered event organizers or administrators can access organizer functionality."
    );
  }

  let profile: OrganizerProfile | null =
    prefetchedUser &&
    prefetchedUser.id === userId &&
    prefetchedUser.organizerProfile !== undefined
      ? prefetchedUser.organizerProfile
      : await prisma.organizerProfile.findUnique({
          where: { userId },
        });

  if (!profile) {
    const baseSlug = slugify(`${user.firstName}-${user.lastName}`);
    let slug = baseSlug || `org-${userId.slice(-6)}`;
    const existingSlug = await prisma.organizerProfile.findUnique({ where: { slug } });
    if (existingSlug) {
      slug = `${slug}-${Date.now().toString(36)}`;
    }

    profile = await prisma.organizerProfile.create({
      data: {
        userId,
        organizationName: `${user.firstName} ${user.lastName}'s Events`,
        slug,
        contactEmail: user.email,
      },
    });
  }

  if (user.role === UserRole.ORGANIZER && profile.isSuspended === true) {
    throw new ForbiddenError(
      "Your organizer account has been suspended. Organizer operations are disabled.",
      "ORGANIZER_SUSPENDED"
    );
  }

  return profile;
}

export class EventService {
  /**
   * Public event listing: only published events whose end time is in the future.
   */
  static async getPublicEvents(options?: {
    search?: string;
    category?: string;
    page?: number;
    pageSize?: number;
  }) {
    const page = Math.max(1, options?.page || 1);
    const pageSize = Math.min(50, Math.max(1, options?.pageSize || 12));
    const skip = (page - 1) * pageSize;

    const where: Prisma.EventWhereInput = {
      status: EventStatus.PUBLISHED,
      endsAt: { gte: new Date() },
      ...(options?.category && options.category.trim() && options.category.trim().toLowerCase() !== "all"
        ? { category: { equals: options.category.trim(), mode: "insensitive" } }
        : {}),
      ...(options?.search
        ? {
            OR: [
              { title: { contains: options.search, mode: "insensitive" } },
              { description: { contains: options.search, mode: "insensitive" } },
              { venue: { contains: options.search, mode: "insensitive" } },
              { city: { contains: options.search, mode: "insensitive" } },
            ],
          }
        : {}),
    };

    const [rawEvents, total] = await Promise.all([
      prisma.event.findMany({
        where,
        skip,
        take: pageSize,
        orderBy: { startsAt: "asc" },
        select: {
          id: true,
          organizerId: true,
          title: true,
          slug: true,
          category: true,
          venue: true,
          address: true,
          city: true,
          country: true,
          isOnline: true,
          startsAt: true,
          endsAt: true,
          status: true,
          feePayer: true,
          currency: true,
          createdAt: true,
          updatedAt: true,
          organizer: {
            select: {
              id: true,
              organizationName: true,
              slug: true,
              logoUrl: true,
              isVerified: true,
            },
          },
          ticketTypes: {
            where: { isActive: true },
            select: {
              id: true,
              name: true,
              price: true,
              currency: true,
              availableCapacity: true,
              totalCapacity: true,
            },
          },
        },
      }),
      prisma.event.count({ where }),
    ]);

    const bannerHints = await fetchBannerUrlHints(rawEvents.map((e) => e.id));
    const events = rawEvents.map((ev) => {
      const existingBanner = (ev as { bannerUrl?: string | null }).bannerUrl;
      const hint = bannerHints.has(ev.id)
        ? bannerHints.get(ev.id) ?? null
        : existingBanner ?? null;
      return {
        ...ev,
        bannerUrl: toPublicBannerUrl(hint, ev.slug, ev.updatedAt),
      };
    });

    return {
      events,
      meta: {
        page,
        pageSize,
        total,
        totalPages: Math.ceil(total / pageSize),
      },
    };
  }

  /**
   * Past / concluded events for homepage exhibition archive (cannot be booked).
   * Includes COMPLETED events and PUBLISHED events whose end time has passed.
   */
  static async getPastEvents(limit = 12) {
    const now = new Date();
    const take = Math.min(24, Math.max(1, limit));

    const rawEvents = await prisma.event.findMany({
      where: {
        OR: [
          { status: EventStatus.COMPLETED },
          { status: EventStatus.PUBLISHED, endsAt: { lt: now } },
        ],
      },
      orderBy: { endsAt: "desc" },
      take,
      select: {
        id: true,
        title: true,
        slug: true,
        category: true,
        startsAt: true,
        endsAt: true,
        venue: true,
        city: true,
        isOnline: true,
        updatedAt: true,
      },
    });

    const bannerHints = await fetchBannerUrlHints(rawEvents.map((e) => e.id));
    return rawEvents.map((ev) => ({
      ...ev,
      bannerUrl: toPublicBannerUrl(
        bannerHints.get(ev.id) ?? null,
        ev.slug,
        ev.updatedAt
      ),
    }));
  }

  /**
   * Public event detail: strictly returns published events by slug or ID.
   */
  static async getPublicEvent(identifier: string) {
    const event = await prisma.event.findFirst({
      where: {
        status: EventStatus.PUBLISHED,
        OR: [{ slug: identifier }, { id: identifier }],
      },
      include: {
        organizer: {
          select: {
            id: true,
            organizationName: true,
            slug: true,
            description: true,
            logoUrl: true,
            website: true,
            isVerified: true,
          },
        },
        ticketTypes: {
          where: { isActive: true },
          orderBy: { price: "asc" },
          select: {
            id: true,
            name: true,
            description: true,
            price: true,
            currency: true,
            availableCapacity: true,
            totalCapacity: true,
            minPerBooking: true,
            maxPerBooking: true,
            salesStartAt: true,
            salesEndAt: true,
          },
        },
      },
    });

    if (!event) {
      throw new NotFoundError("The requested event was not found or is not currently public.");
    }

    return event;
  }

  /**
   * Organizer Dashboard overview statistics.
   * Uses a single conditional-aggregation SQL query for the 4 event counts
   * instead of 4 separate COUNT round-trips.
   */
  static async getOrganizerDashboardStats(organizerId: string) {
    const now = new Date();

    const [countRows, recentEvents] = await Promise.all([
      prisma.$queryRaw<
        Array<{
          totalEvents: number;
          publishedEvents: number;
          draftEvents: number;
          upcomingEvents: number;
        }>
      >`
        SELECT
          COUNT(*)::int AS "totalEvents",
          COUNT(*) FILTER (WHERE "status"::text = 'PUBLISHED')::int AS "publishedEvents",
          COUNT(*) FILTER (WHERE "status"::text = 'DRAFT')::int AS "draftEvents",
          COUNT(*) FILTER (WHERE "status"::text = 'PUBLISHED' AND "startsAt" >= ${now})::int AS "upcomingEvents"
        FROM "Event"
        WHERE "organizerId" = ${organizerId}
      `,
      prisma.event.findMany({
        where: { organizerId },
        take: 5,
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          organizerId: true,
          title: true,
          slug: true,
          category: true,
          venue: true,
          city: true,
          isOnline: true,
          startsAt: true,
          endsAt: true,
          status: true,
          feePayer: true,
          currency: true,
          createdAt: true,
          updatedAt: true,
          ticketTypes: {
            select: {
              totalCapacity: true,
              availableCapacity: true,
              price: true,
            },
          },
        },
      }),
    ]);

    const recentHints = await fetchBannerUrlHints(
      recentEvents.map((e) => e.id)
    );
    const enrichedRecentEvents = recentEvents.map((ev) => ({
      ...ev,
      bannerUrl: toPublicBannerUrl(
        recentHints.get(ev.id) ?? null,
        ev.slug,
        ev.updatedAt
      ),
    }));

    const counts = countRows[0] ?? {
      totalEvents: 0,
      publishedEvents: 0,
      draftEvents: 0,
      upcomingEvents: 0,
    };

    return {
      totalEvents: Number(counts.totalEvents ?? 0),
      publishedEvents: Number(counts.publishedEvents ?? 0),
      draftEvents: Number(counts.draftEvents ?? 0),
      upcomingEvents: Number(counts.upcomingEvents ?? 0),
      recentEvents: enrichedRecentEvents,
    };
  }

  /**
   * Organizer event listing with status filters, search, and pagination.
   */
  static async getOrganizerEvents(
    organizerId: string,
    options?: {
      status?: EventStatus;
      isOnline?: boolean;
      search?: string;
      page?: number;
      pageSize?: number;
    }
  ) {
    const page = Math.max(1, options?.page || 1);
    const pageSize = Math.min(50, Math.max(1, options?.pageSize || 10));
    const skip = (page - 1) * pageSize;

    const where: Prisma.EventWhereInput = {
      organizerId,
      ...(options?.status ? { status: options.status } : {}),
      ...(typeof options?.isOnline === "boolean"
        ? { isOnline: options.isOnline }
        : {}),
      ...(options?.search
        ? {
            OR: [
              { title: { contains: options.search, mode: "insensitive" } },
              { venue: { contains: options.search, mode: "insensitive" } },
              { city: { contains: options.search, mode: "insensitive" } },
            ],
          }
        : {}),
    };

    const [rawEvents, total] = await Promise.all([
      prisma.event.findMany({
        where,
        skip,
        take: pageSize,
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          organizerId: true,
          title: true,
          slug: true,
          category: true,
          venue: true,
          address: true,
          city: true,
          country: true,
          isOnline: true,
          startsAt: true,
          endsAt: true,
          status: true,
          feePayer: true,
          currency: true,
          createdAt: true,
          updatedAt: true,
          ticketTypes: {
            select: {
              id: true,
              name: true,
              price: true,
              currency: true,
              totalCapacity: true,
              availableCapacity: true,
              isActive: true,
            },
          },
          _count: {
            select: {
              bookings: true,
              tickets: true,
            },
          },
        },
      }),
      prisma.event.count({ where }),
    ]);

    const bannerHints = await fetchBannerUrlHints(rawEvents.map((e) => e.id));
    const events = rawEvents.map((ev) => ({
      ...ev,
      bannerUrl: toPublicBannerUrl(
        bannerHints.get(ev.id) ?? null,
        ev.slug,
        ev.updatedAt
      ),
    }));

    return {
      events,
      meta: {
        page,
        pageSize,
        total,
        totalPages: Math.ceil(total / pageSize),
      },
    };
  }

  /**
   * Retrieves single event for organizer management, enforcing ownership.
   */
  static async getOrganizerEventById(
    organizerId: string,
    eventId: string,
    isSuperAdmin = false
  ) {
    const event = await prisma.event.findUnique({
      where: { id: eventId },
      include: {
        organizer: {
          select: {
            id: true,
            organizationName: true,
            slug: true,
            isVerified: true,
            isSuspended: true,
            suspendedReason: true,
          },
        },
        ticketTypes: {
          orderBy: { price: "asc" },
        },
        _count: {
          select: {
            bookings: true,
            tickets: true,
          },
        },
      },
    });

    if (!event) {
      throw new NotFoundError("Event not found.");
    }

    if (!isSuperAdmin && event.organizerId !== organizerId) {
      throw new ForbiddenError("Access denied: You do not own this event.");
    }

    return event;
  }

  /**
   * Validates a ticket type configuration against event end time and booking limits.
   */
  private static validateTicketConfiguration(
    tt: {
      name: string;
      price: number | Prisma.Decimal;
      totalCapacity: number;
      minPerBooking?: number;
      maxPerBooking?: number;
      salesStartAt?: string | Date | null;
      salesEndAt?: string | Date | null;
    },
    eventEndsAt?: Date
  ) {
    const priceNum = Number(tt.price);
    if (!Number.isFinite(priceNum) || priceNum < 0) {
      throw new BadRequestError(`Ticket type "${tt.name}" has an invalid negative price.`);
    }
    if (!Number.isInteger(tt.totalCapacity) || tt.totalCapacity < 1) {
      throw new BadRequestError(`Ticket type "${tt.name}" must have a total capacity of at least 1.`);
    }
    const minPerBooking = tt.minPerBooking ?? 1;
    const maxPerBooking = tt.maxPerBooking ?? 10;
    if (!Number.isInteger(minPerBooking) || minPerBooking < 1) {
      throw new BadRequestError(`Ticket type "${tt.name}" must have a minimum per booking of at least 1.`);
    }
    if (!Number.isInteger(maxPerBooking) || maxPerBooking < 1) {
      throw new BadRequestError(`Ticket type "${tt.name}" must have a maximum per booking of at least 1.`);
    }
    if (minPerBooking > maxPerBooking) {
      throw new BadRequestError(
        `Ticket type "${tt.name}": minimum per booking (${minPerBooking}) cannot exceed maximum per booking (${maxPerBooking}).`
      );
    }
    if (minPerBooking > tt.totalCapacity) {
      throw new BadRequestError(
        `Ticket type "${tt.name}": minimum per booking (${minPerBooking}) cannot exceed total capacity (${tt.totalCapacity}).`
      );
    }

    const salesStart = tt.salesStartAt ? new Date(tt.salesStartAt) : null;
    const salesEnd = tt.salesEndAt ? new Date(tt.salesEndAt) : null;

    if (salesStart && isNaN(salesStart.getTime())) {
      throw new BadRequestError(`Ticket type "${tt.name}" has an invalid sales start date.`);
    }
    if (salesEnd && isNaN(salesEnd.getTime())) {
      throw new BadRequestError(`Ticket type "${tt.name}" has an invalid sales end date.`);
    }
    if (salesStart && salesEnd && salesEnd <= salesStart) {
      throw new BadRequestError(
        `Ticket type "${tt.name}": sales end date must be strictly after sales start date.`
      );
    }
    if (eventEndsAt) {
      if (salesStart && salesStart >= eventEndsAt) {
        throw new BadRequestError(
          `Ticket type "${tt.name}": sales start date cannot be on or after the event end date.`
        );
      }
      if (salesEnd && salesEnd > eventEndsAt) {
        throw new BadRequestError(
          `Ticket type "${tt.name}": sales end date cannot be after the event end date.`
        );
      }
    }
  }

  static async assertOrganizerVerifiedAndNotSuspended(
    organizerId: string,
    isSuperAdmin = false
  ) {
    if (isSuperAdmin) return;
    const organizer = await prisma.organizerProfile.findUnique({
      where: { id: organizerId },
      select: { isVerified: true, isSuspended: true, suspendedReason: true },
    });
    if (!organizer) {
      throw new NotFoundError("Organizer profile not found.");
    }
    if (organizer.isSuspended) {
      throw new ForbiddenError(
        organizer.suspendedReason
          ? `Organizer account is suspended: ${organizer.suspendedReason}`
          : "Your organizer account is suspended and cannot perform organizer operations.",
        "ORGANIZER_SUSPENDED"
      );
    }
    if (!organizer.isVerified) {
      throw new ForbiddenError(
        "Your organizer account must be verified before you can create, publish, or manage events.",
        "ORGANIZER_NOT_VERIFIED"
      );
    }
  }

  private static assertEventNotAdminSuspended(
    currentStatus: EventStatus,
    isAdmin: boolean,
    requestedStatus?: EventStatus
  ) {
    if (isAdmin) return;
    if (currentStatus === EventStatus.SUSPENDED) {
      throw new ForbiddenError(
        "This event has been administratively suspended and cannot be modified or reinstated by the organizer.",
        "EVENT_ADMIN_SUSPENDED"
      );
    }
    if (requestedStatus === EventStatus.SUSPENDED) {
      throw new ForbiddenError(
        "Only administrators may suspend events.",
        "ADMIN_ONLY_EVENT_STATUS"
      );
    }
  }

  private static async assertPaidTicketPricingValid(
    price: number | Prisma.Decimal | string,
    feePayer: FeePayer
  ) {
    const unitPriceKobo = majorToKoboBigInt(
      typeof price === "number" ? price : price.toString()
    );
    if (unitPriceKobo === 0n) {
      return;
    }
    const rule = await PlatformSettingsService.getCommissionRule();
    calculateSingleTicketBreakdown(unitPriceKobo, feePayer, rule);
  }

  private static async assertVerifiedPaystackSubaccountForPaidEvent(
    organizerId: string,
    ticketTypes: Array<{ price: number | Prisma.Decimal | string; isActive?: boolean }>
  ) {
    const hasPaidActiveTier = ticketTypes.some(
      (t) =>
        t.isActive !== false &&
        majorToKoboBigInt(typeof t.price === "number" ? t.price : t.price.toString()) > 0n
    );
    if (!hasPaidActiveTier) {
      return;
    }

    const verifiedPaystack = await prisma.paymentAccount.findFirst({
      where: {
        organizerId,
        provider: PaymentProvider.PAYSTACK,
        isVerified: true,
        isPayoutEligible: true,
      },
      select: { id: true },
    });

    if (!verifiedPaystack) {
      throw new BadRequestError(
        "A verified Paystack payout subaccount is required before publishing an event with paid tickets.",
        "VERIFIED_PAYSTACK_SUBACCOUNT_REQUIRED"
      );
    }
  }

  /**
   * Creates a new event with initial ticket tiers in a single transaction.
   */
  static async createEvent(
    organizerId: string,
    input: Omit<CreateEventInput, "feePayer"> & { feePayer?: FeePayer },
    isAdmin = false,
    onTicketTypesCreated?: (
      pairs: Array<{ inputIndex: number; ticketTypeId: string }>
    ) => void
  ) {
    await this.assertOrganizerVerifiedAndNotSuspended(organizerId, isAdmin);
    const startsAtDate = new Date(input.startsAt);
    const endsAtDate = new Date(input.endsAt);

    if (endsAtDate <= startsAtDate) {
      throw new BadRequestError("Event end date and time must be after the start date and time.");
    }

    const targetStatus = input.status || EventStatus.DRAFT;
    if (!isAdmin && targetStatus === EventStatus.SUSPENDED) {
      throw new ForbiddenError(
        "Only administrators may create or mark an event as suspended.",
        "ADMIN_ONLY_EVENT_STATUS"
      );
    }
    const eventCurrency = (input.currency || DEFAULT_CURRENCY).trim().toUpperCase();
    if (!(SUPPORTED_CURRENCIES as readonly string[]).includes(eventCurrency)) {
      throw new BadRequestError(
        `Unsupported currency "${eventCurrency}". Only ${SUPPORTED_CURRENCIES.join(", ")} is supported.`,
        "UNSUPPORTED_CURRENCY"
      );
    }

    let validatedBannerUrl: string | null = null;
    if (input.bannerUrl !== undefined && input.bannerUrl !== null && input.bannerUrl !== "") {
      const check = validateUploadedBannerDataUrl(input.bannerUrl);
      if (!check.valid) {
        throw new BadRequestError(check.message, "INVALID_BANNER_UPLOAD");
      }
      validatedBannerUrl = check.normalizedDataUrl;
    }

    const eventFeePayer: FeePayer = input.feePayer || FeePayer.CUSTOMER_PAYS;

    if (input.ticketTypes && input.ticketTypes.length > 0) {
      for (const tt of input.ticketTypes) {
        const tierCurrency = (tt.currency || eventCurrency).trim().toUpperCase();
        if (!(SUPPORTED_CURRENCIES as readonly string[]).includes(tierCurrency)) {
          throw new BadRequestError(
            `Unsupported ticket currency "${tierCurrency}". Only ${SUPPORTED_CURRENCIES.join(", ")} is supported.`,
            "UNSUPPORTED_CURRENCY"
          );
        }
        this.validateTicketConfiguration(tt, endsAtDate);
        await this.assertPaidTicketPricingValid(tt.price, eventFeePayer);
        if (tt.earlyBirdDiscount?.enabled) {
          const ebErr = validateEarlyBirdDiscountForPrice(
            tt.price,
            {
              enabled: true,
              discountType: tt.earlyBirdDiscount.discountType,
              amount: tt.earlyBirdDiscount.amount,
              endsAt: tt.earlyBirdDiscount.endsAt || "",
            },
            tt.name
          );
          if (ebErr) {
            throw new BadRequestError(ebErr, "INVALID_EARLY_BIRD_DISCOUNT");
          }
        }
      }
    }

    if (targetStatus === EventStatus.PUBLISHED) {
      const activeTickets = (input.ticketTypes || []).filter((t) => t.isActive !== false);
      if (activeTickets.length === 0) {
        throw new BadRequestError(
          "An event must have at least one active ticket type before it can be published."
        );
      }
      if (endsAtDate <= new Date()) {
        throw new BadRequestError("Cannot publish an event whose end date has already passed.");
      }
      await this.assertVerifiedPaystackSubaccountForPaidEvent(
        organizerId,
        activeTickets
      );
    }

    let slug = input.slug || slugify(input.title);
    if (!slug) slug = `event-${Date.now().toString(36)}`;

    // Verify slug uniqueness, appending suffix if collision exists
    const existing = await prisma.event.findUnique({ where: { slug } });
    if (existing) {
      slug = `${slug}-${Date.now().toString(36)}`;
    }

    const createdTicketPairs: Array<{ inputIndex: number; ticketTypeId: string }> =
      [];

    const event = await prisma.$transaction(async (tx) => {
      const createdEvent = await tx.event.create({
        data: {
          organizerId,
          title: input.title,
          slug,
          description: input.description || null,
          category: input.category || "General",
          venue: input.venue || null,
          address: input.address || null,
          city: input.city || null,
          country: input.country || null,
          isOnline: input.isOnline ?? false,
          onlineStreamUrl: input.onlineStreamUrl || null,
          startsAt: startsAtDate,
          endsAt: endsAtDate,
          bannerUrl: validatedBannerUrl,
          feePayer: eventFeePayer,
          currency: eventCurrency,
          status: targetStatus,
        },
      });

      // Create initial ticket types if provided
      if (input.ticketTypes && input.ticketTypes.length > 0) {
        for (let i = 0; i < input.ticketTypes.length; i++) {
          const tt = input.ticketTypes[i];
          const createdTier = await tx.ticketType.create({
            data: {
              eventId: createdEvent.id,
              name: tt.name,
              description: tt.description || null,
              price: new Prisma.Decimal(normalizePriceDecimalString(tt.price)),
              currency: tt.currency || eventCurrency,
              totalCapacity: tt.totalCapacity,
              availableCapacity: tt.totalCapacity,
              reservedCapacity: 0,
              minPerBooking: tt.minPerBooking || 1,
              maxPerBooking: tt.maxPerBooking || 10,
              salesStartAt: tt.salesStartAt ? new Date(tt.salesStartAt) : null,
              salesEndAt: tt.salesEndAt ? new Date(tt.salesEndAt) : null,
              isActive: tt.isActive ?? true,
            },
          });
          createdTicketPairs.push({
            inputIndex: i,
            ticketTypeId: createdTier.id,
          });
        }
      }

      return createdEvent;
    });

    if (onTicketTypesCreated) {
      onTicketTypesCreated(createdTicketPairs);
    }

    return this.getOrganizerEventById(organizerId, event.id);
  }

  /**
   * Updates an existing event, enforcing organizer ownership and preserving untouched fields.
   */
  static async updateEvent(
    organizerId: string,
    eventId: string,
    input: UpdateEventInput,
    isSuperAdmin = false,
    actorUserId?: string
  ) {
    const existing = await this.getOrganizerEventById(organizerId, eventId, isSuperAdmin);
    await this.assertOrganizerVerifiedAndNotSuspended(existing.organizerId, isSuperAdmin);
    this.assertEventNotAdminSuspended(existing.status, isSuperAdmin, input.status);

    const effectiveFeePayer = input.feePayer ?? existing.feePayer;

    const effectiveStartsAt = input.startsAt
      ? new Date(input.startsAt)
      : new Date(existing.startsAt);
    const effectiveEndsAt = input.endsAt
      ? new Date(input.endsAt)
      : new Date(existing.endsAt);

    if (effectiveEndsAt <= effectiveStartsAt) {
      throw new BadRequestError("Event end date and time must be after the start date and time.");
    }

    // Validate active ticket sales windows and pricing against the effective feePayer
    for (const tt of existing.ticketTypes) {
      if (!tt.isActive) continue;
      this.validateTicketConfiguration(tt, effectiveEndsAt);
      await this.assertPaidTicketPricingValid(tt.price, effectiveFeePayer);
    }

    const effectiveStatus = input.status ?? existing.status;
    if (effectiveStatus === EventStatus.PUBLISHED) {
      const activeTickets = existing.ticketTypes.filter((t) => t.isActive);
      if (activeTickets.length === 0) {
        throw new BadRequestError(
          "An event must have at least one active ticket type before it can be published."
        );
      }
      if (
        (input.status === EventStatus.PUBLISHED || input.endsAt !== undefined) &&
        effectiveEndsAt <= new Date()
      ) {
        throw new BadRequestError("Cannot publish an event whose end date has already passed.");
      }
      if (!isSuperAdmin && existing.status !== EventStatus.PUBLISHED) {
        await this.assertVerifiedPaystackSubaccountForPaidEvent(
          existing.organizerId,
          activeTickets
        );
      }
    }

    // If slug is changing, verify uniqueness
    const newSlug = input.slug ? slugify(input.slug) : undefined;
    if (newSlug && newSlug !== existing.slug) {
      const slugCollision = await prisma.event.findUnique({ where: { slug: newSlug } });
      if (slugCollision && slugCollision.id !== eventId) {
        throw new BadRequestError(`The slug "${newSlug}" is already taken.`);
      }
    }

    let nextCurrency: string | undefined = undefined;
    if (input.currency !== undefined) {
      const normalized = input.currency.trim().toUpperCase();
      if (!(SUPPORTED_CURRENCIES as readonly string[]).includes(normalized)) {
        throw new BadRequestError(
          `Unsupported currency "${normalized}". Only ${SUPPORTED_CURRENCIES.join(", ")} is supported.`,
          "UNSUPPORTED_CURRENCY"
        );
      }
      nextCurrency = normalized;
    }

    let nextBannerUrl: string | null | undefined = undefined;
    if (input.bannerUrl !== undefined) {
      if (input.bannerUrl === null || input.bannerUrl === "") {
        nextBannerUrl = null;
      } else {
        const check = validateUploadedBannerDataUrl(input.bannerUrl);
        if (!check.valid) {
          throw new BadRequestError(check.message, "INVALID_BANNER_UPLOAD");
        }
        nextBannerUrl = check.normalizedDataUrl;
      }
    }

    const updated = await prisma.event.update({
      where: { id: eventId },
      data: {
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(newSlug ? { slug: newSlug } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.category !== undefined ? { category: input.category } : {}),
        ...(input.venue !== undefined ? { venue: input.venue } : {}),
        ...(input.address !== undefined ? { address: input.address } : {}),
        ...(input.city !== undefined ? { city: input.city } : {}),
        ...(input.country !== undefined ? { country: input.country } : {}),
        ...(input.isOnline !== undefined ? { isOnline: input.isOnline } : {}),
        ...(input.onlineStreamUrl !== undefined ? { onlineStreamUrl: input.onlineStreamUrl } : {}),
        ...(input.startsAt !== undefined ? { startsAt: effectiveStartsAt } : {}),
        ...(input.endsAt !== undefined ? { endsAt: effectiveEndsAt } : {}),
        ...(nextBannerUrl !== undefined ? { bannerUrl: nextBannerUrl } : {}),
        ...(input.feePayer !== undefined ? { feePayer: input.feePayer } : {}),
        ...(nextCurrency !== undefined ? { currency: nextCurrency } : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
      },
    });

    if (
      isSuperAdmin &&
      input.status !== undefined &&
      (input.status === EventStatus.SUSPENDED || existing.status === EventStatus.SUSPENDED) &&
      input.status !== existing.status
    ) {
      await prisma.auditLog.create({
        data: {
          userId: actorUserId ?? null,
          action:
            input.status === EventStatus.SUSPENDED
              ? "EVENT_ADMIN_SUSPENDED"
              : "EVENT_ADMIN_REINSTATED",
          entityType: "Event",
          entityId: eventId,
          metadata: {
            previousStatus: existing.status,
            newStatus: input.status,
            organizerId: existing.organizerId,
          } as Prisma.InputJsonValue,
        },
      });
    }

    return this.getOrganizerEventById(organizerId, updated.id, isSuperAdmin);
  }

  /**
   * Updates event lifecycle status (Draft -> Published -> Suspended/Cancelled).
   */
  static async updateEventStatus(
    organizerId: string,
    eventId: string,
    status: EventStatus,
    isSuperAdmin = false,
    actorUserId?: string
  ) {
    const event = await this.getOrganizerEventById(organizerId, eventId, isSuperAdmin);
    await this.assertOrganizerVerifiedAndNotSuspended(event.organizerId, isSuperAdmin);
    this.assertEventNotAdminSuspended(event.status, isSuperAdmin, status);

    // If publishing, ensure at least one active ticket type exists and all active tiers are valid
    if (status === EventStatus.PUBLISHED) {
      const activeTickets = event.ticketTypes.filter((t) => t.isActive);
      if (activeTickets.length === 0) {
        throw new BadRequestError(
          "An event must have at least one active ticket type before it can be published."
        );
      }
      const eventEndsAt = new Date(event.endsAt);
      if (eventEndsAt <= new Date()) {
        throw new BadRequestError("Cannot publish an event whose end date has already passed.");
      }
      for (const tt of activeTickets) {
        this.validateTicketConfiguration(
          {
            name: tt.name,
            price: tt.price ?? 0,
            totalCapacity: tt.totalCapacity ?? 1,
            minPerBooking: tt.minPerBooking ?? 1,
            maxPerBooking: tt.maxPerBooking ?? 10,
            salesStartAt: tt.salesStartAt,
            salesEndAt: tt.salesEndAt,
          },
          eventEndsAt
        );
        await this.assertPaidTicketPricingValid(tt.price ?? 0, event.feePayer);
      }
      if (!isSuperAdmin) {
        await this.assertVerifiedPaystackSubaccountForPaidEvent(
          event.organizerId,
          activeTickets
        );
      }
    }

    const updated = await prisma.event.update({
      where: { id: eventId },
      data: { status },
    });

    if (
      isSuperAdmin &&
      (status === EventStatus.SUSPENDED || event.status === EventStatus.SUSPENDED) &&
      status !== event.status
    ) {
      await prisma.auditLog.create({
        data: {
          userId: actorUserId ?? null,
          action:
            status === EventStatus.SUSPENDED
              ? "EVENT_ADMIN_SUSPENDED"
              : "EVENT_ADMIN_REINSTATED",
          entityType: "Event",
          entityId: eventId,
          metadata: {
            previousStatus: event.status,
            newStatus: status,
            organizerId: event.organizerId,
          } as Prisma.InputJsonValue,
        },
      });
    }

    return updated;
  }

  /**
   * Ticket Type Management: Create or update a ticket tier for an event.
   *
   * CAPACITY & CONCURRENCY PROTECTION:
   * - Committed & reserved capacity is calculated as:
   *     allocatedCapacity = max(totalCapacity - availableCapacity, reservedCapacity)
   * - Reducing `totalCapacity` below `allocatedCapacity` is strictly rejected with BadRequestError.
   * - `newAvailable = existing.availableCapacity + (input.totalCapacity - existing.totalCapacity)`
   *   is verified to satisfy `newAvailable >= 0` and `newAvailable + reservedCapacity <= input.totalCapacity`.
   * - The database update enforces an optimistic concurrency check on the previous
   *   `totalCapacity`, `availableCapacity`, and `reservedCapacity` values so concurrent organizer
   *   edits or concurrent customer ticket reservations cannot overwrite each other.
   */
  static async upsertTicketType(
    organizerId: string,
    eventId: string,
    input: TicketTypeInput,
    isSuperAdmin = false
  ) {
    // Enforce event ownership
    const event = await this.getOrganizerEventById(organizerId, eventId, isSuperAdmin);
    await this.assertOrganizerVerifiedAndNotSuspended(event.organizerId, isSuperAdmin);
    this.assertEventNotAdminSuspended(event.status, isSuperAdmin);
    const eventEndsAt = event.endsAt ? new Date(event.endsAt) : undefined;

    this.validateTicketConfiguration(input, eventEndsAt);
    await this.assertPaidTicketPricingValid(input.price, event.feePayer);

    if (input.earlyBirdDiscount?.enabled) {
      const ebErr = validateEarlyBirdDiscountForPrice(
        input.price,
        {
          enabled: true,
          discountType: input.earlyBirdDiscount.discountType,
          amount: input.earlyBirdDiscount.amount,
          endsAt: input.earlyBirdDiscount.endsAt || "",
        },
        input.name
      );
      if (ebErr) {
        throw new BadRequestError(ebErr, "INVALID_EARLY_BIRD_DISCOUNT");
      }
    }

    const normalizedPrice = new Prisma.Decimal(normalizePriceDecimalString(input.price));
    const resolvedCurrency = (input.currency || event.currency || DEFAULT_CURRENCY)
      .trim()
      .toUpperCase();
    if (!(SUPPORTED_CURRENCIES as readonly string[]).includes(resolvedCurrency)) {
      throw new BadRequestError(
        `Unsupported ticket currency "${resolvedCurrency}". Only ${SUPPORTED_CURRENCIES.join(", ")} is supported.`,
        "UNSUPPORTED_CURRENCY"
      );
    }

    if (input.id) {
      // Update existing ticket type
      const existing = await prisma.ticketType.findFirst({
        where: { id: input.id, eventId },
      });

      if (!existing) {
        throw new NotFoundError("Ticket type not found on this event.");
      }

      // Guard against deactivating the last active ticket type on a PUBLISHED event
      if (
        event.status === EventStatus.PUBLISHED &&
        existing.isActive &&
        input.isActive === false
      ) {
        const otherActiveTiers = (event.ticketTypes || []).filter(
          (t) => t.isActive && t.id !== existing.id
        );
        if (otherActiveTiers.length === 0) {
          throw new BadRequestError(
            "Cannot deactivate the only active ticket type on a published event."
          );
        }
      }

      const reserved = existing.reservedCapacity ?? 0;
      const allocatedFromCapacity = Math.max(
        0,
        existing.totalCapacity - existing.availableCapacity
      );
      const committedAndReserved = Math.max(allocatedFromCapacity, reserved);

      if (input.totalCapacity < committedAndReserved) {
        throw new BadRequestError(
          `Cannot reduce total capacity to ${input.totalCapacity} below already sold and reserved tickets (${committedAndReserved}).`,
          "CAPACITY_BELOW_COMMITTED",
          {
            requestedCapacity: input.totalCapacity,
            committedAndReserved,
            reservedCapacity: reserved,
          }
        );
      }

      const capacityDiff = input.totalCapacity - existing.totalCapacity;
      const newAvailable = existing.availableCapacity + capacityDiff;

      if (newAvailable < 0 || newAvailable + reserved > input.totalCapacity) {
        throw new BadRequestError(
          "Updating ticket quantity would create negative or inconsistent inventory.",
          "INCONSISTENT_INVENTORY"
        );
      }

      try {
        return await prisma.ticketType.update({
          where: {
            id: input.id,
            eventId,
            totalCapacity: existing.totalCapacity,
            availableCapacity: existing.availableCapacity,
            ...(typeof existing.reservedCapacity === "number"
              ? { reservedCapacity: existing.reservedCapacity }
              : {}),
          },
          data: {
            name: input.name,
            description: input.description || null,
            price: normalizedPrice,
            currency: resolvedCurrency,
            totalCapacity: input.totalCapacity,
            availableCapacity: newAvailable,
            minPerBooking: input.minPerBooking,
            maxPerBooking: input.maxPerBooking,
            salesStartAt: input.salesStartAt ? new Date(input.salesStartAt) : null,
            salesEndAt: input.salesEndAt ? new Date(input.salesEndAt) : null,
            isActive: input.isActive,
          },
        });
      } catch (err) {
        if (
          err instanceof Prisma.PrismaClientKnownRequestError &&
          err.code === "P2025"
        ) {
          throw new ConflictError(
            "Ticket inventory changed concurrently while updating. Please refresh and try again.",
            "CONCURRENT_INVENTORY_MODIFICATION"
          );
        }
        throw err;
      }
    }

    // Create new ticket type
    return prisma.ticketType.create({
      data: {
        eventId,
        name: input.name,
        description: input.description || null,
        price: normalizedPrice,
        currency: resolvedCurrency,
        totalCapacity: input.totalCapacity,
        availableCapacity: input.totalCapacity,
        reservedCapacity: 0,
        minPerBooking: input.minPerBooking,
        maxPerBooking: input.maxPerBooking,
        salesStartAt: input.salesStartAt ? new Date(input.salesStartAt) : null,
        salesEndAt: input.salesEndAt ? new Date(input.salesEndAt) : null,
        isActive: input.isActive,
      },
    });
  }

  /**
   * Deactivates or removes a ticket type.
   */
  static async deleteTicketType(
    organizerId: string,
    eventId: string,
    ticketTypeId: string,
    isSuperAdmin = false
  ) {
    const event = await this.getOrganizerEventById(organizerId, eventId, isSuperAdmin);
    await this.assertOrganizerVerifiedAndNotSuspended(event.organizerId, isSuperAdmin);
    this.assertEventNotAdminSuspended(event.status, isSuperAdmin);

    const ticketType = await prisma.ticketType.findFirst({
      where: { id: ticketTypeId, eventId },
      include: {
        _count: {
          select: { tickets: true },
        },
      },
    });

    if (!ticketType) {
      throw new NotFoundError("Ticket type not found.");
    }

    // Guard against removing or deactivating the last active ticket type on a PUBLISHED event
    if (event.status === EventStatus.PUBLISHED && ticketType.isActive) {
      const otherActiveTiers = (event.ticketTypes || []).filter(
        (t) => t.isActive && t.id !== ticketTypeId
      );
      if (otherActiveTiers.length === 0) {
        throw new BadRequestError(
          "Cannot remove or deactivate the only active ticket type on a published event."
        );
      }
    }

    const hasSoldOrReserved =
      (ticketType._count?.tickets ?? 0) > 0 ||
      (ticketType.reservedCapacity ?? 0) > 0 ||
      ticketType.availableCapacity < ticketType.totalCapacity;

    // If tickets or reservations already exist, soft-delete by deactivating
    if (hasSoldOrReserved) {
      return prisma.ticketType.update({
        where: { id: ticketTypeId },
        data: { isActive: false },
      });
    }

    // Hard delete if no tickets or reservations exist yet
    return prisma.ticketType.delete({
      where: { id: ticketTypeId },
    });
  }
}
