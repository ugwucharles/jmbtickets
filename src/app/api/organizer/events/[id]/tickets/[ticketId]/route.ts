import { NextRequest } from "next/server";
import { requireAuth } from "@/lib/auth/authorization";
import { getOrCreateOrganizerProfile, EventService } from "@/lib/events/event-service";
import { requireValidOrigin } from "@/lib/auth/csrf";
import { apiSuccess } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";
import { UserRole } from "@prisma/client";

export const dynamic = "force-dynamic";

/**
 * DELETE /api/organizer/events/[id]/tickets/[ticketId]
 * Deactivates or removes a ticket tier.
 */
export const DELETE = withErrorHandler(
  async (
    req: NextRequest,
    context: { params: Promise<{ id: string; ticketId: string }> }
  ) => {
    requireValidOrigin(req);

    const { id: eventId, ticketId } = await context.params;
    if (!eventId || !ticketId) throw new Error("Event ID and Ticket ID are required.");

    const authHeader = req.headers.get("authorization");
    const bearerToken = authHeader?.startsWith("Bearer ")
      ? authHeader.slice(7)
      : undefined;

    const user = await requireAuth(bearerToken);
    const organizerProfile = await getOrCreateOrganizerProfile(user.id);
    const isSuperAdmin = user.role === UserRole.SUPER_ADMIN;

    await EventService.deleteTicketType(
      organizerProfile.id,
      eventId,
      ticketId,
      isSuperAdmin
    );

    return apiSuccess({
      message: "Ticket tier successfully removed or deactivated.",
    });
  }
);
