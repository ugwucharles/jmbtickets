import { NextRequest } from "next/server";
import { requirePermission } from "@/lib/auth/authorization";
import { getTrustedAppBaseUrl, requireValidOrigin } from "@/lib/auth/csrf";
import { getClientIp } from "@/lib/auth/client-ip";
import { rateLimitAuth } from "@/lib/auth/rate-limiter";
import { initializePaymentSchema } from "@/lib/validations/payment.schema";
import { PaymentService } from "@/lib/payments/payment-service";
import { apiError, apiSuccess } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";

export const dynamic = "force-dynamic";

function extractBearerToken(req: NextRequest): string | undefined {
  const authHeader = req.headers.get("authorization");
  return authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : undefined;
}

/**
 * POST /api/payments/initialize
 * Initializes a Paystack or Flutterwave checkout session using server-computed booking totals.
 */
export const POST = withErrorHandler(async (req: NextRequest) => {
  requireValidOrigin(req);

  const user = await requirePermission("bookings:create", extractBearerToken(req));
  const ip = getClientIp(req);

  const rateLimit = await rateLimitAuth("payment-init", `${ip}:${user.id}`);
  if (!rateLimit.success) {
    const res = apiError(
      `Too many payment initialization attempts. Please try again in ${rateLimit.resetInSeconds} seconds.`,
      429,
      "RATE_LIMIT_EXCEEDED",
      { retryAfter: rateLimit.resetInSeconds }
    );
    res.headers.set("Retry-After", String(rateLimit.resetInSeconds));
    return res;
  }

  const body = await req.json();
  const validated = initializePaymentSchema.parse(body);

  // Derive callback base URL strictly from trusted server-side configuration (never request Host/Origin)
  const appBaseUrl = getTrustedAppBaseUrl();

  const result = await PaymentService.initializePayment(
    user.id,
    validated,
    appBaseUrl
  );

  return apiSuccess(result);
});
