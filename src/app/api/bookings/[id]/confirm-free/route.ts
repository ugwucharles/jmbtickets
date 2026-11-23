import { NextRequest } from "next/server";
import { requirePermission } from "@/lib/auth/authorization";
import { requireValidOrigin } from "@/lib/auth/csrf";
import { PaymentService } from "@/lib/payments/payment-service";
import { apiSuccess } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";
import { BadRequestError } from "@/lib/api/api-error";
import { assertTicketSalesOpen } from "@/config/sales-pause";

export const dynamic = "force-dynamic";

function extractBearerToken(req: NextRequest): string | undefined {
  const authHeader = req.headers.get("authorization");
  return authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : undefined;
}

/**
 * POST /api/bookings/[id]/confirm-free
 * Confirms a zero-amount (Free Admission) booking and issues IndividualTicket records.
 */
export const POST = withErrorHandler(
  async (req: NextRequest, context: { params: Promise<{ id: string }> }) => {
    requireValidOrigin(req);
    assertTicketSalesOpen();

    const { id } = await context.params;
    if (!id || !id.trim()) {
      throw new BadRequestError("Booking ID is required.");
    }

    const guestToken =
      req.nextUrl.searchParams.get("token") || req.headers.get("x-guest-token");

    if (guestToken) {
      const result = await PaymentService.confirmFreeBooking(id.trim(), {
        guestAccessToken: guestToken,
      });
      return apiSuccess(result);
    }

    const user = await requirePermission("bookings:create", extractBearerToken(req));
    const result = await PaymentService.confirmFreeBooking(id.trim(), {
      userId: user.id,
    });
    return apiSuccess(result);
  }
);
