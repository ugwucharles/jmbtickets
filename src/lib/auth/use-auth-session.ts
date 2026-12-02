"use client";

import { useCallback, useEffect, useState } from "react";
import { usePathname } from "next/navigation";

export interface AuthSessionUser {
  id: string;
  email: string;
  firstName?: string;
  lastName?: string;
  phone?: string | null;
  role: string;
  emailVerified?: string | null;
  organizerProfile?: {
    id: string;
    organizationName: string;
    slug: string;
    logoUrl?: string | null;
    isVerified: boolean;
    isSuspended?: boolean;
  } | null;
}

const AUTH_CHANGED_EVENT = "jmbticket:auth-changed";
const SESSION_CACHE_TTL_MS = 120_000;

interface SessionSnapshot {
  user: AuthSessionUser | null;
  loading: boolean;
}

let cachedUser: AuthSessionUser | null = null;
let hasLoadedOnce = false;
let lastFetchedAt = 0;
let inFlightFetch: Promise<AuthSessionUser | null> | null = null;
const subscribers = new Set<() => void>();

function emitSnapshot(): void {
  for (const listener of subscribers) {
    listener();
  }
}

function getSnapshot(): SessionSnapshot {
  return {
    user: cachedUser,
    loading: !hasLoadedOnce,
  };
}

async function fetchSessionFromServer(force = false): Promise<AuthSessionUser | null> {
  const now = Date.now();
  if (!force && hasLoadedOnce && now - lastFetchedAt < SESSION_CACHE_TTL_MS) {
    return cachedUser;
  }

  if (!force && inFlightFetch) {
    return inFlightFetch;
  }

  let request: Promise<AuthSessionUser | null> | null = null;
  request = (async (): Promise<AuthSessionUser | null> => {
    try {
      const res = await fetch("/api/auth/me", {
        credentials: "include",
        cache: "no-store",
      });
      if (!res.ok) {
        cachedUser = null;
        return null;
      }
      const data = await res.json();
      if (data.success && data.data?.user) {
        cachedUser = data.data.user as AuthSessionUser;
      } else {
        cachedUser = null;
      }
      return cachedUser;
    } catch {
      cachedUser = null;
      return null;
    } finally {
      hasLoadedOnce = true;
      lastFetchedAt = Date.now();
      if (inFlightFetch === request) {
        inFlightFetch = null;
      }
      emitSnapshot();
    }
  })();

  inFlightFetch = request;
  return request;
}

export function notifyAuthChanged(): void {
  lastFetchedAt = 0;
  inFlightFetch = null;
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(AUTH_CHANGED_EVENT));
  }
}

export async function signOutClient(): Promise<void> {
  cachedUser = null;
  hasLoadedOnce = true;
  lastFetchedAt = 0;
  inFlightFetch = null;
  emitSnapshot();

  try {
    await fetch("/api/auth/logout", {
      method: "POST",
      credentials: "include",
    });
  } catch {
    // Proceed with client redirect even if network request fails
  } finally {
    notifyAuthChanged();
    if (typeof window !== "undefined") {
      window.location.href = "/login";
    }
  }
}

export function canUserAccessScanner(role?: string | null): boolean {
  return (
    role === "STAFF_SCANNER" ||
    role === "ORGANIZER" ||
    role === "ADMIN" ||
    role === "SUPER_ADMIN"
  );
}

export function canUserManageEvents(role?: string | null): boolean {
  return role === "ORGANIZER" || role === "ADMIN" || role === "SUPER_ADMIN";
}

export function canUserAccessSuperAdmin(role?: string | null): boolean {
  return role === "SUPER_ADMIN";
}

export function useAuthSession() {
  const pathname = usePathname();
  const [snapshot, setSnapshot] = useState<SessionSnapshot>(() => getSnapshot());

  useEffect(() => {
    const sync = () => setSnapshot(getSnapshot());
    subscribers.add(sync);
    // Sync immediately in case cache resolved between initial render and effect
    sync();
    return () => {
      subscribers.delete(sync);
    };
  }, []);

  const refresh = useCallback(async (force = true) => {
    await fetchSessionFromServer(force);
  }, []);

  useEffect(() => {
    // Revalidate only if not loaded yet or cache TTL has elapsed (no skeleton flash)
    void fetchSessionFromServer(false);
  }, [pathname]);

  useEffect(() => {
    const handleAuthChanged = () => {
      void fetchSessionFromServer(true);
    };
    const handleFocus = () => {
      // Background refresh on focus only if cache is stale
      if (Date.now() - lastFetchedAt >= SESSION_CACHE_TTL_MS) {
        void fetchSessionFromServer(true);
      }
    };
    window.addEventListener(AUTH_CHANGED_EVENT, handleAuthChanged);
    window.addEventListener("focus", handleFocus);
    return () => {
      window.removeEventListener(AUTH_CHANGED_EVENT, handleAuthChanged);
      window.removeEventListener("focus", handleFocus);
    };
  }, []);

  return { user: snapshot.user, loading: snapshot.loading, refresh };
}
