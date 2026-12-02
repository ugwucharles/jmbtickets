import { EventService } from "@/lib/events/event-service";
import { toPublicBannerUrl } from "@/lib/events/public-banner-url";
import { getCountdownDisabledEventIds } from "@/lib/events/event-countdown-settings";
import { getAllEventCategories } from "@/lib/events/event-categories";
import { EVENT_CATEGORIES } from "@/constants";
import {
  PublicEventsCatalog,
  type PublicEventCardItem,
} from "@/components/events/public-events-catalog";

export const revalidate = 60;

export default async function PublicEventsPage() {
  let initialEvents: PublicEventCardItem[] = [];
  let initialCategories: string[] = [...EVENT_CATEGORIES];

  try {
    const [result, disabledCountdownIds, liveCategories] = await Promise.all([
      EventService.getPublicEvents({ pageSize: 24 }),
      getCountdownDisabledEventIds(),
      getAllEventCategories(),
    ]);
    initialEvents = result.events.map((ev) => ({
      id: ev.id,
      title: ev.title,
      slug: ev.slug,
      category: ev.category,
      startsAt: ev.startsAt.toISOString(),
      endsAt: ev.endsAt.toISOString(),
      countdownEnabled: !disabledCountdownIds.has(ev.id),
      venue: ev.venue,
      city: ev.city,
      country: ev.country,
      isOnline: ev.isOnline,
      bannerUrl: toPublicBannerUrl(ev.bannerUrl, ev.slug, ev.updatedAt),
      currency: ev.currency,
      organizer: {
        id: ev.organizer.id,
        organizationName: ev.organizer.organizationName,
        slug: ev.organizer.slug,
        logoUrl: ev.organizer.logoUrl,
        isVerified: ev.organizer.isVerified,
      },
      ticketTypes: ev.ticketTypes.map((tt) => ({
        id: tt.id,
        name: tt.name,
        price: tt.price.toString(),
        currency: tt.currency,
        availableCapacity: tt.availableCapacity,
        totalCapacity: tt.totalCapacity,
      })),
    }));

    const seen = new Set<string>();
    const merged: string[] = [];
    for (const cat of [
      ...liveCategories,
      ...initialEvents.map((ev) => ev.category),
    ]) {
      const trimmed = (cat || "").trim();
      if (!trimmed) continue;
      const key = trimmed.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        merged.push(trimmed);
      }
    }
    if (merged.length > 0) {
      initialCategories = merged;
    }
  } catch (err) {
    console.error("Failed to preload public events:", err);
  }

  return (
    <PublicEventsCatalog
      initialEvents={initialEvents}
      initialCategories={initialCategories}
    />
  );
}
