"use client";

import { useEffect, useRef, useState, useCallback, Suspense } from "react";
import Link from "next/link";
import Image from "next/image";
import { useSearchParams, useRouter } from "next/navigation";
import { Navbar } from "@/components/navigation/navbar";
import { EventCountdown } from "@/components/events/event-countdown";
import { formatEventDate, formatEventTime } from "@/lib/format";
import { EVENT_CATEGORIES } from "@/constants";

export interface PublicEventCardItem {
  id: string;
  title: string;
  slug: string;
  category: string;
  startsAt: string;
  endsAt: string;
  countdownEnabled?: boolean;
  venue?: string | null;
  city?: string | null;
  country?: string | null;
  isOnline: boolean;
  bannerUrl?: string | null;
  currency: string;
  organizer: {
    id: string;
    organizationName: string;
    slug: string;
    logoUrl?: string | null;
    isVerified: boolean;
  };
  ticketTypes: Array<{
    id: string;
    name: string;
    price: string;
    currency: string;
    availableCapacity: number;
    totalCapacity: number;
  }>;
}

function mergeUniqueCategories(lists: Array<readonly string[]>): string[] {
  const seen = new Set<string>(["all"]);
  const result: string[] = ["All"];
  for (const list of lists) {
    for (const raw of list) {
      const trimmed = (raw || "").trim();
      if (!trimmed) continue;
      const key = trimmed.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        result.push(trimmed);
      }
    }
  }
  return result;
}

function SearchParamsSync({
  onSync,
}: {
  onSync: (search: string, category: string) => void;
}) {
  const searchParams = useSearchParams();
  const syncedRef = useRef(false);

  useEffect(() => {
    if (syncedRef.current) return;
    syncedRef.current = true;
    const s = searchParams.get("search") || "";
    const c = searchParams.get("category") || "All";
    if (s.trim() || c !== "All") {
      onSync(s, c);
    }
  }, [searchParams, onSync]);

  return null;
}

export function PublicEventsCatalog({
  initialEvents,
  initialCategories = [...EVENT_CATEGORIES],
}: {
  initialEvents: PublicEventCardItem[];
  initialCategories?: string[];
}) {
  const router = useRouter();

  const [events, setEvents] = useState<PublicEventCardItem[]>(initialEvents);
  const [categories, setCategories] = useState<string[]>(() =>
    mergeUniqueCategories([
      initialCategories,
      initialEvents.map((ev) => ev.category),
    ])
  );
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("All");

  const isFirstRunRef = useRef(true);
  const abortRef = useRef<AbortController | null>(null);

  const handleUrlSync = useCallback((urlSearch: string, urlCategory: string) => {
    setSearch(urlSearch);
    setDebouncedSearch(urlSearch.trim());
    setSelectedCategory(urlCategory);
    if (urlCategory && urlCategory !== "All") {
      setCategories((prev) => mergeUniqueCategories([prev, [urlCategory]]));
    }
  }, []);

  // Debounce live search typing so we don't fire a request per keystroke
  useEffect(() => {
    const trimmed = search.trim();
    if (trimmed === debouncedSearch) return;
    const timer = window.setTimeout(() => {
      setDebouncedSearch(trimmed);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [search, debouncedSearch]);

  const fetchFilteredEvents = useCallback(
    (searchQuery: string, category: string) => {
      if (abortRef.current) {
        abortRef.current.abort();
      }
      const controller = new AbortController();
      abortRef.current = controller;

      setLoading(true);
      const params = new URLSearchParams();
      if (searchQuery.trim()) params.set("search", searchQuery.trim());
      if (category !== "All") params.set("category", category);

      fetch(`/api/events?${params.toString()}`, {
        cache: "no-store",
        signal: controller.signal,
      })
        .then((res) => res.json())
        .then((json) => {
          if (controller.signal.aborted) return;
          if (json.success) {
            setEvents(json.data || []);
          }
        })
        .catch(() => {
          // Ignore aborted/transient network errors
        })
        .finally(() => {
          if (!controller.signal.aborted) {
            setLoading(false);
          }
        });
    },
    []
  );

  useEffect(() => {
    if (isFirstRunRef.current) {
      isFirstRunRef.current = false;
      // Default unfiltered view is already prerendered & hydrated via ISR — zero initial client waterfall
      if (!debouncedSearch && selectedCategory === "All") {
        return;
      }
    }

    fetchFilteredEvents(debouncedSearch, selectedCategory);

    return () => {
      if (abortRef.current) {
        abortRef.current.abort();
      }
    };
  }, [debouncedSearch, selectedCategory, fetchFilteredEvents]);

  const handleCategorySelect = (cat: string) => {
    setSelectedCategory(cat);
    const params = new URLSearchParams();
    if (search.trim()) params.set("search", search.trim());
    if (cat !== "All") params.set("category", cat);
    const qs = params.toString();
    router.replace(qs ? `/events?${qs}` : "/events");
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = search.trim();
    setDebouncedSearch(trimmed);
    fetchFilteredEvents(trimmed, selectedCategory);
  };

  return (
    <div className="min-h-screen bg-paper text-ink-soft flex flex-col">
      <Suspense fallback={null}>
        <SearchParamsSync onSync={handleUrlSync} />
      </Suspense>
      <Navbar />

      <main className="flex-1 v2-container py-8 sm:py-12 space-y-8">
        {/* Editorial Search Header */}
        <div className="card-v2 bg-paper-alt p-6 sm:p-10 space-y-4">
          <div className="max-w-2xl space-y-2">
            <span className="text-xs font-bold uppercase tracking-wider text-accent">
              Event Catalog
            </span>
            <h1 className="font-display text-3xl sm:text-5xl font-extrabold text-ink leading-tight">
              Explore Live Experiences
            </h1>
            <p className="text-sm sm:text-base text-ink-soft">
              Find concerts, conferences, sports, and cultural festivals. Discover verified events with instant ticket issuance.
            </p>
          </div>

          <form onSubmit={handleSearchSubmit} className="pt-2 max-w-xl flex gap-2">
            <div className="relative flex-1">
              <input
                type="text"
                placeholder="Search events by artist, city, venue..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="field-v2 bg-paper"
              />
            </div>
            <button type="submit" className="btn-v2 btn-v2--primary">
              Search
            </button>
          </form>
        </div>

        {/* Category Filter Tabs */}
        <div className="flex items-center gap-2 overflow-x-auto scrollbar-none pb-2 border-b border-line">
          {categories.map((cat) => {
            const isSelected =
              selectedCategory.trim().toLowerCase() === cat.trim().toLowerCase();
            return (
              <button
                key={cat}
                onClick={() => handleCategorySelect(cat)}
                className={`py-1.5 px-4 rounded-xs text-xs font-bold uppercase tracking-wider transition-colors cursor-pointer whitespace-nowrap ${
                  isSelected
                    ? "bg-ink text-paper"
                    : "bg-paper-alt text-ink-soft hover:text-ink hover:bg-paper-deep border border-line"
                }`}
              >
                {cat}
              </button>
            );
          })}
        </div>

        {/* Event Cards Grid */}
        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6 animate-pulse">
            {[1, 2, 3, 4, 5, 6].map((i) => (
              <div
                key={i}
                className="h-80 bg-paper-deep rounded-md border border-line"
              />
            ))}
          </div>
        ) : events.length > 0 ? (
          <div className="flex gap-6 overflow-x-auto pb-6 pt-2 snap-x snap-mandatory scrollbar-none -mx-4 px-4 sm:mx-0 sm:px-0">
            {events.map((event, idx) => {
              const prices = event.ticketTypes.map((t) => parseFloat(t.price));
              const lowestPrice =
                prices.length > 0 ? Math.min(...prices) : null;

              const totalAvailable = event.ticketTypes.reduce(
                (acc, t) => acc + (t.availableCapacity || 0),
                0
              );
              const isSoldOut =
                totalAvailable === 0 && event.ticketTypes.length > 0;
              const isStaticLocalImg = Boolean(
                event.bannerUrl &&
                  event.bannerUrl.startsWith("/") &&
                  !event.bannerUrl.startsWith("/api/")
              );

              return (
                <Link
                  key={event.id}
                  href={`/events/${event.slug}`}
                  className="group relative rounded-2xl overflow-hidden w-[290px] sm:w-[320px] md:w-[350px] aspect-[4/5] flex-shrink-0 snap-start border border-line-strong shadow-subtle hover:shadow-2xl hover:-translate-y-1 transition-all duration-300 flex flex-col justify-end"
                >
                  {/* Full Card Banner Image */}
                  {event.bannerUrl ? (
                    isStaticLocalImg ? (
                      <Image
                        key={event.bannerUrl}
                        src={event.bannerUrl}
                        alt={event.title}
                        fill
                        sizes="(max-width: 640px) 290px, 350px"
                        quality={78}
                        priority={idx < 3}
                        className="object-cover group-hover:scale-105 transition-transform duration-700 ease-out"
                      />
                    ) : (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        key={event.bannerUrl}
                        src={event.bannerUrl}
                        alt={event.title}
                        loading={idx < 3 ? "eager" : "lazy"}
                        decoding="async"
                        className="absolute inset-0 w-full h-full object-cover group-hover:scale-105 transition-transform duration-700 ease-out"
                      />
                    )
                  ) : (
                    <div className="absolute inset-0 w-full h-full bg-gradient-to-br from-plate to-plate-alt flex items-center justify-center text-5xl opacity-40">
                      🎟️
                    </div>
                  )}

                  {/* Tix Africa style dark overlay: sits above flyer, under all text */}
                  <div
                    className="absolute inset-0 pointer-events-none transition-opacity duration-300"
                    style={{
                      background:
                        "linear-gradient(360deg, rgba(0,0,0,0.96) 0%, rgba(0,0,0,0.85) 32%, rgba(0,0,0,0.35) 70%, rgba(0,0,0,0.20) 100%)",
                    }}
                  />

                  {/* Top Labels */}
                  <div className="absolute top-3.5 inset-x-3.5 flex items-center justify-between gap-2 z-10 pointer-events-none">
                    <span className="text-xs font-bold uppercase tracking-wider text-white drop-shadow-md">
                      {event.category}
                    </span>
                    {isSoldOut ? (
                      <span className="text-xs font-bold uppercase tracking-wider text-critical drop-shadow-md">
                        Sold Out
                      </span>
                    ) : (
                      <EventCountdown
                        startsAt={event.startsAt}
                        endsAt={event.endsAt}
                        enabled={event.countdownEnabled !== false}
                        variant="badge"
                      />
                    )}
                  </div>

                  {/* Text Sitting Over Flyer & Dark Overlay */}
                  <div className="relative z-10 p-4 space-y-1.5 text-white">
                    {/* Date & Time */}
                    <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber">
                      <svg
                        className="w-3.5 h-3.5"
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth={2}
                          d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"
                        />
                      </svg>
                      <span>
                        {formatEventDate(event.startsAt, {
                          weekday: "short",
                          month: "short",
                          day: "numeric",
                        })}
                      </span>
                      <span>•</span>
                      <span>{formatEventTime(event.startsAt)}</span>
                    </div>

                    {/* Title */}
                    <h3 className="font-display font-bold text-white text-sm group-hover:text-amber transition-colors line-clamp-2 leading-snug drop-shadow-sm">
                      {event.title}
                    </h3>

                    {/* Location / Venue */}
                    <p className="text-xs text-white/75 flex items-center gap-1.5 truncate">
                      <svg
                        className="w-3.5 h-3.5 flex-shrink-0 text-white/50"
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
                      <span className="truncate">
                        {event.isOnline
                          ? "Virtual Broadcast"
                          : [event.venue, event.city]
                              .filter(Boolean)
                              .join(", ") || "Venue TBA"}
                      </span>
                    </p>

                    {/* Footer / Price & Button */}
                    <div className="pt-2 border-t border-white/15 flex items-center justify-between text-xs">
                      <div>
                        <span className="text-white/60 block text-[11px]">
                          From
                        </span>
                        <strong className="text-sm font-extrabold text-amber">
                          {lowestPrice !== null
                            ? lowestPrice === 0
                              ? "Free Admission"
                              : `${event.currency} ${lowestPrice.toLocaleString("en-US")}`
                            : "Tickets TBA"}
                        </strong>
                      </div>

                      <span className="px-3 py-1.5 rounded-full bg-amber text-ink font-bold text-xs group-hover:bg-amber-deep transition-colors shadow-sm">
                        Get Tickets →
                      </span>
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        ) : (
          <div className="text-center py-20 px-4 card-v2 bg-paper-alt border-dashed">
            <div className="text-5xl mb-3">🎟️</div>
            <h3 className="font-display text-lg font-bold text-ink">
              No Published Events Found
            </h3>
            <p className="text-xs text-ink-muted mt-1 max-w-sm mx-auto">
              There are currently no events matching your selected category or search filters.
            </p>
            <button
              onClick={() => {
                setSearch("");
                setDebouncedSearch("");
                setSelectedCategory("All");
                router.replace("/events");
              }}
              className="mt-4 btn-v2 btn-v2--outline btn-v2--sm"
            >
              Reset Filters
            </button>
          </div>
        )}
      </main>
    </div>
  );
}
