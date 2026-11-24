"use client";

import { useEffect, useState } from "react";
import { AdminShell } from "@/components/admin/admin-shell";
import {
  notifyAuthChanged,
  useAuthSession,
} from "@/lib/auth/use-auth-session";

export default function AdminEditProfilePage() {
  const { user, loading } = useAuthSession();
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [phone, setPhone] = useState("");
  const [initialized, setInitialized] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    if (loading || !user || initialized) return;
    fetch("/api/auth/me", { credentials: "include", cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (json?.success && json.data?.user) {
          setFirstName(json.data.user.firstName || "");
          setLastName(json.data.user.lastName || "");
          setPhone(json.data.user.phone || "");
        }
      })
      .finally(() => setInitialized(true));
  }, [loading, user, initialized]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setSuccess(null);

    try {
      const res = await fetch("/api/auth/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          firstName: firstName.trim(),
          lastName: lastName.trim(),
          phone: phone.trim() || null,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        const detailMsg = Array.isArray(json.error?.details)
          ? json.error.details
              .map((d: { message?: string }) => d.message)
              .filter(Boolean)
              .join(" · ")
          : null;
        setError(detailMsg || json.error?.message || "Failed to update profile.");
        return;
      }
      setSuccess(json.data?.message || "Admin profile updated successfully.");
      notifyAuthChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <AdminShell
      title="Edit Profile"
      description="Update your administrator display name and contact phone number."
    >
      <div className="max-w-xl card-v2 p-6 bg-paper space-y-5">
        {error && (
          <div className="p-3.5 rounded-sm bg-critical/10 border border-critical/30 text-sm text-critical">
            {error}
          </div>
        )}
        {success && (
          <div className="p-3.5 rounded-sm bg-positive/10 border border-positive/30 text-sm text-positive">
            {success}
          </div>
        )}

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-ink mb-1.5">
              Email Address
            </label>
            <input
              type="email"
              value={user?.email || ""}
              disabled
              className="input-v2 w-full opacity-70 cursor-not-allowed"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="admin-first-name"
                className="block text-xs font-semibold text-ink mb-1.5"
              >
                First Name *
              </label>
              <input
                id="admin-first-name"
                type="text"
                required
                maxLength={50}
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                className="input-v2 w-full"
              />
            </div>
            <div>
              <label
                htmlFor="admin-last-name"
                className="block text-xs font-semibold text-ink mb-1.5"
              >
                Last Name *
              </label>
              <input
                id="admin-last-name"
                type="text"
                required
                maxLength={50}
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                className="input-v2 w-full"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="admin-phone"
              className="block text-xs font-semibold text-ink mb-1.5"
            >
              Phone Number
            </label>
            <input
              id="admin-phone"
              type="tel"
              maxLength={30}
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+234 800 000 0000"
              className="input-v2 w-full"
            />
          </div>

          <div className="pt-2">
            <button
              type="submit"
              disabled={saving}
              className="btn-v2 btn-v2--primary btn-v2--sm"
            >
              {saving ? "Saving..." : "Save Profile"}
            </button>
          </div>
        </form>
      </div>
    </AdminShell>
  );
}
