"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AdminShell } from "@/components/admin/admin-shell";
import {
  DEFAULT_TABLE_PAGE_SIZE,
  paginateRows,
  TablePagination,
} from "@/components/ui/table-pagination";
import { useAuthSession } from "@/lib/auth/use-auth-session";
import { formatCount, formatEventDateTime, formatMoney } from "@/lib/format";

type AudienceType = "ALL" | "ORGANIZERS" | "CUSTOMERS" | "EVENT" | "CUSTOM";

interface BroadcastEventOption {
  id: string;
  title: string;
  slug: string;
  startsAt: string;
  endsAt: string;
  status: string;
  isOnline: boolean;
  venue: string | null;
  city: string | null;
  currency: string;
  organizerName: string;
  minPrice: number | null;
  bannerUrl: string | null;
  bookingCount: number;
  lastPromotedAt: string | null;
}

interface BroadcastHistoryRow {
  id: string;
  subject: string;
  audienceType: AudienceType;
  audienceLabel: string;
  eventId?: string;
  totalRecipients: number;
  sentCount: number;
  failedCount: number;
  failedSample: string[];
  sentByEmail: string;
  createdAt: string;
}

interface BroadcastOverviewResponse {
  appUrl?: string;
  counts: {
    all: number;
    organizers: number;
    customers: number;
  };
  sampleRecipients: {
    all: string[];
    organizers: string[];
    customers: string[];
  };
  events: BroadcastEventOption[];
  history: BroadcastHistoryRow[];
}

function buildEventPromoDraft(
  ev: BroadcastEventOption,
  fallbackAppUrl: string
) {
  const baseUrl = (
    fallbackAppUrl ||
    (typeof window !== "undefined" ? window.location.origin : "https://www.jmbticket.com")
  ).replace(/\/+$/, "");
  const eventUrl = `${baseUrl}/events/${encodeURIComponent(ev.slug)}`;
  const locationLine = ev.isOnline
    ? "Online Broadcast Event"
    : [ev.venue, ev.city].filter(Boolean).join(", ") || "Venue details on event page";
  const priceLine =
    ev.minPrice === null
      ? "Tickets available online now."
      : ev.minPrice === 0
      ? "Entry: Free Registration (limited slots)"
      : `Tickets starting from ${formatMoney(ev.minPrice, ev.currency)}`;

  return {
    subject: `Tickets Available: ${ev.title}`,
    heading: `Don't Miss ${ev.title}`,
    imageUrl: ev.bannerUrl || "",
    ctaLabel: "Get Your Tickets",
    ctaUrl: eventUrl,
    body: [
      `Great news! ${ev.title}${ev.organizerName ? ` (hosted by ${ev.organizerName})` : ""} is coming up on JMBTickets.`,
      `Date & Time: ${formatEventDateTime(ev.startsAt)} (WAT)\nLocation: ${locationLine}\n${priceLine}`,
      `Tap the button below to view full details, pick your tickets, and receive your verified QR pass instantly by email.`,
    ].join("\n\n"),
  };
}

const EMAIL_CHECK_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function countValidCustomEmails(raw: string): number {
  const seen = new Set<string>();
  const tokens = raw
    .split(/[\r\n,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  for (const token of tokens) {
    const angle = token.match(/^[^<]+<([^>]+)>$/);
    const candidate = (angle ? angle[1] : token).trim().toLowerCase();
    if (EMAIL_CHECK_REGEX.test(candidate)) {
      seen.add(candidate);
    }
  }
  return seen.size;
}

function AdminMailBroadcastContent() {
  const { user } = useAuthSession();
  const searchParams = useSearchParams();
  const initialPromoteEventId = searchParams.get("promoteEventId")?.trim() || "";
  const autoFilledFromQueryRef = useRef(false);

  const overviewRef = useRef<BroadcastOverviewResponse | null>(null);
  const [overview, setOverview] = useState<BroadcastOverviewResponse | null>(
    null
  );
  overviewRef.current = overview;
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [audienceType, setAudienceType] = useState<AudienceType>("CUSTOMERS");
  const [eventId, setEventId] = useState("");
  const [promoEventId, setPromoEventId] = useState("");
  const [promotedEventId, setPromotedEventId] = useState<string | null>(null);
  const [eventRecipientCount, setEventRecipientCount] = useState<number | null>(
    null
  );
  const [customEmails, setCustomEmails] = useState("");

  const [subject, setSubject] = useState("");
  const [heading, setHeading] = useState("");
  const [body, setBody] = useState("");
  const [imageUrl, setImageUrl] = useState("");
  const [imageProcessing, setImageProcessing] = useState(false);
  const [includeGreeting, setIncludeGreeting] = useState(true);
  const [ctaLabel, setCtaLabel] = useState("");
  const [ctaUrl, setCtaUrl] = useState("");

  const handleImageFileChange = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    if (!/^image\/(png|jpeg|jpg|webp)$/i.test(file.type)) {
      setError("Please select a PNG, JPG, or WebP image.");
      return;
    }

    setImageProcessing(true);
    setError(null);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const img = new window.Image();
          img.onload = () => {
            const maxWidth = 1080;
            const scale = Math.min(1, maxWidth / Math.max(1, img.width));
            const targetW = Math.max(1, Math.round(img.width * scale));
            const targetH = Math.max(1, Math.round(img.height * scale));
            const canvas = document.createElement("canvas");
            canvas.width = targetW;
            canvas.height = targetH;
            const ctx = canvas.getContext("2d");
            if (!ctx) {
              reject(new Error("Could not process image."));
              return;
            }
            ctx.fillStyle = "#ffffff";
            ctx.fillRect(0, 0, targetW, targetH);
            ctx.drawImage(img, 0, 0, targetW, targetH);
            resolve(canvas.toDataURL("image/jpeg", 0.84));
          };
          img.onerror = () => reject(new Error("Invalid image file."));
          img.src = String(reader.result || "");
        };
        reader.onerror = () => reject(new Error("Failed to read image file."));
        reader.readAsDataURL(file);
      });
      setImageUrl(dataUrl);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not process selected image."
      );
    } finally {
      setImageProcessing(false);
    }
  };

  const [testEmail, setTestEmail] = useState("");
  const [sendingTest, setSendingTest] = useState(false);
  const [confirmSendOpen, setConfirmSendOpen] = useState(false);
  const [sendingBroadcast, setSendingBroadcast] = useState(false);
  const [sendProgress, setSendProgress] = useState<{
    sent: number;
    total: number;
  } | null>(null);

  const [historyPage, setHistoryPage] = useState(1);

  const applyEventPromoTemplate = useCallback(
    (selectedId: string, loadedOverview?: BroadcastOverviewResponse | null) => {
      const source = loadedOverview ?? overviewRef.current;
      if (!source || !selectedId) return;
      const ev = source.events.find((item) => item.id === selectedId);
      if (!ev) return;

      const draft = buildEventPromoDraft(ev, source.appUrl || "");
      setPromoEventId(ev.id);
      setPromotedEventId(ev.id);
      setSubject(draft.subject);
      setHeading(draft.heading);
      setImageUrl(draft.imageUrl);
      setBody(draft.body);
      setCtaLabel(draft.ctaLabel);
      setCtaUrl(draft.ctaUrl);
      setIncludeGreeting(true);
      setConfirmSendOpen(false);
      setError(null);
      setSuccessMsg(
        `Loaded promotional email draft for "${ev.title}". Review or send below.`
      );
    },
    []
  );

  useEffect(() => {
    if (user?.email && !testEmail) {
      setTestEmail(user.email);
    }
  }, [user?.email, testEmail]);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/mail", {
        credentials: "include",
        cache: "no-store",
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(
          json.error?.message || "Failed to load email audience overview."
        );
      }
      const nextOverview: BroadcastOverviewResponse = json.data;
      overviewRef.current = nextOverview;
      setOverview(nextOverview);
      setEventId((prev) => prev || nextOverview.events?.[0]?.id || "");
      const promoEvents: BroadcastEventOption[] = nextOverview.events || [];
      const defaultPromoId =
        initialPromoteEventId ||
        promoEvents.find((e) => e.status === "PUBLISHED")?.id ||
        promoEvents[0]?.id ||
        "";
      setPromoEventId((prev) => prev || defaultPromoId);

      if (initialPromoteEventId && !autoFilledFromQueryRef.current) {
        autoFilledFromQueryRef.current = true;
        setAudienceType("CUSTOMERS");
        applyEventPromoTemplate(initialPromoteEventId, nextOverview);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error");
    } finally {
      setLoading(false);
    }
  }, [initialPromoteEventId, applyEventPromoTemplate]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    if (audienceType !== "EVENT" || !eventId) {
      setEventRecipientCount(null);
      return;
    }
    let cancelled = false;
    fetch(`/api/admin/mail?eventId=${encodeURIComponent(eventId)}`, {
      credentials: "include",
      cache: "no-store",
    })
      .then((r) => r.json())
      .then((json) => {
        if (!cancelled && json.success) {
          setEventRecipientCount(json.data.recipientCount ?? 0);
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [audienceType, eventId]);

  const activeRecipientCount = useMemo(() => {
    if (!overview) return 0;
    if (audienceType === "ALL") return overview.counts.all;
    if (audienceType === "ORGANIZERS") return overview.counts.organizers;
    if (audienceType === "CUSTOMERS") return overview.counts.customers;
    if (audienceType === "EVENT") return eventRecipientCount ?? 0;
    return countValidCustomEmails(customEmails);
  }, [overview, audienceType, eventRecipientCount, customEmails]);

  const activeAudienceLabel = useMemo(() => {
    if (audienceType === "ALL") {
      return "All Emails (Organizers + Customers)";
    }
    if (audienceType === "ORGANIZERS") {
      return "All Organizers";
    }
    if (audienceType === "CUSTOMERS") {
      return "All Customers & Ticket Buyers";
    }
    if (audienceType === "EVENT") {
      const ev = overview?.events.find((e) => e.id === eventId);
      return ev ? `Event Attendees: ${ev.title}` : "Selected Event Attendees";
    }
    return "Custom Email List";
  }, [audienceType, overview?.events, eventId]);

  const validateDraft = (): boolean => {
    if (!subject.trim()) {
      setError("Please enter an email subject line.");
      return false;
    }
    if (!body.trim() || body.trim().length < 5) {
      setError("Please write your email message before sending.");
      return false;
    }
    if (
      (ctaLabel.trim() && !ctaUrl.trim()) ||
      (!ctaLabel.trim() && ctaUrl.trim())
    ) {
      setError(
        "Provide both Button Text and Button Link URL (or leave both empty)."
      );
      return false;
    }
    if (ctaUrl.trim() && !/^https?:\/\//i.test(ctaUrl.trim())) {
      setError("Button Link URL must start with https:// or http://");
      return false;
    }
    return true;
  };

  const handleSendTest = async () => {
    setError(null);
    setSuccessMsg(null);
    if (!validateDraft()) return;
    if (!testEmail.trim()) {
      setError("Enter a test email address.");
      return;
    }

    setSendingTest(true);
    try {
      const res = await fetch("/api/admin/mail", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          mode: "TEST",
          testEmail: testEmail.trim(),
          audienceType,
          eventId: audienceType === "EVENT" ? eventId : undefined,
          customEmails: audienceType === "CUSTOM" ? customEmails : undefined,
          subject: subject.trim(),
          heading: heading.trim() || undefined,
          body: body.trim(),
          imageUrl: imageUrl.trim() || undefined,
          ctaLabel: ctaLabel.trim() || undefined,
          ctaUrl: ctaUrl.trim() || undefined,
          includeGreeting,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        const detailMsg = Array.isArray(json.error?.details)
          ? json.error.details
              .map((d: { message?: string }) => d.message)
              .filter(Boolean)
              .join(" · ")
          : null;
        throw new Error(
          detailMsg || json.error?.message || "Failed to send test email."
        );
      }
      setSuccessMsg(
        `Test email sent to ${json.data.testEmail}. Check your inbox to preview it.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to send test email");
    } finally {
      setSendingTest(false);
    }
  };

  const handleConfirmBroadcast = async () => {
    setError(null);
    setSuccessMsg(null);
    if (!validateDraft()) {
      setConfirmSendOpen(false);
      return;
    }

    setSendingBroadcast(true);
    setSendProgress({ sent: 0, total: activeRecipientCount });
    try {
      let offset = 0;
      const chunkSize = 40;
      let cumulativeSent = 0;
      let cumulativeFailed = 0;
      let cumulativeFailedSample: string[] = [];
      let workingImageUrl = imageUrl.trim() || undefined;
      let finalTotal = activeRecipientCount;

      while (true) {
        const res = await fetch("/api/admin/mail", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({
            mode: "SEND",
            audienceType,
            eventId: audienceType === "EVENT" ? eventId : undefined,
            promotedEventId: promotedEventId || undefined,
            customEmails: audienceType === "CUSTOM" ? customEmails : undefined,
            offset,
            limit: chunkSize,
            cumulativeSent,
            cumulativeFailed,
            cumulativeFailedSample,
            subject: subject.trim(),
            heading: heading.trim() || undefined,
            body: body.trim(),
            imageUrl: workingImageUrl,
            ctaLabel: ctaLabel.trim() || undefined,
            ctaUrl: ctaUrl.trim() || undefined,
            includeGreeting,
          }),
        });
        const json = await res.json();
        if (!res.ok || !json.success) {
          const detailMsg = Array.isArray(json.error?.details)
            ? json.error.details
                .map((d: { message?: string }) => d.message)
                .filter(Boolean)
                .join(" · ")
            : null;
          throw new Error(
            detailMsg || json.error?.message || "Broadcast dispatch failed."
          );
        }

        const data = json.data;
        finalTotal = data.totalRecipients ?? finalTotal;
        cumulativeSent = data.cumulativeSent ?? cumulativeSent + (data.sentCount ?? 0);
        cumulativeFailed =
          data.cumulativeFailed ?? cumulativeFailed + (data.failedCount ?? 0);
        if (Array.isArray(data.failedSample)) {
          cumulativeFailedSample = data.failedSample;
        }
        if (data.resolvedImageUrl) {
          workingImageUrl = data.resolvedImageUrl;
        }

        setSendProgress({
          sent: Math.min(finalTotal, cumulativeSent + cumulativeFailed),
          total: finalTotal,
        });

        if (data.done || typeof data.nextOffset !== "number") {
          break;
        }
        offset = data.nextOffset;
      }

      setConfirmSendOpen(false);
      setSuccessMsg(
        `Broadcast complete: ${cumulativeSent} of ${finalTotal} emails delivered${
          cumulativeFailed > 0 ? ` (${cumulativeFailed} failed)` : ""
        }.`
      );
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Broadcast failed");
      setConfirmSendOpen(false);
    } finally {
      setSendingBroadcast(false);
      setSendProgress(null);
    }
  };

  const previewParagraphs = useMemo(() => {
    const raw = (body.trim() || "Write your announcement or message on the left to preview how recipients will see it in their inbox.")
      .replace(/\{\{\s*name\s*\}\}/gi, "Chidi");
    return raw
      .split(/\r?\n\s*\r?\n/)
      .map((p) => p.trim())
      .filter(Boolean);
  }, [body]);

  const pagedHistory = paginateRows(
    overview?.history ?? [],
    historyPage,
    DEFAULT_TABLE_PAGE_SIZE
  );

  const promoOptions = useMemo(() => {
    const list = overview?.events ?? [];
    // Put PUBLISHED events first so upcoming events are immediately visible
    return [...list].sort((a, b) => {
      if (a.status === "PUBLISHED" && b.status !== "PUBLISHED") return -1;
      if (a.status !== "PUBLISHED" && b.status === "PUBLISHED") return 1;
      return 0;
    });
  }, [overview?.events]);

  const selectedPromoEvent = useMemo(
    () => promoOptions.find((e) => e.id === promoEventId) || null,
    [promoOptions, promoEventId]
  );

  if (user && user.role !== "SUPER_ADMIN") {
    return (
      <AdminShell
        title="Mail Broadcast"
        description="Super Administrator access required."
      >
        <div className="card-v2 p-8 bg-paper text-center space-y-3 border-critical/30">
          <span className="badge-v2 badge-v2--critical">
            Super Admin Only
          </span>
          <p className="text-sm text-ink-soft">
            Only Super Administrator accounts can access Event Promo &amp; Mail Broadcast campaigns.
          </p>
          <Link href="/admin" className="btn-v2 btn-v2--primary btn-v2--sm">
            Back to Dashboard
          </Link>
        </div>
      </AdminShell>
    );
  }

  return (
    <AdminShell
      title="Mail Broadcast"
      description="Promote upcoming events with 1 click or draft custom announcements to customers, ticket buyers, and organizers."
    >
      <div className="min-w-0 max-w-full space-y-5">
        {/* Audience Reach KPI Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <button
            type="button"
            onClick={() => setAudienceType("ALL")}
            className={`min-w-0 card-v2 p-4 bg-paper text-left transition-all cursor-pointer ${
              audienceType === "ALL"
                ? "ring-2 ring-[#f5b93c] border-[#f5b93c]"
                : "hover:border-ink-muted"
            }`}
          >
            <span className="text-xs font-bold uppercase tracking-wider text-ink-muted block">
              All Emails
            </span>
            <p className="mt-2 font-display text-2xl font-bold text-ink">
              {loading && !overview ? "—" : formatCount(overview?.counts.all ?? 0)}
            </p>
            <p className="mt-0.5 text-xs text-ink-muted">
              Send to all organizers and customers
            </p>
          </button>

          <button
            type="button"
            onClick={() => setAudienceType("ORGANIZERS")}
            className={`min-w-0 card-v2 p-4 bg-paper text-left transition-all cursor-pointer ${
              audienceType === "ORGANIZERS"
                ? "ring-2 ring-[#f5b93c] border-[#f5b93c]"
                : "hover:border-ink-muted"
            }`}
          >
            <span className="text-xs font-bold uppercase tracking-wider text-ink-muted block">
              Organizers
            </span>
            <p className="mt-2 font-display text-2xl font-bold text-ink">
              {loading && !overview ? "—" : formatCount(overview?.counts.organizers ?? 0)}
            </p>
            <p className="mt-0.5 text-xs text-ink-muted">
              Send to all registered event organizers
            </p>
          </button>

          <button
            type="button"
            onClick={() => setAudienceType("CUSTOMERS")}
            className={`min-w-0 card-v2 p-4 bg-paper text-left transition-all cursor-pointer ${
              audienceType === "CUSTOMERS"
                ? "ring-2 ring-[#f5b93c] border-[#f5b93c]"
                : "hover:border-ink-muted"
            }`}
          >
            <span className="text-xs font-bold uppercase tracking-wider text-ink-muted block">
              Customers
            </span>
            <p className="mt-2 font-display text-2xl font-bold text-ink">
              {loading && !overview ? "—" : formatCount(overview?.counts.customers ?? 0)}
            </p>
            <p className="mt-0.5 text-xs text-ink-muted">
              Send to all ticket and tag buyers
            </p>
          </button>
        </div>

        {error && (
          <div className="p-4 rounded-sm bg-critical/10 border border-critical/30 text-sm text-critical">
            {error}
          </div>
        )}
        {successMsg && (
          <div className="p-4 rounded-sm bg-positive/10 border border-positive/30 text-sm text-positive">
            {successMsg}
          </div>
        )}

        {/* Composer + Live Branded Preview */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start min-w-0">
          {/* Left: Draft Email Form */}
          <div className="min-w-0 w-full overflow-hidden lg:col-span-7 card-v2 p-4 sm:p-5 bg-paper space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
              <div className="min-w-0">
                <h2 className="font-display text-lg font-bold text-ink">
                  Compose Email Broadcast
                </h2>
                <p className="text-xs text-ink-muted break-words">
                  Sent from <strong>tickets@jmbticket.com</strong> via ZeptoMail
                </p>
              </div>
              <span className="badge-v2 badge-v2--amber shrink-0">
                {formatCount(activeRecipientCount)}{" "}
                {activeRecipientCount === 1 ? "recipient" : "recipients"}
              </span>
            </div>

            <div className="min-w-0 space-y-4">
              {/* 1-Click Event Promo Generator */}
              <div className="min-w-0 rounded-xl border border-[#f5b93c]/50 bg-amber-tint/30 p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-ink">
                      1-Click Upcoming Event Promo
                    </p>
                    <p className="text-[11px] text-ink-muted">
                      Pick any event to automatically fill the subject, flyer, details, and ticket link.
                    </p>
                  </div>
                  {selectedPromoEvent?.lastPromotedAt && (
                    <span className="badge-v2 badge-v2--notice text-[10px]">
                      Last promoted{" "}
                      {new Date(selectedPromoEvent.lastPromotedAt).toLocaleDateString(
                        "en-NG",
                        { day: "numeric", month: "short" }
                      )}
                    </span>
                  )}
                </div>

                <div className="flex flex-col sm:flex-row gap-2 min-w-0">
                  <select
                    id="promo-event-select"
                    value={promoEventId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setPromoEventId(nextId);
                      if (nextId) applyEventPromoTemplate(nextId);
                    }}
                    className="input-v2 min-w-0 w-full max-w-full sm:flex-1 bg-paper text-xs truncate"
                  >
                    <option value="">Select an event to auto-fill...</option>
                    {promoOptions.map((ev) => (
                      <option key={ev.id} value={ev.id}>
                        [{ev.status}] {ev.title} —{" "}
                        {new Date(ev.startsAt).toLocaleDateString("en-NG", {
                          day: "numeric",
                          month: "short",
                        })}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={!promoEventId}
                    onClick={() => applyEventPromoTemplate(promoEventId)}
                    className="btn-v2 btn-v2--primary btn-v2--sm shrink-0 disabled:opacity-50"
                  >
                    Auto-Fill Event
                  </button>
                </div>
              </div>

              {/* Audience Select */}
              <div>
                <label
                  htmlFor="broadcast-audience"
                  className="block text-xs font-semibold text-ink mb-1"
                >
                  Send To (Audience)
                </label>
                <select
                  id="broadcast-audience"
                  value={audienceType}
                  onChange={(e) =>
                    setAudienceType(e.target.value as AudienceType)
                  }
                  className="input-v2 w-full min-w-0 max-w-full truncate"
                >
                  <option value="CUSTOMERS">
                    All Customers &amp; Ticket Buyers Only (
                    {formatCount(overview?.counts.customers ?? 0)})
                  </option>
                  <option value="ALL">
                    All Emails — Customers + Organizers (
                    {formatCount(overview?.counts.all ?? 0)})
                  </option>
                  <option value="ORGANIZERS">
                    All Organizers Only (
                    {formatCount(overview?.counts.organizers ?? 0)})
                  </option>
                  <option value="EVENT">
                    Attendees of a Specific Event...
                  </option>
                  <option value="CUSTOM">
                    Custom Email List (paste emails)...
                  </option>
                </select>
              </div>

              {audienceType === "EVENT" && (
                <div>
                  <label
                    htmlFor="broadcast-event"
                    className="block text-xs font-semibold text-ink mb-1"
                  >
                    Select Event
                  </label>
                  <select
                    id="broadcast-event"
                    value={eventId}
                    onChange={(e) => setEventId(e.target.value)}
                    className="input-v2 w-full min-w-0 max-w-full truncate"
                  >
                    {(overview?.events || []).map((ev) => (
                      <option key={ev.id} value={ev.id}>
                        {ev.title} ({ev.bookingCount} bookings)
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {audienceType === "CUSTOM" && (
                <div>
                  <label
                    htmlFor="broadcast-custom-emails"
                    className="block text-xs font-semibold text-ink mb-1"
                  >
                    Custom Recipient Emails (comma or line separated)
                  </label>
                  <textarea
                    id="broadcast-custom-emails"
                    rows={3}
                    value={customEmails}
                    onChange={(e) => setCustomEmails(e.target.value)}
                    placeholder="guest1@example.com, Chidi <chidi@example.com>..."
                    className="input-v2 w-full font-mono text-xs"
                  />
                  <p className="mt-1 text-[11px] text-ink-muted">
                    Detected{" "}
                    <strong>{formatCount(activeRecipientCount)}</strong> valid
                    unique email{" "}
                    {activeRecipientCount === 1 ? "address" : "addresses"}.
                  </p>
                </div>
              )}

              {/* Subject */}
              <div>
                <label
                  htmlFor="broadcast-subject"
                  className="block text-xs font-semibold text-ink mb-1"
                >
                  Email Subject *
                </label>
                <input
                  id="broadcast-subject"
                  type="text"
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="e.g. Big December Events Live Now on JMBTickets!"
                  className="input-v2 w-full"
                  maxLength={180}
                />
              </div>

              {/* Optional Headline */}
              <div>
                <label
                  htmlFor="broadcast-heading"
                  className="block text-xs font-semibold text-ink mb-1"
                >
                  Top Headline inside Email (Optional)
                </label>
                <input
                  id="broadcast-heading"
                  type="text"
                  value={heading}
                  onChange={(e) => setHeading(e.target.value)}
                  placeholder="e.g. Don't Miss Out This Weekend"
                  className="input-v2 w-full"
                  maxLength={180}
                />
              </div>

              {/* Optional Email Image / Flyer */}
              <div>
                <label className="block text-xs font-semibold text-ink mb-1">
                  Email Image / Event Flyer (Optional)
                </label>
                <div className="rounded-xl border border-line bg-paper-alt p-3 space-y-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="btn-v2 btn-v2--outline btn-v2--sm cursor-pointer">
                      <span>
                        {imageProcessing
                          ? "Processing Image..."
                          : imageUrl
                          ? "Change Image"
                          : "Upload Image / Flyer"}
                      </span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        onChange={(e) => void handleImageFileChange(e)}
                        disabled={imageProcessing}
                        className="hidden"
                      />
                    </label>
                    {imageUrl && (
                      <button
                        type="button"
                        onClick={() => setImageUrl("")}
                        className="btn-v2 btn-v2--outline btn-v2--sm text-critical border-critical/40"
                      >
                        Remove Image
                      </button>
                    )}
                    <span className="text-[11px] text-ink-muted">
                      PNG, JPG, or WebP — shown at the top of the email
                    </span>
                  </div>

                  {!imageUrl.startsWith("data:") && (
                    <input
                      type="url"
                      value={imageUrl}
                      onChange={(e) => setImageUrl(e.target.value)}
                      placeholder="Or paste an https:// image link..."
                      className="input-v2 w-full bg-paper text-xs"
                    />
                  )}
                </div>
              </div>

              {/* Greeting Toggle */}
              <label className="flex items-start gap-2 text-xs text-ink cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={includeGreeting}
                  onChange={(e) => setIncludeGreeting(e.target.checked)}
                  className="mt-0.5 shrink-0 rounded border-line accent-[#f5b93c]"
                />
                <span className="min-w-0 break-words">
                  Automatically start with personalized greeting (
                  <code>Hello [Name],</code>)
                </span>
              </label>

              {/* Message Body */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label
                    htmlFor="broadcast-body"
                    className="block text-xs font-semibold text-ink"
                  >
                    Message Body *
                  </label>
                  <span className="text-[11px] text-ink-muted">
                    Tip: Use <code>{"{{name}}"}</code> for recipient&apos;s name
                  </span>
                </div>
                <textarea
                  id="broadcast-body"
                  rows={8}
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  placeholder="Write your email message here. Separate paragraphs with an empty line..."
                  className="input-v2 w-full leading-relaxed"
                />
              </div>

              {/* Optional CTA Button */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div>
                  <label
                    htmlFor="broadcast-cta-label"
                    className="block text-xs font-semibold text-ink mb-1"
                  >
                    Button Text (Optional)
                  </label>
                  <input
                    id="broadcast-cta-label"
                    type="text"
                    value={ctaLabel}
                    onChange={(e) => setCtaLabel(e.target.value)}
                    placeholder="e.g. Explore Events"
                    className="input-v2 w-full"
                    maxLength={60}
                  />
                </div>
                <div>
                  <label
                    htmlFor="broadcast-cta-url"
                    className="block text-xs font-semibold text-ink mb-1"
                  >
                    Button Link URL (Optional)
                  </label>
                  <input
                    id="broadcast-cta-url"
                    type="url"
                    value={ctaUrl}
                    onChange={(e) => setCtaUrl(e.target.value)}
                    placeholder="https://www.jmbticket.com/events"
                    className="input-v2 w-full"
                  />
                </div>
              </div>

              {/* Send Test Email Row */}
              <div className="rounded-xl border border-line bg-paper-alt p-3.5 space-y-2">
                <label
                  htmlFor="broadcast-test-email"
                  className="block text-xs font-semibold text-ink"
                >
                  Send a Test Preview First
                </label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    id="broadcast-test-email"
                    type="email"
                    value={testEmail}
                    onChange={(e) => setTestEmail(e.target.value)}
                    placeholder="your-email@example.com"
                    className="input-v2 flex-1 bg-paper"
                  />
                  <button
                    type="button"
                    disabled={sendingTest || sendingBroadcast}
                    onClick={() => void handleSendTest()}
                    className="btn-v2 btn-v2--outline btn-v2--sm shrink-0"
                  >
                    {sendingTest ? "Sending Test..." : "Send Test Email"}
                  </button>
                </div>
              </div>

              {/* Primary Broadcast Trigger / Confirmation */}
              {!confirmSendOpen ? (
                <div className="pt-2 flex items-center justify-end">
                  <button
                    type="button"
                    disabled={
                      sendingBroadcast ||
                      sendingTest ||
                      activeRecipientCount === 0
                    }
                    onClick={() => {
                      setError(null);
                      setSuccessMsg(null);
                      if (validateDraft()) {
                        setConfirmSendOpen(true);
                      }
                    }}
                    className="btn-v2 btn-v2--primary"
                  >
                    Send Broadcast to {formatCount(activeRecipientCount)}{" "}
                    {activeRecipientCount === 1 ? "Email" : "Emails"}
                  </button>
                </div>
              ) : (
                <div className="rounded-xl border-2 border-[#f5b93c] bg-amber-tint/40 p-4 space-y-3">
                  <div className="space-y-1">
                    <p className="text-sm font-bold text-ink">
                      Confirm Bulk Email Dispatch
                    </p>
                    <p className="text-xs text-ink-soft">
                      You are about to send{" "}
                      <strong>&ldquo;{subject.trim()}&rdquo;</strong> to{" "}
                      <strong>
                        {formatCount(activeRecipientCount)} unique{" "}
                        {activeRecipientCount === 1
                          ? "recipient"
                          : "recipients"}
                      </strong>{" "}
                      ({activeAudienceLabel}).
                    </p>
                  </div>
                  {sendingBroadcast && sendProgress && (
                    <div className="space-y-1.5 pt-1">
                      <div className="flex items-center justify-between text-[11px] font-semibold text-ink">
                        <span>Sending campaign in safe batches...</span>
                        <span>
                          {formatCount(sendProgress.sent)} /{" "}
                          {formatCount(sendProgress.total)}
                        </span>
                      </div>
                      <div className="h-2 w-full rounded-full bg-paper-alt border border-line overflow-hidden">
                        <div
                          className="h-full bg-[#f5b93c] transition-all duration-300"
                          style={{
                            width: `${
                              sendProgress.total > 0
                                ? Math.min(
                                    100,
                                    Math.round(
                                      (sendProgress.sent / sendProgress.total) *
                                        100
                                    )
                                  )
                                : 0
                            }%`,
                          }}
                        />
                      </div>
                    </div>
                  )}
                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <button
                      type="button"
                      disabled={sendingBroadcast}
                      onClick={() => setConfirmSendOpen(false)}
                      className="btn-v2 btn-v2--outline btn-v2--sm"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={sendingBroadcast}
                      onClick={() => void handleConfirmBroadcast()}
                      className="btn-v2 btn-v2--primary btn-v2--sm"
                    >
                      {sendingBroadcast
                        ? `Sending to ${formatCount(activeRecipientCount)} emails...`
                        : `Yes, Send Now (${formatCount(activeRecipientCount)})`}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Right: Live Branded Email Preview */}
          <div className="min-w-0 w-full overflow-hidden lg:col-span-5 card-v2 p-4 sm:p-5 bg-paper space-y-3">
            <div className="flex items-center justify-between gap-2 border-b border-line pb-3">
              <div className="min-w-0 flex-1">
                <h2 className="font-display text-base font-bold text-ink">
                  Live Email Preview
                </h2>
                <p className="text-xs text-ink-muted truncate">
                  Subject:{" "}
                  <strong className="text-ink">
                    {(subject.trim() || "Your subject line...").replace(
                      /\{\{\s*name\s*\}\}/gi,
                      "Chidi"
                    )}
                  </strong>
                </p>
              </div>
              <span className="badge-v2 badge-v2--neutral shrink-0">JMB Template</span>
            </div>

            {/* Simulated Email Client Viewport */}
            <div className="rounded-xl bg-[#f4f1ea] p-3 sm:p-4 border border-line overflow-hidden">
              <div className="mx-auto w-full max-w-[520px] rounded-xl bg-white border border-[#e4dfd2] overflow-hidden shadow-xs text-[#3c3930]">
                <div className="h-1 bg-[#f5b93c]" />
                <div className="px-4 sm:px-6 pt-5 pb-2">
                  <span className="font-display text-base font-extrabold tracking-tight text-[#14100c]">
                    JMB<span className="text-[#d99b1e]">TICKET</span>
                  </span>
                </div>
                <div className="px-4 sm:px-6 py-4 space-y-3 text-sm leading-relaxed break-words [overflow-wrap:anywhere]">
                  {imageUrl.trim() && (
                    <div className="rounded-lg overflow-hidden border border-[#e4dfd2]">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={imageUrl.trim()}
                        alt="Email banner preview"
                        className="w-full h-auto block"
                      />
                    </div>
                  )}
                  {heading.trim() && (
                    <h3 className="text-lg font-bold text-[#14100c] leading-snug">
                      {heading.trim().replace(/\{\{\s*name\s*\}\}/gi, "Chidi")}
                    </h3>
                  )}
                  {includeGreeting && (
                    <p className="font-semibold text-[#14100c]">
                      Hello Chidi,
                    </p>
                  )}
                  {previewParagraphs.map((para, idx) => (
                    <p
                      key={idx}
                      className="text-[#3c3930] whitespace-pre-line text-[13.5px]"
                    >
                      {para}
                    </p>
                  ))}
                  {ctaLabel.trim() && ctaUrl.trim() && (
                    <div className="pt-2 pb-1">
                      <span className="inline-block rounded-lg bg-[#f5b93c] px-5 py-2.5 text-xs font-bold text-[#14100c]">
                        {ctaLabel.trim()}
                      </span>
                    </div>
                  )}
                  <p className="pt-3 text-xs text-[#6e6a60]">
                    Warm regards,
                    <br />
                    <strong className="text-[#14100c]">
                      The JMBTickets Team
                    </strong>
                  </p>
                </div>
                <div className="px-6 py-3 bg-[#faf8f3] border-t border-[#e4dfd2] text-[11px] text-[#8a857a]">
                  © {new Date().getFullYear()} JMBTickets. This is an automated
                  message, please do not reply.
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Recent Broadcast History */}
        <div className="min-w-0 w-full card-v2 bg-paper overflow-hidden">
          <div className="px-5 py-4 border-b border-line">
            <h2 className="font-display text-base font-bold text-ink">
              Recent Broadcast History ({overview?.history.length ?? 0})
            </h2>
            <p className="text-xs text-ink-muted">
              Log of bulk emails sent from the Admin Broadcast Center.
            </p>
          </div>

          {!overview || overview.history.length === 0 ? (
            <div className="p-6 text-center text-sm text-ink-muted">
              No bulk email broadcasts have been sent yet.
            </div>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-line bg-paper-alt text-[11px] font-bold uppercase tracking-wider text-ink-muted">
                      <th className="py-3 px-4">Subject</th>
                      <th className="py-3 px-4">Audience</th>
                      <th className="py-3 px-4 text-right">Delivered</th>
                      <th className="py-3 px-4">Sent By</th>
                      <th className="py-3 px-4 text-right">Date</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {pagedHistory.items.map((item) => (
                      <tr key={item.id} className="hover:bg-paper-alt/50">
                        <td className="py-3 px-4 font-semibold text-ink">
                          {item.subject}
                        </td>
                        <td className="py-3 px-4 text-xs text-ink-soft">
                          {item.audienceLabel}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <span className="badge-v2 badge-v2--positive">
                            {formatCount(item.sentCount)} /{" "}
                            {formatCount(item.totalRecipients)} sent
                          </span>
                          {item.failedCount > 0 && (
                            <span className="ml-1.5 badge-v2 badge-v2--critical">
                              {item.failedCount} failed
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-xs text-ink-muted">
                          {item.sentByEmail}
                        </td>
                        <td className="py-3 px-4 text-right text-xs text-ink-muted whitespace-nowrap">
                          {new Date(item.createdAt).toLocaleString("en-NG", {
                            day: "numeric",
                            month: "short",
                            year: "numeric",
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="px-4 py-3 border-t border-line">
                <TablePagination
                  page={pagedHistory.page}
                  totalPages={pagedHistory.totalPages}
                  total={pagedHistory.total}
                  pageSize={pagedHistory.pageSize}
                  onPageChange={setHistoryPage}
                  itemLabel="broadcasts"
                  variant="inline"
                />
              </div>
            </>
          )}
        </div>
      </div>
    </AdminShell>
  );
}

export default function AdminMailBroadcastPage() {
  return (
    <Suspense
      fallback={
        <AdminShell
          title="Mail Broadcast"
          description="Loading Mail Broadcast Center..."
        >
          <div className="h-40 bg-paper-deep rounded-sm animate-pulse" />
        </AdminShell>
      }
    >
      <AdminMailBroadcastContent />
    </Suspense>
  );
}
