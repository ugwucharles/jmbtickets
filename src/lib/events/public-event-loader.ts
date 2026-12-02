import { cache } from "react";
import { EventStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { fetchBannerUrlHints } from "@/lib/events/banner-hint-query";
import { toPublicBannerUrl } from "@/lib/events/public-banner-url";

/**
 * Request-scoped React.cache loader shared between `/events/[slug]/layout.tsx`
 * (`generateMetadata`) and `/events/[slug]/page.tsx` so each page load hits
 * PostgreSQL ONCE instead of twice — and never pulls multi-MB base64 banner
 * blobs over the wire (serving banners via CDN-cached `/api/events/[slug]/banner`).
 */
export const loadPublicOrCompletedEvent = cache(async (identifier: string) => {
  const trimmed = identifier.trim();
  if (!trimmed) {
    return null;
  }

  const event = await prisma.event.findFirst({
    where: {
      status: { in: [EventStatus.PUBLISHED, EventStatus.COMPLETED] },
      OR: [{ slug: trimmed }, { id: trimmed }],
    },
    select: {
      id: true,
      organizerId: true,
      title: true,
      slug: true,
      description: true,
      category: true,
      venue: true,
      address: true,
      city: true,
      country: true,
      isOnline: true,
      onlineStreamUrl: true,
      startsAt: true,
      endsAt: true,
      status: true,
      feePayer: true,
      currency: true,
      createdAt: true,
      updatedAt: true,
      organizer: {
        select: {
          id: true,
          organizationName: true,
          slug: true,
          description: true,
          logoUrl: true,
          website: true,
          isVerified: true,
        },
      },
      ticketTypes: {
        where: { isActive: true },
        orderBy: { price: "asc" },
        select: {
          id: true,
          name: true,
          description: true,
          price: true,
          currency: true,
          availableCapacity: true,
          totalCapacity: true,
          minPerBooking: true,
          maxPerBooking: true,
          salesStartAt: true,
          salesEndAt: true,
        },
      },
    },
  });

  if (!event) {
    return null;
  }

  const hints = await fetchBannerUrlHints([event.id]);
  return {
    ...event,
    bannerUrl: toPublicBannerUrl(
      hints.get(event.id) ?? null,
      event.slug,
      event.updatedAt
    ),
  };
});
