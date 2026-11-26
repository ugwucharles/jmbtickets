"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { formatEventDate } from "@/lib/format";
import {
  generateEventStoryCard,
  type GeneratedStoryCard,
} from "@/lib/events/story-card-generator";

interface EventShareBarProps {
  title: string;
  slug: string;
  startsAt: string;
  category?: string | null;
  bannerUrl?: string | null;
  organizerName?: string | null;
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

function canDeviceShareFile(file: File): boolean {
  if (typeof navigator === "undefined") return false;
  if (typeof navigator.share !== "function") return false;
  if (typeof navigator.canShare !== "function") return false;
  try {
    return navigator.canShare({ files: [file] });
  } catch {
    return false;
  }
}

function isMobileBrowser(): boolean {
  if (typeof navigator === "undefined") return false;
  return /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
}

export function EventShareBar({
  title,
  slug,
  startsAt,
  category,
  bannerUrl,
  organizerName,
  location,
}: EventShareBarProps) {
  const [origin, setOrigin] = useState(PRODUCTION_ORIGIN);
  const [copied, setCopied] = useState(false);
  const [hint, setHint] = useState<string | null>(null);
  const [storyModalOpen, setStoryModalOpen] = useState(false);
  const [storyCard, setStoryCard] = useState<GeneratedStoryCard | null>(null);
  const [generatingStory, setGeneratingStory] = useState(false);
  const [storyError, setStoryError] = useState<string | null>(null);
  const [linkCopiedInModal, setLinkCopiedInModal] = useState(false);

  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const storyCardRef = useRef<GeneratedStoryCard | null>(null);
  const generationPromiseRef = useRef<Promise<GeneratedStoryCard | null> | null>(
    null
  );

  useEffect(() => {
    if (typeof window !== "undefined" && window.location?.origin) {
      setOrigin(window.location.origin);
    }
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  // Pre-build the 1080x1920 Story Card PNG in the background so mobile native
  // share can fire synchronously inside the user's tap gesture (no NotAllowedError).
  const ensureStoryCard = useCallback(async (): Promise<GeneratedStoryCard | null> => {
    if (storyCardRef.current) return storyCardRef.current;
    if (generationPromiseRef.current) return generationPromiseRef.current;

    setGeneratingStory(true);
    setStoryError(null);
    const task = generateEventStoryCard({
      title,
      slug,
      category,
      startsAt,
      location,
      organizerName,
      bannerUrl,
    })
      .then((result) => {
        storyCardRef.current = result;
        setStoryCard(result);
        return result;
      })
      .catch((err) => {
        setStoryError(
          err instanceof Error ? err.message : "Could not generate story card."
        );
        return null;
      })
      .finally(() => {
        setGeneratingStory(false);
        generationPromiseRef.current = null;
      });

    generationPromiseRef.current = task;
    return task;
  }, [title, slug, category, startsAt, location, organizerName, bannerUrl]);

  useEffect(() => {
    const idleTimer = setTimeout(() => {
      void ensureStoryCard();
    }, 350);
    return () => clearTimeout(idleTimer);
  }, [ensureStoryCard]);

  // Clean up generated object URL on unmount
  useEffect(() => {
    return () => {
      if (storyCardRef.current?.previewUrl) {
        URL.revokeObjectURL(storyCardRef.current.previewUrl);
      }
    };
  }, []);

  // Support Escape key to dismiss Story Share modal
  useEffect(() => {
    if (!storyModalOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setStoryModalOpen(false);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [storyModalOpen]);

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
    }, 3200);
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

  const shareStoryFileNatively = async (file: File): Promise<boolean> => {
    try {
      // Passing ONLY `files` ensures Android & iOS show Instagram Stories / Feed
      // as direct image share targets (adding `url` hides Story targets on mobile).
      await navigator.share({
        files: [file],
      });
      return true;
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        // User intentionally dismissed the OS share sheet
        return true;
      }
      return false;
    }
  };

  const handleInstagramShare = () => {
    const readyCard = storyCardRef.current;

    // On mobile devices that support native image sharing, fire navigator.share()
    // FIRST synchronously inside the click gesture (required by iOS Safari & Chrome)
    // so users can tap "Instagram Stories / Feed" with the 9:16 Event Story Card preloaded.
    if (readyCard && isMobileBrowser() && canDeviceShareFile(readyCard.file)) {
      showTransientHint("Choose Instagram Stories or Feed · Link copied for sticker");
      void shareStoryFileNatively(readyCard.file).then((handled) => {
        void copyTextToClipboard(shareUrl).then((ok) => {
          if (ok) setLinkCopiedInModal(true);
        });
        if (!handled) {
          setStoryModalOpen(true);
        }
      });
      return;
    }

    // Desktop or browsers without direct file share: copy link & open sleek Story Card modal
    void copyTextToClipboard(shareUrl).then((ok) => {
      if (ok) setLinkCopiedInModal(true);
    });
    setStoryModalOpen(true);
    void ensureStoryCard();
  };

  const handleDownloadStoryCard = () => {
    if (!storyCard) return;
    const link = document.createElement("a");
    link.href = storyCard.previewUrl;
    link.download = storyCard.file.name;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    showTransientHint("Story card saved — upload to Instagram Story or Post");
  };

  const handleOpenInstagramCamera = () => {
    void copyTextToClipboard(shareUrl).then((ok) => {
      if (ok) setLinkCopiedInModal(true);
    });
    if (isMobileBrowser()) {
      window.location.href = "instagram://story-camera";
    } else {
      window.open("https://www.instagram.com/", "_blank", "noopener,noreferrer");
    }
  };

  const canShareInModal = Boolean(
    storyCard && canDeviceShareFile(storyCard.file)
  );

  return (
    <>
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

            {/* Instagram Story / Post */}
            <button
              type="button"
              onClick={handleInstagramShare}
              aria-label="Share to Instagram Story or Post"
              title="Share to Instagram Story or Post"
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
                <circle
                  cx="17.4"
                  cy="6.6"
                  r="1.05"
                  fill="currentColor"
                  stroke="none"
                />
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

      {/* Sleek Instagram Story / Post Card Modal (Desktop + Mobile Fallback) */}
      {storyModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
          onClick={() => setStoryModalOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="ig-share-modal-title"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm max-h-[92vh] overflow-y-auto card-v2 bg-paper border border-line-strong shadow-2xl p-5 space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-[0.14em] text-accent">
                  Instagram Story &amp; Post
                </span>
                <h3
                  id="ig-share-modal-title"
                  className="font-display text-lg font-bold text-ink leading-tight mt-0.5"
                >
                  Share Event Story Card
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setStoryModalOpen(false)}
                aria-label="Close Instagram share modal"
                className="w-8 h-8 rounded-full inline-flex items-center justify-center text-ink-muted hover:text-ink hover:bg-paper-deep transition-colors cursor-pointer"
              >
                ✕
              </button>
            </div>

            {/* Live 9:16 Story Card Preview */}
            <div className="mx-auto w-[210px] aspect-[9/16] rounded-xl overflow-hidden bg-plate border border-line-strong shadow-lg flex items-center justify-center">
              {storyCard ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={storyCard.previewUrl}
                  alt={`${title} Instagram Story Card`}
                  className="w-full h-full object-cover"
                />
              ) : generatingStory ? (
                <div className="flex flex-col items-center gap-2 text-xs text-white/70 px-4 text-center">
                  <div className="w-6 h-6 border-2 border-amber border-t-transparent rounded-full animate-spin" />
                  <span>Preparing Story card...</span>
                </div>
              ) : (
                <p className="text-xs text-white/70 px-4 text-center">
                  {storyError || "Story card preview unavailable."}
                </p>
              )}
            </div>

            {/* Action Buttons */}
            <div className="space-y-2">
              {canShareInModal && storyCard && (
                <button
                  type="button"
                  onClick={() => void shareStoryFileNatively(storyCard.file)}
                  className="btn-v2 btn-v2--primary w-full"
                >
                  Share to Instagram Story / Post
                </button>
              )}

              <button
                type="button"
                disabled={!storyCard}
                onClick={handleDownloadStoryCard}
                className={`btn-v2 w-full ${
                  canShareInModal ? "btn-v2--outline" : "btn-v2--primary"
                }`}
              >
                Save Story Card (.png)
              </button>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    const ok = await copyTextToClipboard(shareUrl);
                    setLinkCopiedInModal(ok);
                  }}
                  className="btn-v2 btn-v2--outline btn-v2--sm w-full"
                >
                  {linkCopiedInModal ? "Link Copied ✓" : "Copy Link"}
                </button>

                <button
                  type="button"
                  onClick={handleOpenInstagramCamera}
                  className="btn-v2 btn-v2--outline btn-v2--sm w-full"
                >
                  Open Instagram →
                </button>
              </div>
            </div>

            <p className="text-[11px] text-ink-muted text-center leading-relaxed">
              Your event link is copied—add a <strong>Link Sticker</strong> in
              your Instagram Story so friends can buy tickets in one tap.
            </p>
          </div>
        </div>
      )}
    </>
  );
}
