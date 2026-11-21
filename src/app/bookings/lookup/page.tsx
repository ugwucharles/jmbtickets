"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Navbar } from "@/components/navigation/navbar";

export default function GuestBookingLookupPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [bookingReference, setBookingReference] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    setSubmitting(true);

    try {
      const res = await fetch("/api/bookings/lookup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: email.trim(),
          ...(bookingReference.trim()
            ? { bookingReference: bookingReference.trim() }
            : {}),
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error?.message || "Unable to look up booking.");
      }

      setSuccessMsg(
        json.data?.message ||
        json.message ||
          "If any bookings match that email address, secure access links have been sent to your inbox."
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Lookup request failed.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-paper text-ink-soft flex flex-col">
      <Navbar />

      <main className="flex-1 v2-container py-12 max-w-lg mx-auto w-full space-y-6">
        <div className="text-center space-y-2">
          <h1 className="font-display text-3xl font-bold text-ink">
            Find Your Tickets
          </h1>
          <p className="text-sm text-ink-muted">
            Enter the email address you used at checkout to retrieve your tickets or receive a secure access link.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="card-v2 p-6 space-y-4">
          {error && (
            <div className="p-3 rounded-sm bg-critical/10 border border-critical/30 text-xs text-critical">
              {error}
            </div>
          )}

          {successMsg && (
            <div className="p-3 rounded-sm bg-positive/10 border border-positive/30 text-xs text-positive">
              {successMsg}
            </div>
          )}

          <div>
            <label htmlFor="lookupEmail" className="label-v2 text-xs">
              Email Address *
            </label>
            <input
              id="lookupEmail"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="field-v2 bg-paper"
            />
          </div>

          <div>
            <label htmlFor="lookupRef" className="label-v2 text-xs">
              Booking Reference (Optional)
            </label>
            <input
              id="lookupRef"
              type="text"
              value={bookingReference}
              onChange={(e) => setBookingReference(e.target.value)}
              placeholder="e.g. JMB-2026-XXXXX"
              className="field-v2 bg-paper uppercase font-mono"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="btn-v2 btn-v2--primary w-full"
          >
            {submitting ? "Searching..." : "Retrieve My Tickets"}
          </button>
        </form>

        <div className="text-center">
          <Link href="/events" className="text-xs text-ink-muted hover:text-ink underline">
            ← Back to Events
          </Link>
        </div>
      </main>
    </div>
  );
}
