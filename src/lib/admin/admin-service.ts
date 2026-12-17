import { prisma } from "@/lib/prisma";
import {
  BookingStatus,
  EventStatus,
  PaymentStatus,
  Prisma,
  QrAccessStatus,
  TicketStatus,
  UserRole,
} from "@prisma/client";
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
} from "@/lib/api/api-error";
import { hashPassword } from "@/lib/auth/password";
import { slugify } from "@/lib/events/event-service";
import { getAllEventCategories } from "@/lib/events/event-categories";
import { normalizeOptionalOrganizerAvatar } from "@/lib/media/avatar-image";
import type {
  AdminCreateOrganizerInput,
  AdminOrganizerActionInput,
} from "@/lib/validations/admin.schema";
import { DEFAULT_CURRENCY } from "@/constants";
import { WRISTBAND_PRODUCTS } from "@/config/wristbands";

function formatDayKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function resolveDateRange(
  range: "7d" | "30d" | "90d" | "all",
  startDateStr?: string,
  endDateStr?: string
): { startDate: Date | null; endDate: Date; label: string } {
  const now = new Date();
  let endDate = now;
  if (endDateStr) {
    const parsedEnd = new Date(endDateStr);
    if (Number.isNaN(parsedEnd.getTime())) {
      throw new BadRequestError("Invalid endDate query parameter.");
    }
    parsedEnd.setHours(23, 59, 59, 999);
    endDate = parsedEnd;
  }

  let startDate: Date | null = null;
  if (startDateStr) {
    const parsedStart = new Date(startDateStr);
    if (Number.isNaN(parsedStart.getTime())) {
      throw new BadRequestError("Invalid startDate query parameter.");
    }
    parsedStart.setHours(0, 0, 0, 0);
    startDate = parsedStart;
    return {
      startDate,
      endDate,
      label: `${formatDayKey(startDate)} to ${formatDayKey(endDate)}`,
    };
  }

  if (range === "all") {
    return { startDate: null, endDate, label: "All time" };
  }

  const days = range === "7d" ? 7 : range === "90d" ? 90 : 30;
  startDate = new Date(endDate.getTime() - days * 24 * 60 * 60 * 1000);
  startDate.setHours(0, 0, 0, 0);

  return {
    startDate,
    endDate,
    label: `Last ${days} days`,
  };
}

export class AdminService {
  /**
   * Computes live PostgreSQL metrics for the Super Admin dashboard overview.
   * Consolidates 10 count/aggregate/groupBy queries into 1 SQL aggregation
   * round-trip alongside `recentBookings` and `recentAuditLogs` (3 queries total).
   */
  static async getDashboardOverview() {
    const [metricRows, recentBookings, recentAuditLogs, configuredCategories] =
      await Promise.all([
      prisma.$queryRaw<
        Array<{
          totalUsers: number;
          totalCustomers: number;
          totalOrganizers: number;
          verifiedOrganizers: number;
          suspendedOrganizers: number;
          totalEvents: number;
          publishedEvents: number;
          draftEvents: number;
          cancelledEvents: number;
          completedEvents: number;
          archivedEvents: number;
          distinctCategories: number;
          totalBookings: number;
          confirmedBookings: number;
          pendingBookings: number;
          manualReviewBookings: number;
          ticketsIssued: number;
          ticketsCheckedIn: number;
          totalTransactions: number;
          grossVolume: string;
          totalCommissionKobo: string;
          totalTagOrders: number;
          pendingTagOrders: number;
          paidTagRevenueKobo: string;
          pendingRefunds: number;
        }>
      >`
        SELECT
          u."totalUsers",
          u."totalCustomers",
          op."totalOrganizers",
          op."verifiedOrganizers",
          op."suspendedOrganizers",
          ev."totalEvents",
          ev."publishedEvents",
          ev."draftEvents",
          ev."cancelledEvents",
          ev."completedEvents",
          ev."archivedEvents",
          ev."distinctCategories",
          b."totalBookings",
          b."confirmedBookings",
          b."pendingBookings",
          b."manualReviewBookings",
          t."ticketsIssued",
          t."ticketsCheckedIn",
          p."totalTransactions",
          p."grossVolume",
          p."totalCommissionKobo",
          w."totalTagOrders",
          w."pendingTagOrders",
          w."paidTagRevenueKobo",
          r."pendingRefunds"
        FROM
          (
            SELECT
              COUNT(*)::int AS "totalUsers",
              COUNT(*) FILTER (WHERE "role"::text = 'CUSTOMER')::int AS "totalCustomers"
            FROM "User"
          ) u,
          (
            SELECT
              COUNT(*)::int AS "totalOrganizers",
              COUNT(*) FILTER (WHERE "isVerified" = true)::int AS "verifiedOrganizers",
              COUNT(*) FILTER (WHERE "isSuspended" = true)::int AS "suspendedOrganizers"
            FROM "OrganizerProfile"
          ) op,
          (
            SELECT
              COUNT(*)::int AS "totalEvents",
              COUNT(*) FILTER (WHERE "status"::text = 'PUBLISHED')::int AS "publishedEvents",
              COUNT(*) FILTER (WHERE "status"::text = 'DRAFT')::int AS "draftEvents",
              COUNT(*) FILTER (WHERE "status"::text = 'CANCELLED')::int AS "cancelledEvents",
              COUNT(*) FILTER (WHERE "status"::text = 'COMPLETED')::int AS "completedEvents",
              COUNT(*) FILTER (WHERE "status"::text = 'ARCHIVED')::int AS "archivedEvents",
              COUNT(DISTINCT "category")::int AS "distinctCategories"
            FROM "Event"
          ) ev,
          (
            SELECT
              COUNT(*)::int AS "totalBookings",
              COUNT(*) FILTER (WHERE "status"::text = 'CONFIRMED')::int AS "confirmedBookings",
              COUNT(*) FILTER (WHERE "status"::text = 'PENDING')::int AS "pendingBookings",
              COUNT(*) FILTER (WHERE "requiresManualReview" = true)::int AS "manualReviewBookings"
            FROM "Booking"
          ) b,
          (
            SELECT
              COUNT(*) FILTER (WHERE "status"::text IN ('VALID', 'USED'))::int AS "ticketsIssued",
              COUNT(*) FILTER (WHERE "status"::text = 'USED' OR "checkedInAt" IS NOT NULL)::int AS "ticketsCheckedIn"
            FROM "IndividualTicket"
          ) t,
          (
            SELECT
              COUNT(*)::int AS "totalTransactions",
              COALESCE(
                SUM("amount") FILTER (WHERE "status"::text IN ('COMPLETED', 'REFUNDED')),
                0
              )::text AS "grossVolume",
              COALESCE(
                SUM("platformCommissionKobo") FILTER (WHERE "status"::text = 'COMPLETED'),
                0
              )::text AS "totalCommissionKobo"
            FROM "Payment"
          ) p,
          (
            SELECT
              COUNT(*)::int AS "totalTagOrders",
              COUNT(*) FILTER (WHERE "status"::text = 'PENDING')::int AS "pendingTagOrders",
              COALESCE(
                SUM("totalAmountKobo") FILTER (WHERE "status"::text = 'PAID'),
                0
              )::text AS "paidTagRevenueKobo"
            FROM "WristbandOrder"
          ) w,
          (
            SELECT
              COUNT(*) FILTER (WHERE "status"::text = 'REQUESTED')::int AS "pendingRefunds"
            FROM "Refund"
          ) r
      `,
      prisma.booking.findMany({
        take: 50,
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          bookingReference: true,
          status: true,
          totalAmount: true,
          currency: true,
          customerName: true,
          customerEmail: true,
          createdAt: true,
          event: {
            select: {
              id: true,
              title: true,
              slug: true,
            },
          },
        },
      }),
      prisma.auditLog.findMany({
        take: 50,
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          action: true,
          entityType: true,
          entityId: true,
          metadata: true,
          createdAt: true,
          user: {
            select: {
              id: true,
              email: true,
              firstName: true,
              lastName: true,
              role: true,
            },
          },
        },
      }),
      getAllEventCategories(),
    ]);

    const m = metricRows[0];
    const grossVolumeNumber = Number(m?.grossVolume ?? 0);
    const totalProfitNumber = Number(m?.totalCommissionKobo ?? 0) / 100;
    const paidTagRevenueNumber = Number(m?.paidTagRevenueKobo ?? 0) / 100;
    const totalEventCategories = Math.max(
      configuredCategories.length,
      Number(m?.distinctCategories ?? 0)
    );

    return {
      metrics: {
        totalUsers: Number(m?.totalUsers ?? 0),
        totalCustomers: Number(m?.totalCustomers ?? 0),
        totalOrganizers: Number(m?.totalOrganizers ?? 0),
        verifiedOrganizers: Number(m?.verifiedOrganizers ?? 0),
        suspendedOrganizers: Number(m?.suspendedOrganizers ?? 0),
        totalEvents: Number(m?.totalEvents ?? 0),
        totalEventCategories,
        eventsByStatus: {
          published: Number(m?.publishedEvents ?? 0),
          draft: Number(m?.draftEvents ?? 0),
          cancelled: Number(m?.cancelledEvents ?? 0),
          completed: Number(m?.completedEvents ?? 0),
          archived: Number(m?.archivedEvents ?? 0),
        },
        totalBookings: Number(m?.totalBookings ?? 0),
        confirmedBookings: Number(m?.confirmedBookings ?? 0),
        pendingBookings: Number(m?.pendingBookings ?? 0),
        manualReviewBookings: Number(m?.manualReviewBookings ?? 0),
        ticketsIssued: Number(m?.ticketsIssued ?? 0),
        ticketsCheckedIn: Number(m?.ticketsCheckedIn ?? 0),
        totalTransactions: Number(m?.totalTransactions ?? 0),
        grossTransactionVolume: Number(grossVolumeNumber.toFixed(2)),
        lifetimeEarning: Number((grossVolumeNumber + paidTagRevenueNumber).toFixed(2)),
        totalProfit: Number(totalProfitNumber.toFixed(2)),
        totalTags: WRISTBAND_PRODUCTS.length,
        totalTagOrders: Number(m?.totalTagOrders ?? 0),
        pendingTagOrders: Number(m?.pendingTagOrders ?? 0),
        pendingRefunds: Number(m?.pendingRefunds ?? 0),
        currency: DEFAULT_CURRENCY,
        platformRevenueSupported: false,
      },
      recentActivity: recentBookings.map((b) => ({
        id: b.id,
        bookingReference: b.bookingReference,
        status: b.status,
        totalAmount: Number(b.totalAmount),
        currency: b.currency,
        customerName: b.customerName,
        customerEmail: b.customerEmail,
        createdAt: b.createdAt.toISOString(),
        event: b.event,
      })),
      recentAuditLogs: recentAuditLogs.map((log) => ({
        id: log.id,
        action: log.action,
        entityType: log.entityType,
        entityId: log.entityId,
        metadata: log.metadata,
        createdAt: log.createdAt.toISOString(),
        actor: log.user,
      })),
    };
  }

  /**
   * Lists organizers with search, verification, suspension filters and aggregate metrics.
   */
  static async listOrganizers(filters: {
    search?: string;
    verified?: "ALL" | "VERIFIED" | "UNVERIFIED";
    status?: "ALL" | "ACTIVE" | "SUSPENDED";
    qrAccess?: "ALL" | "APPROVED" | "PENDING" | "NONE";
    page?: number;
    pageSize?: number;
  }) {
    const page = filters.page ?? 1;
    const pageSize = filters.pageSize ?? 25;
    const skip = (page - 1) * pageSize;

    const where: Prisma.OrganizerProfileWhereInput = {};
    if (filters.verified === "VERIFIED") where.isVerified = true;
    else if (filters.verified === "UNVERIFIED") where.isVerified = false;

    if (filters.status === "SUSPENDED") where.isSuspended = true;
    else if (filters.status === "ACTIVE") where.isSuspended = false;

    if (filters.qrAccess && filters.qrAccess !== "ALL") {
      where.qrAccessStatus = filters.qrAccess as QrAccessStatus;
    }

    if (filters.search) {
      const q = filters.search.trim();
      if (q) {
        where.OR = [
          { organizationName: { contains: q, mode: "insensitive" } },
          { slug: { contains: q, mode: "insensitive" } },
          { contactEmail: { contains: q, mode: "insensitive" } },
          { user: { email: { contains: q, mode: "insensitive" } } },
          { user: { username: { contains: q, mode: "insensitive" } } },
          { user: { firstName: { contains: q, mode: "insensitive" } } },
          { user: { lastName: { contains: q, mode: "insensitive" } } },
        ];
      }
    }

    const [total, organizers] = await Promise.all([
      prisma.organizerProfile.count({ where }),
      prisma.organizerProfile.findMany({
        where,
        skip,
        take: pageSize,
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          userId: true,
          organizationName: true,
          slug: true,
          logoUrl: true,
          contactEmail: true,
          contactPhone: true,
          isVerified: true,
          isSuspended: true,
          suspendedAt: true,
          suspendedReason: true,
          qrAccessStatus: true,
          qrAccessRequestedAt: true,
          qrAccessReviewedAt: true,
          createdAt: true,
          user: {
            select: {
              id: true,
              email: true,
              username: true,
              firstName: true,
              lastName: true,
              isActive: true,
              createdAt: true,
            },
          },
          _count: {
            select: {
              events: true,
              paymentAccounts: true,
              staffAssignments: true,
            },
          },
          events: {
            select: {
              id: true,
            },
          },
          paymentAccounts: {
            where: {
              provider: "PAYSTACK",
            },
            orderBy: [
              { isVerified: "desc" },
              { isDefault: "desc" },
              { createdAt: "desc" },
            ],
            select: {
              id: true,
              providerAccountId: true,
              bankName: true,
              accountName: true,
              accountNumberLast4: true,
              isVerified: true,
              isPayoutEligible: true,
              isDefault: true,
            },
          },
        },
      }),
    ]);

    const organizerIds = organizers.map((o) => o.id);
    const bookingsByOrg = new Map<
      string,
      { totalBookings: number; confirmedBookings: number; grossVolume: number }
    >();

    if (organizerIds.length > 0) {
      const orgBookings = await prisma.booking.findMany({
        where: {
          event: { organizerId: { in: organizerIds } },
        },
        select: {
          status: true,
          totalAmount: true,
          event: { select: { organizerId: true } },
        },
      });

      for (const b of orgBookings) {
        const oid = b.event.organizerId;
        const curr = bookingsByOrg.get(oid) || {
          totalBookings: 0,
          confirmedBookings: 0,
          grossVolume: 0,
        };
        curr.totalBookings += 1;
        if (b.status === BookingStatus.CONFIRMED) {
          curr.confirmedBookings += 1;
          curr.grossVolume += Number(b.totalAmount);
        }
        bookingsByOrg.set(oid, curr);
      }
    }

    return {
      organizers: organizers.map((o) => {
        const stats = bookingsByOrg.get(o.id) || {
          totalBookings: 0,
          confirmedBookings: 0,
          grossVolume: 0,
        };
        return {
          id: o.id,
          userId: o.userId,
          organizationName: o.organizationName,
          slug: o.slug,
          logoUrl: o.logoUrl,
          contactEmail: o.contactEmail,
          contactPhone: o.contactPhone,
          isVerified: o.isVerified,
          isSuspended: o.isSuspended,
          suspendedAt: o.suspendedAt ? o.suspendedAt.toISOString() : null,
          suspendedReason: o.suspendedReason,
          qrAccessStatus: o.qrAccessStatus,
          qrAccessRequestedAt: o.qrAccessRequestedAt
            ? o.qrAccessRequestedAt.toISOString()
            : null,
          qrAccessReviewedAt: o.qrAccessReviewedAt
            ? o.qrAccessReviewedAt.toISOString()
            : null,
          createdAt: o.createdAt.toISOString(),
          user: {
            ...o.user,
            createdAt: o.user.createdAt.toISOString(),
          },
          paystackSubaccount:
            o.paymentAccounts.find((a) => a.isVerified && a.isPayoutEligible) ??
            o.paymentAccounts[0] ??
            null,
          stats: {
            eventCount: o._count.events,
            paymentAccountCount: o._count.paymentAccounts,
            staffCount: o._count.staffAssignments,
            totalBookings: stats.totalBookings,
            confirmedBookings: stats.confirmedBookings,
            grossVolume: Number(stats.grossVolume.toFixed(2)),
            currency: DEFAULT_CURRENCY,
          },
        };
      }),
      pagination: {
        page,
        pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      },
    };
  }

  /**
   * Returns complete Super Admin inspection detail for a single organizer:
   * profile, contact info, events & booking stats, safe payment accounts, staff assignments, and audit logs.
   */
  static async getOrganizerDetail(organizerId: string) {
    const organizer = await prisma.organizerProfile.findUnique({
      where: { id: organizerId },
      select: {
        id: true,
        userId: true,
        organizationName: true,
        slug: true,
        logoUrl: true,
        description: true,
        contactEmail: true,
        contactPhone: true,
        website: true,
        isVerified: true,
        isSuspended: true,
        suspendedAt: true,
        suspendedReason: true,
        qrAccessStatus: true,
        qrAccessRequestedAt: true,
        qrAccessReviewedAt: true,
        createdAt: true,
        updatedAt: true,
        user: {
          select: {
            id: true,
            email: true,
            username: true,
            firstName: true,
            lastName: true,
            phone: true,
            role: true,
            isActive: true,
            createdAt: true,
          },
        },
        events: {
          orderBy: { createdAt: "desc" },
          select: {
            id: true,
            title: true,
            slug: true,
            status: true,
            startsAt: true,
            endsAt: true,
            currency: true,
            _count: {
              select: {
                bookings: true,
                tickets: true,
              },
            },
          },
        },
        paymentAccounts: {
          orderBy: [{ isDefault: "desc" }, { createdAt: "desc" }],
          select: {
            id: true,
            provider: true,
            providerAccountId: true,
            accountName: true,
            accountNumberLast4: true,
            bankName: true,
            bankCode: true,
            currency: true,
            isVerified: true,
            isPayoutEligible: true,
            isDefault: true,
            createdAt: true,
            updatedAt: true,
          },
        },
        staffAssignments: {
          where: { isActive: true },
          orderBy: { createdAt: "desc" },
          select: {
            id: true,
            userId: true,
            eventId: true,
            createdAt: true,
            user: {
              select: {
                id: true,
                email: true,
                firstName: true,
                lastName: true,
                isActive: true,
              },
            },
            event: {
              select: {
                id: true,
                title: true,
              },
            },
          },
        },
      },
    });

    if (!organizer) {
      throw new NotFoundError("Organizer profile not found.");
    }

    const eventIds = organizer.events.map((e) => e.id);
    const paymentAccountIds = organizer.paymentAccounts.map((p) => p.id);

    const [bookingStats, confirmedVolume, auditLogs, recentBookings, recentScans] =
      await Promise.all([
        prisma.booking.groupBy({
          by: ["status"],
          where: { event: { organizerId: organizer.id } },
          _count: { _all: true },
        }),
        prisma.booking.aggregate({
          where: {
            event: { organizerId: organizer.id },
            status: BookingStatus.CONFIRMED,
          },
          _sum: {
            totalAmount: true,
            expectedTicketCount: true,
          },
        }),
        prisma.auditLog.findMany({
          where: {
            OR: [
              { entityType: "OrganizerProfile", entityId: organizer.id },
              { userId: organizer.userId },
              ...(eventIds.length > 0
                ? [{ entityType: "Event", entityId: { in: eventIds } }]
                : []),
              ...(paymentAccountIds.length > 0
                ? [
                    {
                      entityType: "PaymentAccount",
                      entityId: { in: paymentAccountIds },
                    },
                  ]
                : []),
            ],
          },
          orderBy: { createdAt: "desc" },
          take: 40,
          select: {
            id: true,
            action: true,
            entityType: true,
            entityId: true,
            metadata: true,
            createdAt: true,
            user: {
              select: {
                id: true,
                email: true,
                firstName: true,
                lastName: true,
              },
            },
          },
        }),
        prisma.booking.findMany({
          where: { event: { organizerId: organizer.id } },
          orderBy: { createdAt: "desc" },
          take: 30,
          select: {
            id: true,
            bookingReference: true,
            customerName: true,
            customerEmail: true,
            totalAmount: true,
            currency: true,
            status: true,
            expectedTicketCount: true,
            requiresManualReview: true,
            createdAt: true,
            event: {
              select: {
                id: true,
                title: true,
              },
            },
          },
        }),
        eventIds.length > 0
          ? prisma.ticketScan.findMany({
              where: { eventId: { in: eventIds } },
              orderBy: { scannedAt: "desc" },
              take: 30,
              select: {
                id: true,
                result: true,
                scannedAt: true,
                deviceId: true,
                location: true,
                event: {
                  select: {
                    id: true,
                    title: true,
                  },
                },
                ticket: {
                  select: {
                    ticketNumber: true,
                    attendeeName: true,
                    ticketType: {
                      select: { name: true },
                    },
                  },
                },
                scannedBy: {
                  select: {
                    email: true,
                    firstName: true,
                    lastName: true,
                  },
                },
              },
            })
          : Promise.resolve([]),
      ]);

    const bookingCounts: Record<string, number> = {};
    let totalBookings = 0;
    for (const row of bookingStats) {
      bookingCounts[row.status] = row._count._all;
      totalBookings += row._count._all;
    }

    return {
      organizer: {
        ...organizer,
        suspendedAt: organizer.suspendedAt
          ? organizer.suspendedAt.toISOString()
          : null,
        qrAccessRequestedAt: organizer.qrAccessRequestedAt
          ? organizer.qrAccessRequestedAt.toISOString()
          : null,
        qrAccessReviewedAt: organizer.qrAccessReviewedAt
          ? organizer.qrAccessReviewedAt.toISOString()
          : null,
        createdAt: organizer.createdAt.toISOString(),
        updatedAt: organizer.updatedAt.toISOString(),
        user: {
          ...organizer.user,
          createdAt: organizer.user.createdAt.toISOString(),
        },
        events: organizer.events.map((e) => ({
          ...e,
          startsAt: e.startsAt.toISOString(),
          endsAt: e.endsAt.toISOString(),
        })),
        paymentAccounts: organizer.paymentAccounts.map((p) => ({
          ...p,
          createdAt: p.createdAt.toISOString(),
          updatedAt: p.updatedAt.toISOString(),
        })),
        staffAssignments: organizer.staffAssignments.map((s) => ({
          ...s,
          createdAt: s.createdAt.toISOString(),
        })),
      },
      bookingSummary: {
        totalBookings,
        confirmedBookings: bookingCounts[BookingStatus.CONFIRMED] || 0,
        pendingBookings: bookingCounts[BookingStatus.PENDING] || 0,
        expiredBookings: bookingCounts[BookingStatus.EXPIRED] || 0,
        cancelledBookings: bookingCounts[BookingStatus.CANCELLED] || 0,
        refundedBookings: bookingCounts[BookingStatus.REFUNDED] || 0,
        totalTicketsSold: confirmedVolume._sum.expectedTicketCount ?? 0,
        grossVolume: Number(Number(confirmedVolume._sum.totalAmount ?? 0).toFixed(2)),
        currency: DEFAULT_CURRENCY,
      },
      auditLogs: auditLogs.map((a) => ({
        id: a.id,
        action: a.action,
        entityType: a.entityType,
        entityId: a.entityId,
        metadata: a.metadata,
        createdAt: a.createdAt.toISOString(),
        actor: a.user,
      })),
      recentBookings: recentBookings.map((b) => ({
        id: b.id,
        bookingReference: b.bookingReference,
        customerName: b.customerName,
        customerEmail: b.customerEmail,
        totalAmount: Number(Number(b.totalAmount).toFixed(2)),
        currency: b.currency,
        status: b.status,
        expectedTicketCount: b.expectedTicketCount,
        requiresManualReview: b.requiresManualReview,
        createdAt: b.createdAt.toISOString(),
        event: b.event,
      })),
      recentScans: recentScans.map((s) => ({
        id: s.id,
        result: s.result,
        scannedAt: s.scannedAt.toISOString(),
        deviceId: s.deviceId,
        location: s.location,
        event: s.event,
        ticket: s.ticket,
        scannedBy: s.scannedBy,
      })),
    };
  }

  /**
   * Creates a new ORGANIZER user + OrganizerProfile directly from the Admin panel.
   * Marks emailVerified immediately, optionally verifies the organizer and/or grants QR access,
   * and writes an AuditLog record in the same transaction.
   */
  static async createOrganizerAccount(
    actorUserId: string,
    input: AdminCreateOrganizerInput
  ) {
    const normalizedEmail = input.email.trim().toLowerCase();
    const normalizedUsername = input.username?.trim() || null;

    const existingEmail = await prisma.user.findFirst({
      where: {
        email: { equals: normalizedEmail, mode: "insensitive" },
      },
      select: { id: true },
    });
    if (existingEmail) {
      throw new ConflictError(
        "An account with this email address already exists."
      );
    }

    if (normalizedUsername) {
      const existingUsername = await prisma.user.findFirst({
        where: {
          username: { equals: normalizedUsername, mode: "insensitive" },
        },
        select: { id: true },
      });
      if (existingUsername) {
        throw new ConflictError("This username is already taken.");
      }
    }

    const baseSlug =
      slugify(input.organizationName) ||
      slugify(`${input.firstName}-${input.lastName}`) ||
      "organizer";
    let slug = baseSlug;
    let suffix = 0;
    while (await prisma.organizerProfile.findUnique({ where: { slug }, select: { id: true } })) {
      suffix += 1;
      slug = `${baseSlug}-${Date.now().toString(36).slice(-4)}${suffix > 1 ? `-${suffix}` : ""}`;
    }

    const passwordHash = await hashPassword(input.password);
    const now = new Date();
    const qrAccessStatus = input.grantQrAccess
      ? QrAccessStatus.APPROVED
      : QrAccessStatus.NONE;

    const created = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email: normalizedEmail,
          username: normalizedUsername,
          passwordHash,
          firstName: input.firstName.trim(),
          lastName: input.lastName.trim(),
          phone: input.phone || null,
          role: UserRole.ORGANIZER,
          emailVerified: now,
          isActive: true,
        },
        select: {
          id: true,
          email: true,
          username: true,
          firstName: true,
          lastName: true,
          phone: true,
          role: true,
          isActive: true,
          createdAt: true,
        },
      });

      const normalizedLogoUrl = normalizeOptionalOrganizerAvatar(input.logoUrl);

      const profile = await tx.organizerProfile.create({
        data: {
          userId: user.id,
          organizationName: input.organizationName.trim(),
          slug,
          logoUrl: normalizedLogoUrl,
          contactEmail: input.contactEmail || normalizedEmail,
          contactPhone: input.contactPhone || input.phone || null,
          isVerified: input.isVerified,
          isSuspended: false,
          qrAccessStatus,
          qrAccessReviewedAt: input.grantQrAccess ? now : null,
        },
        select: {
          id: true,
          userId: true,
          organizationName: true,
          slug: true,
          logoUrl: true,
          contactEmail: true,
          contactPhone: true,
          isVerified: true,
          isSuspended: true,
          qrAccessStatus: true,
          qrAccessRequestedAt: true,
          qrAccessReviewedAt: true,
          createdAt: true,
        },
      });

      await tx.auditLog.create({
        data: {
          userId: actorUserId,
          action: "ORGANIZER_CREATED_BY_ADMIN",
          entityType: "OrganizerProfile",
          entityId: profile.id,
          metadata: {
            organizationName: profile.organizationName,
            slug: profile.slug,
            ownerEmail: user.email,
            username: user.username,
            isVerified: profile.isVerified,
            qrAccessStatus: profile.qrAccessStatus,
          } as Prisma.InputJsonValue,
        },
      });

      return { user, profile };
    });

    return {
      ...created.profile,
      qrAccessRequestedAt: created.profile.qrAccessRequestedAt
        ? created.profile.qrAccessRequestedAt.toISOString()
        : null,
      qrAccessReviewedAt: created.profile.qrAccessReviewedAt
        ? created.profile.qrAccessReviewedAt.toISOString()
        : null,
      createdAt: created.profile.createdAt.toISOString(),
      user: {
        ...created.user,
        createdAt: created.user.createdAt.toISOString(),
      },
    };
  }

  /**
   * Executes VERIFY, UNVERIFY, SUSPEND, or REACTIVATE on an organizer profile.
   * Never deletes bookings or ticket records when suspending. Always records AuditLog.
   */
  static async performOrganizerAction(params: {
    organizerId: string;
    actorUserId: string;
    action: "VERIFY" | "UNVERIFY" | "SUSPEND" | "REACTIVATE";
    reason?: string;
  }) {
    const existing = await prisma.organizerProfile.findUnique({
      where: { id: params.organizerId },
      select: {
        id: true,
        organizationName: true,
        isVerified: true,
        isSuspended: true,
        suspendedReason: true,
      },
    });

    if (!existing) {
      throw new NotFoundError("Organizer profile not found.");
    }

    let updateData: Prisma.OrganizerProfileUpdateInput;
    let auditAction: string;

    switch (params.action) {
      case "VERIFY":
        updateData = { isVerified: true };
        auditAction = "ORGANIZER_VERIFIED";
        break;
      case "UNVERIFY":
        updateData = { isVerified: false };
        auditAction = "ORGANIZER_UNVERIFIED";
        break;
      case "SUSPEND":
        if (!params.reason || params.reason.trim().length < 3) {
          throw new BadRequestError(
            "A suspension reason (at least 3 characters) is required when suspending an organizer."
          );
        }
        updateData = {
          isSuspended: true,
          suspendedAt: new Date(),
          suspendedReason: params.reason.trim(),
        };
        auditAction = "ORGANIZER_SUSPENDED";
        break;
      case "REACTIVATE":
        updateData = {
          isSuspended: false,
          suspendedAt: null,
          suspendedReason: null,
        };
        auditAction = "ORGANIZER_REACTIVATED";
        break;
      default:
        throw new BadRequestError("Unsupported organizer governance action.");
    }

    const updated = await prisma.$transaction(async (tx) => {
      const record = await tx.organizerProfile.update({
        where: { id: existing.id },
        data: updateData,
        select: {
          id: true,
          organizationName: true,
          isVerified: true,
          isSuspended: true,
          suspendedAt: true,
          suspendedReason: true,
          updatedAt: true,
        },
      });

      await tx.auditLog.create({
        data: {
          userId: params.actorUserId,
          action: auditAction,
          entityType: "OrganizerProfile",
          entityId: record.id,
          metadata: {
            organizationName: record.organizationName,
            previousVerified: existing.isVerified,
            newVerified: record.isVerified,
            previousSuspended: existing.isSuspended,
            newSuspended: record.isSuspended,
            reason: params.reason?.trim() || null,
          } as Prisma.InputJsonValue,
        },
      });

      return record;
    });

    return {
      ...updated,
      suspendedAt: updated.suspendedAt ? updated.suspendedAt.toISOString() : null,
      updatedAt: updated.updatedAt.toISOString(),
    };
  }

  /**
   * Updates an organizer's profile details and owner account info (Super Admin only).
   */
  static async updateOrganizerProfileByAdmin(
    organizerId: string,
    actorUserId: string,
    input: Extract<AdminOrganizerActionInput, { action: "UPDATE_PROFILE" }>
  ) {
    const existing = await prisma.organizerProfile.findUnique({
      where: { id: organizerId },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            username: true,
            firstName: true,
            lastName: true,
          },
        },
      },
    });

    if (!existing) {
      throw new NotFoundError("Organizer profile not found.");
    }

    const normalizedEmail = input.email.trim().toLowerCase();
    const normalizedUsername = input.username?.trim() || null;

    if (normalizedEmail !== existing.user.email.toLowerCase()) {
      const emailOwner = await prisma.user.findFirst({
        where: {
          email: { equals: normalizedEmail, mode: "insensitive" },
          id: { not: existing.userId },
        },
        select: { id: true },
      });
      if (emailOwner) {
        throw new ConflictError("Another user already uses that login email address.");
      }
    }

    if (
      normalizedUsername &&
      normalizedUsername.toLowerCase() !==
        (existing.user.username || "").toLowerCase()
    ) {
      const usernameOwner = await prisma.user.findFirst({
        where: {
          username: { equals: normalizedUsername, mode: "insensitive" },
          id: { not: existing.userId },
        },
        select: { id: true },
      });
      if (usernameOwner) {
        throw new ConflictError("That username is already taken by another account.");
      }
    }

    const result = await prisma.$transaction(async (tx) => {
      const updatedUser = await tx.user.update({
        where: { id: existing.userId },
        data: {
          firstName: input.firstName.trim(),
          lastName: input.lastName.trim(),
          email: normalizedEmail,
          username: normalizedUsername,
          phone: input.contactPhone ?? null,
        },
        select: {
          id: true,
          email: true,
          username: true,
          firstName: true,
          lastName: true,
        },
      });

      const updatedOrg = await tx.organizerProfile.update({
        where: { id: existing.id },
        data: {
          organizationName: input.organizationName.trim(),
          contactEmail: input.contactEmail.trim().toLowerCase(),
          contactPhone: input.contactPhone ?? null,
          website: input.website ?? null,
          description: input.description ?? null,
        },
        select: {
          id: true,
          organizationName: true,
          contactEmail: true,
          contactPhone: true,
          website: true,
          description: true,
          updatedAt: true,
        },
      });

      await tx.auditLog.create({
        data: {
          userId: actorUserId,
          action: "ORGANIZER_PROFILE_UPDATED_BY_ADMIN",
          entityType: "OrganizerProfile",
          entityId: existing.id,
          metadata: {
            previousOrganizationName: existing.organizationName,
            newOrganizationName: updatedOrg.organizationName,
            previousOwnerEmail: existing.user.email,
            newOwnerEmail: updatedUser.email,
            updatedByAdminId: actorUserId,
          } as Prisma.InputJsonValue,
        },
      });

      return {
        ...updatedOrg,
        updatedAt: updatedOrg.updatedAt.toISOString(),
        user: updatedUser,
      };
    });

    return result;
  }

  /**
   * Resets an organizer owner's password directly from Super Admin and optionally
   * revokes their active sessions. Never logs plaintext passwords.
   */
  static async resetOrganizerPasswordByAdmin(
    organizerId: string,
    actorUserId: string,
    input: Extract<AdminOrganizerActionInput, { action: "RESET_PASSWORD" }>
  ) {
    const existing = await prisma.organizerProfile.findUnique({
      where: { id: organizerId },
      select: {
        id: true,
        organizationName: true,
        userId: true,
        user: {
          select: {
            email: true,
            username: true,
          },
        },
      },
    });

    if (!existing) {
      throw new NotFoundError("Organizer profile not found.");
    }

    const passwordHash = await hashPassword(input.newPassword);

    const revokedSessionsCount = await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: existing.userId },
        data: { passwordHash },
      });

      let revoked = 0;
      if (input.revokeExistingSessions) {
        const res = await tx.session.updateMany({
          where: {
            userId: existing.userId,
            isRevoked: false,
          },
          data: { isRevoked: true },
        });
        revoked = res.count;
      }

      await tx.auditLog.create({
        data: {
          userId: actorUserId,
          action: "ORGANIZER_PASSWORD_RESET_BY_ADMIN",
          entityType: "OrganizerProfile",
          entityId: existing.id,
          metadata: {
            organizationName: existing.organizationName,
            targetEmail: existing.user.email,
            sessionsRevoked: revoked,
            resetByAdminId: actorUserId,
          } as Prisma.InputJsonValue,
        },
      });

      return revoked;
    });

    return {
      organizerId: existing.id,
      organizationName: existing.organizationName,
      email: existing.user.email,
      username: existing.user.username,
      sessionsRevoked: revokedSessionsCount,
    };
  }

  /**
   * Computes real-database platform analytics with optional date filtering.
   * Explicitly separates gross transaction volume from platform revenue.
   */
  static async getPlatformAnalytics(query: {
    range?: "7d" | "30d" | "90d" | "all";
    startDate?: string;
    endDate?: string;
  }) {
    const { startDate, endDate, label } = resolveDateRange(
      query.range ?? "30d",
      query.startDate,
      query.endDate
    );

    const createdAtFilter: Prisma.DateTimeFilter | undefined = startDate
      ? { gte: startDate, lte: endDate }
      : { lte: endDate };

    const [
      bookings,
      payments,
      tickets,
      events,
    ] = await Promise.all([
      prisma.booking.findMany({
        where: { createdAt: createdAtFilter },
        select: {
          id: true,
          status: true,
          totalAmount: true,
          createdAt: true,
          eventId: true,
          event: {
            select: {
              id: true,
              title: true,
              organizerId: true,
              organizer: {
                select: {
                  id: true,
                  organizationName: true,
                },
              },
            },
          },
          items: {
            select: {
              quantity: true,
            },
          },
        },
      }),
      prisma.payment.findMany({
        where: { createdAt: createdAtFilter },
        select: {
          id: true,
          status: true,
          provider: true,
          amount: true,
          platformCommissionKobo: true,
          paystackFeeKobo: true,
          organizerProceedsKobo: true,
          booking: {
            select: {
              platformFeeKobo: true,
            },
          },
          createdAt: true,
        },
      }),
      prisma.individualTicket.findMany({
        where: { createdAt: createdAtFilter },
        select: {
          id: true,
          status: true,
          checkedInAt: true,
          eventId: true,
          createdAt: true,
        },
      }),
      prisma.event.findMany({
        select: {
          id: true,
          title: true,
          status: true,
          organizerId: true,
          organizer: {
            select: {
              id: true,
              organizationName: true,
              isVerified: true,
              isSuspended: true,
            },
          },
        },
      }),
    ]);

    // 1. Time series: ticket sales & booking trends by day
    const dailyMap = new Map<
      string,
      {
        date: string;
        totalBookings: number;
        confirmedBookings: number;
        ticketsSold: number;
        grossVolume: number;
      }
    >();

    const bookingStatusBreakdown: Record<BookingStatus, number> = {
      PENDING: 0,
      CONFIRMED: 0,
      EXPIRED: 0,
      CANCELLED: 0,
      REFUNDED: 0,
    };

    const eventPerfMap = new Map<
      string,
      {
        eventId: string;
        title: string;
        organizerName: string;
        status: EventStatus;
        bookings: number;
        confirmedBookings: number;
        ticketsSold: number;
        ticketsCheckedIn: number;
        grossVolume: number;
      }
    >();

    for (const ev of events) {
      eventPerfMap.set(ev.id, {
        eventId: ev.id,
        title: ev.title,
        organizerName: ev.organizer.organizationName,
        status: ev.status,
        bookings: 0,
        confirmedBookings: 0,
        ticketsSold: 0,
        ticketsCheckedIn: 0,
        grossVolume: 0,
      });
    }

    const orgPerfMap = new Map<
      string,
      {
        organizerId: string;
        organizationName: string;
        isVerified: boolean;
        isSuspended: boolean;
        eventCount: number;
        confirmedBookings: number;
        ticketsSold: number;
        grossVolume: number;
      }
    >();

    for (const ev of events) {
      const existingOrg = orgPerfMap.get(ev.organizerId) || {
        organizerId: ev.organizerId,
        organizationName: ev.organizer.organizationName,
        isVerified: ev.organizer.isVerified,
        isSuspended: ev.organizer.isSuspended,
        eventCount: 0,
        confirmedBookings: 0,
        ticketsSold: 0,
        grossVolume: 0,
      };
      existingOrg.eventCount += 1;
      orgPerfMap.set(ev.organizerId, existingOrg);
    }

    for (const b of bookings) {
      bookingStatusBreakdown[b.status] += 1;
      const dayKey = formatDayKey(b.createdAt);
      const day = dailyMap.get(dayKey) || {
        date: dayKey,
        totalBookings: 0,
        confirmedBookings: 0,
        ticketsSold: 0,
        grossVolume: 0,
      };
      day.totalBookings += 1;

      const qty = b.items.reduce((sum, item) => sum + item.quantity, 0);
      const evPerf = eventPerfMap.get(b.eventId);
      if (evPerf) evPerf.bookings += 1;

      if (b.status === BookingStatus.CONFIRMED) {
        const amt = Number(b.totalAmount);
        day.confirmedBookings += 1;
        day.ticketsSold += qty;
        day.grossVolume += amt;

        if (evPerf) {
          evPerf.confirmedBookings += 1;
          evPerf.ticketsSold += qty;
          evPerf.grossVolume += amt;
        }

        const orgPerf = orgPerfMap.get(b.event.organizerId);
        if (orgPerf) {
          orgPerf.confirmedBookings += 1;
          orgPerf.ticketsSold += qty;
          orgPerf.grossVolume += amt;
        }
      }

      dailyMap.set(dayKey, day);
    }

    // 2. Attendance & check-in stats
    let issuedTicketsCount = 0;
    let checkedInTicketsCount = 0;
    for (const t of tickets) {
      if (t.status === TicketStatus.VALID || t.status === TicketStatus.USED) {
        issuedTicketsCount += 1;
      }
      if (t.status === TicketStatus.USED || t.checkedInAt !== null) {
        checkedInTicketsCount += 1;
        const evPerf = eventPerfMap.get(t.eventId);
        if (evPerf) {
          evPerf.ticketsCheckedIn += 1;
        }
      }
    }

    // 3. Payment status breakdown
    const paymentBreakdown: Record<
      PaymentStatus,
      { count: number; totalAmount: number }
    > = {
      PENDING: { count: 0, totalAmount: 0 },
      COMPLETED: { count: 0, totalAmount: 0 },
      FAILED: { count: 0, totalAmount: 0 },
      REFUNDED: { count: 0, totalAmount: 0 },
      DISPUTED: { count: 0, totalAmount: 0 },
    };

    let grossTransactionVolume = 0;
    let refundedVolume = 0;
    let platformCommissionKoboTotal = 0n;
    let paystackFeeKoboTotal = 0n;

    for (const p of payments) {
      const amt = Number(p.amount);
      paymentBreakdown[p.status].count += 1;
      paymentBreakdown[p.status].totalAmount = Number(
        (paymentBreakdown[p.status].totalAmount + amt).toFixed(2)
      );
      if (p.status === PaymentStatus.COMPLETED || p.status === PaymentStatus.REFUNDED) {
        grossTransactionVolume += amt;
      }
      if (p.status === PaymentStatus.COMPLETED) {
        platformCommissionKoboTotal +=
          p.platformCommissionKobo ?? p.booking?.platformFeeKobo ?? 0n;
        paystackFeeKoboTotal += p.paystackFeeKobo ?? 0n;
      }
      if (p.status === PaymentStatus.REFUNDED) {
        refundedVolume += amt;
      }
    }

    const platformCommissionRevenue = Number(
      (Number(platformCommissionKoboTotal) / 100).toFixed(2)
    );
    const paystackFeeTotal = Number(
      (Number(paystackFeeKoboTotal) / 100).toFixed(2)
    );
    const platformNetFeeRevenue = Number(
      (Number(platformCommissionKoboTotal - paystackFeeKoboTotal) / 100).toFixed(2)
    );

    const dailySeries = Array.from(dailyMap.values())
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((d) => ({
        ...d,
        grossVolume: Number(d.grossVolume.toFixed(2)),
      }));

    const eventPerformance = Array.from(eventPerfMap.values())
      .map((e) => ({
        ...e,
        grossVolume: Number(e.grossVolume.toFixed(2)),
        attendanceRatePercent:
          e.ticketsSold > 0
            ? Number(((e.ticketsCheckedIn / e.ticketsSold) * 100).toFixed(1))
            : 0,
      }))
      .sort((a, b) => b.grossVolume - a.grossVolume || b.bookings - a.bookings)
      .slice(0, 20);

    const organizerPerformance = Array.from(orgPerfMap.values())
      .map((o) => ({
        ...o,
        grossVolume: Number(o.grossVolume.toFixed(2)),
      }))
      .sort((a, b) => b.grossVolume - a.grossVolume || b.confirmedBookings - a.confirmedBookings)
      .slice(0, 20);

    return {
      filter: {
        range: query.range ?? "30d",
        label,
        startDate: startDate ? startDate.toISOString() : null,
        endDate: endDate.toISOString(),
      },
      summary: {
        grossTransactionVolume: Number(grossTransactionVolume.toFixed(2)),
        refundedVolume: Number(refundedVolume.toFixed(2)),
        netSettledGrossVolume: Number(
          Math.max(0, grossTransactionVolume - refundedVolume).toFixed(2)
        ),
        currency: DEFAULT_CURRENCY,
        platformRevenueSupported: true,
        platformCommissionRevenue,
        paystackFeeTotal,
        platformNetFeeRevenue,
        platformRevenueNote:
          "Calculated from settled payment commission records (commission minus Paystack fees). Historical legacy orders without split records contribute ₦0.",
        totalBookings: bookings.length,
        confirmedBookings: bookingStatusBreakdown.CONFIRMED,
        issuedTickets: issuedTicketsCount,
        checkedInTickets: checkedInTicketsCount,
        attendanceRatePercent:
          issuedTicketsCount > 0
            ? Number(((checkedInTicketsCount / issuedTicketsCount) * 100).toFixed(1))
            : 0,
      },
      dailySeries,
      bookingStatusBreakdown,
      paymentStatusBreakdown: paymentBreakdown,
      eventPerformance,
      organizerPerformance,
    };
  }
}
