import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth/session";
import { hashPassword, verifyPassword } from "@/lib/auth/password";
import { requireValidOrigin } from "@/lib/auth/csrf";
import { changePasswordSchema } from "@/lib/validations/auth.schema";
import { apiSuccess } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";
import { BadRequestError, UnauthorizedError } from "@/lib/api/api-error";

export const dynamic = "force-dynamic";

function extractBearerToken(req: NextRequest): string | undefined {
  const authHeader = req.headers.get("authorization");
  return authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : undefined;
}

/**
 * POST /api/auth/change-password
 * Authenticated password update for any signed-in user (Super Admin, Admin, Organizer, Staff, Customer).
 * Requires current password verification, hashes new password with bcrypt, revokes other active sessions,
 * and records an AuditLog event without ever exposing password hashes.
 */
export const POST = withErrorHandler(async (req: NextRequest) => {
  requireValidOrigin(req);

  const sessionCtx = await getSession(extractBearerToken(req));
  if (!sessionCtx) {
    throw new UnauthorizedError("Authentication required. Please sign in.");
  }

  const body = await req.json();
  const validated = changePasswordSchema.parse(body);

  const userRecord = await prisma.user.findUnique({
    where: { id: sessionCtx.user.id },
    select: { id: true, passwordHash: true, isActive: true },
  });

  if (!userRecord || !userRecord.isActive) {
    throw new UnauthorizedError("Account is not active.");
  }

  if (!userRecord.passwordHash) {
    throw new BadRequestError(
      "This account does not have a password configured. Use Forgot Password to set one."
    );
  }

  const matches = await verifyPassword(
    validated.currentPassword,
    userRecord.passwordHash
  );
  if (!matches) {
    throw new BadRequestError(
      "Current password is incorrect.",
      "INVALID_CURRENT_PASSWORD"
    );
  }

  const nextHash = await hashPassword(validated.newPassword);

  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: userRecord.id },
      data: { passwordHash: nextHash },
    });

    // Revoke all other active sessions while keeping the caller's current session signed in
    await tx.session.updateMany({
      where: {
        userId: userRecord.id,
        id: { not: sessionCtx.session.id },
        isRevoked: false,
      },
      data: { isRevoked: true },
    });

    await tx.auditLog.create({
      data: {
        userId: userRecord.id,
        action: "PASSWORD_CHANGED",
        entityType: "User",
        entityId: userRecord.id,
        metadata: {
          revokedOtherSessions: true,
        },
      },
    });
  });

  return apiSuccess({
    message: "Your password has been updated successfully.",
  });
});
