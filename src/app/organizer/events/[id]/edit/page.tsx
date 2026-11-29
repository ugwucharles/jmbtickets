"use client";

import { useEffect, useState, use } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Navbar } from "@/components/navigation/navbar";
import { BannerUploadField } from "@/components/events/banner-upload-field";
import { AddressAutocomplete } from "@/components/events/address-autocomplete";
import { EVENT_CATEGORIES } from "@/constants";
import { htmlToPlainText } from "@/lib/html-text";
import { fromLagosDatetimeLocal, toLagosDatetimeLocal } from "@/lib/format";

interface EventDateRow {
  startsAt: string;
  endsAt: string;
}

export default function EditEventPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const router = useRouter();
  const resolvedParams = use(params);
  const eventId = resolvedParams.id;

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [bannerUploading, setBannerUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Form states
  const [title, setTitle] = useState("");
  const [slug, setSlug] = useState("");
  const [category, setCategory] = useState("General");
  const [availableCategories, setAvailableCategories] = useState<string[]>([
    ...EVENT_CATEGORIES,
  ]);
  const [description, setDescription] = useState("");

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
  const [bannerUrl, setBannerUrl] = useState("");
  const currency = "NGN";
  const [feePayer, setFeePayer] = useState<"CUSTOMER_PAYS" | "ORGANIZER_PAYS">(
    "CUSTOMER_PAYS"
  );
  const [initialStatus, setInitialStatus] = useState<string>("DRAFT");
  const [status, setStatus] = useState<
    "DRAFT" | "PUBLISHED" | "SUSPENDED" | "CANCELLED" | "COMPLETED"
  >("DRAFT");

  // Dates
  const [dateType, setDateType] = useState<"single" | "multiple">("single");
  const [startsAt, setStartsAt] = useState("");
  const [endsAt, setEndsAt] = useState("");
  const [eventDates, setEventDates] = useState<EventDateRow[]>([
    { startsAt: "", endsAt: "" },
    { startsAt: "", endsAt: "" },
  ]);
  const [countdownEnabled, setCountdownEnabled] = useState(true);

  // Early Bird Discount
  const [earlyBirdEnabled, setEarlyBirdEnabled] = useState(false);
  const [earlyBirdType, setEarlyBirdType] = useState<"fixed" | "percentage">("fixed");
  const [earlyBirdAmount, setEarlyBirdAmount] = useState("5000");
  const [earlyBirdEndsAt, setEarlyBirdEndsAt] = useState("");
  const [ticketInstructions, setTicketInstructions] = useState("");

  // Location
  const [isOnline, setIsOnline] = useState(false);
  const [venue, setVenue] = useState("");
  const [address, setAddress] = useState("");
  const [city, setCity] = useState("");
  const [country, setCountry] = useState("");
  const [onlineStreamUrl, setOnlineStreamUrl] = useState("");

  useEffect(() => {
    fetch(`/api/organizer/events/${eventId}`, {
      credentials: "include",
      cache: "no-store",
    })
      .then((res) => {
        if (res.status === 401) {
          window.location.href = `/login?redirect=/organizer/events/${eventId}/edit`;
          return null;
        }
        return res.json();
      })
      .then((json) => {
        if (!json) return;
        if (json.success) {
          const ev = json.data;
          setTitle(ev.title || "");
          setSlug(ev.slug || "");
          setCategory(ev.category || "General");
          setDescription(htmlToPlainText(ev.description));
          setBannerUrl(ev.bannerUrl || "");
          setFeePayer(ev.feePayer || "CUSTOMER_PAYS");
          setInitialStatus(ev.status || "DRAFT");
          setStatus(ev.status || "DRAFT");

          if (ev.startsAt) {
            setStartsAt(toLagosDatetimeLocal(ev.startsAt));
          }
          if (ev.endsAt) {
            setEndsAt(toLagosDatetimeLocal(ev.endsAt));
          }
          setDateType(ev.dateType === "multiple" ? "multiple" : "single");
          if (Array.isArray(ev.eventDates) && ev.eventDates.length > 0) {
            setEventDates(
              ev.eventDates.map((d: { startsAt: string; endsAt: string }) => ({
                startsAt: toLagosDatetimeLocal(d.startsAt),
                endsAt: toLagosDatetimeLocal(d.endsAt),
              }))
            );
          } else if (ev.startsAt && ev.endsAt) {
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
              setEarlyBirdEndsAt(
                toLagosDatetimeLocal(ev.earlyBirdDiscount.endsAt)
              );
            }
          }
          setTicketInstructions(ev.ticketInstructions || "");
          setCountdownEnabled(ev.countdownEnabled !== false);

          setIsOnline(ev.isOnline || false);
          setVenue(ev.venue || "");
          setAddress(ev.address || "");
          setCity(ev.city || "");
          setCountry(ev.country || "");
          setOnlineStreamUrl(ev.onlineStreamUrl || "");
        } else {
          setError(json.error?.message || "Failed to load event.");
        }
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : "Network error");
      })
      .finally(() => setLoading(false));
  }, [eventId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (bannerUploading) return;
    setError(null);
    setSubmitting(true);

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
        resolvedStartsAtIso = fromLagosDatetimeLocal(startsAt);
        resolvedEndsAtIso = fromLagosDatetimeLocal(endsAt);
        if (new Date(resolvedEndsAtIso) <= new Date(resolvedStartsAtIso)) {
          throw new Error("Event end time must be after the start time.");
        }
      }

      if (!isOnline && !venue.trim()) {
        throw new Error("Venue name is required for in-person events.");
      }

      let earlyBirdPayload:
        | {
            enabled: boolean;
            discountType: "fixed" | "percentage";
            amount: number;
            endsAt: string;
          }
        | undefined;

      if (earlyBirdEnabled) {
        const parsedAmount = Number(earlyBirdAmount);
        if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
          throw new Error("Please enter a valid early bird discount amount greater than 0.");
        }
        if (earlyBirdType === "percentage" && parsedAmount >= 100) {
          throw new Error("Percentage early bird discount must be less than 100%.");
        }
        if (!earlyBirdEndsAt) {
          throw new Error("Please select an Early Bird discount end date & time.");
        }
        earlyBirdPayload = {
          enabled: true,
          discountType: earlyBirdType,
          amount: parsedAmount,
          endsAt: fromLagosDatetimeLocal(earlyBirdEndsAt),
        };
      } else {
        earlyBirdPayload = {
          enabled: false,
          discountType: earlyBirdType,
          amount: Number(earlyBirdAmount) || 0,
          endsAt: earlyBirdEndsAt
            ? fromLagosDatetimeLocal(earlyBirdEndsAt)
            : resolvedStartsAtIso,
        };
      }

      const payload = {
        title,
        slug: slug.trim() || undefined,
        category,
        description: description.trim() || undefined,
        bannerUrl: bannerUrl.trim() ? bannerUrl.trim() : null,
        ...(initialStatus === "DRAFT" ? { feePayer } : {}),
        currency,
        status,
        startsAt: resolvedStartsAtIso,
        endsAt: resolvedEndsAtIso,
        dateType,
        eventDates: dateType === "multiple" ? normalizedMultiDates : [],
        earlyBirdDiscount: earlyBirdPayload,
        ticketInstructions: ticketInstructions.trim() || null,
        countdownEnabled: dateType === "multiple" ? false : countdownEnabled,
        isOnline,
        venue: isOnline ? undefined : venue.trim() || undefined,
        address: isOnline ? undefined : address.trim() || undefined,
        city: isOnline ? undefined : city.trim() || undefined,
        country: isOnline ? undefined : country.trim() || undefined,
        onlineStreamUrl: isOnline ? onlineStreamUrl.trim() || undefined : undefined,
      };

      const res = await fetch(`/api/organizer/events/${eventId}`, {
        method: "PATCH",
        credentials: "include",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error?.message || "Failed to update event.");
      }

      router.refresh();
      router.push(`/organizer/events/${eventId}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Update failed.");
    } finally {
      setSubmitting(false);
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

  return (
    <div className="min-h-screen bg-paper text-ink-soft flex flex-col">
      <Navbar />

      <main className="flex-1 v2-container py-8 sm:py-12 max-w-4xl mx-auto space-y-8">
        <div className="pb-6 border-b border-line">
          <div className="flex items-center gap-2 text-xs text-ink-muted mb-2">
            <Link
              href={`/organizer/events/${eventId}`}
              className="hover:text-ink font-semibold"
            >
              ← Back to Event Details
            </Link>
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-ink">
            Edit Event
          </h1>
          <p className="text-sm text-ink-muted mt-1">
            Update event information, schedule, venue, and custom URL slug.
          </p>
        </div>

        {error && (
          <div className="p-4 rounded-sm bg-critical/10 border border-critical/30 text-sm text-critical">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-8">
          {/* Section 1: Overview */}
          <div className="card-v2 bg-paper p-6 sm:p-8 space-y-5">
            <h2 className="font-display text-base font-bold text-ink flex items-center gap-2.5">
              <span className="w-6 h-6 rounded-full bg-amber text-ink font-bold inline-flex items-center justify-center text-xs">
                1
              </span>
              Overview & Identification
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <label className="label-v2">
                  Event Title *
                </label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="field-v2 bg-paper"
                />
              </div>

              <div>
                <label className="label-v2">
                  Category *
                </label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="field-v2 bg-paper"
                >
                  {[...new Set([category, ...availableCategories])].map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="label-v2">
                  Custom URL Slug
                </label>
                <input
                  type="text"
                  value={slug}
                  onChange={(e) => setSlug(e.target.value)}
                  className="field-v2 bg-paper font-mono text-xs"
                />
              </div>

              <div>
                <label className="label-v2">
                  Currency *
                </label>
                <div className="field-v2 bg-paper-warm text-ink font-semibold flex items-center justify-between">
                  <span>NGN (₦) — Nigerian Naira</span>
                  <span className="text-[11px] font-mono text-ink-muted">NGN Only</span>
                </div>
              </div>

              <div className="sm:col-span-2">
                <label className="label-v2">
                  Event Description
                </label>
                <textarea
                  rows={4}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="field-v2 bg-paper"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="label-v2">
                  Platform Commission Fee Payer
                </label>
                <select
                  value={feePayer}
                  onChange={(e) =>
                    setFeePayer(
                      e.target.value as "CUSTOMER_PAYS" | "ORGANIZER_PAYS"
                    )
                  }
                  disabled={initialStatus !== "DRAFT"}
                  className="field-v2 bg-paper disabled:opacity-60"
                >
                  <option value="CUSTOMER_PAYS">
                    Customer Pays Fee (Ticket Price + 5% + ₦100 per paid ticket)
                  </option>
                  <option value="ORGANIZER_PAYS">
                    Organizer Pays Fee (5% + ₦100 deducted from organizer proceeds)
                  </option>
                </select>
                {initialStatus !== "DRAFT" && (
                  <p className="text-[11px] text-ink-muted mt-1">
                    Fee-payer selection is locked after an event is published.
                  </p>
                )}
              </div>

              <div className="sm:col-span-2">
                <BannerUploadField
                  value={bannerUrl}
                  onChange={setBannerUrl}
                  onUploadingChange={setBannerUploading}
                  disabled={submitting}
                />
              </div>
            </div>
          </div>

          {/* Section 2: Date & Schedule */}
          <div className="card-v2 bg-paper p-6 sm:p-8 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <h2 className="font-display text-base font-bold text-ink flex items-center gap-2.5">
                <span className="w-6 h-6 rounded-full bg-amber text-ink font-bold inline-flex items-center justify-center text-xs">
                  2
                </span>
                Date & Schedule
              </h2>

              <div className="inline-flex rounded-sm border border-line bg-paper-alt p-0.5 self-start sm:self-auto">
                <button
                  type="button"
                  onClick={() => setDateType("single")}
                  className={`px-3.5 py-1.5 rounded-xs text-xs font-bold transition-colors cursor-pointer ${
                    dateType === "single"
                      ? "bg-ink text-paper"
                      : "text-ink-muted hover:text-ink"
                  }`}
                >
                  Single Date
                </button>
                <button
                  type="button"
                  onClick={() => setDateType("multiple")}
                  className={`px-3.5 py-1.5 rounded-xs text-xs font-bold transition-colors cursor-pointer ${
                    dateType === "multiple"
                      ? "bg-ink text-paper"
                      : "text-ink-muted hover:text-ink"
                  }`}
                >
                  Multiple Dates
                </button>
              </div>
            </div>

            {dateType === "single" ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="label-v2">
                    Starts At *
                  </label>
                  <input
                    type="datetime-local"
                    required
                    value={startsAt}
                    onChange={(e) => setStartsAt(e.target.value)}
                    className="field-v2 bg-paper"
                  />
                </div>

                <div>
                  <label className="label-v2">
                    Ends At *
                  </label>
                  <input
                    type="datetime-local"
                    required
                    value={endsAt}
                    onChange={(e) => setEndsAt(e.target.value)}
                    className="field-v2 bg-paper"
                  />
                </div>

                <div className="sm:col-span-2 pt-2 border-t border-line flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <span className="label-v2 mb-0.5">Countdown Status</span>
                    <p className="text-xs text-ink-muted">
                      Display a live countdown timer and &ldquo;Add to Calendar&rdquo; button on the public event page.
                    </p>
                  </div>
                  <div className="inline-flex rounded-sm border border-line bg-paper-alt p-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setCountdownEnabled(true)}
                      className={`px-3.5 py-1.5 rounded-xs text-xs font-bold transition-colors cursor-pointer ${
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
                      className={`px-3.5 py-1.5 rounded-xs text-xs font-bold transition-colors cursor-pointer ${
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
            ) : (
              <div className="space-y-4">
                <p className="text-xs text-ink-muted">
                  Add each date and time session for this multi-day event. Attendees will see a{" "}
                  <strong className="text-ink">Select Date</strong> dropdown above the tickets on the event page.
                </p>

                <div className="space-y-3">
                  {eventDates.map((row, idx) => (
                    <div
                      key={idx}
                      className="p-4 rounded-sm border border-line bg-paper-warm grid grid-cols-1 sm:grid-cols-12 gap-3 items-end"
                    >
                      <div className="sm:col-span-5">
                        <label className="label-v2 text-xs">
                          Day / Session #{idx + 1} — Starts At *
                        </label>
                        <input
                          type="datetime-local"
                          required
                          value={row.startsAt}
                          onChange={(e) =>
                            setEventDates((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, startsAt: e.target.value } : item
                              )
                            )
                          }
                          className="field-v2 bg-paper text-xs"
                        />
                      </div>

                      <div className="sm:col-span-5">
                        <label className="label-v2 text-xs">
                          Day / Session #{idx + 1} — Ends At *
                        </label>
                        <input
                          type="datetime-local"
                          required
                          value={row.endsAt}
                          onChange={(e) =>
                            setEventDates((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, endsAt: e.target.value } : item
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
                              setEventDates((prev) => prev.filter((_, i) => i !== idx))
                            }
                            className="btn-v2 btn-v2--ghost btn-v2--sm text-critical hover:text-critical"
                          >
                            Remove
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>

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

          {/* Early Bird Discount */}
          <div className="card-v2 bg-paper p-6 sm:p-8 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-base font-bold text-ink">
                  Early Bird Discount
                </h2>
                <p className="text-xs text-ink-muted">
                  Automatically discount paid tickets before a deadline and display the crossed-out original price on the event page.
                </p>
              </div>
              <div className="inline-flex rounded-sm border border-line bg-paper-alt p-0.5 self-start sm:self-auto">
                <button
                  type="button"
                  onClick={() => setEarlyBirdEnabled(false)}
                  className={`px-3.5 py-1.5 rounded-xs text-xs font-bold transition-colors cursor-pointer ${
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
                  className={`px-3.5 py-1.5 rounded-xs text-xs font-bold transition-colors cursor-pointer ${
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
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-3 border-t border-line">
                <div>
                  <label className="label-v2 text-xs">Discount Type *</label>
                  <select
                    value={earlyBirdType}
                    onChange={(e) =>
                      setEarlyBirdType(
                        e.target.value === "percentage" ? "percentage" : "fixed"
                      )
                    }
                    className="field-v2 bg-paper text-xs"
                  >
                    <option value="fixed">Fixed Amount (₦ off)</option>
                    <option value="percentage">Percentage (% off)</option>
                  </select>
                </div>

                <div>
                  <label className="label-v2 text-xs">
                    Discount {earlyBirdType === "percentage" ? "Percentage (%)" : "Amount (₦)"} *
                  </label>
                  <input
                    type="number"
                    min="1"
                    max={earlyBirdType === "percentage" ? "99" : undefined}
                    step="any"
                    required={earlyBirdEnabled}
                    value={earlyBirdAmount}
                    onChange={(e) => setEarlyBirdAmount(e.target.value)}
                    className="field-v2 bg-paper text-xs"
                  />
                </div>

                <div>
                  <label className="label-v2 text-xs">
                    Discount End Date &amp; Time *
                  </label>
                  <input
                    type="datetime-local"
                    required={earlyBirdEnabled}
                    value={earlyBirdEndsAt}
                    onChange={(e) => setEarlyBirdEndsAt(e.target.value)}
                    className="field-v2 bg-paper text-xs"
                  />
                </div>
              </div>
            )}

            <div className="pt-4 border-t border-line space-y-2">
              <label className="label-v2 text-xs">
                Ticket Instructions / Gate Rules (Printed on E-Ticket PDF)
              </label>
              <p className="text-xs text-ink-muted">
                Custom entry instructions, dress code, or gate rules printed inside the{" "}
                <strong className="text-ink">Important Information</strong> box on every customer&apos;s E-Ticket PDF (leave blank to use default instructions).
              </p>
              <textarea
                rows={4}
                value={ticketInstructions}
                onChange={(e) => setTicketInstructions(e.target.value)}
                placeholder={`• Present your ticket (digital or printed) at the entrance.\n• Arrive 30–60 minutes before the event starts.\n• Dress code / special gate instructions...`}
                className="field-v2 bg-paper text-xs"
              />
            </div>
          </div>

          {/* Section 3: Location / Stream */}
          <div className="card-v2 bg-paper p-6 sm:p-8 space-y-5">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-bold text-ink flex items-center gap-2.5">
                <span className="w-6 h-6 rounded-full bg-amber text-ink font-bold inline-flex items-center justify-center text-xs">
                  3
                </span>
                Event Location
              </h2>

              <label className="flex items-center gap-2 cursor-pointer text-xs font-semibold text-ink">
                <input
                  type="checkbox"
                  checked={isOnline}
                  onChange={(e) => setIsOnline(e.target.checked)}
                  className="rounded-xs text-amber focus:ring-0"
                />
                Virtual / online stream
              </label>
            </div>

            {isOnline ? (
              <div>
                <label className="label-v2">
                  Online Stream URL
                </label>
                <input
                  type="url"
                  value={onlineStreamUrl}
                  onChange={(e) => setOnlineStreamUrl(e.target.value)}
                  className="field-v2 bg-paper"
                />
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label className="label-v2">
                    Venue Name
                  </label>
                  <input
                    type="text"
                    value={venue}
                    onChange={(e) => setVenue(e.target.value)}
                    className="field-v2 bg-paper"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="label-v2">
                    Street Address
                  </label>
                  <AddressAutocomplete
                    value={address}
                    onChange={setAddress}
                    onSelectLocation={(loc) => {
                      if (loc.city) setCity(loc.city);
                      if (loc.country) setCountry(loc.country);
                    }}
                    className="field-v2 bg-paper"
                  />
                </div>

                <div>
                  <label className="label-v2">
                    City
                  </label>
                  <input
                    type="text"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="field-v2 bg-paper"
                  />
                </div>

                <div>
                  <label className="label-v2">
                    Country
                  </label>
                  <input
                    type="text"
                    value={country}
                    onChange={(e) => setCountry(e.target.value)}
                    className="field-v2 bg-paper"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Action Bar */}
          <div className="flex items-center justify-between pt-4 border-t border-line">
            <Link
              href={`/organizer/events/${eventId}`}
              className="btn-v2 btn-v2--ghost"
            >
              Cancel
            </Link>

            <button
              type="submit"
              disabled={submitting || bannerUploading}
              className="btn-v2 btn-v2--primary"
            >
              {bannerUploading
                ? "Uploading Banner..."
                : submitting
                ? "Saving..."
                : "Save Changes"}
            </button>
          </div>
        </form>
      </main>
    </div>
  );
}
