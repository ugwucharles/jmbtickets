"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { signOutClient, useAuthSession } from "@/lib/auth/use-auth-session";

interface AdminShellProps {
  title: string;
  description?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
}

interface NavItem {
  href: string;
  label: string;
  exact: boolean;
  icon: React.ReactNode;
}

interface NavGroup {
  label: string;
  items: NavItem[];
}

const ADMIN_NAV_GROUPS: NavGroup[] = [
  {
    label: "Platform Governance",
    items: [
      {
        href: "/admin",
        label: "Overview",
        exact: true,
        icon: (
          <svg className="w-4 h-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M11 3.055A9.001 9.001 0 1020.945 13H11V3.055z" />
            <path strokeLinecap="round" strokeLinejoin="round" d="M20.488 9H15V3.512A9.025 9.025 0 0120.488 9z" />
          </svg>
        ),
      },
      {
        href: "/admin/analytics",
        label: "Analytics & Metrics",
        exact: false,
        icon: (
          <svg className="w-4 h-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
          </svg>
        ),
      },
    ],
  },
  {
    label: "Event Operations",
    items: [
      {
        href: "/admin/events",
        label: "Manage Events",
        exact: false,
        icon: (
          <svg className="w-4 h-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
          </svg>
        ),
      },
      {
        href: "/admin/organizers",
        label: "Organizers & Hosts",
        exact: false,
        icon: (
          <svg className="w-4 h-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4" />
          </svg>
        ),
      },
      {
        href: "/admin/bookings",
        label: "Booking Review",
        exact: false,
        icon: (
          <svg className="w-4 h-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" />
          </svg>
        ),
      },
      {
        href: "/admin/staff",
        label: "Staff & Scanners",
        exact: false,
        icon: (
          <svg className="w-4 h-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z" />
          </svg>
        ),
      },
    ],
  },
  {
    label: "Finance & Settings",
    items: [
      {
        href: "/admin/financials",
        label: "Financials & Refunds",
        exact: false,
        icon: (
          <svg className="w-4 h-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
        ),
      },
      {
        href: "/admin/payment-accounts",
        label: "Payment Subaccounts",
        exact: false,
        icon: (
          <svg className="w-4 h-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z" />
          </svg>
        ),
      },
      {
        href: "/admin/settings",
        label: "Commission Settings",
        exact: false,
        icon: (
          <svg className="w-4 h-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
            <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
          </svg>
        ),
      },
    ],
  },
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
  const [searchQuery, setSearchQuery] = useState("");
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);

  // Close mobile drawer automatically on route navigation
  useEffect(() => {
    setMobileSidebarOpen(false);
  }, [pathname]);

  // Lock background page scroll while the mobile admin sidepanel is open
  useEffect(() => {
    if (!mobileSidebarOpen) return;
    const html = document.documentElement;
    const prevHtmlOverflow = html.style.overflow;
    const prevHtmlOverscroll = html.style.overscrollBehavior;

    html.style.overflow = "hidden";
    html.style.overscrollBehavior = "none";

    const blockTouchScroll = (e: TouchEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && target.closest("[data-sidebar-scroll]")) {
        return;
      }
      e.preventDefault();
    };
    document.addEventListener("touchmove", blockTouchScroll, { passive: false });

    return () => {
      html.style.overflow = prevHtmlOverflow;
      html.style.overscrollBehavior = prevHtmlOverscroll;
      document.removeEventListener("touchmove", blockTouchScroll);
    };
  }, [mobileSidebarOpen]);

  const isNavActive = (href: string, exact: boolean) => {
    if (exact) return pathname === href;
    return pathname.startsWith(href);
  };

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
          <span className="badge-v2 badge-v2--critical">403 Forbidden — SUPER_ADMIN Required</span>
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

  // Filter navigation items by live search query
  const filteredGroups = ADMIN_NAV_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter((item) =>
      item.label.toLowerCase().includes(searchQuery.toLowerCase().trim())
    ),
  })).filter((group) => group.items.length > 0);

  const SidebarContent = (
    <div className="flex flex-col h-full bg-plate border-r border-white/10 text-white">
      {/* 1. Brand Logo */}
      <div className="h-16 px-5 border-b border-white/10 flex items-center justify-between shrink-0">
        <Link href="/" className="flex items-center gap-2 group">
          <Image
            src="/brand/logo.png"
            alt="JMBTicket"
            width={130}
            height={28}
            className="h-7 w-auto"
            priority
          />
        </Link>
        <Link
          href="/"
          className="text-[11px] font-semibold text-white/60 hover:text-amber transition-colors flex items-center gap-1"
          title="Return to public site"
        >
          <span>Live Site</span>
          <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" />
          </svg>
        </Link>
      </div>

      {/* 2. Identity Block (Legacy Admin Info) */}
      <div className="p-4 border-b border-white/10 bg-white/5 flex items-center gap-3 shrink-0">
        <div className="w-10 h-10 rounded-full bg-amber text-plate font-extrabold flex items-center justify-center text-sm uppercase shrink-0">
          {user.firstName ? user.firstName.charAt(0) : "A"}
        </div>
        <div className="min-w-0 flex-1">
          <p className="font-display text-sm font-bold text-white truncate leading-tight">
            {user.firstName ? `${user.firstName} ${user.lastName || ""}` : user.email}
          </p>
          <div className="mt-0.5 space-y-0.5">
            <span className="block text-[10px] font-extrabold uppercase tracking-widest text-amber whitespace-nowrap">
              Super Admin
            </span>
            <span className="block text-[11px] text-white/60 truncate">
              {user.email}
            </span>
          </div>
        </div>
      </div>

      {/* 3. Live Menu Search */}
      <div className="p-3 border-b border-white/10 shrink-0">
        <div className="relative">
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search admin menu..."
            className="w-full h-8 pl-8 pr-3 text-xs rounded-lg bg-white/10 border border-white/15 text-white placeholder:text-white/40 focus:outline-none focus:border-amber transition-colors"
          />
          <svg
            className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-white/40"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
          >
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
          </svg>
        </div>
      </div>

      {/* 4. Categorized Navigation */}
      <nav data-sidebar-scroll="true" className="flex-1 overflow-y-auto overscroll-contain p-3 space-y-4">
        {filteredGroups.length === 0 ? (
          <p className="text-xs text-white/50 text-center py-4">No menu matches found</p>
        ) : (
          filteredGroups.map((group) => (
            <div key={group.label} className="space-y-1">
              <div className="px-2.5 text-[10px] font-extrabold uppercase tracking-widest text-white/40">
                {group.label}
              </div>
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const active = isNavActive(item.href, item.exact);
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={() => setMobileSidebarOpen(false)}
                      className={`flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-all ${
                        active
                          ? "bg-amber text-plate font-bold shadow-xs"
                          : "text-white/80 hover:text-white hover:bg-white/10"
                      }`}
                    >
                      <span className={active ? "text-plate" : "text-amber"}>
                        {item.icon}
                      </span>
                      <span>{item.label}</span>
                    </Link>
                  );
                })}
              </div>
            </div>
          ))
        )}
      </nav>

      {/* 5. Footer: Sign Out */}
      <div className="p-3 border-t border-white/10 shrink-0 bg-white/5">
        <button
          type="button"
          onClick={handleSignOut}
          className="w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs font-semibold text-critical hover:bg-critical/10 transition-colors"
        >
          <span>Sign Out</span>
          <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
          </svg>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-paper text-ink-soft flex flex-col lg:flex-row">
      {/* Desktop Sidebar: Fixed width left column */}
      <aside className="hidden lg:block w-64 lg:w-72 shrink-0 sticky top-0 h-screen z-30">
        {SidebarContent}
      </aside>

      {/* Mobile Header Bar */}
      <header className="lg:hidden sticky top-0 z-40 bg-plate text-white border-b border-white/10 px-4 h-16 flex items-center justify-between">
        <Link href="/" className="flex items-center gap-2">
          <Image
            src="/brand/logo.png"
            alt="JMBTicket"
            width={120}
            height={26}
            className="h-6 w-auto"
            priority
          />
        </Link>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setMobileSidebarOpen(true)}
            className="p-2 rounded-lg bg-white/10 border border-white/15 text-white flex items-center gap-1.5 text-xs font-bold"
            aria-label="Open admin menu"
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
            </svg>
            <span>Admin Menu</span>
          </button>
        </div>
      </header>

      {/* Mobile Drawer */}
      {mobileSidebarOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex justify-end overflow-hidden">
          {/* Backdrop */}
          <div
            className="fixed inset-0 bg-black/75 backdrop-blur-sm touch-none animate-in fade-in duration-200"
            onClick={() => setMobileSidebarOpen(false)}
            onTouchMove={(e) => e.preventDefault()}
            aria-hidden="true"
          />

          {/* Drawer panel */}
          <div className="relative w-72 max-w-[85vw] h-full shadow-2xl z-10 overscroll-contain animate-in slide-in-from-right duration-200">
            {SidebarContent}
          </div>
        </div>
      )}

      {/* Main Workspace Area */}
      <main className="flex-1 min-w-0 p-4 sm:p-6 lg:p-8 space-y-6">
        {/* Workspace Top Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-line">
          <div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-ink tracking-tight">
              {title}
            </h1>
            {description && (
              <p className="text-sm text-ink-muted mt-1 leading-relaxed">
                {description}
              </p>
            )}
          </div>
          {actions && (
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {actions}
            </div>
          )}
        </div>

        {/* Page Content */}
        <div className="space-y-6">{children}</div>
      </main>
    </div>
  );
}
