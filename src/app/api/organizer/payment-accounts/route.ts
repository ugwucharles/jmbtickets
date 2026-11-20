import { NextRequest } from "next/server";
import { requireOrganizerRole } from "@/lib/auth/authorization";
import { requireValidOrigin } from "@/lib/auth/csrf";
import { getOrCreateOrganizerProfile } from "@/lib/events/event-service";
import { createPaymentAccountSchema } from "@/lib/validations/payment.schema";
import { PaymentAccountService } from "@/lib/payments/payment-account-service";
import { apiSuccess } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";

export const dynamic = "force-dynamic";

function extractBearerToken(req: NextRequest): string | undefined {
  const authHeader = req.headers.get("authorization");
  return authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : undefined;
}

/**
 * GET /api/organizer/payment-accounts
 * Lists payment/subaccount records belonging strictly to the authenticated organizer.
 */
export const GET = withErrorHandler(async (req: NextRequest) => {
  const user = await requireOrganizerRole(extractBearerToken(req));
  const profile = await getOrCreateOrganizerProfile(user.id);

  const accounts = await PaymentAccountService.listOrganizerAccounts(profile.id);
  return apiSuccess(accounts);
});

/**
 * POST /api/organizer/payment-accounts
 * Registers a Paystack or Flutterwave subaccount for the organizer.
 * Verification/payout eligibility can only come from server-side gateway verification or Super Admin approval.
 */
export const POST = withErrorHandler(async (req: NextRequest) => {
  requireValidOrigin(req);

  const user = await requireOrganizerRole(extractBearerToken(req));
  const profile = await getOrCreateOrganizerProfile(user.id);

  const body = await req.json();
  const validated = createPaymentAccountSchema.parse(body);

  const created = await PaymentAccountService.createOrganizerAccount({
    organizerId: profile.id,
    actorUserId: user.id,
    provider: validated.provider,
    providerAccountId: validated.providerAccountId,
    accountName: validated.accountName,
    accountNumberLast4: validated.accountNumberLast4,
    bankName: validated.bankName,
    bankCode: validated.bankCode,
    currency: validated.currency,
    isDefault: validated.isDefault,
    verifyWithProvider: validated.verifyWithProvider,
  });

  return apiSuccess(created, undefined, 201);
});
