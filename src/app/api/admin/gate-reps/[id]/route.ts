import { NextRequest } from "next/server";
import { GateRepOrderStatus } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireSuperAdminRole } from "@/lib/auth/authorization";
import { requireValidOrigin } from "@/lib/auth/csrf";
import {
  GATE_REP_ORDER_INCLUDE,
  serializeGateRepOrder,
} from "@/lib/staff/gate-rep-service";
import { NotFoundError } from "@/lib/api/api-error";
import { apiSuccess } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";

export const dynamic = "force-dynamic";

function extractBearerToken(req: NextRequest): string | undefined {
  const authHeader = req.headers.get("authorization");
  return authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : undefined;
}

const patchStatusSchema = z.object({
  status: z.nativeEnum(GateRepOrderStatus),
});

/**
 * PATCH /api/admin/gate-reps/[id]
 * Updates a GateRepOrder's status (e.g., PAID -> ASSIGNED -> COMPLETED).
 */
export const PATCH = withErrorHandler(
  async (
    req: NextRequest,
    context: { params: Promise<{ id: string }> }
  ) => {
    requireValidOrigin(req);
    await requireSuperAdminRole(extractBearerToken(req));
    const { id } = await context.params;
    const body = await req.json();
    const { status } = patchStatusSchema.parse(body);

    const existing = await prisma.gateRepOrder.findUnique({
      where: { id },
      select: { id: true, paidAt: true, assignedAt: true },
    });

    if (!existing) {
      throw new NotFoundError("Gate representative booking not found.");
    }

    const now = new Date();
    const updated = await prisma.gateRepOrder.update({
      where: { id },
      data: {
        status,
        ...(status === GateRepOrderStatus.PAID && !existing.paidAt
          ? { paidAt: now }
          : {}),
        ...(status === GateRepOrderStatus.ASSIGNED && !existing.assignedAt
          ? { assignedAt: now, paidAt: existing.paidAt ?? now }
          : {}),
        ...(status === GateRepOrderStatus.COMPLETED
          ? {
              assignedAt: existing.assignedAt ?? now,
              paidAt: existing.paidAt ?? now,
            }
          : {}),
      },
      include: GATE_REP_ORDER_INCLUDE,
    });

    const res = apiSuccess(serializeGateRepOrder(updated));
    res.headers.set("Cache-Control", "no-store, max-age=0");
    return res;
  }
);
