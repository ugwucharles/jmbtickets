import { NextRequest } from "next/server";
import { UserRole } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireOrganizerRole } from "@/lib/auth/authorization";
import { requireValidOrigin } from "@/lib/auth/csrf";
import { EventService, getOrCreateOrganizerProfile } from "@/lib/events/event-service";
import { StaffManagementService } from "@/lib/staff/staff-service";
import { staffAssignmentCreateSchema } from "@/lib/validations/admin.schema";
import { ForbiddenError } from "@/lib/api/api-error";
import { apiSuccess } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";

export const dynamic = "force-dynamic";

function extractBearerToken(req: NextRequest): string | undefined {
  const authHeader = req.headers.get("authorization");
  return authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : undefined;
}

/**
 * GET /api/organizer/staff
 * Lists staff assignments and scanner staff belonging strictly to the authenticated organizer.
 */
export const GET = withErrorHandler(async (req: NextRequest) => {
  const user = await requireOrganizerRole(extractBearerToken(req));
  const profile = await getOrCreateOrganizerProfile(user.id);
  const search = req.nextUrl.searchParams.get("search") || undefined;

  const [overview, events] = await Promise.all([
    StaffManagementService.listStaffOverview({
      organizerId: profile.id,
      search,
    }),
    prisma.event.findMany({
      where: { organizerId: profile.id },
      orderBy: { startsAt: "desc" },
      select: {
        id: true,
        title: true,
        slug: true,
        status: true,
        startsAt: true,
      },
    }),
  ]);

  return apiSuccess({
    ...overview,
    events: events.map((e) => ({
      ...e,
      startsAt: e.startsAt.toISOString(),
    })),
  });
});

/**
 * POST /api/organizer/staff
 * Assigns a STAFF_SCANNER account to the authenticated organizer's organization or one of their own events.
 * Strictly prevents cross-organizer assignments.
 */
export const POST = withErrorHandler(async (req: NextRequest) => {
  requireValidOrigin(req);
  const user = await requireOrganizerRole(extractBearerToken(req));
  const profile = await getOrCreateOrganizerProfile(user.id);
  const isAdmin =
    user.role === UserRole.ADMIN || user.role === UserRole.SUPER_ADMIN;
  await EventService.assertOrganizerVerifiedAndNotSuspended(profile.id, isAdmin);
  if (!isAdmin && profile.qrAccessStatus !== "APPROVED") {
    throw new ForbiddenError(
      "Event entrance agent management requires administrator approval.",
      "QR_ACCESS_NOT_APPROVED"
    );
  }

  const body = await req.json();
  const input = staffAssignmentCreateSchema.parse(body);

  if (
    user.role === UserRole.ORGANIZER &&
    input.organizerId &&
    input.organizerId !== profile.id
  ) {
    throw new ForbiddenError(
      "You cannot assign staff to another organizer's organization.",
      "CROSS_ORGANIZER_FORBIDDEN"
    );
  }

  const assignment = await StaffManagementService.assignStaff({
    actorUserId: user.id,
    actorRole: user.role,
    organizerId: profile.id,
    eventId: input.eventId ?? null,
    userId: input.userId,
    email: input.email,
    firstName: input.firstName,
    lastName: input.lastName,
    password: input.password,
  });

  return apiSuccess(assignment, undefined, 201);
});
