"use client";

import { useCallback, useEffect, useState } from "react";
import { usePathname } from "next/navigation";

export interface AuthSessionUser {
  id: string;
  email: string;
  firstName?: string;
  lastName?: string;
  role: string;
  emailVerified?: string | null;
  organizerProfile?: {
    id: string;
    organizationName: string;
    slug: string;
    isVerified: boolean;
    isSuspended?: boolean;
  } | null;
}

const AUTH_CHANGED_EVENT = "jmbticket:auth-changed";

export function notifyAuthChanged(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(AUTH_CHANGED_EVENT));
  }
}

export async function signOutClient(): Promise<void> {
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
  const [user, setUser] = useState<AuthSessionUser | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch("/api/auth/me", {
        credentials: "include",
        cache: "no-store",
      });
      if (!res.ok) {
        setUser(null);
        return;
      }
      const data = await res.json();
      if (data.success && data.data?.user) {
        setUser(data.data.user as AuthSessionUser);
      } else {
        setUser(null);
      }
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [pathname, refresh]);

  useEffect(() => {
    const handleAuthChanged = () => {
      void refresh();
    };
    window.addEventListener(AUTH_CHANGED_EVENT, handleAuthChanged);
    window.addEventListener("focus", handleAuthChanged);
    return () => {
      window.removeEventListener(AUTH_CHANGED_EVENT, handleAuthChanged);
      window.removeEventListener("focus", handleAuthChanged);
    };
  }, [refresh]);

  return { user, loading, refresh };
}
