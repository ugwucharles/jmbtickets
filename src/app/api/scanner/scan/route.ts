import { NextRequest } from "next/server";
import { getFastScannerActor } from "@/lib/auth/session";
import { requireValidOrigin } from "@/lib/auth/csrf";
import {
  checkAuthRateLimit,
  rateLimitAuth,
  releaseAuthRateLimit,
} from "@/lib/auth/rate-limiter";
import { apiError, apiSuccess } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";
import {
  BadRequestError,
  NotFoundError,
  UnauthorizedError,
} from "@/lib/api/api-error";
import { scannerVerifySchema } from "@/lib/validations/ticket.schema";
import { TicketScanService } from "@/lib/tickets/ticket-scan-service";

export const dynamic = "force-dynamic";
export const preferredRegion = "fra1";

function extractBearerToken(req: NextRequest): string | undefined {
  const authHeader = req.headers.get("authorization");
  return authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : undefined;
}

/**
 * POST /api/scanner/scan
 * Protected server-side ticket verification and atomic check-in endpoint.
 * Never trusts client-decoded ticket status; verifies Ed25519 signature against
 * the trusted public key registry, enforces event ownership / staff assignment,
 * and atomically transitions VALID -> USED with row locking.
 */
export const POST = withErrorHandler(async (req: NextRequest) => {
  const t0 = performance.now();
  requireValidOrigin(req);

  const [user, body] = await Promise.all([
    getFastScannerActor(extractBearerToken(req)),
    req.json(),
  ]);
  const tAuth = performance.now();

  if (!user) {
    throw new UnauthorizedError("Authentication required. Please sign in.");
  }

  const validated = scannerVerifySchema.parse(body);
  const isManualLookup = !validated.qrPayload;

  // Run both rate-limit checks in parallel (1 round-trip instead of 2):
  // 1. General scan rate limit per authenticated scanner (120 scans / minute)
  // 2. Stricter failed/invalid lookup guard (15 invalid/not-found lookups / 5 min per scanner)
  const [generalLimit, failedLookupLimit] = await Promise.all([
    rateLimitAuth("scanner-scan", user.id),
    isManualLookup
      ? rateLimitAuth("scanner-failed-lookup", user.id)
      : checkAuthRateLimit("scanner-failed-lookup", user.id),
  ]);
  const tRl = performance.now();

  if (!generalLimit.success) {
    if (isManualLookup && failedLookupLimit.success) {
      await releaseAuthRateLimit("scanner-failed-lookup", user.id);
    }
    const res = apiError(
      `Scanner rate limit exceeded. Please try again in ${generalLimit.resetInSeconds} seconds.`,
      429,
      "RATE_LIMIT_EXCEEDED",
      { retryAfter: generalLimit.resetInSeconds }
    );
    res.headers.set("Retry-After", String(generalLimit.resetInSeconds));
    return res;
  }

  if (!failedLookupLimit.success) {
    const res = apiError(
      `Too many invalid ticket lookup attempts. Please try again in ${failedLookupLimit.resetInSeconds} seconds.`,
      429,
      "RATE_LIMIT_EXCEEDED",
      { retryAfter: failedLookupLimit.resetInSeconds }
    );
    res.headers.set("Retry-After", String(failedLookupLimit.resetInSeconds));
    return res;
  }

  try {
    const result = await TicketScanService.verifyAndCheckInTicket(user, validated);
    if (isManualLookup) {
      await releaseAuthRateLimit("scanner-failed-lookup", user.id);
    }
    const tDone = performance.now();
    const res = apiSuccess(result);
    res.headers.set(
      "Server-Timing",
      `auth;dur=${Math.round(tAuth - t0)}, rl;dur=${Math.round(
        tRl - tAuth
      )}, check;dur=${Math.round(tDone - tRl)}, total;dur=${Math.round(
        tDone - t0
      )}`
    );
    return res;
  } catch (error) {
    const isLookupFailure =
      error instanceof NotFoundError || error instanceof BadRequestError;

    if (isManualLookup && !isLookupFailure) {
      // Release upfront reservation for non-lookup errors (e.g., duplicate 409, forbidden 403)
      await releaseAuthRateLimit("scanner-failed-lookup", user.id);
    } else if (!isManualLookup && isLookupFailure) {
      // Signed QR scan failed validation/lookup -> charge failed-lookup bucket
      await rateLimitAuth("scanner-failed-lookup", user.id);
    }
    throw error;
  }
});
