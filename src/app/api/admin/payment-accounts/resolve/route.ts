import { NextRequest } from "next/server";
import { z } from "zod";
import { requireSuperAdminRole } from "@/lib/auth/authorization";
import { requireValidOrigin } from "@/lib/auth/csrf";
import { PaystackBankService } from "@/lib/payments/paystack-bank-service";
import { apiSuccess } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";

export const dynamic = "force-dynamic";

const adminResolveBankSchema = z
  .object({
    bankCode: z.string().trim().min(2, "Bank selection is required"),
    accountNumber: z
      .string()
      .trim()
      .regex(/^\d{10}$/, "Nigerian account number must be exactly 10 digits"),
  })
  .strict();

function extractBearerToken(req: NextRequest): string | undefined {
  const authHeader = req.headers.get("authorization");
  return authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : undefined;
}

/**
 * POST /api/admin/payment-accounts/resolve
 * Resolves a 10-digit Nigerian NUBAN via Paystack so Super Admin can confirm the account holder name
 * before creating a Paystack subaccount for an organizer.
 */
export const POST = withErrorHandler(async (req: NextRequest) => {
  requireValidOrigin(req);
  await requireSuperAdminRole(extractBearerToken(req));

  const body = await req.json();
  const validated = adminResolveBankSchema.parse(body);

  const resolved = await PaystackBankService.resolveAccountNumber(
    validated.accountNumber,
    validated.bankCode
  );

  return apiSuccess(resolved);
});
