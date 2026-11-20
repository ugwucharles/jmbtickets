import { NextRequest } from "next/server";
import { requireAuth } from "@/lib/auth/authorization";
import { BookingService } from "@/lib/bookings/booking-service";
import { apiSuccess } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";
import { BadRequestError } from "@/lib/api/api-error";

export const dynamic = "force-dynamic";

function extractBearerToken(req: NextRequest): string | undefined {
  const authHeader = req.headers.get("authorization");
  return authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : undefined;
}

/**
 * GET /api/tickets/[id]
 * Retrieves a single IndividualTicket with its cryptographically signed QR payload.
 */
export const GET = withErrorHandler(
  async (req: NextRequest, context: { params: Promise<{ id: string }> }) => {
    const { id } = await context.params;
    if (!id || !id.trim()) {
      throw new BadRequestError("Ticket ID is required.");
    }

    const user = await requireAuth(extractBearerToken(req));
    const ticket = await BookingService.getIndividualTicketForActor(
      id.trim(),
      user
    );
    return apiSuccess(ticket);
  }
);
