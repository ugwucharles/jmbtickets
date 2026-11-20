import { NextRequest } from "next/server";
import { UserRole } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth/authorization";
import { apiSuccess } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";

export const dynamic = "force-dynamic";

function extractBearerToken(req: NextRequest): string | undefined {
  const authHeader = req.headers.get("authorization");
  return authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : undefined;
}

/**
 * GET /api/admin/bookings
 * Lists bookings requiring administrator review (e.g., failed ticket generation or post-expiry payments).
 * Strictly restricted to ADMIN and SUPER_ADMIN roles.
 */
export const GET = withErrorHandler(async (req: NextRequest) => {
  await requireRole(
    [UserRole.ADMIN, UserRole.SUPER_ADMIN],
    extractBearerToken(req)
  );

  const reviewOnly = req.nextUrl.searchParams.get("reviewOnly") !== "false";

  const bookings = await prisma.booking.findMany({
    where: reviewOnly ? { requiresManualReview: true } : undefined,
    orderBy: { updatedAt: "desc" },
    take: 100,
    include: {
      event: { select: { id: true, title: true, slug: true } },
      payments: {
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          provider: true,
          providerReference: true,
          providerTransactionId: true,
          amount: true,
          currency: true,
          status: true,
          verifiedAt: true,
        },
      },
      emailOutbox: {
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          status: true,
          attempts: true,
          lastError: true,
          sentAt: true,
        },
      },
      _count: { select: { tickets: true } },
    },
  });

  return apiSuccess(bookings);
});
