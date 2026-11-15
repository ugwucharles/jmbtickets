import { z } from "zod";
import { PaymentProvider } from "@prisma/client";

export const createCheckoutSessionSchema = z.object({
  bookingId: z.string().min(1, "Booking ID is required"),
  provider: z.nativeEnum(PaymentProvider).default(PaymentProvider.STRIPE),
  successUrl: z.string().url("Valid success URL required"),
  cancelUrl: z.string().url("Valid cancel URL required"),
});

export const webhookPayloadSchema = z.object({
  idempotencyKey: z.string().min(1, "Idempotency key is required"),
  provider: z.nativeEnum(PaymentProvider),
  providerTransactionId: z.string().min(1, "Provider transaction ID is required"),
  bookingId: z.string().min(1, "Booking ID is required"),
  amount: z.number().positive("Amount must be positive"),
  currency: z.string().length(3),
  status: z.enum(["succeeded", "failed", "pending", "refunded"]),
  signature: z.string().min(1, "Webhook signature is required"),
  metadata: z.record(z.unknown()).optional(),
});

export const createPaymentAccountSchema = z.object({
  provider: z.nativeEnum(PaymentProvider),
  providerAccountId: z.string().trim().min(1, "Provider account ID is required"),
  accountName: z.string().trim().min(1).optional(),
  accountNumberLast4: z.string().trim().length(4).optional(),
  bankName: z.string().trim().optional(),
  bankCode: z.string().trim().optional(),
  currency: z.string().length(3).default("USD"),
  metadata: z.record(z.unknown()).optional(),
});

export type CreatePaymentAccountInput = z.infer<typeof createPaymentAccountSchema>;
export type CreateCheckoutSessionInput = z.infer<typeof createCheckoutSessionSchema>;
export type WebhookPayloadInput = z.infer<typeof webhookPayloadSchema>;
