import Link from "next/link";
import Image from "next/image";
import { Navbar } from "@/components/navigation/navbar";
import { EventService } from "@/lib/events/event-service";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  let topEvents: Array<{
    id: string;
    title: string;
    slug: string;
    category: string;
    startsAt: Date | string;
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

  try {
    const result = await EventService.getPublicEvents({ pageSize: 3 });
    if (result && Array.isArray(result.events)) {
      topEvents = result.events as unknown as typeof topEvents;
    }
  } catch (err) {
    console.error("Failed to fetch top events:", err);
  }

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
              className="object-cover object-top sm:object-center"
              priority
            />
            {/* Balanced dark overlay so stage lights are visible and text is crystal clear */}
            <div className="absolute inset-0 bg-black/55" />
            <div className="absolute inset-0 bg-gradient-to-t from-plate via-black/35 to-black/55" />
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
                Browse concerts, conferences, festivals, and curated experiences—or launch your own event with verified Paystack payouts and instant QR check-ins.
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
                <span className="text-xs font-bold uppercase tracking-wider text-accent underline underline-offset-4 decoration-amber">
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

            {/* Horizontal Scrollable Carousel Container */}
            <div className="flex gap-6 overflow-x-auto pb-4 pt-1 snap-x snap-mandatory scrollbar-none -mx-4 px-4 sm:mx-0 sm:px-0">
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
                    className="group relative rounded-2xl overflow-hidden w-[290px] sm:w-[320px] md:w-[350px] aspect-[4/5] flex-shrink-0 snap-start bg-plate border border-line-strong shadow-subtle hover:shadow-2xl hover:-translate-y-1 transition-all duration-300 flex flex-col justify-end"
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

                    {/* Top Labels: Underlined text instead of pill badges */}
                    <div className="absolute top-3.5 inset-x-3.5 flex items-center justify-between z-10 pointer-events-none">
                      <span className="text-xs font-bold uppercase tracking-wider text-white underline underline-offset-4 decoration-amber drop-shadow-md">
                        {event.category}
                      </span>
                      {isSoldOut ? (
                        <span className="text-xs font-bold uppercase tracking-wider text-critical underline underline-offset-4 decoration-critical drop-shadow-md">
                          Sold Out
                        </span>
                      ) : (
                        <span className="text-xs font-bold tracking-wider text-amber underline underline-offset-4 decoration-amber drop-shadow-md">
                          Selling Fast
                        </span>
                      )}
                    </div>

                    {/* Text Sitting Directly on Image with Dark Gradient & Blur */}
                    <div className="relative z-10 p-5 pt-16 bg-gradient-to-t from-black/95 via-black/75 to-transparent backdrop-blur-[2px] space-y-2 text-white">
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
                        <span className="underline underline-offset-2 decoration-amber/50">
                          {new Date(event.startsAt).toLocaleDateString("en-US", {
                            weekday: "short",
                            month: "short",
                            day: "numeric",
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

                      {/* Title */}
                      <h3 className="font-display font-bold text-white text-lg sm:text-xl group-hover:text-amber transition-colors line-clamp-2 leading-snug drop-shadow-sm">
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
                        <strong className="text-base font-extrabold text-amber">
                          {lowestPrice !== null
                            ? lowestPrice === 0
                              ? "Free Admission"
                              : `₦${lowestPrice.toLocaleString()}`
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
              <span className="text-xs font-bold uppercase tracking-wider text-ink-muted underline underline-offset-4 decoration-amber">
                Platform Architecture
              </span>
              <h2 className="font-display text-3xl sm:text-4xl font-bold text-ink">
                Engineered for precision, designed for impact.
              </h2>
              <p className="text-sm sm:text-base text-ink-muted">
                Every workflow—from checkout to gate scanning and financial reporting—built with clarity and speed.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <div className="card-v2 p-7 space-y-3.5 bg-paper">
                <div className="w-10 h-10 rounded-lg bg-plate text-amber-on-dark flex items-center justify-center font-display font-bold text-sm">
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
                <div className="w-10 h-10 rounded-lg bg-plate text-amber-on-dark flex items-center justify-center font-display font-bold text-sm">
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
                <div className="w-10 h-10 rounded-lg bg-plate text-amber-on-dark flex items-center justify-center font-display font-bold text-sm">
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
            <span className="text-xs font-bold uppercase tracking-wider text-amber underline underline-offset-4 decoration-amber/70">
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
      </main>
    </div>
  );
}
