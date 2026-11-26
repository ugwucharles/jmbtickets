import Link from "next/link";
import Image from "next/image";
import { Navbar } from "@/components/navigation/navbar";
import { EventCountdown } from "@/components/events/event-countdown";
import { EventService } from "@/lib/events/event-service";
import { toPublicBannerUrl } from "@/lib/events/public-banner-url";
import { getCountdownDisabledEventIds } from "@/lib/events/event-countdown-settings";
import { formatEventDate, formatEventTime } from "@/lib/format";

export const revalidate = 60;

const RECENT_CONCLUDED_EVENTS = [
  {
    id: "recent-1",
    title: "Lagos Countdown 2025: Live Stage",
    category: "Concerts",
    date: "Dec 31, 2025",
    venue: "Landmark Beach, VI, Lagos",
    image: "/images/portfolio/event-1.jpg",
  },
  {
    id: "recent-2",
    title: "Afrobeat Live Sessions with Fireboy",
    category: "Music",
    date: "Jan 18, 2026",
    venue: "Hard Rock Cafe, Oniru",
    image: "/images/portfolio/event-2.jpg",
  },
  {
    id: "recent-3",
    title: "Phase 4 Stadium Experience",
    category: "Festivals",
    date: "Feb 08, 2026",
    venue: "Eko Convention Centre, Lagos",
    image: "/images/portfolio/event-3.jpg",
  },
  {
    id: "recent-4",
    title: "Mainland Street Beats & Rave",
    category: "Rave",
    date: "Feb 22, 2026",
    venue: "Muri Okunola Park, VI",
    image: "/images/portfolio/event-4.jpg",
  },
];

const PORTFOLIO_MOMENTS = [
  {
    id: "moment-1",
    title: "Main Stage Light Show & Pyrotechnics",
    event: "Lagos Live Fest",
    venue: "Landmark Beach, VI",
    image: "/images/portfolio/event-1.jpg",
  },
  {
    id: "moment-2",
    title: "Acoustic Solo Performance",
    event: "Afrobeat Sessions",
    venue: "Hard Rock Cafe, Lagos",
    image: "/images/portfolio/event-2.jpg",
  },
  {
    id: "moment-3",
    title: "Arena Stage Setup & Lighting",
    event: "Phase 4 Tour",
    venue: "Eko Convention Centre",
    image: "/images/portfolio/event-3.jpg",
  },
  {
    id: "moment-4",
    title: "Crowd Energy & Live Fan Zone",
    event: "Mainland Rave",
    venue: "Muri Okunola Park, Lagos",
    image: "/images/portfolio/event-4.jpg",
  },
  {
    id: "moment-5",
    title: "VIP Backstage & Soundcheck",
    event: "After Dark Nights",
    venue: "Lagos Waterfront",
    image: "/images/portfolio/event-5.jpg",
  },
  {
    id: "moment-6",
    title: "Headline Artist Performance",
    event: "Sound & Style Live",
    venue: "Balmoral Hall, Lagos",
    image: "/images/portfolio/event-6.jpg",
  },
];

export default async function HomePage() {
  let topEvents: Array<{
    id: string;
    title: string;
    slug: string;
    category: string;
    startsAt: Date | string;
    endsAt?: Date | string;
    countdownEnabled?: boolean;
    venue?: string | null;
    city?: string | null;
    isOnline: boolean;
    bannerUrl?: string | null;
    ticketTypes?: Array<{
      price: string | number;
      availableCapacity: number;
      totalCapacity: number;
    }>;
  }> = [];

  let pastEvents: Array<{
    id: string;
    title: string;
    category: string;
    date: string;
    venue: string;
    image: string;
  }> = [];

  try {
    const [result, concluded, disabledCountdownIds] = await Promise.all([
      EventService.getPublicEvents({ pageSize: 6 }),
      EventService.getPastEvents(12),
      getCountdownDisabledEventIds(),
    ]);
    if (result && Array.isArray(result.events)) {
      topEvents = result.events.map((ev) => ({
        ...ev,
        startsAt: ev.startsAt.toISOString(),
        endsAt: ev.endsAt.toISOString(),
        countdownEnabled: !disabledCountdownIds.has(ev.id),
        bannerUrl: toPublicBannerUrl(ev.bannerUrl, ev.slug, ev.updatedAt),
      })) as unknown as typeof topEvents;
    }
    if (Array.isArray(concluded) && concluded.length > 0) {
      pastEvents = concluded.map((ev) => ({
        id: ev.id,
        title: ev.title,
        category: ev.category,
        date: formatEventDate(ev.startsAt, {
          month: "short",
          day: "2-digit",
          year: "numeric",
        }),
        venue: ev.isOnline
          ? "Online Event"
          : ev.venue || ev.city || "Lagos, Nigeria",
        image:
          toPublicBannerUrl(ev.bannerUrl, ev.slug, ev.updatedAt) ||
          "/images/portfolio/event-1.jpg",
      }));
    }
  } catch (err) {
    console.error("Failed to fetch homepage events:", err);
  }

  const displayPastEvents =
    pastEvents.length > 0 ? pastEvents : RECENT_CONCLUDED_EVENTS;

  const displayEvents =
    topEvents.length > 0
      ? topEvents
      : [
          {
            id: "sample-1",
            title: "After Dark Live Concert",
            slug: "events",
            category: "Concert",
            startsAt: new Date(Date.now() + 86400000 * 5).toISOString(),
            venue: "Eko Hotel Convention Centre",
            city: "Lagos",
            isOnline: false,
            bannerUrl: "/images/hero-1.jpg",
            ticketTypes: [
              { price: 15000, availableCapacity: 15, totalCapacity: 100 },
            ],
          },
          {
            id: "sample-2",
            title: "Lagos Sound & Culture Night",
            slug: "events",
            category: "Festival",
            startsAt: new Date(Date.now() + 86400000 * 12).toISOString(),
            venue: "Landmark Beach Resort",
            city: "Lagos",
            isOnline: false,
            bannerUrl: "/images/hero-bg.jpg",
            ticketTypes: [
              { price: 10000, availableCapacity: 0, totalCapacity: 200 },
            ],
          },
          {
            id: "sample-3",
            title: "AfroTech Summit 2026",
            slug: "events",
            category: "Conference",
            startsAt: new Date(Date.now() + 86400000 * 20).toISOString(),
            venue: "Civic Centre, Victoria Island",
            city: "Lagos",
            isOnline: false,
            bannerUrl: "/images/hero-2.jpg",
            ticketTypes: [
              { price: 25000, availableCapacity: 40, totalCapacity: 250 },
            ],
          },
        ];

  return (
    <div className="min-h-screen bg-paper text-ink-soft flex flex-col">
      <Navbar />

      <main className="flex-1 flex flex-col -mt-16 md:-mt-18 lg:-mt-20">
        {/* Hero: Stage Image Background + Dark Overlay */}
        <section className="relative overflow-hidden border-b border-white/10 bg-plate text-white pt-28 sm:pt-36 lg:pt-44 pb-20 sm:pb-28 lg:pb-36">
          {/* Background image & dark overlay covering both header and hero */}
          <div className="absolute inset-0 z-0">
            <Image
              src="/images/hero-bg.jpg"
              alt="JMBTicket Live Concert Stage"
              fill
              className="object-cover object-center"
              priority
            />
            {/* Light overlay – let the stage energy show */}
            <div className="absolute inset-0 bg-black/40" />
            <div className="absolute inset-0 bg-gradient-to-t from-plate via-black/20 to-transparent" />
          </div>

          <div className="v2-container relative z-10">
            <div className="max-w-3xl space-y-7 animate-fade-up">
              <h1 className="font-display text-4xl sm:text-6xl lg:text-7xl font-extrabold tracking-tight text-white leading-[1.05] drop-shadow-[0_2px_12px_rgba(0,0,0,0.9)]">
                Discover live events.
                <span className="block text-amber font-bold mt-2">
                  Own every moment.
                </span>
              </h1>

              <p className="text-lg sm:text-xl text-white/90 max-w-2xl leading-relaxed drop-shadow-[0_1px_6px_rgba(0,0,0,0.85)]">
                Browse concerts, conferences, festivals, and curated experiences, or launch your own event with verified Paystack payouts and instant QR check-ins.
              </p>

              <div className="flex flex-wrap items-center gap-4 pt-2">
                <Link
                  href="/events"
                  className="btn-v2 btn-v2--primary btn-v2--lg rounded-full shadow-gold hover:scale-[1.02] transition-all"
                >
                  <span>Explore Events</span>
                  <svg
                    className="w-4 h-4"
                    viewBox="0 0 20 20"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                  >
                    <path
                      d="M4 10h12M10 4l6 6-6 6"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </Link>

                <Link
                  href="/organizer/dashboard"
                  className="btn-v2 btn-v2--outline btn-v2--lg rounded-full !bg-black/40 !text-white !border-white/35 hover:!bg-black/60 hover:!border-white/60 backdrop-blur-md shadow-lg"
                >
                  Host an Event
                </Link>
              </div>
            </div>
          </div>
        </section>

        {/* Top Upcoming Events: Horizontal Sideways Scroll */}
        <section className="py-16 sm:py-24 bg-paper border-b border-line overflow-hidden">
          <div className="v2-container space-y-8">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
              <div className="space-y-2 max-w-xl">
                <span className="text-xs font-bold uppercase tracking-wider text-accent">
                  Curated Selection
                </span>
                <h2 className="font-display text-3xl sm:text-4xl font-extrabold text-ink tracking-tight">
                  Top Upcoming Events
                </h2>
                <p className="text-sm sm:text-base text-ink-muted">
                  Discover top sold and trending concerts, festivals, and live experiences.
                </p>
              </div>

              <Link
                href="/events"
                className="btn-v2 btn-v2--ink btn-v2--sm rounded-full self-start sm:self-auto shadow-subtle hover:scale-[1.02] transition-all"
              >
                <span>View All Events</span>
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M14 5l7 7m0 0l-7 7m7-7H3" />
                </svg>
              </Link>
            </div>

            {/* Mobile Horizontal Swipe / Desktop 3-Column Grid (Zero Scrollbar) */}
            <div className="flex gap-6 overflow-x-auto pb-4 pt-1 snap-x snap-mandatory scrollbar-none -mx-4 px-4 sm:mx-0 sm:px-0 lg:grid lg:grid-cols-3 lg:overflow-visible lg:pb-0">
              {displayEvents.map((event) => {
                const prices =
                  event.ticketTypes?.map((t) =>
                    typeof t.price === "string" ? parseFloat(t.price) : Number(t.price)
                  ) || [];
                const lowestPrice = prices.length > 0 ? Math.min(...prices) : null;
                const totalAvailable =
                  event.ticketTypes?.reduce((acc, t) => acc + (t.availableCapacity || 0), 0) ?? 1;
                const isSoldOut = totalAvailable === 0;

                return (
                  <Link
                    key={event.id}
                    href={`/events/${event.slug}`}
                    className="group relative rounded-2xl overflow-hidden w-[290px] sm:w-[320px] md:w-[350px] lg:w-full aspect-[4/5] flex-shrink-0 snap-start border border-line-strong shadow-subtle hover:shadow-2xl hover:-translate-y-1 transition-all duration-300 flex flex-col justify-end"
                  >
                    {/* Full Card Banner Image */}
                    {event.bannerUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={event.bannerUrl}
                        alt={event.title}
                        className="absolute inset-0 w-full h-full object-cover group-hover:scale-105 transition-transform duration-700 ease-out"
                      />
                    ) : (
                      <div className="absolute inset-0 w-full h-full bg-gradient-to-br from-plate to-plate-alt flex items-center justify-center text-5xl opacity-40">
                        🎟️
                      </div>
                    )}

                    {/* Tix Africa style dark overlay: sits above flyer, under all text */}
                    <div
                      className="absolute inset-0 pointer-events-none transition-opacity duration-300"
                      style={{
                        background:
                          "linear-gradient(360deg, rgba(0,0,0,0.96) 0%, rgba(0,0,0,0.85) 32%, rgba(0,0,0,0.35) 70%, rgba(0,0,0,0.20) 100%)",
                      }}
                    />

                    {/* Top Labels: category + sold out / live countdown */}
                    <div className="absolute top-3.5 inset-x-3.5 flex items-center justify-between gap-2 z-10 pointer-events-none">
                      <span className="text-xs font-bold uppercase tracking-wider text-white drop-shadow-md">
                        {event.category}
                      </span>
                      {isSoldOut ? (
                        <span className="text-xs font-bold uppercase tracking-wider text-critical drop-shadow-md">
                          Sold Out
                        </span>
                      ) : (
                        <EventCountdown
                          startsAt={
                            typeof event.startsAt === "string"
                              ? event.startsAt
                              : event.startsAt.toISOString()
                          }
                          endsAt={
                            event.endsAt
                              ? typeof event.endsAt === "string"
                                ? event.endsAt
                                : event.endsAt.toISOString()
                              : undefined
                          }
                          enabled={event.countdownEnabled !== false}
                          variant="badge"
                        />
                      )}
                    </div>

                    {/* Text Sitting Over Flyer & Dark Overlay */}
                    <div className="relative z-10 p-4 space-y-1.5 text-white">
                      {/* Date & Time */}
                      <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber">
                        <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeWidth={2}
                            d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"
                          />
                        </svg>
                        <span>
                          {formatEventDate(event.startsAt, {
                            weekday: "short",
                            month: "short",
                            day: "numeric",
                          })}
                        </span>
                        <span>•</span>
                        <span>
                          {formatEventTime(event.startsAt)}
                        </span>
                      </div>

                      {/* Title */}
                      <h3 className="font-display font-bold text-white text-sm sm:text-base group-hover:text-amber transition-colors line-clamp-2 leading-snug drop-shadow-sm">
                        {event.title}
                      </h3>

                      {/* Location / Venue */}
                      <p className="text-xs text-white/75 flex items-center gap-1.5 truncate">
                        <svg
                          className="w-3.5 h-3.5 flex-shrink-0 text-white/50"
                          fill="none"
                          viewBox="0 0 24 24"
                          stroke="currentColor"
                        >
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeWidth={2}
                            d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z"
                          />
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeWidth={2}
                            d="M15 11a3 3 0 11-6 0 3 3 0 016 0z"
                          />
                        </svg>
                        <span className="truncate">
                          {event.isOnline
                            ? "Virtual Broadcast"
                            : [event.venue, event.city].filter(Boolean).join(", ") ||
                              "Venue TBA"}
                        </span>
                      </p>

                      {/* Footer Price */}
                      <div className="pt-2 border-t border-white/15 flex items-center justify-between text-xs">
                        <span className="text-white/60">From</span>
                        <strong className="text-sm font-extrabold text-amber">
                          {lowestPrice !== null
                            ? lowestPrice === 0
                              ? "Free Admission"
                              : `₦${lowestPrice.toLocaleString("en-US")}`
                            : "TBA"}
                        </strong>
                      </div>
                    </div>
                  </Link>
                );
              })}
            </div>

            {/* Show More Button */}
            <div className="text-center pt-4">
              <Link
                href="/events"
                className="btn-v2 btn-v2--primary btn-v2--lg rounded-full shadow-gold hover:scale-[1.02] transition-all inline-flex items-center gap-2"
              >
                <span>Show More Events</span>
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 8l4 4m0 0l-4 4m4-4H3" />
                </svg>
              </Link>
            </div>
          </div>
        </section>

        {/* Feature Highlights: Linear Precision + Stripe Polish */}
        <section className="py-16 sm:py-24 bg-paper-alt border-b border-line">
          <div className="v2-container">
            <div className="max-w-2xl mx-auto text-center space-y-3 mb-14">
              <span className="text-xs font-bold uppercase tracking-wider text-ink-muted">
                Platform Architecture
              </span>
              <h2 className="font-display text-3xl sm:text-4xl font-bold text-ink">
                Engineered for precision, designed for impact.
              </h2>
              <p className="text-sm sm:text-base text-ink-muted">
                Every workflow from checkout to gate scanning and financial reporting built with clarity and speed.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <div className="card-v2 p-7 space-y-3.5 bg-paper">
                <div className="w-10 h-10 rounded-lg bg-plate text-amber border border-amber/30 flex items-center justify-center font-display font-extrabold text-sm shadow-sm">
                  01
                </div>
                <h3 className="font-display text-lg font-bold text-ink">
                  Full Event Lifecycle
                </h3>
                <p className="text-sm text-ink-muted leading-relaxed">
                  Draft, publish, and manage ticket tiers with strict capacity reservations, configurable fee bearers, and zero overselling.
                </p>
              </div>

              <div className="card-v2 p-7 space-y-3.5 bg-paper">
                <div className="w-10 h-10 rounded-lg bg-plate text-amber border border-amber/30 flex items-center justify-center font-display font-extrabold text-sm shadow-sm">
                  02
                </div>
                <h3 className="font-display text-lg font-bold text-ink">
                  Verified Paystack Splits
                </h3>
                <p className="text-sm text-ink-muted leading-relaxed">
                  Server-verified Paystack payments, transparent NGN kobo accounting, and real-time organizer financial dashboards.
                </p>
              </div>

              <div className="card-v2 p-7 space-y-3.5 bg-paper">
                <div className="w-10 h-10 rounded-lg bg-plate text-amber border border-amber/30 flex items-center justify-center font-display font-extrabold text-sm shadow-sm">
                  03
                </div>
                <h3 className="font-display text-lg font-bold text-ink">
                  Instant QR Check-In
                </h3>
                <p className="text-sm text-ink-muted leading-relaxed">
                  Cryptographically signed passes with dedicated staff scanner views and duplicate-entry protection at every gate.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* High-Contrast Black & Gold CTA */}
        <section className="py-20 bg-plate text-white relative overflow-hidden">
          <div className="v2-container text-center space-y-6 max-w-3xl mx-auto relative z-10">
            <span className="text-xs font-bold uppercase tracking-wider text-amber">
              For Organizers
            </span>
            <h2 className="font-display text-3xl sm:text-5xl font-extrabold text-white leading-tight">
              Ready to launch your next sold-out event?
            </h2>
            <p className="text-plate-soft text-base leading-relaxed max-w-xl mx-auto">
              Create your event in minutes, connect your verified Paystack subaccount, and monitor every ticket and naira in real time.
            </p>
            <div className="pt-2 flex flex-wrap justify-center gap-3">
              <Link
                href="/organizer/events/new"
                className="btn-v2 btn-v2--primary btn-v2--lg rounded-full"
              >
                Create Your Event
              </Link>
              <Link
                href="/events"
                className="btn-v2 btn-v2--outline btn-v2--lg rounded-full !bg-transparent !text-white !border-white/20 hover:!border-amber"
              >
                Browse Marketplace
              </Link>
            </div>
          </div>
        </section>

        {/* Recent Events Showcase: Concluded Experiences (Exhibition Only - Cannot be booked) */}
        <section className="py-16 sm:py-24 bg-paper border-b border-line overflow-hidden">
          <div className="v2-container space-y-8">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
              <div className="space-y-2 max-w-xl">
                <span className="text-xs font-bold uppercase tracking-wider text-accent">
                  Event Archive
                </span>
                <h2 className="font-display text-3xl sm:text-4xl font-extrabold text-ink tracking-tight">
                  Recent Events
                </h2>
                <p className="text-sm sm:text-base text-ink-muted">
                  A look back at recent concerts, showcases, and festivals powered by JMBTicket. These events are concluded and for exhibition only.
                </p>
              </div>

              <div className="hidden sm:flex items-center gap-2 text-xs font-semibold text-ink-muted">
                <span className="w-2 h-2 rounded-full bg-amber" />
                <span>Exhibition Only</span>
              </div>
            </div>

            {/* Horizontal Scrollable Concluded Cards Container */}
            <div className="flex gap-6 overflow-x-auto pb-4 pt-1 snap-x snap-mandatory scrollbar-none -mx-4 px-4 sm:mx-0 sm:px-0">
              {displayPastEvents.map((event) => (
                <div
                  key={event.id}
                  className="group relative rounded-2xl overflow-hidden w-[290px] sm:w-[320px] md:w-[350px] aspect-[4/5] flex-shrink-0 snap-start border border-line-strong shadow-subtle flex flex-col justify-end select-none cursor-default"
                >
                  {/* Card Image */}
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={event.image}
                    alt={event.title}
                    className="absolute inset-0 w-full h-full object-cover transition-transform duration-700 ease-out group-hover:scale-105"
                  />

                  {/* Tix Africa style dark overlay: sits above flyer, under all text */}
                  <div
                    className="absolute inset-0 pointer-events-none transition-opacity duration-300"
                    style={{
                      background:
                        "linear-gradient(360deg, rgba(0,0,0,0.96) 0%, rgba(0,0,0,0.85) 32%, rgba(0,0,0,0.35) 70%, rgba(0,0,0,0.20) 100%)",
                    }}
                  />

                  {/* Top Labels: Category & Concluded Tag */}
                  <div className="absolute top-3.5 inset-x-3.5 flex items-center justify-between z-10 pointer-events-none">
                    <span className="text-xs font-bold uppercase tracking-wider text-white drop-shadow-md">
                      {event.category}
                    </span>
                    <span className="text-[10px] font-bold uppercase tracking-wider text-amber bg-black/65 backdrop-blur-sm px-2.5 py-1 rounded-full border border-amber/35 shadow-sm">
                      Concluded
                    </span>
                  </div>

                  {/* Text Sitting Over Flyer & Dark Overlay */}
                  <div className="relative z-10 p-4 space-y-1.5 text-white">
                    {/* Date */}
                    <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber">
                      <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth={2}
                          d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"
                        />
                      </svg>
                      <span>{event.date}</span>
                    </div>

                    {/* Title */}
                    <h3 className="font-display font-bold text-white text-sm sm:text-base line-clamp-2 leading-snug drop-shadow-sm">
                      {event.title}
                    </h3>

                    {/* Location */}
                    <p className="text-xs text-white/75 flex items-center gap-1.5 truncate">
                      <svg className="w-3.5 h-3.5 flex-shrink-0 text-white/50" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" />
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" />
                      </svg>
                      <span className="truncate">{event.venue}</span>
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Portfolio Section: Past Event Photography & Moments */}
        <section className="py-16 sm:py-24 bg-paper-alt border-b border-line">
          <div className="v2-container space-y-10">
            <div className="max-w-2xl space-y-2">
              <span className="text-xs font-bold uppercase tracking-wider text-accent">
                Visual Portfolio
              </span>
              <h2 className="font-display text-3xl sm:text-4xl font-extrabold text-ink tracking-tight">
                Moments From The Stage &amp; Crowd
              </h2>
              <p className="text-sm sm:text-base text-ink-muted">
                Unforgettable atmospheres, packed arenas, and high-energy festival productions brought to life across Nigeria.
              </p>
            </div>

            {/* Photo Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {PORTFOLIO_MOMENTS.map((item) => (
                <div
                  key={item.id}
                  className="group relative rounded-2xl overflow-hidden aspect-[4/3] bg-plate border border-line-strong shadow-subtle hover:shadow-xl transition-all duration-300"
                >
                  <Image
                    src={item.image}
                    alt={item.title}
                    fill
                    sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw"
                    className="object-cover group-hover:scale-105 transition-transform duration-700 ease-out"
                  />

                  {/* Gradient Overlay with Caption */}
                  <div
                    className="absolute inset-0 flex flex-col justify-end p-5 text-white"
                    style={{
                      background:
                        "linear-gradient(to top, rgba(0,0,0,0.85) 0%, rgba(0,0,0,0.40) 50%, transparent 100%)",
                    }}
                  >
                    <span className="text-[11px] font-bold uppercase tracking-widest text-amber">
                      {item.event}
                    </span>
                    <h4 className="font-display text-sm sm:text-base font-bold text-white drop-shadow-sm leading-snug mt-0.5">
                      {item.title}
                    </h4>
                    <p className="text-xs text-white/70 flex items-center gap-1 mt-1">
                      <svg className="w-3.5 h-3.5 flex-shrink-0 text-white/50" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" />
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" />
                      </svg>
                      <span className="truncate">{item.venue}</span>
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Tags & Wristbands Section */}
        <section id="tags" className="py-16 sm:py-24 bg-paper border-b border-line scroll-mt-20">
          <div className="v2-container space-y-10">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
              <div className="max-w-2xl space-y-2">
                <span className="text-xs font-bold uppercase tracking-wider text-accent">
                  Event Wristbands &amp; Tags
                </span>
                <h2 className="font-display text-3xl sm:text-4xl font-extrabold text-ink tracking-tight">
                  Buy Custom Wristbands &amp; Access Tags
                </h2>
                <p className="text-sm sm:text-base text-ink-muted">
                  Need physical wristbands for VIP tiers, backstage passes, or rapid gate control? Order custom-branded event tags tailored to your crowd size.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3 shrink-0">
                <Link
                  href="/tags/order"
                  className="btn-v2 btn-v2--primary rounded-full shrink-0"
                >
                  Order Wristbands Online →
                </Link>
                <a
                  href="https://wa.me/2349095060137?text=Hello%20JMBTicket%2C%20I%20would%20like%20to%20order%20custom%20event%20wristbands%20%26%20tags."
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn-v2 btn-v2--outline rounded-full shrink-0"
                >
                  Order via WhatsApp
                </a>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <div className="card-v2 overflow-hidden bg-paper-alt flex flex-col">
                <div className="relative aspect-[4/3] w-full bg-paper-deep overflow-hidden border-b border-line">
                  <Image
                    src="/images/tags/tag-5.jpeg"
                    alt="Tyvek and Paper Event Wristbands"
                    fill
                    sizes="(max-width: 768px) 100vw, 33vw"
                    className="object-cover hover:scale-105 transition-transform duration-500"
                  />
                </div>
                <div className="p-6 space-y-2.5 flex-1 flex flex-col justify-between">
                  <div className="space-y-2">
                    <span className="badge-v2 badge-v2--amber">Single-Day Events</span>
                    <h3 className="font-display text-lg font-bold text-ink">
                      Tyvek &amp; Paper Wristbands
                    </h3>
                    <p className="text-xs sm:text-sm text-ink-soft leading-relaxed">
                      Waterproof, tear-resistant, tamper-evident bands with custom event printing and sequential numbering for concerts and nightlife.
                    </p>
                  </div>
                  <div className="pt-3 border-t border-line flex items-center justify-between">
                    <div>
                      <span className="font-display text-base font-extrabold text-ink block">
                        ₦8,500
                      </span>
                      <span className="text-[11px] text-ink-muted">Pack of 100 bands</span>
                    </div>
                    <Link
                      href="/tags/order?product=tyvek-pack"
                      className="btn-v2 btn-v2--outline btn-v2--sm"
                    >
                      Buy Online →
                    </Link>
                  </div>
                </div>
              </div>

              <div className="card-v2 overflow-hidden bg-paper-alt flex flex-col">
                <div className="relative aspect-[4/3] w-full bg-paper-deep overflow-hidden border-b border-line">
                  <Image
                    src="/images/tags/tag-4.jpeg"
                    alt="Custom Woven Fabric Wristbands"
                    fill
                    sizes="(max-width: 768px) 100vw, 33vw"
                    className="object-cover hover:scale-105 transition-transform duration-500"
                  />
                </div>
                <div className="p-6 space-y-2.5 flex-1 flex flex-col justify-between">
                  <div className="space-y-2">
                    <span className="badge-v2 badge-v2--neutral">VIP &amp; Festivals</span>
                    <h3 className="font-display text-lg font-bold text-ink">
                      Custom Woven Fabric Bands
                    </h3>
                    <p className="text-xs sm:text-sm text-ink-soft leading-relaxed">
                      Premium custom-branded fabric bands with one-way black security locks for VIP tables, backstage access, and festivals.
                    </p>
                  </div>
                  <div className="pt-3 border-t border-line flex items-center justify-between">
                    <div>
                      <span className="font-display text-base font-extrabold text-ink block">
                        ₦25,000
                      </span>
                      <span className="text-[11px] text-ink-muted">Pack of 50 bands</span>
                    </div>
                    <Link
                      href="/tags/order?product=woven-fabric"
                      className="btn-v2 btn-v2--outline btn-v2--sm"
                    >
                      Buy Online →
                    </Link>
                  </div>
                </div>
              </div>

              <div className="card-v2 overflow-hidden bg-paper-alt flex flex-col">
                <div className="relative aspect-[4/3] w-full bg-paper-deep overflow-hidden border-b border-line">
                  <Image
                    src="/images/tags/tag-6.jpg"
                    alt="Color-Coded Tiered Event Wristbands"
                    fill
                    sizes="(max-width: 768px) 100vw, 33vw"
                    className="object-cover hover:scale-105 transition-transform duration-500"
                  />
                </div>
                <div className="p-6 space-y-2.5 flex-1 flex flex-col justify-between">
                  <div className="space-y-2">
                    <span className="badge-v2 badge-v2--positive">Tiered Access</span>
                    <h3 className="font-display text-lg font-bold text-ink">
                      Color-Coded Access Bands
                    </h3>
                    <p className="text-xs sm:text-sm text-ink-soft leading-relaxed">
                      Vibrant multi-color satin &amp; locking bands to separate Regular, VIP, VVIP, and Staff zones at a glance.
                    </p>
                  </div>
                  <div className="pt-3 border-t border-line flex items-center justify-between">
                    <div>
                      <span className="font-display text-base font-extrabold text-ink block">
                        ₦18,000
                      </span>
                      <span className="text-[11px] text-ink-muted">Pack of 50 bands</span>
                    </div>
                    <Link
                      href="/tags/order?product=color-coded"
                      className="btn-v2 btn-v2--outline btn-v2--sm"
                    >
                      Buy Online →
                    </Link>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
