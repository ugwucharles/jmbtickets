"use client";

import { use, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AdminShell } from "@/components/admin/admin-shell";
import { AddressAutocomplete } from "@/components/events/address-autocomplete";
import { BannerUploadField } from "@/components/events/banner-upload-field";
import {
  DEFAULT_TABLE_PAGE_SIZE,
  paginateRows,
  TablePagination,
} from "@/components/ui/table-pagination";
import { htmlToPlainText } from "@/lib/html-text";
import { useAuthSession } from "@/lib/auth/use-auth-session";
import { EVENT_CATEGORIES } from "@/constants";
import {
  formatCount,
  formatEventDateTime,
  formatMoney,
  fromLagosDatetimeLocal,
  toLagosDatetimeLocal,
} from "@/lib/format";

interface TicketType {
  id: string;
  name: string;
  description?: string | null;
  price: string;
  currency: string;
  totalCapacity: number;
  availableCapacity: number;
  reservedCapacity: number;
  minPerBooking: number;
  maxPerBooking: number;
  isActive: boolean;
}

interface AdminEventDetail {
  id: string;
  title: string;
  slug: string;
  description?: string | null;
  category: string;
  venue?: string | null;
  address?: string | null;
  city?: string | null;
  country?: string | null;
  isOnline: boolean;
  onlineStreamUrl?: string | null;
  startsAt: string;
  endsAt: string;
  dateType?: "single" | "multiple";
  eventDates?: Array<{ id?: string; startsAt: string; endsAt: string }>;
  earlyBirdDiscount?: {
    enabled: boolean;
    discountType: "fixed" | "percentage";
    amount: number;
    endsAt: string;
  } | null;
  ticketInstructions?: string | null;
  countdownEnabled?: boolean;
  bannerUrl?: string | null;
  currency: string;
  feePayer: "CUSTOMER_PAYS" | "ORGANIZER_PAYS";
  status: "DRAFT" | "PUBLISHED" | "SUSPENDED" | "CANCELLED" | "COMPLETED" | "ARCHIVED";
  organizer: {
    id: string;
    organizationName: string;
    slug: string;
    isVerified: boolean;
    isSuspended: boolean;
  };
  ticketTypes: TicketType[];
  _count: {
    bookings: number;
    tickets: number;
  };
}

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

export default function AdminEventManagePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id: eventId } = use(params);
  const { user } = useAuthSession();

  const [event, setEvent] = useState<AdminEventDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);
  const [statusLoading, setStatusLoading] = useState(false);

  // Event details edit form state
  const [showEventEditor, setShowEventEditor] = useState(false);
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("General");
  const [feePayer, setFeePayer] = useState<"CUSTOMER_PAYS" | "ORGANIZER_PAYS">(
    "CUSTOMER_PAYS"
  );
  const [description, setDescription] = useState("");
  const [venue, setVenue] = useState("");
  const [address, setAddress] = useState("");
  const [city, setCity] = useState("");
  const [country, setCountry] = useState("");
  const [isOnline, setIsOnline] = useState(false);
  const [onlineStreamUrl, setOnlineStreamUrl] = useState("");
  const [dateType, setDateType] = useState<"single" | "multiple">("single");
  const [startsAt, setStartsAt] = useState("");
  const [endsAt, setEndsAt] = useState("");
  const [eventDates, setEventDates] = useState<Array<{ startsAt: string; endsAt: string }>>([
    { startsAt: "", endsAt: "" },
  ]);
  const [earlyBirdEnabled, setEarlyBirdEnabled] = useState(false);
  const [earlyBirdType, setEarlyBirdType] = useState<"fixed" | "percentage">("fixed");
  const [earlyBirdAmount, setEarlyBirdAmount] = useState("5000");
  const [earlyBirdEndsAt, setEarlyBirdEndsAt] = useState("");
  const [ticketInstructions, setTicketInstructions] = useState("");
  const [countdownEnabled, setCountdownEnabled] = useState(true);
  const [bannerUrl, setBannerUrl] = useState("");
  const [bannerUploading, setBannerUploading] = useState(false);
  const [savingEvent, setSavingEvent] = useState(false);

  // Ticket modal state
  const [ticketModalOpen, setTicketModalOpen] = useState(false);
  const [editingTicket, setEditingTicket] = useState<TicketType | null>(null);
  const [ticketName, setTicketName] = useState("");
  const [ticketDescription, setTicketDescription] = useState("");
  const [ticketPrice, setTicketPrice] = useState("0");
  const [ticketCapacity, setTicketCapacity] = useState("100");
  const [ticketMin, setTicketMin] = useState("1");
  const [ticketMax, setTicketMax] = useState("10");
  const [ticketActive, setTicketActive] = useState(true);
  const [savingTicket, setSavingTicket] = useState(false);
  const [ticketError, setTicketError] = useState<string | null>(null);
  const [tiersPage, setTiersPage] = useState(1);
  const [availableCategories, setAvailableCategories] = useState<string[]>([
    ...EVENT_CATEGORIES,
  ]);

  useEffect(() => {
    fetch("/api/categories", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (json?.success && Array.isArray(json.data?.categories) && json.data.categories.length > 0) {
          setAvailableCategories(json.data.categories);
        }
      })
      .catch(() => undefined);
  }, []);

  const populateEventForm = useCallback((ev: AdminEventDetail) => {
    setTitle(ev.title);
    setCategory(ev.category || "General");
    setFeePayer(ev.feePayer || "CUSTOMER_PAYS");
    setDescription(htmlToPlainText(ev.description));
    setVenue(ev.venue || "");
    setAddress(ev.address || "");
    setCity(ev.city || "");
    setCountry(ev.country || "");
    setIsOnline(ev.isOnline);
    setOnlineStreamUrl(ev.onlineStreamUrl || "");
    setStartsAt(toLagosDatetimeLocal(ev.startsAt));
    setEndsAt(toLagosDatetimeLocal(ev.endsAt));
    setDateType(ev.dateType === "multiple" ? "multiple" : "single");
    if (Array.isArray(ev.eventDates) && ev.eventDates.length > 0) {
      setEventDates(
        ev.eventDates.map((d) => ({
          startsAt: toLagosDatetimeLocal(d.startsAt),
          endsAt: toLagosDatetimeLocal(d.endsAt),
        }))
      );
    } else {
      setEventDates([
        {
          startsAt: toLagosDatetimeLocal(ev.startsAt),
          endsAt: toLagosDatetimeLocal(ev.endsAt),
        },
      ]);
    }
    if (ev.earlyBirdDiscount) {
      setEarlyBirdEnabled(Boolean(ev.earlyBirdDiscount.enabled));
      setEarlyBirdType(
        ev.earlyBirdDiscount.discountType === "percentage"
          ? "percentage"
          : "fixed"
      );
      setEarlyBirdAmount(String(ev.earlyBirdDiscount.amount || 5000));
      if (ev.earlyBirdDiscount.endsAt) {
        setEarlyBirdEndsAt(toLagosDatetimeLocal(ev.earlyBirdDiscount.endsAt));
      }
    } else {
      setEarlyBirdEnabled(false);
    }
    setTicketInstructions(ev.ticketInstructions || "");
    setCountdownEnabled(ev.countdownEnabled !== false);
    setBannerUrl(ev.bannerUrl || "");
  }, []);

  const fetchEvent = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/organizer/events/${encodeURIComponent(eventId)}`, {
        credentials: "include",
        cache: "no-store",
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error?.message || "Failed to load event details.");
      }
      setEvent(json.data);
      populateEventForm(json.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load event.");
    } finally {
      setLoading(false);
    }
  }, [eventId, populateEventForm]);

  useEffect(() => {
    void fetchEvent();
  }, [fetchEvent]);

  const handleStatusChange = async (nextStatus: AdminEventDetail["status"]) => {
    setStatusLoading(true);
    setFeedback(null);
    try {
      const res = await fetch(
        `/api/organizer/events/${encodeURIComponent(eventId)}/status`,
        {
          method: "PATCH",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: nextStatus }),
        }
      );
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error?.message || "Failed to update event status.");
      }
      setFeedback({
        type: "success",
        message: `Event status updated to ${nextStatus}.`,
      });
      await fetchEvent();
    } catch (err) {
      setFeedback({
        type: "error",
        message: err instanceof Error ? err.message : "Status update failed.",
      });
    } finally {
      setStatusLoading(false);
    }
  };

  const handleSaveEventDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!event) return;
    setSavingEvent(true);
    setFeedback(null);

    try {
      let resolvedStartsAtIso = "";
      let resolvedEndsAtIso = "";
      let normalizedMultiDates: Array<{ id?: string; startsAt: string; endsAt: string }> = [];

      if (dateType === "multiple") {
        const validRows = eventDates.filter((r) => r.startsAt && r.endsAt);
        if (validRows.length === 0) {
          throw new Error("Please configure at least one start and end date row.");
        }
        normalizedMultiDates = validRows.map((row, idx) => {
          const sIso = fromLagosDatetimeLocal(row.startsAt);
          const eIso = fromLagosDatetimeLocal(row.endsAt);
          if (new Date(eIso) <= new Date(sIso)) {
            throw new Error(`Date row #${idx + 1}: end time must be after start time.`);
          }
          return { id: `date-${idx + 1}`, startsAt: sIso, endsAt: eIso };
        });
        normalizedMultiDates.sort(
          (a, b) => new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime()
        );
        resolvedStartsAtIso = normalizedMultiDates[0].startsAt;
        resolvedEndsAtIso = normalizedMultiDates.reduce(
          (latest, r) =>
            new Date(r.endsAt).getTime() > new Date(latest).getTime()
              ? r.endsAt
              : latest,
          normalizedMultiDates[0].endsAt
        );
      } else {
        if (startsAt) resolvedStartsAtIso = fromLagosDatetimeLocal(startsAt);
        if (endsAt) resolvedEndsAtIso = fromLagosDatetimeLocal(endsAt);
      }

      if (earlyBirdEnabled && !earlyBirdEndsAt) {
        throw new Error("Please select an Early Bird discount end date & time.");
      }

      const payload: Record<string, unknown> = {
        title: title.trim(),
        category,
        feePayer,
        description: description.trim() || null,
        isOnline,
        venue: isOnline ? null : venue.trim() || null,
        address: isOnline ? null : address.trim() || null,
        city: isOnline ? null : city.trim() || null,
        country: isOnline ? null : country.trim() || null,
        onlineStreamUrl: isOnline ? onlineStreamUrl.trim() || null : null,
        dateType,
        eventDates: dateType === "multiple" ? normalizedMultiDates : [],
        earlyBirdDiscount: {
          enabled: earlyBirdEnabled,
          discountType: earlyBirdType,
          amount: Number(earlyBirdAmount) || 0,
          endsAt: earlyBirdEndsAt
            ? fromLagosDatetimeLocal(earlyBirdEndsAt)
            : resolvedStartsAtIso || event.startsAt,
        },
        ticketInstructions: ticketInstructions.trim() || null,
        countdownEnabled: dateType === "multiple" ? false : countdownEnabled,
        bannerUrl: bannerUrl.trim() || null,
      };
      if (resolvedStartsAtIso) payload.startsAt = resolvedStartsAtIso;
      if (resolvedEndsAtIso) payload.endsAt = resolvedEndsAtIso;

      const res = await fetch(`/api/organizer/events/${encodeURIComponent(eventId)}`, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error?.message || "Failed to update event details.");
      }
      setEvent(json.data);
      populateEventForm(json.data);
      setShowEventEditor(false);
      setFeedback({
        type: "success",
        message: "Event details saved successfully.",
      });
      if (typeof window !== "undefined") {
        window.requestAnimationFrame(() => {
          window.requestAnimationFrame(() => {
            window.scrollTo({ top: 0, left: 0, behavior: "smooth" });
          });
        });
      }
    } catch (err) {
      setFeedback({
        type: "error",
        message: err instanceof Error ? err.message : "Failed to save event.",
      });
    } finally {
      setSavingEvent(false);
    }
  };

  const openTicketModal = (ticket?: TicketType) => {
    setTicketError(null);
    if (ticket) {
      setEditingTicket(ticket);
      setTicketName(ticket.name);
      setTicketDescription(ticket.description || "");
      setTicketPrice(String(parseFloat(ticket.price)));
      setTicketCapacity(String(Math.max(1, ticket.totalCapacity)));
      setTicketMin(String(ticket.minPerBooking));
      setTicketMax(String(ticket.maxPerBooking));
      setTicketActive(ticket.isActive);
    } else {
      setEditingTicket(null);
      setTicketName("");
      setTicketDescription("");
      setTicketPrice("10000");
      setTicketCapacity("100");
      setTicketMin("1");
      setTicketMax("10");
      setTicketActive(true);
    }
    setTicketModalOpen(true);
  };

  const handleSaveTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    setTicketError(null);
    setSavingTicket(true);

    try {
      const parsedPrice = Number(ticketPrice);
      const parsedCap = parseInt(ticketCapacity, 10);
      const parsedMin = parseInt(ticketMin, 10);
      const parsedMax = parseInt(ticketMax, 10);

      if (!Number.isFinite(parsedPrice) || parsedPrice < 0) {
        throw new Error("Please enter a valid non-negative price.");
      }
      if (!Number.isInteger(parsedCap) || parsedCap < 1) {
        throw new Error("Total capacity must be at least 1.");
      }

      const payload: Record<string, unknown> = {
        name: ticketName.trim(),
        description: ticketDescription.trim() || null,
        price: parsedPrice,
        currency: event?.currency || "NGN",
        totalCapacity: parsedCap,
        minPerBooking: Number.isInteger(parsedMin) && parsedMin >= 1 ? parsedMin : 1,
        maxPerBooking: Number.isInteger(parsedMax) && parsedMax >= 1 ? parsedMax : 10,
        isActive: ticketActive,
      };
      if (editingTicket) {
        payload.id = editingTicket.id;
      }

      const res = await fetch(
        `/api/organizer/events/${encodeURIComponent(eventId)}/tickets`,
        {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        }
      );
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error?.message || "Failed to save ticket tier.");
      }

      setTicketModalOpen(false);
      setFeedback({
        type: "success",
        message: editingTicket
          ? `Updated ticket tier "${ticketName.trim()}".`
          : `Added ticket tier "${ticketName.trim()}".`,
      });
      await fetchEvent();
    } catch (err) {
      setTicketError(err instanceof Error ? err.message : "Failed to save ticket tier.");
    } finally {
      setSavingTicket(false);
    }
  };

  const handleDeleteTicket = async (tier: TicketType) => {
    if (
      !confirm(
        `Remove or deactivate ticket tier "${tier.name}"? Existing sold tickets will remain unaffected.`
      )
    ) {
      return;
    }

    setFeedback(null);
    try {
      const res = await fetch(
        `/api/organizer/events/${encodeURIComponent(eventId)}/tickets/${encodeURIComponent(
          tier.id
        )}`,
        {
          method: "DELETE",
          credentials: "include",
        }
      );
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error?.message || "Failed to remove ticket tier.");
      }
      setFeedback({
        type: "success",
        message: `Ticket tier "${tier.name}" removed/deactivated.`,
      });
      await fetchEvent();
    } catch (err) {
      setFeedback({
        type: "error",
        message: err instanceof Error ? err.message : "Failed to remove ticket tier.",
      });
    }
  };

  const activeTiers = (event?.ticketTypes || []).filter((t) => t.isActive);
  const totalActiveCap = activeTiers.reduce((sum, t) => sum + t.totalCapacity, 0);
  const availActiveCap = activeTiers.reduce((sum, t) => sum + t.availableCapacity, 0);

  return (
    <AdminShell
      title={event ? event.title : "Manage Event"}
      description={
        event ? (
          <div className="space-y-1.5">
            <p>
              Hosted by {event.organizer.organizationName} · Edit tickets,
              pricing, and event information.
            </p>
            {event.status === "PUBLISHED" && (
              <Link
                href={`/events/${event.slug}`}
                target="_blank"
                className="inline-flex items-center gap-1 text-sm font-semibold text-accent hover:text-accent-hover hover:underline"
              >
                View Live Page ↗
              </Link>
            )}
          </div>
        ) : (
          "Loading event management workspace..."
        )
      }
    >
      {feedback && (
        <div
          className={`p-3.5 rounded-sm text-xs flex items-center justify-between ${
            feedback.type === "success"
              ? "bg-positive/10 border border-positive/30 text-positive"
              : "bg-critical/10 border border-critical/30 text-critical"
          }`}
        >
          <span>{feedback.message}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="font-bold hover:opacity-75"
          >
            ✕
          </button>
        </div>
      )}

      {loading ? (
        <div className="space-y-4 animate-pulse">
          <div className="h-36 bg-paper-deep rounded-sm border border-line" />
          <div className="h-64 bg-paper-deep rounded-sm border border-line" />
        </div>
      ) : error || !event ? (
        <div className="card-v2 bg-paper p-8 text-center space-y-3">
          <p className="text-sm text-critical font-semibold">
            {error || "Event not found."}
          </p>
          <Link href="/admin/events" className="btn-v2 btn-v2--primary btn-v2--sm">
            Back to Manage Events
          </Link>
        </div>
      ) : (
        <>
          {/* Summary & Status Actions */}
          <div className="card-v2 bg-paper p-5 sm:p-6 space-y-5">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="flex items-start gap-4">
                {event.bannerUrl && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={event.bannerUrl}
                    alt={event.title}
                    className="w-16 h-16 sm:w-20 sm:h-20 rounded-sm object-cover border border-line shrink-0"
                  />
                )}
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={getStatusBadge(event.status)}>{event.status}</span>
                    <span className="badge-v2 badge-v2--neutral">{event.category}</span>
                    <span className="badge-v2 badge-v2--neutral">
                      Fee: {event.feePayer === "CUSTOMER_PAYS" ? "Buyer Pays" : "Organizer Pays"}
                    </span>
                  </div>
                  <p className="text-xs text-ink-muted">
                    📅 {formatEventDateTime(event.startsAt)} –{" "}
                    {formatEventDateTime(event.endsAt)} (WAT)
                  </p>
                  <p className="text-xs text-ink-muted">
                    {event.isOnline
                      ? "🌐 Online Event"
                      : `📍 ${[event.venue, event.address, event.city, event.country]
                          .filter(Boolean)
                          .join(", ") || "Venue TBA"}`}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {user?.role === "SUPER_ADMIN" && event.status === "PUBLISHED" && (
                  <Link
                    href={`/admin/mail?promoteEventId=${encodeURIComponent(event.id)}`}
                    className="btn-v2 btn-v2--primary btn-v2--sm"
                  >
                    Promote by Email
                  </Link>
                )}

                <button
                  type="button"
                  onClick={() => setShowEventEditor((prev) => !prev)}
                  className="btn-v2 btn-v2--outline btn-v2--sm"
                >
                  {showEventEditor ? "Close Event Editor" : "Edit Event Info"}
                </button>

                {event.status !== "PUBLISHED" && (
                  <button
                    type="button"
                    disabled={statusLoading}
                    onClick={() => void handleStatusChange("PUBLISHED")}
                    className="btn-v2 btn-v2--primary btn-v2--sm"
                  >
                    Publish
                  </button>
                )}

                {event.status === "PUBLISHED" && (
                  <button
                    type="button"
                    disabled={statusLoading}
                    onClick={() => void handleStatusChange("DRAFT")}
                    className="btn-v2 btn-v2--outline btn-v2--sm"
                  >
                    Unpublish
                  </button>
                )}

                {event.status !== "SUSPENDED" && (
                  <button
                    type="button"
                    disabled={statusLoading}
                    onClick={() => {
                      if (confirm("Suspend this event? It will be hidden from public sales.")) {
                        void handleStatusChange("SUSPENDED");
                      }
                    }}
                    className="btn-v2 btn-v2--ghost btn-v2--sm text-critical hover:text-critical"
                  >
                    Suspend
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-4 border-t border-line text-xs">
              <div>
                <span className="text-ink-muted block">Active Ticket Tiers</span>
                <span className="font-bold text-ink text-sm mt-0.5 block">
                  {formatCount(activeTiers.length)}
                </span>
              </div>
              <div>
                <span className="text-ink-muted block">Active Capacity</span>
                <span className="font-bold text-ink text-sm mt-0.5 block">
                  {formatCount(availActiveCap)} / {formatCount(totalActiveCap)} avail
                </span>
              </div>
              <div>
                <span className="text-ink-muted block">Total Bookings</span>
                <span className="font-bold text-ink text-sm mt-0.5 block">
                  {formatCount(event._count.bookings)}
                </span>
              </div>
              <div>
                <span className="text-ink-muted block">Tickets Issued</span>
                <span className="font-bold text-ink text-sm mt-0.5 block">
                  {formatCount(event._count.tickets)}
                </span>
              </div>
            </div>
          </div>

          {/* Collapsible Event Info Editor */}
          {showEventEditor && (
            <form
              onSubmit={handleSaveEventDetails}
              className="card-v2 bg-paper p-5 sm:p-6 space-y-5"
            >
              <div className="border-b border-line pb-3">
                <h2 className="font-display text-lg font-bold text-ink">
                  Edit Event Information
                </h2>
                <p className="text-xs text-ink-muted">
                  Changes apply immediately to the live event page.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label className="label-v2 text-xs">Event Title *</label>
                  <input
                    type="text"
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    className="field-v2 bg-paper text-sm"
                  />
                </div>

                <div>
                  <label className="label-v2 text-xs">Category</label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="field-v2 bg-paper text-sm"
                  >
                    {[...new Set([category, ...availableCategories])].map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="label-v2 text-xs">
                    Platform Commission Fee Payer
                  </label>
                  <select
                    value={feePayer}
                    onChange={(e) =>
                      setFeePayer(
                        e.target.value as "CUSTOMER_PAYS" | "ORGANIZER_PAYS"
                      )
                    }
                    className="field-v2 bg-paper text-sm"
                  >
                    <option value="CUSTOMER_PAYS">
                      Customer Pays Fee (Ticket Price + 5% + ₦100)
                    </option>
                    <option value="ORGANIZER_PAYS">
                      Organizer Pays Fee (5% + ₦100 deducted from proceeds)
                    </option>
                  </select>
                </div>

                <div className="sm:col-span-2 flex items-center pb-1">
                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-ink cursor-pointer">
                    <input
                      type="checkbox"
                      checked={isOnline}
                      onChange={(e) => setIsOnline(e.target.checked)}
                    />
                    Online / Virtual Event
                  </label>
                </div>

                <div className="sm:col-span-2 pt-2 border-t border-line space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <span className="label-v2 text-xs mb-0.5">Date Type</span>
                      <p className="text-[11px] text-ink-muted">
                        Choose Single Date or Multiple Dates (shows a &ldquo;Select Date&rdquo; dropdown on the ticket card).
                      </p>
                    </div>
                    <div className="inline-flex rounded-sm border border-line bg-paper-alt p-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => setDateType("single")}
                        className={`px-3 py-1.5 rounded-xs text-xs font-bold transition-colors cursor-pointer ${
                          dateType === "single"
                            ? "bg-ink text-paper"
                            : "text-ink-muted hover:text-ink"
                        }`}
                      >
                        Single
                      </button>
                      <button
                        type="button"
                        onClick={() => setDateType("multiple")}
                        className={`px-3 py-1.5 rounded-xs text-xs font-bold transition-colors cursor-pointer ${
                          dateType === "multiple"
                            ? "bg-ink text-paper"
                            : "text-ink-muted hover:text-ink"
                        }`}
                      >
                        Multiple
                      </button>
                    </div>
                  </div>

                  {dateType === "single" ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="label-v2 text-xs">Starts At *</label>
                        <input
                          type="datetime-local"
                          required
                          value={startsAt}
                          onChange={(e) => setStartsAt(e.target.value)}
                          className="field-v2 bg-paper text-sm"
                        />
                      </div>

                      <div>
                        <label className="label-v2 text-xs">Ends At *</label>
                        <input
                          type="datetime-local"
                          required
                          value={endsAt}
                          onChange={(e) => setEndsAt(e.target.value)}
                          className="field-v2 bg-paper text-sm"
                        />
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {eventDates.map((row, idx) => (
                        <div
                          key={idx}
                          className="p-3 rounded-sm border border-line bg-paper-warm grid grid-cols-1 sm:grid-cols-12 gap-3 items-end"
                        >
                          <div className="sm:col-span-5">
                            <label className="label-v2 text-xs">
                              Day #{idx + 1} Starts At *
                            </label>
                            <input
                              type="datetime-local"
                              required
                              value={row.startsAt}
                              onChange={(e) =>
                                setEventDates((prev) =>
                                  prev.map((item, i) =>
                                    i === idx
                                      ? { ...item, startsAt: e.target.value }
                                      : item
                                  )
                                )
                              }
                              className="field-v2 bg-paper text-xs"
                            />
                          </div>
                          <div className="sm:col-span-5">
                            <label className="label-v2 text-xs">
                              Day #{idx + 1} Ends At *
                            </label>
                            <input
                              type="datetime-local"
                              required
                              value={row.endsAt}
                              onChange={(e) =>
                                setEventDates((prev) =>
                                  prev.map((item, i) =>
                                    i === idx
                                      ? { ...item, endsAt: e.target.value }
                                      : item
                                  )
                                )
                              }
                              className="field-v2 bg-paper text-xs"
                            />
                          </div>
                          <div className="sm:col-span-2 flex justify-end">
                            {eventDates.length > 1 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setEventDates((prev) =>
                                    prev.filter((_, i) => i !== idx)
                                  )
                                }
                                className="btn-v2 btn-v2--ghost btn-v2--sm text-critical hover:text-critical"
                              >
                                Remove
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                      <button
                        type="button"
                        onClick={() =>
                          setEventDates((prev) => [
                            ...prev,
                            { startsAt: startsAt || "", endsAt: endsAt || "" },
                          ])
                        }
                        className="btn-v2 btn-v2--ghost btn-v2--sm"
                      >
                        + Add Date Row
                      </button>
                    </div>
                  )}
                </div>

                <div className="sm:col-span-2 pt-2 border-t border-line space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <span className="label-v2 text-xs mb-0.5">
                        Early Bird Discount
                      </span>
                      <p className="text-[11px] text-ink-muted">
                        Automatically discount paid ticket prices until the cutoff date &amp; time.
                      </p>
                    </div>
                    <div className="inline-flex rounded-sm border border-line bg-paper-alt p-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => setEarlyBirdEnabled(false)}
                        className={`px-3 py-1.5 rounded-xs text-xs font-bold transition-colors cursor-pointer ${
                          !earlyBirdEnabled
                            ? "bg-ink text-paper"
                            : "text-ink-muted hover:text-ink"
                        }`}
                      >
                        Disable
                      </button>
                      <button
                        type="button"
                        onClick={() => setEarlyBirdEnabled(true)}
                        className={`px-3 py-1.5 rounded-xs text-xs font-bold transition-colors cursor-pointer ${
                          earlyBirdEnabled
                            ? "bg-ink text-paper"
                            : "text-ink-muted hover:text-ink"
                        }`}
                      >
                        Enable
                      </button>
                    </div>
                  </div>

                  {earlyBirdEnabled && (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3 rounded-sm border border-line bg-paper-warm">
                      <div>
                        <label className="label-v2 text-xs">Discount Type</label>
                        <select
                          value={earlyBirdType}
                          onChange={(e) =>
                            setEarlyBirdType(
                              e.target.value === "percentage"
                                ? "percentage"
                                : "fixed"
                            )
                          }
                          className="field-v2 bg-paper text-xs"
                        >
                          <option value="fixed">Fixed (₦ off)</option>
                          <option value="percentage">Percentage (% off)</option>
                        </select>
                      </div>
                      <div>
                        <label className="label-v2 text-xs">
                          Amount ({earlyBirdType === "percentage" ? "%" : "₦"})
                        </label>
                        <input
                          type="number"
                          min="1"
                          max={earlyBirdType === "percentage" ? "99" : undefined}
                          step="any"
                          value={earlyBirdAmount}
                          onChange={(e) => setEarlyBirdAmount(e.target.value)}
                          className="field-v2 bg-paper text-xs"
                        />
                      </div>
                      <div>
                        <label className="label-v2 text-xs">
                          Discount Ends At
                        </label>
                        <input
                          type="datetime-local"
                          value={earlyBirdEndsAt}
                          onChange={(e) => setEarlyBirdEndsAt(e.target.value)}
                          className="field-v2 bg-paper text-xs"
                        />
                      </div>
                    </div>
                  )}
                </div>

                {isOnline ? (
                  <div className="sm:col-span-2">
                    <label className="label-v2 text-xs">Online Stream / Meeting URL</label>
                    <input
                      type="url"
                      value={onlineStreamUrl}
                      onChange={(e) => setOnlineStreamUrl(e.target.value)}
                      placeholder="https://..."
                      className="field-v2 bg-paper text-sm"
                    />
                  </div>
                ) : (
                  <>
                    <div>
                      <label className="label-v2 text-xs">Venue Name</label>
                      <input
                        type="text"
                        value={venue}
                        onChange={(e) => setVenue(e.target.value)}
                        className="field-v2 bg-paper text-sm"
                      />
                    </div>
                    <div>
                      <label className="label-v2 text-xs">Address</label>
                      <AddressAutocomplete
                        value={address}
                        onChange={setAddress}
                        onSelectLocation={(loc) => {
                          if (loc.city) setCity(loc.city);
                          if (loc.country) setCountry(loc.country);
                        }}
                        className="field-v2 bg-paper text-sm"
                      />
                    </div>
                    <div>
                      <label className="label-v2 text-xs">City</label>
                      <input
                        type="text"
                        value={city}
                        onChange={(e) => setCity(e.target.value)}
                        className="field-v2 bg-paper text-sm"
                      />
                    </div>
                    <div>
                      <label className="label-v2 text-xs">Country</label>
                      <input
                        type="text"
                        value={country}
                        onChange={(e) => setCountry(e.target.value)}
                        className="field-v2 bg-paper text-sm"
                      />
                    </div>
                  </>
                )}

                <div className="sm:col-span-2">
                  <label className="label-v2 text-xs">Description</label>
                  <textarea
                    rows={5}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    className="field-v2 bg-paper text-sm"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="label-v2 text-xs">
                    Ticket Instructions / Gate Rules (Printed on E-Ticket PDF)
                  </label>
                  <textarea
                    rows={3}
                    value={ticketInstructions}
                    onChange={(e) => setTicketInstructions(e.target.value)}
                    placeholder={`• Present your ticket (digital or printed) at the entrance.\n• Arrive 30–60 minutes before the event starts.\n• Dress code / special gate instructions...`}
                    className="field-v2 bg-paper text-xs"
                  />
                  <p className="text-[11px] text-ink-muted mt-1">
                    Printed inside the &ldquo;Important Information&rdquo; box at the bottom of every customer&apos;s E-Ticket PDF (leave blank for default instructions).
                  </p>
                </div>

                <div className="sm:col-span-2">
                  <BannerUploadField
                    value={bannerUrl}
                    onChange={setBannerUrl}
                    onUploadingChange={setBannerUploading}
                    disabled={savingEvent}
                  />
                </div>

                <div className="sm:col-span-2 pt-2 border-t border-line flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <span className="label-v2 text-xs mb-0.5">
                      Countdown Status
                    </span>
                    <p className="text-[11px] text-ink-muted">
                      Display the live countdown timer on the public event page and event cards.
                    </p>
                  </div>
                  <div className="inline-flex rounded-sm border border-line bg-paper-alt p-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setCountdownEnabled(true)}
                      className={`px-3 py-1.5 rounded-xs text-xs font-bold transition-colors cursor-pointer ${
                        countdownEnabled
                          ? "bg-ink text-paper"
                          : "text-ink-muted hover:text-ink"
                      }`}
                    >
                      Active
                    </button>
                    <button
                      type="button"
                      onClick={() => setCountdownEnabled(false)}
                      className={`px-3 py-1.5 rounded-xs text-xs font-bold transition-colors cursor-pointer ${
                        !countdownEnabled
                          ? "bg-ink text-paper"
                          : "text-ink-muted hover:text-ink"
                      }`}
                    >
                      Disabled
                    </button>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-line">
                <button
                  type="button"
                  onClick={() => {
                    populateEventForm(event);
                    setShowEventEditor(false);
                  }}
                  className="btn-v2 btn-v2--outline btn-v2--sm"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingEvent || bannerUploading}
                  className="btn-v2 btn-v2--primary btn-v2--sm"
                >
                  {bannerUploading
                    ? "Uploading Flyer..."
                    : savingEvent
                    ? "Saving..."
                    : "Save Event Details"}
                </button>
              </div>
            </form>
          )}

          {/* Tickets & Pricing Management */}
          <div className="card-v2 bg-paper p-5 sm:p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-line">
              <div>
                <h2 className="font-display text-lg sm:text-xl font-bold text-ink">
                  Tickets &amp; Pricing
                </h2>
                <p className="text-xs text-ink-muted mt-0.5">
                  Add, edit, price, activate/deactivate, or update available tickets for this event.
                </p>
              </div>
              <button
                type="button"
                onClick={() => openTicketModal()}
                className="btn-v2 btn-v2--primary btn-v2--sm shrink-0"
              >
                + Add Ticket
              </button>
            </div>

            {event.ticketTypes.length === 0 ? (
              <div className="text-center py-8 text-xs text-ink-muted">
                No ticket tiers configured for this event yet.
              </div>
            ) : (
              (() => {
                const pagedTiers = paginateRows(
                  event.ticketTypes,
                  tiersPage,
                  DEFAULT_TABLE_PAGE_SIZE
                );
                return (
                  <div className="space-y-3">
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead>
                          <tr className="border-b border-line text-ink-muted uppercase tracking-wider">
                            <th className="py-2.5 pr-4">Ticket Name</th>
                            <th className="py-2.5 pr-4">Price</th>
                            <th className="py-2.5 pr-4">Total Tickets</th>
                            <th className="py-2.5 pr-4">Available</th>
                            <th className="py-2.5 pr-4">Max / Customer</th>
                            <th className="py-2.5 pr-4">Status</th>
                            <th className="py-2.5 text-right">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-line">
                          {pagedTiers.items.map((tier) => (
                            <tr
                              key={tier.id}
                              className={
                                tier.isActive ? "" : "opacity-60 bg-paper-alt/50"
                              }
                            >
                              <td className="py-3.5 pr-4">
                                <p className="font-bold text-ink">{tier.name}</p>
                                {tier.description && (
                                  <p className="text-[11px] text-ink-muted mt-0.5">
                                    {tier.description}
                                  </p>
                                )}
                              </td>
                              <td className="py-3.5 pr-4 font-bold text-ink whitespace-nowrap">
                                {parseFloat(tier.price) === 0
                                  ? "Free"
                                  : formatMoney(tier.price, tier.currency)}
                              </td>
                              <td className="py-3.5 pr-4 font-semibold text-ink">
                                {formatCount(tier.totalCapacity)}
                              </td>
                              <td className="py-3.5 pr-4 font-bold text-positive">
                                {formatCount(tier.availableCapacity)}
                              </td>
                              <td className="py-3.5 pr-4 text-ink-muted whitespace-nowrap">
                                {tier.minPerBooking}–{tier.maxPerBooking}
                              </td>
                              <td className="py-3.5 pr-4">
                                <span
                                  className={`badge-v2 ${
                                    tier.isActive
                                      ? "badge-v2--positive"
                                      : "badge-v2--neutral"
                                  }`}
                                >
                                  {tier.isActive ? "Active" : "Inactive"}
                                </span>
                              </td>
                              <td className="py-3.5 text-right whitespace-nowrap space-x-2">
                                <button
                                  type="button"
                                  onClick={() => openTicketModal(tier)}
                                  className="btn-v2 btn-v2--outline btn-v2--sm py-1 px-2.5 text-xs"
                                >
                                  Edit
                                </button>
                                {tier.isActive && (
                                  <button
                                    type="button"
                                    onClick={() => void handleDeleteTicket(tier)}
                                    className="btn-v2 btn-v2--ghost btn-v2--sm py-1 px-2.5 text-xs text-critical hover:text-critical"
                                  >
                                    Remove
                                  </button>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <TablePagination
                      page={pagedTiers.page}
                      totalPages={pagedTiers.totalPages}
                      total={pagedTiers.total}
                      pageSize={pagedTiers.pageSize}
                      onPageChange={setTiersPage}
                      itemLabel="ticket tiers"
                      variant="inline"
                    />
                  </div>
                );
              })()
            )}
          </div>

          {/* Add / Edit Ticket Modal */}
          {ticketModalOpen && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
              <div className="card-v2 bg-paper w-full max-w-md p-6 space-y-4 shadow-xl max-h-[90vh] overflow-y-auto">
                <div className="flex items-center justify-between border-b border-line pb-3">
                  <h3 className="font-display text-lg font-bold text-ink">
                    {editingTicket ? "Edit Ticket" : "Add Ticket"}
                  </h3>
                  <button
                    type="button"
                    onClick={() => setTicketModalOpen(false)}
                    className="text-ink-muted hover:text-ink font-bold"
                  >
                    ✕
                  </button>
                </div>

                {ticketError && (
                  <div className="p-3 rounded-sm bg-critical/10 border border-critical/30 text-xs text-critical">
                    {ticketError}
                  </div>
                )}

                <form onSubmit={handleSaveTicket} className="space-y-4">
                  <div>
                    <label className="label-v2 text-xs">Ticket Name *</label>
                    <input
                      type="text"
                      required
                      value={ticketName}
                      onChange={(e) => setTicketName(e.target.value)}
                      placeholder="e.g. Regular, VIP, Table for 5"
                      className="field-v2 bg-paper text-sm"
                    />
                  </div>

                  <div>
                    <label className="label-v2 text-xs">Description (Optional)</label>
                    <input
                      type="text"
                      value={ticketDescription}
                      onChange={(e) => setTicketDescription(e.target.value)}
                      placeholder="Perks or access details..."
                      className="field-v2 bg-paper text-sm"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="label-v2 text-xs">
                        Price ({event.currency}) *
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        required
                        value={ticketPrice}
                        onChange={(e) => setTicketPrice(e.target.value)}
                        className="field-v2 bg-paper text-sm"
                      />
                      <span className="text-[11px] text-ink-muted mt-0.5 block">
                        0 for Free; paid tickets min ₦200
                      </span>
                    </div>
                    <div>
                      <label className="label-v2 text-xs">Available Tickets *</label>
                      <input
                        type="number"
                        min="1"
                        required
                        value={ticketCapacity}
                        onChange={(e) => setTicketCapacity(e.target.value)}
                        className="field-v2 bg-paper text-sm"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="label-v2 text-xs">Min per customer</label>
                      <input
                        type="number"
                        min="1"
                        required
                        value={ticketMin}
                        onChange={(e) => setTicketMin(e.target.value)}
                        className="field-v2 bg-paper text-sm"
                      />
                    </div>
                    <div>
                      <label className="label-v2 text-xs">Max ticket for each customer</label>
                      <input
                        type="number"
                        min="1"
                        max="100"
                        required
                        value={ticketMax}
                        onChange={(e) => setTicketMax(e.target.value)}
                        className="field-v2 bg-paper text-sm"
                      />
                    </div>
                  </div>

                  <label className="flex items-center gap-2 text-xs font-semibold text-ink cursor-pointer">
                    <input
                      type="checkbox"
                      checked={ticketActive}
                      onChange={(e) => setTicketActive(e.target.checked)}
                    />
                    Active (visible & purchasable on public event page)
                  </label>

                  <div className="flex items-center justify-end gap-2 pt-3 border-t border-line">
                    <button
                      type="button"
                      onClick={() => setTicketModalOpen(false)}
                      className="btn-v2 btn-v2--outline btn-v2--sm"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={savingTicket}
                      className="btn-v2 btn-v2--primary btn-v2--sm"
                    >
                      {savingTicket ? "Saving..." : "Save Ticket Tier"}
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}
        </>
      )}
    </AdminShell>
  );
}
