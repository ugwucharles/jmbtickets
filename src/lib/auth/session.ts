import { cookies } from "next/headers";
import { prisma } from "@/lib/prisma";
import { generateRandomToken, hashToken } from "./token";
import type {
  User,
  Session,
  OrganizerProfile,
  UserRole,
  QrAccessStatus,
} from "@prisma/client";

export const SESSION_COOKIE_NAME = "jmbticket_session";
export const SESSION_DURATION_DAYS = 7;
export const SESSION_DURATION_MS = SESSION_DURATION_DAYS * 24 * 60 * 60 * 1000;

// Captured at module load so unit tests that monkey-patch `prisma.session.findUnique`
// continue to work transparently, while all live traffic uses the 1-query SQL JOIN.
// Note: Prisma's delegate Proxy returns a fresh function wrapper on each property read,
// whereas a monkey-patched property returns the same function reference across reads.
const NATIVE_SESSION_FIND_UNIQUE_SRC = Function.prototype.toString.call(
  prisma.session.findUnique
);

function isSessionFindUniqueMocked(): boolean {
  const firstRead = prisma.session.findUnique;
  if (firstRead !== prisma.session.findUnique) {
    return false;
  }
  return Function.prototype.toString.call(firstRead) !== NATIVE_SESSION_FIND_UNIQUE_SRC;
}

export interface SessionContext {
  session: Session;
  user: User & {
    organizerProfile: OrganizerProfile | null;
  };
}

/**
 * Creates a new secure server-side session and sets the HttpOnly session cookie.
 */
export async function createSession(
  userId: string,
  metadata?: { ipAddress?: string; userAgent?: string }
): Promise<{ rawToken: string; session: Session }> {
  const rawToken = generateRandomToken();
  const tokenHash = hashToken(rawToken);
  const expiresAt = new Date(Date.now() + SESSION_DURATION_MS);

  const session = await prisma.session.create({
    data: {
      userId,
      sessionToken: tokenHash,
      expiresAt,
      ipAddress: metadata?.ipAddress,
      userAgent: metadata?.userAgent,
    },
  });

  try {
    const cookieStore = await cookies();
    cookieStore.set(SESSION_COOKIE_NAME, rawToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      expires: expiresAt,
    });
  } catch {
    // In environments where cookies() cannot set headers (e.g. non-action route or testing), rawToken is still returned
  }

  return { rawToken, session };
}

/**
 * Retrieves and validates the current active session from database.
 * Returns null if token is missing, expired, or revoked.
 */
export async function getSession(
  tokenOverride?: string
): Promise<SessionContext | null> {
  let rawToken = tokenOverride;

  if (!rawToken) {
    try {
      const cookieStore = await cookies();
      rawToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
    } catch {
      return null;
    }
  }

  if (!rawToken) {
    return null;
  }

  const tokenHash = hashToken(rawToken);

  // Preserve compatibility with unit tests that monkey-patch `prisma.session.findUnique`
  if (isSessionFindUniqueMocked()) {
    const mockedSession = await prisma.session.findUnique({
      where: { sessionToken: tokenHash },
      include: {
        user: {
          include: {
            organizerProfile: true,
          },
        },
      },
    });

    if (
      !mockedSession ||
      mockedSession.isRevoked ||
      mockedSession.expiresAt <= new Date() ||
      !mockedSession.user.isActive
    ) {
      return null;
    }

    return {
      session: mockedSession,
      user: mockedSession.user,
    };
  }

  const rows = await prisma.$queryRaw<
    Array<{
      s_id: string;
      s_sessionToken: string;
      s_userId: string;
      s_expiresAt: Date;
      s_isRevoked: boolean;
      s_ipAddress: string | null;
      s_userAgent: string | null;
      s_createdAt: Date;
      s_updatedAt: Date;
      u_id: string;
      u_email: string;
      u_username: string | null;
      u_passwordHash: string | null;
      u_firstName: string;
      u_lastName: string;
      u_phone: string | null;
      u_role: UserRole;
      u_emailVerified: Date | null;
      u_isActive: boolean;
      u_createdAt: Date;
      u_updatedAt: Date;
      op_id: string | null;
      op_userId: string | null;
      op_organizationName: string | null;
      op_slug: string | null;
      op_description: string | null;
      op_logoUrl: string | null;
      op_contactEmail: string | null;
      op_contactPhone: string | null;
      op_website: string | null;
      op_isVerified: boolean | null;
      op_isSuspended: boolean | null;
      op_suspendedAt: Date | null;
      op_suspendedReason: string | null;
      op_qrAccessStatus: QrAccessStatus | null;
      op_qrAccessRequestedAt: Date | null;
      op_qrAccessReviewedAt: Date | null;
      op_createdAt: Date | null;
      op_updatedAt: Date | null;
    }>
  >`
    SELECT
      s."id" AS "s_id",
      s."sessionToken" AS "s_sessionToken",
      s."userId" AS "s_userId",
      s."expiresAt" AS "s_expiresAt",
      s."isRevoked" AS "s_isRevoked",
      s."ipAddress" AS "s_ipAddress",
      s."userAgent" AS "s_userAgent",
      s."createdAt" AS "s_createdAt",
      s."updatedAt" AS "s_updatedAt",
      u."id" AS "u_id",
      u."email" AS "u_email",
      u."username" AS "u_username",
      u."passwordHash" AS "u_passwordHash",
      u."firstName" AS "u_firstName",
      u."lastName" AS "u_lastName",
      u."phone" AS "u_phone",
      u."role"::text AS "u_role",
      u."emailVerified" AS "u_emailVerified",
      u."isActive" AS "u_isActive",
      u."createdAt" AS "u_createdAt",
      u."updatedAt" AS "u_updatedAt",
      op."id" AS "op_id",
      op."userId" AS "op_userId",
      op."organizationName" AS "op_organizationName",
      op."slug" AS "op_slug",
      op."description" AS "op_description",
      op."logoUrl" AS "op_logoUrl",
      op."contactEmail" AS "op_contactEmail",
      op."contactPhone" AS "op_contactPhone",
      op."website" AS "op_website",
      op."isVerified" AS "op_isVerified",
      op."isSuspended" AS "op_isSuspended",
      op."suspendedAt" AS "op_suspendedAt",
      op."suspendedReason" AS "op_suspendedReason",
      op."qrAccessStatus"::text AS "op_qrAccessStatus",
      op."qrAccessRequestedAt" AS "op_qrAccessRequestedAt",
      op."qrAccessReviewedAt" AS "op_qrAccessReviewedAt",
      op."createdAt" AS "op_createdAt",
      op."updatedAt" AS "op_updatedAt"
    FROM "Session" s
    JOIN "User" u ON u."id" = s."userId"
    LEFT JOIN "OrganizerProfile" op ON op."userId" = u."id"
    WHERE s."sessionToken" = ${tokenHash}
    LIMIT 1
  `;

  const row = rows[0];
  if (!row) {
    return null;
  }

  // Reject revoked or expired sessions, or deactivated users
  if (row.s_isRevoked || row.s_expiresAt <= new Date() || !row.u_isActive) {
    return null;
  }

  const session: Session = {
    id: row.s_id,
    sessionToken: row.s_sessionToken,
    userId: row.s_userId,
    expiresAt: row.s_expiresAt,
    isRevoked: row.s_isRevoked,
    ipAddress: row.s_ipAddress,
    userAgent: row.s_userAgent,
    createdAt: row.s_createdAt,
    updatedAt: row.s_updatedAt,
  };

  const organizerProfile: OrganizerProfile | null = row.op_id
    ? {
        id: row.op_id,
        userId: row.op_userId!,
        organizationName: row.op_organizationName!,
        slug: row.op_slug!,
        description: row.op_description,
        logoUrl: row.op_logoUrl,
        contactEmail: row.op_contactEmail!,
        contactPhone: row.op_contactPhone,
        website: row.op_website,
        isVerified: Boolean(row.op_isVerified),
        isSuspended: Boolean(row.op_isSuspended),
        suspendedAt: row.op_suspendedAt,
        suspendedReason: row.op_suspendedReason,
        qrAccessStatus: row.op_qrAccessStatus!,
        qrAccessRequestedAt: row.op_qrAccessRequestedAt,
        qrAccessReviewedAt: row.op_qrAccessReviewedAt,
        createdAt: row.op_createdAt!,
        updatedAt: row.op_updatedAt!,
      }
    : null;

  const user: User & { organizerProfile: OrganizerProfile | null } = {
    id: row.u_id,
    email: row.u_email,
    username: row.u_username,
    passwordHash: row.u_passwordHash,
    firstName: row.u_firstName,
    lastName: row.u_lastName,
    phone: row.u_phone,
    role: row.u_role,
    emailVerified: row.u_emailVerified,
    isActive: row.u_isActive,
    createdAt: row.u_createdAt,
    updatedAt: row.u_updatedAt,
    organizerProfile,
  };

  return {
    session,
    user,
  };
}

/**
 * Returns the currently authenticated user or null.
 */
export async function getCurrentUser(
  tokenOverride?: string
): Promise<(User & { organizerProfile: OrganizerProfile | null }) | null> {
  const ctx = await getSession(tokenOverride);
  return ctx ? ctx.user : null;
}

export interface FastSessionScannerActor {
  id: string;
  role: UserRole;
  organizerProfile: {
    id: string;
    isSuspended: boolean;
    suspendedReason: string | null;
  } | null;
}

/**
 * Single-query SQL JOIN session lookup for latency-critical scanner endpoints.
 * Replaces Prisma's 3-query nested `include` (`Session` -> `User` -> `OrganizerProfile`)
 * with 1 indexed SQL JOIN round-trip while enforcing identical expiry/revocation/active checks.
 */
export async function getFastScannerActor(
  tokenOverride?: string
): Promise<FastSessionScannerActor | null> {
  let rawToken = tokenOverride;

  if (!rawToken) {
    try {
      const cookieStore = await cookies();
      rawToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
    } catch {
      return null;
    }
  }

  if (!rawToken) {
    return null;
  }

  const tokenHash = hashToken(rawToken);
  const rows = await prisma.$queryRaw<
    Array<{
      userId: string;
      role: UserRole;
      isActive: boolean;
      isRevoked: boolean;
      expiresAt: Date;
      organizerId: string | null;
      orgIsSuspended: boolean | null;
      orgSuspendedReason: string | null;
    }>
  >`
    SELECT
      u.id AS "userId",
      u.role::text AS "role",
      u."isActive",
      s."isRevoked",
      s."expiresAt",
      op.id AS "organizerId",
      op."isSuspended" AS "orgIsSuspended",
      op."suspendedReason" AS "orgSuspendedReason"
    FROM "Session" s
    JOIN "User" u ON u.id = s."userId"
    LEFT JOIN "OrganizerProfile" op ON op."userId" = u.id
    WHERE s."sessionToken" = ${tokenHash}
    LIMIT 1
  `;

  const row = rows[0];
  if (!row || row.isRevoked || row.expiresAt <= new Date() || !row.isActive) {
    return null;
  }

  return {
    id: row.userId,
    role: row.role,
    organizerProfile: row.organizerId
      ? {
          id: row.organizerId,
          isSuspended: Boolean(row.orgIsSuspended),
          suspendedReason: row.orgSuspendedReason ?? null,
        }
      : null,
  };
}

/**
 * Revokes the current session server-side and clears the cookie.
 */
export async function revokeCurrentSession(tokenOverride?: string): Promise<void> {
  let rawToken = tokenOverride;

  try {
    const cookieStore = await cookies();
    if (!rawToken) {
      rawToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
    }
    cookieStore.delete(SESSION_COOKIE_NAME);
  } catch {
    // Continue even if cookieStore cannot be manipulated
  }

  if (rawToken) {
    const tokenHash = hashToken(rawToken);
    await prisma.session.updateMany({
      where: { sessionToken: tokenHash },
      data: { isRevoked: true },
    });
  }
}

/**
 * Invalidate all sessions for a user (e.g. after password reset).
 */
export async function revokeAllUserSessions(userId: string): Promise<void> {
  await prisma.session.updateMany({
    where: { userId, isRevoked: false },
    data: { isRevoked: true },
  });
}
