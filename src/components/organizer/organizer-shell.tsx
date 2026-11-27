"use client";

import { useMemo } from "react";
import Link from "next/link";
import {
  canUserManageEvents,
  signOutClient,
  useAuthSession,
} from "@/lib/auth/use-auth-session";
import {
  LegacyDashboardShell,
  SidebarNavSection,
} from "@/components/dashboard/legacy-dashboard-shell";

interface OrganizerShellProps {
  title: string;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  children: React.ReactNode;
}

export function OrganizerShell({
  title,
  description,
  actions,
  children,
}: OrganizerShellProps) {
  const { user, loading } = useAuthSession();
  const canManage = canUserManageEvents(user?.role);

  const handleSignOut = () => {
    void signOutClient();
  };

  // Legacy v2 Organizer sidebar structure: Overview, Events, Money, Account
  const sections: SidebarNavSection[] = useMemo(
    () => [
      {
        id: "org-overview",
        label: "Overview",
        items: [
          {
            type: "link",
            id: "org-dashboard",
            label: "Dashboard",
            href: "/organizer/dashboard",
            isActive: (pathname) => pathname === "/organizer/dashboard",
            icon: (
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.9}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 8v4l3 2m6-2a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
            ),
          },
        ],
      },
      {
        id: "org-events",
        label: "Events",
        items: [
          {
            type: "group",
            id: "org-event-management",
            label: "Event Management",
            icon: (
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.9}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
              </svg>
            ),
            children: [
              {
                id: "org-events-add",
                label: "Add Event",
                href: "/organizer/events/new",
                isActive: (pathname) => pathname === "/organizer/events/new",
              },
              {
                id: "org-events-all",
                label: "All Events",
                href: "/organizer/events",
                isActive: (pathname, sp) =>
                  (pathname === "/organizer/events" && !sp.get("event_type")) ||
                  (pathname.startsWith("/organizer/events/") &&
                    pathname !== "/organizer/events/new"),
              },
              {
                id: "org-events-venue",
                label: "Venue Events",
                href: "/organizer/events?event_type=venue",
                isActive: (pathname, sp) =>
                  pathname === "/organizer/events" &&
                  (sp.get("event_type") || "").toLowerCase() === "venue",
              },
              {
                id: "org-events-online",
                label: "Online Events",
                href: "/organizer/events?event_type=online",
                isActive: (pathname, sp) =>
                  pathname === "/organizer/events" &&
                  (sp.get("event_type") || "").toLowerCase() === "online",
              },
            ],
          },
          {
            type: "group",
            id: "org-event-bookings",
            label: "Event Bookings",
            icon: (
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.9}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" />
              </svg>
            ),
            children: [
              {
                id: "org-bookings-all",
                label: "All Bookings",
                href: "/organizer/bookings",
                isActive: (pathname, sp) =>
                  pathname === "/organizer/bookings" && !sp.get("status"),
              },
              {
                id: "org-bookings-completed",
                label: "Completed Bookings",
                href: "/organizer/bookings?status=CONFIRMED",
                isActive: (pathname, sp) => {
                  const s = (sp.get("status") || "").toUpperCase();
                  return (
                    pathname === "/organizer/bookings" &&
                    (s === "CONFIRMED" || s === "COMPLETED")
                  );
                },
              },
              {
                id: "org-bookings-pending",
                label: "Pending Bookings",
                href: "/organizer/bookings?status=PENDING",
                isActive: (pathname, sp) =>
                  pathname === "/organizer/bookings" &&
                  (sp.get("status") || "").toUpperCase() === "PENDING",
              },
              {
                id: "org-bookings-rejected",
                label: "Rejected Bookings",
                href: "/organizer/bookings?status=REJECTED",
                isActive: (pathname, sp) => {
                  const s = (sp.get("status") || "").toUpperCase();
                  return (
                    pathname === "/organizer/bookings" &&
                    ["REJECTED", "CANCELLED", "EXPIRED", "REFUNDED"].includes(s)
                  );
                },
              },
            ],
          },
          {
            type: "link",
            id: "org-pwa-scanner",
            label: "Pwa Scanner",
            href: "/scanner",
            isActive: (pathname) => pathname.startsWith("/scanner"),
            icon: (
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.9}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v1m6 11h2m-6 0h-2v4m0-11v3m0 0h.01M12 12h4.01M16 20h4M4 12h4m12 0h.01M5 8h2a1 1 0 001-1V5a1 1 0 00-1-1H5a1 1 0 00-1 1v2a1 1 0 001 1zm12 0h2a1 1 0 001-1V5a1 1 0 00-1-1h-2a1 1 0 00-1 1v2a1 1 0 001 1zM5 20h2a1 1 0 001-1v-2a1 1 0 00-1-1H5a1 1 0 00-1 1v2a1 1 0 001 1z" />
              </svg>
            ),
          },
        ],
      },
      {
        id: "org-money",
        label: "Money",
        items: [
          {
            type: "link",
            id: "org-paystack-subaccounts",
            label: "Paystack Subaccounts",
            href: "/organizer/payment-accounts",
            isActive: (pathname) =>
              pathname.startsWith("/organizer/payment-accounts"),
            icon: (
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.9}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z" />
              </svg>
            ),
          },
          {
            type: "link",
            id: "org-transactions",
            label: "Transactions",
            href: "/organizer/financials",
            isActive: (pathname) =>
              pathname.startsWith("/organizer/financials"),
            icon: (
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.9}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M7 16V4m0 0L3 8m4-4l4 4m6 0v12m0 0l4-4m-4 4l-4-4" />
              </svg>
            ),
          },
        ],
      },
      {
        id: "org-account",
        label: "Account",
        items: [
          {
            type: "link",
            id: "org-team-staff",
            label: "Team & Gate Staff",
            href: "/organizer/staff",
            isActive: (pathname) => pathname.startsWith("/organizer/staff"),
            icon: (
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.9}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z" />
              </svg>
            ),
          },
          {
            type: "link",
            id: "org-edit-profile",
            label: "Edit Profile",
            href: "/organizer/profile",
            isActive: (pathname) => pathname === "/organizer/profile",
            icon: (
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.9}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
              </svg>
            ),
          },
          {
            type: "link",
            id: "org-change-password",
            label: "Change Password",
            href: "/organizer/change-password",
            isActive: (pathname) => pathname === "/organizer/change-password",
            icon: (
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.9}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 7a2 2 0 012 2m4 0a6 6 0 01-7.743 5.743L11 17H9v2H7v2H4a1 1 0 01-1-1v-2.586a1 1 0 01.293-.707l5.964-5.964A6 6 0 1121 9z" />
              </svg>
            ),
          },
          {
            type: "action",
            id: "org-logout",
            label: "Logout",
            onClick: handleSignOut,
            tone: "danger",
            icon: (
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.9}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
              </svg>
            ),
          },
        ],
      },
    ],
    []
  );

  if (loading) {
    return (
      <div className="min-h-screen bg-paper text-ink-soft flex items-center justify-center p-6">
        <div className="card-v2 p-8 bg-paper animate-pulse h-48 w-full max-w-md" />
      </div>
    );
  }

  if (!user || !canManage) {
    return (
      <div className="min-h-screen bg-paper text-ink-soft flex items-center justify-center p-6">
        <div className="max-w-md w-full card-v2 p-8 bg-paper text-center space-y-4 border-critical/40">
          <span className="badge-v2 badge-v2--critical">403 Access Denied</span>
          <h1 className="font-display text-2xl font-bold text-ink">
            Organizer Access Required
          </h1>
          <p className="text-sm text-ink-muted">
            The organizer panel is available only to verified event hosts and authorized platform administrators.
          </p>
          <div className="pt-2 flex justify-center gap-3">
            <Link
              href="/login?redirect=/organizer/dashboard"
              className="btn-v2 btn-v2--primary btn-v2--sm"
            >
              Sign In
            </Link>
            <Link href="/" className="btn-v2 btn-v2--outline btn-v2--sm">
              Back to Home
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const displayName =
    user.organizerProfile?.organizationName ||
    (user.firstName ? `${user.firstName} ${user.lastName || ""}`.trim() : user.email);
  const initial = (displayName || "O").charAt(0).toUpperCase();

  return (
    <LegacyDashboardShell
      ariaLabel="Organizer navigation"
      title={title}
      description={description}
      actions={actions}
      identity={{
        displayName,
        roleLabel: "Organizer",
        email: user.email,
        initial,
        avatarUrl: user.organizerProfile?.logoUrl ?? null,
      }}
      sections={sections}
      topbarAction={{
        label: "Add Event",
        href: "/organizer/events/new",
      }}
      accountDropdownLinks={[
        { id: "dd-dashboard", label: "Dashboard", href: "/organizer/dashboard" },
        { id: "dd-profile", label: "Edit Profile", href: "/organizer/profile" },
        {
          id: "dd-password",
          label: "Change Password",
          href: "/organizer/change-password",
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
