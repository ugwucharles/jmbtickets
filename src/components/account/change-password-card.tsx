"use client";

import { useState } from "react";

export function ChangePasswordCard() {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setSuccess(null);

    try {
      const res = await fetch("/api/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          currentPassword,
          newPassword,
          confirmPassword,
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
        setError(
          detailMsg || json.error?.message || "Failed to update password."
        );
        return;
      }

      setSuccess(
        json.data?.message ||
          "Password updated successfully. Other active sessions have been signed out."
      );
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-xl card-v2 p-6 bg-paper space-y-5">
      <div>
        <h2 className="font-display text-lg font-bold text-ink">
          Update Account Password
        </h2>
        <p className="text-xs text-ink-muted mt-1">
          Enter your current password and choose a new password (at least 8 characters with uppercase, lowercase, and a number).
        </p>
      </div>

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
          <label
            htmlFor="current-password"
            className="block text-xs font-semibold text-ink mb-1.5"
          >
            Current Password
          </label>
          <div className="flex gap-2">
            <input
              id="current-password"
              type={showCurrent ? "text" : "password"}
              required
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="Enter current password"
              className="input-v2 flex-1"
            />
            <button
              type="button"
              onClick={() => setShowCurrent((v) => !v)}
              className="btn-v2 btn-v2--outline btn-v2--sm shrink-0"
            >
              {showCurrent ? "Hide" : "Show"}
            </button>
          </div>
        </div>

        <div>
          <label
            htmlFor="new-password"
            className="block text-xs font-semibold text-ink mb-1.5"
          >
            New Password
          </label>
          <div className="flex gap-2">
            <input
              id="new-password"
              type={showNew ? "text" : "password"}
              required
              minLength={8}
              maxLength={128}
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Min 8 chars, uppercase, lowercase & number"
              className="input-v2 flex-1"
            />
            <button
              type="button"
              onClick={() => setShowNew((v) => !v)}
              className="btn-v2 btn-v2--outline btn-v2--sm shrink-0"
            >
              {showNew ? "Hide" : "Show"}
            </button>
          </div>
        </div>

        <div>
          <label
            htmlFor="confirm-password"
            className="block text-xs font-semibold text-ink mb-1.5"
          >
            Confirm New Password
          </label>
          <input
            id="confirm-password"
            type={showNew ? "text" : "password"}
            required
            minLength={8}
            maxLength={128}
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder="Re-enter new password"
            className="input-v2 w-full"
          />
        </div>

        <div className="pt-2">
          <button
            type="submit"
            disabled={submitting}
            className="btn-v2 btn-v2--primary btn-v2--sm"
          >
            {submitting ? "Updating Password..." : "Update Password"}
          </button>
        </div>
      </form>
    </div>
  );
}
