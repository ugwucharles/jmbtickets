import crypto from "crypto";
import { BookingStatus, UserRole } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getTrustedAppBaseUrl } from "@/lib/auth/csrf";
import { BadRequestError } from "@/lib/api/api-error";
import {
  EmailAttachment,
  EmailProvider,
  emailService,
  isOutboundEmailDisabled,
  wrapInLegacyEmailShell,
  ZeptoMailEmailProvider,
} from "@/lib/email/email-service";
import { fetchBannerUrlHints } from "@/lib/events/banner-hint-query";
import { toPublicBannerUrl } from "@/lib/events/public-banner-url";

function getBroadcastEmailProvider(): EmailProvider {
  if (isOutboundEmailDisabled()) {
    return emailService;
  }
  const zeptoKey = process.env.ZEPTO_MAIL_API_KEY?.trim();
  const zeptoFrom =
    process.env.ZEPTO_MAIL_FROM_EMAIL?.trim() || "tickets@jmbticket.com";
  const zeptoHost =
    process.env.ZEPTO_MAIL_API_HOST?.trim() || "https://cpaas.zoho.com";

  if (zeptoKey) {
    return new ZeptoMailEmailProvider(zeptoKey, zeptoFrom, zeptoHost);
  }
  return emailService;
}

export const BROADCAST_HISTORY_SETTING_KEY = "admin_email_broadcast_history";
const MAX_HISTORY_ITEMS = 50;
const DISPATCH_BATCH_SIZE = 10;

export type BroadcastAudienceType =
  | "ALL"
  | "ORGANIZERS"
  | "CUSTOMERS"
  | "EVENT"
  | "CUSTOM";

export interface BroadcastRecipient {
  email: string;
  name: string;
  source: "organizer" | "customer" | "buyer" | "custom";
}

export interface BroadcastHistoryItem {
  id: string;
  subject: string;
  audienceType: BroadcastAudienceType;
  audienceLabel: string;
  eventId?: string;
  totalRecipients: number;
  sentCount: number;
  failedCount: number;
  failedSample: string[];
  sentByEmail: string;
  createdAt: string;
}

export interface BroadcastContentInput {
  subject: string;
  heading?: string;
  body: string;
  imageUrl?: string;
  ctaLabel?: string;
  ctaUrl?: string;
  includeGreeting?: boolean;
}

const DATA_IMAGE_REGEX =
  /^data:(image\/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=]+)$/i;
const MAX_BROADCAST_IMAGE_BYTES = 1_800_000;

/**
 * If `imageUrl` is a base64 data URL, persists it in PlatformSetting and returns
 * a public HTTPS URL (`/api/media/broadcast/<hash>.jpg`) so Gmail/Outlook render it.
 */
export async function resolvePublicBroadcastImageUrl(
  rawImageUrl: string | undefined,
  actorUserId?: string
): Promise<{
  publicUrl?: string;
  attachment?: EmailAttachment;
}> {
  const trimmed = rawImageUrl?.trim();
  if (!trimmed) return {};

  const appUrl = getTrustedAppBaseUrl().replace(/\/+$/, "");

  if (/^https?:\/\//i.test(trimmed)) {
    return { publicUrl: trimmed };
  }

  if (trimmed.startsWith("/")) {
    return { publicUrl: `${appUrl}${trimmed}` };
  }

  const match = trimmed.match(DATA_IMAGE_REGEX);
  if (!match) {
    throw new BadRequestError(
      "Email image must be a valid PNG, JPEG, or WebP upload or an https:// image link."
    );
  }

  const rawMime = match[1].toLowerCase();
  const mimeType = rawMime === "image/jpg" ? "image/jpeg" : rawMime;
  const base64 = match[2];
  const byteLength = Buffer.byteLength(base64, "base64");

  if (byteLength <= 0 || byteLength > MAX_BROADCAST_IMAGE_BYTES) {
    throw new BadRequestError(
      "Uploaded email image is too large (maximum 1.8 MB)."
    );
  }

  const hash = crypto
    .createHash("sha256")
    .update(base64)
    .digest("hex")
    .slice(0, 24);
  const key = `broadcast_media_${hash}`;

  await prisma.platformSetting.upsert({
    where: { key },
    create: {
      key,
      value: {
        mimeType,
        base64,
        byteLength,
        createdAt: new Date().toISOString(),
      },
      description: "Uploaded admin broadcast email banner image.",
      updatedById: actorUserId ?? null,
    },
    update: {
      value: {
        mimeType,
        base64,
        byteLength,
        createdAt: new Date().toISOString(),
      },
      updatedById: actorUserId ?? null,
    },
  });

  const ext =
    mimeType === "image/png"
      ? "png"
      : mimeType === "image/webp"
      ? "webp"
      : "jpg";
  return {
    publicUrl: `${getTrustedAppBaseUrl().replace(/\/+$/, "")}/api/media/broadcast/${hash}.${ext}`,
    attachment: {
      name: `event-flyer.${ext}`,
      mimeType,
      contentBase64: base64,
    },
  };
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function normalizeEmail(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw.trim().toLowerCase();
  if (!cleaned || cleaned.length > 254 || !EMAIL_REGEX.test(cleaned)) {
    return null;
  }
  return cleaned;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function personalizeText(template: string, recipientName: string): string {
  const safeName = recipientName.trim() || "there";
  return template.replace(/\{\{\s*name\s*\}\}/gi, safeName);
}

export function buildBroadcastEmailContent(
  input: BroadcastContentInput,
  recipientName: string = ""
): {
  subject: string;
  textBody: string;
  htmlBody: string;
} {
  const appUrl = getTrustedAppBaseUrl().replace(/\/+$/, "");
  const cleanName = recipientName.trim();
  const personalizedSubject = personalizeText(input.subject.trim(), cleanName);
  const personalizedBody = personalizeText(input.body.trim(), cleanName);
  const personalizedHeading = input.heading?.trim()
    ? personalizeText(input.heading.trim(), cleanName)
    : "";

  const includeGreeting = input.includeGreeting !== false;
  const greetingLine = includeGreeting
    ? cleanName
      ? `Hello ${cleanName},`
      : "Hello,"
    : "";

  const ctaLabel = input.ctaLabel?.trim() || "";
  const ctaUrl = input.ctaUrl?.trim() || "";
  const hasValidCta =
    Boolean(ctaLabel && ctaUrl) && /^https?:\/\//i.test(ctaUrl);

  // Plain text version
  const textParts: string[] = [];
  if (personalizedHeading) {
    textParts.push(personalizedHeading, "");
  }
  if (greetingLine) {
    textParts.push(greetingLine, "");
  }
  textParts.push(personalizedBody);
  if (hasValidCta) {
    textParts.push("", `${ctaLabel}: ${ctaUrl}`);
  }
  textParts.push("", "— The JMBTickets Team", appUrl);
  const textBody = textParts.join("\n");

  // Branded HTML version
  const paragraphs = personalizedBody
    .split(/\r?\n\s*\r?\n/)
    .map((para) => para.trim())
    .filter(Boolean)
    .map(
      (para) =>
        `<p style="margin:0 0 16px 0;color:#3c3930;font-size:15px;line-height:1.65;">${escapeHtml(
          para
        ).replace(/\r?\n/g, "<br>")}</p>`
    )
    .join("");

  const headingHtml = personalizedHeading
    ? `<h1 style="margin:0 0 16px 0;font-size:22px;line-height:1.3;color:#14100c;font-weight:700;">${escapeHtml(
        personalizedHeading
      )}</h1>`
    : "";

  const imageUrl = input.imageUrl?.trim() || "";
  const imageHtml =
    imageUrl && /^https?:\/\//i.test(imageUrl)
      ? `<div style="margin:0 0 20px 0;">
          <img src="${escapeHtml(imageUrl)}" alt="${escapeHtml(
            personalizedHeading || personalizedSubject || "JMBTickets"
          )}" width="536" style="display:block;width:100%;max-width:536px;height:auto;border-radius:10px;border:1px solid #e4dfd2;" />
        </div>`
      : "";

  const greetingHtml = greetingLine
    ? `<p style="margin:0 0 16px 0;color:#14100c;font-size:15px;font-weight:600;">${escapeHtml(
        greetingLine
      )}</p>`
    : "";

  const ctaHtml = hasValidCta
    ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:24px 0 20px 0;">
        <tr>
          <td align="center" bgcolor="#f5b93c" style="border-radius:8px;">
            <a href="${escapeHtml(ctaUrl)}" target="_blank" rel="noopener noreferrer"
               style="display:inline-block;padding:12px 24px;font-size:14px;font-weight:700;color:#14100c;text-decoration:none;border-radius:8px;background:#f5b93c;">
              ${escapeHtml(ctaLabel)}
            </a>
          </td>
        </tr>
      </table>`
    : "";

  const signoffHtml = `<p style="margin:24px 0 0 0;color:#6e6a60;font-size:14px;line-height:1.5;">Warm regards,<br><strong style="color:#14100c;">The JMBTickets Team</strong></p>`;

  const innerHtml = `${imageHtml}${headingHtml}${greetingHtml}${paragraphs}${ctaHtml}${signoffHtml}`;
  const htmlBody = wrapInLegacyEmailShell(innerHtml, "JMBTickets", appUrl);

  return {
    subject: personalizedSubject,
    textBody,
    htmlBody,
  };
}

interface CollectedAudiences {
  organizers: Map<string, BroadcastRecipient>;
  customers: Map<string, BroadcastRecipient>;
  all: Map<string, BroadcastRecipient>;
}

async function collectPlatformAudiences(): Promise<CollectedAudiences> {
  const [users, organizerProfiles, bookings, wristbandOrders] =
    await Promise.all([
      prisma.user.findMany({
        where: { isActive: true },
        select: {
          email: true,
          firstName: true,
          lastName: true,
          role: true,
          organizerProfile: {
            select: {
              organizationName: true,
              contactEmail: true,
            },
          },
        },
      }),
      prisma.organizerProfile.findMany({
        where: { isSuspended: false },
        select: {
          organizationName: true,
          contactEmail: true,
          user: {
            select: {
              firstName: true,
              lastName: true,
              email: true,
            },
          },
        },
      }),
      prisma.booking.findMany({
        select: {
          customerEmail: true,
          customerName: true,
        },
        distinct: ["customerEmail"],
      }),
      prisma.wristbandOrder.findMany({
        select: {
          customerEmail: true,
          customerName: true,
        },
        distinct: ["customerEmail"],
      }),
    ]);

  const organizers = new Map<string, BroadcastRecipient>();
  const customers = new Map<string, BroadcastRecipient>();
  const all = new Map<string, BroadcastRecipient>();

  const upsertRecipient = (
    map: Map<string, BroadcastRecipient>,
    rawEmail: string | null | undefined,
    rawName: string | null | undefined,
    source: BroadcastRecipient["source"]
  ) => {
    const email = normalizeEmail(rawEmail);
    if (!email) return;
    const cleanName = (rawName || "").trim();
    const existing = map.get(email);
    if (!existing || (!existing.name && cleanName)) {
      map.set(email, {
        email,
        name: cleanName || existing?.name || "",
        source: existing?.source || source,
      });
    }
  };

  // 1. Organizers from User (role=ORGANIZER) and OrganizerProfile
  for (const u of users) {
    const fullName =
      u.organizerProfile?.organizationName ||
      `${u.firstName || ""} ${u.lastName || ""}`.trim();
    if (u.role === UserRole.ORGANIZER) {
      upsertRecipient(organizers, u.email, fullName, "organizer");
      upsertRecipient(all, u.email, fullName, "organizer");
    } else if (u.role === UserRole.CUSTOMER) {
      upsertRecipient(customers, u.email, fullName, "customer");
      upsertRecipient(all, u.email, fullName, "customer");
    }
  }

  for (const org of organizerProfiles) {
    const orgDisplay =
      org.organizationName ||
      `${org.user?.firstName || ""} ${org.user?.lastName || ""}`.trim();
    upsertRecipient(organizers, org.contactEmail, orgDisplay, "organizer");
    upsertRecipient(all, org.contactEmail, orgDisplay, "organizer");
    if (org.user?.email) {
      upsertRecipient(organizers, org.user.email, orgDisplay, "organizer");
      upsertRecipient(all, org.user.email, orgDisplay, "organizer");
    }
  }

  // 2. Customers & Guest Ticket Buyers from Bookings
  for (const b of bookings) {
    upsertRecipient(customers, b.customerEmail, b.customerName, "buyer");
    upsertRecipient(all, b.customerEmail, b.customerName, "buyer");
  }

  // 3. Wristband / Tag Buyers
  for (const w of wristbandOrders) {
    upsertRecipient(customers, w.customerEmail, w.customerName, "buyer");
    upsertRecipient(all, w.customerEmail, w.customerName, "buyer");
  }

  return { organizers, customers, all };
}

export function parseCustomEmailList(raw: string): BroadcastRecipient[] {
  const map = new Map<string, BroadcastRecipient>();
  const tokens = raw
    .split(/[\r\n,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  for (const token of tokens) {
    // Support either "email@domain.com" or "Name <email@domain.com>"
    const angleMatch = token.match(/^([^<]+)<([^>]+)>$/);
    const rawName = angleMatch ? angleMatch[1].trim() : "";
    const rawEmail = angleMatch ? angleMatch[2].trim() : token;
    const email = normalizeEmail(rawEmail);
    if (email && !map.has(email)) {
      map.set(email, {
        email,
        name: rawName,
        source: "custom",
      });
    }
  }

  return Array.from(map.values());
}

export async function resolveBroadcastRecipients(options: {
  audienceType: BroadcastAudienceType;
  eventId?: string;
  customEmails?: string;
}): Promise<{
  recipients: BroadcastRecipient[];
  audienceLabel: string;
}> {
  if (options.audienceType === "CUSTOM") {
    const recipients = parseCustomEmailList(options.customEmails || "");
    return {
      recipients,
      audienceLabel: `Custom List (${recipients.length})`,
    };
  }

  if (options.audienceType === "EVENT") {
    if (!options.eventId) {
      throw new BadRequestError("Please select an event for Event Attendees.");
    }
    const [event, bookings] = await Promise.all([
      prisma.event.findUnique({
        where: { id: options.eventId },
        select: { id: true, title: true },
      }),
      prisma.booking.findMany({
        where: {
          eventId: options.eventId,
          status: { in: [BookingStatus.CONFIRMED, BookingStatus.PENDING] },
        },
        select: {
          customerEmail: true,
          customerName: true,
        },
      }),
    ]);

    if (!event) {
      throw new BadRequestError("Selected event was not found.");
    }

    const map = new Map<string, BroadcastRecipient>();
    for (const b of bookings) {
      const email = normalizeEmail(b.customerEmail);
      if (!email) continue;
      if (!map.has(email)) {
        map.set(email, {
          email,
          name: (b.customerName || "").trim(),
          source: "buyer",
        });
      }
    }

    return {
      recipients: Array.from(map.values()).sort((a, b) =>
        a.email.localeCompare(b.email)
      ),
      audienceLabel: `Event: ${event.title}`,
    };
  }

  const collected = await collectPlatformAudiences();

  if (options.audienceType === "ORGANIZERS") {
    return {
      recipients: Array.from(collected.organizers.values()).sort((a, b) =>
        a.email.localeCompare(b.email)
      ),
      audienceLabel: "All Organizers",
    };
  }

  if (options.audienceType === "CUSTOMERS") {
    return {
      recipients: Array.from(collected.customers.values()).sort((a, b) =>
        a.email.localeCompare(b.email)
      ),
      audienceLabel: "All Customers & Ticket Buyers",
    };
  }

  return {
    recipients: Array.from(collected.all.values()).sort((a, b) =>
      a.email.localeCompare(b.email)
    ),
    audienceLabel: "All Emails (Organizers + Customers)",
  };
}

export async function getBroadcastHistory(): Promise<BroadcastHistoryItem[]> {
  try {
    const setting = await prisma.platformSetting.findUnique({
      where: { key: BROADCAST_HISTORY_SETTING_KEY },
      select: { value: true },
    });
    if (Array.isArray(setting?.value)) {
      return setting.value as unknown as BroadcastHistoryItem[];
    }
  } catch {
    // Non-fatal
  }
  return [];
}

async function appendBroadcastHistory(
  item: BroadcastHistoryItem,
  updatedById?: string
): Promise<void> {
  try {
    const existing = await getBroadcastHistory();
    const updated = [item, ...existing].slice(0, MAX_HISTORY_ITEMS);
    await prisma.platformSetting.upsert({
      where: { key: BROADCAST_HISTORY_SETTING_KEY },
      create: {
        key: BROADCAST_HISTORY_SETTING_KEY,
        value: updated as unknown as object,
        description: "Recent admin bulk email broadcast history.",
        updatedById: updatedById ?? null,
      },
      update: {
        value: updated as unknown as object,
        updatedById: updatedById ?? null,
      },
    });
  } catch (err) {
    console.warn("[BroadcastService] Failed to persist broadcast history:", err);
  }
}

export async function getBroadcastAudienceOverview() {
  const appUrl = getTrustedAppBaseUrl().replace(/\/+$/, "");
  const [collected, events, history] = await Promise.all([
    collectPlatformAudiences(),
    prisma.event.findMany({
      orderBy: { startsAt: "desc" },
      take: 100,
      select: {
        id: true,
        title: true,
        slug: true,
        startsAt: true,
        endsAt: true,
        updatedAt: true,
        status: true,
        isOnline: true,
        venue: true,
        city: true,
        currency: true,
        organizer: {
          select: {
            organizationName: true,
          },
        },
        ticketTypes: {
          where: { isActive: true },
          select: {
            price: true,
          },
          orderBy: { price: "asc" },
          take: 1,
        },
        _count: {
          select: { bookings: true },
        },
      },
    }),
    getBroadcastHistory(),
  ]);

  const bannerHints = await fetchBannerUrlHints(events.map((e) => e.id));
  const lastPromotedByEvent = new Map<string, string>();
  for (const h of history) {
    if (h.eventId && !lastPromotedByEvent.has(h.eventId)) {
      lastPromotedByEvent.set(h.eventId, h.createdAt);
    }
  }

  return {
    appUrl,
    counts: {
      all: collected.all.size,
      organizers: collected.organizers.size,
      customers: collected.customers.size,
    },
    sampleRecipients: {
      all: Array.from(collected.all.values())
        .slice(0, 6)
        .map((r) => r.email),
      organizers: Array.from(collected.organizers.values())
        .slice(0, 6)
        .map((r) => r.email),
      customers: Array.from(collected.customers.values())
        .slice(0, 6)
        .map((r) => r.email),
    },
    events: events.map((e) => {
      const relativeOrUrl = toPublicBannerUrl(
        bannerHints.get(e.id) ?? null,
        e.slug,
        e.updatedAt
      );
      const absoluteBannerUrl = relativeOrUrl
        ? relativeOrUrl.startsWith("/")
          ? `${appUrl}${relativeOrUrl}`
          : relativeOrUrl
        : null;
      const lowestTier = e.ticketTypes[0];

      return {
        id: e.id,
        title: e.title,
        slug: e.slug,
        startsAt: e.startsAt.toISOString(),
        endsAt: e.endsAt.toISOString(),
        status: e.status,
        isOnline: e.isOnline,
        venue: e.venue,
        city: e.city,
        currency: e.currency,
        organizerName: e.organizer.organizationName,
        minPrice: lowestTier ? Number(lowestTier.price) : null,
        bannerUrl: absoluteBannerUrl,
        bookingCount: e._count.bookings,
        lastPromotedAt: lastPromotedByEvent.get(e.id) ?? null,
      };
    }),
    history,
  };
}

export async function dispatchAdminBroadcast(params: {
  actorUserId: string;
  actorEmail: string;
  mode: "TEST" | "SEND";
  testEmail?: string;
  audienceType: BroadcastAudienceType;
  eventId?: string;
  promotedEventId?: string;
  customEmails?: string;
  offset?: number;
  limit?: number;
  cumulativeSent?: number;
  cumulativeFailed?: number;
  cumulativeFailedSample?: string[];
  content: BroadcastContentInput;
}) {
  const provider = getBroadcastEmailProvider();
  const { publicUrl: publicImageUrl, attachment: imageAttachment } =
    await resolvePublicBroadcastImageUrl(
      params.content.imageUrl,
      params.actorUserId
    );
  const resolvedContent: BroadcastContentInput = {
    ...params.content,
    imageUrl: publicImageUrl,
  };
  const attachments = imageAttachment ? [imageAttachment] : undefined;

  if (params.mode === "TEST") {
    const targetEmail = normalizeEmail(params.testEmail || params.actorEmail);
    if (!targetEmail) {
      throw new BadRequestError("Please enter a valid test email address.");
    }

    const built = buildBroadcastEmailContent(resolvedContent, "Admin Preview");
    await provider.sendEmail({
      to: targetEmail,
      subject: `[TEST] ${built.subject}`,
      body: built.textBody,
      htmlBody: built.htmlBody,
      attachments,
    });

    return {
      mode: "TEST" as const,
      totalRecipients: 1,
      sentCount: 1,
      failedCount: 0,
      failedSample: [] as string[],
      testEmail: targetEmail,
      resolvedImageUrl: publicImageUrl ?? null,
    };
  }

  const { recipients, audienceLabel } = await resolveBroadcastRecipients({
    audienceType: params.audienceType,
    eventId: params.eventId,
    customEmails: params.customEmails,
  });

  if (recipients.length === 0) {
    throw new BadRequestError(
      "No valid email recipients were found for the selected audience."
    );
  }

  const safeOffset = Math.max(0, params.offset ?? 0);
  const safeLimit =
    params.limit !== undefined
      ? Math.min(100, Math.max(1, params.limit))
      : recipients.length;
  const targetChunk = recipients.slice(safeOffset, safeOffset + safeLimit);

  let chunkSentCount = 0;
  let chunkFailedCount = 0;
  const chunkFailedSample: string[] = [];

  for (let i = 0; i < targetChunk.length; i += DISPATCH_BATCH_SIZE) {
    const batch = targetChunk.slice(i, i + DISPATCH_BATCH_SIZE);
    const results = await Promise.allSettled(
      batch.map(async (recipient) => {
        const built = buildBroadcastEmailContent(
          resolvedContent,
          recipient.name
        );
        await provider.sendEmail({
          to: recipient.email,
          subject: built.subject,
          body: built.textBody,
          htmlBody: built.htmlBody,
          attachments,
        });
      })
    );

    results.forEach((res, idx) => {
      if (res.status === "fulfilled") {
        chunkSentCount += 1;
      } else {
        chunkFailedCount += 1;
        const failedEmail = batch[idx]?.email;
        if (failedEmail && chunkFailedSample.length < 10) {
          chunkFailedSample.push(failedEmail);
        }
      }
    });
  }

  const nextOffset = safeOffset + targetChunk.length;
  const done = nextOffset >= recipients.length || targetChunk.length === 0;
  const cumulativeSent = (params.cumulativeSent ?? 0) + chunkSentCount;
  const cumulativeFailed = (params.cumulativeFailed ?? 0) + chunkFailedCount;
  const mergedFailedSample = Array.from(
    new Set([...(params.cumulativeFailedSample ?? []), ...chunkFailedSample])
  ).slice(0, 10);

  let historyItem: BroadcastHistoryItem | null = null;
  if (done) {
    historyItem = {
      id: `bc_${crypto.randomBytes(6).toString("hex")}`,
      subject: params.content.subject.trim(),
      audienceType: params.audienceType,
      audienceLabel,
      ...(params.promotedEventId?.trim()
        ? { eventId: params.promotedEventId.trim() }
        : {}),
      totalRecipients: recipients.length,
      sentCount: cumulativeSent,
      failedCount: cumulativeFailed,
      failedSample: mergedFailedSample,
      sentByEmail: params.actorEmail,
      createdAt: new Date().toISOString(),
    };

    await Promise.all([
      appendBroadcastHistory(historyItem, params.actorUserId),
      prisma.auditLog
        .create({
          data: {
            userId: params.actorUserId,
            action: "ADMIN_EMAIL_BROADCAST",
            entityType: "EmailBroadcast",
            entityId: historyItem.id,
            metadata: {
              subject: historyItem.subject,
              audienceType: historyItem.audienceType,
              audienceLabel: historyItem.audienceLabel,
              eventId: historyItem.eventId ?? null,
              totalRecipients: historyItem.totalRecipients,
              sentCount: historyItem.sentCount,
              failedCount: historyItem.failedCount,
            },
          },
        })
        .catch(() => {}),
    ]);
  }

  return {
    mode: "SEND" as const,
    broadcast: historyItem,
    totalRecipients: recipients.length,
    offset: safeOffset,
    processedCount: targetChunk.length,
    nextOffset,
    done,
    sentCount: chunkSentCount,
    failedCount: chunkFailedCount,
    cumulativeSent,
    cumulativeFailed,
    failedSample: mergedFailedSample,
    resolvedImageUrl: publicImageUrl ?? null,
  };
}
