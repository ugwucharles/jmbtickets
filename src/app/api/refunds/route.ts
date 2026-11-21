import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/authorization";
import { prisma } from "@/lib/prisma";
import { apiSuccess } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";

export const dynamic = "force-dynamic";

function extractBearerToken(req: NextRequest): string | undefined {
  const authHeader = req.headers.get("authorization");
  return authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : undefined;
}

/**
 * GET /api/refunds
 * Read-only access to historical refund records for existing authenticated accounts.
 */
export const GET = withErrorHandler(async (req: NextRequest) => {
  const user = await requireAuth(extractBearerToken(req));
  const refunds = await prisma.refund.findMany({
    where: { requestedById: user.id },
    include: {
      booking: {
        select: {
          id: true,
          bookingReference: true,
          event: { select: { id: true, title: true } },
        },
      },
    },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
  return apiSuccess({ refunds });
});

/**
 * POST /api/refunds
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
