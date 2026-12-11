import type { Metadata } from "next";
import Link from "next/link";
import { Navbar } from "@/components/navigation/navbar";
import { PricingOverviewSection } from "@/components/pricing/pricing-overview-section";
import { APP_CONFIG } from "@/constants";
import { getPublicPricingSummary } from "@/lib/finance/public-pricing";

export const revalidate = 300;

export const metadata: Metadata = {
  title: "Organizer Guide & Pricing | JMBTicket",
  description:
    "Step-by-step guide for event organizers on JMBTicket: create an account, verify your bank payout account, launch ticket tiers, manage gate QR check-in, and view transparent pricing.",
};

const ORGANIZER_STEPS = [
  {
    number: "01",
    title: "Create Your Organizer Account & Profile",
    routeLabel: "Sign Up → Organizer Profile",
    href: "/register",
    cta: "Create Account",
    summary:
      "Register for free and select the Organizer account role, then verify your email address.",
    bullets: [
      "Complete your brand or promoter name, contact email, and phone in Organizer Profile.",
      "Upload an organization logo so buyers recognize your brand on every event page and e-ticket PDF.",
      "Already have a customer account? Sign in and contact support or use an Organizer account to manage events.",
    ],
  },
  {
    number: "02",
    title: "Connect & Verify Your Nigerian Bank Account",
    routeLabel: "Dashboard → Payment Accounts",
    href: "/organizer/payment-accounts",
    cta: "Link Bank Account",
    summary:
      "Set up automatic direct payouts before going live so ticket money settles straight to your bank.",
    bullets: [
      "Choose your Nigerian bank and enter your 10-digit NUBAN account number.",
      "Click Resolve Account Name to confirm your exact bank account title in seconds.",
      "Save to auto-create your verified Paystack subaccount — no manual Paystack dashboard setup required.",
    ],
  },
  {
    number: "03",
    title: "Create Your Event & Configure Ticket Tiers",
    routeLabel: "Dashboard → Create An Event",
    href: "/organizer/events/new",
    cta: "Create An Event",
    summary:
      "Set up single-day or multi-day events with custom ticket passes, capacities, and optional discounts.",
    bullets: [
      "Add your event title, description, flyer image, venue address (with interactive map) or online stream link.",
      "Create tiers like Regular, VIP, Table for 5, or Free Entry with exact capacity, min/max per order, and sales dates.",
      "Enable an optional Early-Bird discount and live countdown timer, plus choose Buyer Pays Fee or Organizer Pays Fee.",
    ],
  },
  {
    number: "04",
    title: "Publish & Share Your Custom Event Link",
    routeLabel: "Dashboard → My Events",
    href: "/organizer/events",
    cta: "Manage My Events",
    summary:
      "Switch your draft event to Published when you are ready for guests to start buying tickets.",
    bullets: [
      "Every published event receives a fast public page (/events/your-event-slug) and automatic listing on the JMBTicket marketplace.",
      "Use the built-in Copy Link, WhatsApp, Instagram, and Snapchat share buttons at the top of your event page.",
      "Need to update capacity, add a new tier, or adjust dates later? Edits update live immediately.",
    ],
  },
  {
    number: "05",
    title: "Track Sales, Bookings & Payouts in Real Time",
    routeLabel: "Dashboard → Bookings & Financials",
    href: "/organizer/financials",
    cta: "View Financials",
    summary:
      "Monitor every order, attendee contact, and net naira settlement from one transparent ledger.",
    bullets: [
      "Search bookings by reference, buyer name, or email in Event Bookings, and inspect issued QR passes anytime.",
      "Use the Financials ledger to see gross ticket revenue, platform fees, and exact organizer proceeds per transaction.",
      "Buyers automatically receive branded PDF tickets with unique QR codes immediately after Paystack confirmation.",
    ],
  },
  {
    number: "06",
    title: "Check In Guests Fast with QR Scanner & Gate Reps",
    routeLabel: "Dashboard → Staff & Scanners",
    href: "/organizer/staff",
    cta: "Open Gate Staff",
    summary:
      "Prevent fake screenshots and double entries at the door using cryptographic QR validation.",
    bullets: [
      "Every ticket carries an Ed25519-signed QR pass that turns green on valid first scan and flags duplicates instantly.",
      "Request QR Scanner access for your own team accounts from Staff & Scanners, or launch /scanner right from any phone browser.",
      "Prefer trained staff? Hire vetted JMBTicket Gate Reps or order physical VIP wristbands before event day.",
    ],
  },
] as const;

const CHECKLIST_ITEMS = [
  "Bank account verified in Payment Accounts (default Paystack subaccount active)",
  "High-resolution event flyer uploaded and schedule / venue double-checked",
  "At least one active ticket tier with accurate total capacity and pricing",
  "Fee Bearer set (Buyer Pays Fee to keep 100% of face value, or Organizer Pays Fee)",
  "Event status switched from DRAFT to PUBLISHED, then tested on your live link",
  "Gate scanner access approved or JMBTicket Gate Reps booked ahead of doors opening",
] as const;

export default async function OrganizerGuidePage() {
  const pricing = await getPublicPricingSummary();

  return (
    <div className="min-h-screen flex flex-col bg-paper">
      <Navbar />

      <main className="flex-1">
        {/* Dark Hero Header */}
        <section className="plate relative overflow-hidden border-b border-white/10">
          <div className="v2-container py-16 sm:py-22 relative z-10 space-y-6">
            <div className="inline-flex items-center gap-2 rounded-full bg-white/10 border border-white/15 px-3.5 py-1.5 text-xs font-bold uppercase tracking-wider text-amber">
              Organizer Playbook
            </div>
            <div className="max-w-3xl space-y-4">
              <h1 className="font-display text-3xl sm:text-5xl font-extrabold text-white tracking-tight leading-[1.08]">
                How to Launch &amp; Run Your Event on JMBTicket
              </h1>
              <p className="text-base sm:text-lg text-white/80 leading-relaxed max-w-2xl">
                Everything you need to register, verify direct bank payouts,
                sell tickets online with Paystack, and scan guests cleanly at
                the gate — in minutes.
              </p>
            </div>

            {/* Quick Section Jump Links + Primary CTA */}
            <div className="flex flex-wrap items-center gap-3 pt-2">
              <Link
                href="/organizer/events/new"
                className="btn-v2 btn-v2--primary rounded-full shadow-gold"
              >
                Create Your Event →
              </Link>
              <Link
                href="/register"
                className="btn-v2 btn-v2--outline rounded-full !bg-white/10 !text-white !border-white/25 hover:!border-amber"
              >
                Register as Organizer
              </Link>
              <a
                href="#pricing"
                className="btn-v2 btn-v2--outline rounded-full !bg-transparent !text-white/90 !border-white/20 hover:!border-amber"
              >
                View Pricing
              </a>
              <a
                href="#checklist"
                className="btn-v2 btn-v2--outline rounded-full !bg-transparent !text-white/90 !border-white/20 hover:!border-amber"
              >
                Launch Checklist
              </a>
            </div>
          </div>
        </section>

        {/* Step-by-Step Guide */}
        <section id="steps" className="py-16 sm:py-20 bg-paper border-b border-line scroll-mt-20">
          <div className="v2-container space-y-10">
            <div className="max-w-2xl space-y-2">
              <span className="text-xs font-bold uppercase tracking-wider text-accent">
                Step-by-Step Guide
              </span>
              <h2 className="font-display text-2xl sm:text-4xl font-extrabold text-ink tracking-tight">
                From Account Setup to Sold-Out Gate Check-In
              </h2>
              <p className="text-sm sm:text-base text-ink-muted">
                Follow these 6 straightforward steps to publish and manage your
                event on JMBTicket.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {ORGANIZER_STEPS.map((step) => (
                <article
                  key={step.number}
                  className="card-v2 bg-paper-alt p-6 sm:p-7 flex flex-col justify-between space-y-5"
                >
                  <div className="space-y-4">
                    <div className="flex items-center justify-between gap-3">
                      <div className="w-11 h-11 rounded-xl bg-plate text-amber border border-amber/30 flex items-center justify-center font-display font-extrabold text-sm shrink-0">
                        {step.number}
                      </div>
                      <span className="text-[11px] font-bold uppercase tracking-wider text-ink-muted bg-paper px-2.5 py-1 rounded-full border border-line">
                        {step.routeLabel}
                      </span>
                    </div>

                    <div className="space-y-1.5">
                      <h3 className="font-display text-lg sm:text-xl font-bold text-ink">
                        {step.title}
                      </h3>
                      <p className="text-xs sm:text-sm text-ink-soft leading-relaxed">
                        {step.summary}
                      </p>
                    </div>

                    <ul className="space-y-2 pt-2 border-t border-line text-xs sm:text-sm text-ink-soft">
                      {step.bullets.map((b, idx) => (
                        <li key={idx} className="flex items-start gap-2">
                          <span className="text-accent font-bold mt-0.5">✓</span>
                          <span className="leading-relaxed">{b}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="pt-2">
                    <Link
                      href={step.href}
                      className="text-xs font-bold text-accent hover:underline inline-flex items-center gap-1"
                    >
                      <span>{step.cta}</span>
                      <span>→</span>
                    </Link>
                  </div>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* Full Live Pricing Section */}
        <PricingOverviewSection
          pricing={pricing}
          sectionId="pricing"
          showGuideCta={false}
          surface="paper-alt"
        />

        {/* Launch Checklist & Organizer FAQs */}
        <section id="checklist" className="py-16 sm:py-20 bg-paper border-b border-line scroll-mt-20">
          <div className="v2-container grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            {/* Left: Pre-Launch Checklist */}
            <div className="lg:col-span-5 card-v2 bg-paper-alt p-6 sm:p-7 space-y-5">
              <div className="space-y-1.5">
                <span className="text-xs font-bold uppercase tracking-wider text-accent">
                  Before You Share Your Link
                </span>
                <h2 className="font-display text-2xl font-extrabold text-ink">
                  Organizer Pre-Launch Checklist
                </h2>
                <p className="text-xs sm:text-sm text-ink-muted">
                  Run through these 6 quick checks before promoting your event.
                </p>
              </div>

              <ul className="space-y-3 text-xs sm:text-sm text-ink-soft">
                {CHECKLIST_ITEMS.map((item, i) => (
                  <li
                    key={i}
                    className="flex items-start gap-2.5 p-3 rounded-lg bg-paper border border-line"
                  >
                    <span className="w-5 h-5 rounded-full bg-positive/15 text-positive font-bold text-xs flex items-center justify-center shrink-0 mt-0.5">
                      ✓
                    </span>
                    <span className="leading-relaxed">{item}</span>
                  </li>
                ))}
              </ul>
            </div>

            {/* Right: Practical FAQs */}
            <div className="lg:col-span-7 space-y-4">
              <div className="space-y-1.5 pb-1">
                <span className="text-xs font-bold uppercase tracking-wider text-accent">
                  Common Questions
                </span>
                <h2 className="font-display text-2xl font-extrabold text-ink">
                  Organizer FAQ
                </h2>
              </div>

              <div className="card-v2 bg-paper-alt p-5 space-y-1.5">
                <h3 className="font-display text-base font-bold text-ink">
                  How and when do I receive my ticket money?
                </h3>
                <p className="text-xs sm:text-sm text-ink-soft leading-relaxed">
                  Payments process through Paystack directly into the verified
                  Nigerian bank subaccount you linked under Payment Accounts.
                  Paystack settles verified subaccount earnings straight to your
                  bank account on Paystack&apos;s standard payout schedule.
                </p>
              </div>

              <div className="card-v2 bg-paper-alt p-5 space-y-1.5">
                <h3 className="font-display text-base font-bold text-ink">
                  Should I choose Buyer Pays Fee or Organizer Pays Fee?
                </h3>
                <p className="text-xs sm:text-sm text-ink-soft leading-relaxed">
                  With <strong>Buyer Pays Fee</strong>, your ticket price stays
                  100% yours and the {pricing.ratePercentLabel} +{" "}
                  {pricing.flatFeeLabel} fee is added cleanly at checkout. With{" "}
                  <strong>Organizer Pays Fee</strong>, guests pay the exact
                  ticket face value with no extra checkout fee, and the platform
                  fee is deducted from proceeds.
                </p>
              </div>

              <div className="card-v2 bg-paper-alt p-5 space-y-1.5">
                <h3 className="font-display text-base font-bold text-ink">
                  How do guests receive their tickets?
                </h3>
                <p className="text-xs sm:text-sm text-ink-soft leading-relaxed">
                  Once payment confirms (tickets are held for{" "}
                  {APP_CONFIG.bookingHoldMinutes >= 60 &&
                  APP_CONFIG.bookingHoldMinutes % 60 === 0
                    ? `${APP_CONFIG.bookingHoldMinutes / 60} hour${
                        APP_CONFIG.bookingHoldMinutes === 60 ? "" : "s"
                      }`
                    : `${APP_CONFIG.bookingHoldMinutes} minutes`}{" "}
                  during checkout), JMBTicket immediately generates signed PDF
                  passes with unique QR codes and emails them to the buyer. Guests
                  can also recover passes anytime via Find My Tickets.
                </p>
              </div>

              <div className="card-v2 bg-paper-alt p-5 space-y-1.5">
                <h3 className="font-display text-base font-bold text-ink">
                  Can we stop fake or shared screenshots at the entrance?
                </h3>
                <p className="text-xs sm:text-sm text-ink-soft leading-relaxed">
                  Yes. Every ticket QR code is cryptographically signed and
                  checked against PostgreSQL in real time via the{" "}
                  <Link href="/scanner" className="text-accent font-semibold hover:underline">
                    JMBTicket Scanner
                  </Link>
                  . Once scanned once, any duplicate attempt immediately alerts
                  gate staff with the exact prior check-in time.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Bottom CTA Strip */}
        <section className="py-14 sm:py-18 plate text-white">
          <div className="v2-container flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
            <div className="space-y-2 max-w-xl">
              <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-white">
                Need help setting up your event?
              </h2>
              <p className="text-sm text-white/80 leading-relaxed">
                Start right away in your dashboard or reach our organizer support
                team on WhatsApp if you need onboarding, gate reps, or bulk
                wristbands.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 shrink-0">
              <Link
                href="/organizer/events/new"
                className="btn-v2 btn-v2--primary rounded-full shadow-gold"
              >
                Create Your Event →
              </Link>
              <a
                href="https://wa.me/2349095060137?text=Hello%20JMBTicket%2C%20I%20need%20help%20setting%20up%20my%20event%20as%20an%20organizer."
                target="_blank"
                rel="noopener noreferrer"
                className="btn-v2 btn-v2--outline rounded-full !bg-white/10 !text-white !border-white/30 hover:!border-amber"
              >
                Chat Support on WhatsApp
              </a>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
