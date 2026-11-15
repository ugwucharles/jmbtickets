import { z } from "zod";

const serverEnvSchema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  DIRECT_URL: z.string().optional(),
  AUTH_SECRET: z.string().min(16, "AUTH_SECRET must be at least 16 characters"),
  TICKET_SIGNING_SECRET: z
    .string()
    .min(16, "TICKET_SIGNING_SECRET must be at least 16 characters"),
  TICKET_SIGNING_PRIVATE_KEY: z.string().optional(),
  TICKET_SIGNING_PUBLIC_KEY: z.string().optional(),
  TICKET_KEY_ID: z.string().default("v1"),
  STRIPE_SECRET_KEY: z.string().optional(),
  STRIPE_WEBHOOK_SECRET: z.string().optional(),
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
