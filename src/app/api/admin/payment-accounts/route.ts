import { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireSuperAdminRole } from "@/lib/auth/authorization";
import { requireValidOrigin } from "@/lib/auth/csrf";
import { PaymentAccountService } from "@/lib/payments/payment-account-service";
import { PaystackBankService } from "@/lib/payments/paystack-bank-service";
import { getPaymentGatewayAdapter } from "@/lib/payments/payment-providers";
import { adminPaymentAccountListQuerySchema } from "@/lib/validations/admin.schema";
import { apiSuccess } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";
import { BadRequestError, NotFoundError } from "@/lib/api/api-error";

export const dynamic = "force-dynamic";

const adminCreateSubaccountSchema = z.discriminatedUnion("mode", [
  z
    .object({
      mode: z.literal("CREATE_FROM_BANK"),
      organizerId: z.string().trim().min(1, "Please select an organizer."),
      bankCode: z.string().trim().min(2, "Please select a settlement bank."),
      accountNumber: z
        .string()
        .trim()
        .regex(/^\d{10}$/, "Nigerian account number must be exactly 10 digits."),
      isDefault: z.boolean().optional().default(true),
      replaceAccountId: z.string().trim().min(1).optional(),
    })
    .strict(),
  z
    .object({
      mode: z.literal("LINK_EXISTING_CODE"),
      organizerId: z.string().trim().min(1, "Please select an organizer."),
      subaccountCode: z
        .string()
        .trim()
        .regex(
          /^ACCT_[A-Za-z0-9_-]{6,80}$/,
          "Enter a valid Paystack subaccount code starting with ACCT_."
        ),
      isDefault: z.boolean().optional().default(true),
      replaceAccountId: z.string().trim().min(1).optional(),
    })
    .strict(),
]);

function extractBearerToken(req: NextRequest): string | undefined {
  const authHeader = req.headers.get("authorization");
  return authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : undefined;
}

/**
 * GET /api/admin/payment-accounts
 * Lists payment account configurations across organizers without exposing secrets.
 * Strictly restricted to SUPER_ADMIN.
 */
export const GET = withErrorHandler(async (req: NextRequest) => {
  await requireSuperAdminRole(extractBearerToken(req));

  const query = adminPaymentAccountListQuerySchema.parse({
    organizerId: req.nextUrl.searchParams.get("organizerId") || undefined,
    provider: req.nextUrl.searchParams.get("provider") || undefined,
    search: req.nextUrl.searchParams.get("search") || undefined,
  });

  const accounts = await PaymentAccountService.adminListPaymentAccounts(query);
  const res = apiSuccess(accounts);
  res.headers.set("Cache-Control", "no-store, max-age=0");
  return res;
});

/**
 * POST /api/admin/payment-accounts
 * Allows SUPER_ADMIN to provision a Paystack subaccount from a verified Nigerian bank account
 * OR link & verify an existing Paystack subaccount code (`ACCT_...`) for any organizer.
 */
export const POST = withErrorHandler(async (req: NextRequest) => {
  requireValidOrigin(req);
  const admin = await requireSuperAdminRole(extractBearerToken(req));

  const body = await req.json();
  const input = adminCreateSubaccountSchema.parse(body);

  const organizer = await prisma.organizerProfile.findUnique({
    where: { id: input.organizerId },
    select: {
      id: true,
      organizationName: true,
      contactEmail: true,
      isSuspended: true,
      suspendedReason: true,
      user: { select: { email: true } },
    },
  });

  if (!organizer) {
    throw new NotFoundError("Selected organizer profile was not found.");
  }

  if (organizer.isSuspended) {
    throw new BadRequestError(
      organizer.suspendedReason
        ? `Cannot add a Paystack subaccount for a suspended organizer: ${organizer.suspendedReason}`
        : "Cannot add a Paystack subaccount for a suspended organizer."
    );
  }

  let accountToReplace: { id: string; providerAccountId: string } | null = null;
  if (input.replaceAccountId) {
    accountToReplace = await prisma.paymentAccount.findFirst({
      where: {
        id: input.replaceAccountId,
        organizerId: organizer.id,
      },
      select: { id: true, providerAccountId: true },
    });
    if (!accountToReplace) {
      throw new NotFoundError(
        "The existing payment account to replace was not found for this organizer."
      );
    }
  }

  if (input.mode === "CREATE_FROM_BANK") {
    const banks = await PaystackBankService.listNigerianBanks();
    const authoritativeBank = banks.find((b) => b.code === input.bankCode);
    if (!authoritativeBank) {
      throw new BadRequestError(
        "Selected bank code is not a recognized Nigerian settlement bank.",
        "INVALID_BANK_CODE"
      );
    }

    const resolved = await PaystackBankService.resolveAccountNumber(
      input.accountNumber,
      authoritativeBank.code
    );

    const subaccount = await PaystackBankService.createSubaccount({
      businessName: organizer.organizationName,
      bankCode: authoritativeBank.code,
      accountNumber: resolved.accountNumber,
      primaryContactEmail: organizer.contactEmail || organizer.user.email,
    });

    const created = await PaymentAccountService.createOrganizerAccount({
      organizerId: organizer.id,
      actorUserId: admin.id,
      provider: "PAYSTACK",
      providerAccountId: subaccount.subaccountCode,
      accountName: resolved.accountName,
      accountNumberLast4: resolved.accountNumber.slice(-4),
      bankName: authoritativeBank.name,
      bankCode: authoritativeBank.code,
      currency: "NGN",
      isDefault: input.isDefault,
      verifyWithProvider: true,
    });

    if (accountToReplace && accountToReplace.id !== created.id) {
      await prisma.paymentAccount.delete({
        where: { id: accountToReplace.id },
      });
    }

    await prisma.auditLog.create({
      data: {
        userId: admin.id,
        action: accountToReplace
          ? "ADMIN_CHANGED_ORGANIZER_SUBACCOUNT"
          : "ADMIN_PROVISIONED_ORGANIZER_SUBACCOUNT",
        entityType: "PaymentAccount",
        entityId: created.id,
        metadata: {
          mode: "CREATE_FROM_BANK",
          organizerId: organizer.id,
          organizationName: organizer.organizationName,
          subaccountCode: created.providerAccountId,
          bankName: authoritativeBank.name,
          ...(accountToReplace
            ? {
                replacedAccountId: accountToReplace.id,
                replacedSubaccountCode: accountToReplace.providerAccountId,
              }
            : {}),
        },
      },
    });

    return apiSuccess(created, undefined, 201);
  }

  // LINK_EXISTING_CODE: verify live with Paystack before saving
  const adapter = getPaymentGatewayAdapter("PAYSTACK");
  const verification = adapter.verifySubaccount
    ? await adapter.verifySubaccount(input.subaccountCode)
    : null;

  if (!verification || !verification.verified) {
    throw new BadRequestError(
      verification?.message ||
        `Paystack could not verify active subaccount "${input.subaccountCode}". Double-check the ACCT_ code in Paystack.`,
      "SUBACCOUNT_VERIFICATION_FAILED"
    );
  }

  const last4Match = verification.accountNumberMasked?.match(/(\d{4})$/);
  const created = await PaymentAccountService.createOrganizerAccount({
    organizerId: organizer.id,
    actorUserId: admin.id,
    provider: "PAYSTACK",
    providerAccountId: input.subaccountCode,
    accountName: verification.businessName || organizer.organizationName,
    accountNumberLast4: last4Match ? last4Match[1] : undefined,
    bankName: verification.bankName || undefined,
    currency: "NGN",
    isDefault: input.isDefault,
    verifyWithProvider: true,
  });

  if (accountToReplace && accountToReplace.id !== created.id) {
    await prisma.paymentAccount.delete({
      where: { id: accountToReplace.id },
    });
  }

  await prisma.auditLog.create({
    data: {
      userId: admin.id,
      action: accountToReplace
        ? "ADMIN_CHANGED_ORGANIZER_SUBACCOUNT"
        : "ADMIN_PROVISIONED_ORGANIZER_SUBACCOUNT",
      entityType: "PaymentAccount",
      entityId: created.id,
      metadata: {
        mode: "LINK_EXISTING_CODE",
        organizerId: organizer.id,
        organizationName: organizer.organizationName,
        subaccountCode: created.providerAccountId,
        ...(accountToReplace
          ? {
              replacedAccountId: accountToReplace.id,
              replacedSubaccountCode: accountToReplace.providerAccountId,
            }
          : {}),
      },
    },
  });

  return apiSuccess(created, undefined, 201);
});
