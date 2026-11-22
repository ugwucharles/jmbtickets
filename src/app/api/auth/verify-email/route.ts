import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { hashToken } from "@/lib/auth/token";
import { verifyEmailSchema } from "@/lib/validations/auth.schema";
import { requireValidOrigin } from "@/lib/auth/csrf";
import { getClientIp } from "@/lib/auth/client-ip";
import { rateLimitAuth } from "@/lib/auth/rate-limiter";
import { apiError, apiSuccess } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";
import { BadRequestError } from "@/lib/api/api-error";

/**
 * GET /api/auth/verify-email
 * SafeLinks / Link-Scanner protection: Strictly READ-ONLY.
 * Inspects token validity without consuming or mutating the database.
 */
export const GET = withErrorHandler(async (req: NextRequest) => {
  const ip = getClientIp(req);
  const rateLimit = await rateLimitAuth("verify-email", ip);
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

  const token = req.nextUrl.searchParams.get("token");

  if (!token) {
    throw new BadRequestError("Verification token is required.");
  }

  const tokenHash = hashToken(token);

  const verificationRecord = await prisma.emailVerificationToken.findUnique({
    where: { tokenHash },
  });

  if (!verificationRecord) {
    throw new BadRequestError("Invalid or expired verification link.");
  }

  if (verificationRecord.usedAt !== null) {
    throw new BadRequestError("This verification link has already been used.");
  }

  if (verificationRecord.expiresAt <= new Date()) {
    throw new BadRequestError("This verification link has expired.");
  }

  return apiSuccess({
    valid: true,
    email: verificationRecord.email,
    message: "Verification token is valid. Please click the button to verify your email address.",
  });
});

/**
 * POST /api/auth/verify-email
 * Consumes the token upon explicit user action with atomic conditional update.
 */
export const POST = withErrorHandler(async (req: NextRequest) => {
  // Enforce CSRF Origin validation
  requireValidOrigin(req);

  const ip = getClientIp(req);
  const rateLimit = await rateLimitAuth("verify-email", ip);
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
  const validated = verifyEmailSchema.parse(body);

  const tokenHash = hashToken(validated.token);

  const verificationRecord = await prisma.emailVerificationToken.findUnique({
    where: { tokenHash },
  });

  if (!verificationRecord) {
    throw new BadRequestError("Invalid or expired verification link.");
  }

  if (verificationRecord.usedAt !== null) {
    throw new BadRequestError("This verification link has already been used.");
  }

  if (verificationRecord.expiresAt <= new Date()) {
    throw new BadRequestError("This verification link has expired.");
  }

  const now = new Date();

  // Atomically mark token as used with strict conditional concurrency check
  const result = await prisma.$transaction(async (tx) => {
    const updated = await tx.emailVerificationToken.updateMany({
      where: {
        id: verificationRecord.id,
        usedAt: null,
        expiresAt: { gt: now },
      },
      data: {
        usedAt: now,
      },
    });

    if (updated.count !== 1) {
      throw new BadRequestError("Verification token was already used or expired concurrently.");
    }

    const updatedUser = await tx.user.update({
      where: { id: verificationRecord.userId },
      data: { emailVerified: now },
      select: {
        id: true,
        email: true,
      },
    });

    // Approved business rule: organizer verification is email verification.
    // Atomically mark any associated OrganizerProfile as verified alongside User.emailVerified.
    if (tx.organizerProfile?.updateMany) {
      await tx.organizerProfile.updateMany({
        where: { userId: verificationRecord.userId },
        data: { isVerified: true },
      });
    }

    return updatedUser;
  });

  return apiSuccess({
    message: "Email address verified successfully.",
    email: result.email,
  });
});
