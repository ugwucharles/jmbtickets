import { NextRequest } from "next/server";
import { requireAuth } from "@/lib/auth/authorization";
import { getOrCreateOrganizerProfile, EventService } from "@/lib/events/event-service";
import { updateEventSchema } from "@/lib/validations/event.schema";
import { requireValidOrigin } from "@/lib/auth/csrf";
import { apiSuccess } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";
import { UserRole } from "@prisma/client";

export const dynamic = "force-dynamic";

/**
 * GET /api/organizer/events/[id]
 * Retrieves event details, ensuring organizer ownership.
 */
export const GET = withErrorHandler(
  async (
    req: NextRequest,
    context: { params: Promise<{ id: string }> }
  ) => {
    const { id: eventId } = await context.params;
    if (!eventId) throw new Error("Event ID is required.");

    const authHeader = req.headers.get("authorization");
    const bearerToken = authHeader?.startsWith("Bearer ")
      ? authHeader.slice(7)
      : undefined;

    const user = await requireAuth(bearerToken);
    const organizerProfile = await getOrCreateOrganizerProfile(user.id);
    const isSuperAdmin = user.role === UserRole.SUPER_ADMIN;

    const event = await EventService.getOrganizerEventById(
      organizerProfile.id,
      eventId,
      isSuperAdmin
    );

    return apiSuccess(event);
  }
);

/**
 * PATCH /api/organizer/events/[id]
 * Updates event details, enforcing organizer ownership.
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
    const validated = updateEventSchema.parse(body);

    const updated = await EventService.updateEvent(
      organizerProfile.id,
      eventId,
      validated,
      isSuperAdmin
    );

    return apiSuccess(updated);
  }
);
