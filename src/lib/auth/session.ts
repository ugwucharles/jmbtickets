import { cookies } from "next/headers";
import { prisma } from "@/lib/prisma";
import { generateRandomToken, hashToken } from "./token";
import type { User, Session, OrganizerProfile } from "@prisma/client";

export const SESSION_COOKIE_NAME = "jmbticket_session";
export const SESSION_DURATION_DAYS = 7;
export const SESSION_DURATION_MS = SESSION_DURATION_DAYS * 24 * 60 * 60 * 1000;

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

  const session = await prisma.session.findUnique({
    where: { sessionToken: tokenHash },
    include: {
      user: {
        include: {
          organizerProfile: true,
        },
      },
    },
  });

  if (!session) {
    return null;
  }

  // Reject revoked or expired sessions
  if (session.isRevoked || session.expiresAt <= new Date() || !session.user.isActive) {
    return null;
  }

  return {
    session,
    user: session.user,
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
