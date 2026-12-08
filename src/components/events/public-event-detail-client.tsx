"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Navbar } from "@/components/navigation/navbar";
import { SafeHtmlDescription } from "@/components/events/safe-html-description";
import { EventCountdown } from "@/components/events/event-countdown";
import { EventShareBar } from "@/components/events/event-share-bar";
import { formatEventDate, formatEventTime, formatMoney } from "@/lib/format";
import { useAuthSession } from "@/lib/auth/use-auth-session";
import { APP_CONFIG } from "@/constants";

export interface PublicTicketType {
  id: string;
  name: string;
  description?: string | null;
  price: string;
  originalPrice?: string | null;
  hasEarlyBirdDiscount?: boolean;
  earlyBirdEndsAt?: string | null;
  currency: string;
  availableCapacity: number;
  totalCapacity: number;
  minPerBooking: number;
  maxPerBooking: number;
  salesStartAt?: string | null;
  salesEndAt?: string | null;
}

export interface PublicEventDateSlot {
  id: string;
  startsAt: string;
  endsAt: string;
}

export interface PublicEventDetail {
  id: string;
  title: string;
  slug: string;
  category: string;
  description?: string | null;
  venue?: string | null;
  address?: string | null;
  city?: string | null;
  country?: string | null;
  isOnline: boolean;
  onlineStreamUrl?: string | null;
  startsAt: string;
  endsAt: string;
  countdownEnabled?: boolean;
  dateType?: "single" | "multiple";
  eventDates?: PublicEventDateSlot[];
  earlyBirdDiscount?: {
    enabled: boolean;
    discountType: "fixed" | "percentage";
    amount: number;
    endsAt: string;
  } | null;
  bannerUrl?: string | null;
  currency: string;
  feePayer?: "CUSTOMER_PAYS" | "ORGANIZER_PAYS";
  salesPaused?: boolean;
  salesPausedMessage?: string | null;
  ticketTypes: PublicTicketType[];
  organizer: {
    id: string;
    organizationName: string;
    slug: string;
    description?: string | null;
    logoUrl?: string | null;
    website?: string | null;
    isVerified: boolean;
  };
}

function formatSlotOptionLabel(slot: PublicEventDateSlot): string {
  const datePart = formatEventDate(slot.startsAt, {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
  const startPart = formatEventTime(slot.startsAt);
  const endPart = formatEventTime(slot.endsAt);
  return `${datePart} · ${startPart} – ${endPart} (GMT+1)`;
}

export function PublicEventDetailClient({
  initialEvent,
}: {
  initialEvent: PublicEventDetail | null;
}) {
  const router = useRouter();
  const { user } = useAuthSession();

  const event = initialEvent;

  // Booking selection state
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [selectedEventDateId, setSelectedEventDateId] = useState<string>(() => {
    if (
      initialEvent?.dateType === "multiple" &&
      initialEvent.eventDates &&
      initialEvent.eventDates.length > 0
    ) {
      const nowMs = Date.now();
      const firstUpcoming = initialEvent.eventDates.find(
        (d) => new Date(d.endsAt).getTime() > nowMs
      );
      return firstUpcoming?.id || initialEvent.eventDates[0].id;
    }
    return "";
  });
  const [customerName, setCustomerName] = useState("");
  const [customerEmail, setCustomerEmail] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [checkoutConsent, setCheckoutConsent] = useState(false);
  const [reviewMode, setReviewMode] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [bookingError, setBookingError] = useState<string | null>(null);

  // Prefill buyer details only for logged-in CUSTOMER accounts (never Admin/Organizer)
  useEffect(() => {
    if (!user || user.role !== "CUSTOMER") return;
    const fullName = `${user.firstName || ""} ${user.lastName || ""}`.trim();
    if (fullName) {
      setCustomerName((prev) => prev || fullName);
    }
    if (user.email) {
      setCustomerEmail((prev) => prev || user.email);
    }
    if (user.phone) {
      setCustomerPhone((prev) => prev || user.phone || "");
    }
  }, [user]);

  const setTierQuantity = (tier: PublicTicketType, nextQty: number) => {
    setBookingError(null);
    const maxAllowed = Math.min(tier.maxPerBooking, tier.availableCapacity);
    let sanitized = Math.max(0, Math.min(maxAllowed, nextQty));
    if (sanitized > 0 && sanitized < tier.minPerBooking) {
      sanitized = tier.minPerBooking <= maxAllowed ? tier.minPerBooking : 0;
    }
    setQuantities((prev) => ({
      ...prev,
      [tier.id]: sanitized,
    }));
  };

  const getTierAvailabilityStatus = (tier: PublicTicketType) => {
    const now = new Date();
    if (tier.availableCapacity <= 0) {
      return { available: false, label: "Sold Out" };
    }
    if (tier.salesStartAt && new Date(tier.salesStartAt) > now) {
      return {
        available: false,
        label: `Sales open ${new Date(tier.salesStartAt).toLocaleDateString()}`,
      };
    }
    if (tier.salesEndAt && new Date(tier.salesEndAt) < now) {
      return { available: false, label: "Sales Closed" };
    }
    return { available: true, label: "Available" };
  };

  const selectedItems = (event?.ticketTypes || [])
    .filter((t) => (quantities[t.id] || 0) > 0)
    .map((t) => ({
      tier: t,
      quantity: quantities[t.id] || 0,
      lineTotal: Math.round(parseFloat(t.price) * 100) * (quantities[t.id] || 0),
    }));

  const totalSelectedTickets = selectedItems.reduce(
    (sum, item) => sum + item.quantity,
    0
  );
  const totalAmountMinor = selectedItems.reduce(
    (sum, item) => sum + item.lineTotal,
    0
  );

  const handleProceedToReview = () => {
    setBookingError(null);
    if (selectedItems.length === 0) {
      setBookingError("Please select at least one ticket to continue.");
      return;
    }
    if (totalSelectedTickets > 20) {
      setBookingError("Maximum 20 tickets allowed per booking.");
      return;
    }
    setReviewMode(true);
  };

  const handleCreateBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!event) return;
    setBookingError(null);

    if (event.salesPaused) {
      setBookingError(
        event.salesPausedMessage ||
          "Ticket sales are temporarily unavailable. Please check back shortly."
      );
      return;
    }

    if (selectedItems.length === 0) {
      setBookingError("Please select at least one ticket.");
      return;
    }

    if (!customerName.trim() || customerName.trim().length < 2) {
      setBookingError("Please enter your full name.");
      return;
    }
    if (
      !customerEmail.trim() ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customerEmail.trim())
    ) {
      setBookingError("Please enter a valid email address for ticket delivery.");
      return;
    }
    if (!customerPhone.trim() || customerPhone.trim().length < 7) {
      setBookingError("Please enter a valid Nigerian phone number.");
      return;
    }
    if (!checkoutConsent) {
      setBookingError(
        "Please agree to receive your ticket virtually and accept our no-refund policy before continuing."
      );
      return;
    }

    setSubmitting(true);
    try {
      const chosenDateSlot =
        event.dateType === "multiple" && event.eventDates
          ? event.eventDates.find((d) => d.id === selectedEventDateId)
          : null;
      const dateNote = chosenDateSlot
        ? `Selected Event Date: ${formatSlotOptionLabel(chosenDateSlot)}`
        : undefined;

      const res = await fetch("/api/bookings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          eventId: event.id,
          customerName: customerName.trim(),
          customerEmail: customerEmail.trim(),
          customerPhone: customerPhone.trim(),
          ...(dateNote ? { notes: dateNote } : {}),
          items: selectedItems.map((item) => ({
            ticketTypeId: item.tier.id,
            quantity: item.quantity,
          })),
        }),
      });

      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error?.message || "Unable to reserve tickets.");
      }

      const bookingId = json.data.id;
      const guestToken = json.data.guestAccessToken;

      // For free tickets, automatically confirm and issue tickets right away
      if (totalAmountMinor === 0 && bookingId) {
        try {
          const confirmUrl = guestToken
            ? `/api/bookings/${encodeURIComponent(bookingId)}/confirm-free?token=${encodeURIComponent(guestToken)}`
            : `/api/bookings/${encodeURIComponent(bookingId)}/confirm-free`;
          await fetch(confirmUrl, { method: "POST" });
        } catch {
          // If auto-confirm fails, user can still confirm on the booking page
        }
      }

      const targetUrl = guestToken
        ? `/bookings/guest?token=${encodeURIComponent(guestToken)}${totalAmountMinor === 0 ? "&justConfirmed=1" : ""}`
        : `/bookings/${bookingId}${totalAmountMinor === 0 ? "?justConfirmed=1" : ""}`;

      router.push(targetUrl);
    } catch (err) {
      setBookingError(
        err instanceof Error ? err.message : "Booking creation failed."
      );
      setSubmitting(false);
    }
  };

  if (!event) {
    return (
      <div className="min-h-screen bg-paper text-ink-soft flex flex-col">
        <Navbar />
        <main className="flex-1 max-w-xl mx-auto px-4 py-20 text-center space-y-4">
          <div className="text-5xl">🎟️</div>
          <h1 className="font-display text-2xl font-bold text-ink">
            Event Not Available
          </h1>
          <p className="text-sm text-ink-muted">
            This event may be in draft mode, cancelled, or the link may have expired. Only published public events are accessible.
          </p>
          <div className="pt-4">
            <Link href="/events" className="btn-v2 btn-v2--primary">
              Browse All Events
            </Link>
          </div>
        </main>
      </div>
    );
  }

  const displayCurrency = selectedItems[0]?.tier.currency || event.currency;

  return (
    <div className="min-h-screen bg-paper text-ink-soft flex flex-col">
      <Navbar />

      <main className="flex-1 v2-container py-8 sm:py-12 space-y-8">
        {/* Navigation Breadcrumb */}
        <div className="flex items-center gap-2 text-xs text-ink-muted">
          <Link href="/events" className="hover:text-ink font-semibold">
            ← Explore Events
          </Link>
          <span>/</span>
          <span className="text-ink font-semibold truncate">{event.title}</span>
        </div>

        {/* Hero Card */}
        <div className="card-v2 overflow-hidden bg-paper shadow-sm">
          {event.bannerUrl && (
            <div className="w-full bg-paper-warm p-3 sm:p-5 border-b border-line flex justify-center">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                key={event.bannerUrl}
                src={event.bannerUrl}
                alt={event.title}
                fetchPriority="high"
                decoding="async"
                className="w-full max-w-3xl h-auto max-h-[82vh] object-contain rounded-sm"
              />
            </div>
          )}

          <div className="p-6 sm:p-10 space-y-6">
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="badge-v2 badge-v2--amber">
                  {event.category}
                </span>
                {event.isOnline && (
                  <span className="badge-v2 badge-v2--positive">
                    🌐 Virtual Broadcast
                  </span>
                )}
                {event.dateType === "multiple" &&
                  event.eventDates &&
                  event.eventDates.length > 0 && (
                    <span className="badge-v2 badge-v2--neutral">
                      Multi-Day Event ({event.eventDates.length} Dates)
                    </span>
                  )}
                {event.organizer.isVerified && (
                  <span className="badge-v2 badge-v2--neutral">
                    ✓ Verified Organizer
                  </span>
                )}
              </div>

              <h1 className="font-display text-3xl sm:text-5xl font-extrabold text-ink leading-tight">
                {event.title}
              </h1>

              {(() => {
                const isMulti =
                  event.dateType === "multiple" &&
                  event.eventDates &&
                  event.eventDates.length > 0;
                const nowMs = Date.now();
                const displaySlot = isMulti
                  ? event.eventDates!.find(
                      (d) => new Date(d.endsAt).getTime() > nowMs
                    ) || event.eventDates![0]
                  : null;
                const headStart = displaySlot
                  ? displaySlot.startsAt
                  : event.startsAt;
                const headEnd = displaySlot ? displaySlot.endsAt : event.endsAt;

                return (
                  <div className="text-sm text-ink-soft pt-2 space-y-1.5">
                    <div className="flex items-center gap-2">
                      <span>📅</span>
                      <span className="font-bold text-ink">
                        {formatEventDate(headStart, {
                          weekday: "long",
                          month: "long",
                          day: "numeric",
                          year: "numeric",
                        })}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span>🕒</span>
                      <span>
                        {formatEventTime(headStart)}
                        {headEnd ? ` – ${formatEventTime(headEnd)}` : ""}
                      </span>
                    </div>
                  </div>
                );
              })()}
            </div>

            {/* Host & Share Section */}
            <div className="pt-4 border-t border-line flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full overflow-hidden bg-paper-deep border border-line-strong flex items-center justify-center font-bold text-xs text-ink uppercase shrink-0">
                  {event.organizer.logoUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={event.organizer.logoUrl}
                      alt={event.organizer.organizationName}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <span>{event.organizer.organizationName.charAt(0)}</span>
                  )}
                </div>
                <div>
                  <span className="text-xs text-ink-muted block">
                    Hosted by
                  </span>
                  <span className="text-sm font-bold text-ink">
                    {event.organizer.organizationName}
                  </span>
                </div>
              </div>

              <EventShareBar
                title={event.title}
                slug={event.slug}
                startsAt={event.startsAt}
                category={event.category}
                bannerUrl={event.bannerUrl}
                organizerName={event.organizer.organizationName}
                location={
                  event.isOnline
                    ? "Online Event"
                    : [event.venue, event.city].filter(Boolean).join(", ")
                }
              />
            </div>
          </div>
        </div>

        {/* Content Layout */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 items-start">
          {/* Left (Desktop) / Second (Mobile): About Event, Venue & Logistics, and Countdown */}
          <div className="order-2 lg:order-1 lg:col-span-2 space-y-6">
            <div className="card-v2 p-6 sm:p-8 space-y-4">
              <h2 className="font-display text-xl font-bold text-ink">
                About This Event
              </h2>
              {event.description ? (
                <SafeHtmlDescription
                  html={event.description}
                  className="text-sm text-ink-soft leading-relaxed"
                />
              ) : (
                <p className="text-sm text-ink-muted italic">
                  No description provided by the organizer.
                </p>
              )}
            </div>

            <div className="card-v2 p-6 space-y-4">
              <h2 className="font-display text-xl font-bold text-ink">
                Venue & Logistics
              </h2>
              <div className="space-y-3 text-sm text-ink-soft">
                {event.isOnline ? (
                  <div className="p-4 rounded-sm bg-paper-alt border border-line space-y-1">
                    <p className="font-bold text-ink">Online Broadcast</p>
                    <p className="text-xs text-ink-muted">
                      Streaming access details are delivered to verified ticket holders prior to event commencement.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="p-4 rounded-sm bg-paper-alt border border-line space-y-1">
                      <p className="font-bold text-ink">
                        {event.venue || "Venue"}
                      </p>
                      {event.address && (
                        <p className="text-xs text-ink-muted">
                          {event.address}
                        </p>
                      )}
                      <p className="text-xs text-ink-muted">
                        {[event.city, event.country].filter(Boolean).join(", ")}
                      </p>
                    </div>

                    {(() => {
                      const mapQuery = [
                        event.venue,
                        event.address,
                        event.city,
                        event.country,
                      ]
                        .filter(Boolean)
                        .join(", ")
                        .trim();

                      if (!mapQuery) return null;

                      const encodedQuery = encodeURIComponent(mapQuery);
                      const embedUrl = `https://maps.google.com/maps?q=${encodedQuery}&t=&z=15&ie=UTF8&iwloc=&output=embed`;
                      const directionsUrl = `https://www.google.com/maps/dir/?api=1&destination=${encodedQuery}`;

                      return (
                        <div className="space-y-2.5">
                          <div className="w-full h-56 sm:h-64 rounded-sm overflow-hidden border border-line bg-paper-deep">
                            <iframe
                              title={`Map of ${event.venue || event.title}`}
                              src={embedUrl}
                              className="w-full h-full border-0"
                              loading="lazy"
                              referrerPolicy="no-referrer-when-downgrade"
                              allowFullScreen
                            />
                          </div>
                          <div>
                            <a
                              href={directionsUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="btn-v2 btn-v2--outline btn-v2--sm text-xs inline-flex items-center gap-1.5"
                            >
                              <span>📍</span>
                              <span>Get Directions</span>
                            </a>
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                )}
              </div>
            </div>

            <EventCountdown
              startsAt={event.startsAt}
              endsAt={event.endsAt}
              title={event.title}
              location={
                event.isOnline
                  ? "Online Event"
                  : [event.venue, event.address, event.city, event.country]
                      .filter(Boolean)
                      .join(", ")
              }
              enabled={event.countdownEnabled !== false}
              variant="full"
            />
          </div>

          {/* Right (Desktop Sticky) / First (Mobile): Ticket Selection & Checkout */}
          <div className="order-1 lg:order-2 lg:col-span-1 lg:sticky lg:top-24 space-y-6">
            <div className="card-v2 bg-paper-alt p-6 space-y-5">
              <div className="pb-3 border-b border-line flex items-center justify-between">
                <div>
                  <h3 className="font-display text-lg font-bold text-ink">
                    {reviewMode ? "Review Your Booking" : "Tickets & Passes"}
                  </h3>
                  <p className="text-xs text-ink-muted mt-0.5">
                    {reviewMode
                      ? "Confirm attendee info before reserving tickets."
                      : "Select ticket quantities for this event."}
                  </p>
                </div>
                {reviewMode && (
                  <button
                    type="button"
                    onClick={() => setReviewMode(false)}
                    className="text-xs font-semibold text-accent hover:underline"
                  >
                    Edit Tiers
                  </button>
                )}
              </div>

              {event.salesPaused && (
                <div
                  role="status"
                  className="p-4 rounded-sm bg-amber/15 border border-amber/40 text-xs text-ink space-y-1"
                >
                  <p className="font-bold text-ink">Ticket Sales Paused</p>
                  <p className="text-ink-soft leading-relaxed">
                    {event.salesPausedMessage ||
                      "Ticket sales are temporarily unavailable. Please check back shortly."}
                  </p>
                </div>
              )}

              {bookingError && (
                <div
                  role="alert"
                  className="p-3 rounded-sm bg-critical/10 border border-critical/30 text-xs text-critical"
                >
                  {bookingError}
                </div>
              )}

              {!reviewMode ? (
                <>
                  {/* Legacy Multi-Day "Select Date" Dropdown */}
                  {event.dateType === "multiple" &&
                    event.eventDates &&
                    event.eventDates.length > 0 &&
                    (() => {
                      const nowMs = Date.now();
                      const upcomingSlots = event.eventDates.filter(
                        (d) => new Date(d.endsAt).getTime() > nowMs
                      );
                      const expiredSlots = event.eventDates.filter(
                        (d) => new Date(d.endsAt).getTime() <= nowMs
                      );
                      return (
                        <div className="space-y-1.5">
                          <label
                            htmlFor="event-date-select"
                            className="label-v2 text-xs"
                          >
                            Select Date
                          </label>
                          <select
                            id="event-date-select"
                            value={selectedEventDateId}
                            onChange={(e) =>
                              setSelectedEventDateId(e.target.value)
                            }
                            className="field-v2 bg-paper text-xs"
                          >
                            {upcomingSlots.map((slot) => (
                              <option key={slot.id} value={slot.id}>
                                {formatSlotOptionLabel(slot)}
                              </option>
                            ))}
                            {expiredSlots.map((slot) => (
                              <option key={slot.id} value={slot.id} disabled>
                                {formatSlotOptionLabel(slot)} (Ended)
                              </option>
                            ))}
                          </select>
                        </div>
                      );
                    })()}

                  {event.ticketTypes.length > 0 ? (
                    <div className="space-y-3">
                      {event.ticketTypes.map((tier) => {
                        const priceNum = parseFloat(tier.price);
                        const origPriceNum = tier.originalPrice
                          ? parseFloat(tier.originalPrice)
                          : null;
                        const hasEarlyBird = Boolean(
                          tier.hasEarlyBirdDiscount &&
                            origPriceNum &&
                            origPriceNum > priceNum
                        );
                        const statusInfo = getTierAvailabilityStatus(tier);
                        const qty = quantities[tier.id] || 0;

                        return (
                          <div
                            key={tier.id}
                            className={`p-4 rounded-sm border transition-all ${
                              !statusInfo.available
                                ? "bg-paper-deep/60 border-line opacity-65"
                                : qty > 0
                                ? "bg-paper border-ink"
                                : "bg-paper border-line hover:border-line-strong"
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div>
                                <h4 className="font-bold text-ink text-sm">
                                  {tier.name}
                                </h4>
                                {tier.description && (
                                  <p className="text-xs text-ink-muted mt-0.5">
                                    {tier.description}
                                  </p>
                                )}
                              </div>
                              <div className="text-right flex-shrink-0">
                                <span className="text-sm font-extrabold text-ink">
                                  {priceNum === 0
                                    ? "Free"
                                    : formatMoney(priceNum, tier.currency)}
                                </span>
                                {hasEarlyBird && origPriceNum !== null && (
                                  <del className="ml-1.5 text-xs font-normal text-ink-muted">
                                    {formatMoney(origPriceNum, tier.currency)}
                                  </del>
                                )}
                              </div>
                            </div>

                            {hasEarlyBird && tier.earlyBirdEndsAt && (
                              <p className="mt-1.5 text-[11.5px] font-semibold text-accent">
                                Discount available till{" "}
                                <span>
                                  {formatEventDate(tier.earlyBirdEndsAt, {
                                    day: "numeric",
                                    month: "short",
                                    year: "numeric",
                                  })}
                                  , {formatEventTime(tier.earlyBirdEndsAt)}
                                </span>
                              </p>
                            )}

                            <div className="mt-3 pt-2.5 border-t border-line flex items-center justify-between gap-2 text-xs">
                              <div>
                                <span
                                  className={
                                    statusInfo.available
                                      ? "text-ink-muted"
                                      : "text-critical font-bold"
                                  }
                                >
                                  {statusInfo.label}
                                </span>
                                {statusInfo.available && (
                                  <span className="block text-[11px] text-ink-faint">
                                    {tier.minPerBooking}–{tier.maxPerBooking}{" "}
                                    per order
                                  </span>
                                )}
                              </div>

                              {statusInfo.available && !event.salesPaused && (
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    aria-label={`Decrease ${tier.name}`}
                                    onClick={() =>
                                      setTierQuantity(
                                        tier,
                                        qty === tier.minPerBooking ? 0 : qty - 1
                                      )
                                    }
                                    disabled={qty <= 0}
                                    className="w-7 h-7 rounded-xs border border-line-strong bg-paper text-ink font-bold disabled:opacity-40"
                                  >
                                    −
                                  </button>
                                  <span className="w-7 text-center font-bold text-ink">
                                    {qty}
                                  </span>
                                  <button
                                    type="button"
                                    aria-label={`Increase ${tier.name}`}
                                    onClick={() =>
                                      setTierQuantity(
                                        tier,
                                        qty === 0 ? tier.minPerBooking : qty + 1
                                      )
                                    }
                                    disabled={
                                      qty >=
                                      Math.min(
                                        tier.maxPerBooking,
                                        tier.availableCapacity
                                      )
                                    }
                                    className="w-7 h-7 rounded-xs border border-line-strong bg-paper text-ink font-bold disabled:opacity-40"
                                  >
                                    +
                                  </button>
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="text-center py-8 text-xs text-ink-muted">
                      No ticket tiers currently available.
                    </div>
                  )}

                  {/* Order Summary */}
                  <div className="p-4 rounded-sm bg-paper border border-line space-y-2 text-xs">
                    <div className="flex items-center justify-between text-ink-muted">
                      <span>Selected Tickets</span>
                      <span className="font-bold text-ink">
                        {totalSelectedTickets}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-sm font-extrabold text-ink pt-2 border-t border-line">
                      <span>
                        {event.feePayer === "CUSTOMER_PAYS" &&
                        totalAmountMinor > 0
                          ? "Ticket Subtotal"
                          : "Booking Total"}
                      </span>
                      <span>
                        {totalAmountMinor === 0 && totalSelectedTickets > 0
                          ? "Free"
                          : formatMoney(totalAmountMinor / 100, displayCurrency)}
                      </span>
                    </div>
                    {event.feePayer === "CUSTOMER_PAYS" &&
                      totalAmountMinor > 0 && (
                        <p className="text-[11px] text-ink-muted">
                          Platform service fee will be calculated at checkout.
                        </p>
                      )}
                  </div>

                  {event.salesPaused ? (
                    <button
                      type="button"
                      disabled
                      className="btn-v2 btn-v2--outline w-full opacity-60 cursor-not-allowed"
                    >
                      Ticket Sales Temporarily Unavailable
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={selectedItems.length === 0}
                      onClick={handleProceedToReview}
                      className="btn-v2 btn-v2--primary w-full"
                    >
                      Buy Ticket
                    </button>
                  )}
                </>
              ) : (
                <form onSubmit={handleCreateBooking} className="space-y-4">
                  {/* Itemized Breakdown */}
                  <div className="p-4 rounded-sm bg-paper border border-line space-y-2 text-xs">
                    {selectedItems.map((item) => (
                      <div
                        key={item.tier.id}
                        className="flex items-center justify-between"
                      >
                        <span className="text-ink-soft">
                          {item.quantity} × {item.tier.name}
                        </span>
                        <span className="font-bold text-ink">
                          {item.lineTotal === 0
                            ? "Free"
                            : formatMoney(
                                item.lineTotal / 100,
                                item.tier.currency
                              )}
                        </span>
                      </div>
                    ))}
                    <div className="flex items-center justify-between text-sm font-extrabold text-ink pt-2 border-t border-line">
                      <span>Total Due</span>
                      <span>
                        {totalAmountMinor === 0
                          ? "Free"
                          : formatMoney(
                              totalAmountMinor / 100,
                              displayCurrency
                            )}
                      </span>
                    </div>
                  </div>

                  {/* Customer Info */}
                  <div className="space-y-3">
                    <div>
                      <label htmlFor="customerName" className="label-v2 text-xs">
                        Full Name *
                      </label>
                      <input
                        id="customerName"
                        type="text"
                        required
                        value={customerName}
                        onChange={(e) => setCustomerName(e.target.value)}
                        className="field-v2 bg-paper text-xs py-2"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="customerEmail"
                        className="label-v2 text-xs"
                      >
                        Ticket Delivery Email *
                      </label>
                      <input
                        id="customerEmail"
                        type="email"
                        required
                        value={customerEmail}
                        onChange={(e) => setCustomerEmail(e.target.value)}
                        className="field-v2 bg-paper text-xs py-2"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="customerPhone"
                        className="label-v2 text-xs"
                      >
                        Phone Number *
                      </label>
                      <input
                        id="customerPhone"
                        type="tel"
                        required
                        value={customerPhone}
                        onChange={(e) => setCustomerPhone(e.target.value)}
                        placeholder="+234 801 234 5678"
                        className="field-v2 bg-paper text-xs py-2"
                      />
                    </div>
                  </div>

                  <p className="text-[11px] text-ink-muted leading-relaxed">
                    Tickets are held for{" "}
                    {APP_CONFIG.bookingHoldMinutes >= 60 &&
                    APP_CONFIG.bookingHoldMinutes % 60 === 0
                      ? `${APP_CONFIG.bookingHoldMinutes / 60} hour${
                          APP_CONFIG.bookingHoldMinutes === 60 ? "" : "s"
                        }`
                      : `${APP_CONFIG.bookingHoldMinutes} minutes`}{" "}
                    while you complete payment. Final totals are verified securely on the server.
                  </p>

                  <label className="flex items-start gap-2.5 p-3 rounded-sm border border-line bg-paper cursor-pointer hover:border-line-strong transition-colors has-[:checked]:border-ink">
                    <input
                      type="checkbox"
                      checked={checkoutConsent}
                      onChange={(e) => {
                        setCheckoutConsent(e.target.checked);
                        if (e.target.checked) setBookingError(null);
                      }}
                      required
                      className="mt-0.5 h-4 w-4 rounded-xs accent-amber shrink-0 cursor-pointer"
                    />
                    <span className="text-[11.5px] leading-relaxed text-ink-soft">
                      I agree to receive my ticket virtually (via email) and understand that all ticket purchases are final with no refunds unless the event is cancelled.
                    </span>
                  </label>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="btn-v2 btn-v2--primary w-full"
                  >
                    {submitting
                      ? totalAmountMinor === 0
                        ? "Issuing Free Tickets..."
                        : "Reserving Tickets..."
                      : totalAmountMinor === 0
                      ? "Claim Free Tickets →"
                      : "Pay now"}
                  </button>
                </form>
              )}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
