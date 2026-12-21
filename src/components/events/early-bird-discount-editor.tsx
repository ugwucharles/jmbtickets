"use client";

import {
  MIN_DISCOUNTED_PAID_TICKET_NGN,
  type EarlyBirdDiscountConfig,
  type EarlyBirdDiscountScope,
} from "@/lib/events/early-bird-pricing";
import {
  formatMoney,
  fromLagosDatetimeLocal,
  toLagosDatetimeLocal,
} from "@/lib/format";

export type EarlyBirdEditorMode = "disabled" | "all" | "per_ticket";

export interface TicketDiscountDraft {
  enabled: boolean;
  discountType: "fixed" | "percentage";
  amount: string;
  endsAt: string; // datetime-local string in Africa/Lagos (WAT)
}

export interface EarlyBirdEditorTier {
  key: string;
  name: string;
  price: number;
  isActive?: boolean;
}

export function createEmptyTicketDiscountDraft(
  defaultEndsAt = ""
): TicketDiscountDraft {
  return {
    enabled: false,
    discountType: "fixed",
    amount: "",
    endsAt: defaultEndsAt,
  };
}

export function draftFromDiscountConfig(
  cfg: EarlyBirdDiscountConfig | null | undefined
): TicketDiscountDraft {
  if (!cfg) {
    return createEmptyTicketDiscountDraft();
  }
  return {
    enabled: Boolean(cfg.enabled),
    discountType: cfg.discountType === "percentage" ? "percentage" : "fixed",
    amount: cfg.amount > 0 ? String(cfg.amount) : "",
    endsAt: cfg.endsAt ? toLagosDatetimeLocal(cfg.endsAt) : "",
  };
}

export function computePreviewDiscountedPrice(
  basePrice: number,
  discountType: "fixed" | "percentage",
  amountStr: string
): { valid: boolean; discountedPrice: number | null; warning: string | null } {
  const cleanBase = Math.round(Number(basePrice || 0) * 100) / 100;
  const amount = Number(amountStr);
  if (!Number.isFinite(amount) || amount <= 0) {
    return { valid: false, discountedPrice: null, warning: null };
  }
  if (discountType === "percentage" && amount >= 100) {
    return {
      valid: false,
      discountedPrice: null,
      warning: "Percentage discount must be less than 100%.",
    };
  }
  const discounted =
    discountType === "fixed"
      ? Math.round((cleanBase - amount) * 100) / 100
      : Math.round((cleanBase - (cleanBase * amount) / 100) * 100) / 100;

  if (discounted < MIN_DISCOUNTED_PAID_TICKET_NGN) {
    return {
      valid: false,
      discountedPrice: discounted,
      warning: `Discounted price must stay at least ₦${MIN_DISCOUNTED_PAID_TICKET_NGN}.`,
    };
  }
  return { valid: true, discountedPrice: discounted, warning: null };
}

export function deriveInitialEarlyBirdMode(data: {
  earlyBirdScope?: EarlyBirdDiscountScope;
  earlyBirdDiscount?: EarlyBirdDiscountConfig | null;
  ticketTypeDiscounts?: Record<string, EarlyBirdDiscountConfig>;
}): EarlyBirdEditorMode {
  if (data.earlyBirdScope === "per_ticket") {
    return "per_ticket";
  }
  if (data.earlyBirdDiscount?.enabled) {
    return "all";
  }
  const hasAnyPerTicketEnabled = Object.values(
    data.ticketTypeDiscounts || {}
  ).some((d) => d?.enabled);
  if (hasAnyPerTicketEnabled) {
    return "per_ticket";
  }
  return "disabled";
}

export function validateAndBuildEarlyBirdPayload(params: {
  mode: EarlyBirdEditorMode;
  initialMode?: EarlyBirdEditorMode;
  eventDiscountType: "fixed" | "percentage";
  eventAmount: string;
  eventEndsAt: string;
  tiers: EarlyBirdEditorTier[];
  tierDiscounts: Record<string, TicketDiscountDraft>;
  fallbackEndsAtIso?: string;
}): {
  earlyBirdScope: EarlyBirdDiscountScope;
  earlyBirdDiscount: EarlyBirdDiscountConfig;
  ticketTypeDiscounts?: Record<string, EarlyBirdDiscountConfig>;
} {
  const {
    mode,
    initialMode,
    eventDiscountType,
    eventAmount,
    eventEndsAt,
    tiers,
    tierDiscounts,
    fallbackEndsAtIso = "",
  } = params;

  if (mode === "disabled") {
    return {
      earlyBirdScope: "all",
      earlyBirdDiscount: {
        enabled: false,
        discountType: eventDiscountType,
        amount: 0,
        endsAt: "",
      },
      ticketTypeDiscounts: {},
    };
  }

  if (mode === "all") {
    const parsedAmount = Number(eventAmount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      throw new Error(
        "Please enter a valid Early Bird discount amount greater than 0."
      );
    }
    if (eventDiscountType === "percentage" && parsedAmount >= 100) {
      throw new Error("Early Bird percentage discount must be less than 100%.");
    }
    if (!eventEndsAt) {
      throw new Error(
        "Please select an Early Bird discount end date & time."
      );
    }

    return {
      earlyBirdScope: "all",
      earlyBirdDiscount: {
        enabled: true,
        discountType: eventDiscountType,
        amount: parsedAmount,
        endsAt: fromLagosDatetimeLocal(eventEndsAt),
      },
      // Preserve existing per-ticket overrides if user stayed in "all" mode (e.g., editing event title/date);
      // clear them only when explicitly switching from "per_ticket" -> "all".
      ...(initialMode === "all" ? {} : { ticketTypeDiscounts: {} }),
    };
  }

  // mode === "per_ticket"
  const resultDiscounts: Record<string, EarlyBirdDiscountConfig> = {};
  let enabledCount = 0;

  for (const tier of tiers) {
    const draft = tierDiscounts[tier.key];
    if (!draft || !draft.enabled) continue;

    if (tier.price <= 0) {
      continue;
    }

    const tierName = tier.name.trim() || "Ticket tier";
    const parsedAmount = Number(draft.amount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      throw new Error(
        `"${tierName}": Please enter a valid Early Bird discount amount greater than 0.`
      );
    }
    if (draft.discountType === "percentage" && parsedAmount >= 100) {
      throw new Error(
        `"${tierName}": Percentage Early Bird discount must be less than 100%.`
      );
    }
    if (!draft.endsAt) {
      throw new Error(
        `"${tierName}": Please select an Early Bird discount end date & time.`
      );
    }

    const preview = computePreviewDiscountedPrice(
      tier.price,
      draft.discountType,
      draft.amount
    );
    if (!preview.valid && preview.warning) {
      throw new Error(`"${tierName}": ${preview.warning}`);
    }

    resultDiscounts[tier.key] = {
      enabled: true,
      discountType: draft.discountType,
      amount: parsedAmount,
      endsAt: fromLagosDatetimeLocal(draft.endsAt),
    };
    enabledCount++;
  }

  if (enabledCount === 0) {
    throw new Error(
      "Turn on Early Bird discount for at least one paid ticket type, or switch Early Bird to Disable."
    );
  }

  return {
    earlyBirdScope: "per_ticket",
    earlyBirdDiscount: {
      enabled: false,
      discountType: eventDiscountType,
      amount: 0,
      endsAt: fallbackEndsAtIso,
    },
    ticketTypeDiscounts: resultDiscounts,
  };
}

interface EarlyBirdDiscountEditorProps {
  currency?: string;
  mode: EarlyBirdEditorMode;
  onModeChange: (mode: EarlyBirdEditorMode) => void;
  allowPerTicket: boolean;
  eventDiscountType: "fixed" | "percentage";
  onEventDiscountTypeChange: (val: "fixed" | "percentage") => void;
  eventAmount: string;
  onEventAmountChange: (val: string) => void;
  eventEndsAt: string;
  onEventEndsAtChange: (val: string) => void;
  tiers: EarlyBirdEditorTier[];
  tierDiscounts: Record<string, TicketDiscountDraft>;
  onTierDiscountChange: (key: string, next: TicketDiscountDraft) => void;
  headingAsLabel?: boolean;
}

export function EarlyBirdDiscountEditor({
  currency = "NGN",
  mode,
  onModeChange,
  allowPerTicket,
  eventDiscountType,
  onEventDiscountTypeChange,
  eventAmount,
  onEventAmountChange,
  eventEndsAt,
  onEventEndsAtChange,
  tiers,
  tierDiscounts,
  onTierDiscountChange,
  headingAsLabel = true,
}: EarlyBirdDiscountEditorProps) {
  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          {headingAsLabel ? (
            <label className="label-v2 mb-0.5">Early Bird Discount</label>
          ) : (
            <h2 className="font-display text-base font-bold text-ink">
              Early Bird Discount
            </h2>
          )}
          <p className="text-xs text-ink-muted">
            Discount all paid tickets together, or set a unique discount and
            deadline for each ticket type.
          </p>
        </div>

        <div className="inline-flex rounded-sm border border-line bg-paper-alt p-0.5 self-start sm:self-auto shrink-0">
          <button
            type="button"
            onClick={() => onModeChange("disabled")}
            className={`px-3 py-1.5 rounded-xs text-xs font-bold transition-colors cursor-pointer ${
              mode === "disabled"
                ? "bg-ink text-paper"
                : "text-ink-muted hover:text-ink"
            }`}
          >
            Disable
          </button>
          <button
            type="button"
            onClick={() => onModeChange("all")}
            className={`px-3 py-1.5 rounded-xs text-xs font-bold transition-colors cursor-pointer ${
              mode === "all"
                ? "bg-ink text-paper"
                : "text-ink-muted hover:text-ink"
            }`}
          >
            {allowPerTicket ? "All Tickets" : "Enable"}
          </button>
          {allowPerTicket && (
            <button
              type="button"
              onClick={() => onModeChange("per_ticket")}
              className={`px-3 py-1.5 rounded-xs text-xs font-bold transition-colors cursor-pointer ${
                mode === "per_ticket"
                  ? "bg-ink text-paper"
                  : "text-ink-muted hover:text-ink"
              }`}
            >
              Per Ticket Type
            </button>
          )}
        </div>
      </div>

      {mode === "all" && (
        <div className="p-4 rounded-sm bg-paper-alt border border-line space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="label-v2 text-xs">Discount Type *</label>
              <select
                value={eventDiscountType}
                onChange={(e) =>
                  onEventDiscountTypeChange(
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
                {eventDiscountType === "percentage"
                  ? "Percentage (%)"
                  : `Amount (${currency})`}{" "}
                *
              </label>
              <input
                type="number"
                min="1"
                max={eventDiscountType === "percentage" ? "99" : "99999999"}
                step="any"
                required
                value={eventAmount}
                onChange={(e) => onEventAmountChange(e.target.value)}
                placeholder={
                  eventDiscountType === "fixed" ? "e.g. 5000" : "e.g. 15"
                }
                className="field-v2 bg-paper text-xs py-2"
              />
            </div>

            <div>
              <label className="label-v2 text-xs">
                Discount End Date &amp; Time *
              </label>
              <input
                type="datetime-local"
                required
                value={eventEndsAt}
                onChange={(e) => onEventEndsAtChange(e.target.value)}
                className="field-v2 bg-paper text-xs py-2"
              />
            </div>
          </div>
          <p className="text-[11px] text-ink-muted">
            Applies to all paid ticket tiers whose discounted price stays at
            least ₦{MIN_DISCOUNTED_PAID_TICKET_NGN}.
          </p>
        </div>
      )}

      {mode === "per_ticket" && (
        <div className="space-y-3">
          {tiers.length === 0 ? (
            <div className="p-4 rounded-sm bg-paper-alt border border-line text-xs text-ink-muted">
              Add at least one paid ticket type first to configure individual
              Early Bird discounts.
            </div>
          ) : (
            tiers.map((tier, idx) => {
              const isFree = Number(tier.price) <= 0;
              const draft =
                tierDiscounts[tier.key] || createEmptyTicketDiscountDraft();
              const preview =
                !isFree && draft.enabled
                  ? computePreviewDiscountedPrice(
                      tier.price,
                      draft.discountType,
                      draft.amount
                    )
                  : null;

              return (
                <div
                  key={tier.key}
                  className="p-4 rounded-sm bg-paper-alt border border-line space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-bold text-ink">
                        {tier.name.trim() || `Ticket #${idx + 1}`}
                      </span>
                      <span className="text-ink-muted">
                        {isFree ? "Free" : formatMoney(tier.price, currency)}
                      </span>
                      {tier.isActive === false && (
                        <span className="badge-v2 badge-v2--neutral">
                          Inactive
                        </span>
                      )}
                      {preview?.valid && preview.discountedPrice !== null && (
                        <span className="badge-v2 badge-v2--positive">
                          Early Bird:{" "}
                          {formatMoney(preview.discountedPrice, currency)}
                        </span>
                      )}
                    </div>

                    {isFree ? (
                      <span className="text-[11px] text-ink-muted">
                        Free ticket — no discount needed
                      </span>
                    ) : (
                      <div className="inline-flex rounded-sm border border-line bg-paper p-0.5 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            onTierDiscountChange(tier.key, {
                              ...draft,
                              enabled: false,
                            })
                          }
                          className={`px-2.5 py-1 rounded-xs text-[11px] font-bold transition-colors cursor-pointer ${
                            !draft.enabled
                              ? "bg-ink text-paper"
                              : "text-ink-muted hover:text-ink"
                          }`}
                        >
                          Off
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onTierDiscountChange(tier.key, {
                              ...draft,
                              enabled: true,
                              amount: draft.amount || "2000",
                              endsAt: draft.endsAt || eventEndsAt || "",
                            })
                          }
                          className={`px-2.5 py-1 rounded-xs text-[11px] font-bold transition-colors cursor-pointer ${
                            draft.enabled
                              ? "bg-ink text-paper"
                              : "text-ink-muted hover:text-ink"
                          }`}
                        >
                          On
                        </button>
                      </div>
                    )}
                  </div>

                  {!isFree && draft.enabled && (
                    <div className="space-y-2 pt-2 border-t border-line">
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div>
                          <label className="label-v2 text-xs">
                            Discount Type *
                          </label>
                          <select
                            value={draft.discountType}
                            onChange={(e) =>
                              onTierDiscountChange(tier.key, {
                                ...draft,
                                discountType:
                                  e.target.value === "percentage"
                                    ? "percentage"
                                    : "fixed",
                              })
                            }
                            className="field-v2 bg-paper text-xs py-2"
                          >
                            <option value="fixed">
                              Fixed ({currency} off)
                            </option>
                            <option value="percentage">
                              Percentage (% off)
                            </option>
                          </select>
                        </div>

                        <div>
                          <label className="label-v2 text-xs">
                            Discount{" "}
                            {draft.discountType === "percentage"
                              ? "Percentage (%)"
                              : `Amount (${currency})`}{" "}
                            *
                          </label>
                          <input
                            type="number"
                            min="1"
                            max={
                              draft.discountType === "percentage"
                                ? "99"
                                : "99999999"
                            }
                            step="any"
                            required
                            value={draft.amount}
                            onChange={(e) =>
                              onTierDiscountChange(tier.key, {
                                ...draft,
                                amount: e.target.value,
                              })
                            }
                            placeholder={
                              draft.discountType === "fixed"
                                ? "e.g. 2000"
                                : "e.g. 15"
                            }
                            className="field-v2 bg-paper text-xs py-2"
                          />
                        </div>

                        <div>
                          <label className="label-v2 text-xs">
                            Discount End Date &amp; Time *
                          </label>
                          <input
                            type="datetime-local"
                            required
                            value={draft.endsAt}
                            onChange={(e) =>
                              onTierDiscountChange(tier.key, {
                                ...draft,
                                endsAt: e.target.value,
                              })
                            }
                            className="field-v2 bg-paper text-xs py-2"
                          />
                        </div>
                      </div>

                      {preview?.warning && (
                        <p className="text-[11px] font-semibold text-critical">
                          {preview.warning}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
