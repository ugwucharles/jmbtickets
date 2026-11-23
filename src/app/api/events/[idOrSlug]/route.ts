import { NextRequest } from "next/server";
import { EventService } from "@/lib/events/event-service";
import { apiSuccess } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";
import { BadRequestError } from "@/lib/api/api-error";
import {
  isTicketSalesPaused,
  TICKET_SALES_PAUSED_MESSAGE,
} from "@/config/sales-pause";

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

    if (!idOrSlug || !idOrSlug.trim()) {
      throw new BadRequestError("Event identifier is required.");
    }

    const event = await EventService.getPublicEvent(idOrSlug.trim());
    const salesPaused = isTicketSalesPaused();
    const res = apiSuccess({
      ...event,
      salesPaused,
      salesPausedMessage: salesPaused ? TICKET_SALES_PAUSED_MESSAGE : null,
    });
    res.headers.set("Cache-Control", "no-store, max-age=0");
    return res;
  }
);
