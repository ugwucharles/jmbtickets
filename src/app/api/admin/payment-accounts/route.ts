import { NextRequest } from "next/server";
import { requireSuperAdminRole } from "@/lib/auth/authorization";
import { PaymentAccountService } from "@/lib/payments/payment-account-service";
import { adminPaymentAccountListQuerySchema } from "@/lib/validations/admin.schema";
import { apiSuccess } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";

export const dynamic = "force-dynamic";

function extractBearerToken(req: NextRequest): string | undefined {
  const authHeader = req.headers.get("authorization");
  return authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : undefined;
}

/**
 * GET /api/admin/payment-accounts
 * Lists payment account configurations across organizers without exposing secrets.
 * Strictly restricted to SUPER_ADMIN.
 */
export const GET = withErrorHandler(async (req: NextRequest) => {
  await requireSuperAdminRole(extractBearerToken(req));

  const query = adminPaymentAccountListQuerySchema.parse({
    organizerId: req.nextUrl.searchParams.get("organizerId") || undefined,
    provider: req.nextUrl.searchParams.get("provider") || undefined,
    search: req.nextUrl.searchParams.get("search") || undefined,
  });

  const accounts = await PaymentAccountService.adminListPaymentAccounts(query);
  return apiSuccess(accounts);
});
