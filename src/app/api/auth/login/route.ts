import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { loginSchema } from "@/lib/validations/auth.schema";
import { verifyPassword, hashPassword } from "@/lib/auth/password";
import { createSession } from "@/lib/auth/session";
import {
  rateLimitAuth,
  releaseAuthRateLimit,
  resetAuthRateLimit,
} from "@/lib/auth/rate-limiter";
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
  const identifier = validated.email.trim();
  const normalizedIdentifier = identifier.toLowerCase();
  const rateLimitKey = `${ip}:${normalizedIdentifier}`;

  // 1. Atomically reserve a slot in the IP-wide failed-attempt bucket BEFORE credential I/O.
  // Prevents concurrent TOCTOU bursts from bypassing the 25-attempt/15m IP cap;
  // released immediately on successful authentication so legitimate shared-NAT users
  // do not consume the failed-login budget.
  const ipRateLimit = await rateLimitAuth("login-ip", ip);
  if (!ipRateLimit.success) {
    const res = apiError(
      `Too many failed login attempts from this network. Please try again in ${ipRateLimit.resetInSeconds} seconds.`,
      429,
      "RATE_LIMIT_EXCEEDED",
      { retryAfter: ipRateLimit.resetInSeconds }
    );
    res.headers.set("Retry-After", String(ipRateLimit.resetInSeconds));
    return res;
  }

  // 2. Atomically reserve a slot in the account-specific bucket: 5 failed attempts / 5m per IP + identifier
  const rateLimit = await rateLimitAuth("login", rateLimitKey);
  if (!rateLimit.success) {
    // Release the IP-wide reservation since this request was rejected by the account-specific bucket
    await releaseAuthRateLimit("login-ip", ip);
    const res = apiError(
      `Too many failed login attempts. Please try again in ${rateLimit.resetInSeconds} seconds.`,
      429,
      "RATE_LIMIT_EXCEEDED",
      { retryAfter: rateLimit.resetInSeconds }
    );
    res.headers.set("Retry-After", String(rateLimit.resetInSeconds));
    return res;
  }

  // Look up user by email (case-insensitive) OR by username (case-insensitive)
  const isEmail = identifier.includes("@");
  let user = await prisma.user.findFirst({
    where: isEmail
      ? { email: { equals: normalizedIdentifier, mode: "insensitive" } }
      : {
          OR: [
            { username: { equals: identifier, mode: "insensitive" } },
            { email: { equals: normalizedIdentifier, mode: "insensitive" } },
          ],
        },
    include: {
      organizerProfile: true,
    },
  });

  // Anti-enumeration: If user not found, perform dummy hash comparison to prevent timing leaks
  if (!user || !user.passwordHash || !user.isActive) {
    const dummyHash = await hashPassword("dummy-password-for-timing-defense");
    await verifyPassword(validated.password, dummyHash);
    throw new UnauthorizedError("Invalid email, username, or password.");
  }

  const isPasswordValid = await verifyPassword(validated.password, user.passwordHash);

  if (!isPasswordValid) {
    throw new UnauthorizedError("Invalid email, username, or password.");
  }

  // Release IP-wide failure slot and clear per-account counter on successful authentication
  await Promise.all([
    releaseAuthRateLimit("login-ip", ip),
    resetAuthRateLimit("login", rateLimitKey),
  ]);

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
