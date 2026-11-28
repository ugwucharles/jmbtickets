"use client";

import { useEffect, useRef, useState } from "react";

export type ToastTone = "success" | "error" | "info";

interface ToastItem {
  id: number;
  tone: ToastTone;
  message: string;
}

type ToastListener = (toast: Omit<ToastItem, "id">) => void;

const listeners = new Set<ToastListener>();

function emitToast(tone: ToastTone, message: string) {
  const clean = message.trim();
  if (!clean) return;
  for (const listener of listeners) {
    listener({ tone, message: clean });
  }
}

export const toast = {
  success: (message: string) => emitToast("success", message),
  error: (message: string) => emitToast("error", message),
  info: (message: string) => emitToast("info", message),
};

function extractAlertMessage(el: HTMLElement): string {
  const clone = el.cloneNode(true) as HTMLElement;
  clone.querySelectorAll("button").forEach((btn) => btn.remove());
  return (clone.textContent || "").replace(/\s+/g, " ").trim();
}

function detectToneFromElement(el: HTMLElement): ToastTone | null {
  if (
    el.tagName === "BUTTON" ||
    el.tagName === "A" ||
    el.tagName === "INPUT" ||
    el.tagName === "SELECT" ||
    el.tagName === "TEXTAREA" ||
    el.tagName === "LABEL"
  ) {
    return null;
  }

  if (el.closest("[data-toast-root='true']") || el.closest("[data-no-toast='true']")) {
    return null;
  }

  const cls = typeof el.className === "string" ? el.className : "";
  const tokens = cls ? cls.split(/\s+/) : [];

  // Skip large static summary cards or table/list rows
  if (tokens.includes("card-v2") || tokens.includes("border-t")) {
    return null;
  }

  const isSuccess =
    tokens.includes("bg-positive/10") &&
    tokens.some((t) => t.startsWith("border-positive"));
  const isError =
    (tokens.includes("bg-critical/10") &&
      tokens.some((t) => t.startsWith("border-critical"))) ||
    el.getAttribute("role") === "alert";

  if (!isSuccess && !isError) return null;
  return isSuccess ? "success" : "error";
}

export function ToastProvider() {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const nextIdRef = useRef(1);
  const recentRef = useRef<Map<string, number>>(new Map());
  const timeoutsRef = useRef<Map<number, ReturnType<typeof setTimeout>>>(new Map());

  const pushToast = (tone: ToastTone, message: string) => {
    const clean = message.trim();
    if (!clean || clean.length < 3 || clean.length > 260) return;

    const now = Date.now();
    const dedupeKey = `${tone}:${clean}`;
    const lastShown = recentRef.current.get(dedupeKey);
    if (lastShown && now - lastShown < 2500) return;

    recentRef.current.set(dedupeKey, now);
    for (const [key, ts] of recentRef.current.entries()) {
      if (now - ts > 10000) recentRef.current.delete(key);
    }

    const id = nextIdRef.current++;
    setToasts((prev) => [...prev.slice(-3), { id, tone, message: clean }]);

    const timer = setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
      timeoutsRef.current.delete(id);
    }, 4500);
    timeoutsRef.current.set(id, timer);
  };

  const dismissToast = (id: number) => {
    const timer = timeoutsRef.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timeoutsRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((t) => t.id !== id));
  };

  useEffect(() => {
    const listener: ToastListener = ({ tone, message }) => {
      pushToast(tone, message);
    };
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);

  // Automatically surface inline feedback/error alerts as floating toasts
  useEffect(() => {
    if (typeof document === "undefined") return;

    const inspectNode = (node: Node) => {
      if (!(node instanceof HTMLElement)) return;

      const candidates: HTMLElement[] = [node];
      node
        .querySelectorAll<HTMLElement>('[role="alert"], [class*="bg-positive/10"], [class*="bg-critical/10"]')
        .forEach((child) => candidates.push(child));

      for (const el of candidates) {
        const tone = detectToneFromElement(el);
        if (!tone) continue;
        const text = extractAlertMessage(el);
        if (text) {
          pushToast(tone, text);
        }
      }
    };

    let armed = false;
    const armTimer = setTimeout(() => {
      armed = true;
    }, 500);

    const observer = new MutationObserver((mutations) => {
      if (!armed) return;
      for (const mutation of mutations) {
        if (mutation.type === "childList") {
          mutation.addedNodes.forEach((n) => inspectNode(n));
        } else if (mutation.type === "characterData" && mutation.target.parentElement) {
          const parentAlert = mutation.target.parentElement.closest<HTMLElement>(
            '[role="alert"], [class*="bg-positive/10"], [class*="bg-critical/10"]'
          );
          if (parentAlert) inspectNode(parentAlert);
        }
      }
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
    });

    return () => {
      clearTimeout(armTimer);
      observer.disconnect();
      for (const timer of timeoutsRef.current.values()) {
        clearTimeout(timer);
      }
      timeoutsRef.current.clear();
    };
  }, []);

  if (toasts.length === 0) return null;

  return (
    <div
      data-toast-root="true"
      aria-live="polite"
      className="fixed top-4 right-4 z-[9999] flex flex-col gap-2.5 w-[calc(100%-2rem)] max-w-sm pointer-events-none"
    >
      {toasts.map((item) => {
        const toneClasses =
          item.tone === "success"
            ? "border-positive/40 bg-paper text-ink"
            : item.tone === "error"
            ? "border-critical/40 bg-paper text-ink"
            : "border-amber/50 bg-paper text-ink";

        const badgeClasses =
          item.tone === "success"
            ? "bg-positive/15 text-positive"
            : item.tone === "error"
            ? "bg-critical/15 text-critical"
            : "bg-amber/20 text-ink";

        return (
          <div
            key={item.id}
            role="status"
            className={`pointer-events-auto rounded-xl border shadow-xl px-4 py-3.5 flex items-start gap-3 transition-all duration-200 ${toneClasses}`}
          >
            <span
              className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 mt-0.5 ${badgeClasses}`}
              aria-hidden="true"
            >
              {item.tone === "success" ? (
                <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round">
                  <path d="M20 6L9 17l-5-5" />
                </svg>
              ) : item.tone === "error" ? (
                <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="9" />
                  <path d="M12 8v5m0 3h.01" />
                </svg>
              ) : (
                <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="9" />
                  <path d="M12 11v5m0-8h.01" />
                </svg>
              )}
            </span>

            <p className="text-xs sm:text-sm font-medium leading-snug flex-1 text-ink">
              {item.message}
            </p>

            <button
              type="button"
              onClick={() => dismissToast(item.id)}
              aria-label="Dismiss notification"
              className="text-ink-muted hover:text-ink transition-colors p-0.5 cursor-pointer shrink-0"
            >
              <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round">
                <path d="M18 6L6 18M6 6l12 12" />
              </svg>
            </button>
          </div>
        );
      })}
    </div>
  );
}
