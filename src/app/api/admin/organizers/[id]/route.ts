import { NextRequest } from "next/server";
import { requireSuperAdminRole } from "@/lib/auth/authorization";
import { requireValidOrigin } from "@/lib/auth/csrf";
import { AdminService } from "@/lib/admin/admin-service";
import { adminOrganizerActionSchema } from "@/lib/validations/admin.schema";
import { apiSuccess } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";

export const dynamic = "force-dynamic";

function extractBearerToken(req: NextRequest): string | undefined {
  const authHeader = req.headers.get("authorization");
  return authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : undefined;
}

/**
 * GET /api/admin/organizers/[id]
 * Returns organizer profile, contact details, events, booking summary, payment accounts, staff & audit history.
 * Strictly restricted to SUPER_ADMIN.
 */
export const GET = withErrorHandler(
  async (
    req: NextRequest,
    context: { params: Promise<{ id: string }> }
  ) => {
    await requireSuperAdminRole(extractBearerToken(req));
    const { id } = await context.params;
    const detail = await AdminService.getOrganizerDetail(id);
    return apiSuccess(detail);
  }
);

/**
 * PATCH /api/admin/organizers/[id]
 * Performs VERIFY, UNVERIFY, SUSPEND, REACTIVATE, UPDATE_PROFILE, or RESET_PASSWORD
 * on an organizer profile. Records mandatory AuditLog entry. Strictly SUPER_ADMIN.
 */
export const PATCH = withErrorHandler(
  async (
    req: NextRequest,
    context: { params: Promise<{ id: string }> }
  ) => {
    requireValidOrigin(req);
    const admin = await requireSuperAdminRole(extractBearerToken(req));
    const { id } = await context.params;

    const body = await req.json();
    const input = adminOrganizerActionSchema.parse(body);

    if (input.action === "UPDATE_PROFILE") {
      const updated = await AdminService.updateOrganizerProfileByAdmin(
        id,
        admin.id,
        input
      );
      return apiSuccess(updated);
    }

    if (input.action === "RESET_PASSWORD") {
      const resetResult = await AdminService.resetOrganizerPasswordByAdmin(
        id,
        admin.id,
        input
      );
      return apiSuccess(resetResult);
    }

    const updated = await AdminService.performOrganizerAction({
      organizerId: id,
      actorUserId: admin.id,
      action: input.action,
      reason: input.reason,
    });

    return apiSuccess(updated);
  }
);
