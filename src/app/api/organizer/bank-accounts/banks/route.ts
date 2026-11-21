import { NextRequest } from "next/server";
import { requireOrganizerRole } from "@/lib/auth/authorization";
import { PaystackBankService } from "@/lib/payments/paystack-bank-service";
import { apiSuccess } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";

export const dynamic = "force-dynamic";

function extractBearerToken(req: NextRequest): string | undefined {
  const authHeader = req.headers.get("authorization");
  return authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : undefined;
}

/**
 * GET /api/organizer/bank-accounts/banks
 * Returns the list of supported Nigerian banks from Paystack.
 */
export const GET = withErrorHandler(async (req: NextRequest) => {
  await requireOrganizerRole(extractBearerToken(req));
  const banks = await PaystackBankService.listNigerianBanks();
  return apiSuccess({ banks });
});
