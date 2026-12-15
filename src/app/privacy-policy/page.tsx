import type { Metadata } from "next";
import Link from "next/link";
import { Navbar } from "@/components/navigation/navbar";

export const dynamic = "force-static";

export const metadata: Metadata = {
  title: "Privacy Policy | JMBTickets",
  description:
    "Read the JMBTickets Privacy Policy to learn how JMB Ticket Concept collects, uses, stores and protects your personal information.",
  keywords:
    "privacy policy, JMBTickets privacy policy, JMB Ticket Concept privacy policy, ticketing platform privacy, event ticket privacy, customer data protection, Nigeria event ticketing privacy, JMBTickets user information",
  openGraph: {
    type: "website",
    title: "Privacy Policy | JMBTickets",
    description:
      "Read the JMBTickets Privacy Policy to learn how JMB Ticket Concept collects, uses, stores and protects your personal information.",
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
    title: "Privacy Policy | JMBTickets",
    description:
      "Read the JMBTickets Privacy Policy to learn how JMB Ticket Concept collects, uses, stores and protects your personal information.",
    images: ["/brand/og-share.png?v=2"],
  },
};

export default function PrivacyPolicyPage() {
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
              <span className="text-ink font-semibold">Privacy Policy</span>
            </nav>

            <h1 className="font-display text-3xl sm:text-5xl font-extrabold text-ink tracking-tight">
              Privacy Policy
            </h1>
            <p className="text-sm sm:text-base text-ink-muted max-w-2xl">
              How JMB Ticket Concepts collects, uses, stores, and protects your personal information.
            </p>
          </div>
        </section>

        {/* Verbatim Legacy Privacy Policy Content */}
        <section className="py-12 sm:py-16">
          <div className="v2-container">
            <article className="max-w-3xl mx-auto text-base sm:text-lg leading-relaxed text-ink-soft [&_h2]:font-display [&_h2]:font-bold [&_h2]:text-ink [&_h2]:text-xl sm:[&_h2]:text-2xl [&_h2]:mt-10 [&_h2]:first:mt-0 [&_h2]:mb-4 [&_p]:mb-5 [&_ul]:list-disc [&_ul]:ps-6 [&_ul]:mb-5 [&_li]:mb-2 [&_a]:text-accent [&_a]:underline hover:[&_a]:text-accent-hover">
              <h2>1. Information We Collect</h2>
              <p>
                JMB Ticket Concepts collects information that you provide
                directly to us when creating an account, buying tickets, or
                organizing events. This includes your name, email address, phone
                number, billing address, and transaction history. We do not
                store full payment card details on our servers; all card data is
                tokenized and processed securely by PCI-DSS certified payment
                gateways (Paystack).
              </p>

              <h2>2. How We Use Your Information</h2>
              <ul>
                <li>
                  To issue, validate, and email electronic tickets and purchase
                  receipts.
                </li>
                <li>
                  To facilitate event admission verification via QR code
                  scanning.
                </li>
                <li>
                  To verify organizer identity and satisfy regulatory anti-fraud
                  and KYC requirements.
                </li>
                <li>
                  To communicate important updates regarding event schedules,
                  cancellations, or refunds.
                </li>
                <li>
                  To prevent fraudulent transactions and safeguard platform
                  integrity.
                </li>
              </ul>

              <h2>3. Information Sharing</h2>
              <p>
                We share attendee contact names and ticket validation codes with
                the designated event organizer strictly for gate admission
                management. We do not sell, rent, or trade personal data to
                third-party advertisers.
              </p>

              <h2>4. Data Security</h2>
              <p>
                We employ 256-bit SSL encryption, firewalls, and strict access
                controls to safeguard your personal information against
                unauthorized disclosure or loss.
              </p>

              <h2>5. Contact Us</h2>
              <p>
                For privacy inquiries or data access requests, please email us
                at{" "}
                <a href="mailto:support@jmbticket.com">support@jmbticket.com</a>.
              </p>
            </article>
          </div>
        </section>
      </main>
    </div>
  );
}
