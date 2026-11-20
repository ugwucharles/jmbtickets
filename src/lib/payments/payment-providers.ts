import crypto from "crypto";
import { PaymentProvider } from "@prisma/client";
import { BadRequestError, UnauthorizedError } from "@/lib/api/api-error";
import { toMinorUnits, fromMinorUnits } from "@/lib/utils";

export type SupportedGatewayProvider = "PAYSTACK";

export interface GatewayInitializeInput {
  reference: string;
  amountMinorUnits: number;
  currency: string;
  customerEmail: string;
  customerName?: string;
  customerPhone?: string;
  callbackUrl: string;
  subaccountCode?: string;
  transactionChargeMinorUnits?: number;
  bearer?: "account" | "subaccount";
  metadata: {
    bookingId: string;
    bookingReference: string;
    eventId: string;
    organizerId: string;
    expectedTicketCount: number;
    [key: string]: unknown;
  };
}

export interface GatewayInitializeResult {
  provider: SupportedGatewayProvider;
  reference: string;
  checkoutUrl: string;
  accessCode?: string;
  rawResponse?: Record<string, unknown>;
}

export type NormalizedGatewayTxStatus =
  | "success"
  | "failed"
  | "pending"
  | "abandoned"
  | "refunded";

export interface GatewayVerifyResult {
  provider: SupportedGatewayProvider;
  reference: string;
  providerTransactionId: string;
  status: NormalizedGatewayTxStatus;
  amountMinorUnits: number;
  feesMinorUnits?: number;
  currency: string;
  paymentMethod?: string;
  subaccountCode?: string;
  bookingIdFromMeta?: string;
  bookingReferenceFromMeta?: string;
  failureReason?: string;
  rawResponse?: Record<string, unknown>;
}

export interface ParsedWebhookNotification {
  provider: SupportedGatewayProvider;
  externalEventId: string;
  eventType: string;
  reference: string | null;
  providerTransactionId?: string;
  webhookStatus: NormalizedGatewayTxStatus;
  amountMinorUnits?: number;
  currency?: string;
  rawPayload: Record<string, unknown>;
}

export interface GatewayRefundInput {
  reference: string;
  providerTransactionId?: string | null;
  amountMinorUnits: number;
  currency: string;
  reason?: string;
}

export interface GatewayRefundResult {
  provider: SupportedGatewayProvider;
  refundReference: string;
  status: "processed" | "pending" | "failed";
  amountMinorUnits: number;
  currency: string;
  failureReason?: string;
  rawResponse?: Record<string, unknown>;
}

export interface GatewaySubaccountVerifyResult {
  provider: SupportedGatewayProvider;
  providerAccountId: string;
  verified: boolean;
  businessName?: string;
  bankName?: string;
  accountNumberMasked?: string;
  active?: boolean;
  message?: string;
}

export interface PaymentGatewayAdapter {
  readonly provider: SupportedGatewayProvider;
  initializeTransaction(
    input: GatewayInitializeInput
  ): Promise<GatewayInitializeResult>;
  verifyTransaction(
    reference: string,
    providerTransactionId?: string
  ): Promise<GatewayVerifyResult>;
  initiateRefund(input: GatewayRefundInput): Promise<GatewayRefundResult>;
  verifyRefund(refundReference: string): Promise<GatewayRefundResult>;
  verifySubaccount?(
    providerAccountId: string
  ): Promise<GatewaySubaccountVerifyResult>;
  verifyWebhookSignature(rawBody: string, headers: Headers): boolean;
  parseWebhookEvent(rawBody: string): ParsedWebhookNotification;
}

/**
 * Constant-time string digest comparison to prevent timing oracle attacks on webhook signatures.
 */
function constantTimeHexOrStringEqual(a: string, b: string): boolean {
  if (!a || !b) return false;
  const bufA = Buffer.from(a.trim(), "utf8");
  const bufB = Buffer.from(b.trim(), "utf8");
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Ensures live production payment keys are never used in development/testing
 * and enforces explicit sandbox/test key prefixes (`sk_test_*`, `FLWSECK_TEST*`).
 */
export function assertSandboxKeyOnly(
  provider: SupportedGatewayProvider,
  secretKey: string
): void {
  const trimmed = secretKey.trim();
  if (!trimmed) {
    throw new BadRequestError(
      `${provider} secret key is not configured in environment variables.`,
      "PAYMENT_PROVIDER_NOT_CONFIGURED"
    );
  }

  if (provider === "PAYSTACK") {
    if (trimmed.startsWith("sk_live_")) {
      throw new BadRequestError(
        "SECURITY BLOCK: Live Paystack secret key (sk_live_*) detected. Only Paystack test keys (sk_test_*) are permitted in Phase 4 development/testing.",
        "LIVE_PAYMENT_KEY_FORBIDDEN"
      );
    }
    if (!trimmed.startsWith("sk_test_")) {
      throw new BadRequestError(
        "INVALID SANDBOX KEY: Paystack secret key must use the explicit test prefix (sk_test_*).",
        "INVALID_SANDBOX_KEY_PREFIX"
      );
    }
  }
}

/**
 * ==============================================================================
 * PAYSTACK OFFICIAL API ADAPTER (https://api.paystack.co)
 * ==============================================================================
 */
export class PaystackGatewayAdapter implements PaymentGatewayAdapter {
  public readonly provider = "PAYSTACK" as const;
  private readonly baseUrl = "https://api.paystack.co";

  constructor(
    private readonly secretKeyOverride?: string,
    private readonly fetchImpl: typeof fetch = fetch
  ) {}

  private getSecretKey(): string {
    const key = (
      this.secretKeyOverride ??
      process.env.PAYSTACK_SECRET_KEY ??
      ""
    ).trim();
    assertSandboxKeyOnly("PAYSTACK", key);
    return key;
  }

  async initializeTransaction(
    input: GatewayInitializeInput
  ): Promise<GatewayInitializeResult> {
    const secretKey = this.getSecretKey();

    const payload: Record<string, unknown> = {
      email: input.customerEmail,
      amount: input.amountMinorUnits, // Paystack expects amount in minor units (kobo/cents)
      currency: input.currency.toUpperCase(),
      reference: input.reference,
      callback_url: input.callbackUrl,
      metadata: {
        ...input.metadata,
        custom_fields: [
          {
            display_name: "Booking Reference",
            variable_name: "booking_reference",
            value: input.metadata.bookingReference,
          },
        ],
      },
    };

    if (input.subaccountCode) {
      payload.subaccount = input.subaccountCode;
      if (
        typeof input.transactionChargeMinorUnits === "number" &&
        input.transactionChargeMinorUnits >= 0
      ) {
        payload.transaction_charge = input.transactionChargeMinorUnits;
      }
      if (input.bearer) {
        payload.bearer = input.bearer;
      }
    }

    const res = await this.fetchImpl(`${this.baseUrl}/transaction/initialize`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${secretKey}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(payload),
    });

    const json = (await res.json().catch(() => null)) as {
      status?: boolean;
      message?: string;
      data?: {
        authorization_url?: string;
        access_code?: string;
        reference?: string;
      };
    } | null;

    if (!res.ok || !json?.status || !json.data?.authorization_url) {
      throw new BadRequestError(
        `Paystack payment initialization failed: ${json?.message || `HTTP ${res.status}`}`,
        "PAYMENT_INIT_FAILED"
      );
    }

    return {
      provider: "PAYSTACK",
      reference: json.data.reference || input.reference,
      checkoutUrl: json.data.authorization_url,
      accessCode: json.data.access_code,
      rawResponse: {
        status: json.status,
        message: json.message,
        reference: json.data.reference || input.reference,
      },
    };
  }

  async verifyTransaction(reference: string): Promise<GatewayVerifyResult> {
    const secretKey = this.getSecretKey();

    const res = await this.fetchImpl(
      `${this.baseUrl}/transaction/verify/${encodeURIComponent(reference)}`,
      {
        method: "GET",
        headers: {
          Authorization: `Bearer ${secretKey}`,
          Accept: "application/json",
        },
      }
    );

    const json = (await res.json().catch(() => null)) as {
      status?: boolean;
      message?: string;
      data?: {
        id?: number | string;
        status?: string;
        reference?: string;
        amount?: number;
        fees?: number | null;
        currency?: string;
        channel?: string;
        gateway_response?: string;
        subaccount?: { subaccount_code?: string } | null;
        metadata?: Record<string, unknown> | null;
      };
    } | null;

    if (!res.ok || !json?.status || !json.data) {
      throw new BadRequestError(
        `Paystack transaction verification failed: ${json?.message || `HTTP ${res.status}`}`,
        "PAYMENT_VERIFICATION_FAILED"
      );
    }

    const data = json.data;
    const rawStatus = (data.status || "").toLowerCase();
    let normalizedStatus: NormalizedGatewayTxStatus = "pending";
    if (rawStatus === "success") normalizedStatus = "success";
    else if (rawStatus === "failed") normalizedStatus = "failed";
    else if (rawStatus === "abandoned") normalizedStatus = "abandoned";
    else if (rawStatus === "reversed" || rawStatus === "refunded")
      normalizedStatus = "refunded";

    const meta =
      data.metadata && typeof data.metadata === "object"
        ? data.metadata
        : undefined;

    return {
      provider: "PAYSTACK",
      reference: String(data.reference || reference),
      providerTransactionId: String(data.id ?? reference),
      status: normalizedStatus,
      amountMinorUnits: Number(data.amount ?? 0),
      feesMinorUnits:
        typeof data.fees === "number" && Number.isFinite(data.fees) && data.fees >= 0
          ? Math.round(data.fees)
          : undefined,
      currency: String(data.currency || "NGN").toUpperCase(),
      paymentMethod: data.channel || undefined,
      subaccountCode: data.subaccount?.subaccount_code || undefined,
      bookingIdFromMeta:
        typeof meta?.bookingId === "string" ? meta.bookingId : undefined,
      bookingReferenceFromMeta:
        typeof meta?.bookingReference === "string"
          ? meta.bookingReference
          : undefined,
      failureReason:
        normalizedStatus === "failed" || normalizedStatus === "abandoned"
          ? data.gateway_response || `Transaction ${normalizedStatus}`
          : undefined,
      rawResponse: {
        id: data.id,
        status: data.status,
        reference: data.reference,
        amount: data.amount,
        currency: data.currency,
        channel: data.channel,
        gateway_response: data.gateway_response,
      },
    };
  }

  async initiateRefund(input: GatewayRefundInput): Promise<GatewayRefundResult> {
    const secretKey = this.getSecretKey();

    const res = await this.fetchImpl(`${this.baseUrl}/refund`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${secretKey}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        transaction: input.providerTransactionId || input.reference,
        amount: input.amountMinorUnits,
        currency: input.currency.toUpperCase(),
        customer_note: input.reason || "JMBTicket booking refund",
        merchant_note: input.reason || "JMBTicket booking refund",
      }),
    });

    const json = (await res.json().catch(() => null)) as {
      status?: boolean;
      message?: string;
      data?: {
        id?: number | string;
        status?: string;
        amount?: number;
        fees?: number | null;
        currency?: string;
      };
    } | null;

    if (!res.ok || !json?.status || !json.data) {
      throw new BadRequestError(
        `Paystack refund request failed: ${json?.message || `HTTP ${res.status}`}`,
        "PAYMENT_REFUND_FAILED"
      );
    }

    const rawStatus = String(json.data.status || "pending").toLowerCase();
    const status: GatewayRefundResult["status"] =
      rawStatus === "processed"
        ? "processed"
        : rawStatus === "failed"
        ? "failed"
        : "pending";

    return {
      provider: "PAYSTACK",
      refundReference: String(json.data.id ?? input.reference),
      status,
      amountMinorUnits: Number(json.data.amount ?? input.amountMinorUnits),
      currency: String(json.data.currency || input.currency).toUpperCase(),
      rawResponse: {
        id: json.data.id,
        status: json.data.status,
        amount: json.data.amount,
        currency: json.data.currency,
      },
    };
  }

  async verifyRefund(refundReference: string): Promise<GatewayRefundResult> {
    const secretKey = this.getSecretKey();

    const res = await this.fetchImpl(
      `${this.baseUrl}/refund/${encodeURIComponent(refundReference)}`,
      {
        method: "GET",
        headers: {
          Authorization: `Bearer ${secretKey}`,
          Accept: "application/json",
        },
      }
    );

    const json = (await res.json().catch(() => null)) as {
      status?: boolean;
      message?: string;
      data?: {
        id?: number | string;
        status?: string;
        amount?: number;
        fees?: number | null;
        currency?: string;
      };
    } | null;

    if (!res.ok || !json?.status || !json.data) {
      throw new BadRequestError(
        `Paystack refund verification failed: ${json?.message || `HTTP ${res.status}`}`,
        "PAYMENT_REFUND_VERIFICATION_FAILED"
      );
    }

    const rawStatus = String(json.data.status || "pending").toLowerCase();
    const status: GatewayRefundResult["status"] =
      rawStatus === "processed"
        ? "processed"
        : rawStatus === "failed"
        ? "failed"
        : "pending";

    return {
      provider: "PAYSTACK",
      refundReference: String(json.data.id ?? refundReference),
      status,
      amountMinorUnits: Number(json.data.amount ?? 0),
      currency: String(json.data.currency || "NGN").toUpperCase(),
      rawResponse: {
        id: json.data.id,
        status: json.data.status,
        amount: json.data.amount,
        currency: json.data.currency,
      },
    };
  }

  verifyWebhookSignature(rawBody: string, headers: Headers): boolean {
    const signatureHeader = headers.get("x-paystack-signature");
    if (!signatureHeader) return false;

    const secretKey = (
      this.secretKeyOverride ??
      process.env.PAYSTACK_SECRET_KEY ??
      ""
    ).trim();
    if (!secretKey) return false;

    const expectedHmac = crypto
      .createHmac("sha512", secretKey)
      .update(rawBody, "utf8")
      .digest("hex");

    return constantTimeHexOrStringEqual(signatureHeader.toLowerCase(), expectedHmac.toLowerCase());
  }

  parseWebhookEvent(rawBody: string): ParsedWebhookNotification {
    const parsed = JSON.parse(rawBody) as {
      event?: string;
      data?: {
        id?: number | string;
        reference?: string;
        transaction_reference?: string;
        status?: string;
        amount?: number;
        fees?: number | null;
        currency?: string;
      };
    };

    const eventType = String(parsed.event || "unknown");
    const data = parsed.data || {};
    const reference =
      typeof data.reference === "string"
        ? data.reference
        : typeof data.transaction_reference === "string"
        ? data.transaction_reference
        : null;

    let webhookStatus: NormalizedGatewayTxStatus = "pending";
    if (eventType === "charge.success") {
      webhookStatus = "success";
    } else if (
      eventType === "refund.processed" ||
      (eventType.startsWith("refund.") && data.status === "processed")
    ) {
      webhookStatus = "refunded";
    } else if (eventType === "refund.pending" || eventType === "refund.processing") {
      webhookStatus = "pending";
    } else if (eventType === "charge.failed" || eventType === "refund.failed") {
      webhookStatus = "failed";
    } else if (data.status === "success") {
      webhookStatus = "success";
    } else if (data.status === "failed") {
      webhookStatus = "failed";
    }

    const externalEventId = `paystack:${eventType}:${reference || data.id || crypto.createHash("sha256").update(rawBody).digest("hex").slice(0, 16)}`;

    return {
      provider: "PAYSTACK",
      externalEventId,
      eventType,
      reference,
      providerTransactionId: data.id !== undefined ? String(data.id) : undefined,
      webhookStatus,
      amountMinorUnits:
        typeof data.amount === "number" ? data.amount : undefined,
      currency:
        typeof data.currency === "string"
          ? data.currency.toUpperCase()
          : undefined,
      rawPayload: parsed as unknown as Record<string, unknown>,
    };
  }

  async verifySubaccount(
    providerAccountId: string
  ): Promise<GatewaySubaccountVerifyResult> {
    const secretKey = this.getSecretKey();
    const res = await this.fetchImpl(
      `${this.baseUrl}/subaccount/${encodeURIComponent(providerAccountId)}`,
      {
        method: "GET",
        headers: {
          Authorization: `Bearer ${secretKey}`,
          Accept: "application/json",
        },
      }
    );

    const json = (await res.json().catch(() => null)) as {
      status?: boolean;
      message?: string;
      data?: {
        subaccount_code?: string;
        business_name?: string;
        settlement_bank?: string;
        account_number?: string;
        active?: boolean;
        is_verified?: boolean;
      };
    } | null;

    if (!res.ok || !json?.status || !json.data) {
      return {
        provider: "PAYSTACK",
        providerAccountId,
        verified: false,
        message: json?.message || `Paystack verification HTTP ${res.status}`,
      };
    }

    const acct = json.data.account_number || "";
    const masked =
      acct.length >= 4 ? `${"*".repeat(Math.max(0, acct.length - 4))}${acct.slice(-4)}` : undefined;

    return {
      provider: "PAYSTACK",
      providerAccountId: json.data.subaccount_code || providerAccountId,
      verified: json.data.active !== false,
      businessName: json.data.business_name,
      bankName: json.data.settlement_bank,
      accountNumberMasked: masked,
      active: json.data.active,
      message: json.message || "Subaccount verified via Paystack.",
    };
  }
}

/**
 * Registry of payment gateway adapters (supports injecting mock adapters in tests).
 */
const adapterOverrides = new Map<SupportedGatewayProvider, PaymentGatewayAdapter>();

export function setPaymentGatewayAdapterOverride(
  provider: SupportedGatewayProvider,
  adapter: PaymentGatewayAdapter | null
): void {
  if (adapter) {
    adapterOverrides.set(provider, adapter);
  } else {
    adapterOverrides.delete(provider);
  }
}

export function clearAllPaymentGatewayAdapterOverrides(): void {
  adapterOverrides.clear();
}

export function getPaymentGatewayAdapter(
  provider: SupportedGatewayProvider | PaymentProvider
): PaymentGatewayAdapter {
  if (provider !== "PAYSTACK") {
    throw new BadRequestError(
      `Unsupported payment gateway provider: ${provider}. JMBTickets exclusively supports PAYSTACK.`,
      "UNSUPPORTED_PAYMENT_PROVIDER"
    );
  }

  const override = adapterOverrides.get(provider);
  if (override) return override;

  return new PaystackGatewayAdapter();
}
