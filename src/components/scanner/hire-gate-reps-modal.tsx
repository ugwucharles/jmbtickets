"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";

export interface HireGateRepEventOption {
  id: string;
  title: string;
  startsAt: string;
  venue?: string | null;
  city?: string | null;
  status: string;
}

interface HireGateRepsModalProps {
  open: boolean;
  onClose: () => void;
  events: HireGateRepEventOption[];
  unitPriceNgn: number;
  defaultEventId?: string;
  defaultContactPhone?: string;
  returnPath: "/scanner" | "/organizer/staff";
}

function formatNaira(amount: number): string {
  return `₦${Math.round(amount).toLocaleString("en-NG")}`;
}

export function HireGateRepsModal({
  open,
  onClose,
  events,
  unitPriceNgn,
  defaultEventId,
  defaultContactPhone = "",
  returnPath,
}: HireGateRepsModalProps) {
  const [eventId, setEventId] = useState("");
  const [repCount, setRepCount] = useState(2);
  const [contactPhone, setContactPhone] = useState(defaultContactPhone);
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selectableEvents = useMemo(
    () =>
      events.filter(
        (ev) => ev.status !== "CANCELLED" && ev.status !== "ARCHIVED"
      ),
    [events]
  );

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (defaultContactPhone && !contactPhone) {
      setContactPhone(defaultContactPhone);
    }
    if (
      defaultEventId &&
      selectableEvents.some((ev) => ev.id === defaultEventId)
    ) {
      setEventId(defaultEventId);
    } else if (!eventId && selectableEvents.length > 0) {
      const now = Date.now();
      const upcoming = selectableEvents.find(
        (ev) => ev.status === "PUBLISHED" && new Date(ev.startsAt).getTime() >= now
      );
      setEventId(upcoming?.id || selectableEvents[0].id);
    }
  }, [open, defaultEventId, defaultContactPhone, selectableEvents, eventId, contactPhone]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !submitting) onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, submitting, onClose]);

  if (!open) return null;

  const totalNgn = unitPriceNgn * repCount;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!eventId) {
      setError("Please select the event you need gate representatives for.");
      return;
    }
    if (!contactPhone.trim()) {
      setError("Please enter a phone number so our JMB team can reach you.");
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/organizer/gate-reps/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          eventId,
          repCount,
          contactPhone: contactPhone.trim(),
          notes: notes.trim() || undefined,
          returnPath,
        }),
      });

      const json = await res.json();
      if (!res.ok || !json.success || !json.data?.checkoutUrl) {
        const detailMsg = Array.isArray(json.error?.details)
          ? json.error.details
              .map((d: { message?: string }) => d.message)
              .filter(Boolean)
              .join(" · ")
          : null;
        setError(
          detailMsg ||
            json.error?.message ||
            "Unable to start payment. Please try again."
        );
        setSubmitting(false);
        return;
      }

      window.location.href = json.data.checkoutUrl;
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Network error starting Paystack checkout."
      );
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="hire-gate-reps-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      <div className="w-full max-w-lg rounded-2xl border border-line bg-paper shadow-2xl overflow-hidden max-h-[92vh] flex flex-col">
        {/* Header */}
        <div className="px-5 py-4 border-b border-line flex items-start justify-between gap-3 bg-paper-alt">
          <div>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#f5b93c]/20 text-accent mb-1.5">
              {formatNaira(unitPriceNgn)} per representative
            </span>
            <h2
              id="hire-gate-reps-title"
              className="font-display text-lg font-bold text-ink"
            >
              Hire JMB Gate Representatives
            </h2>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            aria-label="Close modal"
            className="w-8 h-8 rounded-full flex items-center justify-center text-ink-muted hover:text-ink hover:bg-paper transition-colors cursor-pointer"
          >
            <svg
              className="w-4 h-4"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
            >
              <path d="M18 6L6 18M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-4">
          <div className="rounded-xl border border-line bg-paper-alt px-4 py-3 text-xs text-ink-soft space-y-1">
            <p className="font-semibold text-ink">What is included:</p>
            <p>
              • Dedicated JMB gate staff with multiple scanner accounts at your
              venue entrance.
            </p>
            <p>
              • Faster guest check-in across multiple lanes — assigned directly
              by JMB Admin after payment.
            </p>
          </div>

          {error && (
            <div className="rounded-lg border border-critical/35 bg-critical-soft px-3.5 py-2.5 text-xs font-medium text-critical">
              {error}
            </div>
          )}

          {selectableEvents.length === 0 ? (
            <div className="rounded-xl border border-line bg-paper-alt p-5 text-center space-y-3">
              <p className="text-sm font-semibold text-ink">
                No active events found yet
              </p>
              <p className="text-xs text-ink-muted">
                Create an event first before hiring JMB Gate Representatives for
                it.
              </p>
              <Link
                href="/organizer/events/new"
                onClick={onClose}
                className="inline-flex items-center justify-center rounded-[10px] bg-[#f5b93c] hover:bg-[#e2a51f] text-[#14100c] text-sm font-semibold px-4 py-2 transition-colors"
              >
                Create Event
              </Link>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label
                  htmlFor="hire-rep-event"
                  className="block text-xs font-semibold text-ink mb-1.5"
                >
                  Select Event
                </label>
                <select
                  id="hire-rep-event"
                  value={eventId}
                  onChange={(e) => setEventId(e.target.value)}
                  required
                  className="w-full rounded-[10px] border border-line bg-paper px-3 py-2.5 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-[#f5b93c]/60"
                >
                  {selectableEvents.map((ev) => (
                    <option key={ev.id} value={ev.id}>
                      {ev.title} (
                      {new Date(ev.startsAt).toLocaleDateString("en-NG", {
                        day: "numeric",
                        month: "short",
                        year: "numeric",
                      })}
                      )
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-ink mb-1.5">
                  Number of Representatives
                </label>
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-paper-alt px-3.5 py-3">
                  <div className="inline-flex items-center gap-2">
                    <button
                      type="button"
                      disabled={repCount <= 1 || submitting}
                      onClick={() => setRepCount((c) => Math.max(1, c - 1))}
                      aria-label="Decrease representatives"
                      className="w-9 h-9 rounded-lg border border-line bg-paper text-ink font-bold text-lg flex items-center justify-center hover:border-ink-muted disabled:opacity-40 cursor-pointer"
                    >
                      −
                    </button>
                    <span className="w-10 text-center font-display text-lg font-bold text-ink">
                      {repCount}
                    </span>
                    <button
                      type="button"
                      disabled={repCount >= 20 || submitting}
                      onClick={() => setRepCount((c) => Math.min(20, c + 1))}
                      aria-label="Increase representatives"
                      className="w-9 h-9 rounded-lg border border-line bg-paper text-ink font-bold text-lg flex items-center justify-center hover:border-ink-muted disabled:opacity-40 cursor-pointer"
                    >
                      +
                    </button>
                  </div>

                  <div className="text-right">
                    <div className="text-[11px] text-ink-muted">
                      {repCount} {repCount === 1 ? "rep" : "reps"} ×{" "}
                      {formatNaira(unitPriceNgn)}
                    </div>
                    <div className="font-display text-lg font-bold text-ink">
                      {formatNaira(totalNgn)}
                    </div>
                  </div>
                </div>
              </div>

              <div>
                <label
                  htmlFor="hire-rep-phone"
                  className="block text-xs font-semibold text-ink mb-1.5"
                >
                  Your Phone / WhatsApp Number
                </label>
                <input
                  id="hire-rep-phone"
                  type="tel"
                  required
                  value={contactPhone}
                  onChange={(e) => setContactPhone(e.target.value)}
                  placeholder="e.g. 0801 234 5678"
                  className="w-full rounded-[10px] border border-line bg-paper px-3 py-2.5 text-sm text-ink placeholder:text-ink-faint focus:outline-none focus:ring-2 focus:ring-[#f5b93c]/60"
                />
              </div>

              <div>
                <label
                  htmlFor="hire-rep-notes"
                  className="block text-xs font-semibold text-ink mb-1.5"
                >
                  Gate / Venue Notes (Optional)
                </label>
                <textarea
                  id="hire-rep-notes"
                  rows={2}
                  maxLength={500}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="e.g. 2 main entrance gates, doors open at 6:00 PM"
                  className="w-full rounded-[10px] border border-line bg-paper px-3 py-2 text-sm text-ink placeholder:text-ink-faint focus:outline-none focus:ring-2 focus:ring-[#f5b93c]/60 resize-none"
                />
              </div>

              <div className="pt-2 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2.5">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={onClose}
                  className="rounded-[10px] border border-line px-4 py-2.5 text-sm font-semibold text-ink-soft hover:text-ink hover:bg-paper-alt transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-[10px] bg-[#f5b93c] hover:bg-[#e2a51f] disabled:opacity-60 text-[#14100c] text-sm font-bold px-5 py-2.5 transition-colors cursor-pointer"
                >
                  {submitting
                    ? "Redirecting to Paystack..."
                    : `Pay ${formatNaira(totalNgn)} via Paystack`}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
