"use client";

import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { useState } from "react";
import {
  canUserAccessScanner,
  canUserAccessSuperAdmin,
  canUserManageEvents,
  signOutClient,
  useAuthSession,
} from "@/lib/auth/use-auth-session";

export function Navbar() {
  const pathname = usePathname();
  const { user } = useAuthSession();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const isActive = (path: string) => {
    if (path === "/" && pathname === "/") return true;
    if (path !== "/" && pathname.startsWith(path)) return true;
    return false;
  };

  const canManageEvents = canUserManageEvents(user?.role);
  const canScanTickets = canUserAccessScanner(user?.role);
  const isSuperAdmin = canUserAccessSuperAdmin(user?.role);
  const isStaffScanner = user?.role === "STAFF_SCANNER";

  const handleSignOut = () => {
    void signOutClient();
  };

  return (
    <header className="sticky top-0 z-50 w-full border-b border-line/80 bg-paper/85 backdrop-blur-xl transition-colors">
      <div className="v2-container h-16 md:h-18 lg:h-20 flex items-center justify-between">
        {/* Brand Logo */}
        <div className="flex items-center gap-8">
          <Link href="/" className="flex items-center relative z-10 -mt-1.5 md:mt-0 md:py-1" aria-label="JMBTicket">
            <Image
              src="/brand/logo.png"
              alt="JMBTicket"
              width={145}
              height={32}
              className="h-12 md:h-8 lg:h-9 w-auto"
              priority
            />
          </Link>

          {/* Desktop Navigation Links */}
          <nav className="hidden md:flex items-center gap-1.5" aria-label="Main Navigation">
            {!isStaffScanner && (
              <Link
                href="/events"
                className={`px-3.5 py-2 rounded-sm text-sm font-semibold transition-colors ${
                  isActive("/events")
                    ? "bg-ink text-white rounded-lg"
                    : "text-ink-soft hover:text-ink hover:bg-paper-deep rounded-lg"
                }`}
              >
                Explore Events
              </Link>
            )}

            {user && !isStaffScanner && (
              <Link
                href="/bookings"
                className={`px-3.5 py-2 rounded-sm text-sm font-semibold transition-colors ${
                  isActive("/bookings") || isActive("/tickets")
                    ? "bg-ink text-white rounded-lg"
                    : "text-ink-soft hover:text-ink hover:bg-paper-deep rounded-lg"
                }`}
              >
                My Tickets
              </Link>
            )}

            {canManageEvents && (
              <>
                <Link
                  href="/organizer/dashboard"
                  className={`px-3.5 py-2 rounded-sm text-sm font-semibold transition-colors ${
                    isActive("/organizer/dashboard")
                      ? "bg-ink text-white rounded-lg"
                      : "text-ink-soft hover:text-ink hover:bg-paper-deep rounded-lg"
                  }`}
                >
                  Dashboard
                </Link>
                <Link
                  href="/organizer/events"
                  className={`px-3.5 py-2 rounded-sm text-sm font-semibold transition-colors ${
                    isActive("/organizer/events") && !pathname.endsWith("/new")
                      ? "bg-ink text-white rounded-lg"
                      : "text-ink-soft hover:text-ink hover:bg-paper-deep rounded-lg"
                  }`}
                >
                  My Events
                </Link>
                <Link
                  href="/organizer/staff"
                  className={`px-3.5 py-2 rounded-sm text-sm font-semibold transition-colors ${
                    isActive("/organizer/staff")
                      ? "bg-paper-alt text-ink border border-line"
                      : "text-ink-soft hover:text-ink hover:bg-paper-alt"
                  }`}
                >
                  Staff
                </Link>
                <Link
                  href="/organizer/payment-accounts"
                  className={`px-3.5 py-2 rounded-sm text-sm font-semibold transition-colors ${
                    isActive("/organizer/payment-accounts")
                      ? "bg-paper-alt text-ink border border-line"
                      : "text-ink-soft hover:text-ink hover:bg-paper-alt"
                  }`}
                >
                  Payouts
                </Link>
              </>
            )}

            {isSuperAdmin && (
              <Link
                href="/admin"
                className={`px-3.5 py-2 rounded-sm text-sm font-bold transition-colors ${
                  isActive("/admin")
                    ? "bg-plate text-amber border border-plate"
                    : "text-ink hover:text-plate hover:bg-amber/20"
                }`}
              >
                Super Admin
              </Link>
            )}

            {canScanTickets && (
              <Link
                href="/scanner"
                className={`px-3.5 py-2 rounded-sm text-sm font-semibold transition-colors ${
                  isActive("/scanner")
                    ? "bg-paper-alt text-ink border border-line"
                    : "text-ink-soft hover:text-ink hover:bg-paper-alt"
                }`}
              >
                QR Scanner
              </Link>
            )}
          </nav>
        </div>

        {/* Right Actions */}
        <div className="hidden md:flex items-center gap-3">
          {(!user || canManageEvents) && (
            <Link
              href="/organizer/events/new"
              className="btn-v2 btn-v2--primary btn-v2--sm text-xs uppercase tracking-wider"
            >
              <svg
                className="w-4 h-4"
                viewBox="0 0 20 20"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
              >
                <path d="M10 4v12M4 10h12" strokeLinecap="round" />
              </svg>
              Create Event
            </Link>
          )}

          {user ? (
            <div className="flex items-center gap-3 pl-2 border-l border-line">
              <Link
                href="/profile"
                className="flex items-center gap-2 text-sm text-ink-soft hover:text-ink"
              >
                <div className="w-8 h-8 rounded-full bg-paper-deep border border-line-strong flex items-center justify-center font-bold text-xs text-ink uppercase">
                  {user.firstName ? user.firstName.charAt(0) : "U"}
                </div>
                <span className="font-semibold text-xs text-ink max-w-[120px] truncate">
                  {user.firstName || user.email}
                </span>
              </Link>
              <button
                onClick={handleSignOut}
                className="px-2.5 py-1 text-xs text-ink-muted hover:text-critical font-medium transition-colors"
              >
                Sign out
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <Link
                href="/login"
                className="btn-v2 btn-v2--ghost btn-v2--sm"
              >
                Sign In
              </Link>
              <Link
                href="/register"
                className="btn-v2 btn-v2--ink btn-v2--sm"
              >
                Register
              </Link>
            </div>
          )}
        </div>

        {/* Mobile Hamburger Toggle */}
        <div className="md:hidden flex items-center gap-2">
          <button
            type="button"
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            className="relative w-11 h-11 rounded-full border border-line bg-paper-alt/60 text-ink hover:bg-paper-deep active:scale-95 transition-all flex items-center justify-center"
            aria-label="Toggle navigation menu"
            aria-expanded={mobileMenuOpen}
          >
            <span className="relative block w-5 h-3.5">
              <span
                className={`absolute right-0 h-[2px] rounded-full bg-current transition-all duration-300 ease-out ${
                  mobileMenuOpen ? "top-1/2 -translate-y-1/2 w-5 rotate-45" : "top-0 w-5"
                }`}
              />
              <span
                className={`absolute right-0 h-[2px] rounded-full bg-current transition-all duration-300 ease-out ${
                  mobileMenuOpen ? "top-1/2 -translate-y-1/2 w-5 -rotate-45" : "top-3 w-3"
                }`}
              />
            </span>
          </button>
        </div>
      </div>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="md:hidden border-t border-line bg-paper px-4 pt-3 pb-6 space-y-3">
          <nav className="flex flex-col space-y-1">
            {!isStaffScanner && (
              <Link
                href="/events"
                onClick={() => setMobileMenuOpen(false)}
                className={`px-3 py-2 rounded-sm text-sm font-semibold ${
                  isActive("/events") ? "bg-paper-alt text-ink border border-line" : "text-ink-soft"
                }`}
              >
                Explore Events
              </Link>
            )}
            {user ? (
              <>
                {!isStaffScanner && (
                  <Link
                    href="/bookings"
                    onClick={() => setMobileMenuOpen(false)}
                    className={`px-3 py-2 rounded-sm text-sm font-semibold ${
                      isActive("/bookings") || isActive("/tickets")
                        ? "bg-paper-alt text-ink border border-line"
                        : "text-ink-soft"
                    }`}
                  >
                    My Tickets
                  </Link>
                )}
                {canManageEvents && (
                  <>
                    <Link
                      href="/organizer/dashboard"
                      onClick={() => setMobileMenuOpen(false)}
                      className={`px-3 py-2 rounded-sm text-sm font-semibold ${
                        isActive("/organizer/dashboard") ? "bg-paper-alt text-ink border border-line" : "text-ink-soft"
                      }`}
                    >
                      Organizer Dashboard
                    </Link>
                    <Link
                      href="/organizer/events"
                      onClick={() => setMobileMenuOpen(false)}
                      className={`px-3 py-2 rounded-sm text-sm font-semibold ${
                        isActive("/organizer/events") ? "bg-paper-alt text-ink border border-line" : "text-ink-soft"
                      }`}
                    >
                      My Events
                    </Link>
                    <Link
                      href="/organizer/staff"
                      onClick={() => setMobileMenuOpen(false)}
                      className={`px-3 py-2 rounded-sm text-sm font-semibold ${
                        isActive("/organizer/staff") ? "bg-paper-alt text-ink border border-line" : "text-ink-soft"
                      }`}
                    >
                      Team & Staff
                    </Link>
                    <Link
                      href="/organizer/payment-accounts"
                      onClick={() => setMobileMenuOpen(false)}
                      className={`px-3 py-2 rounded-sm text-sm font-semibold ${
                        isActive("/organizer/payment-accounts") ? "bg-paper-alt text-ink border border-line" : "text-ink-soft"
                      }`}
                    >
                      Payment Accounts
                    </Link>
                  </>
                )}
                {isSuperAdmin && (
                  <Link
                    href="/admin"
                    onClick={() => setMobileMenuOpen(false)}
                    className={`px-3 py-2 rounded-sm text-sm font-bold ${
                      isActive("/admin") ? "bg-plate text-amber" : "text-ink"
                    }`}
                  >
                    Super Admin Console
                  </Link>
                )}
                {canScanTickets && (
                  <Link
                    href="/scanner"
                    onClick={() => setMobileMenuOpen(false)}
                    className={`px-3 py-2 rounded-sm text-sm font-semibold ${
                      isActive("/scanner") ? "bg-paper-alt text-ink border border-line" : "text-ink-soft"
                    }`}
                  >
                    QR Ticket Scanner
                  </Link>
                )}
                <Link
                  href="/profile"
                  onClick={() => setMobileMenuOpen(false)}
                  className="px-3 py-2 rounded-sm text-sm font-semibold text-ink-soft"
                >
                  My Account ({user.email})
                </Link>
                <button
                  onClick={() => {
                    setMobileMenuOpen(false);
                    handleSignOut();
                  }}
                  className="text-left px-3 py-2 text-sm text-critical font-semibold"
                >
                  Sign Out
                </button>
              </>
            ) : (
              <div className="pt-2 border-t border-line flex flex-col gap-2">
                <Link
                  href="/login"
                  onClick={() => setMobileMenuOpen(false)}
                  className="btn-v2 btn-v2--outline w-full text-center"
                >
                  Sign In
                </Link>
                <Link
                  href="/register"
                  onClick={() => setMobileMenuOpen(false)}
                  className="btn-v2 btn-v2--ink w-full text-center"
                >
                  Create Account
                </Link>
              </div>
            )}
          </nav>
        </div>
      )}
    </header>
  );
}
