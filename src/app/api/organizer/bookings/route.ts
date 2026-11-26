import { NextRequest } from "next/server";
import { BookingStatus, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireOrganizerRole } from "@/lib/auth/authorization";
import { getOrCreateOrganizerProfile } from "@/lib/events/event-service";
import { apiSuccess } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";
import { BadRequestError } from "@/lib/api/api-error";

export const dynamic = "force-dynamic";

const VALID_BOOKING_STATUSES = new Set<string>(Object.values(BookingStatus));

function extractBearerToken(req: NextRequest): string | undefined {
  const authHeader = req.headers.get("authorization");
  return authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : undefined;
}

/**
 * GET /api/organizer/bookings
 * Lists bookings strictly for events owned by the authenticated organizer,
 * with optional status, eventId, search, and pagination parameters.
 */
export const GET = withErrorHandler(async (req: NextRequest) => {
  const user = await requireOrganizerRole(extractBearerToken(req));
  const profile = await getOrCreateOrganizerProfile(user.id, user);

  const { searchParams } = req.nextUrl;
  const eventId = searchParams.get("eventId")?.trim() || undefined;
  const statusParam = searchParams.get("status")?.trim().toUpperCase() || "";
  const search = searchParams.get("search")?.trim() || undefined;
  const pageRaw = parseInt(searchParams.get("page") || "1", 10);
  const pageSizeRaw = parseInt(searchParams.get("pageSize") || "100", 10);
  const page = Number.isFinite(pageRaw) ? Math.max(1, pageRaw) : 1;
  const pageSize = Number.isFinite(pageSizeRaw)
    ? Math.min(100, Math.max(1, pageSizeRaw))
    : 100;
  const skip = (page - 1) * pageSize;

  let statusFilter: Prisma.BookingWhereInput["status"] | undefined;
  if (statusParam && statusParam !== "ALL") {
    if (statusParam === "COMPLETED") {
      statusFilter = BookingStatus.CONFIRMED;
    } else if (statusParam === "REJECTED") {
      statusFilter = {
        in: [
          BookingStatus.CANCELLED,
          BookingStatus.EXPIRED,
          BookingStatus.REFUNDED,
        ],
      };
    } else if (VALID_BOOKING_STATUSES.has(statusParam)) {
      statusFilter = statusParam as BookingStatus;
    } else {
      throw new BadRequestError(`Invalid booking status filter: ${statusParam}`);
    }
  }

  const where: Prisma.BookingWhereInput = {
    event: { organizerId: profile.id },
    ...(eventId ? { eventId } : {}),
    ...(statusFilter ? { status: statusFilter } : {}),
    ...(search
      ? {
          OR: [
            { bookingReference: { contains: search, mode: "insensitive" } },
            { customerName: { contains: search, mode: "insensitive" } },
            { customerEmail: { contains: search, mode: "insensitive" } },
            { event: { title: { contains: search, mode: "insensitive" } } },
          ],
        }
      : {}),
  };

  const [bookings, total] = await Promise.all([
    prisma.booking.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip,
      take: pageSize,
      select: {
        id: true,
        bookingReference: true,
        eventId: true,
        customerName: true,
        customerEmail: true,
        customerPhone: true,
        totalAmount: true,
        currency: true,
        status: true,
        expectedTicketCount: true,
        ticketsIssued: true,
        requiresManualReview: true,
        createdAt: true,
        event: {
          select: { id: true, title: true, slug: true },
        },
        _count: {
          select: { tickets: true },
        },
      },
    }),
    prisma.booking.count({ where }),
  ]);

  const res = apiSuccess(bookings, {
    page,
    pageSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  });
  res.headers.set("Cache-Control", "no-store, max-age=0");
  return res;
});
