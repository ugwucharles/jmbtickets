import { NextRequest } from "next/server";
import { requireSuperAdminRole } from "@/lib/auth/authorization";
import { requireValidOrigin } from "@/lib/auth/csrf";
import { PlatformSettingsService } from "@/lib/finance/platform-settings-service";
import { updateCommissionSettingsSchema } from "@/lib/validations/finance.schema";
import { apiSuccess } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";

export const dynamic = "force-dynamic";

function extractBearerToken(req: NextRequest): string | undefined {
  const authHeader = req.headers.get("authorization");
  return authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : undefined;
}

/**
 * GET /api/admin/settings
 * Returns platform commission settings and audit history (SUPER_ADMIN only).
 */
export const GET = withErrorHandler(async (req: NextRequest) => {
  await requireSuperAdminRole(extractBearerToken(req));
  const result = await PlatformSettingsService.getAdminCommissionSettings();
  return apiSuccess(result);
});

/**
 * PATCH /api/admin/settings
 * Updates platform commission settings (SUPER_ADMIN only) with strict kobo validation & AuditLog.
 */
export const PATCH = withErrorHandler(async (req: NextRequest) => {
  requireValidOrigin(req);
  const superAdmin = await requireSuperAdminRole(extractBearerToken(req));
  const body = await req.json();
  const validated = updateCommissionSettingsSchema.parse(body);

  const updated = await PlatformSettingsService.updateCommissionSettings(
    validated,
    superAdmin.id
  );
  const full = await PlatformSettingsService.getAdminCommissionSettings();

  return apiSuccess({
    settings: updated,
    auditHistory: full.auditHistory,
  });
});
