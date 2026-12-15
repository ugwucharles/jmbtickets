import fs from "fs/promises";
import path from "path";
import { NextRequest, NextResponse } from "next/server";
import { EventStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_WHATSAPP_BYTES = 260 * 1024; // Keep well under WhatsApp's ~300KB thumbnail limit

function inferMimeFromPath(filePath: string): string {
  const lower = filePath.toLowerCase();
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".gif")) return "image/gif";
  return "image/png";
}

async function readPublicFileSafe(relativePath: string): Promise<Buffer | null> {
  try {
    const publicRoot = path.resolve(process.cwd(), "public");
    const cleaned = relativePath.replace(/^\/+/, "");
    const target = path.resolve(publicRoot, cleaned);
    if (!target.startsWith(publicRoot + path.sep) && target !== publicRoot) {
      return null;
    }
    return await fs.readFile(target);
  } catch {
    return null;
  }
}

async function loadBannerBuffer(
  bannerUrl: string | null | undefined,
  origin: string
): Promise<{ buffer: Buffer; contentType: string } | null> {
  if (bannerUrl) {
    const trimmed = bannerUrl.trim();

    // 1. Uploaded base64 data URI (e.g. data:image/png;base64,...)
    const dataMatch = trimmed.match(
      /^data:(image\/(?:jpeg|jpg|png|webp|gif));base64,([A-Za-z0-9+/=\s]+)$/i
    );
    if (dataMatch) {
      const mime =
        dataMatch[1].toLowerCase() === "image/jpg"
          ? "image/jpeg"
          : dataMatch[1].toLowerCase();
      const buf = Buffer.from(dataMatch[2].replace(/\s+/g, ""), "base64");
      if (buf.byteLength > 0) {
        return { buffer: buf, contentType: mime };
      }
    }

    // 2. Local public asset path (e.g. /legacy-flyers/1791392938.png)
    if (trimmed.startsWith("/") && !trimmed.startsWith("//")) {
      const localBuf = await readPublicFileSafe(trimmed);
      if (localBuf && localBuf.byteLength > 0) {
        return { buffer: localBuf, contentType: inferMimeFromPath(trimmed) };
      }
      // Fallback: fetch from own origin if static file lives on CDN rather than lambda disk
      try {
        const res = await fetch(new URL(trimmed, origin).toString(), {
          signal: AbortSignal.timeout(5000),
        });
        if (res.ok) {
          const arr = await res.arrayBuffer();
          if (arr.byteLength > 0) {
            return {
              buffer: Buffer.from(arr),
              contentType: res.headers.get("content-type") || inferMimeFromPath(trimmed),
            };
          }
        }
      } catch {
        // fall through to brand fallback
      }
    }

    // 3. External HTTPS/HTTP image URL
    if (/^https?:\/\//i.test(trimmed)) {
      try {
        const res = await fetch(trimmed, {
          signal: AbortSignal.timeout(5000),
        });
        if (res.ok) {
          const ct = res.headers.get("content-type") || "";
          if (ct.toLowerCase().startsWith("image/")) {
            const arr = await res.arrayBuffer();
            if (arr.byteLength > 0 && arr.byteLength <= 10 * 1024 * 1024) {
              return { buffer: Buffer.from(arr), contentType: ct.split(";")[0] };
            }
          }
        }
      } catch {
        // fall through to brand fallback
      }
    }
  }

  // Fallback: JMBTickets social share card
  const fallback =
    (await readPublicFileSafe("/brand/og-share.png")) ||
    (await readPublicFileSafe("/brand/icon-512.png")) ||
    (await readPublicFileSafe("/apple-touch-icon.png"));
  if (fallback) {
    return { buffer: fallback, contentType: "image/png" };
  }
  return null;
}

async function optimizeForSocialPreview(
  raw: Buffer,
  originalContentType: string
): Promise<{ buffer: Buffer; contentType: string }> {
  try {
    const sharpModule = await import("sharp");
    const sharp = sharpModule.default;

    // First pass: crisp progressive JPEG preserving full flyer artwork (no cropping)
    let optimized = await sharp(raw)
      .rotate()
      .resize(1000, 1000, { fit: "inside", withoutEnlargement: true })
      .flatten({ background: { r: 17, g: 17, b: 17 } })
      .jpeg({ quality: 78, progressive: true, mozjpeg: true })
      .toBuffer();

    // Second pass if still over WhatsApp's ~300KB thumbnail comfort threshold
    if (optimized.byteLength > MAX_WHATSAPP_BYTES) {
      optimized = await sharp(raw)
        .rotate()
        .resize(760, 760, { fit: "inside", withoutEnlargement: true })
        .flatten({ background: { r: 17, g: 17, b: 17 } })
        .jpeg({ quality: 64, progressive: true, mozjpeg: true })
        .toBuffer();
    }

    return { buffer: optimized, contentType: "image/jpeg" };
  } catch {
    return { buffer: raw, contentType: originalContentType };
  }
}

/**
 * GET /api/events/[idOrSlug]/og-image
 * Serves a WhatsApp/Open Graph friendly compressed HTTPS flyer image for any published event
 * (works for both migrated /legacy-flyers/* assets and organizer-uploaded base64 data URIs).
 */
export async function GET(
  req: NextRequest,
  context: { params: Promise<{ idOrSlug: string }> }
) {
  const { idOrSlug } = await context.params;
  const identifier = decodeURIComponent(idOrSlug || "").trim();

  let bannerUrl: string | null = null;
  if (identifier) {
    try {
      const event = await prisma.event.findFirst({
        where: {
          status: { in: [EventStatus.PUBLISHED, EventStatus.COMPLETED] },
          OR: [{ slug: identifier }, { id: identifier }],
        },
        select: { bannerUrl: true },
      });
      bannerUrl = event?.bannerUrl ?? null;
    } catch {
      bannerUrl = null;
    }
  }

  const origin = req.nextUrl.origin;
  const loaded = await loadBannerBuffer(bannerUrl, origin);
  if (!loaded) {
    return new NextResponse("Not Found", { status: 404 });
  }

  const finalImage = await optimizeForSocialPreview(
    loaded.buffer,
    loaded.contentType
  );

  return new NextResponse(new Uint8Array(finalImage.buffer), {
    status: 200,
    headers: {
      "Content-Type": finalImage.contentType,
      "Content-Length": String(finalImage.buffer.byteLength),
      "Cache-Control":
        "public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
