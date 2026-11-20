"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Navbar } from "@/components/navigation/navbar";
import { useAuthSession } from "@/lib/auth/use-auth-session";

interface AdminShellProps {
  title: string;
  description?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
}

const ADMIN_NAV_ITEMS = [
  { href: "/admin", label: "Overview", exact: true },
  { href: "/admin/organizers", label: "Organizers", exact: false },
  { href: "/admin/staff", label: "Staff & Scanners", exact: false },
  { href: "/admin/payment-accounts", label: "Payment Accounts", exact: false },
  { href: "/admin/analytics", label: "Analytics", exact: false },
  { href: "/admin/bookings", label: "Booking Review", exact: false },
  { href: "/admin/financials", label: "Financials & Refunds", exact: false },
  { href: "/admin/settings", label: "Commission Settings", exact: false },
];

export function formatNgn(amount: number): string {
  return new Intl.NumberFormat("en-NG", {
    style: "currency",
    currency: "NGN",
    maximumFractionDigits: 2,
  }).format(amount);
}

export function AdminShell({
  title,
  description,
  actions,
  children,
}: AdminShellProps) {
  const pathname = usePathname();
  const { user, loading } = useAuthSession();

  const isNavActive = (href: string, exact: boolean) => {
    if (exact) return pathname === href;
    return pathname.startsWith(href);
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-paper text-ink-soft flex flex-col">
        <Navbar />
        <main className="flex-1 v2-container py-12">
          <div className="card-v2 p-8 bg-paper animate-pulse space-y-4">
            <div className="h-6 w-56 bg-paper-deep rounded-sm" />
            <div className="h-4 w-96 bg-paper-deep rounded-sm" />
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-4">
              <div className="h-24 bg-paper-deep rounded-sm" />
              <div className="h-24 bg-paper-deep rounded-sm" />
              <div className="h-24 bg-paper-deep rounded-sm" />
            </div>
          </div>
        </main>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen bg-paper text-ink-soft flex flex-col">
        <Navbar />
        <main className="flex-1 v2-container py-16">
          <div className="max-w-lg mx-auto card-v2 p-8 bg-paper text-center space-y-4">
            <span className="badge-v2 badge-v2--notice">
              Authentication Required
            </span>
            <h1 className="font-display text-2xl font-bold text-ink">
              Sign in to access Super Admin
            </h1>
            <p className="text-sm text-ink-muted">
              Only authorized Super Administrator accounts may access platform
              governance, organizer operations, and analytics.
            </p>
            <Link
              href={`/login?redirect=${encodeURIComponent(pathname || "/admin")}`}
              className="btn-v2 btn-v2--primary inline-flex"
            >
              Sign In
            </Link>
          </div>
        </main>
      </div>
    );
  }

  if (user.role !== "SUPER_ADMIN") {
    return (
      <div className="min-h-screen bg-paper text-ink-soft flex flex-col">
        <Navbar />
        <main className="flex-1 v2-container py-16">
          <div className="max-w-lg mx-auto card-v2 p-8 bg-paper text-center space-y-4 border-critical/40">
            <span className="badge-v2 badge-v2--critical">
              403 Forbidden — SUPER_ADMIN Required
            </span>
            <h1 className="font-display text-2xl font-bold text-ink">
              Access Denied
            </h1>
            <p className="text-sm text-ink-muted">
              Your account ({user.email}, role: {user.role}) is not authorized
              to access the Super Admin portal.
            </p>
            <div className="flex justify-center gap-3 pt-2">
              <Link href="/events" className="btn-v2 btn-v2--outline btn-v2--sm">
                Browse Events
              </Link>
              <Link href="/profile" className="btn-v2 btn-v2--ink btn-v2--sm">
                My Account
              </Link>
            </div>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-paper text-ink-soft flex flex-col">
      <Navbar />

      <div className="flex-1 v2-container py-6 sm:py-8 lg:py-10">
        <div className="flex flex-col lg:flex-row gap-6 lg:gap-8">
          {/* Administrative Sidebar (Desktop) & Tab Strip (Mobile/Tablet) */}
          <aside className="lg:w-64 shrink-0">
            <div className="plate rounded-sm p-4 space-y-4">
              <div className="border-b border-white/10 pb-3">
                <span className="inline-block text-[11px] font-bold uppercase tracking-widest text-amber">
                  Super Admin
                </span>
                <p className="text-sm font-semibold text-white truncate mt-0.5">
                  {user.firstName || user.email}
                </p>
                <p className="text-xs text-plate-soft truncate">{user.email}</p>
              </div>

              <nav
                aria-label="Super Admin Navigation"
                className="flex lg:flex-col gap-1.5 overflow-x-auto pb-1 lg:pb-0"
              >
                {ADMIN_NAV_ITEMS.map((item) => {
                  const active = isNavActive(item.href, item.exact);
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      className={`whitespace-nowrap px-3 py-2 rounded-sm text-xs sm:text-sm font-semibold transition-colors ${
                        active
                          ? "bg-amber text-plate"
                          : "text-plate-soft hover:text-white hover:bg-white/10"
                      }`}
                    >
                      {item.label}
                    </Link>
                  );
                })}
              </nav>
            </div>
          </aside>

          {/* Main Admin Workspace */}
          <main className="flex-1 min-w-0 space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-line">
              <div>
                <h1 className="font-display text-2xl sm:text-3xl font-bold text-ink">
                  {title}
                </h1>
                {description && (
                  <p className="text-sm text-ink-muted mt-1">{description}</p>
                )}
              </div>
              {actions && (
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {actions}
                </div>
              )}
            </div>

            {children}
          </main>
        </div>
      </div>
    </div>
  );
}
