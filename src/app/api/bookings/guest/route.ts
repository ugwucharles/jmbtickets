import { NextRequest } from "next/server";
import { BookingService } from "@/lib/bookings/booking-service";
import { apiSuccess } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";
import { BadRequestError } from "@/lib/api/api-error";

export const dynamic = "force-dynamic";

/**
 * GET /api/bookings/guest?token=<guestAccessToken>
 * Retrieves full booking details and individual signed tickets for a guest order.
 * Strictly verified by the unguessable 64-character token; zero IDOR risk.
 */
export const GET = withErrorHandler(async (req: NextRequest) => {
  const token =
    req.nextUrl.searchParams.get("token") || req.headers.get("x-guest-token");

  if (!token || !token.trim()) {
    throw new BadRequestError("Guest access token is required.");
  }

  const booking = await BookingService.getBookingByGuestAccessToken(token.trim());
  return apiSuccess(booking);
});
