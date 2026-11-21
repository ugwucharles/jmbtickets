import crypto from "crypto";
import {
  BookingStatus,
  EventStatus,
  PaymentStatus,
  Prisma,
  RefundStatus,
  TicketStatus,
  UserRole,
} from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { APP_CONFIG } from "@/constants";
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from "@/lib/api/api-error";
import { CreateBookingInput } from "@/lib/validations/booking.schema";
import {
  reserveInventoryAtomically,
  releaseReservedInventory,
  InventoryReservationItem,
} from "@/lib/inventory/inventory-manager";
import {
  fromMinorUnits,
  generateBookingReference,
  toMinorUnits,
} from "@/lib/utils";
import { buildTicketQrPayload } from "@/lib/tickets/ticket-issuance-service";
import {
  calculateBookingFeeBreakdown,
  koboToNairaString,
  majorToKoboBigInt,
} from "@/lib/finance/fee-calculator";
import { PlatformSettingsService } from "@/lib/finance/platform-settings-service";

export class BookingService {
  /**
   * Creates a new PENDING booking and atomically reserves ticket inventory.
   * All ticket prices, currency, limits, sales windows, and totals are enforced strictly on the server.
   */
  static async createBooking(
    userId: string,
    input: CreateBookingInput,
    now: Date = new Date()
  ) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        phone: true,
        isActive: true,
      },
    });

    if (!user || !user.isActive) {
      throw new NotFoundError("Active user account not found.");
    }

    const event = await prisma.event.findFirst({
      where: {
        id: input.eventId,
        status: EventStatus.PUBLISHED,
      },
      include: {
        ticketTypes: true,
      },
    });

    if (!event) {
      throw new NotFoundError(
        "Event not found or is not currently published for ticket sales."
      );
    }

    if (new Date(event.endsAt) <= now) {
      throw new BadRequestError(
        "Ticket sales have closed because this event has already ended.",
        "EVENT_ENDED"
      );
    }

    const tierMap = new Map(event.ticketTypes.map((t) => [t.id, t]));
    const reservationItems: InventoryReservationItem[] = [];
    const preparedItems: Array<{
      ticketTypeId: string;
      quantity: number;
      unitPriceDecimal: string;
      subtotalDecimal: string;
      currency: string;
      attendees: Prisma.InputJsonValue | typeof Prisma.JsonNull;
    }> = [];

    let totalMinorUnits = 0;
    let totalTicketCount = 0;
    let bookingCurrency: string | null = null;

    for (const reqItem of input.items) {
      const tier = tierMap.get(reqItem.ticketTypeId);
      if (!tier || tier.eventId !== event.id) {
        throw new BadRequestError(
          `Ticket tier ${reqItem.ticketTypeId} does not belong to this event.`,
          "INVALID_TICKET_TIER"
        );
      }

      if (!tier.isActive) {
        throw new BadRequestError(
          `Ticket tier "${tier.name}" is inactive and unavailable for purchase.`,
          "TICKET_TIER_INACTIVE"
        );
      }

      if (tier.salesStartAt && new Date(tier.salesStartAt) > now) {
        throw new BadRequestError(
          `Ticket sales for "${tier.name}" have not started yet.`,
          "TICKET_SALES_NOT_STARTED"
        );
      }

      if (tier.salesEndAt && new Date(tier.salesEndAt) < now) {
        throw new BadRequestError(
          `Ticket sales for "${tier.name}" have ended.`,
          "TICKET_SALES_ENDED"
        );
      }

      if (reqItem.quantity < tier.minPerBooking) {
        throw new BadRequestError(
          `Minimum quantity for "${tier.name}" is ${tier.minPerBooking}.`,
          "MIN_PER_BOOKING_VIOLATION"
        );
      }

      if (reqItem.quantity > tier.maxPerBooking) {
        throw new BadRequestError(
          `Maximum quantity for "${tier.name}" is ${tier.maxPerBooking}.`,
          "MAX_PER_BOOKING_VIOLATION"
        );
      }

      if (tier.availableCapacity < reqItem.quantity) {
        throw new BadRequestError(
          `Only ${tier.availableCapacity} ticket(s) remaining for "${tier.name}".`,
          "INSUFFICIENT_INVENTORY"
        );
      }

      if (!bookingCurrency) {
        bookingCurrency = tier.currency;
      } else if (tier.currency !== bookingCurrency) {
        throw new BadRequestError(
          "Cannot mix ticket tiers with different currencies in a single booking.",
          "MIXED_CURRENCY_NOT_ALLOWED"
        );
      }

      if (
        reqItem.attendees &&
        reqItem.attendees.length > 0 &&
        reqItem.attendees.length !== reqItem.quantity
      ) {
        throw new BadRequestError(
          `Attendee details count (${reqItem.attendees.length}) must match quantity (${reqItem.quantity}) for "${tier.name}".`,
          "ATTENDEE_COUNT_MISMATCH"
        );
      }

      const unitMinor = toMinorUnits(tier.price.toString());
      const subtotalMinor = unitMinor * reqItem.quantity;

      totalMinorUnits += subtotalMinor;
      totalTicketCount += reqItem.quantity;

      reservationItems.push({
        ticketTypeId: tier.id,
        quantity: reqItem.quantity,
      });

      preparedItems.push({
        ticketTypeId: tier.id,
        quantity: reqItem.quantity,
        unitPriceDecimal: fromMinorUnits(unitMinor),
        subtotalDecimal: fromMinorUnits(subtotalMinor),
        currency: tier.currency,
        attendees:
          reqItem.attendees && reqItem.attendees.length > 0
            ? (reqItem.attendees as unknown as Prisma.InputJsonValue)
            : Prisma.JsonNull,
      });
    }

    if (totalTicketCount < 1 || totalTicketCount > APP_CONFIG.maxTicketsPerBooking) {
      throw new BadRequestError(
        `Total tickets per booking must be between 1 and ${APP_CONFIG.maxTicketsPerBooking}.`,
        "BOOKING_QUANTITY_LIMIT_EXCEEDED"
      );
    }

    const rule = await PlatformSettingsService.getCommissionRule();
    const feeBreakdown = calculateBookingFeeBreakdown(
      preparedItems.map((p) => ({
        unitPriceKobo: majorToKoboBigInt(p.unitPriceDecimal),
        quantity: p.quantity,
      })),
      event.feePayer,
      rule
    );

    const authoritativeCurrency = bookingCurrency || event.currency;
    const expiresAt = new Date(
      now.getTime() + APP_CONFIG.bookingHoldMinutes * 60 * 1000
    );

    const customerName =
      input.customerName?.trim() ||
      `${user.firstName} ${user.lastName}`.trim();
    const customerEmail = input.customerEmail?.trim().toLowerCase() || user.email;
    const customerPhone = input.customerPhone?.trim() || user.phone || null;

    // Generate unique booking reference
    let bookingReference = generateBookingReference();
    const existingRef = await prisma.booking.findUnique({
      where: { bookingReference },
      select: { id: true },
    });
    if (existingRef) {
      bookingReference = `JMB-${now.getFullYear()}-${crypto
        .randomBytes(5)
        .toString("hex")
        .toUpperCase()}`;
    }

    const createdBookingId = await prisma.$transaction(
      async (tx) => {
        // 1. Atomically reserve all requested ticket tiers with PostgreSQL row-level locks
        //    (pre-checks already ran above; SQL WHERE enforces all predicates atomically)
        await reserveInventoryAtomically(tx, reservationItems, now, {
          skipPreCheck: true,
        });

        // 2. Create PENDING booking header + authoritative BookingItem lines
        const created = await tx.booking.create({
          data: {
            bookingReference,
            userId: user.id,
            eventId: event.id,
            customerName,
            customerEmail,
            customerPhone,
            totalAmount: new Prisma.Decimal(
              koboToNairaString(feeBreakdown.customerTotalKobo)
            ),
            ticketSubtotalKobo: feeBreakdown.ticketSubtotalKobo,
            platformFeeKobo: feeBreakdown.platformFeeKobo,
            customerTotalKobo: feeBreakdown.customerTotalKobo,
            organizerProceedsKobo: feeBreakdown.organizerProceedsKobo,
            feePayer: feeBreakdown.feePayer,
            commissionRateBps: feeBreakdown.commissionRateBps,
            commissionFlatFeeKobo: feeBreakdown.commissionFlatFeeKobo,
            currency: authoritativeCurrency,
            status: BookingStatus.PENDING,
            expectedTicketCount: totalTicketCount,
            ticketsIssued: false,
            expiresAt,
            notes: input.notes || null,
            items: {
              create: preparedItems.map((item, idx) => {
                const lineFee = feeBreakdown.items[idx];
                return {
                  ticketTypeId: item.ticketTypeId,
                  eventId: event.id,
                  quantity: item.quantity,
                  unitPrice: new Prisma.Decimal(item.unitPriceDecimal),
                  subtotal: new Prisma.Decimal(item.subtotalDecimal),
                  unitPriceKobo: lineFee.unitPriceKobo,
                  subtotalKobo: lineFee.subtotalKobo,
                  feePayer: feeBreakdown.feePayer,
                  commissionRateBps: feeBreakdown.commissionRateBps,
                  commissionFlatFeeKobo: feeBreakdown.commissionFlatFeeKobo,
                  platformFeeKobo: lineFee.platformFeeKobo,
                  organizerProceedsKobo: lineFee.organizerProceedsKobo,
                  currency: item.currency,
                  attendees: item.attendees,
                };
              }),
            },
          },
          select: { id: true },
        });
        return created.id;
      },
      { maxWait: 10000, timeout: 15000 }
    );

    return prisma.booking.findUniqueOrThrow({
      where: { id: createdBookingId },
      include: {
        event: {
          select: {
            id: true,
            title: true,
            slug: true,
            startsAt: true,
            endsAt: true,
            venue: true,
            city: true,
            country: true,
            isOnline: true,
            currency: true,
            organizerId: true,
          },
        },
        items: {
          include: {
            ticketType: {
              select: {
                id: true,
                name: true,
                description: true,
                price: true,
                currency: true,
              },
            },
          },
        },
        payments: true,
        tickets: true,
      },
    });
  }

  /**
   * Lists bookings belonging to the authenticated customer.
   */
  static async getCustomerBookings(userId: string) {
    return prisma.booking.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      include: {
        event: {
          select: {
            id: true,
            title: true,
            slug: true,
            startsAt: true,
            endsAt: true,
            venue: true,
            city: true,
            country: true,
            isOnline: true,
            bannerUrl: true,
            currency: true,
          },
        },
        items: {
          include: {
            ticketType: {
              select: { id: true, name: true, price: true, currency: true },
            },
          },
        },
        payments: {
          orderBy: { createdAt: "desc" },
          select: {
            id: true,
            provider: true,
            providerReference: true,
            amount: true,
            currency: true,
            status: true,
            paymentMethod: true,
            verifiedAt: true,
            createdAt: true,
          },
        },
        _count: {
          select: { tickets: true },
        },
      },
    });
  }

  /**
   * Retrieves a single booking with strict ownership verification.
   * Customers can only view their own bookings; organizers can view bookings for their own events;
   * ADMIN and SUPER_ADMIN can view any booking.
   */
  static async getBookingByIdForActor(
    bookingId: string,
    actor: {
      id: string;
      role: UserRole;
      organizerProfile?: {
        id: string;
        isSuspended?: boolean;
        suspendedReason?: string | null;
      } | null;
    }
  ) {
    const booking = await prisma.booking.findUnique({
      where: { id: bookingId },
      include: {
        event: {
          select: {
            id: true,
            organizerId: true,
            title: true,
            slug: true,
            startsAt: true,
            endsAt: true,
            venue: true,
            address: true,
            city: true,
            country: true,
            isOnline: true,
            bannerUrl: true,
            currency: true,
            organizer: {
              select: {
                id: true,
                organizationName: true,
                slug: true,
                contactEmail: true,
              },
            },
          },
        },
        items: {
          include: {
            ticketType: {
              select: {
                id: true,
                name: true,
                description: true,
                price: true,
                currency: true,
              },
            },
          },
        },
        payments: {
          orderBy: { createdAt: "desc" },
          select: {
            id: true,
            provider: true,
            providerReference: true,
            providerTransactionId: true,
            amount: true,
            currency: true,
            status: true,
            paymentMethod: true,
            failureReason: true,
            verifiedAt: true,
            refundedAt: true,
            createdAt: true,
          },
        },
        tickets: {
          orderBy: { createdAt: "asc" },
          include: {
            ticketType: {
              select: { id: true, name: true },
            },
          },
        },
        emailOutbox: {
          orderBy: { createdAt: "desc" },
          select: {
            id: true,
            status: true,
            attempts: true,
            lastError: true,
            sentAt: true,
          },
        },
        refunds: {
          orderBy: { createdAt: "desc" },
          select: {
            id: true,
            status: true,
            amountKobo: true,
            currency: true,
            reason: true,
            reviewNote: true,
            providerRefundReference: true,
            ticketIds: true,
            createdAt: true,
            processedAt: true,
          },
        },
      },
    });

    if (!booking) {
      throw new NotFoundError("Booking not found.");
    }

    const isAdmin =
      actor.role === UserRole.ADMIN || actor.role === UserRole.SUPER_ADMIN;
    const isOwner = booking.userId === actor.id;
    const matchesEventOrganizer =
      actor.role === UserRole.ORGANIZER &&
      actor.organizerProfile?.id === booking.event.organizerId;

    if (!isAdmin && !isOwner && matchesEventOrganizer) {
      let suspended = actor.organizerProfile?.isSuspended;
      let suspendedReason = actor.organizerProfile?.suspendedReason;
      if (suspended === undefined && actor.organizerProfile?.id) {
        const org = await prisma.organizerProfile.findUnique({
          where: { id: actor.organizerProfile.id },
          select: { isSuspended: true, suspendedReason: true },
        });
        suspended = org?.isSuspended;
        suspendedReason = org?.suspendedReason;
      }
      if (suspended) {
        throw new ForbiddenError(
          suspendedReason
            ? `Organizer account is suspended: ${suspendedReason}`
            : "Your organizer account is suspended and cannot access organizer booking records.",
          "ORGANIZER_SUSPENDED"
        );
      }
    }

    const isEventOrganizer = matchesEventOrganizer;

    if (!isAdmin && !isOwner && !isEventOrganizer) {
      throw new NotFoundError("Booking not found.");
    }

    return {
      ...booking,
      tickets: booking.tickets.map((t) => ({
        ...t,
        qrPayload:
          booking.status === BookingStatus.CONFIRMED &&
          t.status !== TicketStatus.REFUNDED &&
          t.status !== TicketStatus.CANCELLED
            ? buildTicketQrPayload(t)
            : null,
      })),
    };
  }

  /**
   * Atomically expires a PENDING booking (PENDING -> EXPIRED) and releases its reserved inventory.
   * Conditional `updateMany({ where: { id, status: PENDING } })` guarantees inventory is released at most once.
   */
  static async expirePendingBooking(
    bookingId: string,
    now: Date = new Date(),
    reason = "HOLD_EXPIRED"
  ): Promise<{ expired: boolean; bookingId: string }> {
    return prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT id FROM "Booking" WHERE id = ${bookingId} FOR UPDATE`;

      const booking = await tx.booking.findUnique({
        where: { id: bookingId },
        include: { items: true },
      });

      if (!booking || booking.status !== BookingStatus.PENDING) {
        return { expired: false, bookingId };
      }

      const updated = await tx.booking.updateMany({
        where: {
          id: bookingId,
          status: BookingStatus.PENDING,
        },
        data: {
          status: BookingStatus.EXPIRED,
          expiredAt: now,
        },
      });

      if (updated.count !== 1) {
        return { expired: false, bookingId };
      }

      if (booking.items.length > 0) {
        await releaseReservedInventory(
          tx,
          booking.items.map((item) => ({
            ticketTypeId: item.ticketTypeId,
            quantity: item.quantity,
          }))
        );
      }

      // Mark any pending payment attempts for this expired booking as FAILED
      await tx.payment.updateMany({
        where: {
          bookingId,
          status: PaymentStatus.PENDING,
        },
        data: {
          status: PaymentStatus.FAILED,
          failureReason: `Booking expired (${reason})`,
        },
      });

      return { expired: true, bookingId };
    }, { maxWait: 10000, timeout: 15000 });
  }

  /**
   * Cancels an unpaid PENDING booking on customer request and releases reserved inventory.
   */
  static async cancelPendingBooking(
    bookingId: string,
    userId: string,
    now: Date = new Date()
  ) {
    return prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT id FROM "Booking" WHERE id = ${bookingId} FOR UPDATE`;

      const booking = await tx.booking.findUnique({
        where: { id: bookingId },
        include: { items: true },
      });

      if (!booking) {
        throw new NotFoundError("Booking not found.");
      }

      if (booking.userId !== userId) {
        throw new NotFoundError("Booking not found.");
      }

      if (booking.status !== BookingStatus.PENDING) {
        throw new ConflictError(
          `Cannot cancel a booking in ${booking.status} status.`,
          "INVALID_BOOKING_STATUS"
        );
      }

      const updated = await tx.booking.updateMany({
        where: {
          id: bookingId,
          status: BookingStatus.PENDING,
        },
        data: {
          status: BookingStatus.CANCELLED,
          cancelledAt: now,
        },
      });

      if (updated.count !== 1) {
        throw new ConflictError("Booking state changed concurrently.");
      }

      if (booking.items.length > 0) {
        await releaseReservedInventory(
          tx,
          booking.items.map((item) => ({
            ticketTypeId: item.ticketTypeId,
            quantity: item.quantity,
          }))
        );
      }

      await tx.payment.updateMany({
        where: { bookingId, status: PaymentStatus.PENDING },
        data: {
          status: PaymentStatus.FAILED,
          failureReason: "Booking cancelled by customer",
        },
      });

      return { bookingId, status: BookingStatus.CANCELLED };
    }, { maxWait: 10000, timeout: 15000 });
  }

  /**
   * Batch expiration helper for stale PENDING bookings whose hold window has elapsed.
   */
  static async expireStalePendingBookings(now: Date = new Date()): Promise<number> {
    const stale = await prisma.booking.findMany({
      where: {
        status: BookingStatus.PENDING,
        expiresAt: { lte: now },
      },
      select: { id: true },
      take: 50,
    });

    let expiredCount = 0;
    for (const row of stale) {
      const res = await this.expirePendingBooking(row.id, now, "HOLD_WINDOW_ELAPSED");
      if (res.expired) expiredCount++;
    }
    return expiredCount;
  }

  /**
   * Retrieves a single IndividualTicket with QR payload and strict ownership checks.
   */
  static async getIndividualTicketForActor(
    ticketId: string,
    actor: {
      id: string;
      role: UserRole;
      organizerProfile?: {
        id: string;
        isSuspended?: boolean;
        suspendedReason?: string | null;
      } | null;
    }
  ) {
    const ticket = await prisma.individualTicket.findUnique({
      where: { id: ticketId },
      include: {
        ticketType: {
          select: { id: true, name: true, description: true, currency: true },
        },
        booking: {
          select: {
            id: true,
            bookingReference: true,
            userId: true,
            status: true,
            currency: true,
            customerName: true,
            customerEmail: true,
            refunds: {
              where: {
                status: {
                  in: [
                    RefundStatus.REQUESTED,
                    RefundStatus.APPROVED,
                    RefundStatus.PROCESSING,
                  ],
                },
              },
              select: {
                id: true,
                status: true,
                ticketIds: true,
              },
            },
          },
        },
        event: {
          select: {
            id: true,
            organizerId: true,
            title: true,
            slug: true,
            startsAt: true,
            endsAt: true,
            venue: true,
            address: true,
            city: true,
            country: true,
            isOnline: true,
            bannerUrl: true,
          },
        },
      },
    });

    if (!ticket) {
      throw new NotFoundError("Ticket not found.");
    }

    const isAdmin =
      actor.role === UserRole.ADMIN || actor.role === UserRole.SUPER_ADMIN;
    const isOwner = ticket.booking.userId === actor.id;
    const matchesEventOrganizer =
      actor.role === UserRole.ORGANIZER &&
      actor.organizerProfile?.id === ticket.event.organizerId;

    if (!isAdmin && !isOwner && matchesEventOrganizer) {
      let suspended = actor.organizerProfile?.isSuspended;
      let suspendedReason = actor.organizerProfile?.suspendedReason;
      if (suspended === undefined && actor.organizerProfile?.id) {
        const org = await prisma.organizerProfile.findUnique({
          where: { id: actor.organizerProfile.id },
          select: { isSuspended: true, suspendedReason: true },
        });
        suspended = org?.isSuspended;
        suspendedReason = org?.suspendedReason;
      }
      if (suspended) {
        throw new ForbiddenError(
          suspendedReason
            ? `Organizer account is suspended: ${suspendedReason}`
            : "Your organizer account is suspended and cannot access organizer ticket records.",
          "ORGANIZER_SUSPENDED"
        );
      }
    }

    const isEventOrganizer = matchesEventOrganizer;

    if (!isAdmin && !isOwner && !isEventOrganizer) {
      throw new NotFoundError("Ticket not found.");
    }

    if (
      ticket.booking.status !== BookingStatus.CONFIRMED &&
      ticket.status === TicketStatus.VALID
    ) {
      throw new ConflictError("Tickets are not available until booking is confirmed.");
    }

    const activeRefund = ticket.booking.refunds?.find((r) => {
      const ticketIdList = Array.isArray(r.ticketIds)
        ? (r.ticketIds as string[])
        : [];
      return ticketIdList.length === 0 || ticketIdList.includes(ticket.id);
    });

    return {
      ...ticket,
      activeRefundStatus: activeRefund ? activeRefund.status : null,
      qrPayload:
        ticket.booking.status === BookingStatus.CONFIRMED &&
        ticket.status !== TicketStatus.REFUNDED &&
        ticket.status !== TicketStatus.CANCELLED
          ? buildTicketQrPayload(ticket)
          : null,
    };
  }
}
