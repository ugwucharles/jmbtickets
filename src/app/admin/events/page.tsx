"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { AdminShell } from "@/components/admin/admin-shell";
import {
  DEFAULT_TABLE_PAGE_SIZE,
  TablePagination,
} from "@/components/ui/table-pagination";
import { formatCount, formatEventDateTime, formatMoney } from "@/lib/format";

interface AdminEventListItem {
  id: string;
  title: string;
  slug: string;
  category: string;
  status: "DRAFT" | "PUBLISHED" | "SUSPENDED" | "CANCELLED" | "COMPLETED" | "ARCHIVED";
  startsAt: string;
  endsAt: string;
  venue?: string | null;
  city?: string | null;
  isOnline: boolean;
  bannerUrl?: string | null;
  currency: string;
  feePayer: "CUSTOMER_PAYS" | "ORGANIZER_PAYS";
  organizer: {
    id: string;
    organizationName: string;
    slug: string;
    isVerified: boolean;
  };
  ticketTypes: Array<{
    id: string;
    name: string;
    price: string;
    currency: string;
    totalCapacity: number;
    availableCapacity: number;
    isActive: boolean;
  }>;
  _count: {
    bookings: number;
    tickets: number;
  };
}

const STATUS_FILTERS = [
  "ALL",
  "PUBLISHED",
  "DRAFT",
  "SUSPENDED",
  "COMPLETED",
  "CANCELLED",
] as const;

function getStatusBadge(status: string) {
  switch (status) {
    case "PUBLISHED":
      return "badge-v2 badge-v2--positive";
    case "DRAFT":
      return "badge-v2 badge-v2--notice";
    case "SUSPENDED":
    case "CANCELLED":
      return "badge-v2 badge-v2--critical";
    case "COMPLETED":
      return "badge-v2 badge-v2--amber";
    default:
      return "badge-v2 badge-v2--neutral";
  }
}

function AdminEventsPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const rawEventType = (searchParams.get("event_type") || "").toLowerCase();
  const eventTypeFilter: "all" | "venue" | "online" =
    rawEventType === "venue" || rawEventType === "online" ? rawEventType : "all";

  const [events, setEvents] = useState<AdminEventListItem[]>([]);
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({
    page: 1,
    pageSize: DEFAULT_TABLE_PAGE_SIZE,
    total: 0,
    totalPages: 1,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [searchInput, setSearchInput] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");

  useEffect(() => {
    setPage(1);
  }, [statusFilter, eventTypeFilter, appliedSearch]);

  const fetchEvents = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      params.set("page", String(page));
      params.set("pageSize", String(DEFAULT_TABLE_PAGE_SIZE));
      if (statusFilter !== "ALL") params.set("status", statusFilter);
      if (eventTypeFilter !== "all") params.set("event_type", eventTypeFilter);
      if (appliedSearch.trim()) params.set("search", appliedSearch.trim());

      const res = await fetch(`/api/admin/events?${params.toString()}`, {
        credentials: "include",
        cache: "no-store",
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error?.message || "Failed to load platform events.");
      }
      setEvents(json.data || []);
      if (json.meta) {
        setPagination({
          page: json.meta.page ?? page,
          pageSize: json.meta.pageSize ?? DEFAULT_TABLE_PAGE_SIZE,
          total: json.meta.total ?? (json.data?.length || 0),
          totalPages: Math.max(1, json.meta.totalPages ?? 1),
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load events.");
    } finally {
      setLoading(false);
    }
  }, [statusFilter, eventTypeFilter, appliedSearch, page]);

  useEffect(() => {
    void fetchEvents();
  }, [fetchEvents]);

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    setAppliedSearch(searchInput.trim());
  };

  const pageTitle =
    eventTypeFilter === "venue"
      ? "Venue Events"
      : eventTypeFilter === "online"
      ? "Online Events"
      : "All Events";

  return (
    <AdminShell
      title={pageTitle}
      description="Inspect and edit any platform event, update ticket tiers and prices, adjust inventory capacities, or control publication status."
      actions={
        <Link href="/admin/events/new" className="btn-v2 btn-v2--primary btn-v2--sm">
          + Add Event
        </Link>
      }
    >
      {/* Filters */}
      <div className="card-v2 bg-paper p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              { key: "all", label: "All Events", href: "/admin/events" },
              { key: "venue", label: "Venue Events", href: "/admin/events?event_type=venue" },
              { key: "online", label: "Online Events", href: "/admin/events?event_type=online" },
            ] as const
          ).map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => router.push(item.href)}
              className={`px-3 py-1.5 rounded-sm text-xs font-bold transition-colors ${
                eventTypeFilter === item.key
                  ? "bg-ink text-paper"
                  : "bg-paper-alt text-ink-soft border border-line hover:text-ink"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <form onSubmit={handleSearch} className="flex flex-col sm:flex-row gap-2.5">
          <input
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search by event title, organizer, venue, or city..."
            className="field-v2 bg-paper text-sm flex-1"
          />
          <div className="flex gap-2">
            <button type="submit" className="btn-v2 btn-v2--primary btn-v2--sm">
              Search
            </button>
            {appliedSearch && (
              <button
                type="button"
                onClick={() => {
                  setSearchInput("");
                  setAppliedSearch("");
                }}
                className="btn-v2 btn-v2--outline btn-v2--sm"
              >
                Clear
              </button>
            )}
          </div>
        </form>

        <div className="flex flex-wrap items-center gap-2">
          {STATUS_FILTERS.map((status) => (
            <button
              key={status}
              type="button"
              onClick={() => setStatusFilter(status)}
              className={`px-3 py-1.5 rounded-sm text-xs font-bold uppercase tracking-wider transition-colors ${
                statusFilter === status
                  ? "bg-ink text-paper"
                  : "bg-paper-alt text-ink-soft border border-line hover:text-ink"
              }`}
            >
              {status === "ALL" ? "All Statuses" : status}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-sm bg-critical/10 border border-critical/30 text-sm text-critical">
          {error}
        </div>
      )}

      {loading ? (
        <div className="space-y-3 animate-pulse">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 bg-paper-deep rounded-sm border border-line" />
          ))}
        </div>
      ) : events.length === 0 ? (
        <div className="card-v2 bg-paper-alt p-12 text-center space-y-2 border-dashed">
          <p className="font-display text-lg font-bold text-ink">No Events Found</p>
          <p className="text-xs text-ink-muted">
            No platform events match your current search or status filter.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {events.map((ev) => {
            const activeTiers = ev.ticketTypes.filter((t) => t.isActive);
            const activePrices = activeTiers.map((t) => parseFloat(t.price));
            const minPrice = activePrices.length > 0 ? Math.min(...activePrices) : null;
            const maxPrice = activePrices.length > 0 ? Math.max(...activePrices) : null;
            const totalCap = activeTiers.reduce((acc, t) => acc + t.totalCapacity, 0);
            const availCap = activeTiers.reduce((acc, t) => acc + t.availableCapacity, 0);

            return (
              <div
                key={ev.id}
                className="card-v2 bg-paper p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:border-line-strong transition-colors"
              >
                <div className="flex items-start gap-4 min-w-0 flex-1">
                  <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-sm bg-paper-deep border border-line shrink-0 overflow-hidden">
                    {ev.bannerUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={ev.bannerUrl}
                        alt={ev.title}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-xl text-ink-faint">
                        🎟️
                      </div>
                    )}
                  </div>

                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        href={`/admin/events/${ev.id}`}
                        className="font-display font-bold text-ink hover:text-accent text-base sm:text-lg leading-tight"
                      >
                        {ev.title}
                      </Link>
                      <span className={getStatusBadge(ev.status)}>{ev.status}</span>
                      <span className="badge-v2 badge-v2--neutral">{ev.category}</span>
                    </div>

                    <div className="text-xs text-ink-muted flex flex-wrap items-center gap-x-4 gap-y-1">
                      <span>
                        Host:{" "}
                        <strong className="text-ink">{ev.organizer.organizationName}</strong>
                      </span>
                      <span>
                        📅 {formatEventDateTime(ev.startsAt)}
                      </span>
                      <span>
                        {ev.isOnline
                          ? "🌐 Online"
                          : `📍 ${[ev.venue, ev.city].filter(Boolean).join(", ") || "Venue TBA"}`}
                      </span>
                    </div>

                    <div className="text-xs text-ink-soft flex flex-wrap items-center gap-x-4 gap-y-1 pt-0.5">
                      <span>
                        <strong>{formatCount(activeTiers.length)}</strong> active tier
                        {activeTiers.length === 1 ? "" : "s"}
                        {minPrice !== null && (
                          <>
                            {" · "}
                            <strong className="text-ink">
                              {minPrice === 0 && maxPrice === 0
                                ? "Free"
                                : minPrice === maxPrice
                                ? formatMoney(minPrice, ev.currency)
                                : `${formatMoney(minPrice, ev.currency)} – ${formatMoney(
                                    maxPrice ?? minPrice,
                                    ev.currency
                                  )}`}
                            </strong>
                          </>
                        )}
                      </span>
                      <span>
                        Stock: <strong>{formatCount(availCap)}</strong> /{" "}
                        {formatCount(totalCap)}
                      </span>
                      <span>
                        Issued: <strong>{formatCount(ev._count.tickets)}</strong> tickets (
                        {formatCount(ev._count.bookings)} bookings)
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <Link
                    href={`/admin/events/${ev.id}`}
                    className="btn-v2 btn-v2--primary btn-v2--sm"
                  >
                    Edit Event & Tickets
                  </Link>
                  {ev.status === "PUBLISHED" && (
                    <Link
                      href={`/events/${ev.slug}`}
                      target="_blank"
                      className="btn-v2 btn-v2--outline btn-v2--sm"
                    >
                      Live Page ↗
                    </Link>
                  )}
                </div>
              </div>
            );
          })}
          <TablePagination
            page={pagination.page}
            totalPages={pagination.totalPages}
            total={pagination.total}
            pageSize={pagination.pageSize}
            onPageChange={setPage}
            itemLabel="events"
            variant="card"
          />
        </div>
      )}
    </AdminShell>
  );
}

export default function AdminEventsPage() {
  return (
    <Suspense
      fallback={
        <AdminShell title="All Events" description="Loading platform events...">
          <div className="h-32 bg-paper-deep rounded-sm animate-pulse" />
        </AdminShell>
      }
    >
      <AdminEventsPageContent />
    </Suspense>
  );
}
