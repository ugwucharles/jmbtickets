import Link from "next/link";
import type { PublicPricingSummary } from "@/lib/finance/public-pricing";

interface PricingOverviewSectionProps {
  pricing: PublicPricingSummary;
  sectionId?: string;
  showGuideCta?: boolean;
  surface?: "paper" | "paper-alt";
}

function formatNgnSimple(amount: number): string {
  return Number.isInteger(amount)
    ? `₦${amount.toLocaleString("en-NG")}`
    : `₦${amount.toLocaleString("en-NG", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })}`;
}

export function PricingOverviewSection({
  pricing,
  sectionId = "pricing",
  showGuideCta = true,
  surface = "paper-alt",
}: PricingOverviewSectionProps) {
  const bgClass = surface === "paper" ? "bg-paper" : "bg-paper-alt";
  const cardBgClass = surface === "paper" ? "bg-paper-alt" : "bg-paper";

  return (
    <section
      id={sectionId}
      className={`py-16 sm:py-24 ${bgClass} border-b border-line scroll-mt-20`}
    >
      <div className="v2-container space-y-12">
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
          <div className="max-w-2xl space-y-2.5">
            <span className="text-xs font-bold uppercase tracking-wider text-accent">
              JMBTicket Pricing
            </span>
            <h2 className="font-display text-3xl sm:text-4xl font-extrabold text-ink tracking-tight">
              Simple, Transparent Pricing. Zero Monthly Fees.
            </h2>
            <p className="text-sm sm:text-base text-ink-muted leading-relaxed">
              Publish events for free and only pay per paid ticket sold — with
              instant Paystack subaccount payouts directly to your Nigerian bank
              account.
            </p>
          </div>
          {showGuideCta && (
            <Link
              href="/organizer-guide"
              className="btn-v2 btn-v2--outline rounded-full shrink-0 self-start md:self-auto"
            >
              Read Organizer Guide →
            </Link>
          )}
        </div>

        {/* 3 Pricing Plans */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Free Events */}
          <div className={`card-v2 p-7 ${cardBgClass} flex flex-col justify-between space-y-6`}>
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <span className="badge-v2 badge-v2--positive">Free Events</span>
                <span className="text-[11px] font-semibold text-ink-muted">
                  No Card Required
                </span>
              </div>
              <div>
                <div className="flex items-baseline gap-1.5">
                  <span className="font-display text-4xl font-extrabold text-ink">
                    ₦0
                  </span>
                  <span className="text-xs text-ink-muted font-semibold">
                    / ticket
                  </span>
                </div>
                <p className="text-xs text-ink-muted mt-1.5 leading-relaxed">
                  Host free concerts, community meetups, workshops, or RSVP
                  lists with zero platform charges.
                </p>
              </div>
              <ul className="space-y-2.5 text-xs sm:text-sm text-ink-soft pt-2 border-t border-line">
                <li className="flex items-start gap-2">
                  <span className="text-positive font-bold mt-0.5">✓</span>
                  <span>Unlimited free tickets &amp; event pages</span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="text-positive font-bold mt-0.5">✓</span>
                  <span>Unique signed QR ticket PDFs emailed automatically</span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="text-positive font-bold mt-0.5">✓</span>
                  <span>Built-in QR check-in scanner &amp; attendance list</span>
                </li>
              </ul>
            </div>

            <Link
              href="/organizer/events/new"
              className="btn-v2 btn-v2--outline w-full rounded-full"
            >
              Create Free Event
            </Link>
          </div>

          {/* Paid Tickets (Highlighted) */}
          <div className="card-v2 p-7 bg-plate text-white border-2 border-amber shadow-gold flex flex-col justify-between space-y-6 relative">
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <span className="badge-v2 bg-amber text-ink font-extrabold">
                  Paid Tickets
                </span>
                <span className="text-[11px] font-semibold text-amber">
                  Most Popular
                </span>
              </div>
              <div>
                <div className="flex items-baseline gap-2 flex-wrap">
                  <span className="font-display text-4xl font-extrabold text-white">
                    {pricing.ratePercentLabel} + {pricing.flatFeeLabel}
                  </span>
                  <span className="text-xs text-white/70 font-semibold">
                    per paid ticket
                  </span>
                </div>
                <p className="text-xs text-white/75 mt-1.5 leading-relaxed">
                  Zero setup or monthly subscription. Choose whether the buyer
                  covers the fee at checkout or you absorb it from ticket price.
                </p>
              </div>

              <ul className="space-y-2.5 text-xs sm:text-sm text-white/90 pt-2 border-t border-white/15">
                <li className="flex items-start gap-2">
                  <span className="text-amber font-bold mt-0.5">✓</span>
                  <span>
                    <strong>Keep 100% of ticket price</strong> when Buyer Pays
                    Fee is selected
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="text-amber font-bold mt-0.5">✓</span>
                  <span>
                    Direct bank payouts via verified Paystack subaccount
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="text-amber font-bold mt-0.5">✓</span>
                  <span>
                    Multiple ticket tiers, early-bird discounts &amp; countdowns
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="text-amber font-bold mt-0.5">✓</span>
                  <span>
                    Minimum paid ticket price:{" "}
                    {formatNgnSimple(pricing.minPaidTicketNaira)}
                  </span>
                </li>
              </ul>
            </div>

            <Link
              href="/organizer/events/new"
              className="btn-v2 btn-v2--primary w-full rounded-full"
            >
              Launch Paid Event →
            </Link>
          </div>

          {/* Optional Gate & Merch Add-ons */}
          <div className={`card-v2 p-7 ${cardBgClass} flex flex-col justify-between space-y-6`}>
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <span className="badge-v2 badge-v2--neutral">
                  On-Site Add-Ons
                </span>
                <span className="text-[11px] font-semibold text-ink-muted">
                  Optional
                </span>
              </div>
              <div>
                <div className="flex items-baseline gap-1.5 flex-wrap">
                  <span className="font-display text-3xl sm:text-4xl font-extrabold text-ink">
                    Pay-As-Needed
                  </span>
                </div>
                <p className="text-xs text-ink-muted mt-1.5 leading-relaxed">
                  Running a large concert or festival? Add dedicated gate
                  personnel or physical VIP wristbands anytime.
                </p>
              </div>
              <ul className="space-y-2.5 text-xs sm:text-sm text-ink-soft pt-2 border-t border-line">
                <li className="flex items-start gap-2">
                  <span className="text-accent font-bold mt-0.5">•</span>
                  <span>
                    <strong>DIY Gate Scanning:</strong> Free for your own team
                    accounts
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="text-accent font-bold mt-0.5">•</span>
                  <span>
                    <strong>Hire JMBTicket Gate Reps:</strong>{" "}
                    {formatNgnSimple(pricing.gateRepUnitPriceNgn)} / rep per
                    event
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="text-accent font-bold mt-0.5">•</span>
                  <span>
                    <strong>Custom VIP Wristbands &amp; Tags:</strong> Bulk packs
                    available online
                  </span>
                </li>
              </ul>
            </div>

            <Link
              href="/tags/order"
              className="btn-v2 btn-v2--outline w-full rounded-full"
            >
              View Wristbands &amp; Tags
            </Link>
          </div>
        </div>

        {/* Live Fee Math Example Bar */}
        <div className={`card-v2 p-5 sm:p-6 ${cardBgClass}`}>
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-1">
              <span className="text-[11px] font-bold uppercase tracking-wider text-accent">
                Example Breakdown · {formatNgnSimple(pricing.exampleTicketNaira)}{" "}
                Ticket
              </span>
              <p className="text-xs sm:text-sm text-ink-muted">
                Platform fee = {pricing.ratePercentLabel} +{" "}
                {pricing.flatFeeLabel} (
                <strong>
                  {formatNgnSimple(pricing.buyerPaysExample.feeNaira)}
                </strong>{" "}
                on a {formatNgnSimple(pricing.exampleTicketNaira)} ticket). You
                choose who pays it per event:
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 shrink-0">
              <div className="rounded-lg border border-line bg-paper-alt px-4 py-2.5 text-xs">
                <p className="font-bold text-ink">
                  Option A · Buyer Pays Fee (Default)
                </p>
                <p className="text-ink-muted mt-0.5">
                  Buyer pays{" "}
                  <strong className="text-ink">
                    {formatNgnSimple(pricing.buyerPaysExample.customerPaysNaira)}
                  </strong>{" "}
                  → You receive{" "}
                  <strong className="text-positive">
                    {formatNgnSimple(
                      pricing.buyerPaysExample.organizerReceivesNaira
                    )}
                  </strong>
                </p>
              </div>

              <div className="rounded-lg border border-line bg-paper-alt px-4 py-2.5 text-xs">
                <p className="font-bold text-ink">Option B · Organizer Pays Fee</p>
                <p className="text-ink-muted mt-0.5">
                  Buyer pays{" "}
                  <strong className="text-ink">
                    {formatNgnSimple(
                      pricing.organizerPaysExample.customerPaysNaira
                    )}
                  </strong>{" "}
                  → You receive{" "}
                  <strong className="text-ink">
                    {formatNgnSimple(
                      pricing.organizerPaysExample.organizerReceivesNaira
                    )}
                  </strong>
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
