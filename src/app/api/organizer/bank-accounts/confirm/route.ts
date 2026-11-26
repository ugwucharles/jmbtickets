import { NextRequest } from "next/server";
import { UserRole } from "@prisma/client";
import { z } from "zod";
import { requireOrganizerRole } from "@/lib/auth/authorization";
import { requireValidOrigin } from "@/lib/auth/csrf";
import { EventService, getOrCreateOrganizerProfile } from "@/lib/events/event-service";
import { PaystackBankService } from "@/lib/payments/paystack-bank-service";
import { PaymentAccountService } from "@/lib/payments/payment-account-service";
import { apiSuccess } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";
import { BadRequestError } from "@/lib/api/api-error";

export const dynamic = "force-dynamic";

const confirmBankSchema = z
  .object({
    bankCode: z.string().trim().min(2, "Bank code is required"),
    accountNumber: z
      .string()
      .trim()
      .regex(/^\d{10}$/, "Nigerian account number must be exactly 10 digits"),
    // Optional client fields accepted for request compatibility but NEVER trusted;
    // authoritative bankName and accountName are always resolved server-side via Paystack.
    bankName: z.string().trim().max(120).optional(),
    accountName: z.string().trim().max(160).optional(),
    isDefault: z.boolean().optional().default(true),
  })
  .strict();

function extractBearerToken(req: NextRequest): string | undefined {
  const authHeader = req.headers.get("authorization");
  return authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : undefined;
}

/**
 * POST /api/organizer/bank-accounts/confirm
 * Re-verifies the Nigerian bank account server-side via Paystack, creates a Paystack
 * subaccount using the authoritative Paystack-resolved account holder name and bank,
 * and stores the subaccount code internally in PaymentAccount.
 */
export const POST = withErrorHandler(async (req: NextRequest) => {
  requireValidOrigin(req);

  const user = await requireOrganizerRole(extractBearerToken(req));
  const profile = await getOrCreateOrganizerProfile(user.id, user);
  const isAdmin =
    user.role === UserRole.ADMIN || user.role === UserRole.SUPER_ADMIN;
  await EventService.assertOrganizerVerifiedAndNotSuspended(profile.id, isAdmin);

  const body = await req.json();
  const validated = confirmBankSchema.parse(body);

  // 1. Validate bankCode against authoritative Paystack Nigerian bank directory
  const banks = await PaystackBankService.listNigerianBanks();
  const authoritativeBank = banks.find((b) => b.code === validated.bankCode);
  if (!authoritativeBank) {
    throw new BadRequestError(
      "Selected bank code is not a recognized Nigerian settlement bank.",
      "INVALID_BANK_CODE"
    );
  }

  // 2. Re-resolve account number & bank code server-side through Paystack (never trust browser accountName)
  const resolved = await PaystackBankService.resolveAccountNumber(
    validated.accountNumber,
    authoritativeBank.code
  );

  // 3. Provision Paystack subaccount automatically on the server
  const subaccount = await PaystackBankService.createSubaccount({
    businessName: profile.organizationName,
    bankCode: authoritativeBank.code,
    accountNumber: resolved.accountNumber,
    primaryContactEmail: profile.contactEmail || user.email,
  });

  // 4. Store internally using PaymentAccountService (preserves duplicate-account & ownership safeguards)
  const created = await PaymentAccountService.createOrganizerAccount({
    organizerId: profile.id,
    actorUserId: user.id,
    provider: "PAYSTACK",
    providerAccountId: subaccount.subaccountCode,
    accountName: resolved.accountName,
    accountNumberLast4: resolved.accountNumber.slice(-4),
    bankName: authoritativeBank.name,
    bankCode: authoritativeBank.code,
    currency: "NGN",
    isDefault: validated.isDefault,
    verifyWithProvider: true,
  });

  return apiSuccess(created, undefined, 201);
});
