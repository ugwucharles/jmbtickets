/**
 * Browser- and server-safe number & currency formatting helpers.
 * Uses explicit "en-US" grouping so SSR and client hydration always match.
 */

/**
 * Formats a monetary figure with thousand-separator commas and 2 decimal places.
 * Example: 35000 -> "35,000.00", 1000000 -> "1,000,000.00"
 */
export function formatAmount(amount: number | string): string {
  const num = typeof amount === "number" ? amount : parseFloat(String(amount));
  if (!Number.isFinite(num)) return "0.00";
  return num.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

/**
 * Formats a currency code + amount with thousand-separator commas.
 * Example: (35000, "NGN") -> "NGN 35,000.00"
 */
export function formatMoney(
  amount: number | string,
  currency = "NGN"
): string {
  return `${currency} ${formatAmount(amount)}`;
}

/**
 * Formats an integer count/capacity with thousand-separator commas.
 * Example: 1250 -> "1,250"
 */
export function formatCount(value: number | string): string {
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(num)) return "0";
  return Math.trunc(num).toLocaleString("en-US");
}

/** Platform canonical event timezone (Nigeria — West Africa Time, UTC+01:00, no DST). */
export const EVENT_TIMEZONE = "Africa/Lagos";

/**
 * Formats an event date consistently in Africa/Lagos (WAT) on both server (SSR) and client.
 */
export function formatEventDate(
  value: string | Date,
  options: Intl.DateTimeFormatOptions = {
    weekday: "short",
    month: "short",
    day: "numeric",
  }
): string {
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("en-US", {
    ...options,
    timeZone: EVENT_TIMEZONE,
  }).format(d);
}

/**
 * Formats an event time consistently in Africa/Lagos (WAT) (e.g. "08:00 PM").
 */
export function formatEventTime(value: string | Date): string {
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("en-US", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
    timeZone: EVENT_TIMEZONE,
  }).format(d);
}

/**
 * Formats an event date + time consistently in Africa/Lagos (WAT) (e.g. "Nov 23, 2026, 08:00 PM").
 */
export function formatEventDateTime(value: string | Date): string {
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
    timeZone: EVENT_TIMEZONE,
  }).format(d);
}

/**
 * Converts an ISO timestamp to an HTML datetime-local input value ("YYYY-MM-DDTHH:mm") in Africa/Lagos (WAT).
 */
export function toLagosDatetimeLocal(value: string | Date): string {
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-CA", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: EVENT_TIMEZONE,
  }).formatToParts(d);
  const get = (type: string) => parts.find((p) => p.type === type)?.value || "00";
  const hour = get("hour") === "24" ? "00" : get("hour");
  return `${get("year")}-${get("month")}-${get("day")}T${hour}:${get("minute")}`;
}

/**
 * Converts an HTML datetime-local input value ("YYYY-MM-DDTHH:mm") representing Africa/Lagos (WAT, +01:00)
 * into a UTC ISO string for API persistence.
 */
export function fromLagosDatetimeLocal(localValue: string): string {
  const trimmed = localValue.trim();
  if (!trimmed) return "";
  const withSeconds = trimmed.length === 16 ? `${trimmed}:00` : trimmed;
  return new Date(`${withSeconds}+01:00`).toISOString();
}
