import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/**
 * POST /api/admin/bookings/[id]/refund
 * RETIRED: JMBTickets does not offer refunds.
 */
export async function POST() {
  return NextResponse.json(
    {
      success: false,
      error: {
        code: "REFUNDS_NOT_SUPPORTED",
        message: "JMBTickets does not offer refunds. All ticket sales are final.",
      },
    },
    { status: 410 }
  );
}
