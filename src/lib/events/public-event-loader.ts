import { cache } from "react";
import { EventStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";

/**
 * Request-scoped React.cache loader shared between `/events/[slug]/layout.tsx`
 * (`generateMetadata`) and `/events/[slug]/page.tsx` so each page load hits
 * PostgreSQL ONCE instead of twice.
 */
export const loadPublicOrCompletedEvent = cache(async (identifier: string) => {
  const trimmed = identifier.trim();
  if (!trimmed) {
    return null;
  }

  return prisma.event.findFirst({
    where: {
      status: { in: [EventStatus.PUBLISHED, EventStatus.COMPLETED] },
      OR: [{ slug: trimmed }, { id: trimmed }],
    },
    include: {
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
});
