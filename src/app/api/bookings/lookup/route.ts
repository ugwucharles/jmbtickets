import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireValidOrigin } from "@/lib/auth/csrf";
import { getClientIp } from "@/lib/auth/client-ip";
import { rateLimitAuth } from "@/lib/auth/rate-limiter";
import { BookingService } from "@/lib/bookings/booking-service";
import { apiError } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";

export const dynamic = "force-dynamic";

const bookingLookupSchema = z
  .object({
    email: z.string().trim().toLowerCase().email("Valid email address is required"),
    bookingReference: z.string().trim().max(50).optional(),
  })
  .strict();

/**
 * POST /api/bookings/lookup
 * Secure guest booking reference & access link recovery.
 * Protects customer privacy: never enumerates orders or tokens to unverified callers.
 * All access tokens are delivered exclusively to the customer's email inbox.
 * Always returns a uniform generic success response regardless of reference or email existence.
 */
export const POST = withErrorHandler(async (req: NextRequest) => {
  requireValidOrigin(req);

  const ip = getClientIp(req);
  const rateLimit = await rateLimitAuth("booking-lookup", `${ip}:lookup`);
  if (!rateLimit.success) {
    const res = apiError(
      `Too many lookup attempts. Please try again in ${rateLimit.resetInSeconds} seconds.`,
      429,
      "RATE_LIMIT_EXCEEDED",
      { retryAfter: rateLimit.resetInSeconds }
    );
    res.headers.set("Retry-After", String(rateLimit.resetInSeconds));
    return res;
  }

  const body = await req.json();
  const validated = bookingLookupSchema.parse(body);

  // Dispatch recovery links to customer's email if any bookings match
  await BookingService.requestGuestBookingRecovery(
    validated.email,
    validated.bookingReference
  );

  const message =
    "If any tickets or bookings match that email address, an access link has been sent to your inbox.";

  return NextResponse.json({
    success: true,
    message,
    data: {
      message,
    },
  });
});
