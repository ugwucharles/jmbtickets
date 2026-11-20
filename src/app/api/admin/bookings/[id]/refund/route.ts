import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/**
 * POST /api/admin/bookings/[id]/refund
 * Retired in Phase 6. Direct booking refunds bypassing the Refund approval
 * and double-entry ledger reversal workflow are disabled.
 */
export async function POST() {
  return NextResponse.json(
    {
      success: false,
      error: {
        code: "ENDPOINT_RETIRED",
        message:
          "This legacy refund endpoint has been retired. Use POST /api/refunds to request a refund (including post-expiry manual-review payments by admins) and PATCH /api/admin/refunds/[id] for SUPER_ADMIN review and execution.",
        supportedEndpoints: {
          requestRefund: "POST /api/refunds",
          reviewAndExecuteRefund: "PATCH /api/admin/refunds/[id]",
          eventCancellationRefunds: "POST /api/admin/events/[id]/cancellation-refunds",
        },
      },
    },
    { status: 410 }
  );
}
