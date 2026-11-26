import { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth/session";
import { generateRandomToken, hashToken } from "@/lib/auth/token";
import { emailService } from "@/lib/email/email-service";
import { requireValidOrigin } from "@/lib/auth/csrf";
import { getClientIp } from "@/lib/auth/client-ip";
import { rateLimitAuth } from "@/lib/auth/rate-limiter";
import { apiError, apiSuccess } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";
import { BadRequestError } from "@/lib/api/api-error";

export const dynamic = "force-dynamic";

const EMAIL_VERIFICATION_TTL_MINUTES = 10;
const EMAIL_VERIFICATION_TTL_MS = EMAIL_VERIFICATION_TTL_MINUTES * 60 * 1000;

const resendSchema = z.object({
  email: z.string().email("Please enter a valid email address.").optional(),
});

function extractBearerToken(req: NextRequest): string | undefined {
  const authHeader = req.headers.get("authorization");
  return authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : undefined;
}

/**
 * POST /api/auth/resend-verification
 * Generates a fresh 10-minute single-use email verification token (invalidating older unused ones)
 * and sends a new verification email.
 *
 * Supports:
 * - Authenticated signed-in user (no email required in body)
 * - Unauthenticated caller providing `{ email }` (uses non-enumerating response)
 */
export const POST = withErrorHandler(async (req: NextRequest) => {
  requireValidOrigin(req);

  const ip = getClientIp(req);
  const sessionCtx = await getSession(extractBearerToken(req));

  let bodyEmail: string | undefined;
  try {
    const rawBody = await req.json();
    const parsed = resendSchema.parse(rawBody ?? {});
    bodyEmail = parsed.email?.trim().toLowerCase();
  } catch (err) {
    // Allow empty body when authenticated
    if (!sessionCtx) {
      if (err instanceof z.ZodError) throw err;
      throw new BadRequestError("Please enter your email address.");
    }
  }

  const targetEmail = sessionCtx?.user.email?.toLowerCase() || bodyEmail;
  if (!targetEmail) {
    throw new BadRequestError("Email address is required.");
  }

  // Rate limit per IP + target email (3 resends per 10 minutes)
  const rateLimit = await rateLimitAuth(
    "resend-verification",
    `${ip}:${targetEmail}`
  );
  if (!rateLimit.success) {
    const res = apiError(
      `Too many verification email requests. Please try again in ${rateLimit.resetInSeconds} seconds.`,
      429,
      "RATE_LIMIT_EXCEEDED",
      { retryAfter: rateLimit.resetInSeconds }
    );
    res.headers.set("Retry-After", String(rateLimit.resetInSeconds));
    return res;
  }

  const user = await prisma.user.findUnique({
    where: { email: targetEmail },
    select: {
      id: true,
      email: true,
      firstName: true,
      lastName: true,
      role: true,
      isActive: true,
      emailVerified: true,
      organizerProfile: {
        select: {
          id: true,
          isVerified: true,
        },
      },
    },
  });

  const needsOrganizerVerification = Boolean(
    user?.role === "ORGANIZER" &&
      user.organizerProfile &&
      !user.organizerProfile.isVerified
  );
  const isFullyVerified = Boolean(user?.emailVerified) && !needsOrganizerVerification;

  // If authenticated and already fully verified, inform user cleanly
  if (sessionCtx && user && isFullyVerified) {
    return apiSuccess({
      alreadyVerified: true,
      message: "Your account is already verified.",
    });
  }

  // Non-enumerating response when unauthenticated and account does not exist / is inactive / already verified
  if (!user || !user.isActive || isFullyVerified) {
    return apiSuccess({
      sent: true,
      expiresInMinutes: EMAIL_VERIFICATION_TTL_MINUTES,
      message:
        "If an unverified account exists for that email address, we have sent a new verification email. The link expires in 10 minutes.",
    });
  }

  const now = new Date();
  const rawToken = generateRandomToken();
  const tokenHash = hashToken(rawToken);
  const expiresAt = new Date(now.getTime() + EMAIL_VERIFICATION_TTL_MS);

  await prisma.$transaction(async (tx) => {
    // Invalidate any previously issued unused verification tokens for this user
    await tx.emailVerificationToken.updateMany({
      where: {
        userId: user.id,
        usedAt: null,
      },
      data: {
        usedAt: now,
      },
    });

    await tx.emailVerificationToken.create({
      data: {
        userId: user.id,
        email: user.email,
        tokenHash,
        expiresAt,
      },
    });
  });

  await emailService.sendVerificationEmail(
    user.email,
    rawToken,
    `${user.firstName} ${user.lastName}`.trim()
  );

  return apiSuccess({
    sent: true,
    expiresInMinutes: EMAIL_VERIFICATION_TTL_MINUTES,
    message:
      "We have sent a new verification email to your inbox. The link expires in 10 minutes.",
  });
});
