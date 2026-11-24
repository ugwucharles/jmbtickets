import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth/authorization";
import { requireValidOrigin } from "@/lib/auth/csrf";
import { updateAccountProfileSchema } from "@/lib/validations/auth.schema";
import { apiSuccess } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";

export const dynamic = "force-dynamic";

function extractBearerToken(req: NextRequest): string | undefined {
  const authHeader = req.headers.get("authorization");
  return authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : undefined;
}

/**
 * PATCH /api/auth/profile
 * Updates the authenticated user's basic account details (firstName, lastName, phone).
 */
export const PATCH = withErrorHandler(async (req: NextRequest) => {
  requireValidOrigin(req);

  const user = await requireAuth(extractBearerToken(req));
  const body = await req.json();
  const validated = updateAccountProfileSchema.parse(body);

  const updated = await prisma.$transaction(async (tx) => {
    const record = await tx.user.update({
      where: { id: user.id },
      data: {
        firstName: validated.firstName,
        lastName: validated.lastName,
        phone: validated.phone,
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

    await tx.auditLog.create({
      data: {
        userId: user.id,
        action: "USER_PROFILE_UPDATED",
        entityType: "User",
        entityId: user.id,
      },
    });

    return record;
  });

  return apiSuccess({
    user: updated,
    message: "Profile updated successfully.",
  });
});
