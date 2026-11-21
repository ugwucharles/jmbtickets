import { BadRequestError } from "@/lib/api/api-error";
import { assertSandboxKeyOnly } from "@/lib/payments/payment-providers";

export interface NigerianBank {
  name: string;
  code: string;
  slug: string;
}

export interface ResolvedBankAccount {
  accountNumber: string;
  accountName: string;
  bankCode: string;
}

export interface CreatedPaystackSubaccount {
  subaccountCode: string;
  businessName: string;
  settlementBank: string;
  accountNumber: string;
}

const PAYSTACK_BASE_URL = "https://api.paystack.co";

function getPaystackSecretKey(): string {
  const key = (process.env.PAYSTACK_SECRET_KEY || "").trim();
  assertSandboxKeyOnly("PAYSTACK", key);
  return key;
}

const FALLBACK_NIGERIAN_BANKS: NigerianBank[] = [
  { name: "Access Bank", code: "044", slug: "access-bank" },
  { name: "Citibank Nigeria", code: "023", slug: "citibank-nigeria" },
  { name: "Ecobank Nigeria", code: "050", slug: "ecobank-nigeria" },
  { name: "Fidelity Bank", code: "070", slug: "fidelity-bank" },
  { name: "First Bank of Nigeria", code: "011", slug: "first-bank-of-nigeria" },
  { name: "First City Monument Bank", code: "214", slug: "first-city-monument-bank" },
  { name: "Guaranty Trust Bank", code: "058", slug: "guaranty-trust-bank" },
  { name: "Keystone Bank", code: "082", slug: "keystone-bank" },
  { name: "Kuda Bank", code: "50211", slug: "kuda-bank" },
  { name: "Moniepoint MFB", code: "50515", slug: "moniepoint-mfb-ng" },
  { name: "OPay Digital Services Limited", code: "999992", slug: "paycom" },
  { name: "PalmPay", code: "999991", slug: "palmpay" },
  { name: "Polaris Bank", code: "076", slug: "polaris-bank" },
  { name: "Providus Bank", code: "101", slug: "providus-bank" },
  { name: "Stanbic IBTC Bank", code: "221", slug: "stanbic-ibtc-bank" },
  { name: "Standard Chartered Bank", code: "068", slug: "standard-chartered-bank" },
  { name: "Sterling Bank", code: "232", slug: "sterling-bank" },
  { name: "Union Bank of Nigeria", code: "032", slug: "union-bank-of-nigeria" },
  { name: "United Bank For Africa", code: "033", slug: "united-bank-for-africa" },
  { name: "Unity Bank", code: "215", slug: "unity-bank" },
  { name: "Wema Bank", code: "035", slug: "wema-bank" },
  { name: "Zenith Bank", code: "057", slug: "zenith-bank" },
];

export class PaystackBankService {
  /**
   * Lists active Nigerian banks from Paystack API (with fallback list on network hiccup).
   */
  static async listNigerianBanks(): Promise<NigerianBank[]> {
    try {
      const secretKey = getPaystackSecretKey();
      const res = await fetch(
        `${PAYSTACK_BASE_URL}/bank?country=nigeria&currency=NGN&perPage=100`,
        {
          method: "GET",
          headers: {
            Authorization: `Bearer ${secretKey}`,
            Accept: "application/json",
          },
          cache: "no-store",
        }
      );

      const json = (await res.json().catch(() => null)) as {
        status?: boolean;
        data?: Array<{
          name?: string;
          code?: string;
          slug?: string;
          active?: boolean;
          is_deleted?: boolean;
        }>;
      } | null;

      if (res.ok && json?.status && Array.isArray(json.data) && json.data.length > 0) {
        const seen = new Set<string>();
        const banks: NigerianBank[] = [];
        for (const b of json.data) {
          if (!b.name || !b.code || b.is_deleted || b.active === false) continue;
          if (seen.has(b.code)) continue;
          seen.add(b.code);
          banks.push({
            name: b.name.trim(),
            code: b.code.trim(),
            slug: (b.slug || b.code).trim(),
          });
        }
        banks.sort((a, b) => a.name.localeCompare(b.name));
        return banks;
      }
    } catch {
      // Fallback to curated Nigerian banks list
    }
    return FALLBACK_NIGERIAN_BANKS;
  }

  /**
   * Resolves a 10-digit Nigerian NUBAN account number against Paystack's Bank Resolve API.
   */
  static async resolveAccountNumber(
    accountNumber: string,
    bankCode: string
  ): Promise<ResolvedBankAccount> {
    const cleanedAcct = accountNumber.replace(/\D/g, "");
    if (!/^\d{10}$/.test(cleanedAcct)) {
      throw new BadRequestError(
        "Nigerian bank account number must be exactly 10 digits.",
        "INVALID_ACCOUNT_NUMBER"
      );
    }

    const cleanedBankCode = bankCode.trim();
    if (!cleanedBankCode) {
      throw new BadRequestError("Bank code is required.", "MISSING_BANK_CODE");
    }

    const secretKey = getPaystackSecretKey();
    const res = await fetch(
      `${PAYSTACK_BASE_URL}/bank/resolve?account_number=${encodeURIComponent(
        cleanedAcct
      )}&bank_code=${encodeURIComponent(cleanedBankCode)}`,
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
        account_number?: string;
        account_name?: string;
      };
    } | null;

    if (!res.ok || !json?.status || !json.data?.account_name) {
      throw new BadRequestError(
        json?.message ||
          "Could not verify this bank account with Paystack. Please check the bank and account number.",
        "BANK_ACCOUNT_RESOLUTION_FAILED"
      );
    }

    return {
      accountNumber: json.data.account_number || cleanedAcct,
      accountName: json.data.account_name.trim(),
      bankCode: cleanedBankCode,
    };
  }

  /**
   * Provisions a Paystack Subaccount on behalf of the organizer.
   * Organizers never manually create or enter subaccount codes.
   */
  static async createSubaccount(params: {
    businessName: string;
    bankCode: string;
    accountNumber: string;
    primaryContactEmail?: string;
    description?: string;
  }): Promise<CreatedPaystackSubaccount> {
    const cleanedAcct = params.accountNumber.replace(/\D/g, "");
    if (!/^\d{10}$/.test(cleanedAcct)) {
      throw new BadRequestError(
        "Nigerian bank account number must be exactly 10 digits.",
        "INVALID_ACCOUNT_NUMBER"
      );
    }

    const secretKey = getPaystackSecretKey();
    const res = await fetch(`${PAYSTACK_BASE_URL}/subaccount`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${secretKey}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        business_name: params.businessName.trim().slice(0, 100),
        settlement_bank: params.bankCode.trim(),
        account_number: cleanedAcct,
        percentage_charge: 0,
        ...(params.primaryContactEmail
          ? { primary_contact_email: params.primaryContactEmail }
          : {}),
        description:
          params.description || `JMBTickets payout subaccount for ${params.businessName}`,
      }),
    });

    const json = (await res.json().catch(() => null)) as {
      status?: boolean;
      message?: string;
      data?: {
        subaccount_code?: string;
        business_name?: string;
        settlement_bank?: string;
        account_number?: string;
      };
    } | null;

    if (!res.ok || !json?.status || !json.data?.subaccount_code) {
      throw new BadRequestError(
        `Paystack subaccount creation failed: ${json?.message || `HTTP ${res.status}`}`,
        "SUBACCOUNT_CREATION_FAILED"
      );
    }

    return {
      subaccountCode: json.data.subaccount_code,
      businessName: json.data.business_name || params.businessName,
      settlementBank: json.data.settlement_bank || params.bankCode,
      accountNumber: json.data.account_number || cleanedAcct,
    };
  }
}
