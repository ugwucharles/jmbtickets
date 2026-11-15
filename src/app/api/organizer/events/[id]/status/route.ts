import { NextRequest } from "next/server";
import { requireAuth } from "@/lib/auth/authorization";
import { getOrCreateOrganizerProfile, EventService } from "@/lib/events/event-service";
import { updateEventStatusSchema } from "@/lib/validations/event.schema";
import { requireValidOrigin } from "@/lib/auth/csrf";
import { apiSuccess } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";
import { UserRole } from "@prisma/client";

export const dynamic = "force-dynamic";

/**
 * PATCH /api/organizer/events/[id]/status
 * Publishes, unpublishes (drafts), or cancels an event.
 */
export const PATCH = withErrorHandler(
  async (
    req: NextRequest,
    context: { params: Promise<{ id: string }> }
  ) => {
    requireValidOrigin(req);

    const { id: eventId } = await context.params;
    if (!eventId) throw new Error("Event ID is required.");

    const authHeader = req.headers.get("authorization");
    const bearerToken = authHeader?.startsWith("Bearer ")
      ? authHeader.slice(7)
      : undefined;

    const user = await requireAuth(bearerToken);
    const organizerProfile = await getOrCreateOrganizerProfile(user.id);
    const isSuperAdmin = user.role === UserRole.SUPER_ADMIN;

    const body = await req.json();
    const validated = updateEventStatusSchema.parse(body);

    const updated = await EventService.updateEventStatus(
      organizerProfile.id,
      eventId,
      validated.status,
      isSuperAdmin
    );

    return apiSuccess({
      id: updated.id,
      status: updated.status,
      message: `Event status successfully updated to ${updated.status}.`,
    });
  }
);
