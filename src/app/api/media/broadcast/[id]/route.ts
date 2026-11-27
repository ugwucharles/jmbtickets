import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/**
 * GET /api/media/broadcast/[id]
 * Serves uploaded broadcast banner images over HTTPS with standard image MIME headers
 * so Gmail, Apple Mail, Outlook, and Yahoo render them reliably in HTML emails.
 */
export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const cleanId = (id || "").trim().replace(/\.(jpg|jpeg|png|webp)$/i, "");

  if (!/^[a-f0-9]{12,64}$/i.test(cleanId)) {
    return new NextResponse("Not Found", { status: 404 });
  }

  const setting = await prisma.platformSetting.findUnique({
    where: { key: `broadcast_media_${cleanId.toLowerCase()}` },
    select: { value: true },
  });

  if (!setting?.value || typeof setting.value !== "object") {
    return new NextResponse("Not Found", { status: 404 });
  }

  const record = setting.value as {
    mimeType?: string;
    base64?: string;
  };

  if (!record.base64 || !record.mimeType) {
    return new NextResponse("Not Found", { status: 404 });
  }

  const buffer = Buffer.from(record.base64, "base64");
  return new NextResponse(buffer, {
    status: 200,
    headers: {
      "Content-Type": record.mimeType,
      "Content-Length": String(buffer.length),
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
}
