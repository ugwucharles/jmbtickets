"use client";

import { useState, Suspense } from "react";
import Link from "next/link";
import Image from "next/image";
import { useRouter, useSearchParams } from "next/navigation";

function ResetPasswordForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const token = searchParams.get("token") || "";

  const [password, setPassword] = useState("");
  const [passwordConfirmation, setPasswordConfirmation] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (!token) {
      setError(
        "Reset token is missing from the URL. Please re-open the link from your email."
      );
      return;
    }

    if (password !== passwordConfirmation) {
      setError("Passwords do not match.");
      return;
    }

    setLoading(true);

    try {
      const res = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token,
          password,
          passwordConfirmation,
        }),
      });

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error?.message || "Failed to reset password.");
      }

      setSuccess(true);
      setTimeout(() => {
        router.push("/login");
      }, 2000);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "An unexpected error occurred."
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="w-full max-w-md p-8 sm:p-10 space-y-6 card-v2 bg-paper shadow-sm">
      <div className="text-center space-y-3">
        <Link href="/" className="inline-block py-1">
          <Image
            src="/brand/logo.png"
            alt="JMBTicket"
            width={145}
            height={32}
            className="h-9 w-auto mx-auto"
            priority
          />
        </Link>
        <h1 className="font-display text-2xl font-bold text-ink">
          Set New Password
        </h1>
        <p className="text-xs text-ink-muted">
          Choose a new password for your account
        </p>
      </div>

      {error && (
        <div
          role="alert"
          className="p-3.5 text-xs text-critical bg-critical/10 border border-critical/30 rounded-sm"
        >
          {error}
        </div>
      )}

      {success && (
        <div
          role="status"
          className="p-3.5 text-xs text-positive bg-positive/10 border border-positive/30 rounded-sm"
        >
          Password reset successful! Redirecting to sign in...
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label htmlFor="password" className="label-v2">
            New Password
          </label>
          <input
            id="password"
            type="password"
            required
            minLength={8}
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="At least 8 characters"
            className="field-v2 bg-paper"
          />
        </div>

        <div>
          <label htmlFor="passwordConfirmation" className="label-v2">
            Confirm New Password
          </label>
          <input
            id="passwordConfirmation"
            type="password"
            required
            minLength={8}
            autoComplete="new-password"
            value={passwordConfirmation}
            onChange={(e) => setPasswordConfirmation(e.target.value)}
            placeholder="Repeat new password"
            className="field-v2 bg-paper"
          />
        </div>

        <button
          type="submit"
          disabled={loading || success}
          className="btn-v2 btn-v2--primary w-full"
        >
          {loading ? "Updating password..." : "Update Password"}
        </button>
      </form>

      <div className="pt-4 text-center border-t border-line text-xs text-ink-muted">
        <Link
          href="/login"
          className="font-bold text-accent hover:underline"
        >
          Back to sign in
        </Link>
      </div>
    </div>
  );
}

export default function ResetPasswordPage() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center p-4 bg-paper text-ink-soft">
      <Suspense
        fallback={
          <div className="text-sm text-ink-muted">Loading reset form...</div>
        }
      >
        <ResetPasswordForm />
      </Suspense>
    </div>
  );
}
