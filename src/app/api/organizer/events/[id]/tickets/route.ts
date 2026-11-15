import { NextRequest } from "next/server";
import { requireAuth } from "@/lib/auth/authorization";
import { getOrCreateOrganizerProfile, EventService } from "@/lib/events/event-service";
import { ticketTypeInputSchema } from "@/lib/validations/event.schema";
import { requireValidOrigin } from "@/lib/auth/csrf";
import { apiSuccess } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";
import { UserRole } from "@prisma/client";

export const dynamic = "force-dynamic";

/**
 * POST /api/organizer/events/[id]/tickets
 * Creates or updates a ticket tier for the event.
 */
export const POST = withErrorHandler(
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
    const validated = ticketTypeInputSchema.parse(body);

    const ticketType = await EventService.upsertTicketType(
      organizerProfile.id,
      eventId,
      validated,
      isSuperAdmin
    );

    return apiSuccess(ticketType, undefined, validated.id ? 200 : 201);
  }
);
