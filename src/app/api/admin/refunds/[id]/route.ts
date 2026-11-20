import { NextRequest } from "next/server";
import { z } from "zod";
import { requireSuperAdminRole } from "@/lib/auth/authorization";
import { requireValidOrigin } from "@/lib/auth/csrf";
import { RefundService } from "@/lib/finance/refund-service";
import { apiSuccess } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";
import { BadRequestError } from "@/lib/api/api-error";

export const dynamic = "force-dynamic";

const reviewOrExecuteSchema = z
  .object({
    action: z.enum(["REVIEW", "VERIFY_EXECUTION"]).default("REVIEW"),
    decision: z.enum(["APPROVED", "REJECTED"]).optional(),
    reviewNote: z.string().trim().max(500).optional(),
    allowStartedEventOverride: z.boolean().optional(),
  })
  .strict();

function extractBearerToken(req: NextRequest): string | undefined {
  const authHeader = req.headers.get("authorization");
  return authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : undefined;
}

export const PATCH = withErrorHandler(
  async (req: NextRequest, context: { params: Promise<{ id: string }> }) => {
    requireValidOrigin(req);
    const admin = await requireSuperAdminRole(extractBearerToken(req));
    const { id } = await context.params;
    if (!id || !id.trim()) {
      throw new BadRequestError("Refund ID is required.");
    }

    const body = await req.json();
    const parsed = reviewOrExecuteSchema.parse(body);

    if (parsed.action === "VERIFY_EXECUTION") {
      const result = await RefundService.executeApprovedRefund(
        id.trim(),
        admin.id
      );
      return apiSuccess(result);
    }

    if (!parsed.decision) {
      throw new BadRequestError(
        "decision (APPROVED or REJECTED) is required for REVIEW action."
      );
    }

    const result = await RefundService.reviewRefund(admin.id, id.trim(), {
      decision: parsed.decision,
      reviewNote: parsed.reviewNote,
      allowStartedEventOverride: parsed.allowStartedEventOverride,
    });
    return apiSuccess(result);
  }
);
