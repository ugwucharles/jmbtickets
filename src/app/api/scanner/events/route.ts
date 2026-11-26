import { NextRequest } from "next/server";
import { requireAuth } from "@/lib/auth/authorization";
import { apiSuccess } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";
import { TicketScanService } from "@/lib/tickets/ticket-scan-service";

export const dynamic = "force-dynamic";
export const preferredRegion = "fra1";

function extractBearerToken(req: NextRequest): string | undefined {
  const authHeader = req.headers.get("authorization");
  return authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : undefined;
}

/**
 * GET /api/scanner/events
 * Lists events the authenticated scanner (STAFF_SCANNER, ORGANIZER, ADMIN, SUPER_ADMIN)
 * is authorized to scan and check in tickets for.
 */
export const GET = withErrorHandler(async (req: NextRequest) => {
  const user = await requireAuth(extractBearerToken(req));
  const events = await TicketScanService.listScannableEvents(user);
  const res = apiSuccess(events);
  res.headers.set("Cache-Control", "no-store, max-age=0");
  return res;
});
