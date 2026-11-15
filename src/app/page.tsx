import Link from "next/link";
import Image from "next/image";
import { Navbar } from "@/components/navigation/navbar";

export default function HomePage() {
  return (
    <div className="min-h-screen bg-paper text-ink-soft flex flex-col">
      <Navbar />

      <main className="flex-1 flex flex-col">
        {/* Editorial Hero Section */}
        <section className="relative overflow-hidden border-b border-line bg-paper py-16 sm:py-24 lg:py-28">
          <div className="v2-container">
            <div className="grid gap-12 lg:grid-cols-12 lg:items-center">
              {/* Left Column: Editorial Headline & Actions */}
              <div className="lg:col-span-7 space-y-6">
                <div className="inline-flex items-center gap-2 px-3 py-1 text-xs font-bold tracking-wider uppercase text-accent bg-amber-tint border border-amber/30 rounded-xs">
                  <span className="w-2 h-2 rounded-full bg-amber animate-pulse" />
                  Live Event Platform
                </div>

                <h1 className="font-display text-4xl sm:text-6xl lg:text-7xl font-extrabold tracking-tight text-ink leading-[1.02]">
                  Discover events, buy tickets, and experience the moment.
                </h1>

                <p className="text-lg sm:text-xl text-ink-soft max-w-xl leading-relaxed">
                  The modern event ticketing marketplace. Browse live music,
                  conferences, festivals, and parties — or build and sell out
                  your own events with instant check-ins.
                </p>

                <div className="flex flex-wrap items-center gap-3 pt-2">
                  <Link
                    href="/events"
                    className="btn-v2 btn-v2--primary btn-v2--lg"
                  >
                    <span>Browse All Events</span>
                    <svg
                      className="w-4 h-4 ml-1"
                      viewBox="0 0 20 20"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                    >
                      <path d="M4 10h12M10 4l6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </Link>

                  <Link
                    href="/organizer/dashboard"
                    className="btn-v2 btn-v2--outline btn-v2--lg"
                  >
                    Organizer Dashboard
                  </Link>
                </div>

                <div className="pt-4 flex items-center gap-6 text-xs text-ink-muted border-t border-line">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-ink">✓</span> Instant QR Check-in
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-ink">✓</span> Direct Payouts
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-ink">✓</span> 0 Hidden Fees
                  </div>
                </div>
              </div>

              {/* Right Column: Authentic Photography Hero Asset */}
              <div className="lg:col-span-5 relative">
                <div className="relative rounded-md overflow-hidden border border-line-strong shadow-sm bg-paper-deep aspect-[4/3] sm:aspect-[5/4] lg:aspect-[4/5]">
                  <Image
                    src="/images/hero-1.jpg"
                    alt="JMBTicket Live Events"
                    fill
                    className="object-cover"
                    priority
                    sizes="(max-width: 1024px) 100vw, 40vw"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-plate/80 via-transparent to-transparent pointer-events-none" />
                  <div className="absolute bottom-5 left-5 right-5 text-white pointer-events-none">
                    <span className="badge-v2 badge-v2--amber mb-2">Featured</span>
                    <p className="font-display font-bold text-lg leading-tight text-white">
                      Unforgettable live experiences.
                    </p>
                    <p className="text-xs text-white/80 mt-0.5">
                      Thousands of events hosted on JMBTicket.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Feature Highlights Grid */}
        <section className="py-16 sm:py-20 bg-paper-alt border-b border-line">
          <div className="v2-container">
            <div className="max-w-2xl mx-auto text-center space-y-3 mb-12">
              <span className="badge-v2 badge-v2--neutral">Platform Architecture</span>
              <h2 className="font-display text-3xl sm:text-4xl font-bold text-ink">
                Built for organizers, loved by attendees.
              </h2>
              <p className="text-sm text-ink-soft">
                Everything you need to publish, manage, and scale your event ticketing operations seamlessly.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <div className="card-v2 p-6 space-y-3 bg-paper">
                <div className="w-10 h-10 rounded-sm bg-amber-soft border border-amber/40 flex items-center justify-center text-ink font-bold">
                  01
                </div>
                <h3 className="font-display text-lg font-bold text-ink">Full Event Lifecycle</h3>
                <p className="text-sm text-ink-soft leading-relaxed">
                  Draft, publish, reschedule, or cancel events with strict date validations, SEO slug generation, and real-time status guards.
                </p>
              </div>

              <div className="card-v2 p-6 space-y-3 bg-paper">
                <div className="w-10 h-10 rounded-sm bg-amber-soft border border-amber/40 flex items-center justify-center text-ink font-bold">
                  02
                </div>
                <h3 className="font-display text-lg font-bold text-ink">Dynamic Ticket Tiers</h3>
                <p className="text-sm text-ink-soft leading-relaxed">
                  Create Early Bird, VIP, Regular, and Free passes with custom booking limits, sales windows, and automated capacity controls.
                </p>
              </div>

              <div className="card-v2 p-6 space-y-3 bg-paper">
                <div className="w-10 h-10 rounded-sm bg-amber-soft border border-amber/40 flex items-center justify-center text-ink font-bold">
                  03
                </div>
                <h3 className="font-display text-lg font-bold text-ink">Enterprise Isolation</h3>
                <p className="text-sm text-ink-soft leading-relaxed">
                  Strict server-side role-based access control guarantees organizers only view and administer their own events and attendees.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Call to Action Banner */}
        <section className="py-16 bg-plate text-white">
          <div className="v2-container text-center space-y-6 max-w-3xl mx-auto">
            <span className="badge-v2 badge-v2--amber">Host Your Event</span>
            <h2 className="font-display text-3xl sm:text-5xl font-extrabold text-white leading-tight">
              Ready to sell tickets to your next big event?
            </h2>
            <p className="text-plate-soft text-base leading-relaxed">
              Join thousands of organizers creating concerts, conferences, and festivals. Setup takes less than 2 minutes.
            </p>
            <div className="pt-2">
              <Link
                href="/organizer/events/new"
                className="btn-v2 btn-v2--primary btn-v2--lg"
              >
                Create Your Event Now
              </Link>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
