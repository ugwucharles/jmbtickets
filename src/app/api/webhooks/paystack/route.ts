import { NextRequest } from "next/server";
import { PaymentService } from "@/lib/payments/payment-service";
import { apiSuccess } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";

export const dynamic = "force-dynamic";

/**
 * POST /api/webhooks/paystack
 * Paystack server-to-server webhook endpoint.
 * Validates `x-paystack-signature` (HMAC-SHA512), enforces durable idempotency,
 * and verifies transaction status & amounts directly against Paystack API.
 */
export const POST = withErrorHandler(async (req: NextRequest) => {
  const rawBody = await req.text();
  const result = await PaymentService.processWebhook(
    "PAYSTACK",
    rawBody,
    req.headers
  );
  return apiSuccess(result);
});
