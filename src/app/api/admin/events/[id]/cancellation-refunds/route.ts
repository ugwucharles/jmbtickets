import { NextRequest } from "next/server";
import { z } from "zod";
import { requireSuperAdminRole } from "@/lib/auth/authorization";
import { requireValidOrigin } from "@/lib/auth/csrf";
import { RefundService } from "@/lib/finance/refund-service";
import { apiSuccess } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";
import { BadRequestError } from "@/lib/api/api-error";

export const dynamic = "force-dynamic";

const cancellationRefundsSchema = z
  .object({
    reason: z.string().trim().min(5).max(500).optional(),
  })
  .strict()
  .optional();

function extractBearerToken(req: NextRequest): string | undefined {
  const authHeader = req.headers.get("authorization");
  return authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : undefined;
}

/**
 * POST /api/admin/events/[id]/cancellation-refunds
 * Explicitly initiates and verifies face-value-only Paystack refunds for affected
 * bookings of a CANCELLED event. Idempotent and safe to retry for failed items.
 */
export const POST = withErrorHandler(
  async (req: NextRequest, context: { params: Promise<{ id: string }> }) => {
    requireValidOrigin(req);
    const admin = await requireSuperAdminRole(extractBearerToken(req));
    const { id } = await context.params;
    if (!id || !id.trim()) {
      throw new BadRequestError("Event ID is required.");
    }

    const rawBody = await req.json().catch(() => undefined);
    const parsed = cancellationRefundsSchema.parse(rawBody);

    const result = await RefundService.initiateEventCancellationRefunds(
      admin.id,
      id.trim(),
      { reason: parsed?.reason }
    );

    return apiSuccess(result);
  }
);
