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
  eventTitle?: string | null;
  bookingReference?: string | null;
  checkedInAt?: string | null;
  ticketEventId?: string | null;
  ticketEventTitle?: string | null;
}

interface ScanFeedbackAnimationProps {
  feedback: ScanFeedbackState | null;
  onDismiss: () => void;
  canSwitchToTicketEvent?: boolean;
  onSwitchEvent?: (eventId: string) => void;
}

let sharedAudioCtx: AudioContext | null = null;

function getSharedAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  try {
    if (sharedAudioCtx && sharedAudioCtx.state !== "closed") {
      if (sharedAudioCtx.state === "suspended") {
        void sharedAudioCtx.resume().catch(() => {});
      }
      return sharedAudioCtx;
    }
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return null;
    sharedAudioCtx = new AudioCtx();
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

export function warmScanAudio(): void {
  void getSharedAudioContext();
}

function playScanCue(tone: "success" | "warning" | "error") {
  if (typeof window === "undefined") return;

  // Tactile vibration for mobile door scanners (Android)
  try {
    if (typeof navigator !== "undefined" && "vibrate" in navigator) {
      if (tone === "success") navigator.vibrate(65);
      else if (tone === "warning") navigator.vibrate([90, 50, 90]);
      else navigator.vibrate([150, 60, 150]);
    }
  } catch {
    // Ignore unsupported vibration APIs
  }

  // Crisp zero-latency Web Audio chime using warm shared AudioContext
  try {
    const ctx = getSharedAudioContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const beep = (
      freq: number,
      startOffset: number,
      duration: number,
      type: OscillatorType
    ) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now + startOffset);
      gain.gain.setValueAtTime(0.001, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(0.18, now + startOffset + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.001, now + startOffset + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + duration + 0.02);
    };

    if (tone === "success") {
      beep(587.33, 0, 0.12, "sine"); // D5
      beep(880, 0.09, 0.18, "sine"); // A5
    } else if (tone === "warning") {
      beep(440, 0, 0.11, "triangle");
      beep(440, 0.14, 0.14, "triangle");
    } else {
      beep(310, 0, 0.15, "sawtooth");
      beep(210, 0.13, 0.22, "sawtooth");
    }
  } catch {
    // Audio playback optional
  }
}

export function ScanFeedbackAnimation({
  feedback,
  onDismiss,
  canSwitchToTicketEvent = false,
  onSwitchEvent,
}: ScanFeedbackAnimationProps) {
  useEffect(() => {
    if (!feedback) return;
    playScanCue(feedback.tone);
  }, [feedback]);

  useEffect(() => {
    if (!feedback) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" || e.key === "Enter") {
        e.preventDefault();
        onDismiss();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [feedback, onDismiss]);

  if (!feedback) return null;

  const isSuccess = feedback.tone === "success";
  const isWarning = feedback.tone === "warning";

  const hasTicketDetails = Boolean(
    feedback.attendeeName ||
      feedback.tierName ||
      feedback.ticketNumber ||
      feedback.bookingReference
  );

  const modalTitle = isSuccess
    ? "Verified"
    : isWarning
    ? "Already Scanned"
    : feedback.heading;

  return (
    <div
      key={feedback.id}
      role="dialog"
      aria-modal="true"
      aria-live="assertive"
      onClick={onDismiss}
      className="fixed inset-0 z-50 flex items-center justify-center p-5 bg-[#14100c]/45 backdrop-blur-[2px] select-none"
      style={{ animation: "v2ScanFadeIn 80ms ease-out forwards" }}
    >
      <style>{`
        @keyframes v2ScanFadeIn {
          from { opacity: 0; }
          to { opacity: 1; }
        }
        @keyframes v2ScanPop {
          0% { opacity: 0; transform: scale(0.9) translateY(4px); }
          100% { opacity: 1; transform: scale(1) translateY(0); }
        }
        @keyframes v2ScanShake {
          0%, 100% { transform: translateX(0); }
          18% { transform: translateX(-7px); }
          36% { transform: translateX(6px); }
          54% { transform: translateX(-4px); }
          72% { transform: translateX(3px); }
        }
        @keyframes v2StrokeDraw {
          from { stroke-dashoffset: 100; }
          to { stroke-dashoffset: 0; }
        }
      `}</style>

      <div
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-[380px] rounded-[16px] border p-6 sm:p-7 text-center shadow-[0_24px_60px_rgba(0,0,0,0.22)] bg-[#ffffff] border-[#e7e0d6] text-[#14100c]"
        style={{
          animation: isSuccess
            ? "v2ScanPop 130ms cubic-bezier(0.22, 1, 0.36, 1) forwards"
            : "v2ScanPop 120ms ease-out forwards, v2ScanShake 300ms ease-in-out 50ms",
        }}
      >
        {/* Classic SweetAlert-style animated status circle */}
        <div className="flex justify-center mb-4">
          <div
            className={`w-[78px] h-[78px] rounded-full border-[4px] flex items-center justify-center ${
              isSuccess
                ? "border-[#0f8000]/25 bg-[#0f8000]/8 text-[#0f8000]"
                : isWarning
                ? "border-[#d97706]/30 bg-[#f5b93c]/15 text-[#b45309]"
                : "border-[#c22e0a]/25 bg-[#c22e0a]/8 text-[#c22e0a]"
            }`}
          >
            {isSuccess ? (
              <svg
                className="w-10 h-10"
                viewBox="0 0 48 48"
                fill="none"
                stroke="currentColor"
                strokeWidth="4.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path
                  d="M12 25.5L20.5 34L36.5 16"
                  strokeDasharray="100"
                  style={{ animation: "v2StrokeDraw 380ms ease-out forwards" }}
                />
              </svg>
            ) : isWarning ? (
              <svg
                className="w-10 h-10"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M12 8v5" />
                <path d="M12 16.5h.01" />
                <circle cx="12" cy="12" r="9.5" />
              </svg>
            ) : (
              <svg
                className="w-10 h-10"
                viewBox="0 0 48 48"
                fill="none"
                stroke="currentColor"
                strokeWidth="4.5"
                strokeLinecap="round"
              >
                <path
                  d="M15 15L33 33"
                  strokeDasharray="100"
                  style={{ animation: "v2StrokeDraw 240ms ease-out forwards" }}
                />
                <path
                  d="M33 15L15 33"
                  strokeDasharray="100"
                  style={{
                    animation: "v2StrokeDraw 240ms ease-out 110ms both",
                  }}
                />
              </svg>
            )}
          </div>
        </div>

        {/* Heading */}
        <h2
          className="font-display text-[1.5rem] font-bold tracking-[-0.02em] leading-tight"
        >
          {modalTitle}
        </h2>

        {/* Sub-message for non-success or fallback when no attendee info */}
        {(!isSuccess || !hasTicketDetails) && feedback.message && (
          <p className="mt-1.5 text-sm leading-relaxed text-[#4a423a]">
            {feedback.message}
          </p>
        )}

        {/* Modern Attendee & Ticket Details Card */}
        {hasTicketDetails && (
          <div className="mt-4 rounded-[12px] border p-3.5 text-center space-y-2 bg-[#faf7f2] border-[#e7e0d6]">
            {feedback.attendeeName && (
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[#7a7068]">
                  Attendee
                </div>
                <div className="font-display text-lg font-bold leading-snug">
                  {feedback.attendeeName}
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-center gap-1.5">
              {feedback.tierName && (
                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold border bg-[#f5b93c]/25 text-[#14100c] border-[#f5b93c]/50">
                  {feedback.tierName}
                </span>
              )}
              {feedback.ticketNumber && (
                <span className="inline-flex items-center px-2 py-0.5 rounded-md font-mono text-xs border bg-white text-[#4a423a] border-[#e7e0d6]">
                  {feedback.ticketNumber}
                </span>
              )}
            </div>

            {feedback.eventTitle && (
              <div className="text-xs font-semibold text-[#4a423a]">
                {feedback.eventTitle}
              </div>
            )}

            {feedback.bookingReference && (
              <div className="text-[11px] font-mono text-[#7a7068]">
                Ref: {feedback.bookingReference}
              </div>
            )}
          </div>
        )}

        {/* Duplicate scan timestamp highlight */}
        {isWarning && feedback.checkedInAt && (
          <div className="mt-3 rounded-[10px] border px-3 py-2 text-xs font-semibold bg-[#fef9ec] border-[#f5b93c]/50 text-[#7a5200]">
            Checked in earlier: {formatEventDateTime(feedback.checkedInAt)} (WAT)
          </div>
        )}

        {/* Wrong-event callout + 1-tap switch if authorized */}
        {feedback.ticketEventTitle && (
          <div className="mt-3 rounded-[10px] border px-3 py-2 text-xs font-semibold bg-[#fdecea] border-[#c22e0a]/25 text-[#c22e0a]">
            Ticket belongs to: {feedback.ticketEventTitle}
          </div>
        )}

        {/* Action buttons */}
        <div className="mt-5 space-y-2">
          {canSwitchToTicketEvent &&
            feedback.ticketEventId &&
            onSwitchEvent && (
              <button
                type="button"
                onClick={() => {
                  onSwitchEvent(feedback.ticketEventId!);
                  onDismiss();
                }}
                className="w-full rounded-[10px] py-2.5 px-4 text-sm font-semibold border transition-colors cursor-pointer bg-[#faf7f2] border-[#e7e0d6] text-[#14100c] hover:bg-[#f2ece2]"
              >
                Switch to &ldquo;{feedback.ticketEventTitle}&rdquo;
              </button>
            )}

          <button
            type="button"
            autoFocus
            onClick={onDismiss}
            className="w-full rounded-[10px] bg-[#f5b93c] hover:bg-[#e2a51f] active:scale-[0.99] text-[#14100c] font-semibold text-[15px] py-2.5 px-4 transition-all cursor-pointer"
          >
            OK
          </button>
        </div>
      </div>
    </div>
  );
}
