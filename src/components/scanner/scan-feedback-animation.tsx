"use client";

import { useEffect } from "react";
import { formatEventDateTime } from "@/lib/format";

export interface ScanFeedbackState {
  id: number;
  tone: "success" | "warning" | "error";
  heading: string;
  code: string;
  message: string;
  ticketNumber?: string;
  attendeeName?: string | null;
  tierName?: string | null;
  bookingReference?: string | null;
  checkedInAt?: string | null;
  ticketEventTitle?: string | null;
}

interface ScanFeedbackAnimationProps {
  feedback: ScanFeedbackState | null;
  onDismiss: () => void;
}

function playScanCue(tone: "success" | "warning" | "error") {
  if (typeof window === "undefined") return;

  // Tactile vibration for mobile door scanners (Android)
  try {
    if (typeof navigator !== "undefined" && "vibrate" in navigator) {
      if (tone === "success") navigator.vibrate(70);
      else if (tone === "warning") navigator.vibrate([100, 60, 100]);
      else navigator.vibrate([160, 70, 160]);
    }
  } catch {
    // Ignore unsupported vibration APIs
  }

  // Crisp Web Audio chime (gracefully no-ops if browser hasn't unlocked audio)
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const beep = (freq: number, startOffset: number, duration: number, type: OscillatorType) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now + startOffset);
      gain.gain.setValueAtTime(0.001, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(0.18, now + startOffset + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, now + startOffset + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + duration + 0.02);
    };

    if (tone === "success") {
      beep(587.33, 0, 0.14, "sine"); // D5
      beep(880, 0.11, 0.22, "sine"); // A5
    } else if (tone === "warning") {
      beep(440, 0, 0.13, "triangle");
      beep(440, 0.17, 0.16, "triangle");
    } else {
      beep(310, 0, 0.18, "sawtooth");
      beep(210, 0.16, 0.26, "sawtooth");
    }

    setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 600);
  } catch {
    // Audio playback optional
  }
}

export function ScanFeedbackAnimation({
  feedback,
  onDismiss,
}: ScanFeedbackAnimationProps) {
  useEffect(() => {
    if (!feedback) return;

    playScanCue(feedback.tone);

    const autoCloseMs = feedback.tone === "success" ? 2400 : 3400;
    const timer = window.setTimeout(() => {
      onDismiss();
    }, autoCloseMs);

    return () => window.clearTimeout(timer);
  }, [feedback, onDismiss]);

  if (!feedback) return null;

  const isSuccess = feedback.tone === "success";
  const isWarning = feedback.tone === "warning";
  const durationMs = isSuccess ? 2400 : 3400;

  return (
    <div
      key={feedback.id}
      role="status"
      aria-live="assertive"
      onClick={onDismiss}
      className={`fixed inset-0 z-50 flex items-center justify-center p-5 backdrop-blur-md cursor-pointer select-none ${
        isSuccess
          ? "bg-emerald-950/80"
          : isWarning
          ? "bg-amber-950/80"
          : "bg-red-950/85"
      }`}
      style={{ animation: "scanFadeIn 180ms ease-out forwards" }}
    >
      <style>{`
        @keyframes scanFadeIn {
          from { opacity: 0; }
          to { opacity: 1; }
        }
        @keyframes scanPopIn {
          0% { opacity: 0; transform: scale(0.76) translateY(12px); }
          65% { opacity: 1; transform: scale(1.03) translateY(-2px); }
          100% { opacity: 1; transform: scale(1) translateY(0); }
        }
        @keyframes scanShake {
          0%, 100% { transform: translateX(0); }
          15% { transform: translateX(-10px); }
          30% { transform: translateX(9px); }
          45% { transform: translateX(-7px); }
          60% { transform: translateX(6px); }
          75% { transform: translateX(-3px); }
        }
        @keyframes scanPulseRing {
          0% { transform: scale(0.85); opacity: 0.7; }
          100% { transform: scale(1.75); opacity: 0; }
        }
        @keyframes scanStrokeDraw {
          from { stroke-dashoffset: 100; }
          to { stroke-dashoffset: 0; }
        }
        @keyframes scanWarnBounce {
          0%, 100% { transform: scale(1); }
          35% { transform: scale(1.14); }
          65% { transform: scale(0.95); }
        }
        @keyframes scanProgress {
          from { transform: scaleX(1); }
          to { transform: scaleX(0); }
        }
      `}</style>

      <div
        onClick={(e) => e.stopPropagation()}
        className={`relative w-full max-w-sm rounded-2xl bg-paper shadow-2xl border-2 overflow-hidden ${
          isSuccess
            ? "border-emerald-500"
            : isWarning
            ? "border-amber"
            : "border-red-500"
        }`}
        style={{
          animation: isSuccess
            ? "scanPopIn 320ms cubic-bezier(0.22, 1, 0.36, 1) forwards"
            : isWarning
            ? "scanPopIn 280ms ease-out forwards"
            : "scanPopIn 220ms ease-out forwards, scanShake 440ms ease-in-out 100ms",
        }}
      >
        {/* Top Accent Banner */}
        <div
          className={`px-6 pt-8 pb-6 flex flex-col items-center text-center ${
            isSuccess
              ? "bg-emerald-600 text-white"
              : isWarning
              ? "bg-amber text-plate"
              : "bg-red-600 text-white"
          }`}
        >
          {/* Animated Icon Container */}
          <div className="relative w-22 h-22 flex items-center justify-center mb-4">
            <span
              className={`absolute inset-0 rounded-full ${
                isSuccess
                  ? "bg-white/30"
                  : isWarning
                  ? "bg-plate/20"
                  : "bg-white/25"
              }`}
              style={{
                animation: "scanPulseRing 1s cubic-bezier(0, 0, 0.2, 1) infinite",
              }}
            />
            <div
              className={`relative w-20 h-20 rounded-full flex items-center justify-center shadow-lg ${
                isSuccess
                  ? "bg-white text-emerald-600"
                  : isWarning
                  ? "bg-plate text-amber"
                  : "bg-white text-red-600"
              }`}
              style={
                isWarning
                  ? { animation: "scanWarnBounce 650ms ease-in-out 120ms" }
                  : undefined
              }
            >
              {isSuccess ? (
                <svg
                  className="w-11 h-11"
                  viewBox="0 0 48 48"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path
                    d="M11 25.5L20 34.5L37 15.5"
                    strokeDasharray="100"
                    strokeDashoffset="0"
                    style={{ animation: "scanStrokeDraw 420ms ease-out forwards" }}
                  />
                </svg>
              ) : isWarning ? (
                <svg
                  className="w-11 h-11"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M12 9v4" />
                  <path d="M12 17h.01" />
                  <path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
                </svg>
              ) : (
                <svg
                  className="w-11 h-11"
                  viewBox="0 0 48 48"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="5"
                  strokeLinecap="round"
                >
                  <path
                    d="M14 14L34 34"
                    strokeDasharray="100"
                    style={{ animation: "scanStrokeDraw 280ms ease-out forwards" }}
                  />
                  <path
                    d="M34 14L14 34"
                    strokeDasharray="100"
                    style={{
                      animation: "scanStrokeDraw 280ms ease-out 120ms both",
                    }}
                  />
                </svg>
              )}
            </div>
          </div>

          <span
            className={`text-[11px] font-extrabold uppercase tracking-[0.18em] px-2.5 py-0.5 rounded-full mb-1.5 ${
              isSuccess
                ? "bg-white/20 text-white"
                : isWarning
                ? "bg-plate/15 text-plate"
                : "bg-white/20 text-white"
            }`}
          >
            {isSuccess
              ? "CHECK-IN CONFIRMED"
              : isWarning
              ? "ALREADY SCANNED"
              : feedback.code.replace(/_/g, " ")}
          </span>

          <h2 className="font-display text-2xl font-extrabold leading-tight">
            {isSuccess
              ? "Access Granted"
              : isWarning
              ? "Already Used"
              : feedback.heading}
          </h2>
        </div>

        {/* Details Body */}
        <div className="p-5 space-y-3 text-center">
          {feedback.attendeeName && (
            <div>
              <p className="text-[11px] uppercase tracking-wider text-ink-muted font-semibold">
                Attendee
              </p>
              <p className="font-display text-lg font-bold text-ink">
                {feedback.attendeeName}
              </p>
            </div>
          )}

          {(feedback.tierName || feedback.ticketNumber) && (
            <div className="flex flex-wrap items-center justify-center gap-2 text-xs">
              {feedback.tierName && (
                <span className="badge-v2 badge-v2--neutral font-bold">
                  {feedback.tierName}
                </span>
              )}
              {feedback.ticketNumber && (
                <span className="font-mono text-ink-muted bg-paper-alt px-2 py-0.5 rounded-xs border border-line">
                  {feedback.ticketNumber}
                </span>
              )}
            </div>
          )}

          {isWarning && feedback.checkedInAt && (
            <p className="text-xs font-semibold text-amber-deep bg-amber/15 border border-amber/40 rounded-sm py-2 px-3">
              Previously checked in: {formatEventDateTime(feedback.checkedInAt)} (WAT)
            </p>
          )}

          {!isSuccess && (
            <p className="text-xs text-ink-soft leading-relaxed">
              {feedback.message}
            </p>
          )}

          {feedback.ticketEventTitle && (
            <p className="text-xs font-bold text-critical">
              Belongs to: {feedback.ticketEventTitle}
            </p>
          )}

          <button
            type="button"
            onClick={onDismiss}
            className="btn-v2 btn-v2--ink w-full btn-v2--sm mt-1"
          >
            Scan Next Ticket
          </button>
        </div>

        {/* Auto-dismiss progress bar */}
        <div className="h-1.5 w-full bg-paper-deep overflow-hidden">
          <div
            className={`h-full origin-left ${
              isSuccess
                ? "bg-emerald-600"
                : isWarning
                ? "bg-amber"
                : "bg-red-600"
            }`}
            style={{
              animation: `scanProgress ${durationMs}ms linear forwards`,
            }}
          />
        </div>
      </div>
    </div>
  );
}
