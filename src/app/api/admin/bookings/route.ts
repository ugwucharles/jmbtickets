import { NextRequest } from "next/server";
import { BookingStatus, Prisma, UserRole } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth/authorization";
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
 * GET /api/admin/bookings
 * Lists platform bookings for administrators with optional status, search, pagination, and reviewOnly filters.
 * Strictly restricted to ADMIN and SUPER_ADMIN roles.
 */
export const GET = withErrorHandler(async (req: NextRequest) => {
  await requireRole(
    [UserRole.ADMIN, UserRole.SUPER_ADMIN],
    extractBearerToken(req)
  );

  const { searchParams } = req.nextUrl;
  const statusParam = searchParams.get("status")?.trim().toUpperCase() || "";
  const reviewOnlyParam = searchParams.get("reviewOnly");
  const search = searchParams.get("search")?.trim() || undefined;
  const pageRaw = parseInt(searchParams.get("page") || "1", 10);
  const pageSizeRaw = parseInt(searchParams.get("pageSize") || "25", 10);
  const page = Number.isFinite(pageRaw) ? Math.max(1, pageRaw) : 1;
  const pageSize = Number.isFinite(pageSizeRaw)
    ? Math.min(100, Math.max(1, pageSizeRaw))
    : 25;
  const skip = (page - 1) * pageSize;

  // Preserve default reviewOnly=true ONLY when neither reviewOnly nor status is explicitly passed
  const reviewOnly =
    reviewOnlyParam !== null
      ? reviewOnlyParam !== "false"
      : !statusParam;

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
    ...(reviewOnly ? { requiresManualReview: true } : {}),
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
      include: {
        event: { select: { id: true, title: true, slug: true } },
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
            verifiedAt: true,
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
        _count: { select: { tickets: true } },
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
