"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { signOutClient, useAuthSession } from "@/lib/auth/use-auth-session";
import {
  LegacyDashboardShell,
  SidebarNavSection,
} from "@/components/dashboard/legacy-dashboard-shell";

interface AdminShellProps {
  title: string;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  children: React.ReactNode;
}

export function formatNgn(amount: number): string {
  return new Intl.NumberFormat("en-NG", {
    style: "currency",
    currency: "NGN",
    maximumFractionDigits: 2,
  }).format(amount);
}

const ADMIN_NAV_SECTIONS: SidebarNavSection[] = [
  {
    // Legacy v2 Admin sidebar uses a flat top-level list with collapsible submenus (no category headings)
    id: "admin-primary",
    items: [
      {
        type: "link",
        id: "admin-dashboard",
        label: "Dashboard",
        href: "/admin",
        isActive: (pathname) => pathname === "/admin",
        icon: (
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.9}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 3a9 9 0 109 9h-9V3z" />
            <path strokeLinecap="round" strokeLinejoin="round" d="M20.488 9H15V3.512A9.025 9.025 0 0120.488 9z" />
          </svg>
        ),
      },
      {
        type: "group",
        id: "admin-event-management",
        label: "Event Management",
        icon: (
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.9}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
          </svg>
        ),
        children: [
          {
            id: "admin-events-add",
            label: "Add Event",
            href: "/admin/events/new",
            isActive: (pathname) => pathname === "/admin/events/new",
          },
          {
            id: "admin-events-all",
            label: "All Events",
            href: "/admin/events",
            isActive: (pathname, sp) =>
              (pathname === "/admin/events" && !sp.get("event_type")) ||
              (pathname.startsWith("/admin/events/") &&
                pathname !== "/admin/events/new"),
          },
          {
            id: "admin-events-venue",
            label: "Venue Events",
            href: "/admin/events?event_type=venue",
            isActive: (pathname, sp) =>
              pathname === "/admin/events" &&
              (sp.get("event_type") || "").toLowerCase() === "venue",
          },
          {
            id: "admin-events-online",
            label: "Online Events",
            href: "/admin/events?event_type=online",
            isActive: (pathname, sp) =>
              pathname === "/admin/events" &&
              (sp.get("event_type") || "").toLowerCase() === "online",
          },
          {
            id: "admin-events-categories",
            label: "Event Categories",
            href: "/admin/categories",
            isActive: (pathname) => pathname === "/admin/categories",
          },
        ],
      },
      {
        type: "group",
        id: "admin-event-bookings",
        label: "Event Bookings",
        icon: (
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.9}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" />
          </svg>
        ),
        children: [
          {
            id: "admin-bookings-all",
            label: "All Bookings",
            href: "/admin/bookings",
            isActive: (pathname, sp) =>
              pathname === "/admin/bookings" && !sp.get("status"),
          },
          {
            id: "admin-bookings-completed",
            label: "Completed Bookings",
            href: "/admin/bookings?status=CONFIRMED",
            isActive: (pathname, sp) => {
              const s = (sp.get("status") || "").toUpperCase();
              return (
                pathname === "/admin/bookings" &&
                (s === "CONFIRMED" || s === "COMPLETED")
              );
            },
          },
          {
            id: "admin-bookings-pending",
            label: "Pending Bookings",
            href: "/admin/bookings?status=PENDING",
            isActive: (pathname, sp) =>
              pathname === "/admin/bookings" &&
              (sp.get("status") || "").toUpperCase() === "PENDING",
          },
          {
            id: "admin-bookings-rejected",
            label: "Rejected Bookings",
            href: "/admin/bookings?status=REJECTED",
            isActive: (pathname, sp) => {
              const s = (sp.get("status") || "").toUpperCase();
              return (
                pathname === "/admin/bookings" &&
                ["REJECTED", "CANCELLED", "EXPIRED", "REFUNDED"].includes(s)
              );
            },
          },
          {
            id: "admin-bookings-report",
            label: "Report",
            href: "/admin/analytics",
            isActive: (pathname) => pathname.startsWith("/admin/analytics"),
          },
        ],
      },
      {
        type: "link",
        id: "admin-payment-methods",
        label: "Payment Methods",
        href: "/admin/payment-accounts",
        isActive: (pathname) => pathname.startsWith("/admin/payment-accounts"),
        icon: (
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.9}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z" />
          </svg>
        ),
      },
      {
        type: "link",
        id: "admin-transactions",
        label: "Transactions",
        href: "/admin/financials?tab=payments",
        isActive: (pathname) => pathname.startsWith("/admin/financials"),
        icon: (
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.9}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M7 16V4m0 0L3 8m4-4l4 4m6 0v12m0 0l4-4m-4 4l-4-4" />
          </svg>
        ),
      },
      {
        type: "group",
        id: "admin-organizers-management",
        label: "Organizers Management",
        icon: (
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.9}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4" />
          </svg>
        ),
        children: [
          {
            id: "admin-organizers-registered",
            label: "Registered Organizers",
            href: "/admin/organizers",
            isActive: (pathname, sp) =>
              (pathname === "/admin/organizers" && sp.get("create") !== "1") ||
              pathname.startsWith("/admin/organizers/"),
          },
          {
            id: "admin-organizers-add",
            label: "Add Organizer",
            href: "/admin/organizers?create=1",
            isActive: (pathname, sp) =>
              pathname === "/admin/organizers" && sp.get("create") === "1",
          },
        ],
      },
      {
        type: "link",
        id: "admin-customers",
        label: "Customers",
        href: "/admin/customers",
        isActive: (pathname) => pathname.startsWith("/admin/customers"),
        icon: (
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.9}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a4 4 0 11-8 0 4 4 0 018 0z" />
          </svg>
        ),
      },
      {
        type: "group",
        id: "admin-tags-management",
        label: "Tags Management",
        icon: (
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.9}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M7 7h.01M7 3h5c.512 0 1.024.195 1.414.586l7 7a2 2 0 010 2.828l-7 7a2 2 0 01-2.828 0l-7-7A1.994 1.994 0 013 12V7a4 4 0 014-4z" />
          </svg>
        ),
        children: [
          {
            id: "admin-tags-list",
            label: "All Tags",
            href: "/admin/tags",
            isActive: (pathname) => pathname === "/admin/tags",
          },
          {
            id: "admin-tag-orders",
            label: "Tag Orders",
            href: "/admin/tag-orders",
            isActive: (pathname) => pathname.startsWith("/admin/tag-orders"),
          },
        ],
      },
      {
        type: "link",
        id: "admin-pwa-scanner",
        label: "Pwa Scanner",
        href: "/scanner",
        isActive: (pathname) => pathname.startsWith("/scanner"),
        icon: (
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.9}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v1m6 11h2m-6 0h-2v4m0-11v3m0 0h.01M12 12h4.01M16 20h4M4 12h4m12 0h.01M5 8h2a1 1 0 001-1V5a1 1 0 00-1-1H5a1 1 0 00-1 1v2a1 1 0 001 1zm12 0h2a1 1 0 001-1V5a1 1 0 00-1-1h-2a1 1 0 00-1 1v2a1 1 0 001 1zM5 20h2a1 1 0 001-1v-2a1 1 0 00-1-1H5a1 1 0 00-1 1v2a1 1 0 001 1z" />
          </svg>
        ),
      },
      {
        type: "link",
        id: "admin-staff-scanners",
        label: "Staff & Scanners",
        href: "/admin/staff",
        isActive: (pathname) => pathname.startsWith("/admin/staff"),
        icon: (
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.9}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z" />
          </svg>
        ),
      },
      {
        type: "link",
        id: "admin-mail-broadcast",
        label: "Mail Broadcast",
        href: "/admin/mail",
        isActive: (pathname) => pathname.startsWith("/admin/mail"),
        icon: (
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.9}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
          </svg>
        ),
      },
    ],
  },
];

export function AdminShell({
  title,
  description,
  actions,
  children,
}: AdminShellProps) {
  const pathname = usePathname();
  const { user, loading } = useAuthSession();

  const handleSignOut = () => {
    void signOutClient();
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-paper text-ink-soft flex items-center justify-center p-6">
        <div className="card-v2 p-8 bg-paper animate-pulse h-48 w-full max-w-md" />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen bg-paper text-ink-soft flex items-center justify-center p-6">
        <div className="max-w-md w-full card-v2 p-8 bg-paper text-center space-y-4">
          <span className="badge-v2 badge-v2--notice">Authentication Required</span>
          <h1 className="font-display text-2xl font-bold text-ink">
            Sign in to access Super Admin
          </h1>
          <p className="text-sm text-ink-muted">
            Only authorized Super Administrator accounts may access platform governance, organizer operations, and analytics.
          </p>
          <div className="pt-2 flex justify-center gap-3">
            <Link
              href={`/login?redirect=${encodeURIComponent(pathname || "/admin")}`}
              className="btn-v2 btn-v2--primary"
            >
              Sign In
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (user.role !== "SUPER_ADMIN") {
    return (
      <div className="min-h-screen bg-paper text-ink-soft flex items-center justify-center p-6">
        <div className="max-w-md w-full card-v2 p-8 bg-paper text-center space-y-4 border-critical/40">
          <span className="badge-v2 badge-v2--critical">
            403 Forbidden — SUPER_ADMIN Required
          </span>
          <h1 className="font-display text-2xl font-bold text-ink">
            Access Denied
          </h1>
          <p className="text-sm text-ink-muted">
            Your account ({user.email}, role: {user.role}) is not authorized to access the Super Admin portal.
          </p>
          <div className="pt-2 flex justify-center gap-3">
            <Link href="/" className="btn-v2 btn-v2--outline btn-v2--sm">
              Back to Home
            </Link>
            <Link href="/profile" className="btn-v2 btn-v2--primary btn-v2--sm">
              My Profile
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const displayName = user.firstName
    ? `${user.firstName} ${user.lastName || ""}`.trim()
    : user.email;
  const initial = (user.firstName || user.email || "A").charAt(0).toUpperCase();

  return (
    <LegacyDashboardShell
      ariaLabel="Admin navigation"
      title={title}
      description={description}
      actions={actions}
      identity={{
        displayName,
        roleLabel: "Super Admin",
        email: user.email,
        initial,
        defaultExpanded: false,
        collapsibleLinks: [
          { id: "profile-edit", label: "Edit Profile", href: "/admin/profile" },
          {
            id: "profile-password",
            label: "Change Password",
            href: "/admin/change-password",
          },
          {
            id: "profile-logout",
            label: "Logout",
            onClick: handleSignOut,
            tone: "danger",
          },
        ],
      }}
      sections={ADMIN_NAV_SECTIONS}
      accountDropdownLinks={[
        { id: "dd-dashboard", label: "Dashboard", href: "/admin" },
        { id: "dd-profile", label: "Edit Profile", href: "/admin/profile" },
        {
          id: "dd-password",
          label: "Change Password",
          href: "/admin/change-password",
        },
        {
          id: "dd-logout",
          label: "Logout",
          onClick: handleSignOut,
          dividerBefore: true,
          tone: "danger",
        },
      ]}
    >
      {children}
    </LegacyDashboardShell>
  );
}
