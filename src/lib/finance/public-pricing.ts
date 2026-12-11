import { FeePayer } from "@prisma/client";
import {
  calculateSingleTicketBreakdown,
  DEFAULT_COMMISSION_RULE,
} from "@/lib/finance/fee-calculator";
import { PlatformSettingsService } from "@/lib/finance/platform-settings-service";
import { DEFAULT_GATE_REP_UNIT_PRICE_NGN } from "@/lib/staff/gate-rep-service";

export interface PublicPricingSummary {
  ratePercentLabel: string;
  flatFeeNaira: number;
  flatFeeLabel: string;
  minPaidTicketNaira: number;
  gateRepUnitPriceNgn: number;
  exampleTicketNaira: number;
  buyerPaysExample: {
    ticketPriceNaira: number;
    feeNaira: number;
    customerPaysNaira: number;
    organizerReceivesNaira: number;
  };
  organizerPaysExample: {
    ticketPriceNaira: number;
    feeNaira: number;
    customerPaysNaira: number;
    organizerReceivesNaira: number;
  };
}

function formatWholeOrDecimalNaira(naira: number): string {
  return Number.isInteger(naira)
    ? `₦${naira.toLocaleString("en-NG")}`
    : `₦${naira.toLocaleString("en-NG", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })}`;
}

/**
 * Loads live commission pricing for public storefront & organizer guide pages,
 * safely falling back to DEFAULT_COMMISSION_RULE if the database is unreachable
 * during static pre-rendering.
 */
export async function getPublicPricingSummary(): Promise<PublicPricingSummary> {
  let rule = DEFAULT_COMMISSION_RULE;

  try {
    rule = await PlatformSettingsService.getCommissionRule();
  } catch {
    rule = DEFAULT_COMMISSION_RULE;
  }

  const ratePercentNum = rule.rateBps / 100;
  const ratePercentLabel = Number.isInteger(ratePercentNum)
    ? `${ratePercentNum}%`
    : `${ratePercentNum.toFixed(2)}%`;

  const flatFeeNaira = Number(rule.flatFeeKobo) / 100;
  const minPaidTicketNaira = Number(rule.minPaidTicketPriceKobo) / 100;

  // Compute an illustrative ₦10,000 ticket example using the authoritative calculator
  const sampleKobo = 1_000_000n;
  const buyerPays = calculateSingleTicketBreakdown(
    sampleKobo,
    FeePayer.CUSTOMER_PAYS,
    rule
  );
  const organizerPays = calculateSingleTicketBreakdown(
    sampleKobo,
    FeePayer.ORGANIZER_PAYS,
    rule
  );

  return {
    ratePercentLabel,
    flatFeeNaira,
    flatFeeLabel: formatWholeOrDecimalNaira(flatFeeNaira),
    minPaidTicketNaira,
    gateRepUnitPriceNgn: DEFAULT_GATE_REP_UNIT_PRICE_NGN,
    exampleTicketNaira: 10_000,
    buyerPaysExample: {
      ticketPriceNaira: 10_000,
      feeNaira: Number(buyerPays.platformFeePerTicketKobo) / 100,
      customerPaysNaira: Number(buyerPays.customerPaysPerTicketKobo) / 100,
      organizerReceivesNaira:
        Number(buyerPays.organizerProceedsPerTicketKobo) / 100,
    },
    organizerPaysExample: {
      ticketPriceNaira: 10_000,
      feeNaira: Number(organizerPays.platformFeePerTicketKobo) / 100,
      customerPaysNaira: Number(organizerPays.customerPaysPerTicketKobo) / 100,
      organizerReceivesNaira:
        Number(organizerPays.organizerProceedsPerTicketKobo) / 100,
    },
  };
}
