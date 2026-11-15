import { NextRequest } from "next/server";
import { EventService } from "@/lib/events/event-service";
import { apiSuccess } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";

export const dynamic = "force-dynamic";

/**
 * GET /api/events/[idOrSlug]
 * Public event detail endpoint.
 * Strictly exposes published events only.
 */
export const GET = withErrorHandler(
  async (
    _req: NextRequest,
    context: { params: Promise<{ idOrSlug: string }> }
  ) => {
    const { idOrSlug } = await context.params;

    if (!idOrSlug) {
      throw new Error("Event identifier is required.");
    }

    const event = await EventService.getPublicEvent(idOrSlug);
    return apiSuccess(event);
  }
);
