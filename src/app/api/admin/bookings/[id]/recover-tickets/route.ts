import { NextRequest } from "next/server";
import { UserRole } from "@prisma/client";
import { z } from "zod";
import { requireRole } from "@/lib/auth/authorization";
import { requireValidOrigin } from "@/lib/auth/csrf";
import { PaymentService } from "@/lib/payments/payment-service";
import { revalidateStorefrontPaths } from "@/lib/cache/revalidate-storefront";
import { apiSuccess } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";
import { BadRequestError } from "@/lib/api/api-error";

export const dynamic = "force-dynamic";

const recoverBodySchema = z
  .object({
    manualPaystackReference: z
      .string()
      .trim()
      .min(5, "Paystack reference must be at least 5 characters.")
      .max(120, "Paystack reference is too long.")
      .regex(/^[A-Za-z0-9_-]+$/, "Invalid Paystack reference format.")
      .optional(),
    reactivateCancelled: z.boolean().optional(),
    forceResendEmail: z.boolean().optional(),
  })
  .optional();

function extractBearerToken(req: NextRequest): string | undefined {
  const authHeader = req.headers.get("authorization");
  return authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : undefined;
}

/**
 * POST /api/admin/bookings/[id]/recover-tickets
 * Admin/Super-Admin recovery endpoint for paid bookings whose ticket generation failed,
 * whose payment arrived after the reservation expired/cancelled (`requiresManualReview`),
 * or legacy confirmed bookings whose Paystack reference is manually verified by an admin.
 */
export const POST = withErrorHandler(
  async (req: NextRequest, context: { params: Promise<{ id: string }> }) => {
    requireValidOrigin(req);

    const { id } = await context.params;
    if (!id || !id.trim()) {
      throw new BadRequestError("Booking ID is required.");
    }

    const admin = await requireRole(
      [UserRole.ADMIN, UserRole.SUPER_ADMIN],
      extractBearerToken(req)
    );

    const rawBody = await req.json().catch(() => ({}));
    const parsed = recoverBodySchema.parse(rawBody) ?? {};

    const result = await PaymentService.adminRecoverPaidBooking(
      id.trim(),
      admin.id,
      {
        manualPaystackReference: parsed.manualPaystackReference,
        reactivateCancelledTickets:
          Boolean(parsed.reactivateCancelled) ||
          Boolean(parsed.manualPaystackReference),
        forceResendEmail:
          Boolean(parsed.forceResendEmail) ||
          Boolean(parsed.manualPaystackReference),
      }
    );
    revalidateStorefrontPaths();
    return apiSuccess(result);
  }
);
