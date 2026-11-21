import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/**
 * PATCH /api/admin/refunds/[id]
 * RETIRED: JMBTickets does not offer refunds.
 */
export async function PATCH() {
  return NextResponse.json(
    {
      success: false,
      error: {
        code: "REFUNDS_NOT_SUPPORTED",
        message: "JMBTickets does not offer refunds. Refund reviews and executions are permanently disabled.",
      },
    },
    { status: 410 }
  );
}
