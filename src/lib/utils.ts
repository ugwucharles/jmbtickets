import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";
import crypto from "crypto";

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

/**
 * Generates a human-friendly booking reference: JMB-YYYY-XXXXXX
 */
export function generateBookingReference(): string {
  const year = new Date().getFullYear();
  const randomChars = crypto.randomBytes(4).toString("hex").toUpperCase();
  return `JMB-${year}-${randomChars}`;
}

/**
 * Generates an individual ticket number: TCK-XXXX-XXXX
 */
export function generateTicketNumber(): string {
  const randomPart = crypto.randomBytes(4).toString("hex").toUpperCase();
  const timePart = Date.now().toString(36).slice(-4).toUpperCase();
  return `TCK-${randomPart}-${timePart}`;
}

/**
 * Generates a deterministic SHA-256 HMAC hash for an individual ticket.
 * Can be independently verified with the secret salt.
 */
export function generateSecureTicketHash(
  ticketNumber: string,
  eventId: string,
  salt: string
): string {
  return crypto
    .createHmac("sha256", salt)
    .update(`${ticketNumber}:${eventId}`)
    .digest("hex");
}

/**
 * Re-computes and verifies whether a ticket hash matches the expected HMAC.
 */
export function verifySecureTicketHash(
  ticketNumber: string,
  eventId: string,
  expectedHash: string,
  salt: string
): boolean {
  const computed = generateSecureTicketHash(ticketNumber, eventId, salt);
  return crypto.timingSafeEqual(
    Buffer.from(computed, "hex"),
    Buffer.from(expectedHash, "hex")
  );
}

/**
 * Formats monetary amounts
 */
export function formatCurrency(
  amount: number | string,
  currency = "USD",
  locale = "en-US"
): string {
  const num = typeof amount === "string" ? parseFloat(amount) : amount;
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
  }).format(num);
}
