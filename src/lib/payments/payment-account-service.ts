import { prisma } from "@/lib/prisma";
import { PaymentProvider, Prisma } from "@prisma/client";
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from "@/lib/api/api-error";
import { DEFAULT_CURRENCY, SUPPORTED_CURRENCIES } from "@/constants";
import {
  GatewaySubaccountVerifyResult,
  getPaymentGatewayAdapter,
} from "@/lib/payments/payment-providers";

export interface CreateOrganizerPaymentAccountParams {
  organizerId: string;
  actorUserId: string;
  provider: "PAYSTACK";
  providerAccountId: string;
  accountName?: string;
  accountNumberLast4?: string;
  bankName?: string;
  bankCode?: string;
  currency?: string;
  isDefault?: boolean;
  verifyWithProvider?: boolean;
}

export interface UpdateOrganizerPaymentAccountParams {
  accountId: string;
  organizerId: string;
  actorUserId: string;
  isDefault?: boolean;
  verifyWithProvider?: boolean;
}

export interface AdminUpdatePaymentAccountParams {
  accountId: string;
  actorUserId: string;
  isVerified?: boolean;
  isPayoutEligible?: boolean;
  isDefault?: boolean;
  verifyWithProvider?: boolean;
  reason?: string;
}

export interface SafePaymentAccountDTO {
  id: string;
  organizerId: string;
  provider: PaymentProvider;
  providerAccountId: string;
  accountName: string | null;
  accountNumberLast4: string | null;
  bankName: string | null;
  bankCode: string | null;
  currency: string;
  isVerified: boolean;
  isPayoutEligible: boolean;
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
  providerVerification?: {
    checked: boolean;
    verified: boolean;
    message?: string;
  };
  organizer?: {
    id: string;
    organizationName: string;
    slug: string;
    isVerified: boolean;
    isSuspended: boolean;
  };
}

function serializePaymentAccount(
  account: {
    id: string;
    organizerId: string;
    provider: PaymentProvider;
    providerAccountId: string;
    accountName: string | null;
    accountNumberLast4: string | null;
    bankName: string | null;
    bankCode: string | null;
    currency: string;
    isVerified: boolean;
    isPayoutEligible: boolean;
    isDefault: boolean;
    createdAt: Date;
    updatedAt: Date;
    organizer?: {
      id: string;
      organizationName: string;
      slug: string;
      isVerified: boolean;
      isSuspended: boolean;
    };
  },
  verification?: GatewaySubaccountVerifyResult
): SafePaymentAccountDTO {
  return {
    id: account.id,
    organizerId: account.organizerId,
    provider: account.provider,
    providerAccountId: account.providerAccountId,
    accountName: account.accountName,
    accountNumberLast4: account.accountNumberLast4,
    bankName: account.bankName,
    bankCode: account.bankCode,
    currency: account.currency,
    isVerified: account.isVerified,
    isPayoutEligible: account.isPayoutEligible,
    isDefault: account.isDefault,
    createdAt: account.createdAt.toISOString(),
    updatedAt: account.updatedAt.toISOString(),
    ...(verification
      ? {
          providerVerification: {
            checked: true,
            verified: verification.verified,
            message: verification.message,
          },
        }
      : {}),
    ...(account.organizer ? { organizer: account.organizer } : {}),
  };
}

export class PaymentAccountService {
  /**
   * Lists safe payment account projections belonging to a single organizer.
   */
  static async listOrganizerAccounts(
    organizerId: string
  ): Promise<SafePaymentAccountDTO[]> {
    const accounts = await prisma.paymentAccount.findMany({
      where: { organizerId },
      orderBy: [{ isDefault: "desc" }, { createdAt: "desc" }],
      select: {
        id: true,
        organizerId: true,
        provider: true,
        providerAccountId: true,
        accountName: true,
        accountNumberLast4: true,
        bankName: true,
        bankCode: true,
        currency: true,
        isVerified: true,
        isPayoutEligible: true,
        isDefault: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    return accounts.map((a) => serializePaymentAccount(a));
  }

  /**
   * Attempts server-side verification of a provider subaccount via the gateway adapter.
   */
  private static async checkSubaccountWithProvider(
    provider: "PAYSTACK",
    providerAccountId: string
  ): Promise<GatewaySubaccountVerifyResult> {
    const adapter = getPaymentGatewayAdapter(provider);
    if (!adapter.verifySubaccount) {
      return {
        provider,
        providerAccountId,
        verified: false,
        message: `${provider} adapter does not support subaccount verification.`,
      };
    }

    try {
      return await adapter.verifySubaccount(providerAccountId);
    } catch (err) {
      return {
        provider,
        providerAccountId,
        verified: false,
        message:
          err instanceof Error
            ? err.message
            : "Provider verification unavailable.",
      };
    }
  }

  /**
   * Adds a new payment account configuration for an organizer.
   * Ensures atomicity for default-account selection and verifies with provider when requested.
   */
  static async createOrganizerAccount(
    params: CreateOrganizerPaymentAccountParams
  ): Promise<SafePaymentAccountDTO> {
    const organizer = await prisma.organizerProfile.findUnique({
      where: { id: params.organizerId },
      select: { id: true, isSuspended: true, suspendedReason: true },
    });

    if (!organizer) {
      throw new NotFoundError("Organizer profile not found.");
    }
    if (organizer.isSuspended) {
      throw new ForbiddenError(
        organizer.suspendedReason
          ? `Organizer account is suspended: ${organizer.suspendedReason}`
          : "Suspended organizers cannot configure payment accounts.",
        "ORGANIZER_SUSPENDED"
      );
    }

    const currency = (params.currency || DEFAULT_CURRENCY).trim().toUpperCase();
    if (!(SUPPORTED_CURRENCIES as readonly string[]).includes(currency)) {
      throw new BadRequestError(
        `Unsupported currency "${currency}". Only ${SUPPORTED_CURRENCIES.join(", ")} is supported.`,
        "UNSUPPORTED_CURRENCY"
      );
    }

    const existingConflict = await prisma.paymentAccount.findUnique({
      where: {
        provider_providerAccountId: {
          provider: params.provider,
          providerAccountId: params.providerAccountId,
        },
      },
      select: { id: true },
    });
    if (existingConflict) {
      throw new ConflictError(
        "A payment account with this provider and account ID already exists.",
        "PAYMENT_ACCOUNT_CONFLICT"
      );
    }

    let providerCheck: GatewaySubaccountVerifyResult | undefined;
    if (params.verifyWithProvider) {
      providerCheck = await this.checkSubaccountWithProvider(
        params.provider,
        params.providerAccountId
      );
    }

    const resolvedVerified = providerCheck?.verified === true;
    const resolvedPayoutEligible = resolvedVerified;

    const existingCount = await prisma.paymentAccount.count({
      where: { organizerId: params.organizerId },
    });
    const shouldBeDefault =
      params.isDefault === true || existingCount === 0;

    const created = await prisma.$transaction(async (tx) => {
      if (shouldBeDefault) {
        await tx.paymentAccount.updateMany({
          where: { organizerId: params.organizerId, isDefault: true },
          data: { isDefault: false },
        });
      }

      const account = await tx.paymentAccount.create({
        data: {
          organizerId: params.organizerId,
          provider: params.provider,
          providerAccountId: params.providerAccountId,
          accountName:
            params.accountName || providerCheck?.businessName || null,
          accountNumberLast4:
            params.accountNumberLast4 ||
            (providerCheck?.accountNumberMasked
              ? providerCheck.accountNumberMasked.slice(-4)
              : null),
          bankName: params.bankName || providerCheck?.bankName || null,
          bankCode: params.bankCode || null,
          currency,
          isVerified: resolvedVerified,
          isPayoutEligible: resolvedPayoutEligible,
          isDefault: shouldBeDefault,
          metadata: providerCheck
            ? ({
                verifiedAt: new Date().toISOString(),
                providerVerified: providerCheck.verified,
                providerMessage: providerCheck.message,
              } as Prisma.InputJsonValue)
            : Prisma.JsonNull,
        },
        select: {
          id: true,
          organizerId: true,
          provider: true,
          providerAccountId: true,
          accountName: true,
          accountNumberLast4: true,
          bankName: true,
          bankCode: true,
          currency: true,
          isVerified: true,
          isPayoutEligible: true,
          isDefault: true,
          createdAt: true,
          updatedAt: true,
        },
      });

      await tx.auditLog.create({
        data: {
          userId: params.actorUserId,
          action: "PAYMENT_ACCOUNT_ADDED",
          entityType: "PaymentAccount",
          entityId: account.id,
          metadata: {
            organizerId: params.organizerId,
            provider: account.provider,
            isDefault: account.isDefault,
            isVerified: account.isVerified,
          } as Prisma.InputJsonValue,
        },
      });

      return account;
    });

    return serializePaymentAccount(created, providerCheck);
  }

  /**
   * Allows an organizer to set one of their eligible/existing accounts as default or re-verify with provider.
   * Strictly enforces organizer ownership.
   */
  static async updateOrganizerAccount(
    params: UpdateOrganizerPaymentAccountParams
  ): Promise<SafePaymentAccountDTO> {
    const account = await prisma.paymentAccount.findUnique({
      where: { id: params.accountId },
      select: {
        id: true,
        organizerId: true,
        provider: true,
        providerAccountId: true,
        accountName: true,
        bankName: true,
        isVerified: true,
        isPayoutEligible: true,
        isDefault: true,
        organizer: {
          select: { isSuspended: true, suspendedReason: true },
        },
      },
    });

    if (!account) {
      throw new NotFoundError("Payment account not found.");
    }
    if (account.organizerId !== params.organizerId) {
      throw new ForbiddenError(
        "You do not have permission to manage another organizer's payment account."
      );
    }
    if (account.organizer.isSuspended) {
      throw new ForbiddenError(
        account.organizer.suspendedReason
          ? `Organizer account is suspended: ${account.organizer.suspendedReason}`
          : "Suspended organizers cannot modify payment accounts.",
        "ORGANIZER_SUSPENDED"
      );
    }

    let providerCheck: GatewaySubaccountVerifyResult | undefined;
    if (
      params.verifyWithProvider &&
      account.provider === "PAYSTACK"
    ) {
      providerCheck = await this.checkSubaccountWithProvider(
        account.provider,
        account.providerAccountId
      );
    }

    const updated = await prisma.$transaction(async (tx) => {
      if (params.isDefault === true) {
        await tx.paymentAccount.updateMany({
          where: { organizerId: params.organizerId, isDefault: true },
          data: { isDefault: false },
        });
      }

      const data: Prisma.PaymentAccountUpdateInput = {};
      if (params.isDefault !== undefined) {
        data.isDefault = params.isDefault;
      }
      if (providerCheck) {
        data.isVerified = providerCheck.verified;
        data.isPayoutEligible = providerCheck.verified;
        if (!account.accountName && providerCheck.businessName) {
          data.accountName = providerCheck.businessName;
        }
        if (!account.bankName && providerCheck.bankName) {
          data.bankName = providerCheck.bankName;
        }
        data.metadata = {
          verifiedAt: new Date().toISOString(),
          providerVerified: providerCheck.verified,
          providerMessage: providerCheck.message,
        } as Prisma.InputJsonValue;
      }

      const record = await tx.paymentAccount.update({
        where: { id: account.id },
        data,
        select: {
          id: true,
          organizerId: true,
          provider: true,
          providerAccountId: true,
          accountName: true,
          accountNumberLast4: true,
          bankName: true,
          bankCode: true,
          currency: true,
          isVerified: true,
          isPayoutEligible: true,
          isDefault: true,
          createdAt: true,
          updatedAt: true,
        },
      });

      await tx.auditLog.create({
        data: {
          userId: params.actorUserId,
          action: "PAYMENT_ACCOUNT_UPDATED",
          entityType: "PaymentAccount",
          entityId: record.id,
          metadata: {
            organizerId: params.organizerId,
            isDefault: record.isDefault,
            isVerified: record.isVerified,
          } as Prisma.InputJsonValue,
        },
      });

      return record;
    });

    return serializePaymentAccount(updated, providerCheck);
  }

  /**
   * Removes an organizer's payment account (unless referenced by existing payouts).
   */
  static async removeOrganizerAccount(
    organizerId: string,
    accountId: string,
    actorUserId: string
  ) {
    const account = await prisma.paymentAccount.findUnique({
      where: { id: accountId },
      select: {
        id: true,
        organizerId: true,
        provider: true,
        isVerified: true,
        isDefault: true,
        _count: { select: { payouts: true } },
        organizer: { select: { isSuspended: true, suspendedReason: true } },
      },
    });

    if (!account) {
      throw new NotFoundError("Payment account not found.");
    }
    if (account.organizerId !== organizerId) {
      throw new ForbiddenError(
        "You do not have permission to delete another organizer's payment account."
      );
    }
    if (account.organizer.isSuspended) {
      throw new ForbiddenError(
        account.organizer.suspendedReason
          ? `Organizer account is suspended: ${account.organizer.suspendedReason}`
          : "Suspended organizers cannot remove payment accounts.",
        "ORGANIZER_SUSPENDED"
      );
    }
    if (account.provider === PaymentProvider.PAYSTACK && account.isVerified) {
      throw new ConflictError(
        "Verified Paystack payment accounts cannot be removed directly. Verify a replacement Paystack account first.",
        "VERIFIED_SUBACCOUNT_LOCKED"
      );
    }
    if (account._count.payouts > 0) {
      throw new ConflictError(
        "This payment account is linked to payout records and cannot be removed."
      );
    }

    await prisma.$transaction(async (tx) => {
      await tx.paymentAccount.delete({ where: { id: accountId } });

      if (account.isDefault) {
        const fallback = await tx.paymentAccount.findFirst({
          where: { organizerId },
          orderBy: { createdAt: "desc" },
          select: { id: true },
        });
        if (fallback) {
          await tx.paymentAccount.update({
            where: { id: fallback.id },
            data: { isDefault: true },
          });
        }
      }

      await tx.auditLog.create({
        data: {
          userId: actorUserId,
          action: "PAYMENT_ACCOUNT_REMOVED",
          entityType: "PaymentAccount",
          entityId: accountId,
          metadata: {
            organizerId,
            provider: account.provider,
          } as Prisma.InputJsonValue,
        },
      });
    });

    return { deleted: true, id: accountId };
  }

  /**
   * Atomically replaces an existing verified Paystack subaccount ONLY after the replacement
   * subaccount is verified with Paystack. The old account remains active until replacement succeeds.
   */
  static async replaceVerifiedPaystackAccount(params: {
    organizerId: string;
    actorUserId: string;
    oldAccountId: string;
    newProviderAccountId: string;
    accountName?: string;
    accountNumberLast4?: string;
    bankName?: string;
    bankCode?: string;
  }): Promise<SafePaymentAccountDTO> {
    const oldAccount = await prisma.paymentAccount.findUnique({
      where: { id: params.oldAccountId },
      select: {
        id: true,
        organizerId: true,
        provider: true,
        isVerified: true,
        organizer: { select: { isSuspended: true, suspendedReason: true } },
      },
    });

    if (!oldAccount || oldAccount.organizerId !== params.organizerId) {
      throw new NotFoundError("Existing Paystack payment account not found.");
    }
    if (oldAccount.organizer.isSuspended) {
      throw new ForbiddenError(
        oldAccount.organizer.suspendedReason
          ? `Organizer account is suspended: ${oldAccount.organizer.suspendedReason}`
          : "Suspended organizers cannot replace payment accounts.",
        "ORGANIZER_SUSPENDED"
      );
    }

    const providerCheck = await this.checkSubaccountWithProvider(
      "PAYSTACK",
      params.newProviderAccountId
    );
    if (!providerCheck.verified) {
      throw new BadRequestError(
        providerCheck.message ||
          "Replacement Paystack subaccount could not be verified. Existing account remains active.",
        "REPLACEMENT_SUBACCOUNT_UNVERIFIED"
      );
    }

    const replaced = await prisma.$transaction(async (tx) => {
      await tx.paymentAccount.updateMany({
        where: { organizerId: params.organizerId, isDefault: true },
        data: { isDefault: false },
      });

      const created = await tx.paymentAccount.create({
        data: {
          organizerId: params.organizerId,
          provider: PaymentProvider.PAYSTACK,
          providerAccountId: params.newProviderAccountId,
          accountName: params.accountName || providerCheck.businessName || null,
          accountNumberLast4:
            params.accountNumberLast4 ||
            (providerCheck.accountNumberMasked
              ? providerCheck.accountNumberMasked.slice(-4)
              : null),
          bankName: params.bankName || providerCheck.bankName || null,
          bankCode: params.bankCode || null,
          currency: DEFAULT_CURRENCY,
          isVerified: true,
          isPayoutEligible: true,
          isDefault: true,
          metadata: {
            verifiedAt: new Date().toISOString(),
            providerVerified: true,
            replacedAccountId: oldAccount.id,
          } as Prisma.InputJsonValue,
        },
        select: {
          id: true,
          organizerId: true,
          provider: true,
          providerAccountId: true,
          accountName: true,
          accountNumberLast4: true,
          bankName: true,
          bankCode: true,
          currency: true,
          isVerified: true,
          isPayoutEligible: true,
          isDefault: true,
          createdAt: true,
          updatedAt: true,
        },
      });

      await tx.paymentAccount.update({
        where: { id: oldAccount.id },
        data: { isPayoutEligible: false, isDefault: false },
      });

      await tx.auditLog.create({
        data: {
          userId: params.actorUserId,
          action: "PAYMENT_ACCOUNT_REPLACED",
          entityType: "PaymentAccount",
          entityId: created.id,
          metadata: {
            organizerId: params.organizerId,
            oldAccountId: oldAccount.id,
            newProviderAccountId: params.newProviderAccountId,
          } as Prisma.InputJsonValue,
        },
      });

      return created;
    });

    return serializePaymentAccount(replaced, providerCheck);
  }

  /**
   * Super Admin listing of payment accounts across organizers without exposing secrets.
   */
  static async adminListPaymentAccounts(filters?: {
    organizerId?: string;
    provider?: PaymentProvider;
    search?: string;
  }): Promise<SafePaymentAccountDTO[]> {
    const where: Prisma.PaymentAccountWhereInput = {};
    if (filters?.organizerId) {
      where.organizerId = filters.organizerId;
    }
    if (filters?.provider) {
      where.provider = filters.provider;
    }
    if (filters?.search) {
      const q = filters.search.trim();
      if (q) {
        where.OR = [
          { providerAccountId: { contains: q, mode: "insensitive" } },
          { accountName: { contains: q, mode: "insensitive" } },
          { bankName: { contains: q, mode: "insensitive" } },
          {
            organizer: {
              organizationName: { contains: q, mode: "insensitive" },
            },
          },
        ];
      }
    }

    const accounts = await prisma.paymentAccount.findMany({
      where,
      orderBy: [{ createdAt: "desc" }],
      select: {
        id: true,
        organizerId: true,
        provider: true,
        providerAccountId: true,
        accountName: true,
        accountNumberLast4: true,
        bankName: true,
        bankCode: true,
        currency: true,
        isVerified: true,
        isPayoutEligible: true,
        isDefault: true,
        createdAt: true,
        updatedAt: true,
        organizer: {
          select: {
            id: true,
            organizationName: true,
            slug: true,
            isVerified: true,
            isSuspended: true,
          },
        },
      },
    });

    return accounts.map((a) => serializePaymentAccount(a));
  }

  /**
   * Super Admin inspection / verification status update on a payment account.
   */
  static async adminUpdatePaymentAccount(
    params: AdminUpdatePaymentAccountParams
  ): Promise<SafePaymentAccountDTO> {
    const existing = await prisma.paymentAccount.findUnique({
      where: { id: params.accountId },
      select: {
        id: true,
        organizerId: true,
        provider: true,
        providerAccountId: true,
        accountName: true,
        bankName: true,
        isVerified: true,
        isPayoutEligible: true,
        isDefault: true,
      },
    });

    if (!existing) {
      throw new NotFoundError("Payment account not found.");
    }

    let providerCheck: GatewaySubaccountVerifyResult | undefined;
    if (
      params.verifyWithProvider &&
      existing.provider === "PAYSTACK"
    ) {
      providerCheck = await this.checkSubaccountWithProvider(
        existing.provider,
        existing.providerAccountId
      );
    }

    const updated = await prisma.$transaction(async (tx) => {
      if (params.isDefault === true) {
        await tx.paymentAccount.updateMany({
          where: { organizerId: existing.organizerId, isDefault: true },
          data: { isDefault: false },
        });
      }

      const nextVerified =
        params.isVerified !== undefined
          ? params.isVerified
          : providerCheck
          ? providerCheck.verified
          : existing.isVerified;

      const nextPayoutEligible =
        params.isPayoutEligible !== undefined
          ? params.isPayoutEligible
          : providerCheck
          ? providerCheck.verified
          : existing.isPayoutEligible;

      const record = await tx.paymentAccount.update({
        where: { id: existing.id },
        data: {
          isVerified: nextVerified,
          isPayoutEligible: nextPayoutEligible,
          ...(params.isDefault !== undefined
            ? { isDefault: params.isDefault }
            : {}),
          ...(providerCheck && !existing.accountName && providerCheck.businessName
            ? { accountName: providerCheck.businessName }
            : {}),
          ...(providerCheck && !existing.bankName && providerCheck.bankName
            ? { bankName: providerCheck.bankName }
            : {}),
        },
        select: {
          id: true,
          organizerId: true,
          provider: true,
          providerAccountId: true,
          accountName: true,
          accountNumberLast4: true,
          bankName: true,
          bankCode: true,
          currency: true,
          isVerified: true,
          isPayoutEligible: true,
          isDefault: true,
          createdAt: true,
          updatedAt: true,
          organizer: {
            select: {
              id: true,
              organizationName: true,
              slug: true,
              isVerified: true,
              isSuspended: true,
            },
          },
        },
      });

      await tx.auditLog.create({
        data: {
          userId: params.actorUserId,
          action: "ADMIN_PAYMENT_ACCOUNT_UPDATED",
          entityType: "PaymentAccount",
          entityId: record.id,
          metadata: {
            organizerId: existing.organizerId,
            previousVerified: existing.isVerified,
            newVerified: record.isVerified,
            previousPayoutEligible: existing.isPayoutEligible,
            newPayoutEligible: record.isPayoutEligible,
            reason: params.reason || null,
          } as Prisma.InputJsonValue,
        },
      });

      return record;
    });

    return serializePaymentAccount(updated, providerCheck);
  }
}
