import { NextRequest, NextResponse } from "next/server";
import { requireOrganizerRole } from "@/lib/auth/authorization";
import { getOrCreateOrganizerProfile } from "@/lib/events/event-service";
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
  const profile = await getOrCreateOrganizerProfile(user.id, user);

  const accounts = await PaymentAccountService.listOrganizerAccounts(profile.id);
  return apiSuccess(accounts);
});

/**
 * POST /api/organizer/payment-accounts
 * RETIRED: Organizers must never manually supply Paystack subaccount codes.
 * Use the approved Nigerian bank account verification flow instead.
 */
export async function POST(_req: NextRequest) {
  return NextResponse.json(
    {
      success: false,
      error: {
        code: "ENDPOINT_RETIRED",
        message:
          "Manual subaccount registration has been retired. Use the Nigerian bank account verification flow to link a payout account.",
        supportedEndpoints: {
          listBanks: "GET /api/organizer/bank-accounts/banks",
          resolveAccount: "POST /api/organizer/bank-accounts/resolve",
          confirmAndCreateSubaccount: "POST /api/organizer/bank-accounts/confirm",
        },
      },
    },
    { status: 410 }
  );
}
