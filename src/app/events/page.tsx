"use client";

import { useEffect, useState, useCallback, Suspense } from "react";
import Link from "next/link";
import { useSearchParams, useRouter } from "next/navigation";
import { Navbar } from "@/components/navigation/navbar";

interface PublicEvent {
  id: string;
  title: string;
  slug: string;
  category: string;
  startsAt: string;
  endsAt: string;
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

const CATEGORIES = [
  "All",
  "Concert",
  "Conference",
  "Festival",
  "Workshop",
  "Sports",
  "Networking",
];

function PublicEventsContent() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const [events, setEvents] = useState<PublicEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState(searchParams.get("search") || "");
  const [selectedCategory, setSelectedCategory] = useState(
    searchParams.get("category") || "All"
  );

  const loadEvents = useCallback(() => {
    setLoading(true);
    const params = new URLSearchParams();
    if (search.trim()) params.set("search", search.trim());
    if (selectedCategory !== "All") params.set("category", selectedCategory);

    fetch(`/api/events?${params.toString()}`, { cache: "no-store" })
      .then((res) => res.json())
      .then((json) => {
        if (json.success) {
          setEvents(json.data || []);
        }
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [search, selectedCategory]);

  useEffect(() => {
    loadEvents();
  }, [loadEvents]);

  const handleCategorySelect = (cat: string) => {
    setSelectedCategory(cat);
    const params = new URLSearchParams();
    if (search.trim()) params.set("search", search.trim());
    if (cat !== "All") params.set("category", cat);
    router.replace(`/events?${params.toString()}`);
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    loadEvents();
  };

  return (
    <div className="min-h-screen bg-paper text-ink-soft flex flex-col">
      <Navbar />

      <main className="flex-1 v2-container py-8 sm:py-12 space-y-8">
        {/* Editorial Search Header */}
        <div className="card-v2 bg-paper-alt p-6 sm:p-10 space-y-4">
          <div className="max-w-2xl space-y-2">
            <span className="badge-v2 badge-v2--amber">Event Catalog</span>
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
            <button
              type="submit"
              className="btn-v2 btn-v2--primary"
            >
              Search
            </button>
          </form>
        </div>

        {/* Category Filter Tabs */}
        <div className="flex items-center gap-2 overflow-x-auto pb-2 border-b border-line">
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              onClick={() => handleCategorySelect(cat)}
              className={`py-1.5 px-4 rounded-xs text-xs font-bold uppercase tracking-wider transition-colors cursor-pointer whitespace-nowrap ${
                selectedCategory === cat
                  ? "bg-ink text-white"
                  : "bg-paper-alt text-ink-soft hover:text-ink hover:bg-paper-deep border border-line"
              }`}
            >
              {cat}
            </button>
          ))}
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
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {events.map((event) => {
              const prices = event.ticketTypes.map((t) => parseFloat(t.price));
              const lowestPrice =
                prices.length > 0 ? Math.min(...prices) : null;

              return (
                <Link
                  key={event.id}
                  href={`/events/${event.slug}`}
                  className="event-card-black overflow-hidden flex flex-col group"
                >
                  {/* Banner Image with Subtle Glassmorphic Overlays */}
                  <div className="h-48 w-full bg-plate-alt relative overflow-hidden flex-shrink-0 border-b border-white/10">
                    {event.bannerUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        key={event.bannerUrl}
                        src={event.bannerUrl}
                        alt={event.title}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500 ease-out"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-4xl text-white/30">
                        🎟️
                      </div>
                    )}
                    <div className="absolute inset-0 bg-gradient-to-t from-plate/90 via-plate/20 to-transparent pointer-events-none" />
                    <span className="event-card-glass text-white text-[11px] font-bold uppercase tracking-wider px-3 py-1 rounded-full absolute top-3 right-3">
                      {event.category}
                    </span>
                    <div className="event-card-glass text-amber-on-dark text-[11px] font-bold tracking-wider uppercase px-3 py-1 rounded-full absolute bottom-3 left-3 flex items-center gap-1.5">
                      <span>
                        {new Date(event.startsAt).toLocaleDateString("en-US", {
                          weekday: "short",
                          month: "short",
                          day: "numeric",
                        })}
                      </span>
                      <span>•</span>
                      <span>
                        {new Date(event.startsAt).toLocaleTimeString([], {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </span>
                    </div>
                  </div>

                  {/* Body Content: White Typography + Gold Highlights on Black */}
                  <div className="p-5 flex-1 flex flex-col justify-between space-y-4">
                    <div className="space-y-1.5">
                      <h3 className="font-display font-bold text-white text-lg group-hover:text-amber-on-dark transition-colors line-clamp-1">
                        {event.title}
                      </h3>

                      <p className="text-xs text-white/65 flex items-center gap-1.5 truncate">
                        {event.isOnline
                          ? "Virtual Broadcast"
                          : [event.venue, event.city].filter(Boolean).join(", ") ||
                            "Venue TBA"}
                      </p>
                    </div>

                    {/* Footer / Gold Pricing */}
                    <div className="pt-3.5 border-t border-white/10 flex items-center justify-between text-xs">
                      <div>
                        <span className="text-white/55 block text-[11px]">
                          From
                        </span>
                        <strong className="text-sm font-extrabold text-amber-on-dark">
                          {lowestPrice !== null
                            ? lowestPrice === 0
                              ? "Free Admission"
                              : `${event.currency} ${lowestPrice.toFixed(2)}`
                            : "Tickets TBA"}
                        </strong>
                      </div>

                      <span className="px-3 py-1.5 rounded-lg bg-amber text-ink font-bold text-xs group-hover:bg-amber-deep transition-colors">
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
                setSelectedCategory("All");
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

export default function PublicEventsPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-paper text-ink-muted p-8">
          Loading events catalog...
        </div>
      }
    >
      <PublicEventsContent />
    </Suspense>
  );
}
