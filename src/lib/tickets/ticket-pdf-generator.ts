import fs from "fs";
import path from "path";
import QRCode from "qrcode";
import { PDFDocument, PDFFont, PDFImage, rgb, StandardFonts } from "pdf-lib";

/**
 * Legacy V2 E-Ticket PDF Generator
 *
 * Reproduces the exact JMBTickets legacy v2 ticket layout
 * (`resources/views/v2/frontend/event/invoice.blade.php` + `TicketPdf.php`):
 * - Single A4 portrait page per ticket (`{bookingReference}__{index}.pdf`)
 * - Brand amber header band (`#f5b93c`): website title on left, `E-Ticket [n/total]` on right
 * - Upper 2-column row: 40% event flyer artwork on `#f8f4ea` frame | 60% Event Title,
 *   Date & Time, Venue, Booking ID, Booked On, Duration
 * - Lower 2-column row: 40% framed QR code (`Scan at entry`, ticket code, one-entry notice) |
 *   60% Ticket tier name, `ADMIT ONE` brand chip, Ticket Holder info, Service Fee,
 *   Total Paid, and Payment method + status chip
 */

export interface LegacyTicketPdfInput {
  websiteTitle?: string | null;
  bookingReference: string;
  bookedAt?: string | null;
  customerName: string;
  customerEmail: string;
  customerPhone?: string | null;
  eventTitle: string;
  eventStartsAt: string;
  eventEndsAt?: string | null;
  eventVenue: string;
  eventBannerUrl?: string | null;
  organizerLogoUrl?: string | null;
  ticketInstructions?: string | null;
  currency: string;
  totalAmount: string;
  serviceFee?: string | null;
  feePayer?: "CUSTOMER_PAYS" | "ORGANIZER_PAYS" | null;
  paymentMethod?: string | null;
  paymentStatus?: string | null;
  ticketNumber: string;
  tierName: string;
  attendeeName: string;
  attendeeEmail: string;
  qrPayload: string;
  ticketIndex: number;
  ticketTotal: number;
}

export interface GeneratedTicketPdf {
  filename: string;
  mimeType: "application/pdf";
  buffer: Buffer;
  base64: string;
}

// Exact legacy V2 palette (`v2/frontend/event/invoice.blade.php`)
const COLOR_BRAND = rgb(0.9608, 0.7255, 0.2353); // #f5b93c
const COLOR_INK = rgb(0.0588, 0.0549, 0.0471); // #0f0e0c
const COLOR_INK_SOFT = rgb(0.3373, 0.3255, 0.2902); // #56534a
const COLOR_INK_MUTED = rgb(0.4196, 0.4039, 0.3765); // #6b6760
const COLOR_LINE = rgb(0.851, 0.8314, 0.7765); // #d9d4c6
const COLOR_PAPER_ALT = rgb(0.9725, 0.9569, 0.9176); // #f8f4ea
const COLOR_WHITE = rgb(1, 1, 1);

// A4 portrait dimensions in PDF points
const PAGE_WIDTH = 595.28;
const PAGE_HEIGHT = 841.89;
const MARGIN_X = 26;
const MARGIN_TOP = 22;

/**
 * Normalizes strings to WinAnsi-safe ASCII/Latin-1 for StandardFonts.Helvetica,
 * replacing common Unicode symbols cleanly so pdf-lib never throws on emojis/naira.
 */
function toWinAnsi(raw: string | null | undefined): string {
  if (!raw) return "";
  return raw
    .replace(/\u20A6/g, "NGN ")
    .replace(/\u2014/g, "-")
    .replace(/\u2013/g, "-")
    .replace(/\u2018|\u2019/g, "'")
    .replace(/\u201C|\u201D/g, '"')
    .replace(/\u2022/g, "|")
    .replace(/\u00A0/g, " ")
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function wrapText(
  text: string,
  font: PDFFont,
  fontSize: number,
  maxWidth: number
): string[] {
  const safe = toWinAnsi(text);
  if (!safe) return [];

  const words = safe.split(" ");
  const lines: string[] = [];
  let current = "";

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, fontSize) <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      // Break overly long unspaced tokens (e.g. ticket codes/emails) cleanly
      if (font.widthOfTextAtSize(word, fontSize) > maxWidth) {
        let chunk = "";
        for (const ch of word) {
          if (font.widthOfTextAtSize(chunk + ch, fontSize) <= maxWidth) {
            chunk += ch;
          } else {
            if (chunk) lines.push(chunk);
            chunk = ch;
          }
        }
        current = chunk;
      } else {
        current = word;
      }
    }
  }
  if (current) lines.push(current);
  return lines;
}

function formatEventDateTime(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return toWinAnsi(iso);
  return new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
    timeZone: "Africa/Lagos",
  }).format(dt);
}

function formatShortDate(iso?: string | null): string {
  const dt = iso ? new Date(iso) : new Date();
  if (Number.isNaN(dt.getTime())) return "-";
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "2-digit",
    year: "numeric",
    timeZone: "Africa/Lagos",
  }).format(dt);
}

function formatDuration(startsAt?: string | null, endsAt?: string | null): string | null {
  if (!startsAt || !endsAt) return null;
  const start = new Date(startsAt).getTime();
  const end = new Date(endsAt).getTime();
  if (Number.isNaN(start) || Number.isNaN(end) || end <= start) return null;
  const totalMinutes = Math.round((end - start) / 60000);
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const mins = totalMinutes % 60;
  const parts: string[] = [];
  if (days > 0) parts.push(`${days}d`);
  if (hours > 0) parts.push(`${hours}h`);
  if (mins > 0) parts.push(`${mins}m`);
  return parts.length > 0 ? parts.join(" ") : null;
}

function formatMoney(amountStr: string, currency: string): string {
  const num = Number(amountStr);
  const cur = toWinAnsi(currency || "NGN").toUpperCase() || "NGN";
  if (Number.isNaN(num)) return `${cur} ${toWinAnsi(amountStr)}`;
  const formatted = num.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${cur} ${formatted}`;
}

async function loadArtworkImage(
  pdfDoc: PDFDocument,
  bannerUrl?: string | null
): Promise<PDFImage | null> {
  if (!bannerUrl) return null;
  let bytes: Buffer | null = null;

  try {
    const trimmed = bannerUrl.trim();
    if (trimmed.startsWith("data:image/")) {
      const commaIdx = trimmed.indexOf(",");
      if (commaIdx !== -1) {
        bytes = Buffer.from(trimmed.slice(commaIdx + 1), "base64");
      }
    } else if (trimmed.startsWith("/")) {
      // Read safely from local public/ directory (never makes a self-HTTP call)
      const publicRoot = path.resolve(process.cwd(), "public");
      const safeRelative = trimmed.replace(/^\/+/, "");
      const resolved = path.resolve(publicRoot, safeRelative);
      if (
        resolved.startsWith(publicRoot + path.sep) &&
        fs.existsSync(resolved) &&
        fs.statSync(resolved).isFile()
      ) {
        bytes = fs.readFileSync(resolved);
      }
    }

    if (!bytes || bytes.length < 8) return null;

    // Detect PNG vs JPEG by magic bytes
    const isPng =
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47;
    const isJpg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;

    if (isPng) return await pdfDoc.embedPng(bytes);
    if (isJpg) return await pdfDoc.embedJpg(bytes);
    return null;
  } catch {
    return null;
  }
}

export async function generateLegacyTicketPdf(
  input: LegacyTicketPdfInput
): Promise<GeneratedTicketPdf> {
  const pdfDoc = await PDFDocument.create();
  const websiteTitle = toWinAnsi(input.websiteTitle) || "JMBTickets";
  pdfDoc.setTitle(`Ticket | ${websiteTitle}`);
  pdfDoc.setAuthor(websiteTitle);
  pdfDoc.setSubject(`E-Ticket #${toWinAnsi(input.bookingReference)}`);

  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const page = pdfDoc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);

  // Embed crisp, low-density QR code PNG (ECC L + quiet zone margin 2 for instant camera lock-on)
  const qrPngBuffer = await QRCode.toBuffer(input.qrPayload, {
    type: "png",
    width: 360,
    margin: 2,
    errorCorrectionLevel: "L",
    color: { dark: "#0f0e0c", light: "#ffffff" },
  });
  const qrImage = await pdfDoc.embedPng(qrPngBuffer);

  // Embed optional event artwork (flyer) and optional organizer logo
  const artworkImage = await loadArtworkImage(pdfDoc, input.eventBannerUrl);
  const logoImage = await loadArtworkImage(pdfDoc, input.organizerLogoUrl);

  const cardLeft = MARGIN_X;
  const cardWidth = PAGE_WIDTH - MARGIN_X * 2; // 543.28 pt
  const cardRight = cardLeft + cardWidth;
  let cardTop = PAGE_HEIGHT - MARGIN_TOP;

  // ── 0. Optional Top Organizer Logo (Legacy `$event->ticket_logo`) ──────
  if (logoImage) {
    const logoDims = logoImage.size();
    const maxLogoH = 42;
    const maxLogoW = 140;
    const logoScale = Math.min(
      maxLogoW / logoDims.width,
      maxLogoH / logoDims.height
    );
    const drawLogoW = logoDims.width * logoScale;
    const drawLogoH = logoDims.height * logoScale;
    page.drawImage(logoImage, {
      x: cardLeft + (cardWidth - drawLogoW) / 2,
      y: cardTop - drawLogoH,
      width: drawLogoW,
      height: drawLogoH,
    });
    cardTop -= drawLogoH + 10;
  }

  const leftColWidth = Math.round(cardWidth * 0.4); // ~217 pt
  const rightColWidth = cardWidth - leftColWidth; // ~326 pt
  const splitX = cardLeft + leftColWidth;
  const pad = 14;

  // ── 1. Brand Header Band (`#f5b93c`) ────────────────────────────────────
  const bandHeight = 32;
  const bandBottom = cardTop - bandHeight;
  page.drawRectangle({
    x: cardLeft,
    y: bandBottom,
    width: cardWidth,
    height: bandHeight,
    color: COLOR_BRAND,
  });

  const bandTextY = bandBottom + 11;
  page.drawText(websiteTitle, {
    x: cardLeft + pad,
    y: bandTextY,
    size: 12,
    font: fontBold,
    color: COLOR_INK,
  });

  const ticketCounterLabel =
    input.ticketTotal > 1
      ? `E-Ticket ${input.ticketIndex}/${input.ticketTotal}`
      : "E-Ticket";
  const rightBandWidth = fontBold.widthOfTextAtSize(ticketCounterLabel, 12);
  page.drawText(ticketCounterLabel, {
    x: cardRight - pad - rightBandWidth,
    y: bandTextY,
    size: 12,
    font: fontBold,
    color: COLOR_INK,
  });

  // ── 2. Upper Section: Pre-measure Right Column (Event Details) ──────────
  const eventBoxLeft = artworkImage ? splitX : cardLeft;
  const eventBoxWidth = artworkImage ? rightColWidth : cardWidth;
  const eventInnerW = eventBoxWidth - pad * 2;

  const titleLines = wrapText(input.eventTitle, fontBold, 18.5, eventInnerW);
  const dateStr = formatEventDateTime(input.eventStartsAt);
  const dateLines = wrapText(dateStr, fontBold, 13.5, eventInnerW);
  const venueLines = wrapText(
    input.eventVenue || "-",
    fontRegular,
    10.5,
    eventInnerW
  );
  const durationStr = formatDuration(input.eventStartsAt, input.eventEndsAt);
  const bookedOnStr = formatShortDate(input.bookedAt);
  const bookingIdStr = `#${toWinAnsi(input.bookingReference)}`;

  // Calculate exact upper section height
  let eventContentH = 0;
  eventContentH += 10 + titleLines.length * 22 + 10; // EVENT + Title
  eventContentH += 10 + 10 + dateLines.length * 16 + 8; // rule + DATE & TIME
  eventContentH += 10 + 10 + venueLines.length * 14 + 8; // rule + VENUE
  eventContentH += 10 + 10 + 15 + 8; // rule + BOOKING ID / BOOKED ON
  if (durationStr) {
    eventContentH += 10 + 10 + 15 + 6; // rule + DURATION
  }

  const minArtSectionH = artworkImage ? 235 : 0;
  const upperHeight = Math.max(eventContentH + pad * 2, minArtSectionH);
  const upperBottom = bandBottom - upperHeight;

  // Draw Left Artwork Frame (`#f8f4ea`) if artwork exists
  if (artworkImage) {
    page.drawRectangle({
      x: cardLeft,
      y: upperBottom,
      width: leftColWidth,
      height: upperHeight,
      color: COLOR_PAPER_ALT,
    });

    const maxArtW = leftColWidth - pad * 2;
    const maxArtH = upperHeight - pad * 2;
    const dims = artworkImage.size();
    const scale = Math.min(maxArtW / dims.width, maxArtH / dims.height);
    const drawW = dims.width * scale;
    const drawH = dims.height * scale;

    page.drawImage(artworkImage, {
      x: cardLeft + (leftColWidth - drawW) / 2,
      y: upperBottom + (upperHeight - drawH) / 2,
      width: drawW,
      height: drawH,
    });

    // Vertical divider between artwork & event details
    page.drawLine({
      start: { x: splitX, y: bandBottom },
      end: { x: splitX, y: upperBottom },
      thickness: 1,
      color: COLOR_LINE,
    });
  }

  // Render Right Column Event Details
  let cursorY = bandBottom - pad;
  const ex = eventBoxLeft + pad;

  const drawEyebrow = (label: string, x: number, y: number) => {
    page.drawText(label.toUpperCase(), {
      x,
      y,
      size: 7.5,
      font: fontBold,
      color: COLOR_INK_MUTED,
    });
  };

  const drawRule = (x1: number, x2: number, y: number) => {
    page.drawLine({
      start: { x: x1, y },
      end: { x: x2, y },
      thickness: 1,
      color: COLOR_LINE,
    });
  };

  // EVENT + Title
  cursorY -= 8;
  drawEyebrow("EVENT", ex, cursorY);
  cursorY -= 20;
  for (const line of titleLines) {
    page.drawText(line, {
      x: ex,
      y: cursorY,
      size: 18.5,
      font: fontBold,
      color: COLOR_INK,
    });
    cursorY -= 22;
  }

  // DATE & TIME
  cursorY += 4;
  drawRule(ex, ex + eventInnerW, cursorY);
  cursorY -= 14;
  drawEyebrow("DATE & TIME", ex, cursorY);
  cursorY -= 16;
  for (const line of dateLines) {
    page.drawText(line, {
      x: ex,
      y: cursorY,
      size: 13.5,
      font: fontBold,
      color: COLOR_INK,
    });
    cursorY -= 16;
  }

  // VENUE
  cursorY += 2;
  drawRule(ex, ex + eventInnerW, cursorY);
  cursorY -= 14;
  drawEyebrow("VENUE", ex, cursorY);
  cursorY -= 14;
  for (const line of venueLines) {
    page.drawText(line, {
      x: ex,
      y: cursorY,
      size: 10.5,
      font: fontRegular,
      color: COLOR_INK,
    });
    cursorY -= 14;
  }

  // BOOKING ID | BOOKED ON
  cursorY += 2;
  drawRule(ex, ex + eventInnerW, cursorY);
  cursorY -= 14;
  const halfW = eventInnerW / 2;
  drawEyebrow("BOOKING ID", ex, cursorY);
  drawEyebrow("BOOKED ON", ex + halfW, cursorY);
  cursorY -= 14;
  page.drawText(bookingIdStr, {
    x: ex,
    y: cursorY,
    size: 10.5,
    font: fontRegular,
    color: COLOR_INK,
  });
  page.drawText(bookedOnStr, {
    x: ex + halfW,
    y: cursorY,
    size: 10.5,
    font: fontRegular,
    color: COLOR_INK,
  });

  // DURATION
  if (durationStr) {
    cursorY -= 10;
    drawRule(ex, ex + eventInnerW, cursorY);
    cursorY -= 14;
    drawEyebrow("DURATION", ex, cursorY);
    cursorY -= 14;
    page.drawText(durationStr, {
      x: ex,
      y: cursorY,
      size: 10.5,
      font: fontRegular,
      color: COLOR_INK,
    });
  }

  // ── 3. Horizontal Divider Between Upper & Lower Sections ────────────────
  drawRule(cardLeft, cardRight, upperBottom);

  // ── 4. Lower Section: Left 40% QR Code | Right 60% Ticket & Totals ──────
  const rightInnerW = rightColWidth - pad * 2;
  const tierLines = wrapText(input.tierName || "Standard", fontBold, 16, rightInnerW);
  const holderNameLines = wrapText(
    input.attendeeName || input.customerName || "Attendee",
    fontBold,
    12,
    rightInnerW
  );
  const holderEmailLines = wrapText(
    input.attendeeEmail || input.customerEmail || "",
    fontRegular,
    9.5,
    rightInnerW
  );
  const holderPhoneStr = toWinAnsi(input.customerPhone);

  const serviceFeeNum = Number(input.serviceFee || 0);
  const hasServiceFee = !Number.isNaN(serviceFeeNum) && serviceFeeNum > 0;
  const organizerBore = input.feePayer === "ORGANIZER_PAYS";

  const qrDrawSize = 158;
  const qrBoxPad = 8;
  const qrBoxSize = qrDrawSize + qrBoxPad * 2; // 174 pt
  const qrCodeLines = wrapText(
    input.ticketNumber,
    fontRegular,
    8.5,
    leftColWidth - pad * 2
  );

  const leftLowerH =
    pad +
    14 + // SCAN AT ENTRY
    qrBoxSize +
    12 +
    qrCodeLines.length * 11 +
    16 + // Valid for one entry...
    pad;

  const rightLowerH =
    pad +
    10 +
    tierLines.length * 20 +
    24 + // ADMIT ONE chip
    14 +
    12 + // TICKET HOLDER
    holderNameLines.length * 15 +
    holderEmailLines.length * 13 +
    (holderPhoneStr ? 13 : 0) +
    18 +
    (hasServiceFee ? 18 : 0) +
    26 + // Total Paid
    22 + // Payment + status chip
    pad;

  const lowerHeight = Math.max(leftLowerH, rightLowerH, 250);
  const cardBottom = upperBottom - lowerHeight;

  // Vertical divider in lower row
  page.drawLine({
    start: { x: splitX, y: upperBottom },
    end: { x: splitX, y: cardBottom },
    thickness: 1,
    color: COLOR_LINE,
  });

  // Left Lower Cell: QR Code
  let lY = upperBottom - pad - 8;
  const scanLabel = "SCAN AT ENTRY";
  const scanLabelW = fontBold.widthOfTextAtSize(scanLabel, 7.5);
  page.drawText(scanLabel, {
    x: cardLeft + (leftColWidth - scanLabelW) / 2,
    y: lY,
    size: 7.5,
    font: fontBold,
    color: COLOR_INK_MUTED,
  });

  lY -= 10 + qrBoxSize;
  const qrBoxX = cardLeft + (leftColWidth - qrBoxSize) / 2;
  page.drawRectangle({
    x: qrBoxX,
    y: lY,
    width: qrBoxSize,
    height: qrBoxSize,
    color: COLOR_WHITE,
    borderColor: COLOR_LINE,
    borderWidth: 1,
  });

  page.drawImage(qrImage, {
    x: qrBoxX + qrBoxPad,
    y: lY + qrBoxPad,
    width: qrDrawSize,
    height: qrDrawSize,
  });

  lY -= 13;
  for (const line of qrCodeLines) {
    const w = fontRegular.widthOfTextAtSize(line, 8.5);
    page.drawText(line, {
      x: cardLeft + (leftColWidth - w) / 2,
      y: lY,
      size: 8.5,
      font: fontRegular,
      color: COLOR_INK_MUTED,
    });
    lY -= 11;
  }

  const noticeText = "Valid for one entry. Do not share this code.";
  const noticeW = fontRegular.widthOfTextAtSize(noticeText, 7.5);
  page.drawText(noticeText, {
    x: cardLeft + (leftColWidth - noticeW) / 2,
    y: lY - 2,
    size: 7.5,
    font: fontRegular,
    color: COLOR_INK_MUTED,
  });

  // Right Lower Cell: Ticket Type, ADMIT ONE, Holder, Totals
  const rx = splitX + pad;
  let rY = upperBottom - pad - 8;

  drawEyebrow("TICKET", rx, rY);
  rY -= 19;
  for (const line of tierLines) {
    page.drawText(line, {
      x: rx,
      y: rY,
      size: 16,
      font: fontBold,
      color: COLOR_INK,
    });
    rY -= 20;
  }

  // ADMIT ONE chip (`#f5b93c`)
  const admitLabel = "ADMIT ONE";
  const admitTextW = fontBold.widthOfTextAtSize(admitLabel, 8);
  const chipPadX = 7;
  const chipH = 16;
  rY -= 4;
  page.drawRectangle({
    x: rx,
    y: rY,
    width: admitTextW + chipPadX * 2,
    height: chipH,
    color: COLOR_BRAND,
  });
  page.drawText(admitLabel, {
    x: rx + chipPadX,
    y: rY + 5,
    size: 8,
    font: fontBold,
    color: COLOR_INK,
  });

  // TICKET HOLDER
  rY -= 14;
  drawRule(rx, rx + rightInnerW, rY);
  rY -= 14;
  drawEyebrow("TICKET HOLDER", rx, rY);
  rY -= 15;
  for (const line of holderNameLines) {
    page.drawText(line, {
      x: rx,
      y: rY,
      size: 12,
      font: fontBold,
      color: COLOR_INK,
    });
    rY -= 15;
  }
  for (const line of holderEmailLines) {
    page.drawText(line, {
      x: rx,
      y: rY,
      size: 9.5,
      font: fontRegular,
      color: COLOR_INK_MUTED,
    });
    rY -= 13;
  }
  if (holderPhoneStr) {
    page.drawText(holderPhoneStr, {
      x: rx,
      y: rY,
      size: 9.5,
      font: fontRegular,
      color: COLOR_INK_MUTED,
    });
    rY -= 13;
  }

  // Totals Breakdown
  rY -= 10;
  if (hasServiceFee) {
    page.drawText("Service Fee", {
      x: rx,
      y: rY,
      size: 10,
      font: fontRegular,
      color: COLOR_INK_MUTED,
    });
    const feeVal = organizerBore
      ? "Covered by organizer"
      : formatMoney(input.serviceFee || "0", input.currency);
    const feeValW = fontRegular.widthOfTextAtSize(feeVal, 10);
    page.drawText(feeVal, {
      x: rx + rightInnerW - feeValW,
      y: rY,
      size: 10,
      font: fontRegular,
      color: COLOR_INK,
    });
    rY -= 16;
  }

  // Grand Total row
  drawRule(rx, rx + rightInnerW, rY + 4);
  rY -= 14;
  const totalNum = Number(input.totalAmount);
  const totalFormatted =
    !Number.isNaN(totalNum) && totalNum === 0
      ? "Free"
      : formatMoney(input.totalAmount, input.currency);

  page.drawText("Total Paid", {
    x: rx,
    y: rY,
    size: 12,
    font: fontBold,
    color: COLOR_INK,
  });
  const totalW = fontBold.widthOfTextAtSize(totalFormatted, 14);
  page.drawText(totalFormatted, {
    x: rx + rightInnerW - totalW,
    y: rY,
    size: 14,
    font: fontBold,
    color: COLOR_INK,
  });

  // Payment method + Status chip
  rY -= 20;
  page.drawText("Payment", {
    x: rx,
    y: rY,
    size: 10,
    font: fontRegular,
    color: COLOR_INK_MUTED,
  });

  const isFree = !Number.isNaN(totalNum) && totalNum === 0;
  const statusChipLabel = toWinAnsi(
    input.paymentStatus || (isFree ? "FREE" : "COMPLETED")
  ).toUpperCase();
  const methodLabel = toWinAnsi(
    input.paymentMethod || (isFree ? "Free" : "Paystack")
  );

  const statusChipTextW = fontBold.widthOfTextAtSize(statusChipLabel, 7.5);
  const statusChipW = statusChipTextW + 12;
  const statusChipX = rx + rightInnerW - statusChipW;

  page.drawRectangle({
    x: statusChipX,
    y: rY - 3,
    width: statusChipW,
    height: 15,
    color: COLOR_PAPER_ALT,
  });
  page.drawText(statusChipLabel, {
    x: statusChipX + 6,
    y: rY + 1.5,
    size: 7.5,
    font: fontBold,
    color: COLOR_INK,
  });

  const methodW = fontRegular.widthOfTextAtSize(methodLabel, 10);
  page.drawText(methodLabel, {
    x: statusChipX - 8 - methodW,
    y: rY,
    size: 10,
    font: fontRegular,
    color: COLOR_INK,
  });

  // ── 5. Outer `.stub` Card Border ────────────────────────────────────────
  page.drawRectangle({
    x: cardLeft,
    y: cardBottom,
    width: cardWidth,
    height: cardTop - cardBottom,
    borderColor: COLOR_LINE,
    borderWidth: 1,
  });

  // ── 6. Bottom `.notes` Important Information Box (Legacy `$instructions`) ─
  const rawInstructions =
    input.ticketInstructions && input.ticketInstructions.trim()
      ? input.ticketInstructions.trim()
      : [
          "Present your ticket (digital or printed) at the entrance.",
          "Each ticket is valid for one entry only, unless otherwise stated.",
          "Ensure your QR code or Ticket ID is visible and undamaged.",
          "Arrive 30-60 minutes before the event starts.",
          "Tickets are non-transferable and non-refundable, except where permitted by the organiser.",
          "Invalid, duplicated, or altered tickets will not be accepted.",
          "Keep your ticket confirmation email for reference.",
        ].join("\n");

  const bulletItems = rawInstructions
    .split(/\r?\n/)
    .map((line) => line.replace(/^[•*\-\s]+/, "").trim())
    .filter(Boolean);

  const notesInnerW = cardWidth - pad * 2;
  const noteFontSize = bulletItems.length > 7 ? 7.5 : 8.2;
  const noteLineH = noteFontSize + 3.5;

  const wrappedBullets: string[][] = bulletItems.map((item) =>
    wrapText(`- ${item}`, fontRegular, noteFontSize, notesInnerW - 8)
  );
  const disclaimerText =
    "Important Information: JMBTickets is the official ticketing platform and is not the event organiser. For event-related enquiries, please contact the event organiser. For ticketing support, email support@jmbticket.com";
  const disclaimerLines = wrapText(
    disclaimerText,
    fontRegular,
    7.5,
    notesInnerW
  );

  const totalBulletLines = wrappedBullets.reduce(
    (sum, lines) => sum + lines.length,
    0
  );
  const notesBoxHeight =
    10 +
    12 + // IMPORTANT INFORMATION eyebrow
    13 + // Event Ticket Instructions subtitle
    totalBulletLines * noteLineH +
    6 +
    disclaimerLines.length * 10.5 +
    10;

  const notesTop = cardBottom - 10;
  const notesBottom = Math.max(30, notesTop - notesBoxHeight);

  if (notesTop - notesBottom >= 45) {
    page.drawRectangle({
      x: cardLeft,
      y: notesBottom,
      width: cardWidth,
      height: notesTop - notesBottom,
      color: COLOR_PAPER_ALT,
      borderColor: COLOR_LINE,
      borderWidth: 1,
    });

    let nY = notesTop - 13;
    drawEyebrow("IMPORTANT INFORMATION", cardLeft + pad, nY);
    nY -= 13;
    page.drawText("Event Ticket Instructions", {
      x: cardLeft + pad,
      y: nY,
      size: 8.5,
      font: fontBold,
      color: COLOR_INK_SOFT,
    });
    nY -= 12;

    for (const bulletLines of wrappedBullets) {
      for (const bLine of bulletLines) {
        if (nY < notesBottom + 24) break;
        page.drawText(bLine, {
          x: cardLeft + pad + 6,
          y: nY,
          size: noteFontSize,
          font: fontRegular,
          color: COLOR_INK_SOFT,
        });
        nY -= noteLineH;
      }
    }

    nY -= 3;
    for (const dLine of disclaimerLines) {
      if (nY < notesBottom + 6) break;
      page.drawText(dLine, {
        x: cardLeft + pad,
        y: nY,
        size: 7.5,
        font: fontRegular,
        color: COLOR_INK_SOFT,
      });
      nY -= 10.5;
    }
  }

  // Footer note (subtle)
  const footerText = `This ticket is valid for one entry. Present the QR code at the door.   |   ${websiteTitle} #${toWinAnsi(input.bookingReference)}`;
  const footerW = fontRegular.widthOfTextAtSize(footerText, 7.5);
  page.drawText(footerText, {
    x: cardLeft + (cardWidth - footerW) / 2,
    y: Math.max(12, notesBottom - 13),
    size: 7.5,
    font: fontRegular,
    color: COLOR_INK_SOFT,
  });

  const pdfBytes = await pdfDoc.save();
  const buffer = Buffer.from(pdfBytes);
  const safeRef = toWinAnsi(input.bookingReference).replace(/[^A-Za-z0-9_-]/g, "");
  const filename = `${safeRef || "ticket"}__${input.ticketIndex}.pdf`;

  return {
    filename,
    mimeType: "application/pdf",
    buffer,
    base64: buffer.toString("base64"),
  };
}
