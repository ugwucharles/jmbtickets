import { NextRequest } from "next/server";
import { requireSuperAdminRole } from "@/lib/auth/authorization";
import { AdminService } from "@/lib/admin/admin-service";
import { apiSuccess } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";

export const dynamic = "force-dynamic";

function extractBearerToken(req: NextRequest): string | undefined {
  const authHeader = req.headers.get("authorization");
  return authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : undefined;
}

/**
 * GET /api/admin/dashboard
 * Returns real-time database metrics, recent activity, and recent audit logs.
 * Strictly restricted to SUPER_ADMIN.
 */
export const GET = withErrorHandler(async (req: NextRequest) => {
  await requireSuperAdminRole(extractBearerToken(req));
  const data = await AdminService.getDashboardOverview();
  const res = apiSuccess(data);
  res.headers.set("Cache-Control", "no-store, max-age=0");
  return res;
});
