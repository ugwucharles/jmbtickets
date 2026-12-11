"use client";

import {
  Suspense,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname, useSearchParams } from "next/navigation";
import { ThemePillSwitch, useTheme } from "@/components/theme/theme-provider";

export interface SidebarSubLink {
  id: string;
  label: string;
  href: string;
  external?: boolean;
  isActive: (pathname: string, searchParams: URLSearchParams) => boolean;
}

export type SidebarNavEntry =
  | {
      type: "link";
      id: string;
      label: string;
      href: string;
      icon: React.ReactNode;
      external?: boolean;
      isActive: (pathname: string, searchParams: URLSearchParams) => boolean;
    }
  | {
      type: "group";
      id: string;
      label: string;
      icon: React.ReactNode;
      children: SidebarSubLink[];
      isActive?: (pathname: string, searchParams: URLSearchParams) => boolean;
    }
  | {
      type: "action";
      id: string;
      label: string;
      icon: React.ReactNode;
      onClick: () => void;
      tone?: "default" | "danger";
    };

export interface SidebarNavSection {
  id: string;
  label?: string;
  items: SidebarNavEntry[];
}

export interface ProfileDropdownLink {
  id: string;
  label: string;
  href?: string;
  onClick?: () => void;
  dividerBefore?: boolean;
  tone?: "default" | "danger";
}

export interface LegacyDashboardShellProps {
  ariaLabel: string;
  title: string;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  children: React.ReactNode;
  identity: {
    displayName: string;
    roleLabel: string;
    email: string;
    initial: string;
    avatarUrl?: string | null;
    collapsibleLinks?: ProfileDropdownLink[];
    defaultExpanded?: boolean;
  };
  sections: SidebarNavSection[];
  topbarAction?: {
    label: string;
    href: string;
  };
  accountDropdownLinks: ProfileDropdownLink[];
}

function ChevronIcon({ open }: { open: boolean }) {
  return (
    <svg
      className={`w-3.5 h-3.5 ml-auto shrink-0 transition-transform duration-300 ${
        open ? "rotate-180" : ""
      }`}
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M6 8l4 4 4-4"
        stroke="currentColor"
        strokeWidth={1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function SearchParamsReader({
  onChange,
}: {
  onChange: (serialized: string) => void;
}) {
  const sp = useSearchParams();
  const serialized = sp.toString();

  useEffect(() => {
    onChange(serialized);
  }, [serialized, onChange]);

  return null;
}

export function LegacyDashboardShell({
  ariaLabel,
  title,
  description,
  actions,
  children,
  identity,
  sections,
  topbarAction,
  accountDropdownLinks,
}: LegacyDashboardShellProps) {
  const pathname = usePathname() || "";
  const { theme, isDark } = useTheme();
  const menuSearchId = useId();
  const [searchParamsStr, setSearchParamsStr] = useState("");
  const searchParams = useMemo(
    () => new URLSearchParams(searchParamsStr),
    [searchParamsStr]
  );

  const [searchQuery, setSearchQuery] = useState("");
  const [mobileOpen, setMobileOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(
    Boolean(identity.defaultExpanded)
  );
  const [accountDropdownOpen, setAccountDropdownOpen] = useState(false);
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});
  const dropdownRef = useRef<HTMLDivElement | null>(null);

  // Determine which groups currently contain an active child route/query
  const activeGroupIds = useMemo(() => {
    const activeSet = new Set<string>();
    for (const section of sections) {
      for (const item of section.items) {
        if (item.type !== "group") continue;
        const childActive = item.children.some((c) =>
          c.isActive(pathname, searchParams)
        );
        const parentActive = item.isActive
          ? item.isActive(pathname, searchParams)
          : false;
        if (childActive || parentActive) {
          activeSet.add(item.id);
        }
      }
    }
    return activeSet;
  }, [sections, pathname, searchParams]);

  // Auto-expand active parent groups whenever the route/query changes
  useEffect(() => {
    if (activeGroupIds.size === 0) return;
    setOpenGroups((prev) => {
      let changed = false;
      const next = { ...prev };
      activeGroupIds.forEach((id) => {
        if (!next[id]) {
          next[id] = true;
          changed = true;
        }
      });
      return changed ? next : prev;
    });
  }, [activeGroupIds]);

  // Auto-expand collapsible profile menu if currently viewing Edit Profile or Change Password
  useEffect(() => {
    if (
      identity.collapsibleLinks?.some(
        (link) => link.href && pathname === link.href
      )
    ) {
      setProfileMenuOpen(true);
    }
  }, [identity.collapsibleLinks, pathname]);

  // Close mobile drawer automatically on route or query change
  useEffect(() => {
    setMobileOpen(false);
  }, [pathname, searchParamsStr]);

  // Close mobile drawer when widening past desktop breakpoint (matching legacy organizer.js)
  useEffect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia("(min-width: 1024px)");
    const handleChange = (e: MediaQueryListEvent) => {
      if (e.matches) setMobileOpen(false);
    };
    mq.addEventListener("change", handleChange);
    return () => mq.removeEventListener("change", handleChange);
  }, []);

  // Lock background scrolling and support Escape key while mobile drawer is open
  useEffect(() => {
    if (!mobileOpen) return;
    const html = document.documentElement;
    const prevOverflow = html.style.overflow;
    const prevOverscroll = html.style.overscrollBehavior;

    html.style.overflow = "hidden";
    html.style.overscrollBehavior = "none";

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobileOpen(false);
    };
    const handleTouchMove = (e: TouchEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && target.closest("[data-sidebar-scroll]")) {
        return;
      }
      e.preventDefault();
    };

    document.addEventListener("keydown", handleKeyDown);
    document.addEventListener("touchmove", handleTouchMove, { passive: false });

    return () => {
      html.style.overflow = prevOverflow;
      html.style.overscrollBehavior = prevOverscroll;
      document.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("touchmove", handleTouchMove);
    };
  }, [mobileOpen]);

  // Outside click and Escape key handling for topbar Account dropdown
  useEffect(() => {
    if (!accountDropdownOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(e.target as Node)
      ) {
        setAccountDropdownOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setAccountDropdownOpen(false);
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [accountDropdownOpen]);

  const toggleGroup = (groupId: string) => {
    setOpenGroups((prev) => ({ ...prev, [groupId]: !prev[groupId] }));
  };

  const normalizedTerm = searchQuery.trim().toLowerCase();
  const isSearching = normalizedTerm.length > 0;

  // Filter sections/items/sub-items; matching nested items keep and auto-expand their parent
  const filteredSections = useMemo(() => {
    if (!isSearching) {
      return sections.map((section) => ({
        ...section,
        items: section.items.map((item) => ({
          item,
          visibleChildren: item.type === "group" ? item.children : [],
          forceExpand: false,
        })),
      }));
    }

    return sections
      .map((section) => {
        const matchedEntries = section.items
          .map((item) => {
            const labelMatch = item.label
              .toLowerCase()
              .includes(normalizedTerm);

            if (item.type === "group") {
              const matchingChildren = item.children.filter((child) =>
                child.label.toLowerCase().includes(normalizedTerm)
              );
              if (labelMatch) {
                return {
                  item,
                  visibleChildren: item.children,
                  forceExpand: true,
                };
              }
              if (matchingChildren.length > 0) {
                return {
                  item,
                  visibleChildren: matchingChildren,
                  forceExpand: true,
                };
              }
              return null;
            }

            return labelMatch
              ? { item, visibleChildren: [], forceExpand: false }
              : null;
          })
          .filter((entry): entry is NonNullable<typeof entry> => entry !== null);

        return {
          ...section,
          items: matchedEntries,
        };
      })
      .filter((section) => section.items.length > 0);
  }, [sections, isSearching, normalizedTerm]);

  const activeTopClass = isDark
    ? "bg-amber text-[#0f0e0c] font-semibold"
    : "bg-ink text-white font-semibold";
  const activeIconClass = isDark ? "text-[#0f0e0c]" : "text-amber";

  const sidebarContent = (
    <div className="flex flex-col h-full bg-paper text-ink-soft border-r border-line">
      {/* 1. Brand Header (matches legacy .org-sidebar-head / .logo-header 64px) */}
      <div className="h-16 px-5 border-b border-line flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2" aria-label="JMBTicket">
          <Image
            src={isDark ? "/brand/logo.png" : "/brand/logo-dark.png"}
            alt="JMBTicket"
            width={140}
            height={28}
            className="h-7 w-auto"
            priority
          />
        </div>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          className="lg:hidden w-10 h-10 -mr-1.5 flex items-center justify-center focus:outline-none active:scale-95 transition-transform cursor-pointer"
          aria-label="Close navigation menu"
          aria-expanded={mobileOpen}
        >
          <span className="relative block w-5 h-3.5">
            <span
              className={`absolute right-0 h-[2.5px] rounded-full bg-ink transition-all duration-300 ease-out ${
                mobileOpen ? "top-1/2 -translate-y-1/2 w-5 rotate-45" : "top-0 w-5"
              }`}
            />
            <span
              className={`absolute right-0 h-[2.5px] rounded-full bg-amber transition-all duration-300 ease-out ${
                mobileOpen ? "top-1/2 -translate-y-1/2 w-5 -rotate-45" : "top-2.5 w-3"
              }`}
            />
          </span>
        </button>
      </div>

      {/* 2. Identity Block (collapsible for Admin per legacy side-navbar, static for Organizer per v2 sidebar) */}
      <div className="px-4 py-3.5 border-b border-line shrink-0">
        {identity.collapsibleLinks && identity.collapsibleLinks.length > 0 ? (
          <div className="rounded-md border border-line bg-paper-alt p-3">
            <button
              type="button"
              onClick={() => setProfileMenuOpen((open) => !open)}
              aria-expanded={profileMenuOpen}
              aria-controls="dashboard-profile-collapse"
              className="w-full flex items-center gap-3 text-left group"
            >
              <div className="w-10 h-10 rounded-full bg-ink text-paper font-bold flex items-center justify-center text-sm uppercase shrink-0">
                {identity.initial}
              </div>
              <div className="min-w-0 flex-1">
                <div className="font-display text-sm font-bold text-ink truncate leading-tight">
                  {identity.displayName}
                </div>
                <div className="text-[11px] font-bold uppercase tracking-[0.1em] text-ink-muted mt-0.5">
                  {identity.roleLabel}
                </div>
              </div>
              <span className="text-ink-muted group-hover:text-ink transition-colors">
                <ChevronIcon open={profileMenuOpen} />
              </span>
            </button>

            <div
              id="dashboard-profile-collapse"
              className="legacy-nav-sub"
              data-open={profileMenuOpen ? "true" : "false"}
            >
              <div>
                <div className="mt-2.5 pt-2.5 border-t border-line space-y-0.5">
                  {identity.collapsibleLinks.map((link) =>
                    link.href ? (
                      <Link
                        key={link.id}
                        href={link.href}
                        onClick={() => setMobileOpen(false)}
                        className={`block px-2.5 py-1.5 rounded-sm text-[13px] font-medium transition-colors ${
                          pathname === link.href
                            ? "text-ink font-semibold bg-paper-deep"
                            : "text-ink-soft hover:text-ink hover:bg-paper-deep"
                        }`}
                      >
                        {link.label}
                      </Link>
                    ) : (
                      <button
                        key={link.id}
                        type="button"
                        onClick={() => {
                          setMobileOpen(false);
                          link.onClick?.();
                        }}
                        className={`w-full text-left block px-2.5 py-1.5 rounded-sm text-[13px] font-medium transition-colors ${
                          link.tone === "danger"
                            ? "text-critical hover:bg-critical-soft"
                            : "text-ink-soft hover:text-ink hover:bg-paper-deep"
                        }`}
                      >
                        {link.label}
                      </button>
                    )
                  )}
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full overflow-hidden bg-paper-deep border border-line text-ink font-bold flex items-center justify-center text-sm uppercase shrink-0">
              {identity.avatarUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={identity.avatarUrl}
                  alt={identity.displayName}
                  className="w-full h-full object-cover"
                />
              ) : (
                identity.initial
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="font-semibold text-[15px] text-ink truncate leading-snug">
                {identity.displayName}
              </div>
              <div className="text-[11px] font-bold uppercase tracking-[0.14em] text-ink-muted">
                {identity.roleLabel}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* 3. Live Menu Search (legacy wording: "Search Menu Here...") */}
      <div className="px-4 pt-3.5 pb-2 shrink-0">
        <label htmlFor={menuSearchId} className="sr-only">
          Search Menu Here...
        </label>
        <div className="relative">
          <svg
            className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-ink-muted pointer-events-none"
            viewBox="0 0 20 20"
            fill="none"
            aria-hidden="true"
          >
            <circle
              cx="9"
              cy="9"
              r="5.75"
              stroke="currentColor"
              strokeWidth={1.5}
            />
            <path
              d="M13.5 13.5l3 3"
              stroke="currentColor"
              strokeWidth={1.5}
              strokeLinecap="round"
            />
          </svg>
          <input
            id={menuSearchId}
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search Menu Here..."
            autoComplete="off"
            className="w-full h-10 pl-9 pr-3 text-[13.5px] rounded-sm bg-paper-alt border border-line text-ink placeholder:text-ink-muted focus:outline-none focus:border-ink transition-colors"
          />
        </div>
      </div>

      {/* 4. Navigation Tree */}
      <nav
        aria-label={ariaLabel}
        data-sidebar-scroll="true"
        className="flex-1 overflow-y-auto overscroll-contain px-3 pt-1 pb-6 space-y-1"
      >
        {filteredSections.length === 0 ? (
          <p className="text-xs text-ink-muted text-center py-6">
            No menu items match &ldquo;{searchQuery.trim()}&rdquo;
          </p>
        ) : (
          filteredSections.map((section) => (
            <div key={section.id} className="space-y-0.5">
              {section.label && !isSearching && (
                <div className="px-3 pt-4 pb-1.5 text-[10px] font-bold uppercase tracking-[0.16em] text-ink-muted first:pt-2">
                  {section.label}
                </div>
              )}

              {section.items.map(({ item, visibleChildren, forceExpand }) => {
                if (item.type === "link") {
                  const active = item.isActive(pathname, searchParams);
                  const linkProps = item.external
                    ? { target: "_blank", rel: "noopener noreferrer" }
                    : {};
                  return (
                    <Link
                      key={item.id}
                      href={item.href}
                      onClick={() => setMobileOpen(false)}
                      {...linkProps}
                      className={`flex items-center gap-3 w-full px-3 py-2.5 rounded-sm text-[14px] font-medium transition-colors ${
                        active
                          ? activeTopClass
                          : "text-ink-soft hover:text-ink hover:bg-paper-deep"
                      }`}
                    >
                      <span
                        className={`w-5 inline-flex justify-center shrink-0 transition-colors ${
                          active ? activeIconClass : "text-ink-muted"
                        }`}
                      >
                        {item.icon}
                      </span>
                      <span className="truncate">{item.label}</span>
                    </Link>
                  );
                }

                if (item.type === "action") {
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setMobileOpen(false);
                        item.onClick();
                      }}
                      className={`flex items-center gap-3 w-full px-3 py-2.5 rounded-sm text-[14px] font-medium text-left transition-colors ${
                        item.tone === "danger"
                          ? "text-critical hover:bg-critical-soft"
                          : "text-ink-soft hover:text-ink hover:bg-paper-deep"
                      }`}
                    >
                      <span
                        className={`w-5 inline-flex justify-center shrink-0 ${
                          item.tone === "danger"
                            ? "text-critical"
                            : "text-ink-muted"
                        }`}
                      >
                        {item.icon}
                      </span>
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                }

                // Collapsible group
                const isGroupActive = activeGroupIds.has(item.id);
                const isOpen = forceExpand || Boolean(openGroups[item.id]);
                const subId = `nav-sub-${item.id}`;

                return (
                  <div key={item.id}>
                    <button
                      type="button"
                      onClick={() => toggleGroup(item.id)}
                      aria-expanded={isOpen}
                      aria-controls={subId}
                      className={`flex items-center gap-3 w-full px-3 py-2.5 rounded-sm text-[14px] font-medium text-left transition-colors ${
                        isGroupActive
                          ? activeTopClass
                          : "text-ink-soft hover:text-ink hover:bg-paper-deep"
                      }`}
                    >
                      <span
                        className={`w-5 inline-flex justify-center shrink-0 transition-colors ${
                          isGroupActive ? activeIconClass : "text-ink-muted"
                        }`}
                      >
                        {item.icon}
                      </span>
                      <span className="truncate">{item.label}</span>
                      <ChevronIcon open={isOpen} />
                    </button>

                    <div
                      id={subId}
                      className="legacy-nav-sub"
                      data-open={isOpen ? "true" : "false"}
                    >
                      <div>
                        <div className="py-1 space-y-0.5">
                          {visibleChildren.map((child) => {
                            const childActive = child.isActive(
                              pathname,
                              searchParams
                            );
                            const childProps = child.external
                              ? { target: "_blank", rel: "noopener noreferrer" }
                              : {};
                            return (
                              <Link
                                key={child.id}
                                href={child.href}
                                onClick={() => setMobileOpen(false)}
                                {...childProps}
                                className={`relative flex items-center pl-10 pr-3 py-2 rounded-sm text-[13.5px] transition-colors ${
                                  childActive
                                    ? "text-ink font-semibold"
                                    : "text-ink-muted hover:text-ink hover:bg-paper-deep"
                                }`}
                              >
                                <span
                                  aria-hidden="true"
                                  className={`absolute left-5 top-1/2 -translate-y-1/2 w-[5px] h-[5px] rounded-full transition-colors ${
                                    childActive
                                      ? "bg-amber"
                                      : "bg-line-strong"
                                  }`}
                                />
                                <span className="truncate">{child.label}</span>
                              </Link>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          ))
        )}
      </nav>
    </div>
  );

  return (
    <div
      data-dashboard-theme={theme}
      className="min-h-screen w-full max-w-full overflow-x-clip dashboard-canvas text-ink-soft flex"
    >
      <Suspense fallback={null}>
        <SearchParamsReader onChange={setSearchParamsStr} />
      </Suspense>

      {/* Desktop Fixed Left Sidebar (264px = 16.5rem, matching legacy v2) */}
      <aside className="hidden lg:block w-[264px] shrink-0 fixed inset-y-0 left-0 z-30">
        {sidebarContent}
      </aside>

      {/* Mobile Left Slide-In Drawer & Scrim (matching legacy v2) */}
      <div
        className={`fixed inset-0 z-50 lg:hidden transition-opacity duration-200 ${
          mobileOpen
            ? "opacity-100 pointer-events-auto"
            : "opacity-0 pointer-events-none"
        }`}
        aria-hidden={!mobileOpen}
      >
        <div
          className="fixed inset-0 bg-black/50 transition-opacity"
          onClick={() => setMobileOpen(false)}
        />
        <div
          role="dialog"
          aria-modal={mobileOpen}
          aria-label={ariaLabel}
          className={`fixed inset-y-0 left-0 w-[264px] max-w-[85vw] z-10 shadow-2xl transition-transform duration-300 ease-out ${
            mobileOpen ? "translate-x-0" : "-translate-x-full"
          }`}
        >
          {sidebarContent}
        </div>
      </div>

      {/* Main Column */}
      <div className="flex-1 min-w-0 max-w-full lg:pl-[264px] flex flex-col min-h-screen overflow-x-clip">
        {/* Sticky Top Utility Bar (matches legacy v2 topbar.blade.php / top-navbar.blade.php) */}
        <header className="sticky top-0 z-20 h-16 bg-paper border-b border-line px-4 lg:px-6 flex items-center gap-3 shrink-0">
          {/* Mobile menu toggle: signature JMBTicket 2-dash nav icon */}
          <button
            type="button"
            onClick={() => setMobileOpen((open) => !open)}
            className="lg:hidden w-10 h-10 flex items-center justify-center focus:outline-none active:scale-95 transition-transform"
            aria-label="Open menu"
            aria-expanded={mobileOpen}
          >
            <span className="relative block w-5 h-3.5">
              <span
                className={`absolute right-0 h-[2.5px] rounded-full bg-ink transition-all duration-300 ease-out ${
                  mobileOpen ? "top-1/2 -translate-y-1/2 w-5 rotate-45" : "top-0 w-5"
                }`}
              />
              <span
                className={`absolute right-0 h-[2.5px] rounded-full bg-amber transition-all duration-300 ease-out ${
                  mobileOpen ? "top-1/2 -translate-y-1/2 w-5 -rotate-45" : "top-2.5 w-3"
                }`}
              />
            </span>
          </button>

          <div className="ml-auto flex items-center gap-2.5">
            {/* Optional Quick CTA (e.g. "+ Add Event" on Organizer topbar) */}
            {topbarAction && (
              <Link
                href={topbarAction.href}
                className="hidden md:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm bg-amber hover:bg-amber-deep text-[#0f0e0c] text-xs font-semibold transition-colors"
              >
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 20 20"
                  fill="none"
                  aria-hidden="true"
                >
                  <path
                    d="M10 4.5v11M4.5 10h11"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                  />
                </svg>
                {topbarAction.label}
              </Link>
            )}

            {/* Light / Dark Theme Pill Switch (matches legacy .org-theme-switch) */}
            <ThemePillSwitch variant="dashboard" />

            {/* Account Dropdown */}
            <div ref={dropdownRef} className="relative">
              <button
                type="button"
                onClick={() => setAccountDropdownOpen((open) => !open)}
                aria-expanded={accountDropdownOpen}
                aria-haspopup="menu"
                aria-label="Account menu"
                className="inline-flex items-center gap-2.5 p-1 pr-2 rounded-sm border border-transparent hover:border-line hover:bg-paper-deep transition-colors"
              >
                <span className="w-8 h-8 rounded-full overflow-hidden bg-ink text-paper font-bold text-xs uppercase grid place-items-center shrink-0 border border-line">
                  {identity.avatarUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={identity.avatarUrl}
                      alt={identity.displayName}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    identity.initial
                  )}
                </span>
                <span className="hidden lg:inline text-sm font-semibold text-ink max-w-[140px] truncate">
                  {identity.displayName}
                </span>
              </button>

              {accountDropdownOpen && (
                <div
                  role="menu"
                  className="absolute right-0 top-[calc(100%+0.5rem)] min-w-[240px] bg-paper border border-line rounded-md shadow-xl p-1.5 z-40"
                >
                  <div className="flex items-center gap-3 px-2.5 py-2 border-b border-line mb-1">
                    <span className="w-9 h-9 rounded-full overflow-hidden bg-ink text-paper font-bold text-xs uppercase grid place-items-center shrink-0 border border-line">
                      {identity.avatarUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={identity.avatarUrl}
                          alt={identity.displayName}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        identity.initial
                      )}
                    </span>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-ink truncate">
                        {identity.displayName}
                      </div>
                      <div className="text-xs text-ink-muted truncate">
                        {identity.email}
                      </div>
                    </div>
                  </div>
                  {accountDropdownLinks.map((item) => (
                    <div key={item.id}>
                      {item.dividerBefore && (
                        <div className="h-px bg-line my-1" />
                      )}
                      {item.href ? (
                        <Link
                          href={item.href}
                          role="menuitem"
                          onClick={() => setAccountDropdownOpen(false)}
                          className="block px-3 py-2 rounded-[3px] text-[13.5px] text-ink-soft hover:text-ink hover:bg-paper-deep transition-colors"
                        >
                          {item.label}
                        </Link>
                      ) : (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setAccountDropdownOpen(false);
                            item.onClick?.();
                          }}
                          className={`w-full text-left block px-3 py-2 rounded-[3px] text-[13.5px] transition-colors ${
                            item.tone === "danger"
                              ? "text-critical hover:bg-critical-soft"
                              : "text-ink-soft hover:text-ink hover:bg-paper-deep"
                          }`}
                        >
                          {item.label}
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Main Workspace Content */}
        <main className="flex-1 min-w-0 px-4 sm:px-6 lg:px-7 py-6 lg:py-8 max-w-[1400px] w-full space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-line">
            <div>
              <h1 className="font-display text-2xl sm:text-[1.75rem] font-bold text-ink tracking-tight">
                {title}
              </h1>
              {description && (
                <div className="text-sm text-ink-muted mt-1 leading-relaxed">
                  {description}
                </div>
              )}
            </div>
            {actions && (
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {actions}
              </div>
            )}
          </div>

          <div className="min-w-0 space-y-6">{children}</div>
        </main>
      </div>
    </div>
  );
}
