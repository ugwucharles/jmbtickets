import { NextRequest } from "next/server";
import { UserRole } from "@prisma/client";
import { requireRole } from "@/lib/auth/authorization";
import { requireValidOrigin } from "@/lib/auth/csrf";
import { TicketIssuanceService } from "@/lib/tickets/ticket-issuance-service";
import { apiSuccess } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";
import { BadRequestError } from "@/lib/api/api-error";

export const dynamic = "force-dynamic";

function extractBearerToken(req: NextRequest): string | undefined {
  const authHeader = req.headers.get("authorization");
  return authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : undefined;
}

/**
 * POST /api/admin/bookings/[id]/recover-tickets
 * Admin/Super-Admin recovery endpoint for paid/confirmed bookings whose ticket generation failed.
 * Idempotently creates any missing IndividualTicket records without re-charging the customer.
 */
export const POST = withErrorHandler(
  async (req: NextRequest, context: { params: Promise<{ id: string }> }) => {
    requireValidOrigin(req);

    const { id } = await context.params;
    if (!id || !id.trim()) {
      throw new BadRequestError("Booking ID is required.");
    }

    await requireRole(
      [UserRole.ADMIN, UserRole.SUPER_ADMIN],
      extractBearerToken(req)
    );

    const result = await TicketIssuanceService.issueTicketsForConfirmedBooking(
      id.trim()
    );
    return apiSuccess(result);
  }
);
