import { z } from "zod";

const serverEnvSchema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  DIRECT_URL: z.string().optional(),
  ALLOWED_ORIGINS: z.string().optional(),
  UPSTASH_REDIS_REST_URL: z.string().url().optional().or(z.literal("")),
  UPSTASH_REDIS_REST_TOKEN: z.string().optional(),
  AUTH_SECRET: z.string().min(16, "AUTH_SECRET must be at least 16 characters"),
  SUPER_ADMIN_SETUP_KEY: z.string().min(32).optional(),
  ALLOW_MULTIPLE_SUPER_ADMINS: z.enum(["true", "false"]).default("false"),
  TICKET_SIGNING_SECRET: z
    .string()
    .min(16, "TICKET_SIGNING_SECRET must be at least 16 characters"),
  TICKET_SIGNING_PRIVATE_KEY: z.string().optional(),
  TICKET_SIGNING_PUBLIC_KEY: z.string().optional(),
  TICKET_KEY_ID: z.string().default("v1"),
  PAYSTACK_SECRET_KEY: z.string().optional(),
  PAYSTACK_PUBLIC_KEY: z.string().optional(),
  FLUTTERWAVE_SECRET_KEY: z.string().optional(),
  FLUTTERWAVE_PUBLIC_KEY: z.string().optional(),
  FLUTTERWAVE_WEBHOOK_SECRET_HASH: z.string().optional(),
  ZEPTO_MAIL_API_KEY: z.string().optional(),
  ZEPTO_MAIL_FROM_EMAIL: z.string().optional(),
  ZEPTO_MAIL_API_HOST: z.string().optional(),
  DISABLE_OUTBOUND_EMAIL: z.enum(["true", "false"]).default("false"),
  STRIPE_SECRET_KEY: z.string().optional(),
  STRIPE_WEBHOOK_SECRET: z.string().optional(),
}).superRefine((data, ctx) => {
  if (data.NODE_ENV === "production" && data.DISABLE_OUTBOUND_EMAIL !== "true") {
    if (!data.ZEPTO_MAIL_API_KEY || !data.ZEPTO_MAIL_API_KEY.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["ZEPTO_MAIL_API_KEY"],
        message: "ZEPTO_MAIL_API_KEY is required in production",
      });
    }
    if (!data.ZEPTO_MAIL_FROM_EMAIL || !data.ZEPTO_MAIL_FROM_EMAIL.includes("@")) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["ZEPTO_MAIL_FROM_EMAIL"],
        message: "Valid ZEPTO_MAIL_FROM_EMAIL is required in production",
      });
    }
  }
});

const clientEnvSchema = z.object({
  NEXT_PUBLIC_APP_URL: z.string().url().default("http://localhost:3000"),
});

export const env = {
  get server() {
    if (typeof window !== "undefined") {
      throw new Error(
        "CRITICAL SECURITY VIOLATION: Server environment variables accessed from browser environment."
      );
    }
    const parsed = serverEnvSchema.safeParse(process.env);
    if (!parsed.success) {
      console.error(
        "Invalid server environment variables:",
        parsed.error.flatten().fieldErrors
      );
      throw new Error("Invalid server environment configuration");
    }
    return parsed.data;
  },

  get client() {
    const parsed = clientEnvSchema.safeParse({
      NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
    });
    if (!parsed.success) {
      console.error(
        "Invalid client environment variables:",
        parsed.error.flatten().fieldErrors
      );
      throw new Error("Invalid client environment configuration");
    }
    return parsed.data;
  },
};
