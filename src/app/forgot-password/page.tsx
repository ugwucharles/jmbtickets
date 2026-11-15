"use client";

import { useState } from "react";
import Link from "next/link";
import Image from "next/image";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setMessage(null);
    setLoading(true);

    try {
      const res = await fetch("/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error?.message || "Failed to process request.");
      }

      setMessage(
        data.data?.message ||
          "If an account exists, a recovery link has been dispatched."
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "An unexpected error occurred."
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center p-4 bg-paper text-ink-soft">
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
            Reset Password
          </h1>
          <p className="text-xs text-ink-muted">
            Enter your email and we will send you an account recovery link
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

        {message && (
          <div
            role="status"
            className="p-3.5 text-xs text-positive bg-positive/10 border border-positive/30 rounded-sm"
          >
            {message}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="email" className="label-v2">
              Email Address
            </label>
            <input
              id="email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="field-v2 bg-paper"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="btn-v2 btn-v2--primary w-full"
          >
            {loading ? "Sending link..." : "Send Reset Link"}
          </button>
        </form>

        <div className="pt-4 text-center border-t border-line text-xs text-ink-muted">
          Remembered your password?{" "}
          <Link
            href="/login"
            className="font-bold text-accent hover:underline"
          >
            Back to sign in
          </Link>
        </div>
      </div>
    </div>
  );
}
