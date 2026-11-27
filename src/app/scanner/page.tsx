"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import jsQR from "jsqr";
import { AdminShell } from "@/components/admin/admin-shell";
import { OrganizerShell } from "@/components/organizer/organizer-shell";
import {
  ScanFeedbackAnimation,
  ScanFeedbackState,
  warmScanAudio,
} from "@/components/scanner/scan-feedback-animation";
import {
  HireGateRepEventOption,
  HireGateRepsModal,
} from "@/components/scanner/hire-gate-reps-modal";
import {
  DEFAULT_TABLE_PAGE_SIZE,
  paginateRows,
  TablePagination,
} from "@/components/ui/table-pagination";
import { signOutClient, useAuthSession } from "@/lib/auth/use-auth-session";
import { ThemePillSwitch, useTheme } from "@/components/theme/theme-provider";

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
  eventTitle?: string | null;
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
      eventTitle:
        typeof details?.eventTitle === "string" ? details.eventTitle : null,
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
  const [lockedEventId, setLockedEventId] = useState("");
  const [historyEventId, setHistoryEventId] = useState("");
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
  const qrWorkerRef = useRef<Worker | null>(null);
  const qrWorkerReadyRef = useRef<boolean>(false);
  const qrWorkerFailedRef = useRef<boolean>(false);
  const qrWorkerBusyRef = useRef<boolean>(false);
  const qrWorkerSeqRef = useRef<number>(0);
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
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchEnabled, setTorchEnabled] = useState(false);
  const [zoomRange, setZoomRange] = useState<{ min: number; max: number } | null>(
    null
  );
  const [zoomLevel, setZoomLevel] = useState<number>(1);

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

  // Collapsible recent scans drawer
  const [recentScans, setRecentScans] = useState<RecentScanItem[]>([]);
  const [recentScansPage, setRecentScansPage] = useState(1);
  const [showRecentActivity, setShowRecentActivity] = useState(false);

  // Organizer QR choice mode: "choose" (Hire Representative vs Scan by Myself) or "self" (active scanner)
  const [organizerScanMode, setOrganizerScanMode] = useState<"choose" | "self">(
    "choose"
  );
  const [hireModalOpen, setHireModalOpen] = useState(false);
  const [repUnitPriceNgn, setRepUnitPriceNgn] = useState(30_000);
  const [repEvents, setRepEvents] = useState<HireGateRepEventOption[]>([]);
  const [defaultRepPhone, setDefaultRepPhone] = useState("");
  const [repOrders, setRepOrders] = useState<
    Array<{
      id: string;
      orderReference: string;
      repCount: number;
      totalAmountNgn: number;
      status: string;
      event?: { id: string; title: string };
    }>
  >([]);
  const [repVerifyBanner, setRepVerifyBanner] = useState<{
    tone: "info" | "success" | "warning" | "error";
    title: string;
    message: string;
  } | null>(null);

  const loadOrganizerGateReps = useCallback(async () => {
    try {
      const res = await fetch("/api/organizer/gate-reps", {
        credentials: "include",
        cache: "no-store",
      });
      const json = await res.json();
      if (res.ok && json.success && json.data) {
        if (typeof json.data.unitPriceNgn === "number") {
          setRepUnitPriceNgn(json.data.unitPriceNgn);
        }
        setRepEvents(json.data.events || []);
        setRepOrders(json.data.orders || []);
        setDefaultRepPhone(json.data.defaultContactPhone || "");
      }
    } catch {
      // Non-fatal; default ₦30,000 pricing remains active
    }
  }, []);

  useEffect(() => {
    if (user?.role !== "ORGANIZER") return;
    void loadOrganizerGateReps();
  }, [user?.role, loadOrganizerGateReps]);

  useEffect(() => {
    if (user?.role !== "ORGANIZER" || typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const repRef = params.get("rep_ref");
    const shouldVerify = params.get("verify_rep") === "1";
    if (!repRef || !shouldVerify) return;

    let cancelled = false;
    setRepVerifyBanner({
      tone: "info",
      title: "Verifying your payment...",
      message: "Confirming your JMB Gate Representative booking with Paystack.",
    });

    fetch("/api/organizer/gate-reps/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ reference: repRef }),
    })
      .then((res) => res.json())
      .then((json) => {
        if (cancelled) return;
        if (json.success && json.data?.outcome === "PAID") {
          const ord = json.data.order;
          const repWord = ord?.repCount === 1 ? "representative" : "representatives";
          setRepVerifyBanner({
            tone: "success",
            title: `Booking Confirmed (${ord?.orderReference || repRef})`,
            message: `Payment of ₦${Math.round(
              ord?.totalAmountNgn || 0
            ).toLocaleString("en-NG")} received for ${ord?.repCount || 1} JMB gate ${repWord}${
              ord?.event?.title ? ` for "${ord.event.title}"` : ""
            }. JMB Admin has been notified and will assign your scanning staff.`,
          });
          void loadOrganizerGateReps();
        } else if (json.success && json.data?.outcome === "PENDING") {
          setRepVerifyBanner({
            tone: "warning",
            title: "Payment Pending",
            message:
              "Your Paystack payment is still being confirmed. Refresh in a moment or check Team & Gate Staff.",
          });
        } else {
          setRepVerifyBanner({
            tone: "error",
            title: "Payment Not Completed",
            message:
              json.data?.failureReason ||
              json.error?.message ||
              "We could not confirm your Paystack payment.",
          });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setRepVerifyBanner({
            tone: "error",
            title: "Verification Error",
            message:
              "Unable to verify payment right now. Check Team & Gate Staff shortly.",
          });
        }
      })
      .finally(() => {
        if (typeof window !== "undefined") {
          const cleanUrl = new URL(window.location.href);
          cleanUrl.searchParams.delete("rep_ref");
          cleanUrl.searchParams.delete("verify_rep");
          cleanUrl.searchParams.delete("trxref");
          cleanUrl.searchParams.delete("reference");
          window.history.replaceState({}, "", cleanUrl.pathname + cleanUrl.search);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [user?.role, loadOrganizerGateReps]);

  // Ensure live camera stream attaches cleanly if <video> mounts right after mode switch
  useEffect(() => {
    if (
      cameraStatus === "active" &&
      streamRef.current &&
      videoRef.current &&
      videoRef.current.srcObject !== streamRef.current
    ) {
      videoRef.current.srcObject = streamRef.current;
      void videoRef.current.play().catch(() => {});
    }
  }, [cameraStatus, organizerScanMode]);

  const dashboardHref = useMemo(() => {
    if (user?.role === "ADMIN" || user?.role === "SUPER_ADMIN") {
      return "/admin";
    }
    if (user?.role === "ORGANIZER") {
      return "/organizer/dashboard";
    }
    return null;
  }, [user?.role]);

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
          if (requestedEventId && list.some((e) => e.id === requestedEventId)) {
            setLockedEventId(requestedEventId);
          }
          const initialHistoryEvent = pickBestInitialEventId(
            list,
            requestedEventId
          );
          setHistoryEventId(initialHistoryEvent);
          void loadEventScans(initialHistoryEvent);
        }
      })
      .catch(() => {
        setUnauthorizedMessage(
          "Unable to connect to scanner service. Please refresh and try again."
        );
      })
      .finally(() => setLoadingEvents(false));
  }, [loadEventScans]);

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
    qrWorkerBusyRef.current = false;
    detectInFlightRef.current = false;
    setTorchSupported(false);
    setTorchEnabled(false);
    setZoomRange(null);
    setZoomLevel(1);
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
      setVerifying(true);
      try {
        const res = await fetch("/api/scanner/scan", {
          method: "POST",
          credentials: "include",
          cache: "no-store",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...(lockedEventId ? { eventId: lockedEventId } : {}),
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
            eventTitle: ticket?.eventTitle,
            bookingReference: ticket?.bookingReference,
            checkedInAt: ticket?.checkedInAt,
          });
          setManualTicketNumber("");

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

        if (showRecentActivity && historyEventId) {
          void loadEventScans(historyEventId);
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
    [
      historyEventId,
      loadEventScans,
      lockedEventId,
      presentScanOutcome,
      showRecentActivity,
    ]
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

  // Initialize off-main-thread C++ ZXing WebAssembly Worker (3x-5x faster & sharper on iOS/glare/blur)
  const handleDecodedPayloadRef = useRef<(raw: string) => void>(() => {});

  useEffect(() => {
    if (typeof window === "undefined" || typeof Worker === "undefined") {
      qrWorkerFailedRef.current = true;
      return;
    }

    let worker: Worker | null = null;
    try {
      worker = new Worker("/workers/qr-decoder-worker.js");
      qrWorkerRef.current = worker;

      worker.onmessage = (event: MessageEvent) => {
        const msg = event.data as {
          type?: string;
          text?: string | null;
          failed?: boolean;
        };
        if (!msg) return;
        if (msg.type === "ready") {
          qrWorkerReadyRef.current = true;
          qrWorkerFailedRef.current = false;
          return;
        }
        if (msg.type === "error") {
          qrWorkerFailedRef.current = true;
          qrWorkerReadyRef.current = false;
          qrWorkerBusyRef.current = false;
          return;
        }
        if (msg.type === "result") {
          qrWorkerBusyRef.current = false;
          if (msg.failed) {
            qrWorkerFailedRef.current = true;
            return;
          }
          if (msg.text && msg.text.trim()) {
            handleDecodedPayloadRef.current(msg.text);
          }
        }
      };

      worker.onerror = () => {
        qrWorkerFailedRef.current = true;
        qrWorkerReadyRef.current = false;
        qrWorkerBusyRef.current = false;
      };
    } catch {
      qrWorkerFailedRef.current = true;
    }

    return () => {
      if (worker) {
        worker.terminate();
      }
      qrWorkerRef.current = null;
      qrWorkerReadyRef.current = false;
      qrWorkerBusyRef.current = false;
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

  useEffect(() => {
    handleDecodedPayloadRef.current = handleDecodedPayload;
  }, [handleDecodedPayload]);

  const dispatchFrameToWorker = useCallback(
    (
      video: HTMLVideoElement,
      canvas: HTMLCanvasElement,
      tick: number
    ): boolean => {
      const worker = qrWorkerRef.current;
      if (!worker || !qrWorkerReadyRef.current || qrWorkerBusyRef.current) {
        return false;
      }

      const vw = video.videoWidth;
      const vh = video.videoHeight;
      const scanFullFrame = tick % 4 === 0;

      let sx = 0;
      let sy = 0;
      let sw = vw;
      let sh = vh;
      if (!scanFullFrame) {
        // Tight centered targeting-box crop for rapid lock-on
        const side = Math.round(Math.min(vw, vh) * 0.64);
        sx = Math.round((vw - side) / 2);
        sy = Math.round((vh - side) / 2);
        sw = side;
        sh = side;
      }

      const maxDim = scanFullFrame ? 640 : 560;
      const scale = Math.min(1, maxDim / Math.max(sw, sh));
      const targetW = Math.max(1, Math.round(sw * scale));
      const targetH = Math.max(1, Math.round(sh * scale));

      if (canvas.width !== targetW) canvas.width = targetW;
      if (canvas.height !== targetH) canvas.height = targetH;

      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) return false;

      ctx.drawImage(video, sx, sy, sw, sh, 0, 0, targetW, targetH);
      const imageData = ctx.getImageData(0, 0, targetW, targetH);
      const buffer = imageData.data.buffer;

      qrWorkerBusyRef.current = true;
      qrWorkerSeqRef.current += 1;
      try {
        worker.postMessage(
          {
            type: "decode",
            id: qrWorkerSeqRef.current,
            buffer,
            width: targetW,
            height: targetH,
            tryHarder: scanFullFrame || tick % 2 === 0,
          },
          [buffer]
        );
        return true;
      } catch {
        qrWorkerBusyRef.current = false;
        qrWorkerFailedRef.current = true;
        return false;
      }
    },
    []
  );

  const scanVideoFrame = useCallback(() => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || !streamRef.current) {
      return;
    }

    const now = performance.now();
    const detector = barcodeDetectorRef.current;
    const usingWasmWorker =
      Boolean(qrWorkerRef.current) &&
      qrWorkerReadyRef.current &&
      !qrWorkerFailedRef.current;
    const minIntervalMs = detector ? 24 : usingWasmWorker ? 20 : 45;

    if (
      now - lastFrameTimeRef.current >= minIntervalMs &&
      video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA &&
      video.videoWidth > 0 &&
      video.videoHeight > 0 &&
      !verifyingRef.current &&
      !activeFeedbackRef.current
    ) {
      lastFrameTimeRef.current = now;
      const tick = (frameCounterRef.current += 1);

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
              // Disable broken detector and fall back cleanly to ZXing WASM / jsQR
              barcodeDetectorRef.current = null;
            })
            .finally(() => {
              detectInFlightRef.current = false;
            });
        }
        // Assist every 5th tick with ZXing WASM worker for inverted / heavy-glare phone screens
        if (tick % 5 === 0 && usingWasmWorker) {
          dispatchFrameToWorker(video, canvas, tick);
        }
      } else if (usingWasmWorker) {
        // Primary iOS Safari / Firefox fast path: off-main-thread C++ ZXing WebAssembly
        dispatchFrameToWorker(video, canvas, tick);
      } else {
        // Final graceful fallback (only while WASM boots or if WASM is unsupported): cropped jsQR
        const vw = video.videoWidth;
        const vh = video.videoHeight;
        const scanFullFrame = tick % 5 === 0;

        let sx = 0;
        let sy = 0;
        let sw = vw;
        let sh = vh;
        if (!scanFullFrame) {
          const side = Math.round(Math.min(vw, vh) * 0.64);
          sx = Math.round((vw - side) / 2);
          sy = Math.round((vh - side) / 2);
          sw = side;
          sh = side;
        }

        const maxDim = 640;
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
  }, [dispatchFrameToWorker, handleDecodedPayload]);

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
              width: { ideal: 1920 },
              height: { ideal: 1080 },
              frameRate: { ideal: 30 },
            }
          : {
              facingMode: { ideal: "environment" },
              width: { ideal: 1920 },
              height: { ideal: 1080 },
              frameRate: { ideal: 30 },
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

        // Best-effort continuous autofocus, exposure & hardware zoom/torch discovery
        const videoTrack = stream.getVideoTracks()[0];
        if (videoTrack) {
          const caps =
            typeof videoTrack.getCapabilities === "function"
              ? (videoTrack.getCapabilities() as MediaTrackCapabilities & {
                  torch?: boolean;
                  zoom?: { min?: number; max?: number; step?: number };
                  focusMode?: string[];
                  exposureMode?: string[];
                })
              : null;

          const advancedConstraints: MediaTrackConstraintSet[] = [];
          if (!caps || caps.focusMode?.includes("continuous")) {
            advancedConstraints.push({
              focusMode: "continuous",
            } as MediaTrackConstraintSet);
          }
          if (caps?.exposureMode?.includes("continuous")) {
            advancedConstraints.push({
              exposureMode: "continuous",
            } as MediaTrackConstraintSet);
          }

          if (
            advancedConstraints.length > 0 &&
            typeof videoTrack.applyConstraints === "function"
          ) {
            void videoTrack
              .applyConstraints({ advanced: advancedConstraints })
              .catch(() => {});
          }

          setTorchSupported(Boolean(caps?.torch));
          setTorchEnabled(false);

          if (
            caps?.zoom &&
            typeof caps.zoom.min === "number" &&
            typeof caps.zoom.max === "number" &&
            caps.zoom.max >= 1.5
          ) {
            setZoomRange({ min: caps.zoom.min, max: caps.zoom.max });
            const initialZoom = Math.min(
              caps.zoom.max,
              Math.max(caps.zoom.min, 1)
            );
            setZoomLevel(initialZoom);
          } else {
            setZoomRange(null);
            setZoomLevel(1);
          }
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

  const handleToggleTorch = useCallback(async () => {
    const videoTrack = streamRef.current?.getVideoTracks()[0];
    if (!videoTrack || typeof videoTrack.applyConstraints !== "function") {
      return;
    }
    const next = !torchEnabled;
    try {
      await videoTrack.applyConstraints({
        advanced: [{ torch: next } as MediaTrackConstraintSet],
      });
      setTorchEnabled(next);
    } catch {
      setTorchSupported(false);
    }
  }, [torchEnabled]);

  const handleSelectZoom = useCallback(
    async (targetZoom: number) => {
      const videoTrack = streamRef.current?.getVideoTracks()[0];
      if (
        !videoTrack ||
        !zoomRange ||
        typeof videoTrack.applyConstraints !== "function"
      ) {
        return;
      }
      const clamped = Math.min(
        zoomRange.max,
        Math.max(zoomRange.min, targetZoom)
      );
      try {
        await videoTrack.applyConstraints({
          advanced: [{ zoom: clamped } as MediaTrackConstraintSet],
        });
        setZoomLevel(clamped);
      } catch {
        // Ignore unsupported runtime zoom adjustments
      }
    },
    [zoomRange]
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

  const { isDark } = useTheme();
  const surfaceClass = "bg-paper-alt text-ink";
  const paperClass = "bg-paper border-line";
  const mutedTextClass = "text-ink-muted";
  const softTextClass = "text-ink-soft";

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
            src={isDark ? "/brand/logo.png" : "/brand/logo-dark.png"}
            alt="JMBTicket"
            width={120}
            height={28}
            className="h-[26px] w-auto"
            priority
          />
        </Link>

        <div className="flex items-center gap-2.5">
          <ThemePillSwitch variant="dashboard" />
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
                  navMenuOpen || isDark ? "bg-white" : "bg-ink"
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

  const isSuperAdminUser = user?.role === "SUPER_ADMIN";
  const useOrganizerShell =
    user?.role === "ORGANIZER" || user?.role === "ADMIN";

  if (loadingEvents) {
    const spinner = (
      <div className="flex items-center justify-center py-20">
        <div className="w-8 h-8 border-2 border-[#f5b93c] border-t-transparent rounded-full animate-spin" />
      </div>
    );
    if (isSuperAdminUser) {
      return (
        <AdminShell
          title="Verify your bookings"
          description="Point the camera at a ticket QR code to check the booking in."
        >
          {spinner}
        </AdminShell>
      );
    }
    if (useOrganizerShell) {
      return (
        <OrganizerShell
          title="Verify your bookings"
          description="Point the camera at a ticket QR code to check the booking in."
        >
          {spinner}
        </OrganizerShell>
      );
    }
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

  const scannerBody = (
    <>
      {events.length === 0 ? (
        <div
          className={`mx-auto max-w-[500px] rounded-[16px] border p-7 text-center shadow-[0_10px_40px_rgba(0,0,0,0.06)] ${paperClass}`}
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
        <div className="mx-auto max-w-[500px] space-y-4">
              {/* Centered Legacy v2 #reader Card */}
              <section
                aria-label="QR Code Scanner"
                className={`rounded-[16px] border shadow-[0_10px_40px_rgba(0,0,0,0.06)] overflow-hidden ${paperClass}`}
              >
                {/* Card Header (matches legacy #reader top bar) */}
                <div
                  className="px-5 py-3.5 border-b border-line"
                >
                  <h2 className="font-display text-[1.125rem] font-bold tracking-[-0.01em] text-ink">
                    Scan QrCode
                  </h2>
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
                      <div className="absolute inset-x-0 top-3 flex justify-center">
                        <span className="rounded-full bg-[#14100c]/85 text-[#f5b93c] px-3 py-1 text-xs font-semibold shadow-md">
                          Verifying ticket...
                        </span>
                      </div>
                    )}

                    {/* Floating Hardware Zoom & Flashlight Controls (auto-shown when camera supports them) */}
                    {(zoomRange || torchSupported) && (
                      <div className="absolute inset-x-3 bottom-3 flex items-center justify-between gap-2 z-10">
                        {zoomRange ? (
                          <div
                            role="group"
                            aria-label="Camera zoom"
                            className="inline-flex items-center gap-0.5 p-0.5 rounded-full bg-black/60 backdrop-blur-md border border-white/15"
                          >
                            {[1, 1.5, 2]
                              .filter((preset) => preset <= zoomRange.max + 0.05)
                              .map((preset) => {
                                const clamped = Math.min(
                                  zoomRange.max,
                                  Math.max(zoomRange.min, preset)
                                );
                                const isActive =
                                  Math.abs(zoomLevel - clamped) < 0.2;
                                return (
                                  <button
                                    key={preset}
                                    type="button"
                                    onClick={() => void handleSelectZoom(preset)}
                                    className={`px-2.5 py-1 rounded-full text-[11px] font-bold transition-colors cursor-pointer ${
                                      isActive
                                        ? "bg-[#f5b93c] text-[#09090b]"
                                        : "text-white/85 hover:text-white"
                                    }`}
                                  >
                                    {preset}×
                                  </button>
                                );
                              })}
                          </div>
                        ) : (
                          <span />
                        )}

                        {torchSupported && (
                          <button
                            type="button"
                            onClick={() => void handleToggleTorch()}
                            aria-pressed={torchEnabled}
                            aria-label={
                              torchEnabled
                                ? "Turn off flashlight"
                                : "Turn on flashlight"
                            }
                            title={
                              torchEnabled
                                ? "Turn off flashlight"
                                : "Turn on flashlight"
                            }
                            className={`h-8 px-3 rounded-full inline-flex items-center gap-1.5 text-[11px] font-bold backdrop-blur-md border transition-colors cursor-pointer ${
                              torchEnabled
                                ? "bg-[#f5b93c] text-[#09090b] border-[#f5b93c]"
                                : "bg-black/60 text-white border-white/15 hover:bg-black/75"
                            }`}
                          >
                            <svg
                              className="w-3.5 h-3.5"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2.2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              aria-hidden="true"
                            >
                              <path d="M13 2L3 14h7l-1 8 10-12h-7l1-8z" />
                            </svg>
                            <span>{torchEnabled ? "Flash On" : "Flash"}</span>
                          </button>
                        )}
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
                            className="flex-1 rounded-[10px] border px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#f5b93c]/60 bg-paper border-line text-ink"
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
                          className="rounded-[10px] border px-4 py-2 text-sm font-semibold transition-colors cursor-pointer border-line bg-paper-alt text-ink-soft hover:text-ink"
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
                      className="mt-5 pt-5 border-t space-y-3 border-line"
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
                          className="flex-1 rounded-[10px] border px-3 py-2.5 font-mono text-sm focus:outline-none focus:ring-2 focus:ring-[#f5b93c]/60 bg-paper border-line text-ink placeholder:text-ink-faint"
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
                    className="mt-5 pt-4 border-t flex items-center justify-center text-center text-sm border-line"
                  >
                    <button
                      type="button"
                      onClick={() => setShowManualInput((prev) => !prev)}
                      className={`font-semibold underline underline-offset-4 cursor-pointer ${softTextClass} hover:text-ink`}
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
                      ? "bg-positive-soft border-positive/30 text-positive"
                      : lastOutcome.tone === "warning"
                      ? "bg-amber-tint border-amber/50 text-accent"
                      : "bg-critical-soft border-critical/30 text-critical"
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
                    <span className="font-display text-sm font-bold text-ink">
                      Recent Activity
                    </span>
                    <span
                      className="rounded-full px-2 py-0.5 text-[11px] font-semibold bg-paper-alt text-ink-muted"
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
                    className="px-4 pb-4 pt-2 border-t space-y-2 border-line"
                  >
                    {historyEventId && (
                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={() => void loadEventScans(historyEventId)}
                          className="text-xs font-semibold text-accent hover:underline cursor-pointer"
                        >
                          Refresh
                        </button>
                      </div>
                    )}

                    {recentScans.length === 0 ? (
                      <p className={`text-xs py-2 text-center ${mutedTextClass}`}>
                        No scans recorded for this event yet.
                      </p>
                    ) : (
                      (() => {
                        const pagedScans = paginateRows(
                          recentScans,
                          recentScansPage,
                          DEFAULT_TABLE_PAGE_SIZE
                        );
                        return (
                          <>
                            <div className="divide-y divide-line">
                              {pagedScans.items.map((scan) => (
                                <div
                                  key={scan.id}
                                  className="py-2.5 flex items-center justify-between gap-2 text-xs"
                                >
                                  <div className="min-w-0">
                                    <div className="font-semibold text-ink truncate">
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
                                          ? "bg-positive-soft text-positive"
                                          : "bg-critical-soft text-critical"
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
                            <TablePagination
                              page={pagedScans.page}
                              totalPages={pagedScans.totalPages}
                              total={pagedScans.total}
                              pageSize={pagedScans.pageSize}
                              onPageChange={setRecentScansPage}
                              itemLabel="scans"
                              variant="inline"
                            />
                          </>
                        );
                      })()
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

      <style>{`
        @keyframes v2ScannerBeam {
          0%, 100% { top: 14%; opacity: 0.55; }
          50% { top: 84%; opacity: 1; }
        }
      `}</style>

      <ScanFeedbackAnimation
        feedback={activeFeedback}
        onDismiss={dismissFeedbackOverlay}
      />
    </>
  );

  if (isSuperAdminUser) {
    return (
      <AdminShell
        title="Verify your bookings"
        description="Point the camera at a ticket QR code to check the booking in."
      >
        <div className="pt-2 pb-8">{scannerBody}</div>
      </AdminShell>
    );
  }

  if (useOrganizerShell) {
    const isOrganizerRole = user?.role === "ORGANIZER";
    const formattedRepPrice = `₦${Math.round(repUnitPriceNgn).toLocaleString(
      "en-NG"
    )}`;
    const activePaidOrders = repOrders.filter((o) =>
      ["PAID", "ASSIGNED", "COMPLETED"].includes(o.status)
    );
    const totalPaidReps = activePaidOrders.reduce(
      (sum, o) => sum + o.repCount,
      0
    );
    const modalEvents: HireGateRepEventOption[] =
      repEvents.length > 0
        ? repEvents
        : events.map((ev) => ({
            id: ev.id,
            title: ev.title,
            startsAt: ev.startsAt,
            venue: ev.venue,
            city: ev.city,
            status: ev.status,
          }));

    const handleChooseSelfScan = () => {
      setOrganizerScanMode("self");
      if (events.length > 0 && cameraStatus !== "active") {
        void startCamera();
      }
    };

    return (
      <OrganizerShell
        title={
          isOrganizerRole && organizerScanMode === "choose"
            ? "QR Ticket Check-In"
            : "Verify your bookings"
        }
        description={
          isOrganizerRole && organizerScanMode === "choose"
            ? "Choose whether to hire JMB gate representatives or scan tickets yourself."
            : "Point the camera at a ticket QR code to check the booking in."
        }
      >
        <div className="pt-2 pb-8 space-y-5">
          {repVerifyBanner && (
            <div
              className={`mx-auto max-w-3xl rounded-xl border px-4 py-3.5 text-sm flex items-start justify-between gap-3 ${
                repVerifyBanner.tone === "success"
                  ? "bg-positive-soft border-positive/35 text-positive"
                  : repVerifyBanner.tone === "warning"
                  ? "bg-amber-tint border-amber/40 text-accent"
                  : repVerifyBanner.tone === "error"
                  ? "bg-critical-soft border-critical/35 text-critical"
                  : "bg-paper-alt border-line text-ink"
              }`}
            >
              <div className="space-y-0.5">
                <p className="font-bold">{repVerifyBanner.title}</p>
                <p className="text-xs opacity-90">{repVerifyBanner.message}</p>
              </div>
              <button
                type="button"
                onClick={() => setRepVerifyBanner(null)}
                aria-label="Dismiss payment notice"
                className="font-bold opacity-70 hover:opacity-100 px-1 cursor-pointer shrink-0"
              >
                ×
              </button>
            </div>
          )}

          {isOrganizerRole && organizerScanMode === "choose" ? (
            <div className="mx-auto max-w-3xl space-y-5">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                {/* Option 1: Hire JMB Representatives */}
                <div className="rounded-2xl border-2 border-[#f5b93c]/70 bg-paper p-6 shadow-[0_10px_40px_rgba(0,0,0,0.06)] flex flex-col justify-between gap-6">
                  <div className="space-y-4">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-bold uppercase tracking-wider bg-[#f5b93c]/20 text-accent">
                        Multiple Scan Staff
                      </span>
                      <span className="font-display text-sm font-bold text-ink">
                        {formattedRepPrice} / rep
                      </span>
                    </div>

                    <div>
                      <h2 className="font-display text-xl font-bold text-ink">
                        Hire Representative
                      </h2>
                      <p className="mt-1.5 text-sm text-ink-muted leading-relaxed">
                        Hire trained JMB gate representatives to scan tickets
                        across multiple devices at your event entrance.
                      </p>
                    </div>

                    <ul className="space-y-2 text-xs text-ink-soft">
                      <li className="flex items-start gap-2">
                        <span className="text-positive font-bold mt-0.5">✓</span>
                        <span>
                          <strong>Multiple scanner staff</strong> — book 1, 2,
                          3, or more reps for faster entry lanes.
                        </span>
                      </li>
                      <li className="flex items-start gap-2">
                        <span className="text-positive font-bold mt-0.5">✓</span>
                        <span>
                          <strong>Fixed transparent pricing</strong> —{" "}
                          {formattedRepPrice} per representative, requested
                          directly on WhatsApp.
                        </span>
                      </li>
                      <li className="flex items-start gap-2">
                        <span className="text-positive font-bold mt-0.5">✓</span>
                        <span>
                          <strong>Assigned by JMB Admin</strong> — dedicated
                          scanner accounts provisioned for your event.
                        </span>
                      </li>
                    </ul>
                  </div>

                  <button
                    type="button"
                    onClick={() => setHireModalOpen(true)}
                    className="w-full rounded-[12px] bg-[#f5b93c] hover:bg-[#e2a51f] active:scale-[0.99] text-[#14100c] font-bold text-sm px-5 py-3.5 transition-all cursor-pointer shadow-xs"
                  >
                    Hire Representative ({formattedRepPrice} / rep)
                  </button>
                </div>

                {/* Option 2: Scan by Myself */}
                <div className="rounded-2xl border border-line bg-paper p-6 shadow-[0_10px_40px_rgba(0,0,0,0.06)] flex flex-col justify-between gap-6">
                  <div className="space-y-4">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-bold uppercase tracking-wider bg-paper-alt text-ink-muted border border-line">
                        Organizer Account Only
                      </span>
                      <span className="font-display text-sm font-bold text-positive">
                        Free
                      </span>
                    </div>

                    <div>
                      <h2 className="font-display text-xl font-bold text-ink">
                        Scan by Myself
                      </h2>
                      <p className="mt-1.5 text-sm text-ink-muted leading-relaxed">
                        Open the QR ticket scanner immediately and verify
                        tickets yourself using your organizer account.
                      </p>
                    </div>

                    <ul className="space-y-2 text-xs text-ink-soft">
                      <li className="flex items-start gap-2">
                        <span className="text-positive font-bold mt-0.5">✓</span>
                        <span>
                          <strong>Opens QR scanner right away</strong> on this
                          device at no cost.
                        </span>
                      </li>
                      <li className="flex items-start gap-2">
                        <span className="text-ink-muted font-bold mt-0.5">•</span>
                        <span>
                          <strong>Single organizer login only</strong> — scan
                          only with your own organizer account.
                        </span>
                      </li>
                      <li className="flex items-start gap-2">
                        <span className="text-critical font-bold mt-0.5">✕</span>
                        <span>
                          <strong>No scanner staff accounts</strong> — extra
                          gate staff require hiring representatives.
                        </span>
                      </li>
                    </ul>
                  </div>

                  <button
                    type="button"
                    onClick={handleChooseSelfScan}
                    className="w-full rounded-[12px] border-2 border-ink bg-ink hover:opacity-90 active:scale-[0.99] text-paper font-bold text-sm px-5 py-3.5 transition-all cursor-pointer"
                  >
                    Scan by Myself
                  </button>
                </div>
              </div>

              {activePaidOrders.length > 0 && (
                <div className="rounded-xl border border-line bg-paper px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-ink-soft">
                    You have{" "}
                    <strong className="text-ink">
                      {activePaidOrders.length} paid{" "}
                      {activePaidOrders.length === 1 ? "booking" : "bookings"} (
                      {totalPaidReps} {totalPaidReps === 1 ? "rep" : "reps"})
                    </strong>{" "}
                    for JMB gate representatives.
                  </span>
                  <Link
                    href="/organizer/staff"
                    className="font-semibold text-accent hover:underline"
                  >
                    View Bookings & Assigned Staff →
                  </Link>
                </div>
              )}
            </div>
          ) : (
            <>
              {isOrganizerRole && (
                <div className="mx-auto max-w-[500px] rounded-xl border border-line bg-paper px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <button
                      type="button"
                      onClick={() => {
                        stopCamera();
                        setOrganizerScanMode("choose");
                      }}
                      className="font-semibold text-ink-soft hover:text-ink underline underline-offset-2 cursor-pointer shrink-0"
                    >
                      ← Back
                    </button>
                    <span className="text-ink-muted truncate">
                      Self-scan (organizer account only)
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setHireModalOpen(true)}
                    className="font-bold text-accent hover:underline cursor-pointer shrink-0"
                  >
                    Hire Staff ({formattedRepPrice}/rep)
                  </button>
                </div>
              )}
              {scannerBody}
            </>
          )}
        </div>

        {isOrganizerRole && (
          <HireGateRepsModal
            open={hireModalOpen}
            onClose={() => setHireModalOpen(false)}
            events={modalEvents}
            unitPriceNgn={repUnitPriceNgn}
            defaultEventId={lockedEventId}
            defaultContactPhone={defaultRepPhone}
            returnPath="/scanner"
          />
        )}
      </OrganizerShell>
    );
  }

  return (
    <div className={`min-h-screen flex flex-col ${surfaceClass}`}>
      {renderTopBar()}
      <main className="flex-1 w-full max-w-[34rem] mx-auto px-5 pt-6 pb-12">
        <div className="text-center mb-6">
          <h1 className="font-display text-[1.5rem] font-bold tracking-[-0.02em] leading-snug">
            Verify your bookings
          </h1>
          <p className={`mt-1 text-[15px] ${mutedTextClass}`}>
            Point the camera at a ticket QR code to check the booking in.
          </p>
        </div>
        {scannerBody}
      </main>
    </div>
  );
}
