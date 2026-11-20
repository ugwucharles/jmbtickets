import { NextRequest } from "next/server";
import { requireSuperAdminRole } from "@/lib/auth/authorization";
import { AdminService } from "@/lib/admin/admin-service";
import { adminAnalyticsQuerySchema } from "@/lib/validations/admin.schema";
import { apiSuccess } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";

export const dynamic = "force-dynamic";

function extractBearerToken(req: NextRequest): string | undefined {
  const authHeader = req.headers.get("authorization");
  return authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : undefined;
}

/**
 * GET /api/admin/analytics
 * Returns platform analytics with date filtering.
 * Strictly restricted to SUPER_ADMIN.
 */
export const GET = withErrorHandler(async (req: NextRequest) => {
  await requireSuperAdminRole(extractBearerToken(req));

  const query = adminAnalyticsQuerySchema.parse({
    range: req.nextUrl.searchParams.get("range") || undefined,
    startDate: req.nextUrl.searchParams.get("startDate") || undefined,
    endDate: req.nextUrl.searchParams.get("endDate") || undefined,
  });

  const analytics = await AdminService.getPlatformAnalytics(query);
  return apiSuccess(analytics);
});
