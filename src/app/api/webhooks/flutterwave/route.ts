import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/**
 * POST /api/webhooks/flutterwave
 * Flutterwave has been retired in Phase 6. JMBTickets processes payments exclusively via Paystack.
 */
export async function POST() {
  return NextResponse.json(
    {
      success: false,
      error: {
        code: "PROVIDER_RETIRED",
        message:
          "Flutterwave integration has been retired. JMBTickets processes payments exclusively via Paystack.",
      },
    },
    { status: 410 }
  );
}
