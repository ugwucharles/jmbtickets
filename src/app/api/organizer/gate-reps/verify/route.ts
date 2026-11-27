import { NextRequest } from "next/server";
import { UserRole } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireOrganizerRole } from "@/lib/auth/authorization";
import { getOrCreateOrganizerProfile } from "@/lib/events/event-service";
import { verifyGateRepOrderPayment } from "@/lib/staff/gate-rep-service";
import { ForbiddenError, NotFoundError } from "@/lib/api/api-error";
import { apiSuccess } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";

export const dynamic = "force-dynamic";

function extractBearerToken(req: NextRequest): string | undefined {
  const authHeader = req.headers.get("authorization");
  return authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : undefined;
}

const verifySchema = z.object({
  reference: z.string().trim().min(3),
});

/**
 * POST /api/organizer/gate-reps/verify
 * Authoritatively verifies Paystack payment for an organizer's GateRepOrder.
 */
export const POST = withErrorHandler(async (req: NextRequest) => {
  const user = await requireOrganizerRole(extractBearerToken(req));
  const body = await req.json();
  const { reference } = verifySchema.parse(body);

  const isAdmin =
    user.role === UserRole.ADMIN || user.role === UserRole.SUPER_ADMIN;

  const existing = await prisma.gateRepOrder.findUnique({
    where: { paystackReference: reference },
    select: { id: true, organizerId: true },
  });

  if (!existing) {
    throw new NotFoundError("Gate representative booking not found.");
  }

  if (!isAdmin) {
    const profile = await getOrCreateOrganizerProfile(user.id, user);
    if (existing.organizerId !== profile.id) {
      throw new ForbiddenError(
        "You do not have access to this gate representative booking."
      );
    }
  }

  const result = await verifyGateRepOrderPayment(reference);
  const res = apiSuccess(result);
  res.headers.set("Cache-Control", "no-store, max-age=0");
  return res;
});
