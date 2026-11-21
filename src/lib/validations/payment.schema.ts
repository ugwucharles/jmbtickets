import { z } from "zod";
import { PaymentProvider } from "@prisma/client";
import { DEFAULT_CURRENCY } from "@/constants";
import { supportedCurrencySchema, priceAmountSchema } from "./event.schema";

export const activeGatewayProviderSchema = z.enum(["PAYSTACK"], {
  errorMap: () => ({
    message: "Only PAYSTACK is supported as a payment provider",
  }),
});

export const initializePaymentSchema = z
  .object({
    bookingId: z.string().trim().min(1, "Booking ID is required"),
    guestAccessToken: z.string().trim().optional(),
    provider: activeGatewayProviderSchema.default("PAYSTACK"),
  })
  .strict();

export const verifyPaymentSchema = z
  .object({
    provider: activeGatewayProviderSchema.optional(),
    reference: z.string().trim().min(1, "Transaction reference is required"),
    transactionId: z.string().trim().optional(),
    bookingId: z.string().trim().optional(),
    guestAccessToken: z.string().trim().optional(),
  })
  .strict();

export const createCheckoutSessionSchema = z.object({
  bookingId: z.string().min(1, "Booking ID is required"),
  provider: z.nativeEnum(PaymentProvider).default(PaymentProvider.PAYSTACK),
  successUrl: z.string().url("Valid success URL required"),
  cancelUrl: z.string().url("Valid cancel URL required"),
});

export const webhookPayloadSchema = z.object({
  idempotencyKey: z.string().min(1, "Idempotency key is required"),
  provider: z.nativeEnum(PaymentProvider),
  providerTransactionId: z.string().min(1, "Provider transaction ID is required"),
  bookingId: z.string().min(1, "Booking ID is required"),
  amount: priceAmountSchema.refine((val) => val > 0, {
    message: "Amount must be positive",
  }),
  currency: supportedCurrencySchema,
  status: z.enum(["succeeded", "failed", "pending", "refunded"]),
  signature: z.string().min(1, "Webhook signature is required"),
  metadata: z.record(z.unknown()).optional(),
});

export const createPaymentAccountSchema = z
  .object({
    provider: activeGatewayProviderSchema,
    providerAccountId: z
      .string()
      .trim()
      .min(3, "Provider subaccount code/ID is required")
      .max(100),
    accountName: z.string().trim().min(1).max(120).optional(),
    accountNumberLast4: z
      .string()
      .trim()
      .regex(/^\d{4}$/, "Account number last 4 must be exactly 4 digits")
      .optional(),
    bankName: z.string().trim().max(100).optional(),
    bankCode: z.string().trim().max(30).optional(),
    currency: supportedCurrencySchema.default(DEFAULT_CURRENCY),
    isDefault: z.boolean().optional(),
    verifyWithProvider: z.boolean().optional(),
  })
  .strict();

export const confirmRefundSchema = z
  .object({
    bookingId: z.string().trim().min(1, "Booking ID is required"),
    paymentReference: z.string().trim().min(1, "Payment reference is required"),
    providerRefundReference: z.string().trim().min(1).optional(),
    reason: z.string().trim().max(500).optional(),
  })
  .strict();

export type InitializePaymentInput = z.infer<typeof initializePaymentSchema>;
export type VerifyPaymentInput = z.infer<typeof verifyPaymentSchema>;
export type CreatePaymentAccountInput = z.infer<typeof createPaymentAccountSchema>;
export type CreateCheckoutSessionInput = z.infer<typeof createCheckoutSessionSchema>;
export type WebhookPayloadInput = z.infer<typeof webhookPayloadSchema>;
export type ConfirmRefundInput = z.infer<typeof confirmRefundSchema>;
