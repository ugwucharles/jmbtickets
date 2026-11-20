import { z } from "zod";
import { FeePayer } from "@prisma/client";
import { calculateTicketCommissionKobo } from "@/lib/finance/fee-calculator";

export const feePayerSchema = z.nativeEnum(FeePayer, {
  errorMap: () => ({
    message: "Fee payer must be either CUSTOMER_PAYS or ORGANIZER_PAYS",
  }),
});

export const updateCommissionSettingsSchema = z
  .object({
    rateBps: z
      .number({ invalid_type_error: "Commission rate (bps) must be an integer" })
      .int("Commission rate (bps) must be a whole integer")
      .min(0, "Commission rate cannot be negative")
      .max(5000, "Commission rate cannot exceed 5000 bps (50%)"),
    flatFeeKobo: z
      .number({ invalid_type_error: "Fixed commission (kobo) must be an integer" })
      .int("Fixed commission (kobo) must be a whole integer")
      .min(0, "Fixed commission cannot be negative")
      .max(10_000_000, "Fixed commission cannot exceed 10,000,000 kobo (₦100,000)"),
    minPaidTicketPriceKobo: z
      .number({ invalid_type_error: "Minimum paid ticket price (kobo) must be an integer" })
      .int("Minimum paid ticket price (kobo) must be a whole integer")
      .min(20_000, "Minimum paid ticket price must be at least 20,000 kobo (₦200)")
      .max(100_000_000, "Minimum paid ticket price exceeds maximum supported range"),
  })
  .strict()
  .refine(
    (data) => {
      const feeAtMin = calculateTicketCommissionKobo(
        BigInt(data.minPaidTicketPriceKobo),
        data.rateBps,
        BigInt(data.flatFeeKobo)
      );
      return BigInt(data.minPaidTicketPriceKobo) > feeAtMin;
    },
    {
      message:
        "Minimum paid ticket price must be strictly greater than the platform commission charged at that price so ORGANIZER_PAYS always yields positive organizer proceeds.",
      path: ["minPaidTicketPriceKobo"],
    }
  );

export type UpdateCommissionSettingsInput = z.infer<
  typeof updateCommissionSettingsSchema
>;
