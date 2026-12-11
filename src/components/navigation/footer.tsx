"use client";

import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import {
  canUserAccessScanner,
  canUserAccessSuperAdmin,
  canUserManageEvents,
  signOutClient,
  useAuthSession,
} from "@/lib/auth/use-auth-session";

export function Footer() {
  const pathname = usePathname();
  const currentYear = new Date().getFullYear();
  const { user, loading } = useAuthSession();

  if (pathname === "/scanner" || pathname.startsWith("/scanner/")) {
    return null;
  }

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
                <>
                  <li>
                    <Link
                      href="/events"
                      className="text-plate-soft hover:text-white transition-colors"
                    >
                      Explore Events
                    </Link>
                  </li>
                  <li>
                    <Link
                      href="/organizer-guide"
                      className="text-plate-soft hover:text-white transition-colors"
                    >
                      Organizer Guide
                    </Link>
                  </li>
                  <li>
                    <Link
                      href="/#pricing"
                      className="text-plate-soft hover:text-white transition-colors"
                    >
                      Pricing
                    </Link>
                  </li>
                </>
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
              <li>
                <a
                  href="https://wa.me/2349095060137"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-plate-soft hover:text-amber transition-colors flex items-center gap-2"
                >
                  <svg
                    className="w-4 h-4 shrink-0 text-amber"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                    aria-hidden="true"
                  >
                    <path d="M20.52 3.48A11.86 11.86 0 0012.06 0C5.47 0 .11 5.36.11 11.95c0 2.11.55 4.17 1.6 5.99L0 24l6.23-1.63a11.9 11.9 0 005.83 1.49h.01c6.59 0 11.95-5.36 11.95-11.95 0-3.19-1.24-6.19-3.5-8.43zm-8.46 18.36h-.01a9.9 9.9 0 01-5.05-1.38l-.36-.22-3.7.97.99-3.61-.24-.37a9.89 9.89 0 01-1.52-5.28c0-5.48 4.46-9.93 9.94-9.93 2.65 0 5.15 1.03 7.02 2.91a9.87 9.87 0 012.91 7.03c0 5.48-4.46 9.93-9.98 9.93zm5.45-7.44c-.3-.15-1.77-.87-2.04-.97-.27-.1-.47-.15-.67.15-.2.3-.77.97-.94 1.17-.17.2-.35.22-.65.07-.3-.15-1.26-.46-2.4-1.48-.89-.79-1.49-1.77-1.66-2.07-.17-.3-.02-.46.13-.61.13-.13.3-.35.45-.52.15-.17.2-.3.3-.5.1-.2.05-.37-.02-.52-.08-.15-.67-1.62-.92-2.22-.24-.58-.49-.5-.67-.51h-.57c-.2 0-.52.07-.79.37-.27.3-1.04 1.02-1.04 2.48s1.07 2.88 1.22 3.08c.15.2 2.1 3.21 5.09 4.5.71.31 1.27.49 1.7.63.71.23 1.36.2 1.87.12.57-.09 1.77-.72 2.02-1.42.25-.7.25-1.3.17-1.42-.07-.12-.27-.2-.57-.35z" />
                  </svg>
                  <span>WhatsApp: +234 909 506 0137</span>
                </a>
              </li>
            </ul>
          </div>
        </div>

        {/* Bottom Bar */}
        <div className="mt-12 pt-8 border-t border-white/10 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-plate-soft">
          <p>© {currentYear} JMBTicket. All rights reserved.</p>
          <div className="flex items-center gap-6">
            <Link
              href="/terms-and-conditions"
              className="hover:text-white transition-colors"
            >
              Terms & Conditions
            </Link>
            <Link
              href="/privacy-policy"
              className="hover:text-white transition-colors"
            >
              Privacy Policy
            </Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
