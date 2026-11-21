import { NextRequest } from "next/server";
import { requireAuth } from "@/lib/auth/authorization";
import { requireValidOrigin } from "@/lib/auth/csrf";
import { getClientIp } from "@/lib/auth/client-ip";
import { rateLimitAuth } from "@/lib/auth/rate-limiter";
import { verifyPaymentSchema } from "@/lib/validations/payment.schema";
import { PaymentService } from "@/lib/payments/payment-service";
import { apiError, apiSuccess } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";
import { UnauthorizedError } from "@/lib/api/api-error";

export const dynamic = "force-dynamic";

function extractBearerToken(req: NextRequest): string | undefined {
  const authHeader = req.headers.get("authorization");
  return authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : undefined;
}

/**
 * POST /api/payments/verify
 * Authoritative server-side transaction verification against Paystack.
 * Requires either valid session authentication (cookie or Bearer token) OR
 * a valid guestAccessToken matching the booking. Never authorizes by payment reference alone.
 */
export const POST = withErrorHandler(async (req: NextRequest) => {
  requireValidOrigin(req);

  const token = extractBearerToken(req);
  let user: Awaited<ReturnType<typeof requireAuth>> | null = null;
  try {
    // Supports both Bearer token and HttpOnly session cookie
    user = await requireAuth(token);
  } catch {
    // Unauthenticated caller — must provide a valid guestAccessToken
  }

  const body = await req.json();
  const validated = verifyPaymentSchema.parse(body);

  const guestAccessToken =
    validated.guestAccessToken?.trim() ||
    req.headers.get("x-guest-token")?.trim() ||
    undefined;

  if (!user && !guestAccessToken) {
    throw new UnauthorizedError(
      "Authentication or a valid guest access token is required to verify payment."
    );
  }

  const ip = getClientIp(req);
  const rateLimitKey = user
    ? `${ip}:${user.id}`
    : `${ip}:guest-verify`;

  const rateLimit = await rateLimitAuth("payment-verify", rateLimitKey);
  if (!rateLimit.success) {
    const res = apiError(
      `Too many verification requests. Please try again in ${rateLimit.resetInSeconds} seconds.`,
      429,
      "RATE_LIMIT_EXCEEDED",
      { retryAfter: rateLimit.resetInSeconds }
    );
    res.headers.set("Retry-After", String(rateLimit.resetInSeconds));
    return res;
  }

  const result = await PaymentService.verifyAndProcessPayment(
    validated.reference,
    {
      actor: user || undefined,
      guestAccessToken,
      requireOwnership: true,
      providerOverride: validated.provider,
      providerTransactionId: validated.transactionId,
    }
  );

  return apiSuccess(result);
});
