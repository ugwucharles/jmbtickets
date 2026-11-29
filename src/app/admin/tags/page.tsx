"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AdminShell, formatNgn } from "@/components/admin/admin-shell";
import {
  DEFAULT_TABLE_PAGE_SIZE,
  paginateRows,
  TablePagination,
} from "@/components/ui/table-pagination";
import { formatCount } from "@/lib/format";

interface TagProductRow {
  id: string;
  name: string;
  badge: string;
  badgeVariant?: "amber" | "neutral" | "positive";
  packLabel: string;
  priceNgn: number;
  image: string;
  description: string;
  totalOrders: number;
  paidOrders: number;
  paidQuantity: number;
  paidRevenueNgn: number;
}

const PRESET_TAG_IMAGES = [
  { label: "Tyvek Style", src: "/images/tags/tag-5.jpeg" },
  { label: "Woven Fabric", src: "/images/tags/tag-4.jpeg" },
  { label: "Color-Coded", src: "/images/tags/tag-6.jpg" },
] as const;

export default function AdminTagsPage() {
  const [tags, setTags] = useState<TagProductRow[]>([]);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Add Tag & Wristband modal state
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [name, setName] = useState("");
  const [badge, setBadge] = useState("");
  const [badgeVariant, setBadgeVariant] = useState<
    "amber" | "neutral" | "positive"
  >("amber");
  const [packLabel, setPackLabel] = useState("Pack of 100 bands");
  const [priceNgn, setPriceNgn] = useState("");
  const [image, setImage] = useState<string>(PRESET_TAG_IMAGES[0].src);
  const [description, setDescription] = useState("");
  const [uploadingImage, setUploadingImage] = useState(false);
  const [saving, setSaving] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);

  const loadTags = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/tags", {
        credentials: "include",
        cache: "no-store",
      });
      const json = await res.json();
      if (json.success) {
        setTags(json.data?.tags || []);
      } else {
        setError(json.error?.message || "Unable to load tag products.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadTags();
  }, [loadTags]);

  const openAddModal = () => {
    setName("");
    setBadge("");
    setBadgeVariant("amber");
    setPackLabel("Pack of 100 bands");
    setPriceNgn("");
    setImage(PRESET_TAG_IMAGES[0].src);
    setDescription("");
    setAddError(null);
    setAddModalOpen(true);
  };

  const handleImageUpload = async (file: File | null) => {
    if (!file) return;
    setUploadingImage(true);
    setAddError(null);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () =>
          typeof reader.result === "string"
            ? resolve(reader.result)
            : reject(new Error("Could not read image file."));
        reader.onerror = () => reject(new Error("Could not read image file."));
        reader.readAsDataURL(file);
      });
      const res = await fetch("/api/organizer/events/banner", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dataUrl }),
      });
      const json = await res.json();
      if (!res.ok || !json.success || !json.data?.bannerUrl) {
        throw new Error(
          json.error?.message || "Unable to upload product image."
        );
      }
      setImage(json.data.bannerUrl);
    } catch (err) {
      setAddError(err instanceof Error ? err.message : "Image upload failed.");
    } finally {
      setUploadingImage(false);
    }
  };

  const handleAddTag = async (e: React.FormEvent) => {
    e.preventDefault();
    setAddError(null);
    setFeedback(null);

    const parsedPrice = Number(priceNgn);
    if (!Number.isFinite(parsedPrice) || parsedPrice < 100) {
      setAddError("Please enter a valid unit price of at least ₦100.");
      return;
    }

    setSaving(true);
    try {
      const res = await fetch("/api/admin/tags", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          badge: badge.trim(),
          badgeVariant,
          packLabel: packLabel.trim(),
          priceNgn: Math.round(parsedPrice),
          image: image.trim(),
          description: description.trim(),
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(
          json.error?.message || "Unable to add tag & wristband product."
        );
      }
      setFeedback(
        `Added "${json.data?.tag?.name || name.trim()}" to Tags & Wristbands.`
      );
      setAddModalOpen(false);
      await loadTags();
    } catch (err) {
      setAddError(err instanceof Error ? err.message : "Network error");
    } finally {
      setSaving(false);
    }
  };

  const pagedTags = paginateRows(tags, page, DEFAULT_TABLE_PAGE_SIZE);

  return (
    <AdminShell
      title="Tags & Wristbands"
      description={
        <div className="space-y-1.5">
          <p>
            Active event access tag products with live order volume and revenue.
          </p>
          <button
            type="button"
            onClick={openAddModal}
            className="inline-flex items-center gap-1 text-sm font-semibold text-accent hover:text-accent-hover hover:underline cursor-pointer"
          >
            + Add Tag &amp; Wristbands
          </button>
        </div>
      }
    >
      {error && (
        <div className="p-4 rounded-sm bg-critical/10 border border-critical/30 text-sm text-critical">
          {error}
        </div>
      )}

      {feedback && (
        <div className="p-4 rounded-sm bg-positive-soft border border-positive/30 text-sm text-positive">
          {feedback}
        </div>
      )}

      <div className="card-v2 bg-paper overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[960px] text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-line bg-paper-alt text-[11px] font-bold uppercase tracking-wider text-ink-muted">
                <th className="py-3 px-4 min-w-[340px]">Tag Product</th>
                <th className="py-3 px-4 whitespace-nowrap">Pack</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">
                  Unit Price
                </th>
                <th className="py-3 px-4 text-right whitespace-nowrap">
                  Total Orders
                </th>
                <th className="py-3 px-4 text-right whitespace-nowrap">
                  Paid Packs
                </th>
                <th className="py-3 px-4 text-right whitespace-nowrap">
                  Paid Revenue
                </th>
                <th className="py-3 px-4 text-right whitespace-nowrap">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {loading ? (
                [1, 2, 3].map((i) => (
                  <tr key={i} className="animate-pulse">
                    <td colSpan={7} className="py-4 px-4">
                      <div className="h-8 bg-paper-deep rounded w-full" />
                    </td>
                  </tr>
                ))
              ) : tags.length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
                    className="py-12 px-4 text-center text-ink-muted"
                  >
                    No tag products configured.
                  </td>
                </tr>
              ) : (
                pagedTags.items.map((tag) => (
                  <tr
                    key={tag.id}
                    className="hover:bg-paper-alt/60 transition-colors"
                  >
                    <td className="py-3.5 px-4 min-w-[340px]">
                      <div className="flex items-center gap-3.5">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={tag.image}
                          alt={tag.name}
                          className="w-12 h-12 rounded-md object-cover border border-line shrink-0"
                        />
                        <div className="min-w-0 space-y-1">
                          <p className="font-semibold text-ink leading-snug">
                            {tag.name}
                          </p>
                          <span
                            className={`badge-v2 badge-v2--${
                              tag.badgeVariant || "amber"
                            } inline-flex whitespace-nowrap`}
                          >
                            {tag.badge}
                          </span>
                        </div>
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-ink-soft whitespace-nowrap">
                      {tag.packLabel}
                    </td>
                    <td className="py-3.5 px-4 text-right font-bold text-ink tabular-nums whitespace-nowrap">
                      {formatNgn(tag.priceNgn)}
                    </td>
                    <td className="py-3.5 px-4 text-right text-ink tabular-nums whitespace-nowrap">
                      {formatCount(tag.totalOrders)}
                    </td>
                    <td className="py-3.5 px-4 text-right font-semibold text-positive tabular-nums whitespace-nowrap">
                      {formatCount(tag.paidQuantity)}
                    </td>
                    <td className="py-3.5 px-4 text-right font-bold text-ink tabular-nums whitespace-nowrap">
                      {formatNgn(tag.paidRevenueNgn)}
                    </td>
                    <td className="py-3.5 px-4 text-right whitespace-nowrap">
                      <Link
                        href={`/tags/order?product=${encodeURIComponent(tag.id)}`}
                        className="text-xs font-bold text-accent hover:underline"
                      >
                        Storefront →
                      </Link>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        {!loading && (
          <TablePagination
            page={pagedTags.page}
            totalPages={pagedTags.totalPages}
            total={pagedTags.total}
            pageSize={pagedTags.pageSize}
            onPageChange={setPage}
            itemLabel="tags"
            variant="footer"
          />
        )}
      </div>

      {/* Add Tag & Wristbands Modal */}
      {addModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-ink/50 backdrop-blur-xs">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="add-tag-modal-title"
            className="w-full max-w-lg max-h-[90vh] overflow-y-auto card-v2 bg-paper p-6 shadow-2xl border border-line-strong space-y-4"
          >
            <div className="flex items-start justify-between gap-3 border-b border-line pb-3">
              <div>
                <h2
                  id="add-tag-modal-title"
                  className="font-display text-lg font-bold text-ink"
                >
                  Add Tag &amp; Wristbands
                </h2>
                <p className="text-xs text-ink-muted mt-0.5">
                  New products appear immediately in the admin catalog, homepage,
                  and online wristband storefront.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAddModalOpen(false)}
                className="text-ink-muted hover:text-ink font-bold cursor-pointer"
                aria-label="Close modal"
              >
                ✕
              </button>
            </div>

            {addError && (
              <div className="p-3 rounded-sm bg-critical/10 border border-critical/30 text-xs text-critical">
                {addError}
              </div>
            )}

            <form
              onSubmit={(e) => void handleAddTag(e)}
              className="space-y-4"
            >
              <div>
                <label htmlFor="tag-name" className="label-v2 text-xs">
                  Tag Product Name *
                </label>
                <input
                  id="tag-name"
                  type="text"
                  required
                  minLength={2}
                  maxLength={100}
                  autoFocus
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Silicone VIP Wristbands"
                  className="field-v2 bg-paper text-sm"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="tag-badge" className="label-v2 text-xs">
                    Badge Label *
                  </label>
                  <input
                    id="tag-badge"
                    type="text"
                    required
                    minLength={2}
                    maxLength={40}
                    value={badge}
                    onChange={(e) => setBadge(e.target.value)}
                    placeholder="e.g. VIP & Backstage"
                    className="field-v2 bg-paper text-sm"
                  />
                </div>

                <div>
                  <label
                    htmlFor="tag-badge-variant"
                    className="label-v2 text-xs"
                  >
                    Badge Color
                  </label>
                  <select
                    id="tag-badge-variant"
                    value={badgeVariant}
                    onChange={(e) =>
                      setBadgeVariant(
                        e.target.value as "amber" | "neutral" | "positive"
                      )
                    }
                    className="field-v2 bg-paper text-sm"
                  >
                    <option value="amber">Gold (Amber)</option>
                    <option value="neutral">Neutral</option>
                    <option value="positive">Green (Positive)</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="tag-pack" className="label-v2 text-xs">
                    Pack Size Label *
                  </label>
                  <input
                    id="tag-pack"
                    type="text"
                    required
                    minLength={2}
                    maxLength={60}
                    value={packLabel}
                    onChange={(e) => setPackLabel(e.target.value)}
                    placeholder="e.g. Pack of 100 bands"
                    className="field-v2 bg-paper text-sm"
                  />
                </div>

                <div>
                  <label htmlFor="tag-price" className="label-v2 text-xs">
                    Unit Price (NGN) *
                  </label>
                  <input
                    id="tag-price"
                    type="number"
                    required
                    min={100}
                    step={100}
                    value={priceNgn}
                    onChange={(e) => setPriceNgn(e.target.value)}
                    placeholder="e.g. 15000"
                    className="field-v2 bg-paper text-sm"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <label className="label-v2 text-xs">Product Photo</label>
                <div className="flex items-center gap-3">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={image || PRESET_TAG_IMAGES[0].src}
                    alt="Tag preview"
                    className="w-16 h-16 rounded-md object-cover border border-line shrink-0 bg-paper-alt"
                  />
                  <div className="flex-1 space-y-2">
                    <div className="flex flex-wrap gap-1.5">
                      {PRESET_TAG_IMAGES.map((preset) => (
                        <button
                          key={preset.src}
                          type="button"
                          onClick={() => setImage(preset.src)}
                          className={`px-2.5 py-1 rounded-sm text-[11px] font-semibold border transition-colors cursor-pointer ${
                            image === preset.src
                              ? "bg-ink text-white border-ink"
                              : "bg-paper-alt text-ink-soft border-line hover:border-line-strong"
                          }`}
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>
                    <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-accent hover:underline cursor-pointer">
                      <span>
                        {uploadingImage
                          ? "Uploading photo..."
                          : "Or upload custom image (JPG/PNG/WebP)"}
                      </span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        disabled={uploadingImage}
                        onChange={(e) =>
                          void handleImageUpload(e.target.files?.[0] ?? null)
                        }
                        className="sr-only"
                      />
                    </label>
                  </div>
                </div>
              </div>

              <div>
                <label htmlFor="tag-description" className="label-v2 text-xs">
                  Description *
                </label>
                <textarea
                  id="tag-description"
                  required
                  minLength={5}
                  maxLength={400}
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Describe wristband material, security lock, printing options, and best event use case..."
                  className="field-v2 bg-paper text-sm resize-y"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-line">
                <button
                  type="button"
                  disabled={saving || uploadingImage}
                  onClick={() => setAddModalOpen(false)}
                  className="btn-v2 btn-v2--outline btn-v2--sm"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving || uploadingImage}
                  className="btn-v2 btn-v2--primary btn-v2--sm"
                >
                  {saving ? "Adding..." : "Add Tag & Wristbands"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AdminShell>
  );
}
