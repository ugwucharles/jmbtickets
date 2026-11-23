import { NextRequest } from "next/server";
import { requireAuth } from "@/lib/auth/authorization";
import { requireValidOrigin } from "@/lib/auth/csrf";
import {
  checkAuthRateLimit,
  rateLimitAuth,
  releaseAuthRateLimit,
} from "@/lib/auth/rate-limiter";
import { apiError, apiSuccess } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";
import { BadRequestError, ForbiddenError, NotFoundError } from "@/lib/api/api-error";
import { prisma } from "@/lib/prisma";
import { scannerVerifySchema } from "@/lib/validations/ticket.schema";
import { TicketScanService } from "@/lib/tickets/ticket-scan-service";

export const dynamic = "force-dynamic";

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
  requireValidOrigin(req);

  const user = await requireAuth(extractBearerToken(req));
  if (user.role === "ORGANIZER") {
    const orgProfile = await prisma.organizerProfile.findUnique({
      where: { userId: user.id },
      select: { qrAccessStatus: true },
    });
    if (!orgProfile || orgProfile.qrAccessStatus !== "APPROVED") {
      throw new ForbiddenError(
        "QR scanner privileges require administrator approval.",
        "QR_ACCESS_NOT_APPROVED"
      );
    }
  }
  const body = await req.json();
  const validated = scannerVerifySchema.parse(body);

  // 1. General scan rate limit per authenticated scanner (120 scans / minute)
  const generalLimit = await rateLimitAuth("scanner-scan", user.id);
  if (!generalLimit.success) {
    const res = apiError(
      `Scanner rate limit exceeded. Please try again in ${generalLimit.resetInSeconds} seconds.`,
      429,
      "RATE_LIMIT_EXCEEDED",
      { retryAfter: generalLimit.resetInSeconds }
    );
    res.headers.set("Retry-After", String(generalLimit.resetInSeconds));
    return res;
  }

  const isManualLookup = !validated.qrPayload;

  // 2. Stricter failed/invalid lookup guard (15 invalid/not-found lookups / 5 min per scanner).
  // For manual ticketNumber lookups, atomically reserve a slot UPFRONT so concurrent
  // enumeration bursts cannot bypass the 15-lookup cap (TOCTOU defense); release the slot
  // on valid check-ins or non-lookup errors (e.g., duplicate 409 / unauthorized 403).
  // For signed QR scans, pre-check only so simultaneous legitimate QR check-ins are never
  // constrained by the 15-slot manual-lookup budget.
  const failedLookupLimit = isManualLookup
    ? await rateLimitAuth("scanner-failed-lookup", user.id)
    : await checkAuthRateLimit("scanner-failed-lookup", user.id);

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
    return apiSuccess(result);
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
