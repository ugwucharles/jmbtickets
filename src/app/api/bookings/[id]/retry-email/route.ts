import { NextRequest } from "next/server";
import { UserRole } from "@prisma/client";
import { requireAuth } from "@/lib/auth/authorization";
import { requireValidOrigin } from "@/lib/auth/csrf";
import { rateLimitAuth } from "@/lib/auth/rate-limiter";
import { BookingService } from "@/lib/bookings/booking-service";
import { retryBookingTicketEmail } from "@/lib/email/email-service";
import { apiError, apiSuccess } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";
import { BadRequestError, ForbiddenError } from "@/lib/api/api-error";

export const dynamic = "force-dynamic";

function extractBearerToken(req: NextRequest): string | undefined {
  const authHeader = req.headers.get("authorization");
  return authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : undefined;
}

/**
 * POST /api/bookings/[id]/retry-email
 * Retries sending a failed/pending ticket confirmation email via the durable EmailOutbox.
 */
export const POST = withErrorHandler(
  async (req: NextRequest, context: { params: Promise<{ id: string }> }) => {
    requireValidOrigin(req);

    const { id } = await context.params;
    if (!id || !id.trim()) {
      throw new BadRequestError("Booking ID is required.");
    }

    const user = await requireAuth(extractBearerToken(req));

    // 1. Per-user overall cap so changing booking IDs cannot bypass rate limiting
    const userLimit = await rateLimitAuth("retry-email-user", user.id);
    if (!userLimit.success) {
      const res = apiError(
        `Too many email retry requests. Please try again in ${userLimit.resetInSeconds} seconds.`,
        429,
        "RATE_LIMIT_EXCEEDED",
        { retryAfter: userLimit.resetInSeconds }
      );
      res.headers.set("Retry-After", String(userLimit.resetInSeconds));
      return res;
    }

    const booking = await BookingService.getBookingByIdForActor(id.trim(), user);

    const isAdmin =
      user.role === UserRole.ADMIN || user.role === UserRole.SUPER_ADMIN;
    if (!isAdmin && booking.userId !== user.id) {
      throw new ForbiddenError("Only the booking owner or admin can retry email delivery.");
    }

    // 2. Per-user + per-booking retry rate limit
    const bookingLimit = await rateLimitAuth(
      "retry-email-booking",
      `${user.id}:${booking.id}`
    );
    if (!bookingLimit.success) {
      const res = apiError(
        `Too many email retry attempts for this booking. Please try again in ${bookingLimit.resetInSeconds} seconds.`,
        429,
        "RATE_LIMIT_EXCEEDED",
        { retryAfter: bookingLimit.resetInSeconds }
      );
      res.headers.set("Retry-After", String(bookingLimit.resetInSeconds));
      return res;
    }

    const result = await retryBookingTicketEmail(booking.id);
    return apiSuccess(result);
  }
);
