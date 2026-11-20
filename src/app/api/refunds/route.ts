import { NextRequest } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/authorization";
import { requireValidOrigin } from "@/lib/auth/csrf";
import { prisma } from "@/lib/prisma";
import { RefundService } from "@/lib/finance/refund-service";
import { apiSuccess } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";

export const dynamic = "force-dynamic";

const requestRefundBodySchema = z
  .object({
    bookingId: z.string().trim().min(1),
    ticketIds: z.array(z.string().trim().min(1)).optional(),
    reason: z.string().trim().min(5).max(500),
    idempotencyKey: z.string().trim().min(1).max(120).optional(),
  })
  .strict();

function extractBearerToken(req: NextRequest): string | undefined {
  const authHeader = req.headers.get("authorization");
  return authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : undefined;
}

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

export const POST = withErrorHandler(async (req: NextRequest) => {
  requireValidOrigin(req);
  const user = await requireAuth(extractBearerToken(req));
  const body = await req.json();
  const input = requestRefundBodySchema.parse(body);

  const result = await RefundService.requestRefund(
    { id: user.id, role: user.role },
    input
  );
  return apiSuccess(result, undefined, result.duplicate ? 200 : 201);
});
