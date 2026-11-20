import { NextRequest } from "next/server";
import { requireSuperAdminRole } from "@/lib/auth/authorization";
import { prisma } from "@/lib/prisma";
import { apiSuccess } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";

export const dynamic = "force-dynamic";

function extractBearerToken(req: NextRequest): string | undefined {
  const authHeader = req.headers.get("authorization");
  return authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : undefined;
}

export const GET = withErrorHandler(async (req: NextRequest) => {
  await requireSuperAdminRole(extractBearerToken(req));
  const refunds = await prisma.refund.findMany({
    include: {
      booking: {
        select: {
          id: true,
          bookingReference: true,
          customerName: true,
          customerEmail: true,
          event: { select: { id: true, title: true } },
        },
      },
      organizer: { select: { id: true, organizationName: true } },
    },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  return apiSuccess({ refunds });
});
