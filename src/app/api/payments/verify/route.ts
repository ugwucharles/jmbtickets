import { NextRequest } from "next/server";
import { requireAuth } from "@/lib/auth/authorization";
import { requireValidOrigin } from "@/lib/auth/csrf";
import { getClientIp } from "@/lib/auth/client-ip";
import { rateLimitAuth } from "@/lib/auth/rate-limiter";
import { verifyPaymentSchema } from "@/lib/validations/payment.schema";
import { PaymentService } from "@/lib/payments/payment-service";
import { apiError, apiSuccess } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";

export const dynamic = "force-dynamic";

function extractBearerToken(req: NextRequest): string | undefined {
  const authHeader = req.headers.get("authorization");
  return authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : undefined;
}

/**
 * POST /api/payments/verify
 * Authoritative server-side transaction verification against Paystack or Flutterwave.
 * Browser redirect parameters are never trusted without direct provider verification.
 */
export const POST = withErrorHandler(async (req: NextRequest) => {
  requireValidOrigin(req);

  const user = await requireAuth(extractBearerToken(req));
  const ip = getClientIp(req);

  const rateLimit = await rateLimitAuth("payment-verify", `${ip}:${user.id}`);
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

  const body = await req.json();
  const validated = verifyPaymentSchema.parse(body);

  const result = await PaymentService.verifyAndProcessPayment(
    validated.reference,
    {
      actor: user,
      providerOverride: validated.provider,
      providerTransactionId: validated.transactionId,
    }
  );

  return apiSuccess(result);
});
