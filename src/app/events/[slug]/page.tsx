"use client";

import { useEffect, useState, use } from "react";
import Link from "next/link";
import { Navbar } from "@/components/navigation/navbar";

interface PublicTicketType {
  id: string;
  name: string;
  description?: string | null;
  price: string;
  currency: string;
  availableCapacity: number;
  totalCapacity: number;
  minPerBooking: number;
  maxPerBooking: number;
  salesStartAt?: string | null;
  salesEndAt?: string | null;
}

interface PublicEventDetail {
  id: string;
  title: string;
  slug: string;
  category: string;
  description?: string | null;
  venue?: string | null;
  address?: string | null;
  city?: string | null;
  country?: string | null;
  isOnline: boolean;
  onlineStreamUrl?: string | null;
  startsAt: string;
  endsAt: string;
  bannerUrl?: string | null;
  currency: string;
  ticketTypes: PublicTicketType[];
  organizer: {
    id: string;
    organizationName: string;
    slug: string;
    description?: string | null;
    logoUrl?: string | null;
    website?: string | null;
    contactEmail: string;
    isVerified: boolean;
  };
}

export default function PublicEventDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const resolvedParams = use(params);
  const slug = resolvedParams.slug;

  const [event, setEvent] = useState<PublicEventDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    fetch(`/api/events/${encodeURIComponent(slug)}`)
      .then((res) => {
        if (!res.ok) {
          setNotFound(true);
          return null;
        }
        return res.json();
      })
      .then((json) => {
        if (!json) return;
        if (json.success && json.data) {
          setEvent(json.data);
        } else {
          setNotFound(true);
        }
      })
      .catch(() => setNotFound(true))
      .finally(() => setLoading(false));
  }, [slug]);

  if (loading) {
    return (
      <div className="min-h-screen bg-paper text-ink-soft flex flex-col">
        <Navbar />
        <div className="flex-1 flex items-center justify-center p-8">
          <div className="w-8 h-8 border-2 border-amber border-t-transparent rounded-full animate-spin" />
        </div>
      </div>
    );
  }

  if (notFound || !event) {
    return (
      <div className="min-h-screen bg-paper text-ink-soft flex flex-col">
        <Navbar />
        <main className="flex-1 max-w-xl mx-auto px-4 py-20 text-center space-y-4">
          <div className="text-5xl">🎟️</div>
          <h1 className="font-display text-2xl font-bold text-ink">
            Event Not Available
          </h1>
          <p className="text-sm text-ink-muted">
            This event may be in draft mode, cancelled, or the link may have expired. Only published public events are accessible.
          </p>
          <div className="pt-4">
            <Link
              href="/events"
              className="btn-v2 btn-v2--primary"
            >
              Browse All Events
            </Link>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-paper text-ink-soft flex flex-col">
      <Navbar />

      <main className="flex-1 v2-container py-8 sm:py-12 space-y-8">
        {/* Navigation Breadcrumb */}
        <div className="flex items-center gap-2 text-xs text-ink-muted">
          <Link href="/events" className="hover:text-ink font-semibold">
            ← Explore Events
          </Link>
          <span>/</span>
          <span className="text-ink font-semibold truncate">{event.title}</span>
        </div>

        {/* Hero Card */}
        <div className="card-v2 overflow-hidden bg-paper shadow-sm">
          {event.bannerUrl && (
            <div className="h-64 sm:h-96 w-full bg-paper-deep relative overflow-hidden border-b border-line">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={event.bannerUrl}
                alt={event.title}
                className="w-full h-full object-cover"
              />
            </div>
          )}

          <div className="p-6 sm:p-10 space-y-6">
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="badge-v2 badge-v2--amber">
                  {event.category}
                </span>
                {event.isOnline && (
                  <span className="badge-v2 badge-v2--positive">
                    🌐 Virtual Broadcast
                  </span>
                )}
                {event.organizer.isVerified && (
                  <span className="badge-v2 badge-v2--neutral">
                    ✓ Verified Organizer
                  </span>
                )}
              </div>

              <h1 className="font-display text-3xl sm:text-5xl font-extrabold text-ink leading-tight">
                {event.title}
              </h1>

              <div className="flex flex-wrap items-center gap-y-2 gap-x-6 text-sm text-ink-soft pt-2">
                <div className="flex items-center gap-2">
                  <span>📅</span>
                  <span className="font-bold text-ink">
                    {new Date(event.startsAt).toLocaleDateString("en-US", {
                      weekday: "long",
                      month: "long",
                      day: "numeric",
                      year: "numeric",
                    })}
                  </span>
                  <span>•</span>
                  <span>
                    {new Date(event.startsAt).toLocaleTimeString([], {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <span>📍</span>
                  <span>
                    {event.isOnline
                      ? "Virtual Online Stream"
                      : [event.venue, event.city, event.country]
                          .filter(Boolean)
                          .join(", ") || "Venue Address TBA"}
                  </span>
                </div>
              </div>
            </div>

            {/* Host Section */}
            <div className="pt-4 border-t border-line flex items-center justify-between flex-wrap gap-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full bg-paper-deep border border-line-strong flex items-center justify-center font-bold text-xs text-ink uppercase">
                  {event.organizer.organizationName.charAt(0)}
                </div>
                <div>
                  <span className="text-xs text-ink-muted block">
                    Hosted by
                  </span>
                  <span className="text-sm font-bold text-ink">
                    {event.organizer.organizationName}
                  </span>
                </div>
              </div>

              <span className="text-xs text-ink-muted">
                Contact:{" "}
                <a
                  href={`mailto:${event.organizer.contactEmail}`}
                  className="text-accent hover:underline font-semibold"
                >
                  {event.organizer.contactEmail}
                </a>
              </span>
            </div>
          </div>
        </div>

        {/* Content Layout */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          {/* Left: Description & Logistics */}
          <div className="lg:col-span-2 space-y-6">
            <div className="card-v2 p-6 sm:p-8 space-y-4">
              <h2 className="font-display text-xl font-bold text-ink">
                About This Event
              </h2>
              {event.description ? (
                <div className="text-sm text-ink-soft leading-relaxed whitespace-pre-wrap">
                  {event.description}
                </div>
              ) : (
                <p className="text-sm text-ink-muted italic">
                  No description provided by the organizer.
                </p>
              )}
            </div>

            <div className="card-v2 p-6 sm:p-8 space-y-4">
              <h2 className="font-display text-xl font-bold text-ink">
                Venue & Logistics
              </h2>
              <div className="space-y-3 text-sm text-ink-soft">
                {event.isOnline ? (
                  <div className="p-4 rounded-sm bg-paper-alt border border-line space-y-1">
                    <p className="font-bold text-ink">Online Broadcast</p>
                    <p className="text-xs text-ink-muted">
                      Streaming access details are delivered to verified ticket holders prior to event commencement.
                    </p>
                  </div>
                ) : (
                  <div className="p-4 rounded-sm bg-paper-alt border border-line space-y-1">
                    <p className="font-bold text-ink">
                      {event.venue || "Venue"}
                    </p>
                    {event.address && (
                      <p className="text-xs text-ink-muted">{event.address}</p>
                    )}
                    <p className="text-xs text-ink-muted">
                      {[event.city, event.country].filter(Boolean).join(", ")}
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Right: Available Ticket Tiers */}
          <div className="lg:col-span-1 space-y-4">
            <div className="sticky top-24 card-v2 bg-paper-alt p-6 space-y-5">
              <div className="pb-3 border-b border-line">
                <h3 className="font-display text-lg font-bold text-ink">
                  Tickets & Passes
                </h3>
                <p className="text-xs text-ink-muted mt-0.5">
                  Select your attendance tier for this event.
                </p>
              </div>

              {event.ticketTypes.length > 0 ? (
                <div className="space-y-3">
                  {event.ticketTypes.map((tier) => {
                    const priceNum = parseFloat(tier.price);
                    const isSoldOut = tier.availableCapacity <= 0;

                    return (
                      <div
                        key={tier.id}
                        className={`p-4 rounded-sm border transition-all ${
                          isSoldOut
                            ? "bg-paper-deep/60 border-line opacity-60"
                            : "bg-paper border-line hover:border-line-strong"
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <h4 className="font-bold text-ink text-sm">
                              {tier.name}
                            </h4>
                            {tier.description && (
                              <p className="text-xs text-ink-muted mt-0.5">
                                {tier.description}
                              </p>
                            )}
                          </div>
                          <div className="text-right">
                            <span className="text-sm font-extrabold text-ink">
                              {priceNum === 0
                                ? "Free"
                                : `${tier.currency} ${priceNum.toFixed(2)}`}
                            </span>
                          </div>
                        </div>

                        <div className="mt-3 pt-2.5 border-t border-line flex items-center justify-between text-xs text-ink-muted">
                          <span>
                            {isSoldOut ? (
                              <span className="text-critical font-bold">
                                Sold Out
                              </span>
                            ) : (
                              `${tier.availableCapacity} remaining`
                            )}
                          </span>

                          <span className="text-xs text-accent font-semibold">
                            Max {tier.maxPerBooking} / order
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="text-center py-8 text-xs text-ink-muted">
                  No ticket tiers currently available.
                </div>
              )}

              {/* Notice Box */}
              <div className="p-4 rounded-sm bg-amber-tint border border-amber/30 text-xs text-ink space-y-1">
                <p className="font-bold text-ink">Ticket Booking Status</p>
                <p className="text-ink-soft leading-relaxed">
                  Tier inventories and reservations are actively managed. Online checkout and payment gateway integrations open in the upcoming phase.
                </p>
              </div>

              <button
                disabled
                className="btn-v2 btn-v2--ink w-full opacity-70 cursor-not-allowed"
              >
                Checkout Opens Soon
              </button>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
