/**
 * Rewrites large inline `data:image/...` base64 banner URIs to our immutable,
 * CDN-cached binary endpoint `/api/events/[slug]/banner?v=<updatedAt>` so
 * storefront HTML and public listing JSON stay tiny (~5-20 KB instead of 500+ KB)
 * while images are cached natively by the browser and Vercel Edge CDN.
 */
export function toPublicBannerUrl(
  bannerUrl: string | null | undefined,
  slug: string,
  updatedAt?: Date | string | null
): string | null {
  if (!bannerUrl) return null;
  const trimmed = bannerUrl.trim();
  if (!trimmed) return null;

  if (/^data:image\//i.test(trimmed)) {
    const version =
      updatedAt instanceof Date
        ? updatedAt.getTime()
        : typeof updatedAt === "string"
        ? new Date(updatedAt).getTime()
        : NaN;
    const qs = Number.isFinite(version) ? `?v=${version}` : "";
    return `/api/events/${encodeURIComponent(slug)}/banner${qs}`;
  }

  return trimmed;
}
