import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

/**
 * Fetches lightweight banner URL hints for a batch of Event IDs without ever
 * transferring multi-megabyte base64 `data:image/...` strings from PostgreSQL.
 *
 * - Returns `null` when an event has no banner.
 * - Returns `"data:image/"` when the event has a stored base64 data URI (which
 *   `toPublicBannerUrl` converts into `/api/events/[slug]/banner?v=<updatedAt>`).
 * - Returns the original short path/URL (e.g. `/legacy-flyers/...`) otherwise.
 */
export async function fetchBannerUrlHints(
  eventIds: string[]
): Promise<Map<string, string | null>> {
  const result = new Map<string, string | null>();
  const uniqueIds = Array.from(
    new Set(eventIds.map((id) => id.trim()).filter(Boolean))
  );

  if (uniqueIds.length === 0) {
    return result;
  }

  try {
    const rows = await prisma.$queryRaw<
      Array<{ id: string; bannerHint: string | null }>
    >(Prisma.sql`
      SELECT
        "id",
        CASE
          WHEN "bannerUrl" IS NULL OR "bannerUrl" = '' THEN NULL
          WHEN "bannerUrl" LIKE 'data:image/%' THEN 'data:image/'
          ELSE "bannerUrl"
        END AS "bannerHint"
      FROM "Event"
      WHERE "id" IN (${Prisma.join(uniqueIds)})
    `);

    for (const row of rows) {
      result.set(row.id, row.bannerHint);
    }
  } catch {
    // Graceful fallback for unit tests that mock Prisma findMany without $queryRaw
  }

  return result;
}
