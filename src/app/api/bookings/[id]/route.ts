import { NextRequest } from "next/server";
import { requireAuth } from "@/lib/auth/authorization";
import { requireValidOrigin } from "@/lib/auth/csrf";
import { BookingService } from "@/lib/bookings/booking-service";
import { apiSuccess } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";
import { BadRequestError } from "@/lib/api/api-error";

export const dynamic = "force-dynamic";

function extractBearerToken(req: NextRequest): string | undefined {
  const authHeader = req.headers.get("authorization");
  return authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : undefined;
}

/**
 * GET /api/bookings/[id]
 * Retrieves booking details, payment status, and issued QR tickets with strict IDOR protection.
 */
export const GET = withErrorHandler(
  async (req: NextRequest, context: { params: Promise<{ id: string }> }) => {
    const { id } = await context.params;
    if (!id || !id.trim()) {
      throw new BadRequestError("Booking ID is required.");
    }

    const user = await requireAuth(extractBearerToken(req));
    const booking = await BookingService.getBookingByIdForActor(id.trim(), user);
    return apiSuccess(booking);
  }
);

/**
 * DELETE /api/bookings/[id]
 * Cancels an unpaid PENDING booking and releases reserved inventory.
 */
export const DELETE = withErrorHandler(
  async (req: NextRequest, context: { params: Promise<{ id: string }> }) => {
    requireValidOrigin(req);

    const { id } = await context.params;
    if (!id || !id.trim()) {
      throw new BadRequestError("Booking ID is required.");
    }

    const user = await requireAuth(extractBearerToken(req));
    const result = await BookingService.cancelPendingBooking(id.trim(), user.id);
    return apiSuccess(result);
  }
);
