import { EventStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { loadPublicOrCompletedEvent } from "@/lib/events/public-event-loader";
import { toPublicBannerUrl } from "@/lib/events/public-banner-url";
import { isEventCountdownEnabled } from "@/lib/events/event-countdown-settings";
import {
  computeTicketTierEarlyBirdPricing,
  getEventScheduleAndDiscount,
} from "@/lib/events/event-schedule-and-discount";
import {
  isTicketSalesPaused,
  TICKET_SALES_PAUSED_MESSAGE,
} from "@/config/sales-pause";
import {
  PublicEventDetailClient,
  type PublicEventDetail,
} from "@/components/events/public-event-detail-client";

export const revalidate = 30;
export const dynamicParams = true;

export async function generateStaticParams(): Promise<Array<{ slug: string }>> {
  try {
    const events = await prisma.event.findMany({
      where: {
        status: EventStatus.PUBLISHED,
        endsAt: { gte: new Date() },
      },
      orderBy: { startsAt: "asc" },
      take: 30,
      select: { slug: true },
    });
    return events.map((e) => ({ slug: e.slug }));
  } catch {
    return [];
  }
}

export default async function PublicEventDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const identifier = decodeURIComponent(slug || "").trim();

  let initialEvent: PublicEventDetail | null = null;

  if (identifier) {
    try {
      const event = await loadPublicOrCompletedEvent(identifier);
      if (event && event.status === EventStatus.PUBLISHED) {
        const salesPaused = isTicketSalesPaused();
        const [countdownEnabled, scheduleAndDiscount] = await Promise.all([
          isEventCountdownEnabled(event.id),
          getEventScheduleAndDiscount(event.id, event.slug, event.title),
        ]);
        const now = new Date();

        initialEvent = {
          id: event.id,
          title: event.title,
          slug: event.slug,
          category: event.category,
          description: event.description,
          venue: event.venue,
          address: event.address,
          city: event.city,
          country: event.country,
          isOnline: event.isOnline,
          onlineStreamUrl: event.onlineStreamUrl,
          startsAt: event.startsAt.toISOString(),
          endsAt: event.endsAt.toISOString(),
          countdownEnabled:
            scheduleAndDiscount.dateType === "multiple"
              ? false
              : countdownEnabled,
          dateType: scheduleAndDiscount.dateType,
          eventDates: scheduleAndDiscount.eventDates,
          earlyBirdDiscount: scheduleAndDiscount.earlyBirdDiscount,
          bannerUrl: toPublicBannerUrl(
            event.bannerUrl,
            event.slug,
            event.updatedAt
          ),
          currency: event.currency,
          feePayer: event.feePayer,
          salesPaused,
          salesPausedMessage: salesPaused ? TICKET_SALES_PAUSED_MESSAGE : null,
          organizer: {
            id: event.organizer.id,
            organizationName: event.organizer.organizationName,
            slug: event.organizer.slug,
            description: event.organizer.description,
            logoUrl: event.organizer.logoUrl,
            website: event.organizer.website,
            isVerified: event.organizer.isVerified,
          },
          ticketTypes: event.ticketTypes.map((tt) => {
            const eb = computeTicketTierEarlyBirdPricing(
              Number(tt.price),
              scheduleAndDiscount,
              tt.id,
              now
            );
            return {
              id: tt.id,
              name: tt.name,
              description: tt.description,
              price: String(eb.effectivePriceNgn),
              originalPrice: eb.hasEarlyBirdDiscount
                ? String(eb.originalPriceNgn)
                : null,
              hasEarlyBirdDiscount: eb.hasEarlyBirdDiscount,
              earlyBirdEndsAt: eb.discountEndsAt,
              currency: tt.currency,
              availableCapacity: tt.availableCapacity,
              totalCapacity: tt.totalCapacity,
              minPerBooking: tt.minPerBooking,
              maxPerBooking: tt.maxPerBooking,
              salesStartAt: tt.salesStartAt
                ? tt.salesStartAt.toISOString()
                : null,
              salesEndAt: tt.salesEndAt ? tt.salesEndAt.toISOString() : null,
            };
          }),
        };
      }
    } catch (err) {
      console.error("Failed to load event detail on server:", err);
    }
  }

  return <PublicEventDetailClient initialEvent={initialEvent} />;
}
