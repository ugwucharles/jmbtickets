import { NextRequest } from "next/server";
import { requireOrganizerRole } from "@/lib/auth/authorization";
import { getOrCreateOrganizerProfile, EventService } from "@/lib/events/event-service";
import { ticketTypeInputSchema } from "@/lib/validations/event.schema";
import { requireValidOrigin } from "@/lib/auth/csrf";
import { apiSuccess } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";
import { BadRequestError } from "@/lib/api/api-error";
import { UserRole } from "@prisma/client";
import { revalidateStorefrontPaths } from "@/lib/cache/revalidate-storefront";
import { setTicketTypeEarlyBirdDiscount } from "@/lib/events/event-schedule-and-discount";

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
    if (!eventId || !eventId.trim()) {
      throw new BadRequestError("Event ID is required.");
    }

    const authHeader = req.headers.get("authorization");
    const bearerToken = authHeader?.startsWith("Bearer ")
      ? authHeader.slice(7)
      : undefined;

    const user = await requireOrganizerRole(bearerToken);
    const organizerProfile = await getOrCreateOrganizerProfile(user.id, user);
    const canManageAny =
      user.role === UserRole.SUPER_ADMIN || user.role === UserRole.ADMIN;

    const body = await req.json();
    const validated = ticketTypeInputSchema.parse(body);

    const ticketType = await EventService.upsertTicketType(
      organizerProfile.id,
      eventId,
      validated,
      canManageAny
    );

    if (validated.earlyBirdDiscount !== undefined) {
      await setTicketTypeEarlyBirdDiscount(
        eventId,
        ticketType.id,
        validated.earlyBirdDiscount
          ? {
              enabled: validated.earlyBirdDiscount.enabled,
              discountType: validated.earlyBirdDiscount.discountType,
              amount: validated.earlyBirdDiscount.amount,
              endsAt: validated.earlyBirdDiscount.endsAt || "",
            }
          : null,
        user.id
      );
    }

    revalidateStorefrontPaths();

    return apiSuccess(ticketType, undefined, validated.id ? 200 : 201);
  }
);
