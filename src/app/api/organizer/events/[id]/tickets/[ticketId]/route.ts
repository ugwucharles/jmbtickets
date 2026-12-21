import { NextRequest } from "next/server";
import { requireOrganizerRole } from "@/lib/auth/authorization";
import { getOrCreateOrganizerProfile, EventService } from "@/lib/events/event-service";
import { requireValidOrigin } from "@/lib/auth/csrf";
import { apiSuccess } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";
import { BadRequestError } from "@/lib/api/api-error";
import { UserRole } from "@prisma/client";
import { revalidateStorefrontPaths } from "@/lib/cache/revalidate-storefront";
import { removeTicketTypeEarlyBirdDiscount } from "@/lib/events/event-schedule-and-discount";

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
    if (!eventId || !eventId.trim() || !ticketId || !ticketId.trim()) {
      throw new BadRequestError("Event ID and Ticket ID are required.");
    }

    const authHeader = req.headers.get("authorization");
    const bearerToken = authHeader?.startsWith("Bearer ")
      ? authHeader.slice(7)
      : undefined;

    const user = await requireOrganizerRole(bearerToken);
    const organizerProfile = await getOrCreateOrganizerProfile(user.id, user);
    const canManageAny =
      user.role === UserRole.SUPER_ADMIN || user.role === UserRole.ADMIN;

    await EventService.deleteTicketType(
      organizerProfile.id,
      eventId,
      ticketId,
      canManageAny
    );

    await removeTicketTypeEarlyBirdDiscount(eventId, ticketId, user.id);

    revalidateStorefrontPaths();

    return apiSuccess({
      message: "Ticket tier successfully removed or deactivated.",
    });
  }
);
