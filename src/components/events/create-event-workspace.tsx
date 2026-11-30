"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { BannerUploadField } from "@/components/events/banner-upload-field";
import { AddressAutocomplete } from "@/components/events/address-autocomplete";
import { EVENT_CATEGORIES } from "@/constants";
import {
  AdminAddSubaccountModal,
  CreatedAdminPaymentAccount,
} from "@/components/admin/admin-add-subaccount-modal";

interface TicketTypeRow {
  name: string;
  description: string;
  price: number;
  totalCapacity: number;
  minPerBooking: number;
  maxPerBooking: number;
}

interface AdminOrganizerOption {
  id: string;
  organizationName: string;
  email: string;
  isVerified: boolean;
  isSuspended: boolean;
  paystackSubaccount: {
    id: string;
    providerAccountId: string;
    bankName: string | null;
    accountName: string | null;
    accountNumberLast4: string | null;
    isVerified: boolean;
    isPayoutEligible: boolean;
    isDefault: boolean;
  } | null;
}

interface CreateEventWorkspaceProps {
  mode: "admin" | "organizer";
  initialOrganizerId?: string;
}

export function CreateEventWorkspace({
  mode,
  initialOrganizerId,
}: CreateEventWorkspaceProps) {
  const router = useRouter();
  const isAdminMode = mode === "admin";
  const backHref = isAdminMode ? "/admin/events" : "/organizer/events";
  const loginRedirect = isAdminMode ? "/admin/events/new" : "/organizer/events/new";

  const [authChecking, setAuthChecking] = useState(true);
  const [authBlockedMessage, setAuthBlockedMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [bannerUploading, setBannerUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Admin mode: organizer selection + Paystack subaccount readiness
  const [organizers, setOrganizers] = useState<AdminOrganizerOption[]>([]);
  const [organizerSearch, setOrganizerSearch] = useState("");
  const [selectedOrganizerId, setSelectedOrganizerId] = useState(
    initialOrganizerId || ""
  );
  const [subaccountModalOpen, setSubaccountModalOpen] = useState(false);
  const [subaccountNotice, setSubaccountNotice] = useState<string | null>(null);

  const loadAdminOrganizers = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/organizers?pageSize=100&status=ACTIVE", {
        credentials: "include",
        cache: "no-store",
      });
      if (res.status === 401) {
        window.location.href = `/login?redirect=${encodeURIComponent(loginRedirect)}`;
        return;
      }
      const json = await res.json();
      if (!json.success) {
        setAuthBlockedMessage(
          json.error?.message ||
            "Super Admin privileges are required to create events on behalf of organizers."
        );
        return;
      }
      const mapped: AdminOrganizerOption[] = (json.data || []).map(
        (o: {
          id: string;
          organizationName: string;
          isVerified: boolean;
          isSuspended: boolean;
          user?: { email?: string };
          paystackSubaccount?: AdminOrganizerOption["paystackSubaccount"];
        }) => ({
          id: o.id,
          organizationName: o.organizationName,
          email: o.user?.email || "",
          isVerified: Boolean(o.isVerified),
          isSuspended: Boolean(o.isSuspended),
          paystackSubaccount: o.paystackSubaccount ?? null,
        })
      );
      mapped.sort((a, b) =>
        a.organizationName.localeCompare(b.organizationName)
      );
      setOrganizers(mapped);
    } catch {
      setAuthBlockedMessage("Unable to load registered organizers.");
    } finally {
      setAuthChecking(false);
    }
  }, [loginRedirect]);

  useEffect(() => {
    if (isAdminMode) {
      void loadAdminOrganizers();
      return;
    }

    fetch("/api/organizer/profile", { credentials: "include" })
      .then((res) => {
        if (res.status === 401) {
          window.location.href = `/login?redirect=${encodeURIComponent(loginRedirect)}`;
          return null;
        }
        return res.json();
      })
      .then((json) => {
        if (!json) return;
        if (!json.success) {
          setAuthBlockedMessage(
            json.error?.message ||
              "Only Organizer, Admin, or Super Admin accounts can create events."
          );
        }
      })
      .catch(() => {
        setAuthBlockedMessage("Unable to verify your session.");
      })
      .finally(() => setAuthChecking(false));
  }, [isAdminMode, loadAdminOrganizers, loginRedirect]);

  const filteredOrganizers = useMemo(() => {
    const q = organizerSearch.trim().toLowerCase();
    if (!q) return organizers;
    return organizers.filter(
      (o) =>
        o.organizationName.toLowerCase().includes(q) ||
        o.email.toLowerCase().includes(q)
    );
  }, [organizers, organizerSearch]);

  const selectedOrganizer = useMemo(
    () => organizers.find((o) => o.id === selectedOrganizerId) || null,
    [organizers, selectedOrganizerId]
  );

  const selectedHasVerifiedPaystack = Boolean(
    selectedOrganizer?.paystackSubaccount?.isVerified &&
      selectedOrganizer?.paystackSubaccount?.isPayoutEligible
  );

  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("Concerts");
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
  const [status, setStatus] = useState<"DRAFT" | "PUBLISHED">("DRAFT");

  const [startsAt, setStartsAt] = useState("");
  const [endsAt, setEndsAt] = useState("");
  const [dateType, setDateType] = useState<"single" | "multiple">("single");
  const [multipleDates, setMultipleDates] = useState<
    Array<{ startsAt: string; endsAt: string }>
  >([
    { startsAt: "", endsAt: "" },
    { startsAt: "", endsAt: "" },
  ]);
  const [countdownEnabled, setCountdownEnabled] = useState(true);

  const [earlyBirdEnabled, setEarlyBirdEnabled] = useState(false);
  const [earlyBirdDiscountType, setEarlyBirdDiscountType] = useState<
    "fixed" | "percentage"
  >("fixed");
  const [earlyBirdAmount, setEarlyBirdAmount] = useState<number>(2000);
  const [earlyBirdEndsAt, setEarlyBirdEndsAt] = useState("");
  const [ticketInstructions, setTicketInstructions] = useState("");

  const addDateSlotRow = () => {
    setMultipleDates((prev) => [...prev, { startsAt: "", endsAt: "" }]);
  };

  const removeDateSlotRow = (idx: number) => {
    setMultipleDates((prev) =>
      prev.length <= 1 ? prev : prev.filter((_, i) => i !== idx)
    );
  };

  const updateDateSlotRow = (
    idx: number,
    field: "startsAt" | "endsAt",
    value: string
  ) => {
    setMultipleDates((prev) =>
      prev.map((row, i) => (i === idx ? { ...row, [field]: value } : row))
    );
  };

  const [isOnline, setIsOnline] = useState(false);
  const [venue, setVenue] = useState("");
  const [address, setAddress] = useState("");
  const [city, setCity] = useState("");
  const [country, setCountry] = useState("Nigeria");
  const [onlineStreamUrl, setOnlineStreamUrl] = useState("");

  const [pricingMode, setPricingMode] = useState<
    "free" | "variation" | "normal"
  >("variation");

  const [singleTicket, setSingleTicket] = useState<TicketTypeRow>({
    name: "Regular",
    description: "",
    price: 5000,
    totalCapacity: 100,
    minPerBooking: 1,
    maxPerBooking: 10,
  });

  const [ticketTypes, setTicketTypes] = useState<TicketTypeRow[]>([
    {
      name: "Regular",
      description: "",
      price: 5000,
      totalCapacity: 100,
      minPerBooking: 1,
      maxPerBooking: 10,
    },
  ]);

  const addTicketType = () => {
    setTicketTypes([
      ...ticketTypes,
      {
        name: "",
        description: "",
        price: 15000,
        totalCapacity: 50,
        minPerBooking: 1,
        maxPerBooking: 10,
      },
    ]);
  };

  const removeTicketType = (index: number) => {
    if (ticketTypes.length <= 1) return;
    setTicketTypes(ticketTypes.filter((_, i) => i !== index));
  };

  const updateTicketType = (
    index: number,
    field: keyof TicketTypeRow,
    value: string | number
  ) => {
    const updated = [...ticketTypes];
    updated[index] = { ...updated[index], [field]: value };
    setTicketTypes(updated);
  };

  const updateSingleTicket = (
    field: keyof TicketTypeRow,
    value: string | number
  ) => {
    setSingleTicket((prev) => ({ ...prev, [field]: value }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      if (isAdminMode && !selectedOrganizerId) {
        throw new Error("Please select an organizer to assign this event to.");
      }

      const effectiveTickets: TicketTypeRow[] =
        pricingMode === "free"
          ? [
              {
                ...singleTicket,
                name: singleTicket.name.trim() || "Free Ticket",
                price: 0,
                minPerBooking: 1,
              },
            ]
          : pricingMode === "normal"
          ? [
              {
                ...singleTicket,
                minPerBooking: 1,
              },
            ]
          : ticketTypes.map((t) => ({
              ...t,
              minPerBooking: 1,
            }));

      const hasPaidTier = effectiveTickets.some((t) => Number(t.price) > 0);
      if (
        isAdminMode &&
        status === "PUBLISHED" &&
        hasPaidTier &&
        !selectedHasVerifiedPaystack
      ) {
        throw new Error(
          "This organizer does not have a verified Paystack subaccount yet. Add their Paystack subaccount above before publishing a paid event, or save as Draft first."
        );
      }

      let effectiveStartsAtIso = "";
      let effectiveEndsAtIso = "";
      let normalizedEventDates: Array<{
        id: string;
        startsAt: string;
        endsAt: string;
      }> = [];

      if (dateType === "multiple") {
        const filled = multipleDates.filter(
          (row) => row.startsAt.trim() && row.endsAt.trim()
        );
        if (filled.length === 0) {
          throw new Error(
            "Please add at least one valid start and end date row for a Multiple Days event."
          );
        }
        normalizedEventDates = filled.map((row, idx) => {
          const s = new Date(row.startsAt);
          const eDate = new Date(row.endsAt);
          if (isNaN(s.getTime()) || isNaN(eDate.getTime())) {
            throw new Error(`Date row #${idx + 1} has an invalid date or time.`);
          }
          if (eDate <= s) {
            throw new Error(
              `Date row #${idx + 1}: End time must be after start time.`
            );
          }
          return {
            id: `slot-${idx + 1}`,
            startsAt: s.toISOString(),
            endsAt: eDate.toISOString(),
          };
        });
        normalizedEventDates.sort(
          (a, b) =>
            new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime()
        );
        effectiveStartsAtIso = normalizedEventDates[0].startsAt;
        const latestEndMs = Math.max(
          ...normalizedEventDates.map((d) => new Date(d.endsAt).getTime())
        );
        effectiveEndsAtIso = new Date(latestEndMs).toISOString();
      } else {
        if (!startsAt || !endsAt) {
          throw new Error("Please select the event start and end date & time.");
        }
        if (new Date(endsAt) <= new Date(startsAt)) {
          throw new Error("Event end time must be after the start time.");
        }
        effectiveStartsAtIso = new Date(startsAt).toISOString();
        effectiveEndsAtIso = new Date(endsAt).toISOString();
      }

      if (pricingMode !== "free" && earlyBirdEnabled) {
        if (!earlyBirdAmount || earlyBirdAmount <= 0) {
          throw new Error(
            "Please enter a valid Early Bird discount amount greater than 0."
          );
        }
        if (earlyBirdDiscountType === "percentage" && earlyBirdAmount >= 100) {
          throw new Error("Early Bird percentage discount must be less than 100%.");
        }
        if (!earlyBirdEndsAt) {
          throw new Error(
            "Please select the Early Bird discount end date and time."
          );
        }
      }

      if (!isOnline && !venue.trim()) {
        throw new Error("Venue name is required for in-person events.");
      }

      if (isOnline && !onlineStreamUrl.trim()) {
        throw new Error(
          "Online streaming URL is required for virtual events."
        );
      }

      const payload = {
        title,
        category,
        description: description.trim() || undefined,
        bannerUrl: bannerUrl.trim() || undefined,
        feePayer,
        currency,
        status,
        startsAt: effectiveStartsAtIso,
        endsAt: effectiveEndsAtIso,
        countdownEnabled: dateType === "single" ? countdownEnabled : false,
        dateType,
        eventDates: dateType === "multiple" ? normalizedEventDates : [],
        earlyBirdDiscount:
          pricingMode !== "free" && earlyBirdEnabled
            ? {
                enabled: true,
                discountType: earlyBirdDiscountType,
                amount: Number(earlyBirdAmount),
                endsAt: new Date(earlyBirdEndsAt).toISOString(),
              }
            : {
                enabled: false,
                discountType: earlyBirdDiscountType,
                amount: 0,
                endsAt: "",
              },
        ticketInstructions: ticketInstructions.trim() || null,
        isOnline,
        venue: isOnline ? undefined : venue.trim() || undefined,
        address: isOnline ? undefined : address.trim() || undefined,
        city: isOnline ? undefined : city.trim() || undefined,
        country: isOnline ? undefined : country.trim() || undefined,
        onlineStreamUrl: isOnline ? onlineStreamUrl.trim() || undefined : undefined,
        ticketTypes: effectiveTickets.map((t) => ({
          name: t.name.trim(),
          description: t.description.trim() || undefined,
          price: t.price,
          currency,
          totalCapacity: t.totalCapacity,
          minPerBooking: 1,
          maxPerBooking: Math.min(100, Math.max(1, t.maxPerBooking)),
        })),
      };

      const endpoint = isAdminMode ? "/api/admin/events" : "/api/organizer/events";
      const submitBody = isAdminMode
        ? { ...payload, organizerId: selectedOrganizerId }
        : payload;

      const res = await fetch(endpoint, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(submitBody),
      });

      const json = await res.json();

      if (!json.success) {
        throw new Error(json.error?.message || "Failed to create event.");
      }

      router.push(
        isAdminMode
          ? `/admin/events/${json.data.id}`
          : `/organizer/events/${json.data.id}`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Submission failed.");
    } finally {
      setSubmitting(false);
    }
  };

  if (authChecking) {
    return (
      <div className="flex items-center justify-center p-8">
        <div className="w-8 h-8 border-2 border-amber border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (authBlockedMessage) {
    return (
      <div className="max-w-md mx-auto card-v2 bg-paper p-6 sm:p-8 text-center space-y-4">
        <h2 className="font-display text-xl font-bold text-ink">
          Organizer Access Required
        </h2>
        <p className="text-sm text-critical">{authBlockedMessage}</p>
      </div>
    );
  }

  return (
    <div className="max-w-4xl space-y-8">
      {error && (
        <div className="p-4 rounded-sm bg-critical/10 border border-critical/30 text-sm text-critical">
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-8">
        {/* Admin Mode: Required Event Organizer Selector + Live Paystack Subaccount Status */}
        {isAdminMode && (
          <div className="card-v2 bg-paper p-6 sm:p-8 space-y-4 border-amber/30">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-base font-bold text-ink flex items-center gap-2.5">
                <span className="w-6 h-6 rounded-full bg-ink text-amber font-bold inline-flex items-center justify-center text-xs">
                  ★
                </span>
                Event Organizer &amp; Payout Routing
              </h2>
              <Link
                href="/admin/organizers?create=1"
                className="text-xs font-semibold text-accent hover:underline"
              >
                + Register New Organizer
              </Link>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="admin-org-search" className="label-v2">
                  Filter Organizers
                </label>
                <input
                  id="admin-org-search"
                  type="search"
                  value={organizerSearch}
                  onChange={(e) => setOrganizerSearch(e.target.value)}
                  placeholder="Search by brand name or email..."
                  className="field-v2 bg-paper"
                />
              </div>

              <div>
                <label htmlFor="admin-org-select" className="label-v2">
                  Select Organizer *
                </label>
                <select
                  id="admin-org-select"
                  required
                  value={selectedOrganizerId}
                  onChange={(e) => {
                    setSelectedOrganizerId(e.target.value);
                    setSubaccountNotice(null);
                  }}
                  className="field-v2 bg-paper"
                >
                  <option value="">-- Choose an organizer --</option>
                  {filteredOrganizers.map((o) => {
                    const ready = Boolean(
                      o.paystackSubaccount?.isVerified &&
                        o.paystackSubaccount?.isPayoutEligible
                    );
                    return (
                      <option key={o.id} value={o.id}>
                        {o.organizationName} ({o.email})
                        {ready ? " — Paystack Ready" : " — No Subaccount"}
                      </option>
                    );
                  })}
                </select>
              </div>
            </div>

            {subaccountNotice && (
              <div className="p-3 rounded-sm bg-positive-soft border border-positive/30 text-xs text-positive font-medium">
                {subaccountNotice}
              </div>
            )}

            {selectedOrganizer && (
              selectedHasVerifiedPaystack && selectedOrganizer.paystackSubaccount ? (
                <div className="p-4 rounded-sm bg-positive-soft border border-positive/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-0.5 text-xs">
                    <div className="flex items-center gap-2">
                      <span className="badge-v2 badge-v2--positive">
                        ✓ Paystack Ready
                      </span>
                      <span className="font-bold text-ink">
                        {selectedOrganizer.organizationName}
                      </span>
                    </div>
                    <p className="text-ink-soft">
                      Ticket sales will split directly to{" "}
                      <strong className="text-ink">
                        {selectedOrganizer.paystackSubaccount.bankName || "Paystack"}
                        {selectedOrganizer.paystackSubaccount.accountNumberLast4
                          ? ` ••••${selectedOrganizer.paystackSubaccount.accountNumberLast4}`
                          : ""}
                      </strong>{" "}
                      <span className="font-mono text-[11px] text-ink-muted">
                        ({selectedOrganizer.paystackSubaccount.providerAccountId})
                      </span>
                    </p>
                  </div>
                </div>
              ) : (
                <div className="p-4 rounded-sm bg-amber-tint border border-amber/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-1 text-xs">
                    <div className="flex items-center gap-2">
                      <span className="badge-v2 badge-v2--notice">
                        ⚠ No Paystack Subaccount Linked
                      </span>
                      <span className="font-bold text-ink">
                        {selectedOrganizer.organizationName}
                      </span>
                    </div>
                    <p className="text-ink-soft">
                      Paid events require a verified Paystack subaccount before publishing so
                      ticket funds route directly to the organizer. You can add their
                      subaccount right now or save this event as a Draft.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSubaccountModalOpen(true)}
                    className="btn-v2 btn-v2--primary btn-v2--sm shrink-0"
                  >
                    + Add Paystack Subaccount
                  </button>
                </div>
              )
            )}
          </div>
        )}

        {/* Section 1: Basic Information */}
        <div className="card-v2 bg-paper p-6 sm:p-8 space-y-5">
          <h2 className="font-display text-base font-bold text-ink flex items-center gap-2.5">
            <span className="w-6 h-6 rounded-full bg-amber text-[#0f0e0c] font-bold inline-flex items-center justify-center text-xs">
              1
            </span>
            Event Overview
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="label-v2">Event Title *</label>
              <input
                type="text"
                required
                placeholder="e.g. Summer Music Festival 2026"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="field-v2 bg-paper"
              />
            </div>

            <div>
              <label className="label-v2">Category *</label>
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
              <label className="label-v2">Currency *</label>
              <div className="field-v2 bg-paper-alt text-ink font-semibold flex items-center justify-between">
                <span>NGN (₦) — Nigerian Naira</span>
                <span className="text-[11px] font-mono text-ink-muted">NGN Only</span>
              </div>
            </div>

            <div className="sm:col-span-2">
              <label className="label-v2">Event Description</label>
              <textarea
                rows={4}
                placeholder="Describe your event schedule, performers, special perks, and venue policies..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="field-v2 bg-paper"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="label-v2">Platform Commission Fee Payer *</label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setFeePayer("CUSTOMER_PAYS")}
                  className={`p-3.5 rounded-sm border text-left transition-colors ${
                    feePayer === "CUSTOMER_PAYS"
                      ? "border-amber bg-amber/10 text-ink"
                      : "border-line bg-paper text-ink-muted hover:border-ink/40"
                  }`}
                >
                  <div className="text-sm font-bold text-ink">
                    Customer Pays Fee
                  </div>
                  <div className="text-xs text-ink-muted mt-0.5">
                    Buyer pays ticket price + 5% + ₦100 per paid ticket; you receive 100% of ticket price.
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setFeePayer("ORGANIZER_PAYS")}
                  className={`p-3.5 rounded-sm border text-left transition-colors ${
                    feePayer === "ORGANIZER_PAYS"
                      ? "border-amber bg-amber/10 text-ink"
                      : "border-line bg-paper text-ink-muted hover:border-ink/40"
                  }`}
                >
                  <div className="text-sm font-bold text-ink">
                    Organizer Pays Fee
                  </div>
                  <div className="text-xs text-ink-muted mt-0.5">
                    Buyer pays advertised price; 5% + ₦100 per paid ticket is deducted from your proceeds.
                  </div>
                </button>
              </div>
              <p className="text-[11px] text-ink-muted mt-1.5">
                Can be changed anytime in Edit Event. Paid tickets must be at least ₦200 (free tickets attract ₦0 commission).
              </p>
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

        {/* Section 2: Date & Time */}
        <div className="card-v2 bg-paper p-6 sm:p-8 space-y-5">
          <h2 className="font-display text-base font-bold text-ink flex items-center gap-2.5">
            <span className="w-6 h-6 rounded-full bg-amber text-[#0f0e0c] font-bold inline-flex items-center justify-center text-xs">
              2
            </span>
            Date &amp; Schedule
          </h2>

          {/* Date Type Toggle (Single vs Multiple) */}
          <div>
            <label className="label-v2">Date Type *</label>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  { key: "single", label: "Single" },
                  { key: "multiple", label: "Multiple" },
                ] as const
              ).map((opt) => {
                const active = dateType === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => setDateType(opt.key)}
                    className={`px-4 py-2.5 rounded-sm border text-xs font-bold transition-colors cursor-pointer ${
                      active
                        ? "bg-ink text-paper border-ink"
                        : "bg-paper-alt text-ink-soft border-line hover:text-ink hover:border-ink/40"
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {dateType === "single" ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="label-v2">Starts At *</label>
                <input
                  type="datetime-local"
                  required
                  value={startsAt}
                  onChange={(e) => setStartsAt(e.target.value)}
                  className="field-v2 bg-paper"
                />
              </div>

              <div>
                <label className="label-v2">Ends At *</label>
                <input
                  type="datetime-local"
                  required
                  value={endsAt}
                  onChange={(e) => setEndsAt(e.target.value)}
                  className="field-v2 bg-paper"
                />
              </div>

              <div className="sm:col-span-2 pt-2 border-t border-line">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <label className="label-v2 mb-0.5">Countdown Status</label>
                    <p className="text-xs text-ink-muted">
                      Show a live event countdown timer and &ldquo;Add to
                      Calendar&rdquo; option on the event page.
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
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-ink-soft">
                  Add each day / session for this multi-day event. Buyers will
                  see a &ldquo;Select Date&rdquo; dropdown on the event page.
                </span>
                <button
                  type="button"
                  onClick={addDateSlotRow}
                  className="btn-v2 btn-v2--outline btn-v2--sm shrink-0"
                >
                  + Add Date Row
                </button>
              </div>

              <div className="space-y-3">
                {multipleDates.map((row, idx) => (
                  <div
                    key={idx}
                    className="p-4 rounded-sm bg-paper-alt border border-line space-y-3"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-ink uppercase tracking-wider">
                        Day / Session #{idx + 1}
                      </span>
                      {multipleDates.length > 1 && (
                        <button
                          type="button"
                          onClick={() => removeDateSlotRow(idx)}
                          className="text-xs text-critical hover:underline cursor-pointer"
                        >
                          Remove
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="label-v2 text-xs">
                          Start Date &amp; Time *
                        </label>
                        <input
                          type="datetime-local"
                          required
                          value={row.startsAt}
                          onChange={(e) =>
                            updateDateSlotRow(idx, "startsAt", e.target.value)
                          }
                          className="field-v2 bg-paper text-xs py-2"
                        />
                      </div>
                      <div>
                        <label className="label-v2 text-xs">
                          End Date &amp; Time *
                        </label>
                        <input
                          type="datetime-local"
                          required
                          value={row.endsAt}
                          onChange={(e) =>
                            updateDateSlotRow(idx, "endsAt", e.target.value)
                          }
                          className="field-v2 bg-paper text-xs py-2"
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Section 3: Location / Stream */}
        <div className="card-v2 bg-paper p-6 sm:p-8 space-y-5">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-bold text-ink flex items-center gap-2.5">
              <span className="w-6 h-6 rounded-full bg-amber text-[#0f0e0c] font-bold inline-flex items-center justify-center text-xs">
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
              <label className="label-v2">Online Stream URL / Webinar Link *</label>
              <input
                type="url"
                placeholder="https://zoom.us/j/... or https://youtube.com/live/..."
                value={onlineStreamUrl}
                onChange={(e) => setOnlineStreamUrl(e.target.value)}
                className="field-v2 bg-paper"
              />
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <label className="label-v2">Venue Name *</label>
                <input
                  type="text"
                  placeholder="e.g. Grand Exhibition Hall, Center Park"
                  value={venue}
                  onChange={(e) => setVenue(e.target.value)}
                  className="field-v2 bg-paper"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="label-v2">Street Address</label>
                <AddressAutocomplete
                  value={address}
                  onChange={setAddress}
                  onSelectLocation={(loc) => {
                    if (loc.city) setCity(loc.city);
                    if (loc.country) setCountry(loc.country);
                  }}
                  placeholder="123 Main Boulevard, Suite 400"
                  className="field-v2 bg-paper"
                />
              </div>

              <div>
                <label className="label-v2">City</label>
                <input
                  type="text"
                  placeholder="e.g. Lagos, London, New York"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="field-v2 bg-paper"
                />
              </div>

              <div>
                <label className="label-v2">Country</label>
                <input
                  type="text"
                  placeholder="e.g. Nigeria, United Kingdom"
                  value={country}
                  onChange={(e) => setCountry(e.target.value)}
                  className="field-v2 bg-paper"
                />
              </div>
            </div>
          )}
        </div>

        {/* Section 4: Tickets & Pricing (Legacy-style Free / Variation Wise / Without Variation) */}
        <div className="card-v2 bg-paper p-6 sm:p-8 space-y-5">
          <div>
            <h2 className="font-display text-base font-bold text-ink flex items-center gap-2.5">
              <span className="w-6 h-6 rounded-full bg-amber text-[#0f0e0c] font-bold inline-flex items-center justify-center text-xs">
                4
              </span>
              Tickets &amp; Pricing
            </h2>
            <p className="text-xs text-ink-muted mt-0.5">
              Choose free tickets, a single ticket price, or variation wise to add multiple ticket types.
            </p>
          </div>

          {/* Pricing Type Selector */}
          <div>
            <label className="label-v2">Pricing *</label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {(
                [
                  { key: "free", label: "Free Tickets" },
                  { key: "variation", label: "Variation Wise" },
                  { key: "normal", label: "Without Variation" },
                ] as const
              ).map((option) => {
                const active = pricingMode === option.key;
                return (
                  <button
                    key={option.key}
                    type="button"
                    onClick={() => {
                      setPricingMode(option.key);
                      if (
                        option.key === "free" &&
                        singleTicket.name === "Regular"
                      ) {
                        setSingleTicket((prev) => ({
                          ...prev,
                          name: "Free Ticket",
                        }));
                      } else if (
                        option.key === "normal" &&
                        singleTicket.name === "Free Ticket"
                      ) {
                        setSingleTicket((prev) => ({
                          ...prev,
                          name: "Regular",
                        }));
                      }
                    }}
                    className={`px-4 py-2.5 rounded-sm border text-xs font-bold transition-colors cursor-pointer ${
                      active
                        ? "bg-ink text-paper border-ink"
                        : "bg-paper-alt text-ink-soft border-line hover:text-ink hover:border-ink/40"
                    }`}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>
          </div>

          {pricingMode === "variation" ? (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-ink-soft">
                  Add each ticket variation below (e.g. Regular, VIP, Table for 5)
                </span>
                <button
                  type="button"
                  onClick={addTicketType}
                  className="btn-v2 btn-v2--outline btn-v2--sm shrink-0"
                >
                  + Add Variation
                </button>
              </div>

              {ticketTypes.map((variation, idx) => (
                <div
                  key={idx}
                  className="p-4 rounded-sm bg-paper-alt border border-line space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-ink uppercase tracking-wider">
                      Variation #{idx + 1}
                    </span>
                    {ticketTypes.length > 1 && (
                      <button
                        type="button"
                        onClick={() => removeTicketType(idx)}
                        className="text-xs text-critical hover:underline cursor-pointer"
                      >
                        Remove
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    <div>
                      <label className="label-v2 text-xs">Variation Name *</label>
                      <input
                        type="text"
                        required
                        placeholder="e.g. Regular, VIP, Table"
                        value={variation.name}
                        onChange={(e) =>
                          updateTicketType(idx, "name", e.target.value)
                        }
                        className="field-v2 bg-paper text-xs py-2"
                      />
                    </div>

                    <div>
                      <label className="label-v2 text-xs">
                        Price ({currency}) *
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        required
                        placeholder="Enter Price"
                        value={variation.price}
                        onChange={(e) =>
                          updateTicketType(
                            idx,
                            "price",
                            parseFloat(e.target.value) || 0
                          )
                        }
                        className="field-v2 bg-paper text-xs py-2"
                      />
                    </div>

                    <div>
                      <label className="label-v2 text-xs">
                        Available Tickets *
                      </label>
                      <input
                        type="number"
                        min="1"
                        required
                        placeholder="Enter available tickets"
                        value={variation.totalCapacity}
                        onChange={(e) =>
                          updateTicketType(
                            idx,
                            "totalCapacity",
                            parseInt(e.target.value, 10) || 1
                          )
                        }
                        className="field-v2 bg-paper text-xs py-2"
                      />
                    </div>

                    <div>
                      <label className="label-v2 text-xs">
                        Max ticket for each customer
                      </label>
                      <input
                        type="number"
                        min="1"
                        max="100"
                        value={variation.maxPerBooking}
                        onChange={(e) =>
                          updateTicketType(
                            idx,
                            "maxPerBooking",
                            parseInt(e.target.value, 10) || 10
                          )
                        }
                        className="field-v2 bg-paper text-xs py-2"
                      />
                    </div>

                    <div className="sm:col-span-2 lg:col-span-4">
                      <label className="label-v2 text-xs">
                        Description (Optional)
                      </label>
                      <input
                        type="text"
                        placeholder="Enter Description"
                        value={variation.description}
                        onChange={(e) =>
                          updateTicketType(idx, "description", e.target.value)
                        }
                        className="field-v2 bg-paper text-xs py-2"
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="p-4 rounded-sm bg-paper-alt border border-line space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className={pricingMode === "free" ? "sm:col-span-2" : ""}>
                  <label className="label-v2 text-xs">Ticket Name *</label>
                  <input
                    type="text"
                    required
                    placeholder="Enter Ticket Name"
                    value={singleTicket.name}
                    onChange={(e) => updateSingleTicket("name", e.target.value)}
                    className="field-v2 bg-paper text-xs py-2"
                  />
                </div>

                {pricingMode === "normal" && (
                  <div>
                    <label className="label-v2 text-xs">
                      Price ({currency}) *
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      required
                      placeholder="Enter Price"
                      value={singleTicket.price}
                      onChange={(e) =>
                        updateSingleTicket(
                          "price",
                          parseFloat(e.target.value) || 0
                        )
                      }
                      className="field-v2 bg-paper text-xs py-2"
                    />
                  </div>
                )}

                <div>
                  <label className="label-v2 text-xs">
                    Total Number of Available Tickets *
                  </label>
                  <input
                    type="number"
                    min="1"
                    required
                    placeholder="Enter total number of available tickets"
                    value={singleTicket.totalCapacity}
                    onChange={(e) =>
                      updateSingleTicket(
                        "totalCapacity",
                        parseInt(e.target.value, 10) || 1
                      )
                    }
                    className="field-v2 bg-paper text-xs py-2"
                  />
                </div>

                <div>
                  <label className="label-v2 text-xs">
                    Maximum number of tickets for each customer
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="100"
                    value={singleTicket.maxPerBooking}
                    onChange={(e) =>
                      updateSingleTicket(
                        "maxPerBooking",
                        parseInt(e.target.value, 10) || 10
                      )
                    }
                    className="field-v2 bg-paper text-xs py-2"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="label-v2 text-xs">
                    Description (Optional)
                  </label>
                  <input
                    type="text"
                    placeholder="Enter Description"
                    value={singleTicket.description}
                    onChange={(e) =>
                      updateSingleTicket("description", e.target.value)
                    }
                    className="field-v2 bg-paper text-xs py-2"
                  />
                </div>
              </div>
            </div>
          )}

          {/* Early Bird Discount (Legacy Disable / Enable + Fixed / Percentage + Amount + Cutoff) */}
          {pricingMode !== "free" && (
            <div className="pt-4 border-t border-line space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <label className="label-v2 mb-0.5">
                    Early Bird Discount *
                  </label>
                  <p className="text-xs text-ink-muted">
                    Automatically discount paid ticket prices until the cutoff
                    date &amp; time, with the original price crossed out on the
                    event page.
                  </p>
                </div>
                <div className="inline-flex rounded-sm border border-line bg-paper-alt p-0.5 shrink-0">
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
                <div className="p-4 rounded-sm bg-paper-alt border border-line grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="label-v2 text-xs">Discount Type *</label>
                    <select
                      value={earlyBirdDiscountType}
                      onChange={(e) =>
                        setEarlyBirdDiscountType(
                          e.target.value as "fixed" | "percentage"
                        )
                      }
                      className="field-v2 bg-paper text-xs py-2"
                    >
                      <option value="fixed">Fixed ({currency} off)</option>
                      <option value="percentage">Percentage (% off)</option>
                    </select>
                  </div>

                  <div>
                    <label className="label-v2 text-xs">
                      Discount Amount (
                      {earlyBirdDiscountType === "fixed" ? currency : "%"}) *
                    </label>
                    <input
                      type="number"
                      min="1"
                      max={
                        earlyBirdDiscountType === "percentage"
                          ? "99"
                          : "99999999"
                      }
                      step="0.01"
                      required
                      value={earlyBirdAmount}
                      onChange={(e) =>
                        setEarlyBirdAmount(parseFloat(e.target.value) || 0)
                      }
                      placeholder={
                        earlyBirdDiscountType === "fixed"
                          ? "e.g. 5000"
                          : "e.g. 15"
                      }
                      className="field-v2 bg-paper text-xs py-2"
                    />
                  </div>

                  <div>
                    <label className="label-v2 text-xs">
                      Discount End Date &amp; Time *
                    </label>
                    <input
                      type="datetime-local"
                      required
                      value={earlyBirdEndsAt}
                      onChange={(e) => setEarlyBirdEndsAt(e.target.value)}
                      className="field-v2 bg-paper text-xs py-2"
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Ticket Instructions / Gate Rules (Printed on E-Ticket PDF & Confirmation) */}
          <div className="pt-4 border-t border-line space-y-2">
            <label className="label-v2 mb-0.5">
              Ticket Instructions / Gate Rules (Optional — Printed on E-Ticket PDF)
            </label>
            <p className="text-xs text-ink-muted">
              Add custom entry instructions, dress code, arrival time, or gate rules. These are printed in the{" "}
              <strong className="text-ink">Important Information</strong> box at the bottom of every customer&apos;s E-Ticket PDF (leave blank to use the standard JMBTickets entry instructions).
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

        {/* Action Bar */}
        <div className="flex items-center justify-between pt-4 border-t border-line">
          <Link href={backHref} className="btn-v2 btn-v2--ghost">
            Cancel
          </Link>

          <div className="flex items-center gap-3">
            <button
              type="submit"
              onClick={() => setStatus("DRAFT")}
              disabled={submitting || bannerUploading}
              className="btn-v2 btn-v2--outline"
            >
              {bannerUploading ? "Uploading Banner..." : "Save as Draft"}
            </button>

            <button
              type="submit"
              onClick={() => setStatus("PUBLISHED")}
              disabled={submitting || bannerUploading}
              className="btn-v2 btn-v2--primary"
            >
              {bannerUploading
                ? "Uploading Banner..."
                : submitting
                ? "Publishing..."
                : "Publish Event"}
            </button>
          </div>
        </div>
      </form>

      {isAdminMode && selectedOrganizer && (
        <AdminAddSubaccountModal
          open={subaccountModalOpen}
          onClose={() => setSubaccountModalOpen(false)}
          lockedOrganizer={{
            id: selectedOrganizer.id,
            organizationName: selectedOrganizer.organizationName,
            email: selectedOrganizer.email,
          }}
          onCreated={(created: CreatedAdminPaymentAccount) => {
            setOrganizers((prev) =>
              prev.map((o) =>
                o.id === selectedOrganizer.id
                  ? {
                      ...o,
                      paystackSubaccount: {
                        id: created.id,
                        providerAccountId: created.providerAccountId,
                        bankName: created.bankName,
                        accountName: created.accountName,
                        accountNumberLast4: created.accountNumberLast4,
                        isVerified: created.isVerified,
                        isPayoutEligible: created.isPayoutEligible,
                        isDefault: created.isDefault,
                      },
                    }
                  : o
              )
            );
            setSubaccountNotice(
              `Paystack subaccount ${created.providerAccountId} connected for ${selectedOrganizer.organizationName}. You can now publish this event.`
            );
            setError(null);
          }}
        />
      )}
    </div>
  );
}
