import { NextRequest } from "next/server";
import { EventStatus, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireSuperAdminRole } from "@/lib/auth/authorization";
import { apiSuccess } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";
import { BadRequestError } from "@/lib/api/api-error";

export const dynamic = "force-dynamic";

const VALID_EVENT_STATUSES = new Set<string>(Object.values(EventStatus));

const STATUS_SORT_PRIORITY: Record<EventStatus, number> = {
  PUBLISHED: 0,
  DRAFT: 1,
  SUSPENDED: 2,
  COMPLETED: 3,
  CANCELLED: 4,
  ARCHIVED: 5,
};

/**
 * GET /api/admin/events
 * Platform-wide event listing for SUPER_ADMIN event & ticket management.
 */
export const GET = withErrorHandler(async (req: NextRequest) => {
  const authHeader = req.headers.get("authorization");
  const bearerToken = authHeader?.startsWith("Bearer ")
    ? authHeader.slice(7)
    : undefined;

  await requireSuperAdminRole(bearerToken);

  const { searchParams } = req.nextUrl;
  const statusParam = searchParams.get("status")?.trim();
  if (statusParam && statusParam !== "ALL" && !VALID_EVENT_STATUSES.has(statusParam)) {
    throw new BadRequestError(`Invalid event status filter: ${statusParam}`);
  }

  const search = searchParams.get("search")?.trim() || undefined;
  const organizerId = searchParams.get("organizerId")?.trim() || undefined;
  const eventTypeParam = searchParams.get("event_type")?.trim().toLowerCase();
  if (eventTypeParam && eventTypeParam !== "venue" && eventTypeParam !== "online") {
    throw new BadRequestError(`Invalid event_type filter: ${eventTypeParam}`);
  }
  const pageRaw = parseInt(searchParams.get("page") || "1", 10);
  const pageSizeRaw = parseInt(searchParams.get("pageSize") || "50", 10);
  const page = Number.isFinite(pageRaw) ? Math.max(1, pageRaw) : 1;
  const pageSize = Number.isFinite(pageSizeRaw)
    ? Math.min(100, Math.max(1, pageSizeRaw))
    : 50;
  const skip = (page - 1) * pageSize;

  const where: Prisma.EventWhereInput = {
    ...(statusParam && statusParam !== "ALL"
      ? { status: statusParam as EventStatus }
      : { status: { not: EventStatus.ARCHIVED } }),
    ...(organizerId ? { organizerId } : {}),
    ...(eventTypeParam === "venue"
      ? { isOnline: false }
      : eventTypeParam === "online"
      ? { isOnline: true }
      : {}),
    ...(search
      ? {
          OR: [
            { title: { contains: search, mode: "insensitive" } },
            { slug: { contains: search, mode: "insensitive" } },
            { venue: { contains: search, mode: "insensitive" } },
            { city: { contains: search, mode: "insensitive" } },
            {
              organizer: {
                organizationName: { contains: search, mode: "insensitive" },
              },
            },
          ],
        }
      : {}),
  };

  const [rawEvents, total] = await Promise.all([
    prisma.event.findMany({
      where,
      orderBy: [{ startsAt: "asc" }],
      select: {
        id: true,
        title: true,
        slug: true,
        category: true,
        status: true,
        startsAt: true,
        endsAt: true,
        venue: true,
        city: true,
        isOnline: true,
        bannerUrl: true,
        currency: true,
        feePayer: true,
        organizer: {
          select: {
            id: true,
            organizationName: true,
            slug: true,
            isVerified: true,
          },
        },
        ticketTypes: {
          orderBy: { price: "asc" },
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

  // Sort PUBLISHED events first (soonest upcoming first), then DRAFT/SUSPENDED, then COMPLETED/CANCELLED/ARCHIVED (most recent first)
  const events = rawEvents
    .sort((a, b) => {
      const rankDiff = STATUS_SORT_PRIORITY[a.status] - STATUS_SORT_PRIORITY[b.status];
      if (rankDiff !== 0) return rankDiff;
      const aTime = new Date(a.startsAt).getTime();
      const bTime = new Date(b.startsAt).getTime();
      return a.status === EventStatus.PUBLISHED ? aTime - bTime : bTime - aTime;
    })
    .slice(skip, skip + pageSize);

  const res = apiSuccess(events, {
    page,
    pageSize,
    total,
    totalPages: Math.ceil(total / pageSize),
  });
  res.headers.set("Cache-Control", "no-store, max-age=0");
  return res;
});
