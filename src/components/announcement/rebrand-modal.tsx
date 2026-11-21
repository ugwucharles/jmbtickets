"use client";

import { useState, useEffect } from "react";
import Image from "next/image";

export function RebrandModal() {
  const [isOpen, setIsOpen] = useState(false);

  useEffect(() => {
    // Check if user has already seen and dismissed the rebrand popup
    try {
      const hasSeen = localStorage.getItem("jmbticket_rebrand_seen_v1");
      if (!hasSeen) {
        // Small delay so page mounts smoothly before popping up
        const timer = setTimeout(() => {
          setIsOpen(true);
        }, 700);
        return () => clearTimeout(timer);
      }
    } catch {
      // Ignore localStorage security/sandbox errors
    }
  }, []);

  const handleClose = () => {
    try {
      localStorage.setItem("jmbticket_rebrand_seen_v1", "true");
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
        className="fixed inset-0 bg-black/75 backdrop-blur-md transition-opacity animate-in fade-in duration-300"
        onClick={handleClose}
        aria-hidden="true"
      />

      {/* Modal Card */}
      <div className="relative w-full max-w-lg rounded-3xl bg-plate border border-amber/30 p-6 sm:p-8 text-white shadow-2xl animate-in zoom-in-95 fade-in duration-300 overflow-hidden z-10">
        {/* Ambient Gold Glow in corner */}
        <div className="absolute -top-24 -right-24 w-48 h-48 bg-amber/20 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute -bottom-24 -left-24 w-48 h-48 bg-amber/10 rounded-full blur-3xl pointer-events-none" />

        {/* Close Button */}
        <button
          type="button"
          onClick={handleClose}
          className="absolute top-4 right-4 w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 text-white/80 hover:text-white flex items-center justify-center transition-colors focus:outline-none"
          aria-label="Close announcement"
        >
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>

        <div className="space-y-5 relative z-10">
          {/* Logo & Tag */}
          <div className="space-y-3">
            <div className="inline-flex items-center gap-2">
              <span className="text-[11px] font-bold uppercase tracking-widest text-amber">
                Official Announcement
              </span>
            </div>

            <div className="flex items-center gap-3">
              <Image
                src="/brand/logo.png"
                alt="JMBTicket"
                width={130}
                height={28}
                className="h-7 w-auto"
                priority
              />
            </div>
          </div>

          {/* Headline */}
          <div className="space-y-2">
            <h3 className="font-display text-2xl sm:text-3xl font-extrabold text-white leading-tight">
              We&apos;ve Upgraded to <span className="text-amber">JMBTicket</span>
            </h3>
            <p className="text-sm sm:text-base text-white/80 leading-relaxed">
              Welcome to our reimagined live event experience. Discover lightning-fast QR check-ins, verified Paystack payouts, and an ultra-clean interface engineered for organizers and event-goers.
            </p>
          </div>

          {/* Key Upgrades List */}
          <div className="grid grid-cols-2 gap-2.5 pt-1 text-xs">
            <div className="rounded-xl bg-white/5 border border-white/10 p-3 space-y-1">
              <span className="text-amber font-bold block">⚡ Faster Gate Access</span>
              <span className="text-white/70">Cryptographic QR scanning with offline support.</span>
            </div>
            <div className="rounded-xl bg-white/5 border border-white/10 p-3 space-y-1">
              <span className="text-amber font-bold block">💳 Verified Payouts</span>
              <span className="text-white/70">Direct, transparent Paystack subaccount settlements.</span>
            </div>
          </div>

          {/* CTA Actions */}
          <div className="pt-3 flex flex-col sm:flex-row items-center gap-2.5">
            <button
              type="button"
              onClick={handleClose}
              className="btn-v2 btn-v2--primary w-full sm:flex-1 py-3 text-center rounded-full font-bold text-sm tracking-wide"
            >
              Explore JMBTicket
            </button>
            <button
              type="button"
              onClick={handleClose}
              className="w-full sm:w-auto px-5 py-3 text-xs font-semibold text-white/60 hover:text-white transition-colors text-center"
            >
              Dismiss
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
