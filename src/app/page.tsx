import Link from "next/link";
import Image from "next/image";
import { Navbar } from "@/components/navigation/navbar";

export default function HomePage() {
  return (
    <div className="min-h-screen bg-paper text-ink-soft flex flex-col">
      <Navbar />

      <main className="flex-1 flex flex-col -mt-16 md:-mt-18 lg:-mt-20">
        {/* Hero: Stage Image Background + Dark Overlay + Apple/Samsung Bold Imagery */}
        <section className="relative overflow-hidden border-b border-white/10 bg-plate text-white pt-24 sm:pt-32 lg:pt-36 pb-16 sm:pb-24 lg:pb-32">
          {/* Background image & dark overlay covering both header and hero */}
          <div className="absolute inset-0 z-0">
            <Image
              src="/images/hero-bg.jpg"
              alt="JMBTicket Live Concert Stage"
              fill
              className="object-cover object-center scale-105"
              priority
            />
            {/* Dark overlay above it */}
            <div className="absolute inset-0 bg-black/75 backdrop-blur-[1px]" />
            <div className="absolute inset-0 bg-gradient-to-t from-plate via-plate/50 to-black/70" />
          </div>

          <div className="v2-container relative z-10">
            <div className="grid gap-12 lg:grid-cols-12 lg:items-center">
              {/* Left Column */}
              <div className="lg:col-span-7 space-y-7 animate-fade-up">
                <div className="inline-flex items-center gap-2 px-3.5 py-1.5 text-[11px] font-bold tracking-wider uppercase text-amber bg-amber/15 border border-amber/40 rounded-full backdrop-blur-sm">
                  <span className="w-2 h-2 rounded-full bg-amber animate-pulse" />
                  Live Ticketing &amp; Event Platform
                </div>

                <h1 className="font-display text-4xl sm:text-6xl lg:text-[4.25rem] font-extrabold tracking-tight text-white leading-[1.03]">
                  Discover live events.
                  <span className="block text-amber font-bold mt-1">
                    Own every moment.
                  </span>
                </h1>

                <p className="text-base sm:text-lg text-white/85 max-w-xl leading-relaxed">
                  Browse concerts, conferences, festivals, and curated experiences—or launch your own event with verified Paystack payouts and instant QR check-ins.
                </p>

                <div className="flex flex-wrap items-center gap-3.5 pt-1">
                  <Link
                    href="/events"
                    className="btn-v2 btn-v2--primary btn-v2--lg"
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
                    className="btn-v2 btn-v2--outline btn-v2--lg !bg-white/10 !text-white !border-white/25 hover:!bg-white/20 hover:!border-white/40 backdrop-blur-sm"
                  >
                    Host an Event
                  </Link>
                </div>

                <div className="pt-6 flex flex-wrap items-center gap-x-8 gap-y-2 text-xs font-medium text-white/80 border-t border-white/15">
                  <div className="flex items-center gap-2">
                    <span className="w-4 h-4 rounded-full bg-amber/20 text-amber flex items-center justify-center font-bold text-[10px]">
                      ✓
                    </span>
                    Cryptographic QR Passes
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="w-4 h-4 rounded-full bg-amber/20 text-amber flex items-center justify-center font-bold text-[10px]">
                      ✓
                    </span>
                    Verified Paystack Subaccounts
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="w-4 h-4 rounded-full bg-amber/20 text-amber flex items-center justify-center font-bold text-[10px]">
                      ✓
                    </span>
                    Transparent Fee Breakdown
                  </div>
                </div>
              </div>

              {/* Right Column: Featured Event Card with glassmorphism */}
              <div className="lg:col-span-5 relative">
                <div className="relative rounded-2xl overflow-hidden bg-plate/90 border border-white/20 shadow-2xl aspect-[4/3] sm:aspect-[5/4] lg:aspect-[4/5] group backdrop-blur-sm">
                  <Image
                    src="/images/hero-1.jpg"
                    alt="JMBTicket Live Events"
                    fill
                    className="object-cover group-hover:scale-105 transition-transform duration-700 ease-out"
                    priority
                    sizes="(max-width: 1024px) 100vw, 40vw"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-plate via-plate/25 to-transparent pointer-events-none" />
                  <div className="absolute bottom-5 left-5 right-5 p-4 rounded-xl bg-black/60 backdrop-blur-md border border-white/15 text-white pointer-events-none">
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <span className="badge-v2 badge-v2--amber">Featured</span>
                      <span className="text-[11px] font-semibold text-amber uppercase tracking-wider">
                        Instant Entry
                      </span>
                    </div>
                    <p className="font-display font-bold text-lg leading-tight text-white">
                      Unforgettable live experiences.
                    </p>
                    <p className="text-xs text-white/75 mt-1">
                      Curated concerts, summits, and cultural nights powered by JMBTickets.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Feature Highlights: Linear Precision + Stripe Polish */}
        <section className="py-16 sm:py-24 bg-paper-alt border-b border-line">
          <div className="v2-container">
            <div className="max-w-2xl mx-auto text-center space-y-3 mb-14">
              <span className="badge-v2 badge-v2--neutral">Platform Architecture</span>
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
            <span className="badge-v2 badge-v2--amber">For Organizers</span>
            <h2 className="font-display text-3xl sm:text-5xl font-extrabold text-white leading-tight">
              Ready to launch your next sold-out event?
            </h2>
            <p className="text-plate-soft text-base leading-relaxed max-w-xl mx-auto">
              Create your event in minutes, connect your verified Paystack subaccount, and monitor every ticket and naira in real time.
            </p>
            <div className="pt-2 flex flex-wrap justify-center gap-3">
              <Link
                href="/organizer/events/new"
                className="btn-v2 btn-v2--primary btn-v2--lg"
              >
                Create Your Event
              </Link>
              <Link
                href="/events"
                className="btn-v2 btn-v2--outline btn-v2--lg !bg-transparent !text-white !border-white/20 hover:!border-amber"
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
