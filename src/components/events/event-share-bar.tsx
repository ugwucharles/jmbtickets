"use client";

import { useEffect, useRef, useState } from "react";
import { formatEventDate } from "@/lib/format";

interface EventShareBarProps {
  title: string;
  slug: string;
  startsAt: string;
  location?: string | null;
}

const PRODUCTION_ORIGIN = "https://www.jmbticket.com";

async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to legacy execCommand fallback
    }
  }

  if (typeof document === "undefined") return false;
  try {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export function EventShareBar({
  title,
  slug,
  startsAt,
  location,
}: EventShareBarProps) {
  const [origin, setOrigin] = useState(PRODUCTION_ORIGIN);
  const [copied, setCopied] = useState(false);
  const [hint, setHint] = useState<string | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (typeof window !== "undefined" && window.location?.origin) {
      setOrigin(window.location.origin);
    }
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const shareUrl = `${origin}/events/${encodeURIComponent(slug)}`;
  const dateLabel = formatEventDate(startsAt, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
  const shareText = `${title} · ${dateLabel}${
    location ? ` · ${location}` : ""
  }\nGet tickets on JMBTicket:`;

  const whatsappHref = `https://wa.me/?text=${encodeURIComponent(
    `${shareText}\n${shareUrl}`
  )}`;
  const snapchatHref = `https://www.snapchat.com/scan?attachmentUrl=${encodeURIComponent(
    shareUrl
  )}`;

  const showTransientHint = (message: string, markCopied = false) => {
    if (timerRef.current) clearTimeout(timerRef.current);
    setHint(message);
    setCopied(markCopied);
    timerRef.current = setTimeout(() => {
      setHint(null);
      setCopied(false);
    }, 2800);
  };

  const handleCopyLink = async () => {
    const ok = await copyTextToClipboard(shareUrl);
    showTransientHint(
      ok ? "Event link copied to clipboard" : "Copy link from address bar",
      ok
    );
  };

  const handleSnapchatClick = () => {
    void copyTextToClipboard(shareUrl).then((ok) => {
      if (ok) {
        showTransientHint("Link copied — ready to attach on Snapchat");
      }
    });
  };

  const handleInstagramShare = async () => {
    const ok = await copyTextToClipboard(shareUrl);
    showTransientHint(
      ok
        ? "Link copied — paste in IG Story or DM"
        : "Open Instagram to share this event"
    );
    window.open("https://www.instagram.com/", "_blank", "noopener,noreferrer");
  };

  return (
    <div className="flex flex-col items-start sm:items-end gap-1.5">
      <div className="flex items-center gap-2.5 flex-wrap">
        <span className="text-[11px] font-bold uppercase tracking-[0.12em] text-ink-muted">
          Share
        </span>

        <div
          className="inline-flex items-center gap-1 p-1 rounded-full bg-paper-alt border border-line shadow-xs"
          role="group"
          aria-label="Share this event"
        >
          {/* WhatsApp */}
          <a
            href={whatsappHref}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Share on WhatsApp"
            title="Share on WhatsApp"
            className="w-8 h-8 rounded-full inline-flex items-center justify-center text-ink-soft hover:bg-[#25D366]/15 hover:text-[#128C7E] hover:scale-105 active:scale-95 transition-all duration-150"
          >
            <svg
              className="w-[17px] h-[17px]"
              viewBox="0 0 24 24"
              fill="currentColor"
              aria-hidden="true"
            >
              <path d="M12.03 2C6.51 2 2.02 6.48 2.02 12c0 1.77.46 3.49 1.34 5.01L2 22l5.13-1.34A9.96 9.96 0 0012.03 22C17.55 22 22 17.52 22 12S17.55 2 12.03 2zm5.82 14.13c-.24.68-1.41 1.3-1.96 1.38-.51.08-1.15.11-1.86-.12-.43-.14-.98-.32-1.69-.63-2.97-1.28-4.91-4.29-5.06-4.49-.15-.2-1.21-1.61-1.21-3.07 0-1.46.76-2.18 1.03-2.48.27-.3.59-.37.79-.37.2 0 .4 0 .57.01.18.01.43-.07.67.51.25.59.84 2.05.91 2.2.07.15.12.32.02.52-.1.2-.15.32-.3.5-.15.17-.31.39-.44.52-.15.15-.3.31-.13.61.17.3.77 1.27 1.65 2.06 1.14 1.01 2.09 1.33 2.39 1.48.3.15.47.12.64-.08.18-.2.74-.86.94-1.16.2-.3.4-.25.67-.15.27.1 1.73.82 2.03.97.3.15.49.22.57.35.07.12.07.72-.17 1.4z" />
            </svg>
          </a>

          {/* Snapchat */}
          <a
            href={snapchatHref}
            target="_blank"
            rel="noopener noreferrer"
            onClick={handleSnapchatClick}
            aria-label="Share on Snapchat"
            title="Share on Snapchat"
            className="w-8 h-8 rounded-full inline-flex items-center justify-center text-ink-soft hover:bg-[#FFFC00] hover:text-[#09090b] hover:scale-105 active:scale-95 transition-all duration-150"
          >
            <svg
              className="w-[17px] h-[17px]"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.75"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M12.02 3.2c-2.98 0-5.12 2.04-5.12 5.26 0 .82.09 1.73.17 2.4-.34.16-.75.23-1.13.1-.47-.16-.9.06-1.02.45-.14.43.13.89.64 1.09.42.17.92.34 1.05.61.15.3-.36 1.35-1.45 2.26-.66.56-1.43.92-2.06 1.07-.38.09-.56.47-.42.82.16.41.73.68 1.66.84.22.04.34.23.41.58.08.39.27.62.66.62.35 0 .84-.14 1.49-.14.54 0 1.08.11 1.71.46.78.44 1.6.96 2.91.96h.96c1.31 0 2.13-.52 2.91-.96.63-.35 1.17-.46 1.71-.46.65 0 1.14.14 1.49.14.39 0 .58-.23.66-.62.07-.35.19-.54.41-.58.93-.16 1.5-.43 1.66-.84.14-.35-.04-.73-.42-.82-.63-.15-1.4-.51-2.06-1.07-1.09-.91-1.6-1.96-1.45-2.26.13-.27.63-.44 1.05-.61.51-.2.78-.66.64-1.09-.12-.39-.55-.61-1.02-.45-.38.13-.79.06-1.13-.1.08-.67.17-1.58.17-2.4 0-3.22-2.14-5.26-5.12-5.26z" />
            </svg>
          </a>

          {/* Instagram */}
          <button
            type="button"
            onClick={() => void handleInstagramShare()}
            aria-label="Share on Instagram"
            title="Copy link & open Instagram"
            className="w-8 h-8 rounded-full inline-flex items-center justify-center text-ink-soft hover:bg-[#E1306C]/12 hover:text-[#E1306C] hover:scale-105 active:scale-95 transition-all duration-150 cursor-pointer"
          >
            <svg
              className="w-[17px] h-[17px]"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.85"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <rect x="2.75" y="2.75" width="18.5" height="18.5" rx="5" />
              <circle cx="12" cy="12" r="4.1" />
              <circle cx="17.4" cy="6.6" r="1.05" fill="currentColor" stroke="none" />
            </svg>
          </button>

          <span className="w-px h-4 bg-line mx-0.5" aria-hidden="true" />

          {/* Copy Link */}
          <button
            type="button"
            onClick={() => void handleCopyLink()}
            aria-label={copied ? "Link copied" : "Copy event link"}
            title={copied ? "Link copied" : "Copy event link"}
            className={`h-8 px-3 rounded-full inline-flex items-center gap-1.5 text-xs font-semibold transition-all duration-150 cursor-pointer active:scale-95 ${
              copied
                ? "bg-positive text-white"
                : "bg-ink text-paper hover:bg-ink/90"
            }`}
          >
            {copied ? (
              <>
                <svg
                  className="w-3.5 h-3.5"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M5 13l4 4L19 7" />
                </svg>
                <span>Copied</span>
              </>
            ) : (
              <>
                <svg
                  className="w-3.5 h-3.5"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M10 13a5 5 0 007.54.54l3-3a5 5 0 00-7.07-7.07l-1.72 1.71" />
                  <path d="M14 11a5 5 0 00-7.54-.54l-3 3a5 5 0 007.07 7.07l1.71-1.71" />
                </svg>
                <span>Copy</span>
              </>
            )}
          </button>
        </div>
      </div>

      {hint && (
        <span
          role="status"
          aria-live="polite"
          className="text-[11px] font-medium text-accent"
        >
          {hint}
        </span>
      )}
    </div>
  );
}
