import type { Metadata } from "next";
import Link from "next/link";
import { Navbar } from "@/components/navigation/navbar";

export const dynamic = "force-static";

export const metadata: Metadata = {
  title: "Terms & Conditions | JMBTickets",
  description:
    "Read the JMBTicket Terms & Conditions for ticket purchases, event organisers, refunds, account use and platform rules.",
  keywords:
    "terms and conditions, JMBTickets terms, JMB Ticket Concept terms and conditions, ticket purchase terms, event organizer terms, Nigeria ticketing platform terms, JMBTickets user agreement",
  openGraph: {
    type: "website",
    title: "Terms & Conditions | JMBTickets",
    description:
      "Read the JMBTicket Terms & Conditions for ticket purchases, event organisers, refunds, account use and platform rules.",
    images: [
      {
        url: "/brand/og-share.png?v=2",
        width: 1200,
        height: 630,
        type: "image/png",
        alt: "JMBTicket.com — Event Ticketing Platform",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Terms & Conditions | JMBTickets",
    description:
      "Read the JMBTicket Terms & Conditions for ticket purchases, event organisers, refunds, account use and platform rules.",
    images: ["/brand/og-share.png?v=2"],
  },
};

export default function TermsAndConditionsPage() {
  return (
    <div className="min-h-screen bg-paper text-ink-soft flex flex-col">
      <Navbar />

      <main className="flex-1">
        {/* Editorial Page Header */}
        <section className="bg-paper-alt border-b border-line py-10 sm:py-14">
          <div className="v2-container space-y-3">
            <nav
              aria-label="Breadcrumb"
              className="flex items-center gap-2 text-xs text-ink-muted"
            >
              <Link href="/" className="hover:text-ink transition-colors">
                Home
              </Link>
              <span>/</span>
              <span className="text-ink font-semibold">Terms &amp; Conditions</span>
            </nav>

            <h1 className="font-display text-3xl sm:text-5xl font-extrabold text-ink tracking-tight">
              Terms &amp; Conditions
            </h1>
            <p className="text-sm sm:text-base text-ink-muted max-w-2xl">
              Terms &amp; Conditions and Acceptable Use Policy governing access to and use of JMB Ticket Concepts.
            </p>
          </div>
        </section>

        {/* Verbatim Legacy Terms & Conditions Content */}
        <section className="py-12 sm:py-16">
          <div className="v2-container">
            <article className="max-w-3xl mx-auto text-base sm:text-lg leading-relaxed text-ink-soft [&_h2]:font-display [&_h2]:font-bold [&_h2]:text-ink [&_h2]:text-xl sm:[&_h2]:text-2xl [&_h2]:mt-10 [&_h2]:first:mt-0 [&_h2]:mb-4 [&_p]:mb-5 [&_ul]:list-disc [&_ul]:ps-6 [&_ul]:mb-5 [&_li]:mb-2 [&_a]:text-accent [&_a]:underline hover:[&_a]:text-accent-hover">
              <h2>1. Introduction &amp; Acceptance</h2>
              <p>
                Welcome to JMB Ticket Concepts (&ldquo;JMB Ticket&rdquo;,
                &ldquo;we&rdquo;, &ldquo;us&rdquo;, or &ldquo;our&rdquo;). These
                Terms &amp; Conditions and Acceptable Use Policy govern your
                access to and use of our website (
                <a href="https://jmbticket.com">jmbticket.com</a>), mobile
                platforms, and related ticketing services. By accessing or using
                our platform as a ticket buyer or event organizer, you agree to
                be legally bound by these terms.
              </p>

              <h2>2. Platform Nature &amp; Role</h2>
              <p>
                JMB Ticket operates as an online technology intermediary and
                primary ticketing facilitator. We provide event organizers with
                software infrastructure to list, promote, and sell tickets to
                attendees. Unless explicitly stated otherwise, JMB Ticket is not
                the event creator, promoter, or venue manager, and acts solely
                as an authorized commercial agent collecting ticket revenue on
                behalf of event organizers.
              </p>

              <h2>3. Acceptable Use Policy (Prohibited Activities)</h2>
              <p>
                All users and event organizers must strictly comply with our
                Acceptable Use Policy. The following categories of events and
                activities are strictly prohibited on JMB Ticket:
              </p>
              <ul>
                <li>
                  Fraudulent, deceptive, or speculative events with no intent or
                  confirmed capacity to deliver.
                </li>
                <li>
                  Unlicensed raffles, lotteries, gambling, sweepstakes, or
                  get-rich-quick / pyramid investment schemes.
                </li>
                <li>
                  Events promoting illegal drugs, controlled substances,
                  firearms, weapons, or hate speech.
                </li>
                <li>
                  Adult entertainment, sexually explicit performances, or escort
                  services.
                </li>
                <li>
                  Activities that infringe upon third-party intellectual
                  property, copyrights, or trademarks.
                </li>
                <li>
                  Any event in violation of the laws of the Federal Republic of
                  Nigeria or international regulations.
                </li>
              </ul>
              <p>
                We reserve the right to immediately suspend, cancel, or
                terminate any event listing and freeze associated payouts if an
                event violates our Acceptable Use Policy.
              </p>

              <h2>4. Organizer Onboarding &amp; KYC Verification</h2>
              <p>
                Event organizers must provide verified identity and banking
                credentials before initiating ticket sales or receiving revenue
                payouts. JMB Ticket reserves the right to request
                government-issued identification (NIN, Driver&rsquo;s License,
                Passport), CAC company registration, venue rental agreements,
                and artist/performer agreements as part of Enhanced Due
                Diligence (EDD).
              </p>

              <h2>5. Payment Processing &amp; Escrow Retention</h2>
              <p>
                All customer transactions on JMB Ticket are processed securely
                through licensed payment processors (including Paystack). Ticket
                funds are collected centrally and maintained in a platform
                settlement ledger. Payouts to organizers are disbursed according
                to our risk and settlement schedule, with contingency reserves
                held until the conclusion of the event to protect buyers against
                cancellation risk.
              </p>

              <h2>6. Cancellations, Rescheduling &amp; Refund Policy</h2>
              <p>
                Event organizers are solely responsible for hosting their events
                as described. In the event of a cancellation, material date
                change, or substantial venue relocation that is not accepted by
                the attendee, buyers are entitled to a full refund. Refunds will
                be processed back to the original payment method used during
                checkout.
              </p>

              <h2>7. Chargebacks, Disputes &amp; Customer Support</h2>
              <p>
                Attendees who experience ticketing difficulties, billing
                discrepancies, or duplicate charges should contact our dedicated
                support team at{" "}
                <a href="mailto:support@jmbticket.com">support@jmbticket.com</a>
                . We investigate all customer disputes within 24 to 48 hours.
                Chargebacks filed without prior communication will be contested
                with digital proof of ticket issuance.
              </p>

              <h2>8. Limitation of Liability &amp; Governing Law</h2>
              <p>
                These terms shall be governed by and construed in accordance
                with the laws of the Federal Republic of Nigeria. JMB Ticket
                Concepts shall not be liable for any indirect, incidental, or
                consequential damages resulting from event cancellations,
                personal injury at venues, or organizer negligence.
              </p>

              <h2>9. Contact Us</h2>
              <p>
                For questions regarding these Terms or our Acceptable Use
                Policy, please contact our compliance desk at{" "}
                <a href="mailto:support@jmbticket.com">support@jmbticket.com</a>{" "}
                or <a href="mailto:info@jmbticket.com">info@jmbticket.com</a>.
              </p>
            </article>
          </div>
        </section>
      </main>
    </div>
  );
}
