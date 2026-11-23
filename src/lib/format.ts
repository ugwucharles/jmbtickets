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
