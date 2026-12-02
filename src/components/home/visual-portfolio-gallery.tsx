"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

export interface PortfolioAlbum {
  id: string;
  event: string;
  title: string;
  venue: string;
  coverImage: string;
  images: string[];
}

interface VisualPortfolioGalleryProps {
  album: PortfolioAlbum;
}

export function VisualPortfolioGallery({ album }: VisualPortfolioGalleryProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const touchStartX = useRef<number | null>(null);
  const touchStartY = useRef<number | null>(null);

  const total = album.images.length;

  const openAt = (index = 0) => {
    setActiveIndex(index);
    setIsOpen(true);
  };

  const closeModal = useCallback(() => {
    setIsOpen(false);
  }, []);

  const goPrev = useCallback(() => {
    setActiveIndex((prev) => (prev - 1 + total) % total);
  }, [total]);

  const goNext = useCallback(() => {
    setActiveIndex((prev) => (prev + 1) % total);
  }, [total]);

  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeModal();
      else if (e.key === "ArrowLeft") goPrev();
      else if (e.key === "ArrowRight") goNext();
    };

    const scrollY = window.scrollY;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    const prevBodyOverflow = document.body.style.overflow;
    const prevBodyPosition = document.body.style.position;
    const prevBodyTop = document.body.style.top;
    const prevBodyWidth = document.body.style.width;

    document.documentElement.style.overflow = "hidden";
    document.body.style.overflow = "hidden";
    document.body.style.position = "fixed";
    document.body.style.top = `-${scrollY}px`;
    document.body.style.width = "100%";
    window.addEventListener("keydown", handleKeyDown);

    return () => {
      document.documentElement.style.overflow = prevHtmlOverflow;
      document.body.style.overflow = prevBodyOverflow;
      document.body.style.position = prevBodyPosition;
      document.body.style.top = prevBodyTop;
      document.body.style.width = prevBodyWidth;
      window.scrollTo(0, scrollY);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, closeModal, goPrev, goNext]);

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartX.current = e.touches[0].clientX;
    touchStartY.current = e.touches[0].clientY;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStartX.current === null || touchStartY.current === null) return;
    const dx = e.changedTouches[0].clientX - touchStartX.current;
    const dy = e.changedTouches[0].clientY - touchStartY.current;
    touchStartX.current = null;
    touchStartY.current = null;

    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) {
      if (dx < 0) goNext();
      else goPrev();
    }
  };

  if (total === 0) return null;

  return (
    <>
      {/* Lagos Island Party Featured Flyer Card */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
        <button
          type="button"
          onClick={() => openAt(0)}
          className="group relative text-left rounded-2xl overflow-hidden aspect-[3/4] bg-plate border border-line-strong shadow-subtle hover:shadow-xl transition-all duration-300 cursor-pointer focus:outline-none focus:ring-2 focus:ring-amber"
        >
          <img
            src={album.coverImage}
            alt={album.title}
            loading="lazy"
            decoding="async"
            className="w-full h-full object-cover object-top group-hover:scale-105 transition-transform duration-700 ease-out"
          />

          {/* Photo count badge */}
          <div className="absolute top-3.5 right-3.5 z-10 inline-flex items-center gap-1.5 rounded-full bg-black/70 backdrop-blur-sm px-3 py-1 text-[11px] font-bold text-white border border-white/15">
            <svg
              className="w-3.5 h-3.5 text-amber"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={2}
            >
              <rect x="3" y="5" width="14" height="14" rx="2" />
              <path d="M7 3h12a2 2 0 012 2v12" />
            </svg>
            <span>{total} Photos · Tap to swipe</span>
          </div>

          {/* Gradient Overlay with Caption */}
          <div
            className="absolute inset-0 flex flex-col justify-end p-5 text-white"
            style={{
              background:
                "linear-gradient(to top, rgba(0,0,0,0.88) 0%, rgba(0,0,0,0.42) 52%, transparent 100%)",
            }}
          >
            <span className="text-[11px] font-bold uppercase tracking-widest text-amber">
              {album.event}
            </span>
            <h4 className="font-display text-base sm:text-lg font-bold text-white drop-shadow-sm leading-snug mt-0.5">
              {album.title}
            </h4>
            <p className="text-xs text-white/75 flex items-center gap-1 mt-1">
              <svg
                className="w-3.5 h-3.5 flex-shrink-0 text-white/60"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z"
                />
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M15 11a3 3 0 11-6 0 3 3 0 016 0z"
                />
              </svg>
              <span className="truncate">{album.venue}</span>
            </p>
          </div>
        </button>
      </div>

      {/* Swipeable Lightbox Popup (portaled to document.body so backdrop-filter blurs the entire page) */}
      {isOpen &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`${album.event} photo gallery`}
            onClick={closeModal}
            style={{
              backgroundColor: "rgba(10, 9, 8, 0.72)",
              backdropFilter: "blur(28px) saturate(1.2)",
              WebkitBackdropFilter: "blur(28px) saturate(1.2)",
              touchAction: "none",
              overscrollBehavior: "none",
            }}
            className="fixed inset-0 z-[9999] flex flex-col justify-between p-3 sm:p-6 select-none"
          >
          {/* Top Bar */}
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex items-center justify-between gap-4 text-white max-w-5xl w-full mx-auto"
          >
            <div className="min-w-0">
              <div className="text-[11px] font-bold uppercase tracking-widest text-amber">
                {album.event}
              </div>
              <div className="text-sm sm:text-base font-bold truncate">
                {album.title} ({activeIndex + 1} / {total})
              </div>
            </div>

            <button
              type="button"
              onClick={closeModal}
              aria-label="Close gallery"
              className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors cursor-pointer flex-shrink-0"
            >
              <svg
                className="w-5 h-5"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={2.2}
                strokeLinecap="round"
              >
                <path d="M18 6L6 18M6 6l12 12" />
              </svg>
            </button>
          </div>

          {/* Main Image Stage with Touch Swipe */}
          <div
            onClick={(e) => e.stopPropagation()}
            onTouchStart={handleTouchStart}
            onTouchEnd={handleTouchEnd}
            className="relative flex-1 flex items-center justify-center max-w-5xl w-full mx-auto my-3 min-h-0"
          >
            <button
              type="button"
              onClick={goPrev}
              aria-label="Previous photo"
              className="absolute left-1 sm:left-3 z-10 w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-black/60 hover:bg-black/85 text-white border border-white/20 flex items-center justify-center transition-colors cursor-pointer"
            >
              <svg
                className="w-5 h-5"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={2.2}
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M15 18l-6-6 6-6" />
              </svg>
            </button>

            <img
              src={album.images[activeIndex]}
              alt={`${album.event} photo ${activeIndex + 1}`}
              className="max-h-[70vh] max-w-full w-auto h-auto object-contain rounded-xl shadow-2xl"
              draggable={false}
            />

            <button
              type="button"
              onClick={goNext}
              aria-label="Next photo"
              className="absolute right-1 sm:right-3 z-10 w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-black/60 hover:bg-black/85 text-white border border-white/20 flex items-center justify-center transition-colors cursor-pointer"
            >
              <svg
                className="w-5 h-5"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={2.2}
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M9 18l6-6-6-6" />
              </svg>
            </button>
          </div>

          {/* Bottom Thumbnail Strip */}
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-w-3xl w-full mx-auto flex items-center justify-center gap-2 overflow-x-auto py-1"
          >
            {album.images.map((src, idx) => (
              <button
                key={src}
                type="button"
                onClick={() => setActiveIndex(idx)}
                aria-label={`View photo ${idx + 1}`}
                className={`relative w-12 h-12 sm:w-14 sm:h-14 rounded-lg overflow-hidden flex-shrink-0 border-2 transition-all cursor-pointer ${
                  idx === activeIndex
                    ? "border-amber scale-105 opacity-100"
                    : "border-transparent opacity-55 hover:opacity-90"
                }`}
              >
                <img
                  src={src}
                  alt=""
                  className="w-full h-full object-cover"
                />
              </button>
            ))}
          </div>
        </div>,
          document.body
        )}
    </>
  );
}
