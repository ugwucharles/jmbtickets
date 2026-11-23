import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth/authorization";
import { requireValidOrigin } from "@/lib/auth/csrf";
import { apiSuccess } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";
import { ForbiddenError, NotFoundError } from "@/lib/api/api-error";

export const dynamic = "force-dynamic";

/**
 * GET /api/organizer/qr-access
 * Returns the authenticated user's QR Scanner & Event Entrance Agents access status.
 * ADMIN, SUPER_ADMIN, and assigned STAFF_SCANNER accounts are always APPROVED.
 */
export const GET = withErrorHandler(async (req: NextRequest) => {
  const authHeader = req.headers.get("authorization");
  const bearer = authHeader?.startsWith("Bearer ")
    ? authHeader.slice(7)
    : undefined;
  const user = await requireAuth(bearer);

  if (
    user.role === "SUPER_ADMIN" ||
    user.role === "ADMIN" ||
    user.role === "STAFF_SCANNER"
  ) {
    return apiSuccess({
      role: user.role,
      qrAccessStatus: "APPROVED",
      qrAccessRequestedAt: null,
      qrAccessReviewedAt: null,
    });
  }

  if (user.role !== "ORGANIZER") {
    throw new ForbiddenError("Organizer or scanner privileges required.");
  }

  const profile = await prisma.organizerProfile.findUnique({
    where: { userId: user.id },
    select: {
      id: true,
      qrAccessStatus: true,
      qrAccessRequestedAt: true,
      qrAccessReviewedAt: true,
    },
  });

  if (!profile) {
    throw new NotFoundError("Organizer profile not found.");
  }

  return apiSuccess({
    role: user.role,
    organizerId: profile.id,
    qrAccessStatus: profile.qrAccessStatus,
    qrAccessRequestedAt: profile.qrAccessRequestedAt?.toISOString() ?? null,
    qrAccessReviewedAt: profile.qrAccessReviewedAt?.toISOString() ?? null,
  });
});

/**
 * POST /api/organizer/qr-access
 * Submits a request from an ORGANIZER to the Admin for QR scanner & event entrance agent privileges.
 */
export const POST = withErrorHandler(async (req: NextRequest) => {
  requireValidOrigin(req);

  const authHeader = req.headers.get("authorization");
  const bearer = authHeader?.startsWith("Bearer ")
    ? authHeader.slice(7)
    : undefined;
  const user = await requireAuth(bearer);

  if (user.role !== "ORGANIZER") {
    throw new ForbiddenError("Only organizers can request QR access.");
  }

  const profile = await prisma.organizerProfile.findUnique({
    where: { userId: user.id },
    select: { id: true, qrAccessStatus: true, qrAccessRequestedAt: true },
  });

  if (!profile) {
    throw new NotFoundError("Organizer profile not found.");
  }

  if (profile.qrAccessStatus === "APPROVED") {
    return apiSuccess({
      qrAccessStatus: "APPROVED",
      qrAccessRequestedAt: profile.qrAccessRequestedAt?.toISOString() ?? null,
    });
  }

  const updated = await prisma.organizerProfile.update({
    where: { id: profile.id },
    data: {
      qrAccessStatus: "PENDING",
      qrAccessRequestedAt: profile.qrAccessRequestedAt ?? new Date(),
    },
    select: {
      qrAccessStatus: true,
      qrAccessRequestedAt: true,
      qrAccessReviewedAt: true,
    },
  });

  return apiSuccess({
    qrAccessStatus: updated.qrAccessStatus,
    qrAccessRequestedAt: updated.qrAccessRequestedAt?.toISOString() ?? null,
    qrAccessReviewedAt: updated.qrAccessReviewedAt?.toISOString() ?? null,
  });
});
