"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Navbar } from "@/components/navigation/navbar";

interface TicketTypeRow {
  name: string;
  description: string;
  price: number;
  totalCapacity: number;
  minPerBooking: number;
  maxPerBooking: number;
}

export default function CreateEventPage() {
  const router = useRouter();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Form states
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("Concert");
  const [description, setDescription] = useState("");
  const [bannerUrl, setBannerUrl] = useState("");
  const [currency, setCurrency] = useState("USD");
  const [status, setStatus] = useState<"DRAFT" | "PUBLISHED">("DRAFT");

  // Dates
  const [startsAt, setStartsAt] = useState("");
  const [endsAt, setEndsAt] = useState("");

  // Location
  const [isOnline, setIsOnline] = useState(false);
  const [venue, setVenue] = useState("");
  const [address, setAddress] = useState("");
  const [city, setCity] = useState("");
  const [country, setCountry] = useState("");
  const [onlineStreamUrl, setOnlineStreamUrl] = useState("");

  // Initial Ticket Types
  const [ticketTypes, setTicketTypes] = useState<TicketTypeRow[]>([
    {
      name: "General Admission",
      description: "Standard entry ticket",
      price: 25,
      totalCapacity: 100,
      minPerBooking: 1,
      maxPerBooking: 10,
    },
  ]);

  const addTicketType = () => {
    setTicketTypes([
      ...ticketTypes,
      {
        name: "VIP",
        description: "Priority access and seating",
        price: 75,
        totalCapacity: 50,
        minPerBooking: 1,
        maxPerBooking: 5,
      },
    ]);
  };

  const removeTicketType = (index: number) => {
    if (ticketTypes.length <= 1) return;
    setTicketTypes(ticketTypes.filter((_, i) => i !== index));
  };

  const updateTicketType = (
    index: number,
    field: keyof TicketTypeRow,
    value: string | number
  ) => {
    const updated = [...ticketTypes];
    updated[index] = { ...updated[index], [field]: value };
    setTicketTypes(updated);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      if (new Date(endsAt) <= new Date(startsAt)) {
        throw new Error("Event end time must be after the start time.");
      }

      if (!isOnline && !venue.trim()) {
        throw new Error("Venue name is required for in-person events.");
      }

      if (isOnline && !onlineStreamUrl.trim()) {
        throw new Error(
          "Online streaming URL is required for virtual events."
        );
      }

      const payload = {
        title,
        category,
        description: description.trim() || undefined,
        bannerUrl: bannerUrl.trim() || undefined,
        currency,
        status,
        startsAt: new Date(startsAt).toISOString(),
        endsAt: new Date(endsAt).toISOString(),
        isOnline,
        venue: isOnline ? undefined : venue.trim() || undefined,
        address: isOnline ? undefined : address.trim() || undefined,
        city: isOnline ? undefined : city.trim() || undefined,
        country: isOnline ? undefined : country.trim() || undefined,
        onlineStreamUrl: isOnline ? onlineStreamUrl.trim() || undefined : undefined,
        ticketTypes: ticketTypes.map((t) => ({
          name: t.name,
          description: t.description.trim() || undefined,
          price: t.price,
          currency,
          totalCapacity: t.totalCapacity,
          minPerBooking: t.minPerBooking,
          maxPerBooking: t.maxPerBooking,
        })),
      };

      const res = await fetch("/api/organizer/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const json = await res.json();

      if (!json.success) {
        throw new Error(json.error?.message || "Failed to create event.");
      }

      router.push(`/organizer/events/${json.data.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Submission failed.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-paper text-ink-soft flex flex-col">
      <Navbar />

      <main className="flex-1 v2-container py-8 sm:py-12 max-w-4xl mx-auto space-y-8">
        <div className="pb-6 border-b border-line">
          <div className="flex items-center gap-2 text-xs text-ink-muted mb-2">
            <Link href="/organizer/events" className="hover:text-ink font-semibold">
              ← Events Management
            </Link>
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-ink">
            Create New Event
          </h1>
          <p className="text-sm text-ink-muted mt-1">
            Configure your event overview, schedule, location, and initial ticket tiers.
          </p>
        </div>

        {error && (
          <div className="p-4 rounded-sm bg-critical/10 border border-critical/30 text-sm text-critical">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-8">
          {/* Section 1: Basic Information */}
          <div className="card-v2 bg-paper p-6 sm:p-8 space-y-5">
            <h2 className="font-display text-base font-bold text-ink flex items-center gap-2.5">
              <span className="w-6 h-6 rounded-full bg-amber text-ink font-bold inline-flex items-center justify-center text-xs">
                1
              </span>
              Event Overview
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <label className="label-v2">
                  Event Title *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Summer Music Festival 2026"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="field-v2 bg-paper"
                />
              </div>

              <div>
                <label className="label-v2">
                  Category *
                </label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="field-v2 bg-paper"
                >
                  <option value="Concert">Concert / Live Music</option>
                  <option value="Conference">Conference / Summit</option>
                  <option value="Festival">Festival / Cultural</option>
                  <option value="Workshop">Workshop / Masterclass</option>
                  <option value="Sports">Sports / Fitness</option>
                  <option value="Networking">Networking / Meetup</option>
                  <option value="General">General Admission</option>
                </select>
              </div>

              <div>
                <label className="label-v2">
                  Currency *
                </label>
                <select
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value)}
                  className="field-v2 bg-paper"
                >
                  <option value="USD">USD ($)</option>
                  <option value="EUR">EUR (€)</option>
                  <option value="GBP">GBP (£)</option>
                  <option value="NGN">NGN (₦)</option>
                  <option value="GHS">GHS (GH₵)</option>
                  <option value="KES">KES (KSh)</option>
                </select>
              </div>

              <div className="sm:col-span-2">
                <label className="label-v2">
                  Event Description
                </label>
                <textarea
                  rows={4}
                  placeholder="Describe your event schedule, performers, special perks, and venue policies..."
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="field-v2 bg-paper"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="label-v2">
                  Event Banner URL
                </label>
                <input
                  type="url"
                  placeholder="https://images.unsplash.com/photo-..."
                  value={bannerUrl}
                  onChange={(e) => setBannerUrl(e.target.value)}
                  className="field-v2 bg-paper"
                />
              </div>
            </div>
          </div>

          {/* Section 2: Date & Time */}
          <div className="card-v2 bg-paper p-6 sm:p-8 space-y-5">
            <h2 className="font-display text-base font-bold text-ink flex items-center gap-2.5">
              <span className="w-6 h-6 rounded-full bg-amber text-ink font-bold inline-flex items-center justify-center text-xs">
                2
              </span>
              Date & Schedule
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="label-v2">
                  Starts At *
                </label>
                <input
                  type="datetime-local"
                  required
                  value={startsAt}
                  onChange={(e) => setStartsAt(e.target.value)}
                  className="field-v2 bg-paper"
                />
              </div>

              <div>
                <label className="label-v2">
                  Ends At *
                </label>
                <input
                  type="datetime-local"
                  required
                  value={endsAt}
                  onChange={(e) => setEndsAt(e.target.value)}
                  className="field-v2 bg-paper"
                />
              </div>
            </div>
          </div>

          {/* Section 3: Location / Stream */}
          <div className="card-v2 bg-paper p-6 sm:p-8 space-y-5">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-bold text-ink flex items-center gap-2.5">
                <span className="w-6 h-6 rounded-full bg-amber text-ink font-bold inline-flex items-center justify-center text-xs">
                  3
                </span>
                Event Location
              </h2>

              <label className="flex items-center gap-2 cursor-pointer text-xs font-semibold text-ink">
                <input
                  type="checkbox"
                  checked={isOnline}
                  onChange={(e) => setIsOnline(e.target.checked)}
                  className="rounded-xs text-amber focus:ring-0"
                />
                Virtual / online stream
              </label>
            </div>

            {isOnline ? (
              <div>
                <label className="label-v2">
                  Online Stream URL / Webinar Link *
                </label>
                <input
                  type="url"
                  placeholder="https://zoom.us/j/... or https://youtube.com/live/..."
                  value={onlineStreamUrl}
                  onChange={(e) => setOnlineStreamUrl(e.target.value)}
                  className="field-v2 bg-paper"
                />
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label className="label-v2">
                    Venue Name *
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Grand Exhibition Hall, Center Park"
                    value={venue}
                    onChange={(e) => setVenue(e.target.value)}
                    className="field-v2 bg-paper"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="label-v2">
                    Street Address
                  </label>
                  <input
                    type="text"
                    placeholder="123 Main Boulevard, Suite 400"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    className="field-v2 bg-paper"
                  />
                </div>

                <div>
                  <label className="label-v2">
                    City
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Lagos, London, New York"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="field-v2 bg-paper"
                  />
                </div>

                <div>
                  <label className="label-v2">
                    Country
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. United States, Nigeria, United Kingdom"
                    value={country}
                    onChange={(e) => setCountry(e.target.value)}
                    className="field-v2 bg-paper"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Section 4: Initial Ticket Tiers */}
          <div className="card-v2 bg-paper p-6 sm:p-8 space-y-5">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="font-display text-base font-bold text-ink flex items-center gap-2.5">
                  <span className="w-6 h-6 rounded-full bg-amber text-ink font-bold inline-flex items-center justify-center text-xs">
                    4
                  </span>
                  Initial Ticket Tiers
                </h2>
                <p className="text-xs text-ink-muted mt-0.5">
                  Define at least one ticket category. You can add more later.
                </p>
              </div>

              <button
                type="button"
                onClick={addTicketType}
                className="btn-v2 btn-v2--outline btn-v2--sm"
              >
                + Add Another Tier
              </button>
            </div>

            <div className="space-y-4">
              {ticketTypes.map((tier, idx) => (
                <div
                  key={idx}
                  className="p-4 rounded-sm bg-paper-alt border border-line space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-ink uppercase tracking-wider">
                      Tier #{idx + 1}
                    </span>
                    {ticketTypes.length > 1 && (
                      <button
                        type="button"
                        onClick={() => removeTicketType(idx)}
                        className="text-xs text-critical hover:underline cursor-pointer"
                      >
                        Remove Tier
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="sm:col-span-2">
                      <label className="label-v2 text-xs">
                        Tier Name *
                      </label>
                      <input
                        type="text"
                        required
                        placeholder="e.g. Early Bird, VIP, Regular"
                        value={tier.name}
                        onChange={(e) =>
                          updateTicketType(idx, "name", e.target.value)
                        }
                        className="field-v2 bg-paper text-xs py-2"
                      />
                    </div>

                    <div>
                      <label className="label-v2 text-xs">
                        Price ({currency}) *
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        required
                        value={tier.price}
                        onChange={(e) =>
                          updateTicketType(
                            idx,
                            "price",
                            parseFloat(e.target.value) || 0
                          )
                        }
                        className="field-v2 bg-paper text-xs py-2"
                      />
                    </div>

                    <div>
                      <label className="label-v2 text-xs">
                        Total Capacity *
                      </label>
                      <input
                        type="number"
                        min="1"
                        required
                        value={tier.totalCapacity}
                        onChange={(e) =>
                          updateTicketType(
                            idx,
                            "totalCapacity",
                            parseInt(e.target.value, 10) || 1
                          )
                        }
                        className="field-v2 bg-paper text-xs py-2"
                      />
                    </div>

                    <div>
                      <label className="label-v2 text-xs">
                        Max Per Booking
                      </label>
                      <input
                        type="number"
                        min="1"
                        value={tier.maxPerBooking}
                        onChange={(e) =>
                          updateTicketType(
                            idx,
                            "maxPerBooking",
                            parseInt(e.target.value, 10) || 10
                          )
                        }
                        className="field-v2 bg-paper text-xs py-2"
                      />
                    </div>

                    <div className="sm:col-span-3">
                      <label className="label-v2 text-xs">
                        Perks / Description
                      </label>
                      <input
                        type="text"
                        placeholder="e.g. Free drink voucher, priority entry"
                        value={tier.description}
                        onChange={(e) =>
                          updateTicketType(idx, "description", e.target.value)
                        }
                        className="field-v2 bg-paper text-xs py-2"
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Action Bar */}
          <div className="flex items-center justify-between pt-4 border-t border-line">
            <Link
              href="/organizer/events"
              className="btn-v2 btn-v2--ghost"
            >
              Cancel
            </Link>

            <div className="flex items-center gap-3">
              <button
                type="submit"
                onClick={() => setStatus("DRAFT")}
                disabled={submitting}
                className="btn-v2 btn-v2--outline"
              >
                Save as Draft
              </button>

              <button
                type="submit"
                onClick={() => setStatus("PUBLISHED")}
                disabled={submitting}
                className="btn-v2 btn-v2--primary"
              >
                {submitting ? "Publishing..." : "Publish Event"}
              </button>
            </div>
          </div>
        </form>
      </main>
    </div>
  );
}
