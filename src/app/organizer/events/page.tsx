"use client";

import { Suspense, useEffect, useState, useCallback } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { OrganizerShell } from "@/components/organizer/organizer-shell";
import { FilterSelect } from "@/components/ui/filter-select";
import {
  DEFAULT_TABLE_PAGE_SIZE,
  TablePagination,
} from "@/components/ui/table-pagination";
import { formatCount, formatEventDateTime } from "@/lib/format";

interface OrganizerEvent {
  id: string;
  title: string;
  slug: string;
  category: string;
  startsAt: string;
  endsAt: string;
  venue?: string | null;
  city?: string | null;
  isOnline: boolean;
  bannerUrl?: string | null;
  status: "DRAFT" | "PUBLISHED" | "SUSPENDED" | "CANCELLED" | "COMPLETED";
  currency: string;
  ticketTypes: Array<{
    id: string;
    name: string;
    price: string;
    totalCapacity: number;
    availableCapacity: number;
    isActive: boolean;
  }>;
  _count: {
    bookings: number;
    tickets: number;
  };
  sales?: {
    ticketsSold: number;
    completedOrders: number;
    grossSalesKobo: string;
    organizerProceedsKobo: string;
  };
}

function formatKoboNgn(koboStr: string | undefined): string {
  const kobo = BigInt(koboStr || "0");
  const naira = Number(kobo) / 100;
  return new Intl.NumberFormat("en-NG", {
    style: "currency",
    currency: "NGN",
    maximumFractionDigits: 2,
  }).format(naira);
}

function OrganizerEventsListContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const rawEventType = (searchParams.get("event_type") || "").toLowerCase();
  const eventTypeFilter: "all" | "venue" | "online" =
    rawEventType === "venue" || rawEventType === "online" ? rawEventType : "all";

  const [events, setEvents] = useState<OrganizerEvent[]>([]);
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({
    page: 1,
    pageSize: DEFAULT_TABLE_PAGE_SIZE,
    total: 0,
    totalPages: 1,
  });
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  useEffect(() => {
    setPage(1);
  }, [search, statusFilter, eventTypeFilter]);

  const fetchEvents = useCallback(() => {
    setLoading(true);
    const params = new URLSearchParams();
    params.set("page", String(page));
    params.set("pageSize", String(DEFAULT_TABLE_PAGE_SIZE));
    if (search.trim()) params.set("search", search.trim());
    if (statusFilter !== "ALL") params.set("status", statusFilter);
    if (eventTypeFilter !== "all") params.set("event_type", eventTypeFilter);

    fetch(`/api/organizer/events?${params.toString()}`, {
      credentials: "include",
      cache: "no-store",
    })
      .then((res) => {
        if (res.status === 401) {
          window.location.href = "/login?redirect=/organizer/events";
          return null;
        }
        return res.json();
      })
      .then((json) => {
        if (!json) return;
        if (json.success) {
          setEvents(json.data || []);
          if (json.meta) {
            setPagination({
              page: json.meta.page ?? page,
              pageSize: json.meta.pageSize ?? DEFAULT_TABLE_PAGE_SIZE,
              total: json.meta.total ?? (json.data?.length || 0),
              totalPages: Math.max(1, json.meta.totalPages ?? 1),
            });
          }
        } else {
          setFeedback({
            type: "error",
            message: json.error?.message || "Failed to load events",
          });
        }
      })
      .catch((err) => {
        setFeedback({
          type: "error",
          message: err instanceof Error ? err.message : "Network error",
        });
      })
      .finally(() => setLoading(false));
  }, [search, statusFilter, eventTypeFilter, page]);

  useEffect(() => {
    fetchEvents();
  }, [fetchEvents]);

  const handleStatusToggle = async (eventId: string, currentStatus: string) => {
    const nextStatus = currentStatus === "PUBLISHED" ? "DRAFT" : "PUBLISHED";
    setActionLoading(eventId);
    setFeedback(null);

    try {
      const res = await fetch(`/api/organizer/events/${eventId}/status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: nextStatus }),
      });

      const json = await res.json();
      if (json.success) {
        setFeedback({
          type: "success",
          message: `Event status changed to ${nextStatus}.`,
        });
        fetchEvents();
      } else {
        setFeedback({
          type: "error",
          message: json.error?.message || "Failed to update event status.",
        });
      }
    } catch {
      setFeedback({
        type: "error",
        message: "Network error occurred while toggling status.",
      });
    } finally {
      setActionLoading(null);
    }
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case "PUBLISHED":
        return "badge-v2 badge-v2--positive";
      case "DRAFT":
        return "badge-v2 badge-v2--notice";
      case "CANCELLED":
        return "badge-v2 badge-v2--critical";
      default:
        return "badge-v2 badge-v2--neutral";
    }
  };

  const pageTitle =
    eventTypeFilter === "venue"
      ? "Venue Events"
      : eventTypeFilter === "online"
      ? "Online Events"
      : "All Events";

  return (
    <OrganizerShell
      title={pageTitle}
      description={
        <div className="space-y-1.5">
          <p>
            Create, update, and manage ticket allocations across all your events.
          </p>
          <Link
            href="/organizer/events/new"
            className="inline-flex items-center gap-1 text-sm font-semibold text-accent hover:text-accent-hover hover:underline"
          >
            + Add Event
          </Link>
        </div>
      }
    >
        {feedback && (
          <div
            className={`p-4 rounded-sm text-sm ${
              feedback.type === "success"
                ? "bg-positive/10 border border-positive/30 text-positive"
                : "bg-critical/10 border border-critical/30 text-critical"
            }`}
          >
            {feedback.message}
          </div>
        )}

        {/* Filter Selectors & Search Bar */}
        <div className="card-v2 bg-paper p-4">
          <div className="flex flex-col sm:flex-row sm:items-end gap-3">
            <FilterSelect
              id="org-event-type-select"
              label="Event Type"
              value={eventTypeFilter}
              onChange={(val) => {
                if (val === "venue") router.push("/organizer/events?event_type=venue");
                else if (val === "online") router.push("/organizer/events?event_type=online");
                else router.push("/organizer/events");
              }}
              options={[
                { value: "all", label: "All Events" },
                { value: "venue", label: "Venue Events" },
                { value: "online", label: "Online Events" },
              ]}
              className="w-full sm:w-48"
            />

            <FilterSelect
              id="org-event-status-select"
              label="Status"
              value={statusFilter}
              onChange={setStatusFilter}
              options={[
                { value: "ALL", label: "All Statuses" },
                { value: "PUBLISHED", label: "Published" },
                { value: "DRAFT", label: "Draft" },
                { value: "CANCELLED", label: "Cancelled" },
              ]}
              className="w-full sm:w-44"
            />

            <div className="flex-1">
              <label
                htmlFor="org-event-search-input"
                className="block text-[11px] font-bold uppercase tracking-wider text-ink-muted mb-1.5"
              >
                Search
              </label>
              <input
                id="org-event-search-input"
                type="text"
                placeholder="Filter by event title..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="field-v2 bg-paper text-xs py-2.5"
              />
            </div>
          </div>
        </div>

        {/* Events List */}
        {loading ? (
          <div className="space-y-4 animate-pulse">
            {[1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-32 bg-paper-deep rounded-sm border border-line"
              />
            ))}
          </div>
        ) : events.length > 0 ? (
          <div className="space-y-4">
            {events.map((event) => {
              const totalCap = event.ticketTypes.reduce(
                (acc, t) => acc + t.totalCapacity,
                0
              );
              const availCap = event.ticketTypes.reduce(
                (acc, t) => acc + t.availableCapacity,
                0
              );

              return (
                <div
                  key={event.id}
                  className="card-v2 bg-paper p-5 sm:p-6 transition-all flex flex-col md:flex-row md:items-center justify-between gap-5"
                >
                  <div className="flex items-start gap-4 flex-1">
                    {/* Thumbnail */}
                    <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-sm bg-paper-deep border border-line flex-shrink-0 overflow-hidden relative">
                      {event.bannerUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          key={event.bannerUrl}
                          src={event.bannerUrl}
                          alt={event.title}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-2xl text-ink-faint">
                          🎟️
                        </div>
                      )}
                    </div>

                    {/* Metadata */}
                    <div className="space-y-1.5 flex-1 min-w-0">
                      <div className="flex items-center gap-2.5 flex-wrap">
                        <Link
                          href={`/organizer/events/${event.id}`}
                          className="font-display font-bold text-ink hover:text-accent text-lg transition-colors truncate"
                        >
                          {event.title}
                        </Link>
                        <span className={getStatusBadge(event.status)}>
                          {event.status}
                        </span>
                        <span className="badge-v2 badge-v2--neutral">
                          {event.category}
                        </span>
                      </div>

                      <div className="text-xs text-ink-muted flex flex-wrap items-center gap-x-4 gap-y-1">
                        <span>
                          📅 {formatEventDateTime(event.startsAt)}
                        </span>
                        <span>
                          {event.isOnline
                            ? "🌐 Virtual Broadcast"
                            : `📍 ${[event.venue, event.city].filter(Boolean).join(", ") || "Venue TBA"}`}
                        </span>
                        <span>
                          🎟️ {formatCount(availCap)} / {formatCount(totalCap)} tickets available
                        </span>
                      </div>

                      <div className="pt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-muted">
                        <span className="font-bold text-ink">
                          Sold: {formatCount(event.sales?.ticketsSold ?? 0)} ticket(s)
                        </span>
                        <span>•</span>
                        <span className="font-bold text-positive">
                          Total Sold: {formatKoboNgn(event.sales?.grossSalesKobo)}
                        </span>
                        <span>•</span>
                        <span className="font-semibold text-ink-soft">
                          Your Proceeds: {formatKoboNgn(event.sales?.organizerProceedsKobo)}
                        </span>
                        <span>•</span>
                        <span>
                          {event.ticketTypes.length} Tier(s)
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Action Buttons */}
                  <div className="flex items-center gap-2 self-end md:self-center flex-shrink-0">
                    <button
                      onClick={() =>
                        handleStatusToggle(event.id, event.status)
                      }
                      disabled={actionLoading === event.id}
                      className={`btn-v2 btn-v2--sm ${
                        event.status === "PUBLISHED"
                          ? "btn-v2--outline"
                          : "btn-v2--primary"
                      }`}
                    >
                      {actionLoading === event.id
                        ? "Saving..."
                        : event.status === "PUBLISHED"
                        ? "Unpublish (Draft)"
                        : "Publish Event"}
                    </button>

                    <Link
                      href={`/organizer/events/${event.id}`}
                      className="btn-v2 btn-v2--outline btn-v2--sm"
                    >
                      Manage
                    </Link>

                    <Link
                      href={`/organizer/events/${event.id}/edit`}
                      className="btn-v2 btn-v2--ghost btn-v2--sm"
                    >
                      Edit
                    </Link>

                    {event.status === "PUBLISHED" && (
                      <Link
                        href={`/events/${event.slug}`}
                        target="_blank"
                        className="btn-v2 btn-v2--ghost btn-v2--sm"
                        title="View Live Public Event"
                      >
                        ↗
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
        ) : (
          <div className="text-center py-16 px-4 card-v2 bg-paper-alt border-dashed">
            <div className="text-4xl mb-3">🎪</div>
            <h3 className="font-display text-base font-bold text-ink">
              No Events Found
            </h3>
            <p className="text-xs text-ink-muted mt-1 max-w-sm mx-auto">
              No events match your current status filter or search query.
            </p>
            <div className="mt-4">
              <Link
                href="/organizer/events/new"
                className="btn-v2 btn-v2--primary btn-v2--sm"
              >
                Create New Event
              </Link>
            </div>
          </div>
        )}
    </OrganizerShell>
  );
}

export default function OrganizerEventsListPage() {
  return (
    <Suspense
      fallback={
        <OrganizerShell title="All Events" description="Loading events...">
          <div className="h-32 bg-paper-deep rounded-sm animate-pulse" />
        </OrganizerShell>
      }
    >
      <OrganizerEventsListContent />
    </Suspense>
  );
}
