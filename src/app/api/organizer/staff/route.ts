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
  const profile = await getOrCreateOrganizerProfile(user.id, user);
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
 * Organizers cannot self-provision free scanner staff accounts — scanner staff are assigned
 * by JMB Admin when an organizer hires JMB Gate Representatives (₦30,000 / rep).
 */
export const POST = withErrorHandler(async (req: NextRequest) => {
  requireValidOrigin(req);
  const user = await requireOrganizerRole(extractBearerToken(req));
  const isAdmin =
    user.role === UserRole.ADMIN || user.role === UserRole.SUPER_ADMIN;

  if (!isAdmin) {
    throw new ForbiddenError(
      "Scanner staff accounts are provided only when you hire JMB Gate Representatives. Use 'Scan by Myself' to scan with your organizer account, or hire representatives from the Scanner / Gate Staff page.",
      "GATE_STAFF_HIRE_REQUIRED"
    );
  }

  const profile = await getOrCreateOrganizerProfile(user.id, user);
  await EventService.assertOrganizerVerifiedAndNotSuspended(profile.id, isAdmin);

  const body = await req.json();
  const input = staffAssignmentCreateSchema.parse(body);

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
