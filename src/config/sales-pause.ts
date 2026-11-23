import { ServiceUnavailableError } from "@/lib/api/api-error";

export const TICKET_SALES_PAUSED_MESSAGE =
  "Ticket sales are temporarily unavailable. Please check back shortly.";

/**
 * Central feature flag controlling temporary ticket sales pause.
 *
 * Precedence:
 * 1. Environment variable `TICKET_SALES_PAUSED`:
 *    - "false" or "0" => sales OPEN
 *    - "true" or "1"  => sales PAUSED
 * 2. Fallback default: `DEFAULT_TICKET_SALES_PAUSED` (currently `true` — sales PAUSED).
 *
 * To re-enable ticket sales without a major code change:
 * - Option A (instant via Vercel): Set `TICKET_SALES_PAUSED=false` in Production
 *   Environment Variables and redeploy.
 * - Option B (in code): Change `DEFAULT_TICKET_SALES_PAUSED` below to `false` and deploy.
 */
const DEFAULT_TICKET_SALES_PAUSED = true;

export function isTicketSalesPaused(): boolean {
  const raw = process.env.TICKET_SALES_PAUSED?.trim().toLowerCase();
  if (raw === "false" || raw === "0") {
    return false;
  }
  if (raw === "true" || raw === "1") {
    return true;
  }
  return DEFAULT_TICKET_SALES_PAUSED;
}

/**
 * Backend guard enforcing the temporary ticket sales pause on all new booking,
 * free ticket claim, and new payment initialization paths.
 *
 * Does NOT block existing payment verification, Paystack webhooks, ticket issuance
 * for already-initiated transactions, booking retrieval, or ticket scanning.
 */
export function assertTicketSalesOpen(): void {
  if (isTicketSalesPaused()) {
    throw new ServiceUnavailableError(
      TICKET_SALES_PAUSED_MESSAGE,
      "TICKET_SALES_PAUSED"
    );
  }
}
