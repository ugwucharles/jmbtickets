import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSuperAdminRole } from "@/lib/auth/authorization";
import { requireValidOrigin } from "@/lib/auth/csrf";
import { StaffManagementService } from "@/lib/staff/staff-service";
import { staffAssignmentCreateSchema } from "@/lib/validations/admin.schema";
import { BadRequestError } from "@/lib/api/api-error";
import { apiSuccess } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";

export const dynamic = "force-dynamic";

function extractBearerToken(req: NextRequest): string | undefined {
  const authHeader = req.headers.get("authorization");
  return authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : undefined;
}

/**
 * GET /api/admin/staff
 * Lists all staff accounts, active assignments, organizers, and events for Super Admin staff management.
 * Strictly restricted to SUPER_ADMIN.
 */
export const GET = withErrorHandler(async (req: NextRequest) => {
  await requireSuperAdminRole(extractBearerToken(req));

  const organizerId = req.nextUrl.searchParams.get("organizerId") || undefined;
  const search = req.nextUrl.searchParams.get("search") || undefined;

  const [overview, organizers, events] = await Promise.all([
    StaffManagementService.listStaffOverview({ organizerId, search }),
    prisma.organizerProfile.findMany({
      orderBy: { organizationName: "asc" },
      select: {
        id: true,
        organizationName: true,
        slug: true,
        isVerified: true,
        isSuspended: true,
      },
    }),
    prisma.event.findMany({
      orderBy: { startsAt: "desc" },
      take: 200,
      select: {
        id: true,
        title: true,
        organizerId: true,
        status: true,
        startsAt: true,
      },
    }),
  ]);

  return apiSuccess({
    ...overview,
    organizers,
    events: events.map((e) => ({
      ...e,
      startsAt: e.startsAt.toISOString(),
    })),
  });
});

/**
 * POST /api/admin/staff
 * Assigns an existing or newly provisioned STAFF_SCANNER account to an organizer / event.
 * Strictly restricted to SUPER_ADMIN.
 */
export const POST = withErrorHandler(async (req: NextRequest) => {
  requireValidOrigin(req);
  const admin = await requireSuperAdminRole(extractBearerToken(req));

  const body = await req.json();
  const input = staffAssignmentCreateSchema.parse(body);

  if (!input.organizerId) {
    throw new BadRequestError("organizerId is required when assigning staff.");
  }

  const assignment = await StaffManagementService.assignStaff({
    actorUserId: admin.id,
    actorRole: admin.role,
    organizerId: input.organizerId,
    eventId: input.eventId ?? null,
    userId: input.userId,
    email: input.email,
    firstName: input.firstName,
    lastName: input.lastName,
    password: input.password,
  });

  return apiSuccess(assignment, undefined, 201);
});
