"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { Navbar } from "@/components/navigation/navbar";
import { signOutClient } from "@/lib/auth/use-auth-session";

interface UserProfile {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  phone?: string | null;
  role: string;
  emailVerified?: string | null;
  organizerProfile?: {
    id: string;
    organizationName: string;
    slug: string;
    isVerified: boolean;
  } | null;
  createdAt: string;
}

export default function ProfilePage() {
  const router = useRouter();
  const [user, setUser] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [loggingOut, setLoggingOut] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;

    fetch("/api/auth/me")
      .then((res) => {
        if (res.status === 401) {
          router.push("/login");
          return null;
        }
        return res.json();
      })
      .then((data) => {
        if (!mounted || !data) return;
        if (data.success && data.data?.user) {
          setUser(data.data.user);
        } else {
          setError(data.error?.message || "Failed to load account profile.");
        }
      })
      .catch((err) => {
        if (!mounted) return;
        setError(
          err instanceof Error ? err.message : "Error connecting to server."
        );
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });

    return () => {
      mounted = false;
    };
  }, [router]);

  async function handleLogout() {
    setLoggingOut(true);
    await signOutClient();
    setLoggingOut(false);
  }

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-paper text-ink-soft">
        <div className="flex flex-col items-center space-y-3">
          <div className="w-8 h-8 border-2 border-amber border-t-transparent rounded-full animate-spin" />
          <p className="text-xs text-ink-muted">Loading your profile...</p>
        </div>
      </div>
    );
  }

  if (error || !user) {
    return (
      <div className="flex min-h-screen items-center justify-center p-4 bg-paper text-ink-soft">
        <div className="w-full max-w-md p-6 card-v2 bg-paper text-center space-y-4">
          <p className="text-sm text-critical">
            {error || "Please sign in to view your profile."}
          </p>
          <Link
            href="/login"
            className="btn-v2 btn-v2--primary btn-v2--sm"
          >
            Sign In
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-paper text-ink-soft flex flex-col">
      <Navbar />
      <div className="flex-1 flex flex-col items-center justify-center p-4">
        <div className="w-full max-w-lg p-8 sm:p-10 space-y-6 card-v2 bg-paper shadow-sm">
        <div className="flex items-center justify-between border-b border-line pb-4">
          <div>
            <Link href="/" className="inline-block py-1">
              <Image
                src="/brand/logo.png"
                alt="JMBTicket"
                width={145}
                height={32}
                className="h-8 w-auto"
                priority
              />
            </Link>
            <h1 className="font-display text-lg font-bold text-ink mt-1">
              Account Overview
            </h1>
          </div>
          <button
            onClick={handleLogout}
            disabled={loggingOut}
            className="btn-v2 btn-v2--ghost btn-v2--sm text-critical hover:text-critical"
          >
            {loggingOut ? "Signing out..." : "Sign Out"}
          </button>
        </div>

        <div className="space-y-4 text-sm">
          <div className="p-4 rounded-sm bg-paper-alt border border-line space-y-3">
            <div className="flex justify-between items-center text-xs">
              <span className="text-ink-muted">Full Name</span>
              <span className="font-bold text-ink">
                {user.firstName} {user.lastName}
              </span>
            </div>
            <div className="flex justify-between items-center text-xs">
              <span className="text-ink-muted">Email Address</span>
              <span className="font-mono text-ink">{user.email}</span>
            </div>
            <div className="flex justify-between items-center text-xs">
              <span className="text-ink-muted">Account Role</span>
              <span className="badge-v2 badge-v2--solid">
                {user.role}
              </span>
            </div>
            <div className="flex justify-between items-center text-xs">
              <span className="text-ink-muted">Email Verification</span>
              {user.emailVerified ? (
                <span className="text-positive font-bold flex items-center gap-1">
                  ✓ Verified
                </span>
              ) : (
                <span className="text-notice font-bold flex items-center gap-1">
                  ⚠ Pending Verification
                </span>
              )}
            </div>
          </div>

          {user.role === "STAFF_SCANNER" && (
            <div className="plate p-4 rounded-sm flex items-center justify-between gap-3">
              <div>
                <h3 className="text-xs font-bold text-amber uppercase tracking-wider">
                  Event Check-In Scanner
                </h3>
                <p className="text-xs text-plate-soft mt-0.5">
                  Scan QR tickets or look up ticket numbers for your assigned events.
                </p>
              </div>
              <Link
                href="/scanner"
                className="btn-v2 btn-v2--primary btn-v2--sm shrink-0"
              >
                Open QR Scanner →
              </Link>
            </div>
          )}

          {user.role === "SUPER_ADMIN" && (
            <div className="plate p-4 rounded-sm flex items-center justify-between gap-3">
              <div>
                <h3 className="text-xs font-bold text-amber uppercase tracking-wider">
                  Platform Administration
                </h3>
                <p className="text-xs text-plate-soft mt-0.5">
                  Manage organizers, staff scanners, payment accounts & analytics.
                </p>
              </div>
              <Link
                href="/admin"
                className="btn-v2 btn-v2--primary btn-v2--sm shrink-0"
              >
                Open Super Admin →
              </Link>
            </div>
          )}

          {user.organizerProfile && (
            <div className="p-4 rounded-sm bg-amber-tint border border-amber/30 space-y-1.5">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold text-accent uppercase tracking-wider">
                  Organizer Profile
                </h3>
                <Link
                  href="/organizer/dashboard"
                  className="text-xs font-bold text-accent hover:underline"
                >
                  Go to Dashboard →
                </Link>
              </div>
              <p className="text-xs text-ink font-bold">
                {user.organizerProfile.organizationName}
              </p>
              <p className="text-[11px] text-ink-muted font-mono">
                slug: {user.organizerProfile.slug}
              </p>
            </div>
          )}

          <div className="pt-2 flex flex-wrap items-center justify-between gap-3 text-xs text-ink-muted border-t border-line">
            {user.role !== "STAFF_SCANNER" && (
              <>
                <Link href="/events" className="hover:text-ink font-semibold">
                  Browse Events
                </Link>
                <Link href="/bookings" className="hover:text-ink font-semibold">
                  My Bookings & Tickets
                </Link>
              </>
            )}
            {user.role === "STAFF_SCANNER" && (
              <Link href="/scanner" className="text-ink font-bold hover:underline">
                QR Ticket Scanner
              </Link>
            )}
            {(user.role === "ORGANIZER" ||
              user.role === "ADMIN" ||
              user.role === "SUPER_ADMIN") && (
              <Link
                href="/organizer/dashboard"
                className="hover:text-ink font-semibold"
              >
                Organizer Dashboard
              </Link>
            )}
            {user.role === "SUPER_ADMIN" && (
              <Link
                href="/admin"
                className="text-ink font-bold hover:underline"
              >
                Super Admin
              </Link>
            )}
          </div>
        </div>
      </div>
      </div>
    </div>
  );
}
