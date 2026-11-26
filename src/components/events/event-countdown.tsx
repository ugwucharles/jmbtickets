"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { formatEventDate, formatEventTime } from "@/lib/format";

interface EventCountdownProps {
  startsAt: string;
  endsAt?: string | null;
  title?: string;
  location?: string | null;
  enabled?: boolean;
  variant?: "full" | "badge";
}

interface CountdownSnapshot {
  phase: "upcoming" | "live" | "ended";
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
  isUrgent: boolean;
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

function splitDuration(ms: number) {
  const safe = Math.max(0, ms);
  const days = Math.floor(safe / 86_400_000);
  const hours = Math.floor((safe % 86_400_000) / 3_600_000);
  const minutes = Math.floor((safe % 3_600_000) / 60_000);
  const seconds = Math.floor((safe % 60_000) / 1000);
  return { days, hours, minutes, seconds };
}

function computeSnapshot(
  startsAtMs: number,
  endsAtMs: number,
  nowMs: number
): CountdownSnapshot {
  if (nowMs < startsAtMs) {
    const diff = startsAtMs - nowMs;
    const parts = splitDuration(diff);
    return {
      phase: "upcoming",
      ...parts,
      isUrgent: diff <= 86_400_000,
    };
  }

  if (nowMs < endsAtMs) {
    const diff = endsAtMs - nowMs;
    const parts = splitDuration(diff);
    return {
      phase: "live",
      ...parts,
      isUrgent: true,
    };
  }

  return {
    phase: "ended",
    days: 0,
    hours: 0,
    minutes: 0,
    seconds: 0,
    isUrgent: false,
  };
}

function toCalendarUtcStamp(date: Date): string {
  return date
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}Z$/, "Z");
}

function escapeIcsText(text: string): string {
  return text
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\n/g, "\\n");
}

export function EventCountdown({
  startsAt,
  endsAt,
  title,
  location,
  enabled = true,
  variant = "full",
}: EventCountdownProps) {
  const startsAtMs = useMemo(() => new Date(startsAt).getTime(), [startsAt]);
  const endsAtMs = useMemo(() => {
    if (endsAt) {
      const parsed = new Date(endsAt).getTime();
      if (Number.isFinite(parsed) && parsed > startsAtMs) return parsed;
    }
    return startsAtMs + 3 * 3_600_000;
  }, [endsAt, startsAtMs]);

  const [snapshot, setSnapshot] = useState<CountdownSnapshot | null>(null);
  const [calendarMenuOpen, setCalendarMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!enabled || !Number.isFinite(startsAtMs)) return;

    const update = () => {
      const next = computeSnapshot(startsAtMs, endsAtMs, Date.now());
      setSnapshot(next);
      return next.phase;
    };

    const initialPhase = update();
    if (initialPhase === "ended") return;

    // Badge variant updates every second only when under 1 hour (or live); full ticks every second
    const intervalMs =
      variant === "badge" && startsAtMs - Date.now() > 3_600_000 ? 30_000 : 1000;

    const timer = window.setInterval(() => {
      const phase = update();
      if (phase === "ended") {
        window.clearInterval(timer);
      }
    }, intervalMs);

    return () => window.clearInterval(timer);
  }, [enabled, startsAtMs, endsAtMs, variant]);

  useEffect(() => {
    if (!calendarMenuOpen) return;
    const handlePointer = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setCalendarMenuOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setCalendarMenuOpen(false);
    };
    document.addEventListener("mousedown", handlePointer);
    document.addEventListener("keydown", handleEsc);
    return () => {
      document.removeEventListener("mousedown", handlePointer);
      document.removeEventListener("keydown", handleEsc);
    };
  }, [calendarMenuOpen]);

  if (!enabled || !Number.isFinite(startsAtMs)) return null;

  // Compact glass pill for event cards (/ and /events)
  if (variant === "badge") {
    if (!snapshot || snapshot.phase === "ended") return null;

    if (snapshot.phase === "live") {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-black/70 backdrop-blur-md border border-positive/50 text-[10px] font-bold uppercase tracking-wider text-emerald-300 shadow-sm">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
          Live Now
        </span>
      );
    }

    const compactText =
      snapshot.days > 0
        ? `${snapshot.days}d ${snapshot.hours}h`
        : snapshot.hours > 0
        ? `${snapshot.hours}h ${snapshot.minutes}m`
        : `${snapshot.minutes}m ${pad2(snapshot.seconds)}s`;

    return (
      <span
        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-black/70 backdrop-blur-md border text-[10px] font-bold tracking-wide tabular-nums shadow-sm ${
          snapshot.isUrgent
            ? "border-amber/60 text-amber"
            : "border-white/20 text-white/95"
        }`}
      >
        <span
          className={`w-1.5 h-1.5 rounded-full ${
            snapshot.isUrgent ? "bg-amber animate-pulse" : "bg-amber/80"
          }`}
        />
        {compactText}
      </span>
    );
  }

  // Full countdown card for Event Detail Page (/events/[slug])
  const handleDownloadIcs = () => {
    const startDate = new Date(startsAtMs);
    const endDate = new Date(endsAtMs);
    const eventTitle = title || "JMBTicket Event";
    const eventLocation = location || "";
    const pageUrl =
      typeof window !== "undefined" ? window.location.href : "https://www.jmbticket.com";

    const lines = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//JMBTicket//Event Countdown//EN",
      "CALSCALE:GREGORIAN",
      "BEGIN:VEVENT",
      `DTSTART:${toCalendarUtcStamp(startDate)}`,
      `DTEND:${toCalendarUtcStamp(endDate)}`,
      `SUMMARY:${escapeIcsText(eventTitle)}`,
      ...(eventLocation ? [`LOCATION:${escapeIcsText(eventLocation)}`] : []),
      `DESCRIPTION:${escapeIcsText(`Event tickets & details: ${pageUrl}`)}`,
      `URL:${pageUrl}`,
      "END:VEVENT",
      "END:VCALENDAR",
    ];

    const blob = new Blob([lines.join("\r\n")], {
      type: "text/calendar;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${eventTitle
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "event"}.ics`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setCalendarMenuOpen(false);
  };

  const googleCalendarUrl = (() => {
    const startDate = new Date(startsAtMs);
    const endDate = new Date(endsAtMs);
    const params = new URLSearchParams({
      action: "TEMPLATE",
      text: title || "JMBTicket Event",
      dates: `${toCalendarUtcStamp(startDate)}/${toCalendarUtcStamp(endDate)}`,
      details: "Tickets & live details via JMBTicket (https://www.jmbticket.com)",
      ...(location ? { location } : {}),
    });
    return `https://calendar.google.com/calendar/render?${params.toString()}`;
  })();

  if (snapshot?.phase === "ended") {
    return (
      <div className="card-v2 p-5 sm:p-6 bg-paper-alt border-line flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-0.5">
          <span className="text-[11px] font-bold uppercase tracking-wider text-ink-muted block">
            Event Schedule
          </span>
          <p className="font-display text-base font-bold text-ink">
            This event has ended
          </p>
        </div>
        <span className="text-xs text-ink-muted font-medium">
          Held on{" "}
          {formatEventDate(startsAt, {
            month: "short",
            day: "numeric",
            year: "numeric",
          })}
        </span>
      </div>
    );
  }

  const isLive = snapshot?.phase === "live";
  const units = [
    {
      key: "days",
      label: "Days",
      value: snapshot ? pad2(snapshot.days) : "--",
      highlight: false,
    },
    {
      key: "hours",
      label: "Hours",
      value: snapshot ? pad2(snapshot.hours) : "--",
      highlight: false,
    },
    {
      key: "minutes",
      label: "Minutes",
      value: snapshot ? pad2(snapshot.minutes) : "--",
      highlight: false,
    },
    {
      key: "seconds",
      label: "Seconds",
      value: snapshot ? pad2(snapshot.seconds) : "--",
      highlight: true,
    },
  ];

  return (
    <div
      className={`rounded-[var(--radius-md)] p-5 sm:p-6 text-white relative border shadow-lg ${
        isLive
          ? "bg-gradient-to-br from-[#0e1b15] via-[#0b1310] to-[#09090b] border-emerald-500/35"
          : "bg-gradient-to-br from-[#16161c] via-[#101014] to-[#09090b] border-white/12"
      }`}
    >
      {/* Subtle Top Glow Accent */}
      <div
        className={`pointer-events-none absolute inset-x-0 top-0 h-px ${
          isLive
            ? "bg-gradient-to-r from-transparent via-emerald-400/70 to-transparent"
            : "bg-gradient-to-r from-transparent via-amber/70 to-transparent"
        }`}
      />

      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="flex items-center gap-2.5">
          <span className="relative flex h-2.5 w-2.5">
            <span
              className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 ${
                isLive ? "bg-emerald-400" : "bg-amber"
              }`}
            />
            <span
              className={`relative inline-flex rounded-full h-2.5 w-2.5 ${
                isLive ? "bg-emerald-400" : "bg-amber"
              }`}
            />
          </span>
          <span className="text-xs font-bold uppercase tracking-[0.14em] text-white/90">
            {isLive ? "Happening Now — Ends In" : "Event Starts In"}
          </span>
          {!isLive && snapshot?.isUrgent && (
            <span className="px-2 py-0.5 rounded-full bg-amber/20 border border-amber/40 text-[10px] font-bold uppercase tracking-wider text-amber">
              Starting Soon
            </span>
          )}
        </div>

        {/* Add to Calendar dropdown (for upcoming events) */}
        {!isLive && (
          <div className="relative" ref={menuRef}>
            <button
              type="button"
              onClick={() => setCalendarMenuOpen((open) => !open)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/[0.08] hover:bg-white/[0.14] border border-white/15 text-[11px] font-semibold text-white transition-colors cursor-pointer"
            >
              <svg
                className="w-3.5 h-3.5 text-amber"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={2}
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"
                />
              </svg>
              <span>Add to Calendar</span>
            </button>

            {calendarMenuOpen && (
              <div className="absolute right-0 top-[calc(100%+0.4rem)] w-48 rounded-md bg-paper text-ink border border-line shadow-xl p-1 z-30">
                <a
                  href={googleCalendarUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => setCalendarMenuOpen(false)}
                  className="block px-3 py-2 rounded-xs text-xs font-semibold text-ink hover:bg-paper-alt transition-colors"
                >
                  Google Calendar ↗
                </a>
                <button
                  type="button"
                  onClick={handleDownloadIcs}
                  className="w-full text-left block px-3 py-2 rounded-xs text-xs font-semibold text-ink hover:bg-paper-alt transition-colors cursor-pointer"
                >
                  Apple / Outlook (.ics)
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* 4-Unit Countdown Grid */}
      <div className="grid grid-cols-4 gap-2 sm:gap-3.5">
        {units.map((unit) => (
          <div
            key={unit.key}
            className={`text-center py-3.5 px-2 sm:py-4 sm:px-3 rounded-md border backdrop-blur-xs ${
              unit.highlight
                ? isLive
                  ? "bg-emerald-500/12 border-emerald-400/35"
                  : "bg-amber/12 border-amber/35"
                : "bg-white/[0.05] border-white/10"
            }`}
          >
            <div
              className={`font-display text-2xl sm:text-4xl font-extrabold tabular-nums leading-none tracking-tight ${
                unit.highlight
                  ? isLive
                    ? "text-emerald-300"
                    : "text-amber"
                  : "text-white"
              }`}
            >
              {unit.value}
            </div>
            <div className="text-[10px] sm:text-[11px] font-semibold uppercase tracking-[0.14em] text-white/60 mt-2">
              {unit.label}
            </div>
          </div>
        ))}
      </div>

      {/* Footer Schedule Context */}
      <div className="mt-4 pt-3 border-t border-white/10 flex flex-wrap items-center justify-between gap-2 text-[11px] text-white/65">
        <span>
          {formatEventDate(startsAt, {
            weekday: "short",
            month: "short",
            day: "numeric",
            year: "numeric",
          })}{" "}
          · {formatEventTime(startsAt)}
        </span>
        <span className="font-mono text-[10px] uppercase tracking-wider text-white/50">
          West Africa Time (WAT)
        </span>
      </div>
    </div>
  );
}
