"use client";

import { useEffect, useMemo, useState } from "react";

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
  returnPath?: "/scanner" | "/organizer/staff";
}

const JMB_WHATSAPP_NUMBER = "2349095060137";

function formatNaira(amount: number): string {
  return `₦${Math.round(amount).toLocaleString("en-NG")}`;
}

export function HireGateRepsModal({
  open,
  onClose,
  events,
  unitPriceNgn,
  defaultEventId,
}: HireGateRepsModalProps) {
  const [eventId, setEventId] = useState("");
  const [repCount, setRepCount] = useState(2);
  const [notes, setNotes] = useState("");

  const selectableEvents = useMemo(
    () =>
      events.filter(
        (ev) => ev.status !== "CANCELLED" && ev.status !== "ARCHIVED"
      ),
    [events]
  );

  useEffect(() => {
    if (!open) return;
    if (
      defaultEventId &&
      selectableEvents.some((ev) => ev.id === defaultEventId)
    ) {
      setEventId(defaultEventId);
    } else if (!eventId && selectableEvents.length > 0) {
      const now = Date.now();
      const upcoming = selectableEvents.find(
        (ev) =>
          ev.status === "PUBLISHED" &&
          new Date(ev.startsAt).getTime() >= now
      );
      setEventId(upcoming?.id || selectableEvents[0].id);
    }
  }, [open, defaultEventId, selectableEvents, eventId]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  const selectedEvent = useMemo(
    () => selectableEvents.find((ev) => ev.id === eventId) || null,
    [selectableEvents, eventId]
  );

  const totalNgn = unitPriceNgn * repCount;
  const repWord = repCount === 1 ? "representative" : "representatives";

  const whatsappUrl = useMemo(() => {
    const eventLine = selectedEvent
      ? `${selectedEvent.title} (${new Date(
          selectedEvent.startsAt
        ).toLocaleDateString("en-NG", {
          day: "numeric",
          month: "short",
          year: "numeric",
        })})`
      : "My Upcoming Event";

    const lines = [
      `Hello JMBTicket, I want to hire ${repCount} JMB Gate ${
        repCount === 1 ? "Representative" : "Representatives"
      } for my event.`,
      "",
      `• Event: ${eventLine}`,
      `• Representatives Needed: ${repCount} (${formatNaira(
        unitPriceNgn
      )} per rep)`,
      `• Total Amount: ${formatNaira(totalNgn)}`,
      ...(notes.trim() ? [`• Gate / Venue Notes: ${notes.trim()}`] : []),
      "",
      "Please share payment and setup details so we can confirm.",
    ];

    return `https://wa.me/${JMB_WHATSAPP_NUMBER}?text=${encodeURIComponent(
      lines.join("\n")
    )}`;
  }, [selectedEvent, repCount, unitPriceNgn, totalNgn, notes]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="hire-gate-reps-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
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
              • Fixed rate of <strong>{formatNaira(unitPriceNgn)}</strong> per
              representative — choose how many representatives you need and send
              your request straight to JMB on WhatsApp.
            </p>
          </div>

          {selectableEvents.length > 0 && (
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
          )}

          <div>
            <label className="block text-xs font-semibold text-ink mb-1.5">
              How Many Representatives Do You Need?
            </label>
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-paper-alt px-3.5 py-3">
              <div className="inline-flex items-center gap-2">
                <button
                  type="button"
                  disabled={repCount <= 1}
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
                  disabled={repCount >= 20}
                  onClick={() => setRepCount((c) => Math.min(20, c + 1))}
                  aria-label="Increase representatives"
                  className="w-9 h-9 rounded-lg border border-line bg-paper text-ink font-bold text-lg flex items-center justify-center hover:border-ink-muted disabled:opacity-40 cursor-pointer"
                >
                  +
                </button>
              </div>

              <div className="text-right">
                <div className="text-[11px] text-ink-muted">
                  {repCount} {repWord} × {formatNaira(unitPriceNgn)}
                </div>
                <div className="font-display text-lg font-bold text-ink">
                  {formatNaira(totalNgn)}
                </div>
              </div>
            </div>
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
              onClick={onClose}
              className="rounded-[10px] border border-line px-4 py-2.5 text-sm font-semibold text-ink-soft hover:text-ink hover:bg-paper-alt transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <a
              href={whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={onClose}
              className="inline-flex items-center justify-center gap-2 rounded-[10px] bg-[#25D366] hover:bg-[#1ebe5a] text-[#09090b] text-sm font-bold px-5 py-2.5 transition-colors cursor-pointer"
            >
              <span>
                Continue on WhatsApp ({repCount}{" "}
                {repCount === 1 ? "Rep" : "Reps"} · {formatNaira(totalNgn)})
              </span>
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
