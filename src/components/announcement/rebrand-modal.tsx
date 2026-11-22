"use client";

import { useState, useEffect } from "react";
import Image from "next/image";

export function RebrandModal() {
  const [isOpen, setIsOpen] = useState(false);

  useEffect(() => {
    try {
      const hasSeen = localStorage.getItem("jmbticket_rebrand_seen_v2");
      if (!hasSeen) {
        const timer = setTimeout(() => {
          setIsOpen(true);
        }, 500);
        return () => clearTimeout(timer);
      }
    } catch {
      // Ignore localStorage security/sandbox errors
    }
  }, []);

  const handleClose = () => {
    try {
      localStorage.setItem("jmbticket_rebrand_seen_v2", "true");
    } catch {
      // Ignore
    }
    setIsOpen(false);
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      {/* Blurred Backdrop */}
      <div
        className="fixed inset-0 bg-black/70 backdrop-blur-md transition-opacity animate-in fade-in duration-300"
        onClick={handleClose}
        aria-hidden="true"
      />

      {/* Modal Card */}
      <div className="relative w-full max-w-[380px] rounded-3xl bg-[#0f0e0c]/95 border border-amber/25 p-7 text-center text-white shadow-2xl shadow-black/80 animate-in zoom-in-95 fade-in duration-300 overflow-hidden z-10">
        {/* Soft Golden Ambient Glow */}
        <div className="absolute top-0 left-1/2 -translate-x-1/2 -translate-y-1/2 w-44 h-44 bg-amber/20 rounded-full blur-3xl pointer-events-none" />

        {/* Close Button */}
        <button
          type="button"
          onClick={handleClose}
          className="absolute top-4 right-4 w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-white/70 hover:text-white flex items-center justify-center transition-all focus:outline-none"
          aria-label="Close"
        >
          <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>

        <div className="space-y-4 pt-1 relative z-10 flex flex-col items-center">
          {/* Sparkle Pill */}
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber/10 border border-amber/25 text-amber text-[10px] font-bold tracking-widest uppercase">
            <span>✨</span>
            <span>A Fresh New Look</span>
          </div>

          {/* Logo */}
          <div className="pt-1">
            <Image
              src="/brand/logo.png"
              alt="JMBTicket"
              width={140}
              height={30}
              className="h-8 w-auto mx-auto"
              priority
            />
          </div>

          {/* Headline & 1-line text */}
          <div className="space-y-1.5">
            <h3 className="font-display text-2xl font-extrabold text-white tracking-tight">
              We&apos;ve got a new look
            </h3>
            <p className="text-xs sm:text-sm text-white/70 max-w-[280px] mx-auto leading-relaxed">
              Same seamless ticketing, now with a fresh and upgraded design.
            </p>
          </div>

          {/* Single Clean Pill CTA */}
          <div className="pt-2 w-full">
            <button
              type="button"
              onClick={handleClose}
              className="w-full py-3 px-6 rounded-full bg-amber hover:bg-amber-light text-ink font-bold text-xs uppercase tracking-wider shadow-lg shadow-amber/20 hover:scale-[1.02] active:scale-95 transition-all cursor-pointer"
            >
              Explore Now
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
