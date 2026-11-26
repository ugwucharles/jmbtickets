"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import jsQR from "jsqr";
import { QrAccessGate } from "@/components/organizer/qr-access-gate";
import {
  ScanFeedbackAnimation,
  ScanFeedbackState,
  warmScanAudio,
} from "@/components/scanner/scan-feedback-animation";
import { signOutClient, useAuthSession } from "@/lib/auth/use-auth-session";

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
  ticketEventId?: string | null;
  ticketEventTitle?: string | null;
}

interface CameraDeviceOption {
  deviceId: string;
  label: string;
}

interface NativeBarcodeDetector {
  detect: (
    source: HTMLVideoElement | HTMLCanvasElement | ImageBitmap
  ) => Promise<Array<{ rawValue?: string }>>;
}

interface BarcodeDetectorCtor {
  new (options?: { formats?: string[] }): NativeBarcodeDetector;
  getSupportedFormats?: () => Promise<string[]>;
}

type CameraStatus =
  | "idle"
  | "requesting"
  | "active"
  | "denied"
  | "unsupported"
  | "error";

const SCANNER_NAV_HREF = "/scanner";

function mapApiErrorToOutcome(
  status: number,
  code: string,
  message: string,
  details?: Record<string, unknown>
): ScanOutcomeDisplay {
  if (status === 403 || code === "UNAUTHORIZED_SCANNER") {
    return {
      tone: "error",
      heading: "No Permission",
      code: "UNAUTHORIZED_SCANNER",
      message:
        message ||
        "You are not authorized or assigned to scan tickets for this event.",
    };
  }

  if (code === "ALREADY_USED") {
    return {
      tone: "warning",
      heading: "Already Scanned",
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
      heading: "Wrong Event",
      code,
      message,
      ticketNumber:
        typeof details?.ticketNumber === "string"
          ? details.ticketNumber
          : undefined,
      ticketEventId:
        typeof details?.ticketEventId === "string"
          ? details.ticketEventId
          : null,
      ticketEventTitle:
        typeof details?.ticketEventTitle === "string"
          ? details.ticketEventTitle
          : null,
    };
  }

  if (code === "KEY_REVOKED" || code === "UNKNOWN_KEY_ID") {
    return {
      tone: "error",
      heading: "Unverified QR",
      code,
      message,
    };
  }

  if (code === "INVALID_SIGNATURE" || code === "MALFORMED_QR") {
    return {
      tone: "error",
      heading: "Unverified QR",
      code,
      message,
    };
  }

  return {
    tone: "error",
    heading:
      code === "TICKET_NOT_ACTIVE"
        ? "Cancelled Ticket"
        : code === "PAYMENT_REVIEW_REQUIRED"
        ? "Payment Incomplete"
        : code === "TICKET_NOT_FOUND"
        ? "Ticket Not Found"
        : "Unverified",
    code,
    message,
    ticketNumber:
      typeof details?.ticketNumber === "string"
        ? details.ticketNumber
        : undefined,
  };
}

function pickBestInitialEventId(
  list: ScannableEvent[],
  requestedEventId: string | null
): string {
  if (list.length === 0) return "";
  if (requestedEventId && list.some((e) => e.id === requestedEventId)) {
    return requestedEventId;
  }
  const now = Date.now();
  const upcomingPublished = list.find(
    (e) => e.status === "PUBLISHED" && new Date(e.endsAt).getTime() >= now
  );
  if (upcomingPublished) return upcomingPublished.id;

  const anyPublished = list.find((e) => e.status === "PUBLISHED");
  if (anyPublished) return anyPublished.id;

  return list[0].id;
}

export default function QRScannerPage() {
  const { user } = useAuthSession();
  const [navMenuOpen, setNavMenuOpen] = useState(false);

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
  const frameCounterRef = useRef<number>(0);
  const barcodeDetectorRef = useRef<NativeBarcodeDetector | null>(null);
  const detectInFlightRef = useRef<boolean>(false);
  const verifyingRef = useRef<boolean>(false);
  const activeFeedbackRef = useRef<boolean>(false);
  const lastScannedRef = useRef<{ payload: string; at: number } | null>(null);

  const [cameraStatus, setCameraStatus] = useState<CameraStatus>("idle");
  const [cameraMessage, setCameraMessage] = useState<string | null>(null);
  const [hasGrantedCameraOnce, setHasGrantedCameraOnce] = useState(false);
  const [availableCameras, setAvailableCameras] = useState<CameraDeviceOption[]>(
    []
  );
  const [selectedCameraId, setSelectedCameraId] = useState("");

  // Manual ticket lookup state
  const [showManualInput, setShowManualInput] = useState(false);
  const [manualTicketNumber, setManualTicketNumber] = useState("");

  // Verification & modal feedback state
  const [verifying, setVerifying] = useState(false);
  const [lastOutcome, setLastOutcome] = useState<ScanOutcomeDisplay | null>(
    null
  );
  const [activeFeedback, setActiveFeedback] =
    useState<ScanFeedbackState | null>(null);
  const feedbackSeqRef = useRef(0);

  // Recent scan summary & collapsible drawer
  const [summary, setSummary] = useState<{
    totalValidAndUsed: number;
    checkedInCount: number;
  } | null>(null);
  const [recentScans, setRecentScans] = useState<RecentScanItem[]>([]);
  const [showRecentActivity, setShowRecentActivity] = useState(false);

  const dashboardHref = useMemo(() => {
    if (user?.role === "ADMIN" || user?.role === "SUPER_ADMIN") {
      return "/admin";
    }
    if (user?.role === "ORGANIZER") {
      return "/organizer/dashboard";
    }
    return null;
  }, [user?.role]);

  const selectedEvent = useMemo(
    () => events.find((e) => e.id === selectedEventId) || null,
    [events, selectedEventId]
  );

  const presentScanOutcome = useCallback((outcome: ScanOutcomeDisplay) => {
    setLastOutcome(outcome);
    feedbackSeqRef.current += 1;
    setActiveFeedback({ ...outcome, id: feedbackSeqRef.current });
  }, []);

  const dismissFeedbackOverlay = useCallback(() => {
    setActiveFeedback(null);
    // Keep a short 2.5s cooldown on the just-scanned payload so an attendee's phone
    // still held in front of the lens doesn't immediately trigger "Already Scanned".
    if (lastScannedRef.current) {
      lastScannedRef.current = {
        ...lastScannedRef.current,
        at: Date.now(),
      };
    }
  }, []);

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
          const initial = pickBestInitialEventId(list, requestedEventId);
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

  const refreshCameraList = useCallback(async (activeDeviceId?: string) => {
    try {
      if (!navigator.mediaDevices?.enumerateDevices) return;
      const devices = await navigator.mediaDevices.enumerateDevices();
      const videoInputs = devices
        .filter((d) => d.kind === "videoinput")
        .map((d, idx) => ({
          deviceId: d.deviceId,
          label: d.label?.trim() || `Camera ${idx + 1}`,
        }));
      setAvailableCameras(videoInputs);
      if (activeDeviceId) {
        setSelectedCameraId(activeDeviceId);
      } else if (videoInputs.length > 0) {
        setSelectedCameraId((prev) => prev || videoInputs[0].deviceId);
      }
    } catch {
      // Camera enumeration is optional
    }
  }, []);

  const submitVerification = useCallback(
    async (params: { qrPayload?: string; ticketNumber?: string }) => {
      if (!selectedEventId) {
        presentScanOutcome({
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
            heading: "Verified",
            code: "SUCCESS",
            message: json.data.message || "Valid ticket — check-in successful.",
            ticketNumber: ticket?.ticketNumber,
            attendeeName: ticket?.attendeeName,
            tierName: ticket?.tierName,
            bookingReference: ticket?.bookingReference,
            checkedInAt: ticket?.checkedInAt,
          });
          setManualTicketNumber("");

          // Update live headcount & recent activity immediately from response (zero extra wait)
          setSummary((prev) =>
            prev
              ? {
                  ...prev,
                  checkedInCount: Math.min(
                    prev.totalValidAndUsed,
                    prev.checkedInCount + 1
                  ),
                }
              : prev
          );
          if (ticket?.ticketNumber) {
            setRecentScans((prev) => [
              {
                id: json.data.scanId || `local-${Date.now()}`,
                result: "SUCCESS",
                scannedAt: ticket.checkedInAt || new Date().toISOString(),
                ticket: {
                  ticketNumber: ticket.ticketNumber,
                  attendeeName: ticket.attendeeName ?? null,
                  ticketType: ticket.tierName
                    ? { name: ticket.tierName }
                    : null,
                },
              },
              ...prev.slice(0, 19),
            ]);
          }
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

        if (showRecentActivity) {
          void loadEventScans(selectedEventId);
        }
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
        verifyingRef.current = false;
        setVerifying(false);
      }
    },
    [loadEventScans, presentScanOutcome, selectedEventId, showRecentActivity]
  );

  useEffect(() => {
    verifyingRef.current = verifying;
  }, [verifying]);

  useEffect(() => {
    activeFeedbackRef.current = Boolean(activeFeedback);
  }, [activeFeedback]);

  // Initialize hardware-accelerated native BarcodeDetector when available (~3-8ms per frame)
  useEffect(() => {
    let cancelled = false;
    const ctor = (
      window as unknown as { BarcodeDetector?: BarcodeDetectorCtor }
    ).BarcodeDetector;
    if (!ctor) return;

    const initDetector = async () => {
      try {
        if (typeof ctor.getSupportedFormats === "function") {
          const formats = await ctor.getSupportedFormats();
          if (cancelled || !formats.includes("qr_code")) return;
        }
        if (!cancelled) {
          barcodeDetectorRef.current = new ctor({ formats: ["qr_code"] });
        }
      } catch {
        // Gracefully fall back to cropped jsQR decoder
      }
    };
    void initDetector();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleDecodedPayload = useCallback(
    (rawPayload: string) => {
      const payload = rawPayload.trim();
      if (!payload || verifyingRef.current || activeFeedbackRef.current) return;

      const last = lastScannedRef.current;
      const isSameRecent =
        last && last.payload === payload && Date.now() - last.at < 2500;
      if (isSameRecent) return;

      lastScannedRef.current = { payload, at: Date.now() };
      verifyingRef.current = true;

      // Immediate light haptic capture tick so door staff feel lock-on before network completes
      try {
        if (typeof navigator !== "undefined" && "vibrate" in navigator) {
          navigator.vibrate(20);
        }
      } catch {
        // Optional haptics
      }

      void submitVerification({ qrPayload: payload });
    },
    [submitVerification]
  );

  const scanVideoFrame = useCallback(() => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || !streamRef.current) {
      return;
    }

    const now = performance.now();
    const detector = barcodeDetectorRef.current;
    const minIntervalMs = detector ? 40 : 55;

    if (
      now - lastFrameTimeRef.current >= minIntervalMs &&
      video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA &&
      video.videoWidth > 0 &&
      video.videoHeight > 0 &&
      !verifyingRef.current &&
      !activeFeedbackRef.current
    ) {
      lastFrameTimeRef.current = now;

      if (detector) {
        // Fast path: native browser BarcodeDetector directly on <video> (GPU/native C++, ~3-8ms)
        if (!detectInFlightRef.current) {
          detectInFlightRef.current = true;
          detector
            .detect(video)
            .then((codes) => {
              const first = codes.find((c) => c.rawValue && c.rawValue.trim());
              if (first?.rawValue) {
                handleDecodedPayload(first.rawValue);
              }
            })
            .catch(() => {
              // Disable broken detector and fall back cleanly to jsQR
              barcodeDetectorRef.current = null;
            })
            .finally(() => {
              detectInFlightRef.current = false;
            });
        }
      } else {
        // Fast jsQR fallback (iOS Safari / Firefox): crop to center viewfinder & cap at 440px
        const tick = (frameCounterRef.current += 1);
        const vw = video.videoWidth;
        const vh = video.videoHeight;
        const scanFullFrame = tick % 5 === 0;

        let sx = 0;
        let sy = 0;
        let sw = vw;
        let sh = vh;
        if (!scanFullFrame) {
          const side = Math.round(Math.min(vw, vh) * 0.78);
          sx = Math.round((vw - side) / 2);
          sy = Math.round((vh - side) / 2);
          sw = side;
          sh = side;
        }

        const maxDim = 440;
        const scale = Math.min(1, maxDim / Math.max(sw, sh));
        const targetW = Math.max(1, Math.round(sw * scale));
        const targetH = Math.max(1, Math.round(sh * scale));

        if (canvas.width !== targetW) canvas.width = targetW;
        if (canvas.height !== targetH) canvas.height = targetH;

        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (ctx) {
          ctx.drawImage(video, sx, sy, sw, sh, 0, 0, targetW, targetH);
          const imageData = ctx.getImageData(0, 0, targetW, targetH);
          const decoded = jsQR(
            imageData.data,
            imageData.width,
            imageData.height,
            {
              // Dark-on-light is 2x faster; check inverted dark-mode QRs every 4th frame
              inversionAttempts: tick % 4 === 0 ? "attemptBoth" : "dontInvert",
            }
          );

          if (decoded?.data) {
            handleDecodedPayload(decoded.data);
          }
        }
      }
    }

    rafRef.current = requestAnimationFrame(scanVideoFrame);
  }, [handleDecodedPayload]);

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

  const startCamera = useCallback(
    async (preferredDeviceId?: string) => {
      warmScanAudio();
      setCameraMessage(null);

      if (
        typeof navigator === "undefined" ||
        !navigator.mediaDevices ||
        !navigator.mediaDevices.getUserMedia
      ) {
        setCameraStatus("unsupported");
        setCameraMessage(
          "Camera access is not available in this browser or context (HTTPS is required on mobile browsers). Tap 'Enter Ticket Code' below instead."
        );
        return;
      }

      stopCamera();
      setCameraStatus("requesting");

      const targetDeviceId = preferredDeviceId || selectedCameraId || undefined;

      const requestStream = async (deviceId?: string) => {
        const videoConstraints: MediaTrackConstraints = deviceId
          ? {
              deviceId: { exact: deviceId },
              width: { ideal: 960 },
              height: { ideal: 720 },
            }
          : {
              facingMode: { ideal: "environment" },
              width: { ideal: 960 },
              height: { ideal: 720 },
            };

        return navigator.mediaDevices.getUserMedia({
          video: videoConstraints,
          audio: false,
        });
      };

      try {
        let stream: MediaStream;
        try {
          stream = await requestStream(targetDeviceId);
        } catch {
          if (targetDeviceId) {
            stream = await requestStream(undefined);
          } else {
            throw new Error("CAMERA_START_FAILED");
          }
        }

        // Best-effort continuous autofocus for rapid QR lock-on on Android/mobile lenses
        const videoTrack = stream.getVideoTracks()[0];
        if (videoTrack && typeof videoTrack.applyConstraints === "function") {
          void videoTrack
            .applyConstraints({
              advanced: [
                { focusMode: "continuous" } as MediaTrackConstraintSet,
              ],
            })
            .catch(() => {});
        }

        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }

        const activeDeviceId =
          videoTrack?.getSettings()?.deviceId || targetDeviceId;
        setHasGrantedCameraOnce(true);
        setCameraStatus("active");
        void refreshCameraList(activeDeviceId);
      } catch (err) {
        const name = err instanceof Error ? err.name : "";
        if (name === "NotAllowedError" || name === "PermissionDeniedError") {
          setCameraStatus("denied");
          setCameraMessage(
            "Camera permission was denied. Allow camera access in your browser settings and try again, or tap 'Enter Ticket Code' below."
          );
        } else if (
          name === "NotFoundError" ||
          name === "DevicesNotFoundError"
        ) {
          setCameraStatus("error");
          setCameraMessage(
            "No camera device was detected. Tap 'Enter Ticket Code' below to check attendees in manually."
          );
        } else {
          setCameraStatus("error");
          setCameraMessage(
            "Could not start the camera stream. Make sure no other app is using the camera, or tap 'Enter Ticket Code' below."
          );
        }
      }
    },
    [refreshCameraList, selectedCameraId, stopCamera]
  );

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const value = manualTicketNumber.trim();
    if (!value || verifying) return;

    // Support either raw ticket number (e.g. JMB-TKT-...), legacy booking__index, or pasted QR payload
    if (value.toUpperCase().startsWith("JMB-")) {
      await submitVerification({ ticketNumber: value });
    } else if (value.includes("__") || value.length > 40) {
      await submitVerification({ qrPayload: value });
    } else {
      await submitVerification({ ticketNumber: value });
    }
  };

  const handleSwitchEvent = useCallback((newEventId: string) => {
    setSelectedEventId(newEventId);
    setLastOutcome(null);
    lastScannedRef.current = null;
  }, []);

  const canSwitchToTicketEvent = Boolean(
    activeFeedback?.code === "WRONG_EVENT" &&
      activeFeedback.ticketEventId &&
      events.some((ev) => ev.id === activeFeedback.ticketEventId)
  );

  const statusBadgeLabel = verifying
    ? "Verifying"
    : activeFeedback
    ? "Paused"
    : cameraStatus === "active"
    ? "Scanning"
    : cameraStatus === "requesting"
    ? "Starting"
    : "Idle";

  const surfaceClass = "bg-[#faf7f2] text-[#14100c]";
  const paperClass = "bg-[#ffffff] border-[#e7e0d6]";
  const mutedTextClass = "text-[#7a7068]";
  const softTextClass = "text-[#4a423a]";

  useEffect(() => {
    if (!navMenuOpen) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setNavMenuOpen(false);
    };
    window.addEventListener("keydown", handleEsc);
    return () => window.removeEventListener("keydown", handleEsc);
  }, [navMenuOpen]);

  const isAdminUser =
    user?.role === "ADMIN" || user?.role === "SUPER_ADMIN";
  const isOrganizerUser = user?.role === "ORGANIZER";
  const isStaffScanner = user?.role === "STAFF_SCANNER";

  const renderTopBar = () => (
    <>
      <header
        className={`sticky top-0 z-30 flex items-center justify-between gap-4 px-5 py-3 border-b ${paperClass}`}
      >
        <Link
          href={dashboardHref || "/scanner"}
          className="flex items-center"
          aria-label="JMBTicket"
        >
          <Image
            src="/brand/logo-dark.png"
            alt="JMBTicket"
            width={120}
            height={28}
            className="h-[26px] w-auto"
            priority
          />
        </Link>

        <div className="flex items-center gap-2.5">
          {/* Signature JMBTicket 2-dash nav icon */}
          <button
            type="button"
            onClick={() => setNavMenuOpen((open) => !open)}
            className="relative z-50 w-10 h-10 flex items-center justify-center focus:outline-none active:scale-95 transition-transform cursor-pointer"
            aria-label="Toggle navigation menu"
            aria-expanded={navMenuOpen}
          >
            <span className="relative block w-5 h-3.5">
              <span
                className={`absolute right-0 h-[2.5px] rounded-full transition-all duration-300 ease-out ${
                  navMenuOpen ? "bg-white" : "bg-[#14100c]"
                } ${
                  navMenuOpen
                    ? "top-1/2 -translate-y-1/2 w-5 rotate-45"
                    : "top-0 w-5"
                }`}
              />
              <span
                className={`absolute right-0 h-[2.5px] rounded-full bg-[#f5b93c] transition-all duration-300 ease-out ${
                  navMenuOpen
                    ? "top-1/2 -translate-y-1/2 w-5 -rotate-45"
                    : "top-2.5 w-3"
                }`}
              />
            </span>
          </button>
        </div>
      </header>

      {/* Navigation Modal (matches main Navbar center modal style) */}
      {navMenuOpen && (
        <>
          <div
            className="fixed inset-0 z-40 bg-black/60 backdrop-blur-md"
            onClick={() => setNavMenuOpen(false)}
            aria-hidden="true"
          />
          <div className="fixed inset-x-4 top-1/2 -translate-y-1/2 z-50 max-w-md mx-auto">
            <div className="relative bg-plate rounded-2xl shadow-2xl border border-white/10 overflow-hidden">
              <div className="px-6 py-6 space-y-1">
                {isAdminUser && (
                  <>
                    <Link
                      href="/admin"
                      onClick={() => setNavMenuOpen(false)}
                      className="flex items-center justify-between px-4 py-3.5 rounded-xl text-base font-semibold text-white/85 hover:text-white hover:bg-white/10 transition-all"
                    >
                      <span>Admin Dashboard</span>
                      <svg className="w-4 h-4 opacity-50" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                      </svg>
                    </Link>
                    <Link
                      href="/admin/events"
                      onClick={() => setNavMenuOpen(false)}
                      className="flex items-center justify-between px-4 py-3.5 rounded-xl text-base font-semibold text-white/85 hover:text-white hover:bg-white/10 transition-all"
                    >
                      <span>Events</span>
                      <svg className="w-4 h-4 opacity-50" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                      </svg>
                    </Link>
                    <Link
                      href="/admin/organizers"
                      onClick={() => setNavMenuOpen(false)}
                      className="flex items-center justify-between px-4 py-3.5 rounded-xl text-base font-semibold text-white/85 hover:text-white hover:bg-white/10 transition-all"
                    >
                      <span>Organizers</span>
                      <svg className="w-4 h-4 opacity-50" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                      </svg>
                    </Link>
                  </>
                )}

                {isOrganizerUser && (
                  <>
                    <Link
                      href="/organizer/dashboard"
                      onClick={() => setNavMenuOpen(false)}
                      className="flex items-center justify-between px-4 py-3.5 rounded-xl text-base font-semibold text-white/85 hover:text-white hover:bg-white/10 transition-all"
                    >
                      <span>Organizer Dashboard</span>
                      <svg className="w-4 h-4 opacity-50" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                      </svg>
                    </Link>
                    <Link
                      href="/organizer/events"
                      onClick={() => setNavMenuOpen(false)}
                      className="flex items-center justify-between px-4 py-3.5 rounded-xl text-base font-semibold text-white/85 hover:text-white hover:bg-white/10 transition-all"
                    >
                      <span>My Events</span>
                      <svg className="w-4 h-4 opacity-50" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                      </svg>
                    </Link>
                    <Link
                      href="/organizer/staff"
                      onClick={() => setNavMenuOpen(false)}
                      className="flex items-center justify-between px-4 py-3.5 rounded-xl text-base font-semibold text-white/85 hover:text-white hover:bg-white/10 transition-all"
                    >
                      <span>Team &amp; Staff</span>
                      <svg className="w-4 h-4 opacity-50" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                      </svg>
                    </Link>
                    <Link
                      href="/organizer/payment-accounts"
                      onClick={() => setNavMenuOpen(false)}
                      className="flex items-center justify-between px-4 py-3.5 rounded-xl text-base font-semibold text-white/85 hover:text-white hover:bg-white/10 transition-all"
                    >
                      <span>Payment Accounts</span>
                      <svg className="w-4 h-4 opacity-50" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                      </svg>
                    </Link>
                  </>
                )}

                {!isStaffScanner && !isAdminUser && !isOrganizerUser && (
                  <Link
                    href="/events"
                    onClick={() => setNavMenuOpen(false)}
                    className="flex items-center justify-between px-4 py-3.5 rounded-xl text-base font-semibold text-white/85 hover:text-white hover:bg-white/10 transition-all"
                  >
                    <span>Explore Events</span>
                    <svg className="w-4 h-4 opacity-50" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                    </svg>
                  </Link>
                )}

                <Link
                  href="/scanner"
                  onClick={() => setNavMenuOpen(false)}
                  className="flex items-center justify-between px-4 py-3.5 rounded-xl text-base font-bold bg-[#f5b93c] text-[#14100c] transition-all"
                >
                  <span>QR Ticket Scanner</span>
                  <svg className="w-4 h-4 opacity-60" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                  </svg>
                </Link>

                {user && (
                  <div className="pt-4 mt-2 border-t border-white/10 flex items-center justify-between">
                    <Link
                      href={isAdminUser ? "/admin/profile" : "/profile"}
                      onClick={() => setNavMenuOpen(false)}
                      className="flex items-center gap-2 text-sm text-white/80 hover:text-white min-w-0"
                    >
                      <div className="w-8 h-8 rounded-full bg-white/15 border border-white/20 flex items-center justify-center font-bold text-xs text-white uppercase shrink-0">
                        {user.firstName ? user.firstName.charAt(0) : "U"}
                      </div>
                      <span className="font-semibold text-sm text-white truncate max-w-[160px]">
                        {user.firstName || user.email}
                      </span>
                    </Link>
                    <button
                      type="button"
                      onClick={() => {
                        setNavMenuOpen(false);
                        void signOutClient();
                      }}
                      className="px-3 py-1.5 text-xs text-red-400 hover:bg-red-500/10 rounded-full font-semibold transition-colors cursor-pointer"
                    >
                      Sign Out
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </>
      )}
    </>
  );

  if (loadingEvents) {
    return (
      <div className={`min-h-screen flex flex-col ${surfaceClass}`}>
        {renderTopBar()}
        <div className="flex-1 flex items-center justify-center p-8">
          <div className="w-8 h-8 border-2 border-[#f5b93c] border-t-transparent rounded-full animate-spin" />
        </div>
      </div>
    );
  }

  if (unauthorizedMessage) {
    return (
      <div className={`min-h-screen flex flex-col ${surfaceClass}`}>
        {renderTopBar()}
        <main className="flex-1 flex items-center justify-center p-5">
          <div
            className={`w-full max-w-[440px] rounded-[16px] border p-7 text-center space-y-4 shadow-[0_10px_40px_rgba(0,0,0,0.06)] ${paperClass}`}
          >
            <span className="inline-flex items-center px-3 py-1 rounded-full bg-[#c22e0a]/10 text-[#c22e0a] text-[11px] font-bold uppercase tracking-wider">
              Unauthorized Scanner
            </span>
            <h1 className="font-display text-xl font-bold">
              Access Restricted
            </h1>
            <p className={`text-sm leading-relaxed ${softTextClass}`}>
              {unauthorizedMessage}
            </p>
            <div className="flex items-center justify-center gap-3 pt-2">
              <Link
                href="/events"
                className="rounded-[10px] bg-[#f5b93c] hover:bg-[#e2a51f] text-[#14100c] text-sm font-semibold px-4 py-2.5 transition-colors"
              >
                Explore Events
              </Link>
              <Link
                href="/profile"
                className="rounded-[10px] border px-4 py-2.5 text-sm font-semibold transition-colors border-[#e7e0d6] text-[#14100c] hover:bg-[#faf7f2]"
              >
                My Account
              </Link>
            </div>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className={`min-h-screen flex flex-col ${surfaceClass}`}>
      {renderTopBar()}

      <QrAccessGate>
        <main className="flex-1 w-full max-w-[34rem] mx-auto px-5 pt-6 pb-12">
          {/* Legacy v2 centered title & instruction */}
          <div className="text-center">
            <h1 className="font-display text-[1.5rem] font-bold tracking-[-0.02em] leading-snug">
              Verify your bookings
            </h1>
            <p className={`mt-1 text-[15px] ${mutedTextClass}`}>
              Point the camera at a ticket QR code to check the booking in.
            </p>
          </div>

          {events.length === 0 ? (
            <div
              className={`mt-6 mx-auto max-w-[500px] rounded-[16px] border p-7 text-center shadow-[0_10px_40px_rgba(0,0,0,0.06)] ${paperClass}`}
            >
              <p className={`text-sm ${mutedTextClass}`}>
                No published or assigned events are available for scanning under
                your account yet.
              </p>
              {dashboardHref && (
                <Link
                  href={dashboardHref}
                  className="inline-block mt-4 rounded-[10px] bg-[#f5b93c] hover:bg-[#e2a51f] text-[#14100c] text-sm font-semibold px-5 py-2.5 transition-colors"
                >
                  Back to Dashboard
                </Link>
              )}
            </div>
          ) : (
            <div className="mt-5 mx-auto max-w-[500px] space-y-4">
              {/* Compact Event Switcher + Live Checked-In Pill */}
              <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
                {events.length > 1 ? (
                  <div className="flex-1 min-w-0">
                    <label htmlFor="scanner-event" className="sr-only">
                      Event to scan
                    </label>
                    <select
                      id="scanner-event"
                      value={selectedEventId}
                      onChange={(e) => handleSwitchEvent(e.target.value)}
                      className="w-full rounded-[10px] border px-3 py-2 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-[#f5b93c]/60 bg-[#ffffff] border-[#e7e0d6] text-[#14100c]"
                    >
                      {events.map((ev) => (
                        <option key={ev.id} value={ev.id}>
                          {ev.title} —{" "}
                          {new Date(ev.startsAt).toLocaleDateString()}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <div
                    className={`flex-1 min-w-0 rounded-[10px] border px-3 py-2 text-sm font-semibold truncate ${paperClass}`}
                  >
                    {selectedEvent?.title}
                  </div>
                )}

                {summary && (
                  <div
                    className={`inline-flex items-center justify-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold flex-shrink-0 ${paperClass} ${softTextClass}`}
                  >
                    <span className="w-2 h-2 rounded-full bg-[#0f8000]" />
                    <span>
                      {summary.checkedInCount} / {summary.totalValidAndUsed}{" "}
                      checked in
                    </span>
                  </div>
                )}
              </div>

              {/* Centered Legacy v2 #reader Card */}
              <section
                aria-label="QR Code Scanner"
                className={`rounded-[16px] border shadow-[0_10px_40px_rgba(0,0,0,0.06)] overflow-hidden ${paperClass}`}
              >
                {/* Card Header (matches legacy #reader top bar) */}
                <div
                  className="flex items-center justify-between gap-3 px-5 py-3.5 border-b border-[#f0ebe2]"
                >
                  <h2 className="font-display text-[1.125rem] font-bold tracking-[-0.01em]">
                    Scan QrCode
                  </h2>
                  <span
                    className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-[0.04em] bg-[#faf7f2] border-[#e7e0d6] text-[#7a7068]"
                  >
                    {cameraStatus === "active" && !activeFeedback && (
                      <span className="w-1.5 h-1.5 rounded-full bg-[#0f8000] animate-pulse" />
                    )}
                    {statusBadgeLabel}
                  </span>
                </div>

                {/* Card Body */}
                <div className="p-5 sm:p-6">
                  {/* Live Video Viewport (kept mounted so ref attaches cleanly) */}
                  <div
                    className={
                      cameraStatus === "active"
                        ? "relative w-full aspect-square max-h-[340px] mx-auto rounded-[12px] overflow-hidden bg-[#14100c]"
                        : "hidden"
                    }
                  >
                    <video
                      ref={videoRef}
                      playsInline
                      muted
                      autoPlay
                      className="w-full h-full object-cover"
                    />
                    <canvas ref={canvasRef} className="hidden" />

                    {/* Classic 220px-240px targeting box overlay */}
                    <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                      <div className="relative w-52 h-52 sm:w-56 sm:h-56 rounded-[12px] shadow-[0_0_0_9999px_rgba(20,16,12,0.42)]">
                        <span className="absolute -top-0.5 -left-0.5 w-7 h-7 border-t-[3px] border-l-[3px] border-[#f5b93c] rounded-tl-[10px]" />
                        <span className="absolute -top-0.5 -right-0.5 w-7 h-7 border-t-[3px] border-r-[3px] border-[#f5b93c] rounded-tr-[10px]" />
                        <span className="absolute -bottom-0.5 -left-0.5 w-7 h-7 border-b-[3px] border-l-[3px] border-[#f5b93c] rounded-bl-[10px]" />
                        <span className="absolute -bottom-0.5 -right-0.5 w-7 h-7 border-b-[3px] border-r-[3px] border-[#f5b93c] rounded-br-[10px]" />
                        {!verifying && !activeFeedback && (
                          <span
                            className="absolute inset-x-3 h-[2px] bg-[#f5b93c]/85 rounded-full shadow-[0_0_10px_rgba(245,185,60,0.85)]"
                            style={{
                              animation:
                                "v2ScannerBeam 2.2s ease-in-out infinite",
                            }}
                          />
                        )}
                      </div>
                    </div>

                    {verifying && (
                      <div className="absolute inset-x-0 bottom-3 flex justify-center">
                        <span className="rounded-full bg-[#14100c]/85 text-[#f5b93c] px-3 py-1 text-xs font-semibold">
                          Verifying ticket...
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Idle / Request Camera Permission View (matches legacy v2 default state) */}
                  {cameraStatus !== "active" && (
                    <div className="py-6 flex flex-col items-center text-center">
                      {/* Minimalist QR viewfinder icon (clean SVG counterpart to scanner.gif) */}
                      <div
                        className={`w-16 h-16 mb-5 flex items-center justify-center ${
                          cameraStatus === "requesting" ? "animate-pulse" : ""
                        }`}
                        aria-hidden="true"
                      >
                        <svg
                          className="w-14 h-14 text-[#e5dfd5]"
                          viewBox="0 0 64 64"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="3.5"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <path d="M18 8H12a4 4 0 00-4 4v6" />
                          <path d="M46 8h6a4 4 0 014 4v6" />
                          <path d="M18 56H12a4 4 0 01-4-4v-6" />
                          <path d="M46 56h6a4 4 0 004-4v-6" />
                          <line
                            x1="14"
                            y1="32"
                            x2="50"
                            y2="32"
                            stroke="#f5b93c"
                            strokeWidth="2.5"
                            strokeOpacity="0.55"
                          />
                        </svg>
                      </div>

                      <button
                        type="button"
                        disabled={cameraStatus === "requesting"}
                        onClick={() => void startCamera()}
                        className="rounded-[10px] bg-[#f5b93c] hover:bg-[#e2a51f] active:scale-[0.99] disabled:opacity-60 text-[#14100c] font-semibold text-[15px] px-5 py-3 transition-all cursor-pointer"
                      >
                        {cameraStatus === "requesting"
                          ? "Requesting Camera..."
                          : hasGrantedCameraOnce
                          ? "Start Scanning"
                          : "Request Camera Permissions"}
                      </button>

                      {cameraMessage && (
                        <p className="mt-4 max-w-sm text-xs leading-relaxed text-[#c22e0a]">
                          {cameraMessage}
                        </p>
                      )}
                    </div>
                  )}

                  {/* Active Camera Controls (Camera Switcher + Stop Scanning) */}
                  {cameraStatus === "active" && (
                    <div className="mt-4 space-y-3">
                      {availableCameras.length > 1 && (
                        <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                          <label
                            htmlFor="camera-select"
                            className={`text-xs font-semibold flex-shrink-0 ${mutedTextClass}`}
                          >
                            Camera:
                          </label>
                          <select
                            id="camera-select"
                            value={selectedCameraId}
                            onChange={(e) => {
                              const nextId = e.target.value;
                              setSelectedCameraId(nextId);
                              void startCamera(nextId);
                            }}
                            className="flex-1 rounded-[10px] border px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#f5b93c]/60 bg-[#ffffff] border-[#e7e0d6] text-[#14100c]"
                          >
                            {availableCameras.map((cam) => (
                              <option key={cam.deviceId} value={cam.deviceId}>
                                {cam.label}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}

                      <div className="flex justify-center">
                        <button
                          type="button"
                          onClick={stopCamera}
                          className="rounded-[10px] border px-4 py-2 text-sm font-semibold transition-colors cursor-pointer border-[#e7e0d6] bg-[#faf7f2] text-[#4a423a] hover:text-[#14100c]"
                        >
                          Stop Scanning
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Inline Manual Ticket Code Form (toggled cleanly on demand) */}
                  {showManualInput && (
                    <form
                      onSubmit={handleManualSubmit}
                      className="mt-5 pt-5 border-t space-y-3 border-[#f0ebe2]"
                    >
                      <label
                        htmlFor="manual-ticket-number"
                        className={`block text-xs font-semibold ${softTextClass}`}
                      >
                        Ticket Number or Booking QR Code
                      </label>
                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          id="manual-ticket-number"
                          type="text"
                          required
                          autoFocus
                          value={manualTicketNumber}
                          onChange={(e) =>
                            setManualTicketNumber(e.target.value)
                          }
                          placeholder="e.g. JMB-TKT-2026-AB12CD34"
                          className="flex-1 rounded-[10px] border px-3 py-2.5 font-mono text-sm focus:outline-none focus:ring-2 focus:ring-[#f5b93c]/60 bg-[#ffffff] border-[#e7e0d6] text-[#14100c] placeholder:text-[#9b9188]"
                        />
                        <button
                          type="submit"
                          disabled={verifying || !manualTicketNumber.trim()}
                          className="rounded-[10px] bg-[#f5b93c] hover:bg-[#e2a51f] disabled:opacity-50 text-[#14100c] text-sm font-semibold px-4 py-2.5 transition-colors cursor-pointer flex-shrink-0"
                        >
                          {verifying ? "Checking..." : "Verify"}
                        </button>
                      </div>
                    </form>
                  )}

                  {/* Centered manual ticket entry link */}
                  <div
                    className="mt-5 pt-4 border-t flex items-center justify-center text-center text-sm border-[#f0ebe2]"
                  >
                    <button
                      type="button"
                      onClick={() => setShowManualInput((prev) => !prev)}
                      className={`font-semibold underline underline-offset-4 cursor-pointer ${softTextClass} hover:text-[#14100c]`}
                    >
                      {showManualInput
                        ? "Hide Manual Entry"
                        : "Enter Ticket Code"}
                    </button>
                  </div>
                </div>
              </section>

              {/* Compact Last-Scan Reminder Strip (shown after dismissing a modal) */}
              {lastOutcome && !activeFeedback && (
                <div
                  className={`rounded-[12px] border px-4 py-3 flex items-center justify-between gap-3 text-xs ${
                    lastOutcome.tone === "success"
                      ? "bg-[#f0fdf4] border-[#0f8000]/25 text-[#14532d]"
                      : lastOutcome.tone === "warning"
                      ? "bg-[#fef9ec] border-[#f5b93c]/50 text-[#7a5200]"
                      : "bg-[#fdecea] border-[#c22e0a]/25 text-[#c22e0a]"
                  }`}
                >
                  <div className="min-w-0 truncate">
                    <span className="font-bold">{lastOutcome.heading}</span>
                    {lastOutcome.attendeeName && (
                      <span> · {lastOutcome.attendeeName}</span>
                    )}
                    {lastOutcome.tierName && (
                      <span> ({lastOutcome.tierName})</span>
                    )}
                    {!lastOutcome.attendeeName && lastOutcome.ticketNumber && (
                      <span className="font-mono">
                        {" "}
                        · {lastOutcome.ticketNumber}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setLastOutcome(null)}
                    aria-label="Dismiss last scan notice"
                    className="font-bold opacity-70 hover:opacity-100 px-1 cursor-pointer flex-shrink-0"
                  >
                    ×
                  </button>
                </div>
              )}

              {/* Collapsible Recent Scans Drawer (starts collapsed to preserve clean v2 screen) */}
              <div className={`rounded-[14px] border overflow-hidden ${paperClass}`}>
                <button
                  type="button"
                  onClick={() => setShowRecentActivity((prev) => !prev)}
                  className="w-full px-4 py-3 flex items-center justify-between gap-3 text-left cursor-pointer"
                >
                  <div className="flex items-center gap-2">
                    <span className="font-display text-sm font-bold">
                      Recent Activity
                    </span>
                    <span
                      className="rounded-full px-2 py-0.5 text-[11px] font-semibold bg-[#faf7f2] text-[#7a7068]"
                    >
                      {recentScans.length}
                    </span>
                  </div>
                  <svg
                    className={`w-4 h-4 transition-transform ${mutedTextClass} ${
                      showRecentActivity ? "rotate-180" : ""
                    }`}
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <polyline points="6 9 12 15 18 9" />
                  </svg>
                </button>

                {showRecentActivity && (
                  <div
                    className="px-4 pb-4 pt-2 border-t space-y-2 border-[#f0ebe2]"
                  >
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() => void loadEventScans(selectedEventId)}
                        className="text-xs font-semibold text-[#8a5a00] hover:underline cursor-pointer"
                      >
                        Refresh
                      </button>
                    </div>

                    {recentScans.length === 0 ? (
                      <p className={`text-xs py-2 text-center ${mutedTextClass}`}>
                        No scans recorded for this event yet.
                      </p>
                    ) : (
                      <div
                        className="divide-y divide-[#f0ebe2]"
                      >
                        {recentScans.map((scan) => (
                          <div
                            key={scan.id}
                            className="py-2.5 flex items-center justify-between gap-2 text-xs"
                          >
                            <div className="min-w-0">
                              <div className="font-semibold truncate">
                                {scan.ticket.attendeeName ||
                                  scan.ticket.ticketNumber}
                              </div>
                              <div className={`truncate ${mutedTextClass}`}>
                                {scan.ticket.ticketType?.name || "Ticket"} ·{" "}
                                <span className="font-mono">
                                  {scan.ticket.ticketNumber}
                                </span>
                              </div>
                            </div>

                            <div className="flex items-center gap-2 flex-shrink-0">
                              <span
                                className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                                  scan.result === "SUCCESS"
                                    ? "bg-[#e7f4ed] text-[#0f8000]"
                                    : "bg-[#fdecea] text-[#c22e0a]"
                                }`}
                              >
                                {scan.result === "SUCCESS"
                                  ? "Verified"
                                  : scan.result.replace(/_/g, " ")}
                              </span>
                              <span className={mutedTextClass}>
                                {new Date(scan.scannedAt).toLocaleTimeString(
                                  [],
                                  { hour: "2-digit", minute: "2-digit" }
                                )}
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}
        </main>
      </QrAccessGate>

      <style>{`
        @keyframes v2ScannerBeam {
          0%, 100% { top: 14%; opacity: 0.55; }
          50% { top: 84%; opacity: 1; }
        }
      `}</style>

      <ScanFeedbackAnimation
        feedback={activeFeedback}
        onDismiss={dismissFeedbackOverlay}
        canSwitchToTicketEvent={canSwitchToTicketEvent}
        onSwitchEvent={handleSwitchEvent}
      />
    </div>
  );
}
