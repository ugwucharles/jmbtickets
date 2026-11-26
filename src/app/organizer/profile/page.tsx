"use client";

import { useCallback, useEffect, useState } from "react";
import { OrganizerShell } from "@/components/organizer/organizer-shell";
import { ResendVerificationButton } from "@/components/account/resend-verification-button";
import {
  canUserManageEvents,
  notifyAuthChanged,
  useAuthSession,
} from "@/lib/auth/use-auth-session";

interface OrganizerProfilePayload {
  id: string;
  organizationName: string;
  slug: string;
  description: string | null;
  contactEmail: string;
  contactPhone: string | null;
  website: string | null;
  logoUrl: string | null;
  isVerified: boolean;
  isSuspended: boolean;
  qrAccessStatus: "NONE" | "PENDING" | "APPROVED";
}

export default function OrganizerEditProfilePage() {
  const { user, loading: authLoading } = useAuthSession();
  const canManage = canUserManageEvents(user?.role);

  const [profile, setProfile] = useState<OrganizerProfilePayload | null>(null);
  const [organizationName, setOrganizationName] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [website, setWebsite] = useState("");
  const [logoUrl, setLogoUrl] = useState("");
  const [description, setDescription] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const loadProfile = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/organizer/profile", {
        credentials: "include",
        cache: "no-store",
      });
      if (res.status === 401) {
        window.location.href = "/login?redirect=/organizer/profile";
        return;
      }
      const json = await res.json();
      if (!res.ok || !json.success) {
        setError(json.error?.message || "Failed to load organizer profile.");
        return;
      }
      const p = json.data as OrganizerProfilePayload;
      setProfile(p);
      setOrganizationName(p.organizationName || "");
      setContactEmail(p.contactEmail || "");
      setContactPhone(p.contactPhone || "");
      setWebsite(p.website || "");
      setLogoUrl(p.logoUrl || "");
      setDescription(p.description || "");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      window.location.href = "/login?redirect=/organizer/profile";
      return;
    }
    if (!canManage) {
      setLoading(false);
      return;
    }
    void loadProfile();
  }, [authLoading, user, canManage, loadProfile]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setSuccess(null);

    try {
      const res = await fetch("/api/organizer/profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          organizationName: organizationName.trim(),
          contactEmail: contactEmail.trim(),
          contactPhone: contactPhone.trim() || null,
          website: website.trim() || "",
          logoUrl: logoUrl.trim() || "",
          description: description.trim() || null,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        const detailMsg = Array.isArray(json.error?.details)
          ? json.error.details
              .map((d: { field?: string; message?: string }) =>
                d.field ? `${d.field}: ${d.message}` : d.message
              )
              .filter(Boolean)
              .join(" · ")
          : null;
        setError(
          detailMsg || json.error?.message || "Unable to save organizer profile."
        );
        return;
      }
      setProfile(json.data as OrganizerProfilePayload);
      setSuccess("Organizer profile saved successfully.");
      notifyAuthChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <OrganizerShell
      title="Edit Profile"
      description="Manage your public organizer brand name, contact details, and profile bio."
    >
      {error && (
        <div className="p-4 rounded-sm bg-critical/10 border border-critical/30 text-sm text-critical">
          {error}
        </div>
      )}

      {success && (
        <div className="p-4 rounded-sm bg-positive/10 border border-positive/30 text-sm text-positive">
          {success}
        </div>
      )}

      {!loading &&
        user &&
        (!user.emailVerified || (profile && !profile.isVerified)) && (
          <div className="max-w-2xl card-v2 bg-amber-tint border-amber/40 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <h2 className="font-display text-sm sm:text-base font-bold text-ink">
                Verify your organizer account
              </h2>
              <p className="text-xs sm:text-sm text-ink-soft">
                Check <strong className="text-ink">{user.email}</strong> (and your spam
                folder) or request a new verification link to unlock event creation,
                payouts, and team management.{" "}
                <strong className="text-ink">The verification link expires in 10 minutes.</strong>
              </p>
            </div>
            <div className="shrink-0">
              <ResendVerificationButton variant="primary" />
            </div>
          </div>
        )}

      {loading ? (
        <div className="max-w-2xl card-v2 p-6 bg-paper animate-pulse space-y-4">
          <div className="h-6 w-48 bg-paper-deep rounded-sm" />
          <div className="h-36 bg-paper-deep rounded-sm" />
        </div>
      ) : (
        <div className="max-w-2xl card-v2 p-6 bg-paper space-y-5">
          {profile && (
            <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-line">
              <div>
                <p className="text-xs text-ink-muted">Profile Slug</p>
                <p className="font-mono text-xs font-semibold text-ink">
                  {profile.slug}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {profile.isVerified ? (
                  <span className="badge-v2 badge-v2--positive">Verified Host</span>
                ) : (
                  <span className="badge-v2 badge-v2--neutral">Pending Verification</span>
                )}
              </div>
            </div>
          )}

          <form onSubmit={(e) => void handleSave(e)} className="space-y-4">
            <div>
              <label
                htmlFor="org-name"
                className="block text-xs font-semibold text-ink mb-1.5"
              >
                Organization Name *
              </label>
              <input
                id="org-name"
                type="text"
                required
                minLength={2}
                maxLength={100}
                value={organizationName}
                onChange={(e) => setOrganizationName(e.target.value)}
                className="input-v2 w-full"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="org-contact-email"
                  className="block text-xs font-semibold text-ink mb-1.5"
                >
                  Contact Email *
                </label>
                <input
                  id="org-contact-email"
                  type="email"
                  required
                  value={contactEmail}
                  onChange={(e) => setContactEmail(e.target.value)}
                  className="input-v2 w-full"
                />
              </div>

              <div>
                <label
                  htmlFor="org-contact-phone"
                  className="block text-xs font-semibold text-ink mb-1.5"
                >
                  Contact Phone
                </label>
                <input
                  id="org-contact-phone"
                  type="tel"
                  value={contactPhone}
                  onChange={(e) => setContactPhone(e.target.value)}
                  placeholder="+234 800 000 0000"
                  className="input-v2 w-full"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="org-website"
                  className="block text-xs font-semibold text-ink mb-1.5"
                >
                  Website URL (optional)
                </label>
                <input
                  id="org-website"
                  type="url"
                  value={website}
                  onChange={(e) => setWebsite(e.target.value)}
                  placeholder="https://yourbrand.com"
                  className="input-v2 w-full"
                />
              </div>

              <div>
                <label
                  htmlFor="org-logo"
                  className="block text-xs font-semibold text-ink mb-1.5"
                >
                  Logo URL (optional)
                </label>
                <input
                  id="org-logo"
                  type="url"
                  value={logoUrl}
                  onChange={(e) => setLogoUrl(e.target.value)}
                  placeholder="https://..."
                  className="input-v2 w-full"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="org-bio"
                className="block text-xs font-semibold text-ink mb-1.5"
              >
                About Organization
              </label>
              <textarea
                id="org-bio"
                rows={4}
                maxLength={1000}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Tell attendees about your events and brand..."
                className="input-v2 w-full min-h-[100px] py-2.5"
              />
            </div>

            <div className="pt-2">
              <button
                type="submit"
                disabled={saving}
                className="btn-v2 btn-v2--primary btn-v2--sm"
              >
                {saving ? "Saving Changes..." : "Save Profile"}
              </button>
            </div>
          </form>
        </div>
      )}
    </OrganizerShell>
  );
}
