import { UserRole } from "@prisma/client";

export type Permission =
  | "users:read"
  | "users:write"
  | "events:create"
  | "events:edit_own"
  | "events:edit_any"
  | "events:delete_own"
  | "events:delete_any"
  | "tickets:scan"
  | "tickets:view_own"
  | "tickets:view_any"
  | "bookings:create"
  | "bookings:view_own"
  | "bookings:view_any"
  | "bookings:cancel_own"
  | "bookings:cancel_any"
  | "finances:view_own"
  | "finances:view_any"
  | "payouts:request"
  | "payouts:approve"
  | "settings:manage"
  | "audit:view";

export const ROLE_PERMISSIONS: Record<UserRole, readonly Permission[]> = {
  SUPER_ADMIN: [
    "users:read",
    "users:write",
    "events:create",
    "events:edit_own",
    "events:edit_any",
    "events:delete_own",
    "events:delete_any",
    "tickets:scan",
    "tickets:view_own",
    "tickets:view_any",
    "bookings:create",
    "bookings:view_own",
    "bookings:view_any",
    "bookings:cancel_own",
    "bookings:cancel_any",
    "finances:view_own",
    "finances:view_any",
    "payouts:request",
    "payouts:approve",
    "settings:manage",
    "audit:view",
  ],
  ADMIN: [
    "users:read",
    "events:create",
    "events:edit_own",
    "events:edit_any",
    "tickets:scan",
    "tickets:view_own",
    "tickets:view_any",
    "bookings:create",
    "bookings:view_own",
    "bookings:view_any",
    "bookings:cancel_any",
    "finances:view_own",
    "finances:view_any",
    "payouts:approve",
    "audit:view",
  ],
  ORGANIZER: [
    "events:create",
    "events:edit_own",
    "events:delete_own",
    "tickets:scan",
    "tickets:view_own",
    "bookings:view_own",
    "finances:view_own",
    "payouts:request",
  ],
  STAFF_SCANNER: [
    "tickets:scan",
  ],
  CUSTOMER: [
    "bookings:create",
    "bookings:view_own",
    "bookings:cancel_own",
    "tickets:view_own",
  ],
};

export function hasPermission(
  role: UserRole | undefined | null,
  permission: Permission
): boolean {
  if (!role) return false;
  const permissions = ROLE_PERMISSIONS[role];
  return permissions ? permissions.includes(permission) : false;
}

export function hasAnyPermission(
  role: UserRole | undefined | null,
  permissions: Permission[]
): boolean {
  if (!role) return false;
  return permissions.some((permission) => hasPermission(role, permission));
}

export function hasAllPermissions(
  role: UserRole | undefined | null,
  permissions: Permission[]
): boolean {
  if (!role) return false;
  return permissions.every((permission) => hasPermission(role, permission));
}
