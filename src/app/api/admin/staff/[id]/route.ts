import { NextRequest } from "next/server";
import { requireSuperAdminRole } from "@/lib/auth/authorization";
import { requireValidOrigin } from "@/lib/auth/csrf";
import { StaffManagementService } from "@/lib/staff/staff-service";
import { apiSuccess } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";

export const dynamic = "force-dynamic";

function extractBearerToken(req: NextRequest): string | undefined {
  const authHeader = req.headers.get("authorization");
  return authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : undefined;
}

/**
 * DELETE /api/admin/staff/[id]
 * Removes any staff assignment and logs the change.
 * Strictly restricted to SUPER_ADMIN.
 */
export const DELETE = withErrorHandler(
  async (
    req: NextRequest,
    context: { params: Promise<{ id: string }> }
  ) => {
    requireValidOrigin(req);
    const admin = await requireSuperAdminRole(extractBearerToken(req));
    const { id } = await context.params;

    const result = await StaffManagementService.removeAssignment({
      assignmentId: id,
      actorUserId: admin.id,
      actorRole: admin.role,
    });

    return apiSuccess(result);
  }
);
