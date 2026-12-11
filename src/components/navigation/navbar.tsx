"use client";

import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { useState, useEffect } from "react";
import {
  canUserAccessScanner,
  canUserAccessSuperAdmin,
  canUserManageEvents,
  signOutClient,
  useAuthSession,
} from "@/lib/auth/use-auth-session";
import { ThemePillSwitch, useTheme } from "@/components/theme/theme-provider";

export function Navbar() {
  const pathname = usePathname();
  const { user } = useAuthSession();
  const { isDark, toggleTheme } = useTheme();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [isOverDarkHero, setIsOverDarkHero] = useState(true);

  const isHome = pathname === "/";
  // Finesse-touch style morph: Light text/logo over dark hero or in dark mode; flips to dark on light/scrolled
  const useLightText = (isHome && isOverDarkHero) || isDark;
  const isWhiteBg = !useLightText;

  useEffect(() => {
    const handleScroll = () => {
      const y = window.scrollY;
      setScrolled(y > 10);
      setIsOverDarkHero(y < 500);
    };
    handleScroll();
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, [isHome]);

  // Lock page scroll & support Escape when navigation modal is open.
  // IMPORTANT: only lock <html>. Setting overflow on <body> too turns it into its own
  // scroll container and breaks the sticky header (header jumps off-screen).
  useEffect(() => {
    if (!mobileMenuOpen) return;
    const html = document.documentElement;
    const prevOverflow = html.style.overflow;
    html.style.overflow = "hidden";
    const blockTouchScroll = (e: TouchEvent) => e.preventDefault();
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobileMenuOpen(false);
    };
    document.addEventListener("touchmove", blockTouchScroll, { passive: false });
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      html.style.overflow = prevOverflow;
      document.removeEventListener("touchmove", blockTouchScroll);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [mobileMenuOpen]);

  // Tint the browser status bar (time/date area) to match the dimmed overlay or active theme
  useEffect(() => {
    let meta = document.querySelector('meta[name="theme-color"]') as HTMLMetaElement | null;
    if (!meta) {
      meta = document.createElement("meta");
      meta.name = "theme-color";
      document.head.appendChild(meta);
    }
    const baseColor = isDark ? "#09090b" : "#ffffff";
    meta.content = mobileMenuOpen ? "#666666" : baseColor;
    return () => {
      if (meta) meta.content = baseColor;
    };
  }, [mobileMenuOpen, isDark]);

  const isActive = (path: string) => {
    if (path === "/" && pathname === "/") return true;
    if (path !== "/" && pathname.startsWith(path)) return true;
    return false;
  };

  const canManageEvents = canUserManageEvents(user?.role);
  const canScanTickets = canUserAccessScanner(user?.role);
  const isSuperAdmin = canUserAccessSuperAdmin(user?.role);
  const isStaffScanner = user?.role === "STAFF_SCANNER";
  const showOrganizerNav =
    canManageEvents && !isSuperAdmin && user?.role !== "ADMIN";

  const handleSignOut = () => {
    void signOutClient();
  };

  return (
    <header
      className="sticky top-0 z-50 w-full bg-transparent transition-all duration-300"
    >
      {/* Morph Shield Layer — solid bg that fades in on scroll (finesse-touch pattern) */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute inset-x-0 -top-8 bottom-0 transition-all duration-300 backdrop-blur-md ${
          isWhiteBg ? "bg-paper/95" : "bg-plate/95"
        } ${
          !isHome || scrolled || mobileMenuOpen ? "opacity-100 shadow-sm" : "opacity-0"
        }`}
      />
      <div className="v2-container h-16 md:h-18 lg:h-20 flex items-center justify-between">
        {/* Brand Logo with Adaptive Color & Flip Effect */}
        <Link
          href="/"
          onClick={() => setMobileMenuOpen(false)}
          className="flex items-center relative z-10 -mt-0.5 md:mt-0 md:py-1 transition-transform duration-300 hover:scale-105 active:scale-95"
          aria-label="JMBTicket"
        >
          <Image
            src={isWhiteBg ? "/brand/logo-dark.png" : "/brand/logo.png"}
            alt="JMBTicket"
            width={145}
            height={32}
            className={`h-9 sm:h-9.5 md:h-9 w-auto transition-all duration-300 ${
              scrolled ? "scale-[0.98]" : "scale-100"
            }`}
            priority
          />
        </Link>

        {/* Theme Toggle + Signature 2-Dash Nav Toggle (Consistent on Mobile & Desktop) */}
        <div className="flex items-center gap-1.5 relative z-50">
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
            title={isDark ? "Switch to light mode" : "Switch to dark mode"}
            className={`w-9 h-9 rounded-full flex items-center justify-center transition-all duration-200 active:scale-95 cursor-pointer ${
              useLightText
                ? "text-white/90 hover:text-amber hover:bg-white/10"
                : "text-ink-soft hover:text-ink hover:bg-paper-deep"
            }`}
          >
            {isDark ? (
              <svg
                className="w-[18px] h-[18px]"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={2}
                aria-hidden="true"
              >
                <circle cx="12" cy="12" r="4" />
                <path
                  strokeLinecap="round"
                  d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32l1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41m11.32-11.32l1.41-1.41"
                />
              </svg>
            ) : (
              <svg
                className="w-[18px] h-[18px]"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={2}
                aria-hidden="true"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M21 12.79A9 9 0 1111.21 3 7 7 0 0021 12.79z"
                />
              </svg>
            )}
          </button>

          <button
            type="button"
            onClick={() => setMobileMenuOpen((open) => !open)}
            className="w-10 h-10 flex items-center justify-center focus:outline-none active:scale-95 transition-transform cursor-pointer"
            aria-label="Toggle navigation menu"
            aria-expanded={mobileMenuOpen}
          >
            <span className="relative block w-5 h-3.5">
              {/* Top Dash — white on dark bg, dark on light bg */}
              <span
                className={`absolute right-0 h-[2.5px] rounded-full transition-all duration-300 ease-out ${
                  isWhiteBg ? "bg-ink" : "bg-white"
                } ${
                  mobileMenuOpen ? "top-1/2 -translate-y-1/2 w-5 rotate-45" : "top-0 w-5"
                }`}
              />
              {/* Bottom Dash - always Gold */}
              <span
                className={`absolute right-0 h-[2.5px] rounded-full bg-amber transition-all duration-300 ease-out ${
                  mobileMenuOpen ? "top-1/2 -translate-y-1/2 w-5 -rotate-45" : "top-2.5 w-3"
                }`}
              />
            </span>
          </button>
        </div>
      </div>

      {/* Center Modal Nav (Mobile & Desktop) */}
      {mobileMenuOpen && (
        <>
          {/* Blurred backdrop — clicking closes modal */}
          <div
            className="fixed inset-0 z-40 bg-black/60 backdrop-blur-md"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />

          {/* Modal panel — centered on screen */}
          <div className="fixed inset-x-4 top-1/2 -translate-y-1/2 z-50 max-w-md mx-auto">
            <div className="relative bg-plate rounded-2xl shadow-2xl border border-white/10 overflow-hidden max-h-[85vh] overflow-y-auto animate-in fade-in zoom-in-95 duration-200">

              <div className="px-6 py-6 space-y-1">
                {!isStaffScanner && (
                  <>
                    <Link
                      href="/"
                      onClick={() => setMobileMenuOpen(false)}
                      className={`flex items-center justify-between px-4 py-3 rounded-xl text-base font-semibold transition-all ${
                        isActive("/")
                          ? "bg-amber text-ink font-bold"
                          : "text-white/85 hover:text-white hover:bg-white/10"
                      }`}
                    >
                      <span>Home</span>
                      <svg className="w-4 h-4 opacity-50" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                      </svg>
                    </Link>
                    <Link
                      href="/events"
                      onClick={() => setMobileMenuOpen(false)}
                      className={`flex items-center justify-between px-4 py-3 rounded-xl text-base font-semibold transition-all ${
                        isActive("/events")
                          ? "bg-amber text-ink font-bold"
                          : "text-white/85 hover:text-white hover:bg-white/10"
                      }`}
                    >
                      <span>Events</span>
                      <svg className="w-4 h-4 opacity-50" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                      </svg>
                    </Link>
                    <Link
                      href="/#tags"
                      onClick={() => setMobileMenuOpen(false)}
                      className="flex items-center justify-between px-4 py-3 rounded-xl text-base font-semibold text-white/85 hover:text-white hover:bg-white/10 transition-all"
                    >
                      <span>Tags</span>
                      <svg className="w-4 h-4 opacity-50" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                      </svg>
                    </Link>
                    <Link
                      href="/organizer-guide"
                      onClick={() => setMobileMenuOpen(false)}
                      className={`flex items-center justify-between px-4 py-3 rounded-xl text-base font-semibold transition-all ${
                        isActive("/organizer-guide")
                          ? "bg-amber text-ink font-bold"
                          : "text-white/85 hover:text-white hover:bg-white/10"
                      }`}
                    >
                      <span>Organizer Guide</span>
                      <svg className="w-4 h-4 opacity-50" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                      </svg>
                    </Link>
                    <Link
                      href="/#pricing"
                      onClick={() => setMobileMenuOpen(false)}
                      className="flex items-center justify-between px-4 py-3 rounded-xl text-base font-semibold text-white/85 hover:text-white hover:bg-white/10 transition-all"
                    >
                      <span>Pricing</span>
                      <svg className="w-4 h-4 opacity-50" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                      </svg>
                    </Link>
                    <Link
                      href="/#contact"
                      onClick={() => setMobileMenuOpen(false)}
                      className="flex items-center justify-between px-4 py-3 rounded-xl text-base font-semibold text-white/85 hover:text-white hover:bg-white/10 transition-all"
                    >
                      <span>Contact</span>
                      <svg className="w-4 h-4 opacity-50" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                      </svg>
                    </Link>
                  </>
                )}

                {!user && (
                  <Link
                    href="/bookings/lookup"
                    onClick={() => setMobileMenuOpen(false)}
                    className={`flex items-center justify-between px-4 py-3 rounded-xl text-base font-semibold transition-all ${
                      isActive("/bookings/lookup")
                        ? "bg-amber text-ink font-bold"
                        : "text-white/85 hover:text-white hover:bg-white/10"
                    }`}
                  >
                    <span>Find My Tickets</span>
                    <svg className="w-4 h-4 opacity-50" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                    </svg>
                  </Link>
                )}

                {user ? (
                  <>
                    {!isStaffScanner && (
                      <Link
                        href="/bookings"
                        onClick={() => setMobileMenuOpen(false)}
                        className={`flex items-center justify-between px-4 py-3.5 rounded-xl text-base font-semibold transition-all ${
                          isActive("/bookings") || isActive("/tickets")
                            ? "bg-amber text-ink font-bold"
                            : "text-white/85 hover:text-white hover:bg-white/10"
                        }`}
                      >
                        <span>My Tickets</span>
                        <svg className="w-4 h-4 opacity-50" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                        </svg>
                      </Link>
                    )}

                    {showOrganizerNav && (
                      <>
                        <Link
                          href="/organizer/dashboard"
                          onClick={() => setMobileMenuOpen(false)}
                          className={`flex items-center justify-between px-4 py-3.5 rounded-xl text-base font-semibold transition-all ${
                            isActive("/organizer/dashboard")
                              ? "bg-amber text-ink font-bold"
                              : "text-white/85 hover:text-white hover:bg-white/10"
                          }`}
                        >
                          <span>Organizer Dashboard</span>
                          <svg className="w-4 h-4 opacity-50" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                          </svg>
                        </Link>
                        <Link
                          href="/organizer/events"
                          onClick={() => setMobileMenuOpen(false)}
                          className={`flex items-center justify-between px-4 py-3.5 rounded-xl text-base font-semibold transition-all ${
                            isActive("/organizer/events")
                              ? "bg-amber text-ink font-bold"
                              : "text-white/85 hover:text-white hover:bg-white/10"
                          }`}
                        >
                          <span>My Events</span>
                          <svg className="w-4 h-4 opacity-50" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                          </svg>
                        </Link>
                        <Link
                          href="/organizer/staff"
                          onClick={() => setMobileMenuOpen(false)}
                          className={`flex items-center justify-between px-4 py-3.5 rounded-xl text-base font-semibold transition-all ${
                            isActive("/organizer/staff")
                              ? "bg-amber text-ink font-bold"
                              : "text-white/85 hover:text-white hover:bg-white/10"
                          }`}
                        >
                          <span>Team & Staff</span>
                          <svg className="w-4 h-4 opacity-50" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                          </svg>
                        </Link>
                        <Link
                          href="/organizer/payment-accounts"
                          onClick={() => setMobileMenuOpen(false)}
                          className={`flex items-center justify-between px-4 py-3.5 rounded-xl text-base font-semibold transition-all ${
                            isActive("/organizer/payment-accounts")
                              ? "bg-amber text-ink font-bold"
                              : "text-white/85 hover:text-white hover:bg-white/10"
                          }`}
                        >
                          <span>Payment Accounts</span>
                          <svg className="w-4 h-4 opacity-50" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                          </svg>
                        </Link>
                      </>
                    )}

                    {isSuperAdmin && (
                      <Link
                        href="/admin"
                        onClick={() => setMobileMenuOpen(false)}
                        className={`flex items-center justify-between px-4 py-3.5 rounded-xl text-base font-bold transition-all ${
                          isActive("/admin") ? "bg-amber text-ink" : "text-amber hover:bg-amber/15"
                        }`}
                      >
                        <span>Super Admin Console</span>
                        <svg className="w-4 h-4 opacity-50" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                        </svg>
                      </Link>
                    )}

                    {canScanTickets && (
                      <Link
                        href="/scanner"
                        onClick={() => setMobileMenuOpen(false)}
                        className={`flex items-center justify-between px-4 py-3.5 rounded-xl text-base font-semibold transition-all ${
                          isActive("/scanner")
                            ? "bg-amber text-ink font-bold"
                            : "text-white/85 hover:text-white hover:bg-white/10"
                        }`}
                      >
                        <span>QR Ticket Scanner</span>
                        <svg className="w-4 h-4 opacity-50" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                        </svg>
                      </Link>
                    )}

                    <div className="pt-4 border-t border-white/10 flex items-center justify-between">
                      <Link
                        href="/profile"
                        onClick={() => setMobileMenuOpen(false)}
                        className="flex items-center gap-2 text-sm text-white/80 hover:text-white"
                      >
                        <div className="w-8 h-8 rounded-full bg-white/15 border border-white/20 flex items-center justify-center font-bold text-xs text-white uppercase">
                          {user.firstName ? user.firstName.charAt(0) : "U"}
                        </div>
                        <span className="font-semibold text-sm text-white max-w-[150px] truncate">
                          {user.firstName || user.email}
                        </span>
                      </Link>
                      <button
                        onClick={() => { setMobileMenuOpen(false); handleSignOut(); }}
                        className="px-3 py-1.5 text-xs text-critical hover:bg-critical/10 rounded-full font-semibold transition-colors"
                      >
                        Sign Out
                      </button>
                    </div>
                  </>
                ) : (
                  <div className="pt-4 border-t border-white/10 flex flex-col gap-2.5">
                    <Link
                      href="/register"
                      onClick={() => setMobileMenuOpen(false)}
                      className="text-center text-sm font-semibold text-amber hover:text-white py-2 transition-colors"
                    >
                      Sign up as Organizer
                    </Link>
                    <Link
                      href="/login"
                      onClick={() => setMobileMenuOpen(false)}
                      className="btn-v2 btn-v2--outline w-full text-center !bg-white/10 !text-white !border-white/25 py-3 rounded-full font-semibold"
                    >
                      Sign In
                    </Link>
                  </div>
                )}
                <div className="pt-3 mt-2 border-t border-white/10 flex items-center justify-between px-4 py-1.5">
                  <span className="text-xs font-semibold uppercase tracking-wider text-white/60">
                    Appearance
                  </span>
                  <ThemePillSwitch variant="modal" />
                </div>
              </div>
            </div>
          </div>
        </>
      )}
    </header>
  );
}
