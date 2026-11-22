"use client";

import React, { useEffect, useState } from "react";

interface PurchaseSuccessAnimationProps {
  show: boolean;
  onClose: () => void;
  eventTitle: string;
  bookingReference?: string;
  ticketCount?: number;
  isFree?: boolean;
  customerEmail?: string;
  targetScrollId?: string;
}

const CONFETTI_PIECES = [
  { top: "12%", left: "18%", color: "#f5b93c", size: "w-2.5 h-2.5", rotate: "rotate-12", delay: "0.1s" },
  { top: "18%", right: "20%", color: "#10b981", size: "w-2 h-3.5", rotate: "-rotate-45", delay: "0.2s" },
  { top: "30%", left: "12%", color: "#6366f1", size: "w-3 h-2", rotate: "rotate-45", delay: "0.3s" },
  { top: "28%", right: "14%", color: "#f43f5e", size: "w-2 h-2 rounded-full", rotate: "rotate-0", delay: "0.15s" },
  { top: "42%", left: "8%", color: "#eab308", size: "w-2.5 h-2", rotate: "rotate-12", delay: "0.35s" },
  { top: "40%", right: "10%", color: "#06b6d4", size: "w-3 h-2 rounded-full", rotate: "-rotate-12", delay: "0.25s" },
  { top: "54%", left: "15%", color: "#10b981", size: "w-2 h-2.5", rotate: "rotate-45", delay: "0.4s" },
  { top: "52%", right: "16%", color: "#f5b93c", size: "w-3 h-3 rounded-full", rotate: "rotate-0", delay: "0.3s" },
  { top: "66%", left: "18%", color: "#ec4899", size: "w-2.5 h-2.5", rotate: "-rotate-12", delay: "0.2s" },
  { top: "64%", right: "20%", color: "#8b5cf6", size: "w-2 h-3", rotate: "rotate-12", delay: "0.45s" },
];

export function PurchaseSuccessAnimation({
  show,
  onClose,
  eventTitle,
  bookingReference,
  ticketCount = 1,
  isFree = false,
  customerEmail,
  targetScrollId = "tickets-section",
}: PurchaseSuccessAnimationProps) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    if (show) {
      setMounted(true);
      const handleKeyDown = (e: KeyboardEvent) => {
        if (e.key === "Escape") onClose();
      };
      window.addEventListener("keydown", handleKeyDown);
      return () => window.removeEventListener("keydown", handleKeyDown);
    }
  }, [show, onClose]);

  if (!show || !mounted) return null;

  const handleViewTickets = () => {
    onClose();
    setTimeout(() => {
      if (targetScrollId) {
        const el = document.getElementById(targetScrollId);
        if (el) {
          el.scrollIntoView({ behavior: "smooth", block: "start" });
        }
      }
    }, 150);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="success-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-ink/75 backdrop-blur-md transition-all duration-300"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-md bg-paper border border-line-strong rounded-2xl p-6 sm:p-8 text-center shadow-2xl overflow-hidden animate-scale-bounce"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Festive Confetti Particles */}
        <div className="absolute inset-0 pointer-events-none overflow-hidden">
          {CONFETTI_PIECES.map((piece, i) => (
            <span
              key={i}
              className={`absolute opacity-80 ${piece.size} ${piece.rotate}`}
              style={{
                top: piece.top,
                left: piece.left,
                right: piece.right,
                backgroundColor: piece.color,
                animation: `jmbFadeUp 0.6s ease-out ${piece.delay} both`,
              }}
            />
          ))}
        </div>

        {/* Ambient Pulsing Halo */}
        <div className="relative mx-auto w-24 h-24 mb-5 flex items-center justify-center">
          <div className="absolute inset-0 rounded-full bg-gradient-to-tr from-emerald-500/30 to-amber/30 blur-xl animate-pulse-glow" />

          {/* Sleek SVG Animated Checkmark */}
          <div className="relative w-20 h-20 rounded-full bg-paper-alt border border-line-strong flex items-center justify-center shadow-inner">
            <svg
              className="w-16 h-16"
              viewBox="0 0 88 88"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
            >
              {/* Outer Animated Circular Stroke */}
              <circle
                cx="44"
                cy="44"
                r="38"
                stroke="#10b981"
                strokeWidth="4"
                strokeLinecap="round"
                className="animate-check-circle"
              />
              {/* Animated Checkmark Path */}
              <path
                d="M26 44L38 56L62 32"
                stroke="#10b981"
                strokeWidth="5"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="animate-check-draw"
              />
            </svg>
          </div>
        </div>

        {/* Verification Status Pill */}
        <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold mb-3">
          <span className="w-2 h-2 rounded-full bg-emerald-500 animate-ping" />
          <span>{isFree ? "Free Registration Confirmed" : "Payment Verified & Confirmed"}</span>
        </div>

        {/* Main Title & Subtitle */}
        <h2 id="success-title" className="font-display text-2xl sm:text-3xl font-extrabold text-ink tracking-tight mb-2">
          You&apos;re Going! 🎉
        </h2>
        <p className="text-xs sm:text-sm text-ink-soft mb-5 leading-relaxed">
          Your individual QR tickets have been successfully generated and issued.
        </p>

        {/* Event Card Summary */}
        <div className="bg-paper-alt border border-line rounded-xl p-4 text-left space-y-2 mb-6">
          <div className="font-display font-bold text-sm text-ink line-clamp-1">
            {eventTitle}
          </div>
          <div className="flex flex-wrap items-center justify-between text-xs text-ink-muted gap-2 pt-1 border-t border-line">
            <span className="font-medium text-ink">
              🎟️ {ticketCount} {ticketCount === 1 ? "Ticket" : "Tickets"}
            </span>
            {bookingReference && (
              <span className="font-mono text-[11px] bg-paper px-2 py-0.5 rounded border border-line">
                Ref: {bookingReference}
              </span>
            )}
          </div>
          {customerEmail && (
            <p className="text-[11px] text-ink-muted pt-1">
              A copy of your ticket passes has been sent to{" "}
              <strong className="text-ink">{customerEmail}</strong>.
            </p>
          )}
        </div>

        {/* Action Buttons */}
        <div className="space-y-2">
          <button
            type="button"
            onClick={handleViewTickets}
            className="btn-v2 btn-v2--primary w-full py-3 text-sm font-bold shadow-md hover:shadow-lg transition-shadow flex items-center justify-center gap-2"
          >
            <span>View Tickets & QR Codes</span>
            <span>↓</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="btn-v2 btn-v2--ghost w-full py-2 text-xs text-ink-muted hover:text-ink"
          >
            Dismiss
          </button>
        </div>

        {/* Close Icon in Corner */}
        <button
          type="button"
          onClick={onClose}
          aria-label="Close dialog"
          className="absolute top-4 right-4 text-ink-muted hover:text-ink w-8 h-8 rounded-full flex items-center justify-center hover:bg-paper-deep transition-colors"
        >
          ✕
        </button>
      </div>
    </div>
  );
}
