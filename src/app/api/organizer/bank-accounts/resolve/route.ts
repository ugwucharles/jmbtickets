import { NextRequest } from "next/server";
import { UserRole } from "@prisma/client";
import { z } from "zod";
import { requireOrganizerRole } from "@/lib/auth/authorization";
import { requireValidOrigin } from "@/lib/auth/csrf";
import { EventService, getOrCreateOrganizerProfile } from "@/lib/events/event-service";
import { PaystackBankService } from "@/lib/payments/paystack-bank-service";
import { apiSuccess } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";

export const dynamic = "force-dynamic";

const resolveBankSchema = z
  .object({
    bankCode: z.string().trim().min(2, "Bank selection is required"),
    accountNumber: z
      .string()
      .trim()
      .regex(/^\d{10}$/, "Nigerian account number must be exactly 10 digits"),
  })
  .strict();

function extractBearerToken(req: NextRequest): string | undefined {
  const authHeader = req.headers.get("authorization");
  return authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : undefined;
}

/**
 * POST /api/organizer/bank-accounts/resolve
 * Resolves a Nigerian bank account number through Paystack and returns the verified account holder name.
 */
export const POST = withErrorHandler(async (req: NextRequest) => {
  requireValidOrigin(req);

  const user = await requireOrganizerRole(extractBearerToken(req));
  const profile = await getOrCreateOrganizerProfile(user.id, user);
  const isAdmin =
    user.role === UserRole.ADMIN || user.role === UserRole.SUPER_ADMIN;
  await EventService.assertOrganizerVerifiedAndNotSuspended(profile.id, isAdmin);

  const body = await req.json();
  const validated = resolveBankSchema.parse(body);

  const resolved = await PaystackBankService.resolveAccountNumber(
    validated.accountNumber,
    validated.bankCode
  );

  return apiSuccess(resolved);
});
