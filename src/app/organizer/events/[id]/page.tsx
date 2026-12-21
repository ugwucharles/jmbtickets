"use client";

import { useEffect, useState, use, useCallback } from "react";
import Link from "next/link";
import { Navbar } from "@/components/navigation/navbar";
import {
  DEFAULT_TABLE_PAGE_SIZE,
  paginateRows,
  TablePagination,
} from "@/components/ui/table-pagination";
import {
  formatCount,
  formatEventDateTime,
  formatMoney,
  fromLagosDatetimeLocal,
  toLagosDatetimeLocal,
} from "@/lib/format";
import {
  TicketTierDiscountBadge,
  TicketTierEarlyBirdFields,
  type TicketModalEarlyBirdMode,
} from "@/components/events/ticket-tier-early-bird-fields";
import {
  type EarlyBirdDiscountConfig,
  type EarlyBirdDiscountScope,
  validateEarlyBirdDiscountForPrice,
} from "@/lib/events/early-bird-pricing";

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
  salesStartAt?: string | null;
  salesEndAt?: string | null;
  isActive: boolean;
}

interface EventDetail {
  id: string;
  organizerId: string;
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
  bannerUrl?: string | null;
  status: "DRAFT" | "PUBLISHED" | "SUSPENDED" | "CANCELLED" | "COMPLETED";
  currency: string;
  earlyBirdDiscount?: EarlyBirdDiscountConfig | null;
  earlyBirdScope?: EarlyBirdDiscountScope;
  ticketTypeDiscounts?: Record<string, EarlyBirdDiscountConfig>;
  ticketTypes: TicketType[];
  organizer: {
    id: string;
    organizationName: string;
    slug: string;
  };
  _count: {
    bookings: number;
    tickets: number;
  };
}

export default function OrganizerEventDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const resolvedParams = use(params);
  const eventId = resolvedParams.id;

  const [event, setEvent] = useState<EventDetail | null>(null);
  const [tiersPage, setTiersPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);
  const [actionLoading, setActionLoading] = useState(false);

  // Ticket modal state
  const [ticketModalOpen, setTicketModalOpen] = useState(false);
  const [editingTicket, setEditingTicket] = useState<TicketType | null>(null);
  const [ticketName, setTicketName] = useState("");
  const [ticketDesc, setTicketDesc] = useState("");
  const [ticketPrice, setTicketPrice] = useState("0");
  const [ticketCapacity, setTicketCapacity] = useState("100");
  const [ticketMinBooking, setTicketMinBooking] = useState("1");
  const [ticketMaxBooking, setTicketMaxBooking] = useState("10");
  const [ticketSalesStartAt, setTicketSalesStartAt] = useState("");
  const [ticketSalesEndAt, setTicketSalesEndAt] = useState("");
  const [ticketIsActive, setTicketIsActive] = useState(true);
  const [ticketEbMode, setTicketEbMode] =
    useState<TicketModalEarlyBirdMode>("none");
  const [ticketEbType, setTicketEbType] = useState<"fixed" | "percentage">(
    "fixed"
  );
  const [ticketEbAmount, setTicketEbAmount] = useState("2000");
  const [ticketEbEndsAt, setTicketEbEndsAt] = useState("");

  const fetchEvent = useCallback(() => {
    setLoading(true);
    fetch(`/api/organizer/events/${eventId}`, {
      credentials: "include",
      cache: "no-store",
    })
      .then((res) => {
        if (res.status === 401) {
          window.location.href = `/login?redirect=/organizer/events/${eventId}`;
          return null;
        }
        return res.json();
      })
      .then((json) => {
        if (!json) return;
        if (json.success) {
          setEvent(json.data);
        } else {
          setError(json.error?.message || "Failed to load event.");
        }
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : "Network error");
      })
      .finally(() => setLoading(false));
  }, [eventId]);

  useEffect(() => {
    fetchEvent();
  }, [fetchEvent]);

  const handleStatusChange = async (
    newStatus: "DRAFT" | "PUBLISHED" | "CANCELLED"
  ) => {
    setActionLoading(true);
    setFeedback(null);

    try {
      const res = await fetch(`/api/organizer/events/${eventId}/status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: newStatus }),
      });

      const json = await res.json();
      if (json.success) {
        setFeedback({
          type: "success",
          message: `Event status successfully changed to ${newStatus}.`,
        });
        fetchEvent();
      } else {
        setFeedback({
          type: "error",
          message: json.error?.message || "Failed to update event status.",
        });
      }
    } catch (err) {
      setFeedback({
        type: "error",
        message: err instanceof Error ? err.message : "Network error",
      });
    } finally {
      setActionLoading(false);
    }
  };

  const openTicketModal = (ticket?: TicketType) => {
    const hasEventWide = Boolean(
      event?.earlyBirdScope !== "per_ticket" && event?.earlyBirdDiscount?.enabled
    );
    const defaultEndsLocal = event?.earlyBirdDiscount?.endsAt
      ? toLagosDatetimeLocal(event.earlyBirdDiscount.endsAt)
      : "";

    if (ticket) {
      setEditingTicket(ticket);
      setTicketName(ticket.name);
      setTicketDesc(ticket.description || "");
      setTicketPrice(ticket.price.toString());
      setTicketCapacity(ticket.totalCapacity.toString());
      setTicketMinBooking((ticket.minPerBooking ?? 1).toString());
      setTicketMaxBooking(ticket.maxPerBooking.toString());
      setTicketSalesStartAt(
        ticket.salesStartAt
          ? new Date(ticket.salesStartAt).toISOString().slice(0, 16)
          : ""
      );
      setTicketSalesEndAt(
        ticket.salesEndAt
          ? new Date(ticket.salesEndAt).toISOString().slice(0, 16)
          : ""
      );
      setTicketIsActive(ticket.isActive ?? true);

      const perTicketCfg = event?.ticketTypeDiscounts?.[ticket.id];
      if (perTicketCfg) {
        if (perTicketCfg.enabled) {
          setTicketEbMode("custom");
          setTicketEbType(
            perTicketCfg.discountType === "percentage" ? "percentage" : "fixed"
          );
          setTicketEbAmount(String(perTicketCfg.amount || 2000));
          setTicketEbEndsAt(
            perTicketCfg.endsAt ? toLagosDatetimeLocal(perTicketCfg.endsAt) : ""
          );
        } else {
          setTicketEbMode("none");
          setTicketEbType("fixed");
          setTicketEbAmount("2000");
          setTicketEbEndsAt(defaultEndsLocal);
        }
      } else {
        setTicketEbMode(hasEventWide ? "inherit" : "none");
        setTicketEbType("fixed");
        setTicketEbAmount("2000");
        setTicketEbEndsAt(defaultEndsLocal);
      }
    } else {
      setEditingTicket(null);
      setTicketName("");
      setTicketDesc("");
      setTicketPrice("0");
      setTicketCapacity("100");
      setTicketMinBooking("1");
      setTicketMaxBooking("10");
      setTicketSalesStartAt("");
      setTicketSalesEndAt("");
      setTicketIsActive(true);
      setTicketEbMode(hasEventWide ? "inherit" : "none");
      setTicketEbType("fixed");
      setTicketEbAmount("2000");
      setTicketEbEndsAt(defaultEndsLocal);
    }
    setTicketModalOpen(true);
  };

  const handleTicketSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    try {
      const parsedPrice = parseFloat(ticketPrice) || 0;
      let earlyBirdDiscountPayload: EarlyBirdDiscountConfig | null | undefined =
        undefined;

      if (parsedPrice <= 0) {
        earlyBirdDiscountPayload = null;
      } else if (ticketEbMode === "inherit") {
        earlyBirdDiscountPayload = null;
      } else if (ticketEbMode === "none") {
        earlyBirdDiscountPayload = {
          enabled: false,
          discountType: ticketEbType,
          amount: 0,
          endsAt: "",
        };
      } else if (ticketEbMode === "custom") {
        const cfg: EarlyBirdDiscountConfig = {
          enabled: true,
          discountType: ticketEbType,
          amount: Number(ticketEbAmount) || 0,
          endsAt: ticketEbEndsAt ? fromLagosDatetimeLocal(ticketEbEndsAt) : "",
        };
        const ebErr = validateEarlyBirdDiscountForPrice(
          parsedPrice,
          cfg,
          ticketName.trim() || "Ticket"
        );
        if (ebErr) {
          throw new Error(ebErr);
        }
        earlyBirdDiscountPayload = cfg;
      }

      const payload = {
        id: editingTicket?.id,
        name: ticketName.trim(),
        description: ticketDesc.trim() || undefined,
        price: parsedPrice,
        currency: editingTicket?.currency || event?.currency || "NGN",
        totalCapacity: parseInt(ticketCapacity, 10) || 1,
        minPerBooking: parseInt(ticketMinBooking, 10) || 1,
        maxPerBooking: parseInt(ticketMaxBooking, 10) || 10,
        salesStartAt: ticketSalesStartAt
          ? new Date(ticketSalesStartAt).toISOString()
          : null,
        salesEndAt: ticketSalesEndAt
          ? new Date(ticketSalesEndAt).toISOString()
          : null,
        isActive: ticketIsActive,
        earlyBirdDiscount: earlyBirdDiscountPayload,
      };

      const res = await fetch(`/api/organizer/events/${eventId}/tickets`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error?.message || "Failed to save ticket type.");
      }

      setFeedback({
        type: "success",
        message: `Ticket tier "${payload.name}" successfully ${
          editingTicket ? "updated" : "created"
        }.`,
      });
      setTicketModalOpen(false);
      fetchEvent();
    } catch (err) {
      setFeedback({
        type: "error",
        message:
          err instanceof Error ? err.message : "Failed to save ticket tier",
      });
    }
  };

  const handleTicketDelete = async (ticketId: string) => {
    if (
      !confirm(
        "Are you sure you want to remove or deactivate this ticket tier?"
      )
    )
      return;
    setFeedback(null);

    try {
      const res = await fetch(
        `/api/organizer/events/${eventId}/tickets/${ticketId}`,
        {
          method: "DELETE",
        }
      );

      const json = await res.json();
      if (json.success) {
        setFeedback({
          type: "success",
          message: "Ticket tier successfully updated.",
        });
        fetchEvent();
      } else {
        setFeedback({
          type: "error",
          message: json.error?.message || "Failed to remove ticket tier.",
        });
      }
    } catch (err) {
      setFeedback({
        type: "error",
        message:
          err instanceof Error ? err.message : "Failed to remove ticket tier",
      });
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

  if (loading) {
    return (
      <div className="min-h-screen bg-paper text-ink-soft flex flex-col">
        <Navbar />
        <div className="flex-1 flex items-center justify-center p-8">
          <div className="w-8 h-8 border-2 border-amber border-t-transparent rounded-full animate-spin" />
        </div>
      </div>
    );
  }

  if (error || !event) {
    return (
      <div className="min-h-screen bg-paper text-ink-soft flex flex-col">
        <Navbar />
        <div className="flex-1 max-w-xl mx-auto p-8 text-center space-y-4">
          <h1 className="font-display text-xl font-bold text-critical">
            Event Not Accessible
          </h1>
          <p className="text-sm text-ink-muted">
            {error || "Could not load event data."}
          </p>
          <Link
            href="/organizer/events"
            className="btn-v2 btn-v2--outline btn-v2--sm"
          >
            ← Back to My Events
          </Link>
        </div>
      </div>
    );
  }

  const totalCap = event.ticketTypes.reduce(
    (acc, t) => acc + t.totalCapacity,
    0
  );
  const availCap = event.ticketTypes.reduce(
    (acc, t) => acc + t.availableCapacity,
    0
  );

  return (
    <div className="min-h-screen bg-paper text-ink-soft flex flex-col">
      <Navbar />

      <main className="flex-1 v2-container py-8 sm:py-12 space-y-8">
        {/* Navigation Breadcrumb */}
        <div className="flex items-center gap-2 text-xs text-ink-muted">
          <Link href="/organizer/events" className="hover:text-ink font-semibold">
            ← Events Management
          </Link>
          <span>/</span>
          <span className="text-ink font-semibold truncate">{event.title}</span>
        </div>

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
              onClick={() => setFeedback(null)}
              className="text-ink-muted hover:text-ink font-bold"
            >
              ✕
            </button>
          </div>
        )}

        {/* Hero Card */}
        <div className="card-v2 bg-paper overflow-hidden shadow-sm">
          {event.bannerUrl && (
            <div className="h-48 sm:h-64 w-full overflow-hidden bg-paper-deep relative border-b border-line">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                key={event.bannerUrl}
                src={event.bannerUrl}
                alt={event.title}
                className="w-full h-full object-cover"
              />
              <Link
                href={`/organizer/events/${event.id}/edit#flyer`}
                className="btn-v2 btn-v2--primary btn-v2--sm absolute bottom-3 right-3 shadow-md"
              >
                Replace Flyer
              </Link>
            </div>
          )}

          <div className="p-6 sm:p-8 space-y-6">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={getStatusBadge(event.status)}>
                    {event.status}
                  </span>
                  <span className="badge-v2 badge-v2--neutral">
                    {event.category}
                  </span>
                  {event.isOnline && (
                    <span className="badge-v2 badge-v2--amber">
                      🌐 Virtual Event
                    </span>
                  )}
                </div>

                <h1 className="font-display text-2xl sm:text-4xl font-extrabold text-ink tracking-tight">
                  {event.title}
                </h1>
              </div>

              {/* Actions Bar */}
              <div className="flex flex-wrap items-center gap-2.5">
                {event.status === "PUBLISHED" && (
                  <Link
                    href={`/events/${event.slug}`}
                    target="_blank"
                    className="btn-v2 btn-v2--outline btn-v2--sm"
                  >
                    Public Page ↗
                  </Link>
                )}

                <Link
                  href={`/organizer/events/${event.id}/edit`}
                  className="btn-v2 btn-v2--outline btn-v2--sm"
                >
                  Edit Details
                </Link>

                <Link
                  href={`/scanner?eventId=${encodeURIComponent(event.id)}`}
                  className="btn-v2 btn-v2--outline btn-v2--sm"
                >
                  QR Scanner
                </Link>

                {event.status !== "PUBLISHED" && (
                  <button
                    onClick={() => handleStatusChange("PUBLISHED")}
                    disabled={actionLoading}
                    className="btn-v2 btn-v2--primary btn-v2--sm"
                  >
                    {actionLoading ? "Processing..." : "Publish Event"}
                  </button>
                )}

                {event.status === "PUBLISHED" && (
                  <button
                    onClick={() => handleStatusChange("DRAFT")}
                    disabled={actionLoading}
                    className="btn-v2 btn-v2--outline btn-v2--sm"
                  >
                    {actionLoading ? "Processing..." : "Unpublish to Draft"}
                  </button>
                )}

                {event.status !== "CANCELLED" && (
                  <button
                    onClick={() => {
                      if (
                        confirm(
                          "Are you sure you want to mark this event as CANCELLED?"
                        )
                      ) {
                        handleStatusChange("CANCELLED");
                      }
                    }}
                    disabled={actionLoading}
                    className="btn-v2 btn-v2--ghost btn-v2--sm text-critical hover:text-critical"
                  >
                    Cancel Event
                  </button>
                )}
              </div>
            </div>

            {/* Quick Metrics Bar */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-6 border-t border-line text-xs">
              <div>
                <span className="text-ink-muted block">Scheduled Date</span>
                <span className="font-bold text-ink mt-0.5 block">
                  {formatEventDateTime(event.startsAt)}
                </span>
              </div>
              <div>
                <span className="text-ink-muted block">Venue / Stream</span>
                <span className="font-bold text-ink mt-0.5 block truncate">
                  {event.isOnline
                    ? "Online Webinar"
                    : event.venue || event.city || "Venue TBA"}
                </span>
              </div>
              <div>
                <span className="text-ink-muted block">Total Capacity</span>
                <span className="font-bold text-ink mt-0.5 block">
                  {formatCount(totalCap)} tickets
                </span>
              </div>
              <div>
                <span className="text-ink-muted block">Available Inventory</span>
                <span className="font-bold text-positive mt-0.5 block">
                  {formatCount(availCap)} tickets ({formatCount(totalCap - availCap)} allocated)
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Section: Ticket Tiers Management */}
        <div className="card-v2 bg-paper p-6 sm:p-8 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-line">
            <div>
              <h2 className="font-display text-xl font-bold text-ink">
                Tickets &amp; Pricing
              </h2>
              <p className="text-xs text-ink-muted mt-0.5">
                Manage ticket pricing, available tickets, and maximum tickets for each customer.
              </p>
            </div>

            <button
              onClick={() => openTicketModal()}
              className="btn-v2 btn-v2--primary btn-v2--sm"
            >
              + Add Ticket
            </button>
          </div>

          {event.ticketTypes.length > 0 ? (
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
                        <tr className="border-b border-line text-ink-muted font-bold uppercase tracking-wider">
                          <th className="pb-3">Ticket Name</th>
                          <th className="pb-3">Price</th>
                          <th className="pb-3">Total Tickets</th>
                          <th className="pb-3">Available</th>
                          <th className="pb-3">Max / Customer</th>
                          <th className="pb-3 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-line">
                        {pagedTiers.items.map((tier) => (
                          <tr
                            key={tier.id}
                            className="hover:bg-paper-alt transition-colors"
                          >
                            <td className="py-4 font-bold text-ink">
                              <div className="flex items-center gap-2">
                                <span>{tier.name}</span>
                                {!tier.isActive && (
                                  <span className="badge-v2 badge-v2--neutral">
                                    Inactive
                                  </span>
                                )}
                              </div>
                              {tier.description && (
                                <div className="text-[11px] text-ink-muted font-normal mt-0.5">
                                  {tier.description}
                                </div>
                              )}
                            </td>
                            <td className="py-4 font-bold text-ink">
                              <div>
                                {parseFloat(tier.price) === 0
                                  ? "Free"
                                  : formatMoney(tier.price, tier.currency)}
                              </div>
                              <TicketTierDiscountBadge
                                ticketId={tier.id}
                                basePrice={parseFloat(tier.price) || 0}
                                currency={tier.currency}
                                discountContext={{
                                  earlyBirdDiscount: event.earlyBirdDiscount,
                                  earlyBirdScope: event.earlyBirdScope,
                                  ticketTypeDiscounts: event.ticketTypeDiscounts,
                                }}
                              />
                            </td>
                            <td className="py-4 text-ink font-semibold">
                              {formatCount(tier.totalCapacity)}
                            </td>
                            <td className="py-4 font-bold text-positive">
                              {formatCount(tier.availableCapacity)}
                            </td>
                            <td className="py-4 text-ink-muted">
                              {tier.minPerBooking}–{tier.maxPerBooking} / order
                            </td>
                            <td className="py-4 text-right space-x-2">
                              <button
                                onClick={() => openTicketModal(tier)}
                                className="btn-v2 btn-v2--outline btn-v2--sm py-1 px-2.5 text-xs"
                              >
                                Edit
                              </button>
                              <button
                                onClick={() => handleTicketDelete(tier.id)}
                                className="btn-v2 btn-v2--ghost btn-v2--sm py-1 px-2.5 text-xs text-critical hover:text-critical"
                              >
                                Remove
                              </button>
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
          ) : (
            <div className="text-center py-12 card-v2 bg-paper-alt border-dashed">
              <p className="text-xs text-ink-muted mb-3">
                No ticket tiers configured for this event. Events cannot be published without at least one ticket tier.
              </p>
              <button
                onClick={() => openTicketModal()}
                className="btn-v2 btn-v2--primary btn-v2--sm"
              >
                Create First Ticket Tier
              </button>
            </div>
          )}
        </div>

        {/* Modal: Upsert Ticket Tier */}
        {ticketModalOpen && (
          <div className="fixed inset-0 z-50 bg-plate/60 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="card-v2 bg-paper w-full max-w-lg p-6 sm:p-8 space-y-5 shadow-2xl border-line max-h-[90vh] overflow-y-auto">
              <div className="flex items-center justify-between pb-3 border-b border-line">
                <h3 className="font-display text-lg font-bold text-ink">
                  {editingTicket ? "Edit Ticket" : "Add Ticket"}
                </h3>
                <button
                  onClick={() => setTicketModalOpen(false)}
                  className="text-ink-muted hover:text-ink text-sm font-bold"
                >
                  ✕
                </button>
              </div>

              <form onSubmit={handleTicketSubmit} className="space-y-4 text-xs">
                <div>
                  <label className="label-v2">
                    Ticket Name *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Regular, VIP, Table for 5"
                    value={ticketName}
                    onChange={(e) => setTicketName(e.target.value)}
                    className="field-v2 bg-paper text-xs py-2"
                  />
                </div>

                <div>
                  <label className="label-v2">
                    Description (Optional)
                  </label>
                  <textarea
                    rows={2}
                    placeholder="Enter Description"
                    value={ticketDesc}
                    onChange={(e) => setTicketDesc(e.target.value)}
                    className="field-v2 bg-paper text-xs py-2"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="label-v2">
                      Price ({event.currency}) *
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      required
                      value={ticketPrice}
                      onChange={(e) => setTicketPrice(e.target.value)}
                      className="field-v2 bg-paper text-xs py-2"
                    />
                  </div>

                  <div>
                    <label className="label-v2">
                      Available Tickets *
                    </label>
                    <input
                      type="number"
                      min="1"
                      required
                      value={ticketCapacity}
                      onChange={(e) => setTicketCapacity(e.target.value)}
                      className="field-v2 bg-paper text-xs py-2"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="label-v2">
                      Min per customer
                    </label>
                    <input
                      type="number"
                      min="1"
                      required
                      value={ticketMinBooking}
                      onChange={(e) => setTicketMinBooking(e.target.value)}
                      className="field-v2 bg-paper text-xs py-2"
                    />
                  </div>

                  <div>
                    <label className="label-v2">
                      Max ticket for each customer
                    </label>
                    <input
                      type="number"
                      min="1"
                      required
                      value={ticketMaxBooking}
                      onChange={(e) => setTicketMaxBooking(e.target.value)}
                      className="field-v2 bg-paper text-xs py-2"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="label-v2">
                      Sales Start (Optional)
                    </label>
                    <input
                      type="datetime-local"
                      value={ticketSalesStartAt}
                      onChange={(e) => setTicketSalesStartAt(e.target.value)}
                      className="field-v2 bg-paper text-xs py-2"
                    />
                  </div>

                  <div>
                    <label className="label-v2">
                      Sales End (Optional)
                    </label>
                    <input
                      type="datetime-local"
                      value={ticketSalesEndAt}
                      onChange={(e) => setTicketSalesEndAt(e.target.value)}
                      className="field-v2 bg-paper text-xs py-2"
                    />
                  </div>
                </div>

                <TicketTierEarlyBirdFields
                  ticketPrice={parseFloat(ticketPrice) || 0}
                  currency={editingTicket?.currency || event.currency}
                  eventWideDiscount={event.earlyBirdDiscount}
                  eventEarlyBirdScope={event.earlyBirdScope}
                  mode={ticketEbMode}
                  onModeChange={setTicketEbMode}
                  discountType={ticketEbType}
                  onDiscountTypeChange={setTicketEbType}
                  amount={ticketEbAmount}
                  onAmountChange={setTicketEbAmount}
                  endsAt={ticketEbEndsAt}
                  onEndsAtChange={setTicketEbEndsAt}
                />

                <label className="flex items-center gap-2 cursor-pointer text-xs font-semibold text-ink pt-1">
                  <input
                    type="checkbox"
                    checked={ticketIsActive}
                    onChange={(e) => setTicketIsActive(e.target.checked)}
                    className="rounded-xs text-amber focus:ring-0"
                  />
                  Active and available for sale
                </label>

                <div className="flex items-center justify-end gap-2 pt-4 border-t border-line">
                  <button
                    type="button"
                    onClick={() => setTicketModalOpen(false)}
                    className="btn-v2 btn-v2--ghost btn-v2--sm"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="btn-v2 btn-v2--primary btn-v2--sm"
                  >
                    {editingTicket ? "Save Changes" : "Create Tier"}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
