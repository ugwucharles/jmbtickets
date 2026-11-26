import { NextRequest } from "next/server";
import { EventService } from "@/lib/events/event-service";
import { toPublicBannerUrl } from "@/lib/events/public-banner-url";
import { getCountdownDisabledEventIds } from "@/lib/events/event-countdown-settings";
import { apiSuccess } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";

export const dynamic = "force-dynamic";

/**
 * GET /api/events
 * Public event discovery endpoint.
 * Strictly exposes published events only.
 */
export const GET = withErrorHandler(async (req: NextRequest) => {
  const { searchParams } = req.nextUrl;
  const search = searchParams.get("search") || undefined;
  const category = searchParams.get("category") || undefined;
  const page = parseInt(searchParams.get("page") || "1", 10);
  const pageSize = parseInt(searchParams.get("pageSize") || "12", 10);

  const [result, disabledCountdownIds] = await Promise.all([
    EventService.getPublicEvents({
      search,
      category,
      page,
      pageSize,
    }),
    getCountdownDisabledEventIds(),
  ]);

  const lightweightEvents = result.events.map((ev) => ({
    ...ev,
    bannerUrl: toPublicBannerUrl(ev.bannerUrl, ev.slug, ev.updatedAt),
    countdownEnabled: !disabledCountdownIds.has(ev.id),
  }));

  const res = apiSuccess(lightweightEvents, result.meta);
  res.headers.set("Cache-Control", "no-store, max-age=0");
  return res;
});
