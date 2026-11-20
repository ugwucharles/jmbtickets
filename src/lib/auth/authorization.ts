import { UserRole } from "@prisma/client";
import { getCurrentUser } from "./session";
import { hasPermission, type Permission } from "./roles";
import { UnauthorizedError, ForbiddenError } from "@/lib/api/api-error";
import { prisma } from "@/lib/prisma";

export async function requireAuth(tokenOverride?: string) {
  const user = await getCurrentUser(tokenOverride);
  if (!user) {
    throw new UnauthorizedError("Authentication required. Please sign in.");
  }
  return user;
}

export async function requireRole(
  allowedRoles: UserRole[],
  tokenOverride?: string
) {
  const user = await requireAuth(tokenOverride);

  // SUPER_ADMIN has platform-wide authority
  if (user.role === UserRole.SUPER_ADMIN) {
    return user;
  }

  if (!allowedRoles.includes(user.role)) {
    throw new ForbiddenError(
      "Access denied: You do not possess the required role for this action."
    );
  }

  return user;
}

export async function requirePermission(
  permission: Permission,
  tokenOverride?: string
) {
  const user = await requireAuth(tokenOverride);

  if (user.role === UserRole.SUPER_ADMIN) {
    return user;
  }

  if (!hasPermission(user.role, permission)) {
    throw new ForbiddenError(
      `Access denied: Missing required permission [${permission}].`
    );
  }

  return user;
}

/**
 * Requires strictly SUPER_ADMIN role.
 * Blocks ADMIN, ORGANIZER, STAFF_SCANNER, and CUSTOMER with HTTP 403 Forbidden.
 */
export async function requireSuperAdminRole(tokenOverride?: string) {
  return requireRole([UserRole.SUPER_ADMIN], tokenOverride);
}

/**
 * Requires an authenticated user with organizer or administrative privileges.
 * Blocks CUSTOMER and STAFF_SCANNER roles from accessing organizer endpoints.
 * Blocks suspended organizer accounts from performing organizer operations.
 */
export async function requireOrganizerRole(
  tokenOverride?: string,
  options?: { allowSuspended?: boolean }
) {
  const user = await requireRole(
    [UserRole.ORGANIZER, UserRole.ADMIN, UserRole.SUPER_ADMIN],
    tokenOverride
  );

  if (
    !options?.allowSuspended &&
    user.role === UserRole.ORGANIZER &&
    user.organizerProfile?.isSuspended
  ) {
    throw new ForbiddenError(
      "Your organizer account has been suspended. Organizer operations are disabled.",
      "ORGANIZER_SUSPENDED"
    );
  }

  return user;
}

/**
 * Enforces cross-organizer isolation.
 * Prevents an organizer from viewing or modifying another organizer's events or finances.
 */
export async function requireOrganizerAccess(
  organizerId: string,
  tokenOverride?: string
) {
  const user = await requireAuth(tokenOverride);

  // Super Admin and Admin can inspect any organizer
  if (user.role === UserRole.SUPER_ADMIN || user.role === UserRole.ADMIN) {
    return user;
  }

  if (user.role !== UserRole.ORGANIZER) {
    throw new ForbiddenError("Only registered event organizers can perform this action.");
  }

  if (user.organizerProfile?.isSuspended) {
    throw new ForbiddenError(
      "Your organizer account has been suspended. Organizer operations are disabled.",
      "ORGANIZER_SUSPENDED"
    );
  }

  if (!user.organizerProfile || user.organizerProfile.id !== organizerId) {
    throw new ForbiddenError(
      "Access violation: You do not have permission to access another organizer's resources."
    );
  }

  return user;
}

/**
 * Enforces staff scanner authorization.
 * Verifies that the staff scanner is actively assigned to the designated organizer / event.
 */
export async function requireStaffAccess(
  organizerId: string,
  eventId?: string,
  tokenOverride?: string
) {
  const user = await requireAuth(tokenOverride);

  // Super Admin and Admin have overarching access
  if (user.role === UserRole.SUPER_ADMIN || user.role === UserRole.ADMIN) {
    return user;
  }

  // If the user is the organizer themselves, they have full staff access to their own event unless suspended
  if (user.role === UserRole.ORGANIZER && user.organizerProfile?.id === organizerId) {
    if (user.organizerProfile.isSuspended) {
      throw new ForbiddenError(
        "Your organizer account has been suspended.",
        "ORGANIZER_SUSPENDED"
      );
    }
    return user;
  }

  if (user.role !== UserRole.STAFF_SCANNER) {
    throw new ForbiddenError("Staff scanner credentials required.");
  }

  // Query database for explicit assignment
  const assignment = await prisma.staffAssignment.findFirst({
    where: {
      userId: user.id,
      organizerId,
      isActive: true,
      OR: [
        { eventId: null }, // Global organizer assignment
        ...(eventId ? [{ eventId }] : []),
      ],
    },
  });

  if (!assignment) {
    throw new ForbiddenError(
      "Access denied: You are not assigned as active staff for this organizer's event."
    );
  }

  return user;
}
