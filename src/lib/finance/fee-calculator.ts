import { FeePayer } from "@prisma/client";
import { ValidationError } from "@/lib/api/api-error";

export interface CommissionRule {
  rateBps: number;
  flatFeeKobo: bigint;
  minPaidTicketPriceKobo: bigint;
  currency: "NGN";
}

export const DEFAULT_COMMISSION_RULE: CommissionRule = {
  rateBps: 500, // 5.00%
  flatFeeKobo: 10_000n, // ₦100.00
  minPaidTicketPriceKobo: 20_000n, // ₦200.00
  currency: "NGN",
};

export interface TicketFeeBreakdown {
  unitPriceKobo: bigint;
  platformFeePerTicketKobo: bigint;
  customerPaysPerTicketKobo: bigint;
  organizerProceedsPerTicketKobo: bigint;
}

export interface LineItemFeeInput {
  unitPriceKobo: bigint;
  quantity: number;
}

export interface LineItemFeeBreakdown {
  unitPriceKobo: bigint;
  quantity: number;
  subtotalKobo: bigint;
  platformFeeKobo: bigint;
  customerTotalKobo: bigint;
  organizerProceedsKobo: bigint;
}

export interface BookingFeeBreakdown {
  feePayer: FeePayer;
  commissionRateBps: number;
  commissionFlatFeeKobo: bigint;
  ticketSubtotalKobo: bigint;
  platformFeeKobo: bigint;
  customerTotalKobo: bigint;
  organizerProceedsKobo: bigint;
  items: LineItemFeeBreakdown[];
}

/**
 * Converts a Decimal-like string or number (in NGN major units) into integer kobo (`BigInt`).
 */
export function majorToKoboBigInt(amount: string | number): bigint {
  const raw = typeof amount === "number" ? amount.toFixed(2) : amount.trim();
  if (!/^-?\d+(\.\d{1,2})?$/.test(raw)) {
    throw new ValidationError(`Invalid NGN monetary value: ${raw}`);
  }
  const negative = raw.startsWith("-");
  const unsigned = negative ? raw.slice(1) : raw;
  const [whole, frac = ""] = unsigned.split(".");
  const paddedFrac = frac.padEnd(2, "0");
  const kobo = BigInt(whole) * 100n + BigInt(paddedFrac);
  return negative ? -kobo : kobo;
}

/**
 * Formats integer kobo (`BigInt`) into exact two-decimal NGN string without floating-point math.
 */
export function koboToNairaString(kobo: bigint): string {
  const negative = kobo < 0n;
  const abs = negative ? -kobo : kobo;
  const whole = abs / 100n;
  const rem = (abs % 100n).toString().padStart(2, "0");
  return `${negative ? "-" : ""}${whole.toString()}.${rem}`;
}

/**
 * Formats integer kobo (`BigInt`) for human-readable NGN display.
 */
export function formatKoboToNaira(kobo: bigint): string {
  const negative = kobo < 0n;
  const abs = negative ? -kobo : kobo;
  const whole = abs / 100n;
  const rem = (abs % 100n).toString().padStart(2, "0");
  const groupedWhole = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${negative ? "-" : ""}₦${groupedWhole}.${rem}`;
}

/**
 * Calculates JMBTickets platform commission for a single ticket in integer kobo:
 * - Free tickets (`unitPriceKobo === 0n`) attract 0n commission.
 * - Paid tickets: `roundHalfUp(unitPriceKobo * rateBps / 10000) + flatFeeKobo`.
 */
export function calculateTicketCommissionKobo(
  unitPriceKobo: bigint,
  rateBps: number,
  flatFeeKobo: bigint
): bigint {
  if (unitPriceKobo < 0n) {
    throw new ValidationError("Ticket price cannot be negative.");
  }
  if (unitPriceKobo === 0n) {
    return 0n;
  }
  if (!Number.isInteger(rateBps) || rateBps < 0 || rateBps >= 10_000) {
    throw new ValidationError("Commission rate basis points must be between 0 and 9999.");
  }
  if (flatFeeKobo < 0n) {
    throw new ValidationError("Fixed commission fee cannot be negative.");
  }

  const pctKobo = (unitPriceKobo * BigInt(rateBps) + 5000n) / 10_000n;
  return pctKobo + flatFeeKobo;
}

/**
 * Calculates per-ticket breakdown and enforces:
 * - Paid tickets >= `minPaidTicketPriceKobo`
 * - `ORGANIZER_PAYS` never yields zero or negative organizer proceeds
 * - Never silently flips `feePayer`
 */
export function calculateSingleTicketBreakdown(
  unitPriceKobo: bigint,
  feePayer: FeePayer,
  rule: CommissionRule
): TicketFeeBreakdown {
  if (unitPriceKobo < 0n) {
    throw new ValidationError("Ticket price cannot be negative.");
  }
  if (unitPriceKobo === 0n) {
    return {
      unitPriceKobo: 0n,
      platformFeePerTicketKobo: 0n,
      customerPaysPerTicketKobo: 0n,
      organizerProceedsPerTicketKobo: 0n,
    };
  }

  if (unitPriceKobo < rule.minPaidTicketPriceKobo) {
    throw new ValidationError(
      `Paid ticket price (${formatKoboToNaira(unitPriceKobo)}) is below the minimum paid ticket price of ${formatKoboToNaira(rule.minPaidTicketPriceKobo)}.`,
      "BELOW_MINIMUM_TICKET_PRICE"
    );
  }

  const feeKobo = calculateTicketCommissionKobo(
    unitPriceKobo,
    rule.rateBps,
    rule.flatFeeKobo
  );

  if (feePayer === FeePayer.ORGANIZER_PAYS) {
    const organizerProceedsKobo = unitPriceKobo - feeKobo;
    if (organizerProceedsKobo <= 0n) {
      throw new ValidationError(
        `Platform commission (${formatKoboToNaira(feeKobo)}) must be strictly less than ticket price (${formatKoboToNaira(unitPriceKobo)}) when ORGANIZER_PAYS is selected.`,
        "COMMISSION_EXCEEDS_TICKET_PRICE"
      );
    }
    return {
      unitPriceKobo,
      platformFeePerTicketKobo: feeKobo,
      customerPaysPerTicketKobo: unitPriceKobo,
      organizerProceedsPerTicketKobo: organizerProceedsKobo,
    };
  }

  return {
    unitPriceKobo,
    platformFeePerTicketKobo: feeKobo,
    customerPaysPerTicketKobo: unitPriceKobo + feeKobo,
    organizerProceedsPerTicketKobo: unitPriceKobo,
  };
}

/**
 * Calculates booking-level and item-level financial breakdown in integer kobo.
 * Commission is calculated per ticket and summed across all paid tickets.
 */
export function calculateBookingFeeBreakdown(
  items: LineItemFeeInput[],
  feePayer: FeePayer,
  rule: CommissionRule
): BookingFeeBreakdown {
  let ticketSubtotalKobo = 0n;
  let platformFeeKobo = 0n;
  let customerTotalKobo = 0n;
  let organizerProceedsKobo = 0n;
  const lineBreakdowns: LineItemFeeBreakdown[] = [];

  for (const item of items) {
    if (!Number.isInteger(item.quantity) || item.quantity < 1) {
      throw new ValidationError("Ticket quantity must be a positive integer.");
    }
    const perTicket = calculateSingleTicketBreakdown(
      item.unitPriceKobo,
      feePayer,
      rule
    );
    const qty = BigInt(item.quantity);
    const subtotalKobo = perTicket.unitPriceKobo * qty;
    const itemPlatformFeeKobo = perTicket.platformFeePerTicketKobo * qty;
    const itemCustomerTotalKobo = perTicket.customerPaysPerTicketKobo * qty;
    const itemOrganizerProceedsKobo =
      perTicket.organizerProceedsPerTicketKobo * qty;

    ticketSubtotalKobo += subtotalKobo;
    platformFeeKobo += itemPlatformFeeKobo;
    customerTotalKobo += itemCustomerTotalKobo;
    organizerProceedsKobo += itemOrganizerProceedsKobo;

    lineBreakdowns.push({
      unitPriceKobo: item.unitPriceKobo,
      quantity: item.quantity,
      subtotalKobo,
      platformFeeKobo: itemPlatformFeeKobo,
      customerTotalKobo: itemCustomerTotalKobo,
      organizerProceedsKobo: itemOrganizerProceedsKobo,
    });
  }

  return {
    feePayer,
    commissionRateBps: rule.rateBps,
    commissionFlatFeeKobo: rule.flatFeeKobo,
    ticketSubtotalKobo,
    platformFeeKobo,
    customerTotalKobo,
    organizerProceedsKobo,
    items: lineBreakdowns,
  };
}
