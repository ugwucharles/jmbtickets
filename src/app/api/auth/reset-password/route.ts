import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { resetPasswordSchema } from "@/lib/validations/auth.schema";
import { hashPassword } from "@/lib/auth/password";
import { hashToken } from "@/lib/auth/token";
import { revokeAllUserSessions, createSession } from "@/lib/auth/session";
import { rateLimitAuth } from "@/lib/auth/rate-limiter";
import { requireValidOrigin } from "@/lib/auth/csrf";
import { getClientIp } from "@/lib/auth/client-ip";
import { apiSuccess, apiError } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";
import { BadRequestError } from "@/lib/api/api-error";

export const POST = withErrorHandler(async (req: NextRequest) => {
  // Enforce CSRF Origin validation
  requireValidOrigin(req);

  const ip = getClientIp(req);

  // Rate limiting: 5 attempts per 15 minutes per IP
  const rateLimit = await rateLimitAuth("reset-password", ip);
  if (!rateLimit.success) {
    const res = apiError(
      `Too many password reset attempts. Please try again in ${rateLimit.resetInSeconds} seconds.`,
      429,
      "RATE_LIMIT_EXCEEDED",
      { retryAfter: rateLimit.resetInSeconds }
    );
    res.headers.set("Retry-After", String(rateLimit.resetInSeconds));
    return res;
  }

  const body = await req.json();
  const validated = resetPasswordSchema.parse(body);

  const tokenHash = hashToken(validated.token);

  const resetTokenRecord = await prisma.passwordResetToken.findUnique({
    where: { tokenHash },
    include: { user: true },
  });

  if (!resetTokenRecord || !resetTokenRecord.user.isActive) {
    throw new BadRequestError("Invalid or expired password reset link.");
  }

  if (resetTokenRecord.usedAt !== null) {
    throw new BadRequestError("This password reset link has already been used.");
  }

  const now = new Date();
  if (resetTokenRecord.expiresAt <= now) {
    throw new BadRequestError("This password reset link has expired. Please request a new one.");
  }

  const newPasswordHash = await hashPassword(validated.password);

  // Atomically consume reset token and update password
  await prisma.$transaction(async (tx) => {
    const consumed = await tx.passwordResetToken.updateMany({
      where: {
        id: resetTokenRecord.id,
        usedAt: null,
        expiresAt: { gt: now },
      },
      data: { usedAt: now },
    });

    if (consumed.count !== 1) {
      throw new BadRequestError("Password reset token was already used or expired concurrently.");
    }

    await tx.user.update({
      where: { id: resetTokenRecord.userId },
      data: { passwordHash: newPasswordHash },
    });
  });

  // Invalidate all previous active sessions (revocation)
  await revokeAllUserSessions(resetTokenRecord.userId);

  // Auto-login with a fresh new session
  const userAgent = req.headers.get("user-agent") || undefined;
  await createSession(resetTokenRecord.userId, { ipAddress: ip, userAgent });

  return apiSuccess({
    message: "Password reset successful. All previous sessions have been logged out.",
  });
});
