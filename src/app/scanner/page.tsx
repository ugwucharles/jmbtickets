"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import jsQR from "jsqr";
import { Navbar } from "@/components/navigation/navbar";
import { QrAccessGate } from "@/components/organizer/qr-access-gate";
import {
  ScanFeedbackAnimation,
  ScanFeedbackState,
} from "@/components/scanner/scan-feedback-animation";
import { formatEventDateTime } from "@/lib/format";

interface ScannableEvent {
  id: string;
  title: string;
  slug: string;
  startsAt: string;
  endsAt: string;
  venue?: string | null;
  city?: string | null;
  status: string;
  organizer: {
    id: string;
    organizationName: string;
  };
  _count: {
    tickets: number;
    scans: number;
  };
}

interface RecentScanItem {
  id: string;
  result: "SUCCESS" | "ALREADY_USED" | "INVALID" | "WRONG_EVENT" | "CANCELLED";
  scannedAt: string;
  notes?: string | null;
  ticket: {
    ticketNumber: string;
    attendeeName?: string | null;
    ticketType?: { name: string } | null;
  };
  scannedBy?: {
    firstName?: string | null;
    lastName?: string | null;
    email: string;
  } | null;
}

interface ScanOutcomeDisplay {
  tone: "success" | "warning" | "error";
  heading: string;
  code: string;
  message: string;
  ticketNumber?: string;
  attendeeName?: string | null;
  tierName?: string | null;
  bookingReference?: string | null;
  checkedInAt?: string | null;
  ticketEventTitle?: string | null;
}

type CameraStatus =
  | "idle"
  | "requesting"
  | "active"
  | "denied"
  | "unsupported"
  | "error";

function mapApiErrorToOutcome(
  status: number,
  code: string,
  message: string,
  details?: Record<string, unknown>
): ScanOutcomeDisplay {
  if (status === 403 || code === "UNAUTHORIZED_SCANNER") {
    return {
      tone: "error",
      heading: "Unauthorized Scanner",
      code: "UNAUTHORIZED_SCANNER",
      message:
        message ||
        "You are not authorized or assigned to scan tickets for this event.",
    };
  }

  if (code === "ALREADY_USED") {
    return {
      tone: "warning",
      heading: "Already Used Ticket",
      code,
      message,
      ticketNumber:
        typeof details?.ticketNumber === "string"
          ? details.ticketNumber
          : undefined,
      attendeeName:
        typeof details?.attendeeName === "string"
          ? details.attendeeName
          : null,
      tierName:
        typeof details?.tierName === "string" ? details.tierName : null,
      bookingReference:
        typeof details?.bookingReference === "string"
          ? details.bookingReference
          : null,
      checkedInAt:
        typeof details?.checkedInAt === "string" ? details.checkedInAt : null,
    };
  }

  if (code === "WRONG_EVENT") {
    return {
      tone: "error",
      heading: "Ticket Belongs to Another Event",
      code,
      message,
      ticketNumber:
        typeof details?.ticketNumber === "string"
          ? details.ticketNumber
          : undefined,
      ticketEventTitle:
        typeof details?.ticketEventTitle === "string"
          ? details.ticketEventTitle
          : null,
    };
  }

  if (code === "KEY_REVOKED" || code === "UNKNOWN_KEY_ID") {
    return {
      tone: "error",
      heading: "Revoked / Unknown Signing Key",
      code,
      message,
    };
  }

  if (code === "INVALID_SIGNATURE" || code === "MALFORMED_QR") {
    return {
      tone: "error",
      heading: "Invalid or Tampered QR",
      code,
      message,
    };
  }

  return {
    tone: "error",
    heading:
      code === "TICKET_NOT_ACTIVE"
        ? "Cancelled or Unconfirmed Ticket"
        : code === "PAYMENT_REVIEW_REQUIRED"
        ? "Payment Review Required"
        : code === "TICKET_NOT_FOUND"
        ? "Ticket Not Found"
        : "Check-In Rejected",
    code,
    message,
    ticketNumber:
      typeof details?.ticketNumber === "string"
        ? details.ticketNumber
        : undefined,
  };
}

export default function QRScannerPage() {
  const [events, setEvents] = useState<ScannableEvent[]>([]);
  const [selectedEventId, setSelectedEventId] = useState("");
  const [loadingEvents, setLoadingEvents] = useState(true);
  const [unauthorizedMessage, setUnauthorizedMessage] = useState<string | null>(
    null
  );

  // Camera & QR detection refs/state
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastFrameTimeRef = useRef<number>(0);
  const lastScannedRef = useRef<{ payload: string; at: number } | null>(null);

  const [cameraStatus, setCameraStatus] = useState<CameraStatus>("idle");
  const [cameraMessage, setCameraMessage] = useState<string | null>(null);

  // Manual ticket lookup state
  const [manualTicketNumber, setManualTicketNumber] = useState("");
  const [verifying, setVerifying] = useState(false);
  const [scanOutcome, setScanOutcome] = useState<ScanOutcomeDisplay | null>(
    null
  );
  const [activeFeedback, setActiveFeedback] =
    useState<ScanFeedbackState | null>(null);
  const feedbackSeqRef = useRef(0);

  const presentScanOutcome = useCallback((outcome: ScanOutcomeDisplay) => {
    setScanOutcome(outcome);
    feedbackSeqRef.current += 1;
    setActiveFeedback({ ...outcome, id: feedbackSeqRef.current });
  }, []);

  const dismissFeedbackOverlay = useCallback(() => {
    setActiveFeedback(null);
  }, []);

  // Recent scan summary
  const [summary, setSummary] = useState<{
    totalValidAndUsed: number;
    checkedInCount: number;
  } | null>(null);
  const [recentScans, setRecentScans] = useState<RecentScanItem[]>([]);

  const loadEventScans = useCallback(async (eventId: string) => {
    if (!eventId) return;
    try {
      const res = await fetch(
        `/api/scanner/events/${encodeURIComponent(eventId)}/scans`,
        {
          credentials: "include",
          cache: "no-store",
        }
      );
      const json = await res.json();
      if (res.ok && json.success && json.data) {
        setSummary(json.data.summary);
        setRecentScans(json.data.scans || []);
      }
    } catch {
      // Non-fatal history refresh failure
    }
  }, []);

  useEffect(() => {
    const requestedEventId =
      typeof window !== "undefined"
        ? new URLSearchParams(window.location.search).get("eventId")
        : null;

    fetch("/api/scanner/events", {
      credentials: "include",
      cache: "no-store",
    })
      .then((res) => {
        if (res.status === 401) {
          window.location.href = "/login?redirect=/scanner";
          return null;
        }
        return res.json().then((json) => ({ status: res.status, json }));
      })
      .then((result) => {
        if (!result) return;
        const { status, json } = result;
        if (status === 403 || !json.success) {
          setUnauthorizedMessage(
            json?.error?.message ||
              "Unauthorized scanner: Only assigned Gate Staff, Organizers, and Admins can access the ticket scanner."
          );
          return;
        }

        const list = (json.data || []) as ScannableEvent[];
        setEvents(list);
        if (list.length > 0) {
          const initial =
            requestedEventId && list.some((e) => e.id === requestedEventId)
              ? requestedEventId
              : list[0].id;
          setSelectedEventId(initial);
          void loadEventScans(initial);
        }
      })
      .catch(() => {
        setUnauthorizedMessage(
          "Unable to connect to scanner service. Please refresh and try again."
        );
      })
      .finally(() => setLoadingEvents(false));
  }, [loadEventScans]);

  useEffect(() => {
    if (selectedEventId) {
      void loadEventScans(selectedEventId);
    }
  }, [selectedEventId, loadEventScans]);

  const stopCamera = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraStatus((prev) =>
      prev === "active" || prev === "requesting" ? "idle" : prev
    );
  }, []);

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, [stopCamera]);

  const submitVerification = useCallback(
    async (params: { qrPayload?: string; ticketNumber?: string }) => {
      if (!selectedEventId) {
        setScanOutcome({
          tone: "error",
          heading: "No Event Selected",
          code: "EVENT_REQUIRED",
          message: "Please choose an event before verifying a ticket.",
        });
        return;
      }

      setVerifying(true);
      try {
        const res = await fetch("/api/scanner/scan", {
          method: "POST",
          credentials: "include",
          cache: "no-store",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            eventId: selectedEventId,
            qrPayload: params.qrPayload,
            ticketNumber: params.ticketNumber,
            deviceId:
              typeof navigator !== "undefined"
                ? navigator.userAgent.slice(0, 80)
                : "web-scanner",
          }),
        });

        const json = await res.json();

        if (res.status === 401) {
          window.location.href = "/login?redirect=/scanner";
          return;
        }

        if (res.ok && json.success && json.data) {
          const ticket = json.data.ticket;
          presentScanOutcome({
            tone: "success",
            heading: "Valid Ticket — Check-In Successful",
            code: "SUCCESS",
            message: json.data.message || "Valid ticket — check-in successful.",
            ticketNumber: ticket?.ticketNumber,
            attendeeName: ticket?.attendeeName,
            tierName: ticket?.tierName,
            bookingReference: ticket?.bookingReference,
            checkedInAt: ticket?.checkedInAt,
          });
          setManualTicketNumber("");
        } else {
          presentScanOutcome(
            mapApiErrorToOutcome(
              res.status,
              json?.error?.code || "SCAN_FAILED",
              json?.error?.message || "Ticket verification failed.",
              json?.error?.details as Record<string, unknown> | undefined
            )
          );
        }

        void loadEventScans(selectedEventId);
      } catch (err) {
        presentScanOutcome({
          tone: "error",
          heading: "Network Error",
          code: "NETWORK_ERROR",
          message:
            err instanceof Error
              ? err.message
              : "Could not reach verification server.",
        });
      } finally {
        setVerifying(false);
      }
    },
    [loadEventScans, presentScanOutcome, selectedEventId]
  );

  const scanVideoFrame = useCallback(() => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || !streamRef.current) {
      return;
    }

    const now = performance.now();
    if (
      now - lastFrameTimeRef.current >= 180 &&
      video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA &&
      video.videoWidth > 0 &&
      video.videoHeight > 0 &&
      !verifying &&
      !activeFeedback
    ) {
      lastFrameTimeRef.current = now;
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (ctx) {
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const decoded = jsQR(imageData.data, imageData.width, imageData.height, {
          inversionAttempts: "attemptBoth",
        });

        if (decoded?.data) {
          const payload = decoded.data.trim();
          const last = lastScannedRef.current;
          const isSameRecent =
            last && last.payload === payload && Date.now() - last.at < 4000;

          if (!isSameRecent && payload.length > 0) {
            lastScannedRef.current = { payload, at: Date.now() };
            void submitVerification({ qrPayload: payload });
          }
        }
      }
    }

    rafRef.current = requestAnimationFrame(scanVideoFrame);
  }, [activeFeedback, submitVerification, verifying]);

  useEffect(() => {
    if (cameraStatus === "active") {
      rafRef.current = requestAnimationFrame(scanVideoFrame);
      return () => {
        if (rafRef.current !== null) {
          cancelAnimationFrame(rafRef.current);
          rafRef.current = null;
        }
      };
    }
  }, [cameraStatus, scanVideoFrame]);

  const startCamera = async () => {
    setCameraMessage(null);

    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices ||
      !navigator.mediaDevices.getUserMedia
    ) {
      setCameraStatus("unsupported");
      setCameraMessage(
        "Camera access is not available in this browser or context (HTTPS is required on mobile browsers). Use Manual Ticket Lookup below instead."
      );
      return;
    }

    stopCamera();
    setCameraStatus("requesting");

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: "environment" },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      });

      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCameraStatus("active");
    } catch (err) {
      const name = err instanceof Error ? err.name : "";
      if (name === "NotAllowedError" || name === "PermissionDeniedError") {
        setCameraStatus("denied");
        setCameraMessage(
          "Camera permission was denied. Enable camera access for this site in your browser settings and tap 'Start Camera' again — or enter the ticket number manually below to check attendees in immediately."
        );
      } else if (name === "NotFoundError" || name === "DevicesNotFoundError") {
        setCameraStatus("error");
        setCameraMessage(
          "No camera device was detected on this device. Use Manual Ticket Lookup below."
        );
      } else {
        setCameraStatus("error");
        setCameraMessage(
          "Could not start the camera stream. Ensure no other app is locking the camera, or use Manual Ticket Lookup below."
        );
      }
    }
  };

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const value = manualTicketNumber.trim();
    if (!value || verifying) return;

    // Support either raw ticket number (e.g. JMB-TKT-...) or pasted QR payload string
    if (value.toUpperCase().startsWith("JMB-")) {
      await submitVerification({ ticketNumber: value });
    } else if (value.length > 40) {
      await submitVerification({ qrPayload: value });
    } else {
      await submitVerification({ ticketNumber: value });
    }
  };

  if (loadingEvents) {
    return (
      <div className="min-h-screen bg-paper text-ink-soft flex flex-col">
        <Navbar />
        <div className="flex-1 flex items-center justify-center p-8">
          <div className="w-8 h-8 border-2 border-amber border-t-transparent rounded-full animate-spin" />
        </div>
      </div>
    );
  }

  if (unauthorizedMessage) {
    return (
      <div className="min-h-screen bg-paper text-ink-soft flex flex-col">
        <Navbar />
        <main className="flex-1 flex items-center justify-center p-6">
          <div className="max-w-md w-full card-v2 bg-paper p-6 sm:p-8 text-center space-y-4">
            <div className="inline-flex items-center px-3 py-1 rounded-xs bg-critical/10 text-critical text-xs font-bold uppercase tracking-wider">
              Unauthorized Scanner
            </div>
            <h1 className="font-display text-xl font-bold text-ink">
              Access Restricted
            </h1>
            <p className="text-sm text-critical">{unauthorizedMessage}</p>
            <div className="flex items-center justify-center gap-3 pt-2">
              <Link href="/events" className="btn-v2 btn-v2--primary btn-v2--sm">
                Explore Events
              </Link>
              <Link href="/profile" className="btn-v2 btn-v2--secondary btn-v2--sm">
                My Account
              </Link>
            </div>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-paper text-ink-soft flex flex-col">
      <Navbar />

      <QrAccessGate>
        <main className="flex-1 v2-container py-6 sm:py-10 max-w-4xl mx-auto space-y-6">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-line">
          <div>
            <span className="text-[11px] font-bold uppercase tracking-wider text-amber-deep">
              Gate Check-In
            </span>
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-ink mt-0.5">
              QR Ticket Scanner
            </h1>
            <p className="text-sm text-ink-muted mt-1">
              Scan attendee QR tickets with your camera or verify manually by ticket number.
            </p>
          </div>

          {summary && (
            <div className="px-4 py-2.5 rounded-sm bg-paper-warm border border-line text-right flex-shrink-0">
              <div className="text-[11px] uppercase tracking-wider text-ink-muted font-semibold">
                Checked In
              </div>
              <div className="font-display text-lg font-bold text-ink">
                {summary.checkedInCount} / {summary.totalValidAndUsed}
              </div>
            </div>
          )}
        </div>

        {/* Event Selector */}
        <div className="card-v2 bg-paper p-5 space-y-3">
          <label htmlFor="scanner-event" className="label-v2">
            Active Event *
          </label>
          {events.length === 0 ? (
            <div className="p-4 rounded-sm bg-paper-warm border border-line text-sm text-ink-muted">
              No published or assigned events are available for scanning under your account yet.
            </div>
          ) : (
            <select
              id="scanner-event"
              value={selectedEventId}
              onChange={(e) => {
                setSelectedEventId(e.target.value);
                setScanOutcome(null);
                lastScannedRef.current = null;
              }}
              className="field-v2 bg-paper"
            >
              {events.map((ev) => (
                <option key={ev.id} value={ev.id}>
                  {ev.title} ({ev.status}) —{" "}
                  {new Date(ev.startsAt).toLocaleDateString()}
                </option>
              ))}
            </select>
          )}
        </div>

        {events.length > 0 && (
          <>
            {/* Verification Result Banner */}
            {scanOutcome && (
              <div
                role="status"
                aria-live="polite"
                className={`card-v2 p-5 sm:p-6 border-2 ${
                  scanOutcome.tone === "success"
                    ? "border-emerald-600 bg-emerald-50/70 text-ink"
                    : scanOutcome.tone === "warning"
                    ? "border-amber bg-amber/15 text-ink"
                    : "border-critical bg-critical/10 text-ink"
                }`}
              >
                <div className="flex items-start justify-between gap-4">
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className={`inline-flex items-center px-2.5 py-0.5 rounded-xs text-[11px] font-bold uppercase tracking-wider ${
                          scanOutcome.tone === "success"
                            ? "bg-emerald-700 text-white"
                            : scanOutcome.tone === "warning"
                            ? "bg-amber text-ink"
                            : "bg-critical text-white"
                        }`}
                      >
                        {scanOutcome.code}
                      </span>
                      <h2 className="font-display text-lg font-bold text-ink">
                        {scanOutcome.heading}
                      </h2>
                    </div>
                    <p className="text-sm text-ink-soft">{scanOutcome.message}</p>

                    {(scanOutcome.ticketNumber ||
                      scanOutcome.attendeeName ||
                      scanOutcome.tierName ||
                      scanOutcome.checkedInAt ||
                      scanOutcome.ticketEventTitle) && (
                      <dl className="pt-2 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1 text-xs">
                        {scanOutcome.ticketNumber && (
                          <div>
                            <span className="text-ink-muted">Ticket: </span>
                            <span className="font-mono font-bold text-ink">
                              {scanOutcome.ticketNumber}
                            </span>
                          </div>
                        )}
                        {scanOutcome.attendeeName && (
                          <div>
                            <span className="text-ink-muted">Attendee: </span>
                            <span className="font-semibold text-ink">
                              {scanOutcome.attendeeName}
                            </span>
                          </div>
                        )}
                        {scanOutcome.tierName && (
                          <div>
                            <span className="text-ink-muted">Tier: </span>
                            <span className="font-semibold text-ink">
                              {scanOutcome.tierName}
                            </span>
                          </div>
                        )}
                        {scanOutcome.bookingReference && (
                          <div>
                            <span className="text-ink-muted">Booking: </span>
                            <span className="font-mono text-ink">
                              {scanOutcome.bookingReference}
                            </span>
                          </div>
                        )}
                        {scanOutcome.checkedInAt && (
                          <div>
                            <span className="text-ink-muted">Checked In: </span>
                            <span className="text-ink">
                              {formatEventDateTime(scanOutcome.checkedInAt)} (WAT)
                            </span>
                          </div>
                        )}
                        {scanOutcome.ticketEventTitle && (
                          <div>
                            <span className="text-ink-muted">Ticket Event: </span>
                            <span className="font-semibold text-critical">
                              {scanOutcome.ticketEventTitle}
                            </span>
                          </div>
                        )}
                      </dl>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setScanOutcome(null);
                      lastScannedRef.current = null;
                    }}
                    className="btn-v2 btn-v2--ghost btn-v2--sm text-xs flex-shrink-0"
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Camera QR Scanner Card */}
              <div className="card-v2 bg-paper p-5 sm:p-6 space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h2 className="font-display text-base font-bold text-ink">
                      Camera QR Scanner
                    </h2>
                    <p className="text-xs text-ink-muted">
                      Point your rear camera at an attendee&apos;s QR code.
                    </p>
                  </div>
                  {cameraStatus === "active" ? (
                    <button
                      type="button"
                      onClick={stopCamera}
                      className="btn-v2 btn-v2--sm border border-critical/30 text-critical bg-paper hover:bg-critical/10"
                    >
                      Stop Camera
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={cameraStatus === "requesting"}
                      onClick={() => void startCamera()}
                      className="btn-v2 btn-v2--primary btn-v2--sm"
                    >
                      {cameraStatus === "requesting"
                        ? "Starting..."
                        : "Start Camera"}
                    </button>
                  )}
                </div>

                <div className="relative aspect-[4/3] w-full rounded-sm overflow-hidden bg-plate border border-line flex items-center justify-center">
                  <video
                    ref={videoRef}
                    playsInline
                    muted
                    autoPlay
                    className={`w-full h-full object-cover ${
                      cameraStatus === "active" ? "block" : "hidden"
                    }`}
                  />
                  <canvas ref={canvasRef} className="hidden" />

                  {cameraStatus === "active" && (
                    <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                      <div className="w-48 h-48 sm:w-56 sm:h-56 border-2 border-amber rounded-sm shadow-[0_0_0_9999px_rgba(15,14,12,0.38)]" />
                    </div>
                  )}

                  {cameraStatus !== "active" && (
                    <div className="p-6 text-center space-y-2 max-w-xs">
                      <div className="text-xs font-bold uppercase tracking-wider text-amber">
                        {cameraStatus === "denied"
                          ? "Camera Permission Denied"
                          : cameraStatus === "unsupported"
                          ? "Camera Unavailable"
                          : cameraStatus === "requesting"
                          ? "Requesting Permission..."
                          : "Camera Ready"}
                      </div>
                      <p className="text-xs text-plate-soft leading-relaxed">
                        {cameraMessage ||
                          "Tap 'Start Camera' to grant camera access and begin scanning attendee QR codes."}
                      </p>
                    </div>
                  )}
                </div>

                {verifying && (
                  <p className="text-xs font-semibold text-amber-deep">
                    Verifying ticket signature &amp; recording check-in...
                  </p>
                )}
              </div>

              {/* Manual Ticket Lookup Fallback */}
              <div className="card-v2 bg-paper p-5 sm:p-6 space-y-4">
                <div>
                  <h2 className="font-display text-base font-bold text-ink">
                    Manual Ticket Lookup
                  </h2>
                  <p className="text-xs text-ink-muted">
                    Fallback check-in by ticket number (or pasted QR payload) if camera access is unavailable or a screen is damaged.
                  </p>
                </div>

                <form onSubmit={handleManualSubmit} className="space-y-4">
                  <div>
                    <label htmlFor="manual-ticket-number" className="label-v2">
                      Ticket Number or QR Payload *
                    </label>
                    <input
                      id="manual-ticket-number"
                      type="text"
                      required
                      value={manualTicketNumber}
                      onChange={(e) => setManualTicketNumber(e.target.value)}
                      placeholder="e.g. JMB-TKT-2026-AB12CD34"
                      className="field-v2 bg-paper font-mono text-sm"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={verifying || !manualTicketNumber.trim()}
                    className="btn-v2 btn-v2--ink w-full"
                  >
                    {verifying ? "Verifying..." : "Verify & Check In Ticket"}
                  </button>
                </form>

                <div className="p-3.5 rounded-sm bg-paper-warm border border-line text-xs text-ink-muted space-y-1">
                  <div className="font-semibold text-ink">
                    Server-Side Security Guarantee
                  </div>
                  <p>
                    Every check-in verifies Ed25519 signatures against the trusted key registry, enforces event &amp; staff permissions, and locks against duplicate entry.
                  </p>
                </div>
              </div>
            </div>

            {/* Recent Scan Log */}
            <div className="card-v2 bg-paper p-5 sm:p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-base font-bold text-ink">
                  Recent Gate Activity
                </h2>
                <button
                  type="button"
                  onClick={() => void loadEventScans(selectedEventId)}
                  className="text-xs font-semibold text-accent hover:underline"
                >
                  Refresh
                </button>
              </div>

              {recentScans.length === 0 ? (
                <p className="text-xs text-ink-muted py-2">
                  No scans recorded for this event yet.
                </p>
              ) : (
                <div className="divide-y divide-line">
                  {recentScans.map((scan) => (
                    <div
                      key={scan.id}
                      className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div className="space-y-0.5">
                        <div className="font-mono font-bold text-ink">
                          {scan.ticket.ticketNumber}
                        </div>
                        <div className="text-ink-muted">
                          {scan.ticket.attendeeName || "Attendee"} •{" "}
                          {scan.ticket.ticketType?.name || "Ticket"}
                        </div>
                      </div>

                      <div className="flex items-center gap-3">
                        <span
                          className={`badge-v2 ${
                            scan.result === "SUCCESS"
                              ? "badge-v2--amber"
                              : "bg-critical/10 text-critical border border-critical/30"
                          }`}
                        >
                          {scan.result}
                        </span>
                        <span className="text-ink-muted">
                          {new Date(scan.scannedAt).toLocaleTimeString()}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        )}
        </main>
      </QrAccessGate>

      <ScanFeedbackAnimation
        feedback={activeFeedback}
        onDismiss={dismissFeedbackOverlay}
      />
    </div>
  );
}
