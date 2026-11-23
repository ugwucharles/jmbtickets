"use client";

import Link from "next/link";
import Image from "next/image";
import {
  canUserAccessScanner,
  canUserAccessSuperAdmin,
  canUserManageEvents,
  signOutClient,
  useAuthSession,
} from "@/lib/auth/use-auth-session";

export function Footer() {
  const currentYear = new Date().getFullYear();
  const { user, loading } = useAuthSession();

  const canManageEvents = canUserManageEvents(user?.role);
  const canScanTickets = canUserAccessScanner(user?.role);
  const isSuperAdmin = canUserAccessSuperAdmin(user?.role);
  const isStaffScanner = user?.role === "STAFF_SCANNER";

  return (
    <footer id="contact" className="plate mt-auto border-t border-white/10">
      <div className="v2-container py-12 lg:py-16">
        <div className="grid gap-10 md:grid-cols-12">
          {/* Brand Column */}
          <div className="md:col-span-5 space-y-4">
            <Link href="/" className="inline-block">
              <Image
                src="/brand/logo.png"
                alt="JMBTicket"
                width={145}
                height={32}
                className="h-8 w-auto"
                priority
              />
            </Link>
            <p className="text-sm leading-relaxed text-plate-soft max-w-sm">
              Discover concerts, parties, conferences and live events. Buy
              tickets securely in minutes, or organize your own events with
              real-time check-ins and instant analytics.
            </p>
          </div>

          {/* Quick Links */}
          <div className="md:col-span-3 space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-white">
              Platform
            </h3>
            <ul className="space-y-2 text-sm">
              {!isStaffScanner && (
                <li>
                  <Link
                    href="/events"
                    className="text-plate-soft hover:text-white transition-colors"
                  >
                    Explore Events
                  </Link>
                </li>
              )}
              {(!user || canManageEvents) && (
                <>
                  <li>
                    <Link
                      href="/organizer/dashboard"
                      className="text-plate-soft hover:text-white transition-colors"
                    >
                      Organizer Dashboard
                    </Link>
                  </li>
                  <li>
                    <Link
                      href="/organizer/events/new"
                      className="text-plate-soft hover:text-white transition-colors"
                    >
                      Create An Event
                    </Link>
                  </li>
                </>
              )}
              {canManageEvents && (
                <>
                  <li>
                    <Link
                      href="/organizer/staff"
                      className="text-plate-soft hover:text-white transition-colors"
                    >
                      Organizer Staff
                    </Link>
                  </li>
                  <li>
                    <Link
                      href="/organizer/payment-accounts"
                      className="text-plate-soft hover:text-white transition-colors"
                    >
                      Payment Accounts
                    </Link>
                  </li>
                </>
              )}
              {isSuperAdmin && (
                <li>
                  <Link
                    href="/admin"
                    className="text-amber hover:text-white transition-colors font-semibold"
                  >
                    Super Admin Console
                  </Link>
                </li>
              )}
              {canScanTickets && (
                <li>
                  <Link
                    href="/scanner"
                    className="text-plate-soft hover:text-amber transition-colors"
                  >
                    QR Ticket Scanner
                  </Link>
                </li>
              )}
            </ul>
          </div>

          {/* Account / Support */}
          <div className="md:col-span-4 space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-white">
              Account & Support
            </h3>
            <ul className="space-y-2 text-sm">
              {!loading && !user && (
                <>
                  <li>
                    <Link
                      href="/login"
                      className="text-plate-soft hover:text-white transition-colors"
                    >
                      Sign In
                    </Link>
                  </li>
                  <li>
                    <Link
                      href="/register"
                      className="text-plate-soft hover:text-white transition-colors"
                    >
                      Register Account
                    </Link>
                  </li>
                </>
              )}

              {!loading && user && (
                <>
                  <li>
                    <Link
                      href="/profile"
                      className="text-plate-soft hover:text-white transition-colors"
                    >
                      My Account ({user.email})
                    </Link>
                  </li>
                  {!isStaffScanner && (
                    <li>
                      <Link
                        href="/bookings"
                        className="text-plate-soft hover:text-white transition-colors"
                      >
                        My Tickets
                      </Link>
                    </li>
                  )}
                  <li>
                    <button
                      type="button"
                      onClick={() => void signOutClient()}
                      className="text-plate-soft hover:text-amber transition-colors text-left font-medium"
                    >
                      Sign Out
                    </button>
                  </li>
                </>
              )}

              <li>
                <a
                  href="mailto:support@jmbtickets.com"
                  className="text-plate-soft hover:text-amber transition-colors flex items-center gap-2"
                >
                  <span>support@jmbtickets.com</span>
                </a>
              </li>
            </ul>
          </div>
        </div>

        {/* Bottom Bar */}
        <div className="mt-12 pt-8 border-t border-white/10 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-plate-soft">
          <p>© {currentYear} JMBTicket. All rights reserved.</p>
          <div className="flex items-center gap-6">
            <Link href="/events" className="hover:text-white transition-colors">
              Terms & Conditions
            </Link>
            <Link href="/events" className="hover:text-white transition-colors">
              Privacy Policy
            </Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
