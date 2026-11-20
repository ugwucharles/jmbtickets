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
 * Converts a major currency amount (e.g. Naira / Dollars) to integer minor units (e.g. kobo / cents)
 * without IEEE-754 floating-point drift.
 */
export function toMinorUnits(amount: number | string): number {
  const str = typeof amount === "number" ? amount.toFixed(2) : amount.trim();
  const parsed = Number(str);
  if (!Number.isFinite(parsed)) {
    throw new Error(`Invalid monetary amount: ${amount}`);
  }
  return Math.round(parsed * 100);
}

/**
 * Converts integer minor units (kobo / cents) back to an exact 2-decimal string ("1500.00").
 */
export function fromMinorUnits(minorUnits: number): string {
  if (!Number.isFinite(minorUnits) || !Number.isInteger(minorUnits)) {
    throw new Error(`Minor units must be an integer, received: ${minorUnits}`);
  }
  const sign = minorUnits < 0 ? "-" : "";
  const abs = Math.abs(minorUnits);
  const major = Math.floor(abs / 100);
  const minor = String(abs % 100).padStart(2, "0");
  return `${sign}${major}.${minor}`;
}

/**
 * Normalizes a numeric or string price into an exact 2-decimal string for Prisma.Decimal storage.
 */
export function normalizePriceDecimalString(amount: number | string): string {
  return fromMinorUnits(toMinorUnits(amount));
}

/**
 * Multiplies a unit price by an integer ticket quantity using exact integer minor-unit math.
 */
export function calculateLineTotalDecimalString(
  unitPrice: number | string,
  quantity: number
): string {
  if (!Number.isInteger(quantity) || quantity < 0) {
    throw new Error(`Invalid ticket quantity: ${quantity}`);
  }
  const unitMinor = toMinorUnits(unitPrice);
  return fromMinorUnits(unitMinor * quantity);
}

/**
 * Formats monetary amounts with NGN as the platform default.
 */
export function formatCurrency(
  amount: number | string,
  currency = "NGN",
  locale = "en-NG"
): string {
  const minor = toMinorUnits(amount);
  const num = minor / 100;
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
  }).format(num);
}
