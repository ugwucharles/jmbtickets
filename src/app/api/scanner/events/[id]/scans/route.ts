import { NextRequest } from "next/server";
import { requireAuth } from "@/lib/auth/authorization";
import { apiSuccess } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";
import { BadRequestError } from "@/lib/api/api-error";
import { TicketScanService } from "@/lib/tickets/ticket-scan-service";

export const dynamic = "force-dynamic";
export const preferredRegion = "fra1";

function extractBearerToken(req: NextRequest): string | undefined {
  const authHeader = req.headers.get("authorization");
  return authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : undefined;
}

/**
 * GET /api/scanner/events/[id]/scans
 * Returns recent check-in scan logs and attendance counters for an authorized scanner.
 */
export const GET = withErrorHandler(
  async (
    req: NextRequest,
    context: { params: Promise<{ id: string }> }
  ) => {
    const { id: eventId } = await context.params;
    if (!eventId || !eventId.trim()) {
      throw new BadRequestError("Event ID is required.");
    }

    const user = await requireAuth(extractBearerToken(req));
    const data = await TicketScanService.listRecentEventScans(
      user,
      eventId.trim()
    );
    const res = apiSuccess(data);
    res.headers.set("Cache-Control", "no-store, max-age=0");
    return res;
  }
);
