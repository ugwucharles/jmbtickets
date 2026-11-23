import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireOrganizerRole } from "@/lib/auth/authorization";
import { getOrCreateOrganizerProfile } from "@/lib/events/event-service";
import { apiSuccess } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";

export const dynamic = "force-dynamic";

function extractBearerToken(req: NextRequest): string | undefined {
  const authHeader = req.headers.get("authorization");
  return authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : undefined;
}

/**
 * GET /api/organizer/bookings
 * Lists bookings strictly for events owned by the authenticated organizer.
 */
export const GET = withErrorHandler(async (req: NextRequest) => {
  const user = await requireOrganizerRole(extractBearerToken(req));
  const profile = await getOrCreateOrganizerProfile(user.id);

  const eventId = req.nextUrl.searchParams.get("eventId")?.trim() || undefined;

  const bookings = await prisma.booking.findMany({
    where: {
      event: { organizerId: profile.id },
      ...(eventId ? { eventId } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: 100,
    select: {
      id: true,
      bookingReference: true,
      eventId: true,
      customerName: true,
      customerEmail: true,
      customerPhone: true,
      totalAmount: true,
      currency: true,
      status: true,
      expectedTicketCount: true,
      ticketsIssued: true,
      requiresManualReview: true,
      createdAt: true,
      event: {
        select: { id: true, title: true, slug: true },
      },
      _count: {
        select: { tickets: true },
      },
    },
  });

  return apiSuccess(bookings);
});
