"use client";

import {
  computeTicketTierEarlyBirdPricing,
  resolveEffectiveTicketEarlyBirdDiscount,
  type EarlyBirdDiscountConfig,
  type EarlyBirdDiscountContext,
} from "@/lib/events/early-bird-pricing";
import { computePreviewDiscountedPrice } from "@/components/events/early-bird-discount-editor";
import { formatEventDate, formatEventTime, formatMoney } from "@/lib/format";

export type TicketModalEarlyBirdMode = "inherit" | "custom" | "none";

export function formatDiscountLabel(
  discount: EarlyBirdDiscountConfig,
  currency = "NGN"
): string {
  if (discount.discountType === "percentage") {
    return `${discount.amount}% off`;
  }
  return `${formatMoney(discount.amount, currency)} off`;
}

/**
 * Compact badge shown under a ticket tier's price in Organizer and Admin ticket tables.
 */
export function TicketTierDiscountBadge({
  ticketId,
  basePrice,
  currency,
  discountContext,
}: {
  ticketId: string;
  basePrice: number;
  currency: string;
  discountContext?: EarlyBirdDiscountContext | null;
}) {
  if (basePrice <= 0 || !discountContext) return null;

  const effectiveDiscount = resolveEffectiveTicketEarlyBirdDiscount(
    discountContext,
    ticketId
  );
  if (!effectiveDiscount) return null;

  const now = new Date();
  const pricing = computeTicketTierEarlyBirdPricing(
    basePrice,
    discountContext,
    ticketId,
    now
  );

  const isExpired =
    Boolean(effectiveDiscount.endsAt) &&
    new Date(effectiveDiscount.endsAt).getTime() <= now.getTime();

  const isPerTicketCustom = Boolean(
    discountContext.ticketTypeDiscounts?.[ticketId]?.enabled
  );

  if (pricing.hasEarlyBirdDiscount) {
    return (
      <div className="mt-1 space-y-0.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="badge-v2 badge-v2--positive text-[10px]">
            Early Bird: {formatMoney(pricing.effectivePriceNgn, currency)}
          </span>
          <span className="text-[10px] text-ink-muted font-medium">
            ({formatDiscountLabel(effectiveDiscount, currency)}
            {isPerTicketCustom ? " · Custom" : " · Event-wide"})
          </span>
        </div>
        {pricing.discountEndsAt && (
          <div className="text-[10px] text-ink-muted font-normal">
            Ends{" "}
            {formatEventDate(pricing.discountEndsAt, {
              day: "numeric",
              month: "short",
            })}
            , {formatEventTime(pricing.discountEndsAt)}
          </div>
        )}
      </div>
    );
  }

  if (isExpired) {
    return (
      <div className="mt-1">
        <span className="badge-v2 badge-v2--neutral text-[10px]">
          Early Bird Expired
        </span>
      </div>
    );
  }

  return null;
}

interface TicketTierEarlyBirdFieldsProps {
  ticketPrice: number;
  currency: string;
  eventWideDiscount?: EarlyBirdDiscountConfig | null;
  eventEarlyBirdScope?: "all" | "per_ticket";
  mode: TicketModalEarlyBirdMode;
  onModeChange: (mode: TicketModalEarlyBirdMode) => void;
  discountType: "fixed" | "percentage";
  onDiscountTypeChange: (val: "fixed" | "percentage") => void;
  amount: string;
  onAmountChange: (val: string) => void;
  endsAt: string;
  onEndsAtChange: (val: string) => void;
}

export function TicketTierEarlyBirdFields({
  ticketPrice,
  currency,
  eventWideDiscount,
  eventEarlyBirdScope,
  mode,
  onModeChange,
  discountType,
  onDiscountTypeChange,
  amount,
  onAmountChange,
  endsAt,
  onEndsAtChange,
}: TicketTierEarlyBirdFieldsProps) {
  const hasEventWide = Boolean(
    eventEarlyBirdScope !== "per_ticket" && eventWideDiscount?.enabled
  );

  if (ticketPrice <= 0) {
    return (
      <div className="p-3 rounded-sm bg-paper-alt border border-line text-[11px] text-ink-muted">
        Early Bird discounts apply to paid ticket types only (price &gt; 0).
      </div>
    );
  }

  const preview =
    mode === "custom"
      ? computePreviewDiscountedPrice(ticketPrice, discountType, amount)
      : null;

  return (
    <div className="p-3.5 rounded-sm bg-paper-alt border border-line space-y-3">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <span className="label-v2 text-xs mb-0.5">
            Early Bird Discount (This Ticket)
          </span>
          <p className="text-[11px] text-ink-muted">
            {hasEventWide && eventWideDiscount
              ? `Event-wide Early Bird (${formatDiscountLabel(
                  eventWideDiscount,
                  currency
                )}) is active. You can inherit it, customize this tier, or exclude it.`
              : "Set a unique Early Bird discount and deadline just for this ticket type."}
          </p>
        </div>

        <div className="inline-flex rounded-sm border border-line bg-paper p-0.5 self-start sm:self-auto shrink-0">
          {hasEventWide ? (
            <>
              <button
                type="button"
                onClick={() => onModeChange("inherit")}
                className={`px-2.5 py-1 rounded-xs text-[11px] font-bold transition-colors cursor-pointer ${
                  mode === "inherit"
                    ? "bg-ink text-paper"
                    : "text-ink-muted hover:text-ink"
                }`}
              >
                Event Default
              </button>
              <button
                type="button"
                onClick={() => onModeChange("custom")}
                className={`px-2.5 py-1 rounded-xs text-[11px] font-bold transition-colors cursor-pointer ${
                  mode === "custom"
                    ? "bg-ink text-paper"
                    : "text-ink-muted hover:text-ink"
                }`}
              >
                Custom
              </button>
              <button
                type="button"
                onClick={() => onModeChange("none")}
                className={`px-2.5 py-1 rounded-xs text-[11px] font-bold transition-colors cursor-pointer ${
                  mode === "none"
                    ? "bg-ink text-paper"
                    : "text-ink-muted hover:text-ink"
                }`}
              >
                No Discount
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => onModeChange("none")}
                className={`px-2.5 py-1 rounded-xs text-[11px] font-bold transition-colors cursor-pointer ${
                  mode !== "custom"
                    ? "bg-ink text-paper"
                    : "text-ink-muted hover:text-ink"
                }`}
              >
                Off
              </button>
              <button
                type="button"
                onClick={() => onModeChange("custom")}
                className={`px-2.5 py-1 rounded-xs text-[11px] font-bold transition-colors cursor-pointer ${
                  mode === "custom"
                    ? "bg-ink text-paper"
                    : "text-ink-muted hover:text-ink"
                }`}
              >
                On
              </button>
            </>
          )}
        </div>
      </div>

      {mode === "custom" && (
        <div className="space-y-2.5 pt-2 border-t border-line">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="label-v2 text-xs">Discount Type *</label>
              <select
                value={discountType}
                onChange={(e) =>
                  onDiscountTypeChange(
                    e.target.value === "percentage" ? "percentage" : "fixed"
                  )
                }
                className="field-v2 bg-paper text-xs py-2"
              >
                <option value="fixed">Fixed ({currency} off)</option>
                <option value="percentage">Percentage (% off)</option>
              </select>
            </div>

            <div>
              <label className="label-v2 text-xs">
                Discount{" "}
                {discountType === "percentage"
                  ? "Percentage (%)"
                  : `Amount (${currency})`}{" "}
                *
              </label>
              <input
                type="number"
                min="1"
                max={discountType === "percentage" ? "99" : "99999999"}
                step="any"
                required
                value={amount}
                onChange={(e) => onAmountChange(e.target.value)}
                placeholder={discountType === "fixed" ? "e.g. 2000" : "e.g. 15"}
                className="field-v2 bg-paper text-xs py-2"
              />
            </div>
          </div>

          <div>
            <label className="label-v2 text-xs">
              Discount End Date &amp; Time *
            </label>
            <input
              type="datetime-local"
              required
              value={endsAt}
              onChange={(e) => onEndsAtChange(e.target.value)}
              className="field-v2 bg-paper text-xs py-2"
            />
          </div>

          {preview?.valid && preview.discountedPrice !== null && (
            <p className="text-[11px] font-semibold text-positive">
              Buyers will pay {formatMoney(preview.discountedPrice, currency)}{" "}
              (instead of {formatMoney(ticketPrice, currency)}) until the cutoff.
            </p>
          )}
          {preview?.warning && (
            <p className="text-[11px] font-semibold text-critical">
              {preview.warning}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
