import { NextRequest } from "next/server";
import { requireSuperAdminRole } from "@/lib/auth/authorization";
import { FinancialReportingService } from "@/lib/finance/financial-reporting-service";
import { apiSuccess } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";

export const dynamic = "force-dynamic";

function extractBearerToken(req: NextRequest): string | undefined {
  const authHeader = req.headers.get("authorization");
  return authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : undefined;
}

/**
 * GET /api/admin/financials
 * SUPER_ADMIN-only platform financial summary, ledger accounts, payments, exceptions, journals, refunds & audit logs.
 */
export const GET = withErrorHandler(async (req: NextRequest) => {
  await requireSuperAdminRole(extractBearerToken(req));
  const data = await FinancialReportingService.getAdminFinancialOverview();
  return apiSuccess(data);
});
