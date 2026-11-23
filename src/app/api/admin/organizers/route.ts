import { NextRequest } from "next/server";
import { requireSuperAdminRole } from "@/lib/auth/authorization";
import { requireValidOrigin } from "@/lib/auth/csrf";
import { AdminService } from "@/lib/admin/admin-service";
import {
  adminCreateOrganizerSchema,
  adminOrganizerListQuerySchema,
} from "@/lib/validations/admin.schema";
import { apiSuccess } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";

export const dynamic = "force-dynamic";

function extractBearerToken(req: NextRequest): string | undefined {
  const authHeader = req.headers.get("authorization");
  return authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : undefined;
}

/**
 * GET /api/admin/organizers
 * Lists and filters organizers with aggregate metrics.
 * Strictly restricted to SUPER_ADMIN.
 */
export const GET = withErrorHandler(async (req: NextRequest) => {
  await requireSuperAdminRole(extractBearerToken(req));

  const query = adminOrganizerListQuerySchema.parse({
    search: req.nextUrl.searchParams.get("search") || undefined,
    verified: req.nextUrl.searchParams.get("verified") || undefined,
    status: req.nextUrl.searchParams.get("status") || undefined,
    qrAccess: req.nextUrl.searchParams.get("qrAccess") || undefined,
    page: req.nextUrl.searchParams.get("page") || undefined,
    pageSize: req.nextUrl.searchParams.get("pageSize") || undefined,
  });

  const result = await AdminService.listOrganizers(query);
  return apiSuccess(result.organizers, result.pagination);
});

/**
 * POST /api/admin/organizers
 * Allows SUPER_ADMIN to create a new organizer account (User + OrganizerProfile),
 * optionally verified and/or granted QR scanner access immediately.
 */
export const POST = withErrorHandler(async (req: NextRequest) => {
  requireValidOrigin(req);
  const admin = await requireSuperAdminRole(extractBearerToken(req));

  const body = await req.json();
  const input = adminCreateOrganizerSchema.parse(body);

  const created = await AdminService.createOrganizerAccount(admin.id, input);
  return apiSuccess(created, undefined, 201);
});
