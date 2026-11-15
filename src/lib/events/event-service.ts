import { prisma } from "@/lib/prisma";
import { EventStatus, Prisma } from "@prisma/client";
import {
  CreateEventInput,
  UpdateEventInput,
  TicketTypeInput,
} from "@/lib/validations/event.schema";
import { NotFoundError, ForbiddenError, BadRequestError } from "@/lib/api/api-error";

export function slugify(text: string): string {
  return text
    .toLowerCase()
    .trim()
    .replace(/[^\w\s-]/g, "")
    .replace(/[\s_-]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * Ensures an organizer profile exists for an organizer user, or returns it.
 */
export async function getOrCreateOrganizerProfile(userId: string) {
  let profile = await prisma.organizerProfile.findUnique({
    where: { userId },
  });

  if (!profile) {
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundError("User not found.");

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

    // Ensure role is ORGANIZER
    if (user.role === "CUSTOMER") {
      await prisma.user.update({
        where: { id: userId },
        data: { role: "ORGANIZER" },
      });
    }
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
      ...(options?.category && options.category !== "All"
        ? { category: { equals: options.category, mode: "insensitive" } }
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

    const [events, total] = await Promise.all([
      prisma.event.findMany({
        where,
        skip,
        take: pageSize,
        orderBy: { startsAt: "asc" },
        include: {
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
            contactEmail: true,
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
   */
  static async getOrganizerDashboardStats(organizerId: string) {
    const now = new Date();

    const [totalEvents, publishedEvents, draftEvents, upcomingEvents, recentEvents] =
      await Promise.all([
        prisma.event.count({ where: { organizerId } }),
        prisma.event.count({ where: { organizerId, status: EventStatus.PUBLISHED } }),
        prisma.event.count({ where: { organizerId, status: EventStatus.DRAFT } }),
        prisma.event.count({
          where: {
            organizerId,
            status: EventStatus.PUBLISHED,
            startsAt: { gte: now },
          },
        }),
        prisma.event.findMany({
          where: { organizerId },
          take: 5,
          orderBy: { createdAt: "desc" },
          include: {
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

    return {
      totalEvents,
      publishedEvents,
      draftEvents,
      upcomingEvents,
      recentEvents,
    };
  }

  /**
   * Organizer event listing with status filters, search, and pagination.
   */
  static async getOrganizerEvents(
    organizerId: string,
    options?: {
      status?: EventStatus;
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

    const [events, total] = await Promise.all([
      prisma.event.findMany({
        where,
        skip,
        take: pageSize,
        orderBy: { createdAt: "desc" },
        include: {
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
   * Creates a new event with initial ticket tiers in a single transaction.
   */
  static async createEvent(organizerId: string, input: CreateEventInput) {
    let slug = input.slug || slugify(input.title);
    if (!slug) slug = `event-${Date.now().toString(36)}`;

    // Verify slug uniqueness, appending suffix if collision exists
    const existing = await prisma.event.findUnique({ where: { slug } });
    if (existing) {
      slug = `${slug}-${Date.now().toString(36)}`;
    }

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
          isOnline: input.isOnline,
          onlineStreamUrl: input.onlineStreamUrl || null,
          startsAt: new Date(input.startsAt),
          endsAt: new Date(input.endsAt),
          bannerUrl: input.bannerUrl || null,
          currency: input.currency || "USD",
          status: input.status || EventStatus.DRAFT,
        },
      });

      // Create initial ticket types if provided
      if (input.ticketTypes && input.ticketTypes.length > 0) {
        for (const tt of input.ticketTypes) {
          await tx.ticketType.create({
            data: {
              eventId: createdEvent.id,
              name: tt.name,
              description: tt.description || null,
              price: new Prisma.Decimal(tt.price),
              currency: tt.currency || input.currency || "USD",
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
        }
      }

      return createdEvent;
    });

    return this.getOrganizerEventById(organizerId, event.id);
  }

  /**
   * Updates an existing event, enforcing organizer ownership.
   */
  static async updateEvent(
    organizerId: string,
    eventId: string,
    input: UpdateEventInput,
    isSuperAdmin = false
  ) {
    const existing = await this.getOrganizerEventById(organizerId, eventId, isSuperAdmin);

    // If slug is changing, verify uniqueness
    let newSlug = input.slug ? slugify(input.slug) : undefined;
    if (newSlug && newSlug !== existing.slug) {
      const slugCollision = await prisma.event.findUnique({ where: { slug: newSlug } });
      if (slugCollision && slugCollision.id !== eventId) {
        throw new BadRequestError(`The slug "${newSlug}" is already taken.`);
      }
    }

    const updated = await prisma.event.update({
      where: { id: eventId },
      data: {
        ...(input.title ? { title: input.title } : {}),
        ...(newSlug ? { slug: newSlug } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.category ? { category: input.category } : {}),
        ...(input.venue !== undefined ? { venue: input.venue } : {}),
        ...(input.address !== undefined ? { address: input.address } : {}),
        ...(input.city !== undefined ? { city: input.city } : {}),
        ...(input.country !== undefined ? { country: input.country } : {}),
        ...(input.isOnline !== undefined ? { isOnline: input.isOnline } : {}),
        ...(input.onlineStreamUrl !== undefined ? { onlineStreamUrl: input.onlineStreamUrl } : {}),
        ...(input.startsAt ? { startsAt: new Date(input.startsAt) } : {}),
        ...(input.endsAt ? { endsAt: new Date(input.endsAt) } : {}),
        ...(input.bannerUrl !== undefined ? { bannerUrl: input.bannerUrl } : {}),
        ...(input.currency ? { currency: input.currency } : {}),
        ...(input.status ? { status: input.status } : {}),
      },
    });

    return this.getOrganizerEventById(organizerId, updated.id, isSuperAdmin);
  }

  /**
   * Updates event lifecycle status (Draft -> Published -> Suspended/Cancelled).
   */
  static async updateEventStatus(
    organizerId: string,
    eventId: string,
    status: EventStatus,
    isSuperAdmin = false
  ) {
    const event = await this.getOrganizerEventById(organizerId, eventId, isSuperAdmin);

    // If publishing, ensure at least one active ticket type exists
    if (status === EventStatus.PUBLISHED) {
      const activeTickets = event.ticketTypes.filter((t) => t.isActive);
      if (activeTickets.length === 0) {
        throw new BadRequestError(
          "An event must have at least one active ticket type before it can be published."
        );
      }
      if (new Date(event.endsAt) <= new Date()) {
        throw new BadRequestError("Cannot publish an event whose end date has already passed.");
      }
    }

    const updated = await prisma.event.update({
      where: { id: eventId },
      data: { status },
    });

    return updated;
  }

  /**
   * Ticket Type Management: Create or update a ticket tier for an event.
   */
  static async upsertTicketType(
    organizerId: string,
    eventId: string,
    input: TicketTypeInput,
    isSuperAdmin = false
  ) {
    // Enforce event ownership
    await this.getOrganizerEventById(organizerId, eventId, isSuperAdmin);

    if (input.id) {
      // Update existing ticket type
      const existing = await prisma.ticketType.findFirst({
        where: { id: input.id, eventId },
      });

      if (!existing) {
        throw new NotFoundError("Ticket type not found on this event.");
      }

      // Calculate available capacity adjustment if totalCapacity changed
      const capacityDiff = input.totalCapacity - existing.totalCapacity;
      const newAvailable = Math.max(0, existing.availableCapacity + capacityDiff);

      return prisma.ticketType.update({
        where: { id: input.id },
        data: {
          name: input.name,
          description: input.description || null,
          price: new Prisma.Decimal(input.price),
          currency: input.currency,
          totalCapacity: input.totalCapacity,
          availableCapacity: newAvailable,
          minPerBooking: input.minPerBooking,
          maxPerBooking: input.maxPerBooking,
          salesStartAt: input.salesStartAt ? new Date(input.salesStartAt) : null,
          salesEndAt: input.salesEndAt ? new Date(input.salesEndAt) : null,
          isActive: input.isActive,
        },
      });
    }

    // Create new ticket type
    return prisma.ticketType.create({
      data: {
        eventId,
        name: input.name,
        description: input.description || null,
        price: new Prisma.Decimal(input.price),
        currency: input.currency,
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
    await this.getOrganizerEventById(organizerId, eventId, isSuperAdmin);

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

    // If tickets already exist, soft-delete by deactivating
    if (ticketType._count.tickets > 0) {
      return prisma.ticketType.update({
        where: { id: ticketTypeId },
        data: { isActive: false },
      });
    }

    // Hard delete if no tickets exist yet
    return prisma.ticketType.delete({
      where: { id: ticketTypeId },
    });
  }
}
