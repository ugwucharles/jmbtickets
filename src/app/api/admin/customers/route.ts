import { NextRequest } from "next/server";
import { Prisma, UserRole } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireSuperAdminRole } from "@/lib/auth/authorization";
import { apiSuccess } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";
import { BadRequestError } from "@/lib/api/api-error";

export const dynamic = "force-dynamic";

const VALID_ROLES = new Set<string>(Object.values(UserRole));

/**
 * GET /api/admin/customers
 * Paginated, searchable user/customer directory for SUPER_ADMIN.
 * Defaults to `role=CUSTOMER`; supports `role=ALL` or any specific UserRole.
 */
export const GET = withErrorHandler(async (req: NextRequest) => {
  const authHeader = req.headers.get("authorization");
  const bearerToken = authHeader?.startsWith("Bearer ")
    ? authHeader.slice(7)
    : undefined;

  await requireSuperAdminRole(bearerToken);

  const { searchParams } = req.nextUrl;
  const roleParam = (searchParams.get("role") || "CUSTOMER").trim().toUpperCase();
  if (roleParam !== "ALL" && !VALID_ROLES.has(roleParam)) {
    throw new BadRequestError(`Invalid role filter: ${roleParam}`);
  }

  const search = searchParams.get("search")?.trim() || undefined;
  const pageRaw = parseInt(searchParams.get("page") || "1", 10);
  const pageSizeRaw = parseInt(searchParams.get("pageSize") || "25", 10);
  const page = Number.isFinite(pageRaw) ? Math.max(1, pageRaw) : 1;
  const pageSize = Number.isFinite(pageSizeRaw)
    ? Math.min(100, Math.max(1, pageSizeRaw))
    : 25;
  const skip = (page - 1) * pageSize;

  const where: Prisma.UserWhereInput = {
    ...(roleParam !== "ALL" ? { role: roleParam as UserRole } : {}),
    ...(search
      ? {
          OR: [
            { email: { contains: search, mode: "insensitive" } },
            { firstName: { contains: search, mode: "insensitive" } },
            { lastName: { contains: search, mode: "insensitive" } },
            { username: { contains: search, mode: "insensitive" } },
            { phone: { contains: search, mode: "insensitive" } },
          ],
        }
      : {}),
  };

  const [users, total, roleCounts] = await Promise.all([
    prisma.user.findMany({
      where,
      skip,
      take: pageSize,
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        email: true,
        username: true,
        firstName: true,
        lastName: true,
        phone: true,
        role: true,
        isActive: true,
        emailVerified: true,
        createdAt: true,
        organizerProfile: {
          select: {
            id: true,
            organizationName: true,
            isVerified: true,
            isSuspended: true,
          },
        },
        _count: {
          select: {
            bookings: true,
          },
        },
      },
    }),
    prisma.user.count({ where }),
    prisma.user.groupBy({
      by: ["role"],
      _count: { _all: true },
    }),
  ]);

  const countsByRole: Record<string, number> = {
    ALL: 0,
    CUSTOMER: 0,
    ORGANIZER: 0,
    STAFF_SCANNER: 0,
    ADMIN: 0,
    SUPER_ADMIN: 0,
  };
  for (const row of roleCounts) {
    countsByRole[row.role] = row._count._all;
    countsByRole.ALL += row._count._all;
  }

  const res = apiSuccess(
    {
      users: users.map((u) => ({
        id: u.id,
        email: u.email,
        username: u.username,
        firstName: u.firstName,
        lastName: u.lastName,
        phone: u.phone,
        role: u.role,
        isActive: u.isActive,
        emailVerified: u.emailVerified ? u.emailVerified.toISOString() : null,
        createdAt: u.createdAt.toISOString(),
        bookingsCount: u._count.bookings,
        organizerProfile: u.organizerProfile,
      })),
      countsByRole,
    },
    {
      page,
      pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    }
  );
  res.headers.set("Cache-Control", "no-store, max-age=0");
  return res;
});
