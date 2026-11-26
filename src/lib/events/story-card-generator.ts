import { formatEventDate, formatEventTime } from "@/lib/format";

export interface StoryCardInput {
  title: string;
  slug: string;
  category?: string | null;
  startsAt: string;
  location?: string | null;
  organizerName?: string | null;
  bannerUrl?: string | null;
}

export interface GeneratedStoryCard {
  file: File;
  previewUrl: string;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load image: ${src}`));
    img.src = src;
  });
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function drawCoverImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number,
  y: number,
  w: number,
  h: number
) {
  const imgRatio = img.naturalWidth / Math.max(1, img.naturalHeight);
  const boxRatio = w / Math.max(1, h);
  let sx = 0;
  let sy = 0;
  let sw = img.naturalWidth;
  let sh = img.naturalHeight;

  if (imgRatio > boxRatio) {
    sw = img.naturalHeight * boxRatio;
    sx = (img.naturalWidth - sw) / 2;
  } else {
    sh = img.naturalWidth / boxRatio;
    sy = (img.naturalHeight - sh) / 2;
  }

  ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = "";

  for (let i = 0; i < words.length; i++) {
    const candidate = current ? `${current} ${words[i]}` : words[i];
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) {
        lines.push(current);
        current = words[i];
      } else {
        // Single long word fallback
        lines.push(candidate.slice(0, 24) + "…");
        current = "";
      }
      if (lines.length === maxLines - 1) {
        const rest = [current, ...words.slice(i + 1)]
          .filter(Boolean)
          .join(" ");
        if (rest) {
          let trimmed = rest;
          while (
            trimmed.length > 3 &&
            ctx.measureText(`${trimmed}…`).width > maxWidth
          ) {
            trimmed = trimmed.slice(0, -1);
          }
          lines.push(
            trimmed.length < rest.length ? `${trimmed.trimEnd()}…` : trimmed
          );
        }
        return lines;
      }
    }
  }

  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  return lines;
}

/**
 * Generates a high-resolution 1080x1920 JMBTicket Event Story Card PNG
 * suitable for sharing directly into Instagram Stories / Feed or Snapchat.
 */
export async function generateEventStoryCard(
  input: StoryCardInput
): Promise<GeneratedStoryCard> {
  const width = 1080;
  const height = 1920;

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Canvas rendering is unavailable on this device.");
  }

  // Prefer same-origin banner first, then same-origin OG proxy so Canvas is never CORS-tainted
  const candidateSources: string[] = [];
  if (input.bannerUrl && input.bannerUrl.startsWith("/")) {
    candidateSources.push(input.bannerUrl);
  }
  candidateSources.push(
    `/api/events/${encodeURIComponent(input.slug)}/og-image`
  );
  if (input.bannerUrl && /^https?:\/\//i.test(input.bannerUrl)) {
    candidateSources.push(input.bannerUrl);
  }

  let flyerImg: HTMLImageElement | null = null;
  for (const src of candidateSources) {
    try {
      flyerImg = await loadImage(src);
      break;
    } catch {
      // Try next fallback source
    }
  }

  let logoImg: HTMLImageElement | null = null;
  try {
    logoImg = await loadImage("/brand/logo.png");
  } catch {
    // Text fallback below
  }

  // 1. Deep obsidian canvas base
  ctx.fillStyle = "#09090b";
  ctx.fillRect(0, 0, width, height);

  // 2. Soft blurred flyer backdrop for cinematic ambient glow
  if (flyerImg) {
    ctx.save();
    ctx.filter = "blur(44px) brightness(0.42) saturate(1.25)";
    drawCoverImage(ctx, flyerImg, -80, -80, width + 160, height + 160);
    ctx.restore();
  }

  // Ambient gold spotlight + vignette
  const goldGlow = ctx.createRadialGradient(
    width * 0.5,
    height * 0.22,
    40,
    width * 0.5,
    height * 0.35,
    width * 0.85
  );
  goldGlow.addColorStop(0, "rgba(245, 185, 60, 0.22)");
  goldGlow.addColorStop(0.55, "rgba(9, 9, 11, 0.52)");
  goldGlow.addColorStop(1, "rgba(9, 9, 11, 0.92)");
  ctx.fillStyle = goldGlow;
  ctx.fillRect(0, 0, width, height);

  // 3. Top JMBTicket Brand Mark
  if (logoImg && logoImg.naturalWidth > 0) {
    const logoH = 56;
    const logoW = (logoImg.naturalWidth / logoImg.naturalHeight) * logoH;
    ctx.drawImage(logoImg, (width - logoW) / 2, 110, logoW, logoH);
  } else {
    ctx.fillStyle = "#f5b93c";
    ctx.font = "800 44px system-ui, -apple-system, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("JMBTICKET", width / 2, 152);
  }

  // 4. Center Elevated Story Card
  const cardX = 80;
  const cardY = 220;
  const cardW = width - 160; // 920px
  const cardH = 1360;
  const cardR = 44;

  // Card drop shadow
  ctx.save();
  ctx.shadowColor = "rgba(0, 0, 0, 0.6)";
  ctx.shadowBlur = 70;
  ctx.shadowOffsetY = 30;
  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, cardR);
  ctx.fillStyle = "#141418";
  ctx.fill();
  ctx.restore();

  // Clip inside card
  ctx.save();
  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, cardR);
  ctx.clip();

  // Flyer hero top portion (820px tall)
  const flyerH = 820;
  if (flyerImg) {
    drawCoverImage(ctx, flyerImg, cardX, cardY, cardW, flyerH);
  } else {
    const fallbackGrad = ctx.createLinearGradient(
      cardX,
      cardY,
      cardX + cardW,
      cardY + flyerH
    );
    fallbackGrad.addColorStop(0, "#1f1c16");
    fallbackGrad.addColorStop(1, "#09090b");
    ctx.fillStyle = fallbackGrad;
    ctx.fillRect(cardX, cardY, cardW, flyerH);
  }

  // Smooth scrim blending flyer into card body
  const scrim = ctx.createLinearGradient(
    0,
    cardY + flyerH - 260,
    0,
    cardY + flyerH + 20
  );
  scrim.addColorStop(0, "rgba(20, 20, 24, 0)");
  scrim.addColorStop(0.68, "rgba(20, 20, 24, 0.85)");
  scrim.addColorStop(1, "rgba(20, 20, 24, 1)");
  ctx.fillStyle = scrim;
  ctx.fillRect(cardX, cardY + flyerH - 260, cardW, 280);

  // Dark card body fill
  ctx.fillStyle = "#141418";
  ctx.fillRect(cardX, cardY + flyerH, cardW, cardH - flyerH);

  // Category Pill floating near bottom-left of flyer
  const padX = 56;
  const categoryLabel = (input.category || "LIVE EVENT").toUpperCase();
  ctx.font = "800 24px system-ui, -apple-system, sans-serif";
  const pillTextW = ctx.measureText(categoryLabel).width;
  const pillW = Math.min(cardW - padX * 2, pillTextW + 52);
  const pillH = 52;
  const pillX = cardX + padX;
  const pillY = cardY + flyerH - 76;

  drawRoundedRect(ctx, pillX, pillY, pillW, pillH, 26);
  ctx.fillStyle = "#f5b93c";
  ctx.fill();

  ctx.fillStyle = "#09090b";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(categoryLabel, pillX + 26, pillY + pillH / 2 + 1);

  // Event Title (up to 3 crisp lines)
  ctx.fillStyle = "#ffffff";
  ctx.font = "800 58px system-ui, -apple-system, sans-serif";
  ctx.textBaseline = "top";
  const titleLines = wrapTextLines(ctx, input.title, cardW - padX * 2, 3);
  let cursorY = cardY + flyerH + 18;
  for (const line of titleLines) {
    ctx.fillText(line, cardX + padX, cursorY);
    cursorY += 70;
  }

  // Metadata rows (Date/Time & Venue)
  cursorY += 20;
  const dateText = formatEventDate(input.startsAt, {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
  const timeText = formatEventTime(input.startsAt);

  ctx.fillStyle = "#f5b93c";
  ctx.font = "700 32px system-ui, -apple-system, sans-serif";
  ctx.fillText(`${dateText}  •  ${timeText}`, cardX + padX, cursorY);
  cursorY += 52;

  if (input.location) {
    ctx.fillStyle = "rgba(255, 255, 255, 0.8)";
    ctx.font = "500 30px system-ui, -apple-system, sans-serif";
    const locLines = wrapTextLines(ctx, input.location, cardW - padX * 2, 2);
    for (const locLine of locLines) {
      ctx.fillText(locLine, cardX + padX, cursorY);
      cursorY += 42;
    }
  }

  if (input.organizerName) {
    cursorY += 12;
    ctx.fillStyle = "rgba(255, 255, 255, 0.52)";
    ctx.font = "600 26px system-ui, -apple-system, sans-serif";
    ctx.fillText(`Hosted by ${input.organizerName}`, cardX + padX, cursorY);
  }

  // Bottom Gold CTA Bar inside card
  const ctaY = cardY + cardH - 124;
  ctx.fillStyle = "rgba(255, 255, 255, 0.08)";
  ctx.fillRect(cardX + padX, ctaY - 24, cardW - padX * 2, 2);

  drawRoundedRect(ctx, cardX + padX, ctaY, cardW - padX * 2, 76, 38);
  ctx.fillStyle = "#f5b93c";
  ctx.fill();

  ctx.fillStyle = "#09090b";
  ctx.font = "800 28px system-ui, -apple-system, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("GET TICKETS ON JMBTICKET.COM", width / 2, ctaY + 39);

  ctx.restore();

  // Subtle gold hairline border around the card
  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, cardR);
  ctx.strokeStyle = "rgba(245, 185, 60, 0.32)";
  ctx.lineWidth = 3;
  ctx.stroke();

  // 5. Bottom Story Sticker Prompt
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "rgba(255, 255, 255, 0.72)";
  ctx.font = "600 28px system-ui, -apple-system, sans-serif";
  ctx.fillText(
    "Tap Link Sticker to Grab Your Passes",
    width / 2,
    cardY + cardH + 108
  );

  ctx.fillStyle = "rgba(245, 185, 60, 0.9)";
  ctx.font = "700 26px system-ui, -apple-system, sans-serif";
  ctx.fillText("www.jmbticket.com", width / 2, cardY + cardH + 158);

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("Failed to encode story card"))),
      "image/png",
      0.95
    );
  });

  const safeSlug = input.slug.replace(/[^a-z0-9-]+/gi, "-").slice(0, 40) || "event";
  const file = new File([blob], `jmbticket-${safeSlug}-story.png`, {
    type: "image/png",
  });
  const previewUrl = URL.createObjectURL(blob);

  return { file, previewUrl };
}
