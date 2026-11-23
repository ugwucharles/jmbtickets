import type { Metadata } from "next";
import { headers } from "next/headers";
import { EventStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { formatEventDate, formatEventTime } from "@/lib/format";

const DEFAULT_SITE_URL = "https://www.jmbticket.com";

async function resolvePublicSiteUrl(): Promise<string> {
  try {
    const h = await headers();
    const host = (h.get("x-forwarded-host") || h.get("host") || "").trim();
    if (
      host &&
      !host.startsWith("localhost") &&
      !host.startsWith("127.0.0.1") &&
      !host.endsWith(".vercel.app")
    ) {
      return `https://${host}`;
    }
  } catch {
    // ignore outside request scope
  }
  const envUrl = (process.env.NEXT_PUBLIC_APP_URL || "").replace(/\/+$/, "");
  if (envUrl && !envUrl.includes(".vercel.app") && !envUrl.includes("localhost")) {
    return envUrl;
  }
  return DEFAULT_SITE_URL;
}

function stripHtml(raw: string): string {
  return raw
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/\s+/g, " ")
    .trim();
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const identifier = decodeURIComponent(slug || "").trim();

  if (!identifier) {
    return {};
  }

  try {
    const event = await prisma.event.findFirst({
      where: {
        status: { in: [EventStatus.PUBLISHED, EventStatus.COMPLETED] },
        OR: [{ slug: identifier }, { id: identifier }],
      },
      select: {
        id: true,
        title: true,
        slug: true,
        description: true,
        venue: true,
        city: true,
        isOnline: true,
        startsAt: true,
        bannerUrl: true,
        updatedAt: true,
        organizer: {
          select: {
            organizationName: true,
          },
        },
      },
    });

    if (!event) {
      return {
        title: "Event Not Found | JMBTickets",
      };
    }

    const siteUrl = await resolvePublicSiteUrl();
    const eventUrl = `${siteUrl}/events/${encodeURIComponent(event.slug)}`;
    const version = event.updatedAt.getTime();
    const ogImageUrl = `${siteUrl}/api/events/${encodeURIComponent(
      event.slug
    )}/og-image?v=${version}`;

    const dateLabel = formatEventDate(event.startsAt);
    const timeLabel = formatEventTime(event.startsAt);
    const locationLabel = event.isOnline
      ? "Online Event"
      : [event.venue, event.city].filter(Boolean).join(", ");

    const summaryParts = [
      `${dateLabel} · ${timeLabel}`,
      locationLabel || null,
    ].filter(Boolean);

    const plainBody = event.description ? stripHtml(event.description) : "";
    let description = summaryParts.join(" · ");
    if (plainBody) {
      const combined = `${description} — ${plainBody}`;
      description =
        combined.length > 180 ? `${combined.slice(0, 177).trimEnd()}...` : combined;
    } else {
      description = `${description} — Get your tickets securely on JMBTickets.`;
    }

    const pageTitle = `${event.title} | JMBTickets`;

    return {
      title: pageTitle,
      description,
      alternates: {
        canonical: eventUrl,
      },
      openGraph: {
        type: "website",
        siteName: "JMBTickets",
        url: eventUrl,
        title: event.title,
        description,
        images: [
          {
            url: ogImageUrl,
            secureUrl: ogImageUrl,
            type: "image/jpeg",
            alt: event.title,
          },
        ],
      },
      twitter: {
        card: "summary_large_image",
        title: event.title,
        description,
        images: [ogImageUrl],
      },
    };
  } catch {
    return {};
  }
}

export default function EventDetailLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <>{children}</>;
}
