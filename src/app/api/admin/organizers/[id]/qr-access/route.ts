import { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireSuperAdminRole } from "@/lib/auth/authorization";
import { requireValidOrigin } from "@/lib/auth/csrf";
import { apiSuccess } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";
import { NotFoundError } from "@/lib/api/api-error";

export const dynamic = "force-dynamic";

const qrAccessDecisionSchema = z.object({
  action: z.enum(["APPROVE", "KEEP_PENDING", "REVOKE"]),
});

/**
 * POST /api/admin/organizers/[id]/qr-access
 * Allows SUPER_ADMIN to grant, keep pending, or revoke QR Scanner & Gate Agent privileges for an organizer.
 */
export const POST = withErrorHandler(
  async (req: NextRequest, context: { params: Promise<{ id: string }> }) => {
    requireValidOrigin(req);

    const authHeader = req.headers.get("authorization");
    const bearer = authHeader?.startsWith("Bearer ")
      ? authHeader.slice(7)
      : undefined;
    const admin = await requireSuperAdminRole(bearer);

    const { id } = await context.params;
    const body = await req.json();
    const { action } = qrAccessDecisionSchema.parse(body);

    const existing = await prisma.organizerProfile.findUnique({
      where: { id },
      select: { id: true, organizationName: true, qrAccessStatus: true },
    });

    if (!existing) {
      throw new NotFoundError("Organizer not found.");
    }

    const nextStatus =
      action === "APPROVE"
        ? "APPROVED"
        : action === "KEEP_PENDING"
        ? "PENDING"
        : "NONE";

    const updated = await prisma.organizerProfile.update({
      where: { id },
      data: {
        qrAccessStatus: nextStatus,
        qrAccessReviewedAt: action === "KEEP_PENDING" ? null : new Date(),
      },
      select: {
        id: true,
        organizationName: true,
        qrAccessStatus: true,
        qrAccessRequestedAt: true,
        qrAccessReviewedAt: true,
      },
    });

    await prisma.auditLog.create({
      data: {
        userId: admin.id,
        action: `ORGANIZER_QR_ACCESS_${action}`,
        entityType: "OrganizerProfile",
        entityId: id,
        metadata: {
          previousStatus: existing.qrAccessStatus,
          nextStatus,
        },
      },
    });

    return apiSuccess({
      id: updated.id,
      organizationName: updated.organizationName,
      qrAccessStatus: updated.qrAccessStatus,
      qrAccessRequestedAt: updated.qrAccessRequestedAt?.toISOString() ?? null,
      qrAccessReviewedAt: updated.qrAccessReviewedAt?.toISOString() ?? null,
    });
  }
);
