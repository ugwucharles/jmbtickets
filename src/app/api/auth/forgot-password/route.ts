import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { forgotPasswordSchema } from "@/lib/validations/auth.schema";
import { generateRandomToken, hashToken } from "@/lib/auth/token";
import { emailService } from "@/lib/email/email-service";
import { rateLimitAuth } from "@/lib/auth/rate-limiter";
import { requireValidOrigin } from "@/lib/auth/csrf";
import { getClientIp } from "@/lib/auth/client-ip";
import { apiSuccess, apiError } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";

export const POST = withErrorHandler(async (req: NextRequest) => {
  // Enforce CSRF Origin validation
  requireValidOrigin(req);

  const body = await req.json();
  const validated = forgotPasswordSchema.parse(body);

  const ip = getClientIp(req);
  const normalizedEmail = validated.email.trim().toLowerCase();

  // Rate limiting: 3 requests per 15 minutes per IP
  const ipRateLimit = await rateLimitAuth("forgot-password", `ip:${ip}`);
  if (!ipRateLimit.success) {
    const res = apiError(
      `Too many password reset requests. Please try again in ${ipRateLimit.resetInSeconds} seconds.`,
      429,
      "RATE_LIMIT_EXCEEDED",
      { retryAfter: ipRateLimit.resetInSeconds }
    );
    res.headers.set("Retry-After", String(ipRateLimit.resetInSeconds));
    return res;
  }

  // Rate limiting: 3 requests per 15 minutes per Email
  const emailRateLimit = await rateLimitAuth("forgot-password", `email:${normalizedEmail}`);
  if (!emailRateLimit.success) {
    const res = apiError(
      `Too many password reset requests for this account. Please try again in ${emailRateLimit.resetInSeconds} seconds.`,
      429,
      "RATE_LIMIT_EXCEEDED",
      { retryAfter: emailRateLimit.resetInSeconds }
    );
    res.headers.set("Retry-After", String(emailRateLimit.resetInSeconds));
    return res;
  }

  const user = await prisma.user.findUnique({
    where: { email: normalizedEmail },
  });

  if (user && user.isActive) {
    // Invalidate any previously issued unused tokens for this user
    await prisma.passwordResetToken.updateMany({
      where: { userId: user.id, usedAt: null },
      data: { usedAt: new Date() },
    });

    const rawToken = generateRandomToken();
    const tokenHash = hashToken(rawToken);
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000); // 1 hour expiration

    await prisma.passwordResetToken.create({
      data: {
        userId: user.id,
        tokenHash,
        expiresAt,
      },
    });

    await emailService.sendPasswordResetEmail(
      user.email,
      rawToken,
      `${user.firstName} ${user.lastName}`
    );
  }

  // Anti-enumeration guarantee: Return the exact same message whether email exists or not
  return apiSuccess({
    message: "If an account exists with that email address, a password reset link has been sent.",
  });
});
