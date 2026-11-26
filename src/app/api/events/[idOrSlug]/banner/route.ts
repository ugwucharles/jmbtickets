import { NextRequest, NextResponse } from "next/server";
import { EventStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/events/[idOrSlug]/banner
 * Serves an event's stored base64 flyer image as binary image bytes with
 * aggressive Edge CDN & browser caching (keyed by `?v=<updatedAt>`).
 */
export async function GET(
  req: NextRequest,
  context: { params: Promise<{ idOrSlug: string }> }
) {
  const { idOrSlug } = await context.params;
  const identifier = decodeURIComponent(idOrSlug || "").trim();

  if (!identifier) {
    return new NextResponse("Not Found", { status: 404 });
  }

  const event = await prisma.event.findFirst({
    where: {
      status: { in: [EventStatus.PUBLISHED, EventStatus.COMPLETED] },
      OR: [{ slug: identifier }, { id: identifier }],
    },
    select: {
      bannerUrl: true,
    },
  });

  const rawBanner = event?.bannerUrl?.trim();
  if (!rawBanner) {
    return new NextResponse("Not Found", { status: 404 });
  }

  const dataMatch = rawBanner.match(
    /^data:(image\/(?:jpeg|jpg|png|webp|gif));base64,([A-Za-z0-9+/=\s]+)$/i
  );

  if (dataMatch) {
    const mime =
      dataMatch[1].toLowerCase() === "image/jpg"
        ? "image/jpeg"
        : dataMatch[1].toLowerCase();
    const buf = Buffer.from(dataMatch[2].replace(/\s+/g, ""), "base64");
    const hasVersion = Boolean(req.nextUrl.searchParams.get("v"));

    return new NextResponse(new Uint8Array(buf), {
      status: 200,
      headers: {
        "Content-Type": mime,
        "Content-Length": String(buf.byteLength),
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": hasVersion
          ? "public, max-age=31536000, s-maxage=31536000, immutable"
          : "public, max-age=300, s-maxage=3600, stale-while-revalidate=86400",
      },
    });
  }

  if (rawBanner.startsWith("/") && !rawBanner.startsWith("//")) {
    return NextResponse.redirect(new URL(rawBanner, req.nextUrl.origin), 307);
  }

  if (/^https?:\/\//i.test(rawBanner)) {
    return NextResponse.redirect(rawBanner, 307);
  }

  return new NextResponse("Not Found", { status: 404 });
}
