import crypto from "crypto";
import { prisma } from "@/lib/prisma";
import { hashPassword } from "./password";
import { UserRole } from "@prisma/client";
import { UnauthorizedError, ConflictError } from "@/lib/api/api-error";

export interface ProvisionSuperAdminInput {
  email: string;
  firstName: string;
  lastName: string;
  password?: string;
  setupKey: string;
}

/**
 * Timing-safe key verification using SHA-256 fixed-length digests.
 * Prevents timing attacks on variable-length secret keys.
 */
export function verifySetupKey(inputKey: string, configuredKey: string): boolean {
  if (!inputKey || !configuredKey) return false;
  const inputHash = crypto.createHash("sha256").update(inputKey).digest();
  const configuredHash = crypto.createHash("sha256").update(configuredKey).digest();
  return crypto.timingSafeEqual(inputHash, configuredHash);
}

/**
 * Provisions or upgrades a user to SUPER_ADMIN.
 * REQUIRES explicit SUPER_ADMIN_SETUP_KEY configured in server environment.
 * Cannot be called without a matching secret setup key verified in constant time.
 * Enforces strict policy against accidental multiple root accounts.
 */
export async function provisionSuperAdmin(input: ProvisionSuperAdminInput) {
  const configuredSetupKey = process.env.SUPER_ADMIN_SETUP_KEY;

  if (!configuredSetupKey || configuredSetupKey.length < 32) {
    throw new Error(
      "SUPER_ADMIN_SETUP_KEY is not configured or is too weak (minimum 32 characters required in environment variables)."
    );
  }

  // Constant-time key comparison
  if (!verifySetupKey(input.setupKey, configuredSetupKey)) {
    throw new UnauthorizedError("Invalid super-admin provisioning key.");
  }

  const normalizedEmail = input.email.trim().toLowerCase();

  // Root Account Policy: Prevent accidental multiple root super-admin accounts
  const existingSuperAdmins = await prisma.user.findMany({
    where: { role: UserRole.SUPER_ADMIN },
    select: { id: true, email: true },
  });

  const allowMultiple = process.env.ALLOW_MULTIPLE_SUPER_ADMINS === "true";

  if (existingSuperAdmins.length > 0) {
    const isSameAdmin = existingSuperAdmins.some((admin) => admin.email === normalizedEmail);
    if (!isSameAdmin && !allowMultiple) {
      throw new ConflictError(
        "A SUPER_ADMIN account already exists. Multiple root accounts are prohibited unless ALLOW_MULTIPLE_SUPER_ADMINS=true is explicitly set in environment variables."
      );
    }
    if (!isSameAdmin && allowMultiple) {
      console.warn(
        `[SECURITY WARNING] Provisioning additional SUPER_ADMIN account [${normalizedEmail}]. Existing super-admins: ${existingSuperAdmins
          .map((a) => a.email)
          .join(", ")}`
      );
    }
  }

  const existingUser = await prisma.user.findUnique({
    where: { email: normalizedEmail },
  });

  if (existingUser) {
    // Elevate existing account
    const updated = await prisma.user.update({
      where: { id: existingUser.id },
      data: {
        role: UserRole.SUPER_ADMIN,
        emailVerified: new Date(),
        ...(input.password ? { passwordHash: await hashPassword(input.password) } : {}),
      },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        role: true,
      },
    });

    return { user: updated, action: "elevated" };
  }

  if (!input.password) {
    throw new Error("Password is required when creating a new super-admin account.");
  }

  const passwordHash = await hashPassword(input.password);

  const newUser = await prisma.user.create({
    data: {
      email: normalizedEmail,
      firstName: input.firstName.trim(),
      lastName: input.lastName.trim(),
      passwordHash,
      role: UserRole.SUPER_ADMIN,
      emailVerified: new Date(),
    },
    select: {
      id: true,
      email: true,
      firstName: true,
      lastName: true,
      role: true,
    },
  });

  return { user: newUser, action: "created" };
}
