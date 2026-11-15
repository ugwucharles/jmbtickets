"use client";

import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { useState, useEffect } from "react";

export function Navbar() {
  const pathname = usePathname();
  const [user, setUser] = useState<{
    firstName?: string;
    email?: string;
    role?: string;
  } | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    fetch("/api/auth/me")
      .then((res) => res.json())
      .then((data) => {
        if (data.success && data.data?.user) {
          setUser(data.data.user);
        }
      })
      .catch(() => {});
  }, []);

  const isActive = (path: string) => {
    if (path === "/" && pathname === "/") return true;
    if (path !== "/" && pathname.startsWith(path)) return true;
    return false;
  };

  const handleSignOut = async () => {
    try {
      await fetch("/api/auth/logout", { method: "POST" });
      window.location.href = "/login";
    } catch {
      window.location.href = "/login";
    }
  };

  return (
    <header className="sticky top-0 z-50 w-full border-b border-line bg-paper/95 backdrop-blur-md transition-colors">
      <div className="v2-container h-18 lg:h-20 flex items-center justify-between">
        {/* Brand Logo */}
        <div className="flex items-center gap-8">
          <Link href="/" className="inline-block relative z-10 py-1" aria-label="JMBTicket">
            <Image
              src="/brand/logo.png"
              alt="JMBTicket"
              width={145}
              height={32}
              className="h-8 lg:h-9 w-auto"
              priority
            />
          </Link>

          {/* Desktop Navigation Links */}
          <nav className="hidden md:flex items-center gap-1.5" aria-label="Main Navigation">
            <Link
              href="/events"
              className={`px-3.5 py-2 rounded-sm text-sm font-semibold transition-colors ${
                isActive("/events")
                  ? "bg-paper-alt text-ink border border-line"
                  : "text-ink-soft hover:text-ink hover:bg-paper-alt"
              }`}
            >
              Explore Events
            </Link>

            {user && (
              <>
                <Link
                  href="/organizer/dashboard"
                  className={`px-3.5 py-2 rounded-sm text-sm font-semibold transition-colors ${
                    isActive("/organizer/dashboard")
                      ? "bg-paper-alt text-ink border border-line"
                      : "text-ink-soft hover:text-ink hover:bg-paper-alt"
                  }`}
                >
                  Dashboard
                </Link>
                <Link
                  href="/organizer/events"
                  className={`px-3.5 py-2 rounded-sm text-sm font-semibold transition-colors ${
                    isActive("/organizer/events") && !pathname.endsWith("/new")
                      ? "bg-paper-alt text-ink border border-line"
                      : "text-ink-soft hover:text-ink hover:bg-paper-alt"
                  }`}
                >
                  My Events
                </Link>
              </>
            )}
          </nav>
        </div>

        {/* Right Actions */}
        <div className="hidden md:flex items-center gap-3">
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
          <Link
            href="/organizer/events/new"
            className="btn-v2 btn-v2--primary btn-v2--sm py-1.5 px-3 text-xs"
          >
            + Create
          </Link>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            className="p-2 rounded-sm text-ink-soft hover:text-ink hover:bg-paper-alt transition-colors"
            aria-label="Toggle navigation menu"
          >
            <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              {mobileMenuOpen ? (
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              ) : (
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
              )}
            </svg>
          </button>
        </div>
      </div>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="md:hidden border-t border-line bg-paper px-4 pt-3 pb-6 space-y-3">
          <nav className="flex flex-col space-y-1">
            <Link
              href="/events"
              onClick={() => setMobileMenuOpen(false)}
              className={`px-3 py-2 rounded-sm text-sm font-semibold ${
                isActive("/events") ? "bg-paper-alt text-ink border border-line" : "text-ink-soft"
              }`}
            >
              Explore Events
            </Link>
            {user ? (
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
