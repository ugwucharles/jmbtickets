import { revalidatePath } from "next/cache";

/**
 * Best-effort on-demand ISR cache invalidation for public storefront routes.
 * Wrapped in try/catch so unit/integration tests executing outside a Next.js
 * request context never fail.
 */
export function revalidateStorefrontPaths(slug?: string | null): void {
  try {
    revalidatePath("/");
    revalidatePath("/events");
    revalidatePath("/tags/order");
    if (slug && slug.trim()) {
      revalidatePath(`/events/${encodeURIComponent(slug.trim())}`);
    }
  } catch {
    // Ignore when invoked outside Next.js server request context (e.g. CLI/tests)
  }
}
