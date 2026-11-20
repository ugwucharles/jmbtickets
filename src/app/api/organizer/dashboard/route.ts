import { NextRequest } from "next/server";
import { requireOrganizerRole } from "@/lib/auth/authorization";
import { getOrCreateOrganizerProfile, EventService } from "@/lib/events/event-service";
import { apiSuccess } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";

export const dynamic = "force-dynamic";

/**
 * GET /api/organizer/dashboard
 * Aggregated statistics and recent events for organizer landing dashboard.
 */
export const GET = withErrorHandler(async (req: NextRequest) => {
  const authHeader = req.headers.get("authorization");
  const bearerToken = authHeader?.startsWith("Bearer ")
    ? authHeader.slice(7)
    : undefined;

  const user = await requireOrganizerRole(bearerToken);
  const organizerProfile = await getOrCreateOrganizerProfile(user.id);

  const stats = await EventService.getOrganizerDashboardStats(organizerProfile.id);

  return apiSuccess({
    profile: organizerProfile,
    stats,
  });
});
