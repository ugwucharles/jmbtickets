import { NextRequest } from "next/server";
import { UserRole } from "@prisma/client";
import { requireOrganizerRole } from "@/lib/auth/authorization";
import { requireValidOrigin } from "@/lib/auth/csrf";
import { EventService, getOrCreateOrganizerProfile } from "@/lib/events/event-service";
import { organizerPaymentAccountUpdateSchema } from "@/lib/validations/admin.schema";
import { PaymentAccountService } from "@/lib/payments/payment-account-service";
import { apiSuccess } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";

export const dynamic = "force-dynamic";

function extractBearerToken(req: NextRequest): string | undefined {
  const authHeader = req.headers.get("authorization");
  return authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : undefined;
}

/**
 * PATCH /api/organizer/payment-accounts/[id]
 * Allows the owning organizer to mark a payment account as default or run provider verification.
 */
export const PATCH = withErrorHandler(
  async (
    req: NextRequest,
    context: { params: Promise<{ id: string }> }
  ) => {
    requireValidOrigin(req);
    const user = await requireOrganizerRole(extractBearerToken(req));
    const profile = await getOrCreateOrganizerProfile(user.id, user);
    const isAdmin =
      user.role === UserRole.ADMIN || user.role === UserRole.SUPER_ADMIN;
    await EventService.assertOrganizerVerifiedAndNotSuspended(profile.id, isAdmin);
    const { id } = await context.params;

    const body = await req.json();
    const input = organizerPaymentAccountUpdateSchema.parse(body);

    const updated = await PaymentAccountService.updateOrganizerAccount({
      accountId: id,
      organizerId: profile.id,
      actorUserId: user.id,
      isDefault: input.isDefault,
      verifyWithProvider: input.verifyWithProvider,
    });

    return apiSuccess(updated);
  }
);

/**
 * DELETE /api/organizer/payment-accounts/[id]
 * Allows the owning organizer to remove an unused payment account configuration.
 */
export const DELETE = withErrorHandler(
  async (
    req: NextRequest,
    context: { params: Promise<{ id: string }> }
  ) => {
    requireValidOrigin(req);
    const user = await requireOrganizerRole(extractBearerToken(req));
    const profile = await getOrCreateOrganizerProfile(user.id, user);
    const isAdmin =
      user.role === UserRole.ADMIN || user.role === UserRole.SUPER_ADMIN;
    await EventService.assertOrganizerVerifiedAndNotSuspended(profile.id, isAdmin);
    const { id } = await context.params;

    const result = await PaymentAccountService.removeOrganizerAccount(
      profile.id,
      id,
      user.id
    );

    return apiSuccess(result);
  }
);
