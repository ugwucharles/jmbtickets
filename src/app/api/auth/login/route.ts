import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { loginSchema } from "@/lib/validations/auth.schema";
import { verifyPassword, hashPassword } from "@/lib/auth/password";
import { createSession } from "@/lib/auth/session";
import { rateLimitAuth, resetAuthRateLimit } from "@/lib/auth/rate-limiter";
import { requireValidOrigin } from "@/lib/auth/csrf";
import { getClientIp } from "@/lib/auth/client-ip";
import { apiSuccess, apiError } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";
import { UnauthorizedError } from "@/lib/api/api-error";

export const POST = withErrorHandler(async (req: NextRequest) => {
  // Enforce CSRF Origin validation
  requireValidOrigin(req);

  const body = await req.json();
  const validated = loginSchema.parse(body);

  const ip = getClientIp(req);
  const normalizedEmail = validated.email.trim().toLowerCase();
  const rateLimitKey = `${ip}:${normalizedEmail}`;

  // Enforce brute-force protection: 5 attempts per 5 minutes per IP + email combination
  const rateLimit = await rateLimitAuth("login", rateLimitKey);
  if (!rateLimit.success) {
    const res = apiError(
      `Too many failed login attempts. Please try again in ${rateLimit.resetInSeconds} seconds.`,
      429,
      "RATE_LIMIT_EXCEEDED",
      { retryAfter: rateLimit.resetInSeconds }
    );
    res.headers.set("Retry-After", String(rateLimit.resetInSeconds));
    return res;
  }

  const user = await prisma.user.findUnique({
    where: { email: normalizedEmail },
    include: {
      organizerProfile: true,
    },
  });

  // Anti-enumeration: If user not found, perform dummy hash comparison to prevent timing leaks
  if (!user || !user.passwordHash || !user.isActive) {
    const dummyHash = await hashPassword("dummy-password-for-timing-defense");
    await verifyPassword(validated.password, dummyHash);
    throw new UnauthorizedError("Invalid email or password.");
  }

  const isPasswordValid = await verifyPassword(validated.password, user.passwordHash);

  if (!isPasswordValid) {
    throw new UnauthorizedError("Invalid email or password.");
  }

  // Clear rate limit counter on successful credentials check
  await resetAuthRateLimit("login", rateLimitKey);

  // Generate new session (session fixation defense)
  const userAgent = req.headers.get("user-agent") || undefined;
  await createSession(user.id, { ipAddress: ip, userAgent });

  return apiSuccess({
    user: {
      id: user.id,
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      role: user.role,
      emailVerified: user.emailVerified,
      organizerProfile: user.organizerProfile,
    },
    message: "Login successful.",
  });
});
