import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { registerSchema } from "@/lib/validations/auth.schema";
import { hashPassword } from "@/lib/auth/password";
import { createSession } from "@/lib/auth/session";
import { generateRandomToken, hashToken } from "@/lib/auth/token";
import {
  emailService,
  sendNewOrganizerSignupAlertEmails,
} from "@/lib/email/email-service";
import { apiSuccess, apiError } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";
import { ConflictError } from "@/lib/api/api-error";
import { UserRole } from "@prisma/client";
import { requireValidOrigin } from "@/lib/auth/csrf";
import { getClientIp } from "@/lib/auth/client-ip";
import { rateLimitAuth } from "@/lib/auth/rate-limiter";
import { slugify } from "@/lib/events/event-service";
import { normalizeOptionalOrganizerAvatar } from "@/lib/media/avatar-image";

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

  // Security: Public self-registration derives role strictly from accountType.
  // Any client-supplied `role` field is never trusted and cannot grant ORGANIZER,
  // ADMIN, SUPER_ADMIN, or STAFF_SCANNER privileges.
  const assignedRole =
    validated.accountType === "ORGANIZER"
      ? UserRole.ORGANIZER
      : UserRole.CUSTOMER;

  const user = await prisma.$transaction(async (tx) => {
    const createdUser = await tx.user.create({
      data: {
        email: normalizedEmail,
        firstName: validated.firstName.trim(),
        lastName: validated.lastName.trim(),
        phone: validated.phone?.trim() || null,
        passwordHash,
        role: assignedRole,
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

    if (assignedRole === UserRole.ORGANIZER) {
      const orgName =
        validated.organizationName?.trim() ||
        `${createdUser.firstName} ${createdUser.lastName}'s Events`;
      const baseSlug = slugify(orgName);
      let slug = baseSlug || `org-${createdUser.id.slice(-6)}`;
      const existingSlug = await tx.organizerProfile.findUnique({
        where: { slug },
      });
      if (existingSlug) {
        slug = `${slug}-${Date.now().toString(36)}`;
      }

      const normalizedLogoUrl = normalizeOptionalOrganizerAvatar(
        validated.logoUrl
      );

      const organizerProfile = await tx.organizerProfile.create({
        data: {
          userId: createdUser.id,
          organizationName: orgName,
          slug,
          contactEmail: createdUser.email,
          ...(normalizedLogoUrl ? { logoUrl: normalizedLogoUrl } : {}),
        },
        select: {
          id: true,
          organizationName: true,
          slug: true,
          logoUrl: true,
          isVerified: true,
        },
      });

      return { ...createdUser, organizerProfile };
    }

    return { ...createdUser, organizerProfile: null };
  });

  // Generate single-use email verification token (expires in 10 minutes)
  const rawVerificationToken = generateRandomToken();
  const tokenHash = hashToken(rawVerificationToken);
  const verificationExpiresAt = new Date(Date.now() + 10 * 60 * 1000); // 10 minutes

  await prisma.emailVerificationToken.create({
    data: {
      userId: user.id,
      email: user.email,
      tokenHash,
      expiresAt: verificationExpiresAt,
    },
  });

  // Dispatch verification email (and admin/team alert for new organizers) best-effort in parallel
  // so mail provider errors never orphan a created account or add unnecessary latency.
  const emailTasks: Array<Promise<unknown>> = [
    emailService
      .sendVerificationEmail(
        user.email,
        rawVerificationToken,
        `${user.firstName} ${user.lastName}`
      )
      .catch((emailErr) => {
        console.error("[AuthRegister] Verification email failed:", emailErr);
      }),
  ];

  if (assignedRole === UserRole.ORGANIZER && user.organizerProfile) {
    emailTasks.push(
      sendNewOrganizerSignupAlertEmails({
        organizerId: user.organizerProfile.id,
        organizationName: user.organizerProfile.organizationName,
        organizerSlug: user.organizerProfile.slug,
        fullName: `${user.firstName} ${user.lastName}`.trim(),
        email: user.email,
        phone: user.phone,
        signedUpAt: user.createdAt,
      }).catch((alertErr) => {
        console.error(
          "[AuthRegister] Organizer signup admin alert email failed:",
          alertErr
        );
      })
    );
  }

  await Promise.allSettled(emailTasks);

  // Auto-login newly registered user with a fresh session
  const userAgent = req.headers.get("user-agent") || undefined;
  await createSession(user.id, { ipAddress: ip, userAgent });

  return apiSuccess(
    {
      user,
      verificationExpiresInMinutes: 10,
      message:
        "We have sent an email to verify your account. The link expires in 10 minutes.",
    },
    undefined,
    201
  );
});
