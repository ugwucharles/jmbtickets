import { NextRequest } from "next/server";
import { UserRole } from "@prisma/client";
import { requireOrganizerRole } from "@/lib/auth/authorization";
import { requireValidOrigin } from "@/lib/auth/csrf";
import { EventService, getOrCreateOrganizerProfile } from "@/lib/events/event-service";
import { StaffManagementService } from "@/lib/staff/staff-service";
import { ForbiddenError } from "@/lib/api/api-error";
import { apiSuccess } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";

export const dynamic = "force-dynamic";

function extractBearerToken(req: NextRequest): string | undefined {
  const authHeader = req.headers.get("authorization");
  return authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : undefined;
}

/**
 * DELETE /api/organizer/staff/[id]
 * Removes a staff assignment belonging to the authenticated organizer.
 */
export const DELETE = withErrorHandler(
  async (
    req: NextRequest,
    context: { params: Promise<{ id: string }> }
  ) => {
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
    const { id } = await context.params;

    const result = await StaffManagementService.removeAssignment({
      assignmentId: id,
      actorUserId: user.id,
      actorRole: user.role,
      organizerIdScope: profile.id,
    });

    return apiSuccess(result);
  }
);
