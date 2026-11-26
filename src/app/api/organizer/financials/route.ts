import { NextRequest } from "next/server";
import { requireOrganizerRole } from "@/lib/auth/authorization";
import { getOrCreateOrganizerProfile } from "@/lib/events/event-service";
import { FinancialReportingService } from "@/lib/finance/financial-reporting-service";
import { apiSuccess } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";

export const dynamic = "force-dynamic";

function extractBearerToken(req: NextRequest): string | undefined {
  const authHeader = req.headers.get("authorization");
  return authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : undefined;
}

/**
 * GET /api/organizer/financials
 * Organizer-isolated financial summary, transactions, refunds, and settlement subaccounts.
 */
export const GET = withErrorHandler(async (req: NextRequest) => {
  const user = await requireOrganizerRole(extractBearerToken(req));
  const organizer = await getOrCreateOrganizerProfile(user.id, user);
  const eventId = req.nextUrl.searchParams.get("eventId")?.trim() || undefined;
  const data = await FinancialReportingService.getOrganizerFinancials(
    organizer.id,
    eventId
  );
  const res = apiSuccess(data);
  res.headers.set("Cache-Control", "no-store, max-age=0");
  return res;
});
