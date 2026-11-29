import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { BookingStatus, UserRole } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth/authorization";
import { withErrorHandler } from "@/lib/api/error-handler";
import {
  BadRequestError,
  ForbiddenError,
  NotFoundError,
} from "@/lib/api/api-error";
import { buildTicketQrPayload } from "@/lib/tickets/ticket-issuance-service";
import { generateLegacyTicketPdf } from "@/lib/tickets/ticket-pdf-generator";
import { getEventScheduleAndDiscount } from "@/lib/events/event-schedule-and-discount";
import { fromMinorUnits } from "@/lib/utils";

export const dynamic = "force-dynamic";

function extractBearerToken(req: NextRequest): string | undefined {
  const authHeader = req.headers.get("authorization");
  return authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : undefined;
}

function constantTimeEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * GET /api/tickets/[id]/pdf
 * Streams the legacy-format A4 E-Ticket PDF for a single confirmed IndividualTicket.
 * Supports authenticated owners/organizers/admins OR guest buyers via `?token=<guestAccessToken>`.
 */
export const GET = withErrorHandler(
  async (req: NextRequest, context: { params: Promise<{ id: string }> }) => {
    const { id } = await context.params;
    if (!id || !id.trim()) {
      throw new BadRequestError("Ticket ID is required.");
    }

    const ticket = await prisma.individualTicket.findUnique({
      where: { id: id.trim() },
      include: {
        ticketType: { select: { name: true } },
        event: {
          select: {
            id: true,
            title: true,
            slug: true,
            startsAt: true,
            endsAt: true,
            venue: true,
            address: true,
            city: true,
            country: true,
            isOnline: true,
            bannerUrl: true,
            organizerId: true,
            feePayer: true,
            organizer: {
              select: {
                logoUrl: true,
              },
            },
          },
        },
        booking: {
          include: {
            payments: {
              orderBy: { createdAt: "desc" },
              take: 1,
              select: { provider: true, status: true },
            },
            tickets: {
              orderBy: { createdAt: "asc" },
              select: { id: true },
            },
          },
        },
      },
    });

    if (!ticket) {
      throw new NotFoundError("Ticket not found.");
    }

    const guestToken =
      req.nextUrl.searchParams.get("token")?.trim() ||
      req.headers.get("x-guest-token")?.trim();

    let authorized = false;
    if (
      guestToken &&
      ticket.booking.guestAccessToken &&
      constantTimeEquals(guestToken, ticket.booking.guestAccessToken)
    ) {
      authorized = true;
    } else {
      const user = await requireAuth(extractBearerToken(req));
      const isPlatformAdmin =
        user.role === UserRole.SUPER_ADMIN || user.role === UserRole.ADMIN;
      const isOwner = Boolean(
        ticket.booking.userId && ticket.booking.userId === user.id
      );
      const isEventOrganizer = Boolean(
        user.organizerProfile &&
          user.organizerProfile.id === ticket.event.organizerId
      );
      authorized = isPlatformAdmin || isOwner || isEventOrganizer;
    }

    if (!authorized) {
      throw new ForbiddenError(
        "Access denied: You do not have permission to download this ticket."
      );
    }

    if (
      ticket.booking.status !== BookingStatus.CONFIRMED ||
      ticket.booking.requiresManualReview
    ) {
      throw new ForbiddenError(
        "Ticket PDF is unavailable until payment is verified and confirmed."
      );
    }

    const ticketTotal = Math.max(1, ticket.booking.tickets.length);
    const idxPos = ticket.booking.tickets.findIndex((t) => t.id === ticket.id);
    const ticketIndex = idxPos >= 0 ? idxPos + 1 : 1;

    const venueDisplay = ticket.event.isOnline
      ? "Online Virtual Broadcast"
      : [
          ticket.event.venue,
          ticket.event.address,
          ticket.event.city,
          ticket.event.country,
        ]
          .filter(Boolean)
          .join(", ") || "Venue TBA";

    const totalMinor = Math.round(Number(ticket.booking.totalAmount) * 100);
    const serviceFeeMinor = ticket.booking.platformFeeKobo
      ? Number(ticket.booking.platformFeeKobo)
      : 0;
    const latestPayment = ticket.booking.payments[0];
    const isFree = totalMinor === 0;
    const scheduleAndDiscount = await getEventScheduleAndDiscount(
      ticket.event.id,
      ticket.event.slug,
      ticket.event.title
    );

    const pdf = await generateLegacyTicketPdf({
      websiteTitle: "JMBTickets",
      bookingReference: ticket.booking.bookingReference,
      bookedAt: ticket.booking.createdAt.toISOString(),
      customerName: ticket.booking.customerName || ticket.attendeeName || "Attendee",
      customerEmail: ticket.booking.customerEmail || ticket.attendeeEmail || "",
      customerPhone: ticket.booking.customerPhone,
      eventTitle: ticket.event.title,
      eventStartsAt: ticket.event.startsAt.toISOString(),
      eventEndsAt: ticket.event.endsAt.toISOString(),
      eventVenue: venueDisplay,
      eventBannerUrl: ticket.event.bannerUrl,
      organizerLogoUrl: ticket.event.organizer?.logoUrl || null,
      ticketInstructions: scheduleAndDiscount.ticketInstructions,
      currency: ticket.booking.currency,
      totalAmount: fromMinorUnits(totalMinor),
      serviceFee: serviceFeeMinor > 0 ? fromMinorUnits(serviceFeeMinor) : null,
      feePayer: ticket.booking.feePayer || ticket.event.feePayer || null,
      paymentMethod: isFree
        ? "Free"
        : latestPayment?.provider === "PAYSTACK"
        ? "Paystack"
        : latestPayment?.provider || "Paystack",
      paymentStatus: isFree ? "Free" : "Completed",
      ticketNumber: ticket.ticketNumber,
      tierName: ticket.ticketType.name,
      attendeeName: ticket.attendeeName || ticket.booking.customerName || "Attendee",
      attendeeEmail: ticket.attendeeEmail || ticket.booking.customerEmail || "",
      qrPayload: buildTicketQrPayload(ticket),
      ticketIndex,
      ticketTotal,
    });

    return new NextResponse(new Uint8Array(pdf.buffer), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${pdf.filename}"`,
        "Cache-Control": "private, no-store, max-age=0",
      },
    });
  }
);
