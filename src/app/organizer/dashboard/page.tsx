"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Navbar } from "@/components/navigation/navbar";
import {
  canUserManageEvents,
  useAuthSession,
} from "@/lib/auth/use-auth-session";

interface DashboardData {
  profile: {
    organizationName: string;
    slug: string;
    isVerified: boolean;
  };
  stats: {
    totalEvents: number;
    publishedEvents: number;
    draftEvents: number;
    upcomingEvents: number;
    recentEvents: Array<{
      id: string;
      title: string;
      slug: string;
      startsAt: string;
      status: "DRAFT" | "PUBLISHED" | "SUSPENDED" | "CANCELLED" | "COMPLETED";
      venue?: string | null;
      city?: string | null;
      currency: string;
      ticketTypes: Array<{
        totalCapacity: number;
        availableCapacity: number;
        price: string;
      }>;
    }>;
  };
}

export default function OrganizerDashboardPage() {
  const { user, loading: authLoading } = useAuthSession();
  const canManage = canUserManageEvents(user?.role);

  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      window.location.href = "/login?redirect=/organizer/dashboard";
      return;
    }
    if (!canManage) {
      setLoading(false);
      return;
    }

    fetch("/api/organizer/dashboard")
      .then((res) => {
        if (res.status === 401) {
          window.location.href = "/login?redirect=/organizer/dashboard";
          return null;
        }
        return res.json();
      })
      .then((json) => {
        if (!json) return;
        if (json.success) {
          setData(json.data);
        } else {
          setError(json.error?.message || "Failed to load dashboard metrics.");
        }
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : "Network error");
      })
      .finally(() => setLoading(false));
  }, [authLoading, user, canManage]);

  const getStatusBadge = (status: string) => {
    switch (status) {
      case "PUBLISHED":
        return "badge-v2 badge-v2--positive";
      case "DRAFT":
        return "badge-v2 badge-v2--notice";
      case "CANCELLED":
        return "badge-v2 badge-v2--critical";
      default:
        return "badge-v2 badge-v2--neutral";
    }
  };

  if (authLoading) {
    return (
      <div className="min-h-screen bg-paper text-ink-soft flex flex-col">
        <Navbar />
        <main className="flex-1 v2-container py-12">
          <div className="card-v2 p-8 bg-paper animate-pulse h-40" />
        </main>
      </div>
    );
  }

  if (user && !canManage) {
    return (
      <div className="min-h-screen bg-paper text-ink-soft flex flex-col">
        <Navbar />
        <main className="flex-1 v2-container py-16">
          <div className="max-w-lg mx-auto card-v2 p-8 bg-paper text-center space-y-4 border-critical/40">
            <span className="badge-v2 badge-v2--critical">403 Access Denied</span>
            <h1 className="font-display text-2xl font-bold text-ink">
              Organizer Access Required
            </h1>
            <p className="text-sm text-ink-muted">
              The organizer dashboard is only available to registered event
              organizers and administrators.
            </p>
            <div className="flex justify-center gap-3 pt-2">
              {user.role === "STAFF_SCANNER" ? (
                <Link href="/scanner" className="btn-v2 btn-v2--primary btn-v2--sm">
                  Go to QR Scanner
                </Link>
              ) : (
                <Link href="/events" className="btn-v2 btn-v2--primary btn-v2--sm">
                  Browse Events
                </Link>
              )}
            </div>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-paper text-ink-soft flex flex-col">
      <Navbar />

      <main className="flex-1 v2-container py-8 sm:py-12 space-y-8">
        {/* Welcome Header */}
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 pb-6 border-b border-line">
          <div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1 className="font-display text-2xl sm:text-3xl font-bold text-ink">
                {data?.profile.organizationName || "Organizer Dashboard"}
              </h1>
              {data?.profile.isVerified && (
                <span className="badge-v2 badge-v2--positive">
                  ✓ Verified Host
                </span>
              )}
            </div>
            <p className="text-sm text-ink-muted mt-1">
              Monitor your event catalog, ticket capacity allocations, and live publish status.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto">
            <Link
              href="/organizer/staff"
              className="btn-v2 btn-v2--outline btn-v2--sm"
            >
              Manage Staff
            </Link>
            <Link
              href="/organizer/financials"
              className="btn-v2 btn-v2--outline btn-v2--sm"
            >
              Financials
            </Link>
            <Link
              href="/organizer/payment-accounts"
              className="btn-v2 btn-v2--outline btn-v2--sm"
            >
              Payment Accounts
            </Link>
            <Link
              href="/organizer/events/new"
              className="btn-v2 btn-v2--primary w-full sm:w-auto"
            >
              + Create New Event
            </Link>
          </div>
        </div>

        {error && (
          <div className="p-4 rounded-sm bg-critical/10 border border-critical/30 text-sm text-critical">
            {error}
          </div>
        )}

        {/* Metrics Grid */}
        {loading ? (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 animate-pulse">
            {[1, 2, 3, 4].map((i) => (
              <div
                key={i}
                className="h-28 bg-paper-deep rounded-sm border border-line"
              />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="card-v2 p-5 bg-paper">
              <span className="text-xs font-bold uppercase tracking-wider text-ink-muted block">
                Total Events
              </span>
              <p className="font-display text-3xl font-extrabold text-ink mt-2">
                {data?.stats.totalEvents ?? 0}
              </p>
              <span className="text-xs text-ink-muted mt-1 block">
                Created all-time
              </span>
            </div>

            <div className="card-v2 p-5 bg-paper">
              <span className="text-xs font-bold uppercase tracking-wider text-positive block">
                Published
              </span>
              <p className="font-display text-3xl font-extrabold text-positive mt-2">
                {data?.stats.publishedEvents ?? 0}
              </p>
              <span className="text-xs text-ink-muted mt-1 block">
                Live & discoverable
              </span>
            </div>

            <div className="card-v2 p-5 bg-paper">
              <span className="text-xs font-bold uppercase tracking-wider text-notice block">
                Drafts
              </span>
              <p className="font-display text-3xl font-extrabold text-notice mt-2">
                {data?.stats.draftEvents ?? 0}
              </p>
              <span className="text-xs text-ink-muted mt-1 block">
                Preparation stage
              </span>
            </div>

            <div className="card-v2 p-5 bg-paper">
              <span className="text-xs font-bold uppercase tracking-wider text-accent block">
                Upcoming
              </span>
              <p className="font-display text-3xl font-extrabold text-accent mt-2">
                {data?.stats.upcomingEvents ?? 0}
              </p>
              <span className="text-xs text-ink-muted mt-1 block">
                Scheduled future dates
              </span>
            </div>
          </div>
        )}

        {/* Recent Events Section */}
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-xl font-bold text-ink">
              Recent Events
            </h2>
            <Link
              href="/organizer/events"
              className="text-xs font-bold uppercase tracking-wider text-accent hover:underline"
            >
              View all events →
            </Link>
          </div>

          {loading ? (
            <div className="space-y-3 animate-pulse">
              {[1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="h-20 bg-paper-deep rounded-sm border border-line"
                />
              ))}
            </div>
          ) : data?.stats.recentEvents && data.stats.recentEvents.length > 0 ? (
            <div className="card-v2 overflow-hidden bg-paper divide-y divide-line">
              {data.stats.recentEvents.map((event) => {
                const totalCap = event.ticketTypes.reduce(
                  (acc, t) => acc + t.totalCapacity,
                  0
                );
                const availCap = event.ticketTypes.reduce(
                  (acc, t) => acc + t.availableCapacity,
                  0
                );

                return (
                  <div
                    key={event.id}
                    className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-paper-alt transition-colors"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-3">
                        <Link
                          href={`/organizer/events/${event.id}`}
                          className="font-display font-bold text-ink hover:text-accent text-base transition-colors"
                        >
                          {event.title}
                        </Link>
                        <span className={getStatusBadge(event.status)}>
                          {event.status}
                        </span>
                      </div>

                      <div className="text-xs text-ink-muted flex flex-wrap items-center gap-x-4 gap-y-1">
                        <span>
                          📅 {new Date(event.startsAt).toLocaleDateString()} at{" "}
                          {new Date(event.startsAt).toLocaleTimeString([], {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </span>
                        {(event.venue || event.city) && (
                          <span>
                            📍{" "}
                            {[event.venue, event.city]
                              .filter(Boolean)
                              .join(", ")}
                          </span>
                        )}
                        <span>
                          🎟️ {availCap} / {totalCap} tickets available
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 self-end sm:self-center">
                      <Link
                        href={`/organizer/events/${event.id}`}
                        className="btn-v2 btn-v2--outline btn-v2--sm"
                      >
                        Details
                      </Link>
                      <Link
                        href={`/organizer/events/${event.id}/edit`}
                        className="btn-v2 btn-v2--ghost btn-v2--sm"
                      >
                        Edit
                      </Link>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="text-center py-12 px-4 card-v2 bg-paper-alt border-dashed">
              <div className="text-3xl mb-3">🎪</div>
              <h3 className="font-display text-base font-bold text-ink">
                No events created yet
              </h3>
              <p className="text-xs text-ink-muted mt-1 max-w-sm mx-auto">
                Ready to organize your next concert, conference, or workshop? Create your first event now.
              </p>
              <div className="mt-4">
                <Link
                  href="/organizer/events/new"
                  className="btn-v2 btn-v2--primary btn-v2--sm"
                >
                  Create Event
                </Link>
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
