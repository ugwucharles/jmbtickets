import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { registerSchema } from "@/lib/validations/auth.schema";
import { hashPassword } from "@/lib/auth/password";
import { createSession } from "@/lib/auth/session";
import { generateRandomToken, hashToken } from "@/lib/auth/token";
import { emailService } from "@/lib/email/email-service";
import { apiSuccess, apiError } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";
import { ConflictError } from "@/lib/api/api-error";
import { UserRole } from "@prisma/client";
import { requireValidOrigin } from "@/lib/auth/csrf";
import { getClientIp } from "@/lib/auth/client-ip";
import { rateLimitAuth } from "@/lib/auth/rate-limiter";

export const POST = withErrorHandler(async (req: NextRequest) => {
  // Enforce CSRF Origin validation
  requireValidOrigin(req);

  // Safe client IP extraction
  const ip = getClientIp(req);

  // Enforce rate limiting: 5 registrations per hour per IP
  const rateLimit = await rateLimitAuth("register", ip);
  if (!rateLimit.success) {
    const res = apiError(
      `Too many registration attempts. Please try again in ${rateLimit.resetInSeconds} seconds.`,
      429,
      "RATE_LIMIT_EXCEEDED",
      { retryAfter: rateLimit.resetInSeconds }
    );
    res.headers.set("Retry-After", String(rateLimit.resetInSeconds));
    return res;
  }

  const body = await req.json();
  const validated = registerSchema.parse(body);

  const normalizedEmail = validated.email.trim().toLowerCase();

  // Check for duplicate account
  const existingUser = await prisma.user.findUnique({
    where: { email: normalizedEmail },
  });

  if (existingUser) {
    throw new ConflictError("An account with this email address already exists.");
  }

  const passwordHash = await hashPassword(validated.password);

  // Force role to CUSTOMER regardless of any client input
  const user = await prisma.user.create({
    data: {
      email: normalizedEmail,
      firstName: validated.firstName.trim(),
      lastName: validated.lastName.trim(),
      phone: validated.phone?.trim() || null,
      passwordHash,
      role: UserRole.CUSTOMER,
    },
    select: {
      id: true,
      email: true,
      firstName: true,
      lastName: true,
      phone: true,
      role: true,
      emailVerified: true,
      createdAt: true,
    },
  });

  // Generate single-use email verification token
  const rawVerificationToken = generateRandomToken();
  const tokenHash = hashToken(rawVerificationToken);
  const verificationExpiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24 hours

  await prisma.emailVerificationToken.create({
    data: {
      userId: user.id,
      email: user.email,
      tokenHash,
      expiresAt: verificationExpiresAt,
    },
  });

  // Dispatch verification email (asynchronous / mock / ZeptoMail ready)
  await emailService.sendVerificationEmail(
    user.email,
    rawVerificationToken,
    `${user.firstName} ${user.lastName}`
  );

  // Auto-login newly registered user with a fresh session
  const userAgent = req.headers.get("user-agent") || undefined;
  await createSession(user.id, { ipAddress: ip, userAgent });

  return apiSuccess(
    {
      user,
      message: "Registration successful. Please check your email to verify your account.",
    },
    undefined,
    201
  );
});
