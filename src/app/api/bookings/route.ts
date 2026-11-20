import { NextRequest } from "next/server";
import { requirePermission } from "@/lib/auth/authorization";
import { requireValidOrigin } from "@/lib/auth/csrf";
import { getClientIp } from "@/lib/auth/client-ip";
import { rateLimitAuth } from "@/lib/auth/rate-limiter";
import { createBookingSchema } from "@/lib/validations/booking.schema";
import { BookingService } from "@/lib/bookings/booking-service";
import { apiError, apiSuccess } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";

export const dynamic = "force-dynamic";

function extractBearerToken(req: NextRequest): string | undefined {
  const authHeader = req.headers.get("authorization");
  return authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : undefined;
}

/**
 * GET /api/bookings
 * Lists bookings belonging exclusively to the authenticated user (requires bookings:view_own).
 */
export const GET = withErrorHandler(async (req: NextRequest) => {
  const user = await requirePermission("bookings:view_own", extractBearerToken(req));
  const bookings = await BookingService.getCustomerBookings(user.id);
  return apiSuccess(bookings);
});

/**
 * POST /api/bookings
 * Creates a PENDING booking with authoritative server-side pricing and atomic inventory reservation.
 * Strictly enforces bookings:create permission (CUSTOMER, ADMIN, SUPER_ADMIN).
 */
export const POST = withErrorHandler(async (req: NextRequest) => {
  requireValidOrigin(req);

  const user = await requirePermission("bookings:create", extractBearerToken(req));
  const ip = getClientIp(req);

  const rateLimit = await rateLimitAuth("booking-create", `${ip}:${user.id}`);
  if (!rateLimit.success) {
    const res = apiError(
      `Too many booking attempts. Please try again in ${rateLimit.resetInSeconds} seconds.`,
      429,
      "RATE_LIMIT_EXCEEDED",
      { retryAfter: rateLimit.resetInSeconds }
    );
    res.headers.set("Retry-After", String(rateLimit.resetInSeconds));
    return res;
  }

  const body = await req.json();
  const validated = createBookingSchema.parse(body);

  const booking = await BookingService.createBooking(user.id, validated);
  return apiSuccess(booking, undefined, 201);
});
