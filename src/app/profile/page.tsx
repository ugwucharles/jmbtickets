"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Navbar } from "@/components/navigation/navbar";
import { Footer } from "@/components/navigation/footer";
import { ChangePasswordCard } from "@/components/account/change-password-card";
import { ResendVerificationButton } from "@/components/account/resend-verification-button";
import {
  canUserAccessScanner,
  canUserAccessSuperAdmin,
  canUserManageEvents,
  notifyAuthChanged,
  signOutClient,
} from "@/lib/auth/use-auth-session";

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

function formatRoleLabel(role: string): string {
  switch (role) {
    case "SUPER_ADMIN":
      return "Super Admin";
    case "ADMIN":
      return "Admin";
    case "ORGANIZER":
      return "Organizer";
    case "STAFF_SCANNER":
      return "Gate Staff";
    default:
      return "Attendee";
  }
}

export default function ProfilePage() {
  const router = useRouter();
  const [user, setUser] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [loggingOut, setLoggingOut] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Editable personal profile state
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [phone, setPhone] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  useEffect(() => {
    let mounted = true;

    fetch("/api/auth/me", { credentials: "include", cache: "no-store" })
      .then((res) => {
        if (res.status === 401) {
          router.push("/login?redirect=/profile");
          return null;
        }
        return res.json();
      })
      .then((data) => {
        if (!mounted || !data) return;
        if (data.success && data.data?.user) {
          const loaded = data.data.user as UserProfile;
          setUser(loaded);
          setFirstName(loaded.firstName || "");
          setLastName(loaded.lastName || "");
          setPhone(loaded.phone || "");
        } else {
          setError(data.error?.message || "Failed to load account settings.");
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

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    setSaveFeedback(null);
    setSaving(true);

    try {
      const res = await fetch("/api/auth/profile", {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          firstName: firstName.trim(),
          lastName: lastName.trim(),
          phone: phone.trim() || null,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        const fieldErrors = json?.error?.details?.fieldErrors as
          | Record<string, string[] | undefined>
          | undefined;
        const firstFieldErr = fieldErrors
          ? Object.values(fieldErrors).flat().find(Boolean)
          : undefined;
        throw new Error(
          firstFieldErr ||
            json?.error?.message ||
            "Could not update your profile."
        );
      }

      const updatedUser = json.data?.user;
      if (updatedUser) {
        setUser((prev) =>
          prev
            ? {
                ...prev,
                firstName: updatedUser.firstName,
                lastName: updatedUser.lastName,
                phone: updatedUser.phone,
              }
            : prev
        );
      }
      notifyAuthChanged();
      setSaveFeedback({
        type: "success",
        text: "Account profile updated successfully.",
      });
    } catch (err) {
      setSaveFeedback({
        type: "error",
        text:
          err instanceof Error
            ? err.message
            : "Failed to save profile changes.",
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleLogout() {
    setLoggingOut(true);
    await signOutClient();
    setLoggingOut(false);
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-paper text-ink-soft flex flex-col">
        <Navbar />
        <div className="flex-1 flex items-center justify-center p-8">
          <div className="flex flex-col items-center space-y-3">
            <div className="w-8 h-8 border-2 border-amber border-t-transparent rounded-full animate-spin" />
            <p className="text-xs text-ink-muted">Loading account settings...</p>
          </div>
        </div>
        <Footer />
      </div>
    );
  }

  if (error || !user) {
    return (
      <div className="min-h-screen bg-paper text-ink-soft flex flex-col">
        <Navbar />
        <div className="flex-1 flex items-center justify-center p-4">
          <div className="w-full max-w-md p-8 card-v2 bg-paper text-center space-y-4">
            <h1 className="font-display text-xl font-bold text-ink">
              Sign In Required
            </h1>
            <p className="text-sm text-critical">
              {error || "Please sign in to manage your account settings."}
            </p>
            <Link href="/login?redirect=/profile" className="btn-v2 btn-v2--primary btn-v2--sm">
              Sign In
            </Link>
          </div>
        </div>
        <Footer />
      </div>
    );
  }

  const isSuperAdmin = canUserAccessSuperAdmin(user.role);
  const canManage = canUserManageEvents(user.role);
  const canScan = canUserAccessScanner(user.role);
  const initials =
    `${user.firstName?.[0] || ""}${user.lastName?.[0] || ""}`.toUpperCase() ||
    user.email[0]?.toUpperCase() ||
    "U";
  const memberSince = new Date(user.createdAt).toLocaleDateString("en-NG", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });

  return (
    <div className="min-h-screen bg-paper-alt text-ink-soft flex flex-col">
      <Navbar />

      {/* JMBTickets Editorial Dark Header Band */}
      <section className="plate border-b border-white/10">
        <div className="v2-container py-8 sm:py-11">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div className="flex items-start sm:items-center gap-4 sm:gap-5">
              <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-amber text-ink font-display font-extrabold text-xl sm:text-2xl flex items-center justify-center shrink-0 shadow-[0_6px_20px_rgba(245,185,60,0.28)]">
                {initials}
              </div>
              <div className="space-y-1.5 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-amber">
                    Account Settings
                  </span>
                  <span className="text-white/25">•</span>
                  <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-white/10 text-white border border-white/15">
                    {formatRoleLabel(user.role)}
                  </span>
                  {user.emailVerified ? (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-positive/20 text-emerald-300 border border-emerald-400/30">
                      ✓ Verified
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber/20 text-amber border border-amber/40">
                      Pending Verification
                    </span>
                  )}
                </div>
                <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-white tracking-tight truncate">
                  {user.firstName} {user.lastName}
                </h1>
                <p className="text-xs sm:text-sm text-plate-soft truncate">
                  {user.email} <span className="text-white/25 mx-1.5">|</span> Member since {memberSince}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              {isSuperAdmin && (
                <Link href="/admin" className="btn-v2 btn-v2--primary btn-v2--sm">
                  Super Admin Panel →
                </Link>
              )}
              {!isSuperAdmin && canManage && (
                <Link
                  href="/organizer/dashboard"
                  className="btn-v2 btn-v2--primary btn-v2--sm"
                >
                  Organizer Dashboard →
                </Link>
              )}
              {user.role === "STAFF_SCANNER" && (
                <Link href="/scanner" className="btn-v2 btn-v2--primary btn-v2--sm">
                  Open QR Scanner →
                </Link>
              )}
              <button
                type="button"
                onClick={handleLogout}
                disabled={loggingOut}
                className="btn-v2 btn-v2--sm bg-white/10 hover:bg-white/15 text-white border border-white/15"
              >
                {loggingOut ? "Signing out..." : "Sign Out"}
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Main Content */}
      <main className="flex-1 v2-container py-8 sm:py-10 space-y-6">
        {/* Email / Organizer Verification Banner */}
        {(!user.emailVerified ||
          (user.role === "ORGANIZER" &&
            user.organizerProfile &&
            !user.organizerProfile.isVerified)) && (
          <div className="card-v2 bg-amber-tint border-amber/40 p-5 sm:p-6 flex flex-col sm:flex-row sm:items-start justify-between gap-4">
            <div className="flex items-start gap-3.5">
              <div className="w-10 h-10 rounded-full bg-amber/20 border border-amber/40 text-accent flex items-center justify-center shrink-0 mt-0.5">
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
                </svg>
              </div>
              <div className="space-y-1">
                <h2 className="font-display text-base font-bold text-ink">
                  We have sent an email to verify your account
                </h2>
                <p className="text-xs sm:text-sm text-ink-soft leading-relaxed">
                  Please check <strong className="text-ink">{user.email}</strong> (and your spam folder) and click the verification link to activate your account.{" "}
                  <strong className="text-ink">This link expires in 10 minutes.</strong>
                </p>
              </div>
            </div>
            <div className="shrink-0 sm:pt-1">
              <ResendVerificationButton variant="primary" />
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Column: Account Overview & Workspaces */}
          <aside className="lg:col-span-4 space-y-5">
            <div className="card-v2 bg-paper p-6 space-y-4">
              <div className="flex items-center justify-between border-b border-line pb-3">
                <h2 className="font-display text-sm font-bold uppercase tracking-wider text-ink">
                  Account Summary
                </h2>
                <span className="badge-v2 badge-v2--solid">
                  {formatRoleLabel(user.role)}
                </span>
              </div>

              <dl className="space-y-3 text-xs">
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-ink-muted">Full Name</dt>
                  <dd className="font-semibold text-ink text-right">
                    {user.firstName} {user.lastName}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-ink-muted">Email</dt>
                  <dd className="font-mono text-ink truncate max-w-[190px]" title={user.email}>
                    {user.email}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-ink-muted">Phone</dt>
                  <dd className="font-medium text-ink">
                    {user.phone || "Not set"}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-ink-muted">Email Status</dt>
                  <dd>
                    {user.emailVerified ? (
                      <span className="badge-v2 badge-v2--positive">Verified</span>
                    ) : (
                      <span className="badge-v2 badge-v2--notice">Unverified</span>
                    )}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-ink-muted">Joined</dt>
                  <dd className="font-medium text-ink">{memberSince}</dd>
                </div>
              </dl>
            </div>

            {user.organizerProfile && (
              <div className="card-v2 bg-paper p-6 space-y-3.5 border-amber/30">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-accent">
                    Organizer Workspace
                  </span>
                  <span
                    className={`badge-v2 ${
                      user.organizerProfile.isVerified
                        ? "badge-v2--positive"
                        : "badge-v2--notice"
                    }`}
                  >
                    {user.organizerProfile.isVerified ? "Verified Host" : "Pending"}
                  </span>
                </div>
                <div>
                  <p className="font-display text-base font-bold text-ink">
                    {user.organizerProfile.organizationName}
                  </p>
                  <p className="text-[11px] text-ink-muted font-mono mt-0.5">
                    @{user.organizerProfile.slug}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2 pt-1">
                  <Link
                    href="/organizer/dashboard"
                    className="btn-v2 btn-v2--primary btn-v2--sm flex-1 justify-center"
                  >
                    Dashboard
                  </Link>
                  <Link
                    href="/organizer/profile"
                    className="btn-v2 btn-v2--outline btn-v2--sm flex-1 justify-center"
                  >
                    Brand Profile
                  </Link>
                </div>
              </div>
            )}

            <div className="card-v2 bg-paper p-6 space-y-3">
              <h2 className="font-display text-sm font-bold uppercase tracking-wider text-ink">
                Quick Links
              </h2>
              <nav className="flex flex-col divide-y divide-line text-sm">
                {user.role !== "STAFF_SCANNER" && (
                  <>
                    <Link
                      href="/bookings"
                      className="py-2.5 flex items-center justify-between text-ink-soft hover:text-ink font-medium transition-colors"
                    >
                      <span>My Bookings & Tickets</span>
                      <span className="text-ink-faint">→</span>
                    </Link>
                    <Link
                      href="/events"
                      className="py-2.5 flex items-center justify-between text-ink-soft hover:text-ink font-medium transition-colors"
                    >
                      <span>Explore Live Events</span>
                      <span className="text-ink-faint">→</span>
                    </Link>
                  </>
                )}
                {canManage && (
                  <Link
                    href="/organizer/events"
                    className="py-2.5 flex items-center justify-between text-ink-soft hover:text-ink font-medium transition-colors"
                  >
                    <span>Manage My Events</span>
                    <span className="text-ink-faint">→</span>
                  </Link>
                )}
                {canScan && (
                  <Link
                    href="/scanner"
                    className="py-2.5 flex items-center justify-between text-ink-soft hover:text-ink font-medium transition-colors"
                  >
                    <span>PWA QR Ticket Scanner</span>
                    <span className="text-ink-faint">→</span>
                  </Link>
                )}
                {isSuperAdmin && (
                  <Link
                    href="/admin"
                    className="py-2.5 flex items-center justify-between text-ink font-semibold hover:text-accent transition-colors"
                  >
                    <span>Super Admin Dashboard</span>
                    <span className="text-amber">→</span>
                  </Link>
                )}
              </nav>
            </div>
          </aside>

          {/* Right Column: Editable Profile & Security */}
          <div className="lg:col-span-8 space-y-6">
            {/* Personal Information Card */}
            <div className="card-v2 bg-paper p-6 sm:p-8 space-y-6">
              <div className="border-b border-line pb-4">
                <h2 className="font-display text-lg font-bold text-ink">
                  Personal Information
                </h2>
                <p className="text-xs text-ink-muted mt-1">
                  Update your name and phone number associated with your JMBTicket account.
                </p>
              </div>

              {saveFeedback && (
                <div
                  role={saveFeedback.type === "error" ? "alert" : "status"}
                  className={`p-3.5 rounded-sm text-xs font-medium border ${
                    saveFeedback.type === "success"
                      ? "bg-positive-soft border-positive/30 text-positive"
                      : "bg-critical-soft border-critical/30 text-critical"
                  }`}
                >
                  {saveFeedback.text}
                </div>
              )}

              <form onSubmit={handleSaveProfile} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="profile-first-name" className="label-v2">
                      First Name *
                    </label>
                    <input
                      id="profile-first-name"
                      type="text"
                      required
                      maxLength={80}
                      value={firstName}
                      onChange={(e) => setFirstName(e.target.value)}
                      className="field-v2 bg-paper"
                    />
                  </div>
                  <div>
                    <label htmlFor="profile-last-name" className="label-v2">
                      Last Name *
                    </label>
                    <input
                      id="profile-last-name"
                      type="text"
                      required
                      maxLength={80}
                      value={lastName}
                      onChange={(e) => setLastName(e.target.value)}
                      className="field-v2 bg-paper"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="profile-email" className="label-v2">
                      Email Address
                    </label>
                    <input
                      id="profile-email"
                      type="email"
                      disabled
                      value={user.email}
                      className="field-v2 bg-paper-alt text-ink-muted cursor-not-allowed"
                    />
                  </div>
                  <div>
                    <label htmlFor="profile-phone" className="label-v2">
                      Phone Number
                    </label>
                    <input
                      id="profile-phone"
                      type="tel"
                      maxLength={30}
                      placeholder="+234 800 000 0000"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      className="field-v2 bg-paper"
                    />
                  </div>
                </div>

                <div className="pt-2 flex items-center justify-end">
                  <button
                    type="submit"
                    disabled={saving}
                    className="btn-v2 btn-v2--primary"
                  >
                    {saving ? "Saving Changes..." : "Save Profile"}
                  </button>
                </div>
              </form>
            </div>

            {/* Password & Session Security Card */}
            <ChangePasswordCard />
          </div>
        </div>
      </main>

      <Footer />
    </div>
  );
}
