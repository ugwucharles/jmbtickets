export interface EarlyBirdDiscountConfig {
  enabled: boolean;
  discountType: "fixed" | "percentage";
  amount: number;
  endsAt: string;
}

export type EarlyBirdDiscountScope = "all" | "per_ticket";

export interface EarlyBirdDiscountContext {
  earlyBirdDiscount?: EarlyBirdDiscountConfig | null;
  earlyBirdScope?: EarlyBirdDiscountScope;
  ticketTypeDiscounts?: Record<string, EarlyBirdDiscountConfig>;
}

export interface ComputedTicketEarlyBirdPricing {
  effectivePriceNgn: number;
  originalPriceNgn: number;
  hasEarlyBirdDiscount: boolean;
  discountEndsAt: string | null;
}

/** Minimum allowed NGN price for a paid ticket after Early Bird discount. */
export const MIN_DISCOUNTED_PAID_TICKET_NGN = 200;

/**
 * Normalizes a raw Early Bird discount config object into a clean structure,
 * returning null if malformed or incomplete when enabled.
 */
export function normalizeEarlyBirdDiscountConfig(
  raw: unknown
): EarlyBirdDiscountConfig | null {
  if (!raw || typeof raw !== "object") return null;
  const eb = raw as Record<string, unknown>;
  const enabled = Boolean(eb.enabled);
  const discountType: "fixed" | "percentage" =
    eb.discountType === "percentage" ? "percentage" : "fixed";
  const amount =
    typeof eb.amount === "number" ? eb.amount : Number(eb.amount || 0);
  const endsAt = typeof eb.endsAt === "string" ? eb.endsAt.trim() : "";

  if (
    enabled &&
    Number.isFinite(amount) &&
    amount > 0 &&
    (discountType === "fixed" || amount < 100) &&
    endsAt &&
    !Number.isNaN(new Date(endsAt).getTime())
  ) {
    return {
      enabled: true,
      discountType,
      amount: Math.round(amount * 100) / 100,
      endsAt: new Date(endsAt).toISOString(),
    };
  }

  if (eb.enabled === false) {
    return {
      enabled: false,
      discountType,
      amount: 0,
      endsAt: "",
    };
  }

  return null;
}

/**
 * Validates an enabled Early Bird discount against a specific ticket tier's base price.
 * Returns null if valid, or a user-facing error message if invalid.
 */
export function validateEarlyBirdDiscountForPrice(
  basePriceNgn: number,
  discount: EarlyBirdDiscountConfig | null | undefined,
  tierLabel?: string
): string | null {
  if (!discount || !discount.enabled) return null;

  const prefix = tierLabel ? `"${tierLabel}": ` : "";
  const cleanBase = Math.round(Number(basePriceNgn || 0) * 100) / 100;
  if (!Number.isFinite(cleanBase) || cleanBase <= 0) {
    return `${prefix}Early Bird discounts can only be applied to paid ticket types.`;
  }

  const amount = Number(discount.amount || 0);
  if (!Number.isFinite(amount) || amount <= 0) {
    return `${prefix}Please enter a valid Early Bird discount amount greater than 0.`;
  }
  if (discount.discountType === "percentage" && amount >= 100) {
    return `${prefix}Percentage Early Bird discount must be less than 100%.`;
  }
  if (!discount.endsAt || Number.isNaN(new Date(discount.endsAt).getTime())) {
    return `${prefix}Please select a valid Early Bird discount end date and time.`;
  }

  const discounted =
    discount.discountType === "fixed"
      ? Math.round((cleanBase - amount) * 100) / 100
      : Math.round((cleanBase - (cleanBase * amount) / 100) * 100) / 100;

  if (discounted < MIN_DISCOUNTED_PAID_TICKET_NGN) {
    return `${prefix}Early Bird discount cannot reduce a paid ticket below ₦${MIN_DISCOUNTED_PAID_TICKET_NGN}.`;
  }

  return null;
}

/**
 * Resolves the effective Early Bird discount config for a specific ticket tier.
 *
 * Precedence:
 * - When `earlyBirdScope === "per_ticket"`: only uses `ticketTypeDiscounts[ticketTypeId]` if enabled.
 * - When `earlyBirdScope === "all"` (default / legacy): uses an explicit per-ticket entry in
 *   `ticketTypeDiscounts[ticketTypeId]` if present (either a custom enabled discount or an explicit
 *   `enabled: false` opt-out), otherwise falls back to the event-wide `earlyBirdDiscount`.
 */
export function resolveEffectiveTicketEarlyBirdDiscount(
  context: EarlyBirdDiscountContext | null | undefined,
  ticketTypeId?: string | null
): EarlyBirdDiscountConfig | null {
  if (!context) return null;

  const scope: EarlyBirdDiscountScope =
    context.earlyBirdScope === "per_ticket" ? "per_ticket" : "all";
  const perTicketMap = context.ticketTypeDiscounts || {};
  const hasTierOverride =
    Boolean(ticketTypeId) &&
    Object.prototype.hasOwnProperty.call(perTicketMap, ticketTypeId!);
  const tierConfig = hasTierOverride ? perTicketMap[ticketTypeId!] : null;

  if (scope === "per_ticket") {
    return tierConfig && tierConfig.enabled ? tierConfig : null;
  }

  if (hasTierOverride) {
    return tierConfig && tierConfig.enabled ? tierConfig : null;
  }

  return context.earlyBirdDiscount?.enabled ? context.earlyBirdDiscount : null;
}

/**
 * Computes the effective price for a ticket tier after applying any active Early Bird Discount.
 * Matches legacy `App\Services\Theme\TicketPricePresenter::make($ticket, $item)`.
 */
export function computeTicketEarlyBirdPricing(
  basePriceNgn: number,
  earlyBird: EarlyBirdDiscountConfig | null | undefined,
  now: Date = new Date()
): ComputedTicketEarlyBirdPricing {
  const cleanBase = Math.round(Number(basePriceNgn || 0) * 100) / 100;
  if (!earlyBird || !earlyBird.enabled || cleanBase <= 0 || !earlyBird.endsAt) {
    return {
      effectivePriceNgn: cleanBase,
      originalPriceNgn: cleanBase,
      hasEarlyBirdDiscount: false,
      discountEndsAt: null,
    };
  }

  const cutoff = new Date(earlyBird.endsAt);
  if (Number.isNaN(cutoff.getTime()) || cutoff <= now) {
    return {
      effectivePriceNgn: cleanBase,
      originalPriceNgn: cleanBase,
      hasEarlyBirdDiscount: false,
      discountEndsAt: null,
    };
  }

  const amount = Number(earlyBird.amount || 0);
  if (!Number.isFinite(amount) || amount <= 0) {
    return {
      effectivePriceNgn: cleanBase,
      originalPriceNgn: cleanBase,
      hasEarlyBirdDiscount: false,
      discountEndsAt: null,
    };
  }

  let discounted = cleanBase;
  if (earlyBird.discountType === "fixed") {
    discounted = Math.round((cleanBase - amount) * 100) / 100;
  } else if (earlyBird.discountType === "percentage") {
    discounted =
      Math.round((cleanBase - (cleanBase * amount) / 100) * 100) / 100;
  }

  // Ensure a paid ticket stays >= ₦200 after discount so Paystack commission invariants hold
  if (discounted < MIN_DISCOUNTED_PAID_TICKET_NGN || discounted >= cleanBase) {
    return {
      effectivePriceNgn: cleanBase,
      originalPriceNgn: cleanBase,
      hasEarlyBirdDiscount: false,
      discountEndsAt: null,
    };
  }

  return {
    effectivePriceNgn: discounted,
    originalPriceNgn: cleanBase,
    hasEarlyBirdDiscount: true,
    discountEndsAt: cutoff.toISOString(),
  };
}

/**
 * Convenience helper that resolves the ticket tier's applicable Early Bird discount
 * (per-ticket override or event-wide default) and computes its effective pricing.
 */
export function computeTicketTierEarlyBirdPricing(
  basePriceNgn: number,
  context: EarlyBirdDiscountContext | null | undefined,
  ticketTypeId?: string | null,
  now: Date = new Date()
): ComputedTicketEarlyBirdPricing {
  const effectiveDiscount = resolveEffectiveTicketEarlyBirdDiscount(
    context,
    ticketTypeId
  );
  return computeTicketEarlyBirdPricing(basePriceNgn, effectiveDiscount, now);
}
