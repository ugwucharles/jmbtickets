"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import {
  canUserManageEvents,
  signOutClient,
  useAuthSession,
} from "@/lib/auth/use-auth-session";

interface OrganizerShellProps {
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

const ORGANIZER_NAV_GROUPS: NavGroup[] = [
  {
    label: "Overview",
    items: [
      {
        href: "/organizer/dashboard",
        label: "Dashboard",
        exact: true,
        icon: (
          <svg className="w-4 h-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6" />
          </svg>
        ),
      },
    ],
  },
  {
    label: "Event Management",
    items: [
      {
        href: "/organizer/events",
        label: "All Events",
        exact: true,
        icon: (
          <svg className="w-4 h-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
          </svg>
        ),
      },
      {
        href: "/organizer/events/new",
        label: "Create Event",
        exact: false,
        icon: (
          <svg className="w-4 h-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
          </svg>
        ),
      },
      {
        href: "/scanner",
        label: "QR Gate Scanner",
        exact: false,
        icon: (
          <svg className="w-4 h-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v1m6 11h2m-6 0h-2v4m0-11v3m0 0h.01M12 12h4.01M16 20h4M4 12h4m12 0h.01M5 8h2a1 1 0 001-1V5a1 1 0 00-1-1H5a1 1 0 00-1 1v2a1 1 0 001 1zm12 0h2a1 1 0 001-1V5a1 1 0 00-1-1h-2a1 1 0 00-1 1v2a1 1 0 001 1zM5 20h2a1 1 0 001-1v-2a1 1 0 00-1-1H5a1 1 0 00-1 1v2a1 1 0 001 1z" />
          </svg>
        ),
      },
    ],
  },
  {
    label: "Money & Payouts",
    items: [
      {
        href: "/organizer/financials",
        label: "Financials & Proceeds",
        exact: false,
        icon: (
          <svg className="w-4 h-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
        ),
      },
      {
        href: "/organizer/payment-accounts",
        label: "Paystack Subaccounts",
        exact: false,
        icon: (
          <svg className="w-4 h-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z" />
          </svg>
        ),
      },
    ],
  },
  {
    label: "Team & Account",
    items: [
      {
        href: "/organizer/staff",
        label: "Team & Gate Staff",
        exact: false,
        icon: (
          <svg className="w-4 h-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z" />
          </svg>
        ),
      },
      {
        href: "/profile",
        label: "Account Settings",
        exact: false,
        icon: (
          <svg className="w-4 h-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
          </svg>
        ),
      },
    ],
  },
];

export function OrganizerShell({
  title,
  description,
  actions,
  children,
}: OrganizerShellProps) {
  const pathname = usePathname();
  const { user, loading } = useAuthSession();
  const [searchQuery, setSearchQuery] = useState("");
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);

  // Close mobile drawer automatically on route navigation
  useEffect(() => {
    setMobileSidebarOpen(false);
  }, [pathname]);

  // Lock background page scroll while the mobile organizer sidepanel is open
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

  const canManage = canUserManageEvents(user?.role);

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
            <Link href="/login?redirect=/organizer/dashboard" className="btn-v2 btn-v2--primary btn-v2--sm">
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

  // Filter navigation items by live search query
  const filteredGroups = ORGANIZER_NAV_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter((item) =>
      item.label.toLowerCase().includes(searchQuery.toLowerCase().trim())
    ),
  })).filter((group) => group.items.length > 0);

  const SidebarContent = (
    <div className="flex flex-col h-full bg-paper-alt border-r border-line text-ink">
      {/* 1. Header / Logo */}
      <div className="h-16 px-5 border-b border-line flex items-center justify-between shrink-0">
        <Link href="/" className="flex items-center gap-2 group">
          <Image
            src="/brand/logo-dark.png"
            alt="JMBTicket"
            width={130}
            height={28}
            className="h-7 w-auto"
            priority
          />
        </Link>
        <Link
          href="/"
          className="text-[11px] font-semibold text-ink-muted hover:text-amber transition-colors flex items-center gap-1"
          title="Return to public site"
        >
          <span>Live Site</span>
          <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" />
          </svg>
        </Link>
      </div>

      {/* 2. Identity Block (Legacy .org-identity) */}
      <div className="p-4 border-b border-line bg-paper flex items-center gap-3 shrink-0">
        <div className="w-10 h-10 rounded-full bg-plate text-white border border-line flex items-center justify-center font-bold text-sm uppercase shrink-0">
          {user.firstName ? user.firstName.charAt(0) : "O"}
        </div>
        <div className="min-w-0 flex-1">
          <p className="font-display text-sm font-bold text-ink truncate leading-tight">
            {user.firstName ? `${user.firstName} ${user.lastName || ""}` : user.email}
          </p>
          <div className="flex items-center gap-1.5 mt-0.5">
            <span className="text-[10px] font-extrabold uppercase tracking-widest text-amber">
              Organizer
            </span>
            <span className="text-line-strong">•</span>
            <span className="text-[10px] text-ink-muted truncate">
              {user.email}
            </span>
          </div>
        </div>
      </div>

      {/* 3. Live Menu Search (Legacy .org-search) */}
      <div className="p-3 border-b border-line shrink-0">
        <div className="relative">
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search menu..."
            className="w-full h-8 pl-8 pr-3 text-xs rounded-lg bg-paper border border-line text-ink placeholder:text-ink-muted focus:outline-none focus:border-amber transition-colors"
          />
          <svg
            className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-muted"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
          >
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
          </svg>
        </div>
      </div>

      {/* 4. Categorized Navigation (Legacy .org-nav) */}
      <nav data-sidebar-scroll="true" className="flex-1 overflow-y-auto overscroll-contain p-3 space-y-4">
        {filteredGroups.length === 0 ? (
          <p className="text-xs text-ink-muted text-center py-4">No menu matches found</p>
        ) : (
          filteredGroups.map((group) => (
            <div key={group.label} className="space-y-1">
              <div className="px-2.5 text-[10px] font-extrabold uppercase tracking-widest text-ink-muted">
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
                          ? "bg-ink text-white font-bold shadow-xs"
                          : "text-ink-soft hover:text-ink hover:bg-paper-deep"
                      }`}
                    >
                      <span className={active ? "text-amber" : "text-ink-muted"}>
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

      {/* 5. Footer: Sign Out & Role */}
      <div className="p-3 border-t border-line shrink-0 bg-paper">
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
      <header className="lg:hidden sticky top-0 z-40 bg-paper/95 backdrop-blur-sm border-b border-line px-4 h-16 flex items-center justify-between">
        <Link href="/" className="flex items-center gap-2">
          <Image
            src="/brand/logo-dark.png"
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
            onClick={() => setMobileSidebarOpen((open) => !open)}
            className="relative w-10 h-10 flex items-center justify-center focus:outline-none active:scale-95 transition-transform"
            aria-label="Toggle organizer menu"
            aria-expanded={mobileSidebarOpen}
          >
            <span className="relative block w-5 h-3.5">
              <span
                className={`absolute right-0 h-[2.5px] rounded-full bg-ink transition-all duration-300 ease-out ${
                  mobileSidebarOpen ? "top-1/2 -translate-y-1/2 w-5 rotate-45" : "top-0 w-5"
                }`}
              />
              <span
                className={`absolute right-0 h-[2.5px] rounded-full bg-amber transition-all duration-300 ease-out ${
                  mobileSidebarOpen ? "top-1/2 -translate-y-1/2 w-5 -rotate-45" : "top-2.5 w-3"
                }`}
              />
            </span>
          </button>
        </div>
      </header>

      {/* Mobile Drawer */}
      {mobileSidebarOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex justify-end overflow-hidden">
          {/* Backdrop */}
          <div
            className="fixed inset-0 bg-black/60 backdrop-blur-sm touch-none animate-in fade-in duration-200"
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
