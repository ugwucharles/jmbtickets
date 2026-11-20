import { NextRequest } from "next/server";
import { requireSuperAdminRole } from "@/lib/auth/authorization";
import { requireValidOrigin } from "@/lib/auth/csrf";
import { PaymentAccountService } from "@/lib/payments/payment-account-service";
import { adminPaymentAccountUpdateSchema } from "@/lib/validations/admin.schema";
import { apiSuccess } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";

export const dynamic = "force-dynamic";

function extractBearerToken(req: NextRequest): string | undefined {
  const authHeader = req.headers.get("authorization");
  return authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : undefined;
}

/**
 * PATCH /api/admin/payment-accounts/[id]
 * Updates verification / payout eligibility / default status on an organizer payment account.
 * Records AuditLog. Strictly restricted to SUPER_ADMIN.
 */
export const PATCH = withErrorHandler(
  async (
    req: NextRequest,
    context: { params: Promise<{ id: string }> }
  ) => {
    requireValidOrigin(req);
    const admin = await requireSuperAdminRole(extractBearerToken(req));
    const { id } = await context.params;

    const body = await req.json();
    const input = adminPaymentAccountUpdateSchema.parse(body);

    const updated = await PaymentAccountService.adminUpdatePaymentAccount({
      accountId: id,
      actorUserId: admin.id,
      isVerified: input.isVerified,
      isPayoutEligible: input.isPayoutEligible,
      isDefault: input.isDefault,
      verifyWithProvider: input.verifyWithProvider,
      reason: input.reason,
    });

    return apiSuccess(updated);
  }
);
