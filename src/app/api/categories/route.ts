import { getAllEventCategories } from "@/lib/events/event-categories";
import { apiSuccess } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";

export const dynamic = "force-dynamic";

/**
 * GET /api/categories
 * Public list of active event categories (platform defaults + admin-added categories).
 */
export const GET = withErrorHandler(async () => {
  const categories = await getAllEventCategories();
  const res = apiSuccess({ categories });
  res.headers.set("Cache-Control", "no-store, max-age=0");
  return res;
});
