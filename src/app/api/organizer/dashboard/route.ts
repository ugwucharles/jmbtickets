import { NextRequest } from "next/server";
import { requireOrganizerRole } from "@/lib/auth/authorization";
import { getOrCreateOrganizerProfile, EventService } from "@/lib/events/event-service";
import { FinancialReportingService } from "@/lib/finance/financial-reporting-service";
import { apiSuccess } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";

export const dynamic = "force-dynamic";

/**
 * GET /api/organizer/dashboard
 * Aggregated statistics, all-time + per-event sales totals, and recent events for organizer landing dashboard.
 */
export const GET = withErrorHandler(async (req: NextRequest) => {
  const authHeader = req.headers.get("authorization");
  const bearerToken = authHeader?.startsWith("Bearer ")
    ? authHeader.slice(7)
    : undefined;

  const user = await requireOrganizerRole(bearerToken);
  const organizerProfile = await getOrCreateOrganizerProfile(user.id, user);

  const [stats, salesOverview] = await Promise.all([
    EventService.getOrganizerDashboardStats(organizerProfile.id),
    FinancialReportingService.getOrganizerSalesOverview(organizerProfile.id),
  ]);

  const res = apiSuccess({
    profile: organizerProfile,
    stats,
    salesSummary: salesOverview.totals,
    salesByEvent: salesOverview.salesByEvent,
  });
  res.headers.set("Cache-Control", "no-store, max-age=0");
  return res;
});
