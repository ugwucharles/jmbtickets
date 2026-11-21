import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/**
 * POST /api/admin/events/[id]/cancellation-refunds
 * RETIRED: JMBTickets does not offer refunds.
 */
export async function POST() {
  return NextResponse.json(
    {
      success: false,
      error: {
        code: "REFUNDS_NOT_SUPPORTED",
        message: "JMBTickets does not offer refunds. Event cancellation refund processing is permanently disabled.",
      },
    },
    { status: 410 }
  );
}
