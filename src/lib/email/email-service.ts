import { prisma } from "@/lib/prisma";
import { Prisma, UserRole } from "@prisma/client";
import { getTrustedAppBaseUrl } from "@/lib/auth/csrf";
import {
  ConflictError,
  NotFoundError,
  TooManyRequestsError,
} from "@/lib/api/api-error";
import { generateLegacyTicketPdf } from "@/lib/tickets/ticket-pdf-generator";
import { formatEventDateTime } from "@/lib/format";

export interface EmailAttachment {
  name: string;
  mimeType: string;
  contentBase64: string;
}

export interface EmailMessage {
  to: string;
  subject: string;
  body: string;
  htmlBody?: string;
  attachments?: EmailAttachment[];
}

export interface IssuedTicketEmailItem {
  ticketId: string;
  ticketNumber: string;
  tierName: string;
  attendeeName: string;
  attendeeEmail: string;
  pricePaid: string;
  currency: string;
  qrPayload: string;
}

export interface TicketConfirmationEmailPayload {
  bookingId: string;
  bookingReference: string;
  guestAccessToken?: string | null;
  bookedAt?: string | null;
  customerName: string;
  customerEmail: string;
  customerPhone?: string | null;
  eventTitle: string;
  eventSlug?: string | null;
  eventStartsAt: string;
  eventEndsAt?: string | null;
  eventVenue: string;
  eventBannerUrl?: string | null;
  organizerLogoUrl?: string | null;
  ticketInstructions?: string | null;
  meetingUrl?: string | null;
  websiteTitle?: string | null;
  totalAmount: string;
  serviceFee?: string | null;
  feePayer?: "CUSTOMER_PAYS" | "ORGANIZER_PAYS" | null;
  paymentMethod?: string | null;
  paymentStatus?: string | null;
  currency: string;
  tickets: IssuedTicketEmailItem[];
}

export interface EmailProvider {
  readonly providerName: "zeptomail" | "mock";
  sendEmail(message: EmailMessage): Promise<void>;
  sendVerificationEmail(to: string, token: string, name: string): Promise<void>;
  sendPasswordResetEmail(to: string, token: string, name: string): Promise<void>;
  sendTicketConfirmationEmail(payload: TicketConfirmationEmailPayload): Promise<void>;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Legacy `emailShell()` wrapper matching `app/Http/Helpers/Helper.php:784-848`.
 */
export function wrapInLegacyEmailShell(
  innerHtml: string,
  websiteTitle: string,
  appUrl: string
): string {
  const year = new Date().getFullYear();
  const titleEsc = escapeHtml(websiteTitle);
  const logoUrl = `${appUrl.replace(/\/+$/, "")}/brand/logo.png`;
  const font =
    "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${titleEsc}</title></head>
<body style="margin:0;padding:0;background:#f4f1ea;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f4f1ea;">
  <tr><td align="center" style="padding:32px 16px;">
    <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0"
           style="width:600px;max-width:100%;background:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e4dfd2;">

      <tr><td style="height:4px;background:#f5b93c;line-height:4px;font-size:0;">&nbsp;</td></tr>

      <tr><td style="padding:28px 32px 0 32px;">
        <img src="${escapeHtml(logoUrl)}" alt="${titleEsc}" height="32" style="height:32px;width:auto;border:0;display:block;">
      </td></tr>

      <tr><td style="padding:24px 32px 32px 32px;font-family:${font};font-size:16px;line-height:1.6;color:#3c3930;">
        ${innerHtml}
      </td></tr>

      <tr><td style="padding:20px 32px;background:#faf8f3;border-top:1px solid #e4dfd2;font-family:${font};font-size:12px;line-height:1.5;color:#8a857a;">
        &copy; ${year} ${titleEsc}. This is an automated message, please do not reply.
      </td></tr>

    </table>
  </td></tr>
</table>
</body></html>`;
}

export function buildTicketEmailContent(payload: TicketConfirmationEmailPayload): {
  subject: string;
  body: string;
  htmlBody: string;
} {
  const appUrl = getTrustedAppBaseUrl().replace(/\/+$/, "");
  const customerName = payload.customerName?.trim() || "Guest";
  const orderId = payload.bookingReference;
  const title = payload.eventTitle;
  const websiteTitle = payload.websiteTitle?.trim() || "JMBTickets";
  const meetingUrl = payload.meetingUrl?.trim() || null;

  const subject = `Your Tickets for ${title} (Order #${orderId})`;

  const downloadLinks = payload.tickets.map((t, idx) => {
    const label =
      payload.tickets.length > 1
        ? `Download ticket ${idx + 1}`
        : "Download your ticket";
    const pdfUrl = payload.guestAccessToken
      ? `${appUrl}/api/tickets/${encodeURIComponent(t.ticketId)}/pdf?token=${encodeURIComponent(payload.guestAccessToken)}`
      : `${appUrl}/api/tickets/${encodeURIComponent(t.ticketId)}/pdf`;
    return { label, pdfUrl };
  });

  const bodyLines = [
    `Hi ${customerName},`,
    "",
    "You have successfully enrol in the following event.",
    "",
    `Booking Id: #${orderId}`,
    `Event: ${title}`,
    "",
    "Also, we have attached an invoice in this mail.",
  ];

  if (meetingUrl) {
    bodyLines.push("", `Meeting Link: ${meetingUrl}`);
  }

  bodyLines.push("", "Best regards.", websiteTitle);

  if (downloadLinks.length > 0) {
    bodyLines.push("");
    for (const link of downloadLinks) {
      bodyLines.push(`${link.label}: ${link.pdfUrl}`);
    }
  }

  const body = bodyLines.join("\n");

  const safeCustomerName = escapeHtml(customerName);
  const safeOrderId = escapeHtml(orderId);
  const safeTitle = escapeHtml(title);
  const safeWebsiteTitle = escapeHtml(websiteTitle);

  const eventTitleHtml = payload.eventSlug
    ? `<a href="${escapeHtml(`${appUrl}/events/${encodeURIComponent(payload.eventSlug)}`)}" style="color:#0f0e0c;text-decoration:underline;font-weight:600;">${safeTitle}</a>`
    : safeTitle;

  let meetingLinkHtml = "";
  if (meetingUrl) {
    const safeMeetingUrl = escapeHtml(meetingUrl);
    const isSafeHttpUrl = /^https?:\/\//i.test(meetingUrl);
    meetingLinkHtml = isSafeHttpUrl
      ? `\n<p style="margin:0 0 16px;word-break:break-word;">Meeting Link: <a href="${safeMeetingUrl}" target="_blank" rel="noopener noreferrer" style="color:#0f0e0c;text-decoration:underline;">${safeMeetingUrl}</a></p>`
      : `\n<p style="margin:0 0 16px;word-break:break-word;">Meeting Link: ${safeMeetingUrl}</p>`;
  }

  // Exact legacy `TicketPdf::downloadLinksHtml` buttons
  const downloadButtonsHtml =
    downloadLinks.length > 0
      ? `\n<div style="margin-top:24px;">${downloadLinks
          .map(
            (link) =>
              `<a href="${escapeHtml(link.pdfUrl)}" style="display:inline-block;margin:0 8px 8px 0;padding:10px 18px;border-radius:8px;background:#0f0e0c;color:#ffffff;text-decoration:none;font-weight:600;font-size:14px;">${escapeHtml(link.label)}</a>`
          )
          .join("")}</div>`
      : "";

  const innerHtml = `
<p style="margin:0 0 16px;">Hi <span style="font-weight:600;">${safeCustomerName}</span>,</p>
<p style="margin:0 0 16px;">You have successfully enrol in the following event.</p>
<p style="margin:0 0 16px;">Booking Id: #${safeOrderId}<br />Event: ${eventTitleHtml}</p>
<p style="margin:0 0 16px;">Also, we have attached an invoice in this mail.</p>${meetingLinkHtml}
<p style="margin:0;">Best regards.<br />${safeWebsiteTitle}</p>${downloadButtonsHtml}
  `.trim();

  const htmlBody = wrapInLegacyEmailShell(innerHtml, websiteTitle, appUrl);

  return { subject, body, htmlBody };
}

/**
 * Builds one legacy V2 E-Ticket PDF attachment per ticket (`{bookingReference}__{index}.pdf`).
 */
export async function generateTicketPdfAttachments(
  payload: TicketConfirmationEmailPayload
): Promise<EmailAttachment[]> {
  if (!payload.tickets || payload.tickets.length === 0) {
    return [];
  }

  const attachments: EmailAttachment[] = [];
  const total = payload.tickets.length;

  for (let i = 0; i < total; i++) {
    const t = payload.tickets[i];
    try {
      const generated = await generateLegacyTicketPdf({
        websiteTitle: payload.websiteTitle || "JMBTickets",
        bookingReference: payload.bookingReference,
        bookedAt: payload.bookedAt,
        customerName: payload.customerName,
        customerEmail: payload.customerEmail,
        customerPhone: payload.customerPhone,
        eventTitle: payload.eventTitle,
        eventStartsAt: payload.eventStartsAt,
        eventEndsAt: payload.eventEndsAt,
        eventVenue: payload.eventVenue,
        eventBannerUrl: payload.eventBannerUrl,
        organizerLogoUrl: payload.organizerLogoUrl,
        ticketInstructions: payload.ticketInstructions,
        currency: payload.currency,
        totalAmount: payload.totalAmount,
        serviceFee: payload.serviceFee,
        feePayer: payload.feePayer,
        paymentMethod: payload.paymentMethod,
        paymentStatus: payload.paymentStatus,
        ticketNumber: t.ticketNumber,
        tierName: t.tierName,
        attendeeName: t.attendeeName,
        attendeeEmail: t.attendeeEmail,
        qrPayload: t.qrPayload,
        ticketIndex: i + 1,
        ticketTotal: total,
      });

      attachments.push({
        name: generated.filename,
        mimeType: generated.mimeType,
        contentBase64: generated.base64,
      });
    } catch (err) {
      console.error(
        `[TicketPdf] Failed to generate PDF attachment for ticket ${t.ticketNumber}:`,
        err
      );
    }
  }

  return attachments;
}

function buildVerificationEmailContent(
  name: string,
  verificationUrl: string,
  appUrl: string
): { subject: string; body: string; htmlBody: string } {
  const safeName = escapeHtml(name || "there");
  const safeUrl = escapeHtml(verificationUrl);
  const subject = "Verify your JMBTicket account";

  const body = [
    `Hello ${name || "there"},`,
    "",
    "Welcome to JMBTicket! Please verify your email address by opening the link below:",
    verificationUrl,
    "",
    "This verification link expires in 10 minutes.",
    "",
    "If you did not create a JMBTicket account, you can safely ignore this email.",
  ].join("\n");

  const innerHtml = `
    <h1 style="margin:0 0 12px;font-size:22px;line-height:1.3;color:#0f0e0c;">Verify your email address</h1>
    <p style="margin:0 0 16px;">Hello ${safeName},</p>
    <p style="margin:0 0 20px;">Thanks for signing up on <strong>JMBTicket</strong>. Please click the button below to verify your email address and activate your account.</p>
    <div style="margin:24px 0;">
      <a href="${safeUrl}" style="display:inline-block;padding:12px 24px;border-radius:8px;background:#0f0e0c;color:#ffffff;text-decoration:none;font-weight:700;font-size:14px;">Verify Email Address</a>
    </div>
    <p style="margin:0 0 16px;padding:12px 14px;background:#fdf5e4;border:1px solid #f5b93c;border-radius:8px;font-size:13px;color:#5e3f00;">
      <strong>Expires in 10 minutes:</strong> For your security, this verification link is only valid for 10 minutes. If it expires, you can request a fresh link from JMBTicket.
    </p>
    <p style="margin:0 0 8px;font-size:13px;color:#6b6760;">If the button doesn&apos;t work, copy and paste this link into your browser:</p>
    <p style="margin:0 0 16px;font-size:12px;word-break:break-all;color:#0f0e0c;"><a href="${safeUrl}" style="color:#0f0e0c;text-decoration:underline;">${safeUrl}</a></p>
    <p style="margin:0;font-size:12px;color:#8a857a;">If you did not create a JMBTicket account, you can safely ignore this email.</p>
  `;

  return {
    subject,
    body,
    htmlBody: wrapInLegacyEmailShell(innerHtml, "JMBTicket", appUrl),
  };
}

export class MockEmailProvider implements EmailProvider {
  public readonly providerName = "mock" as const;
  public outbox: EmailMessage[] = [];
  public simulateFailure = false;

  async sendEmail(message: EmailMessage): Promise<void> {
    if (this.simulateFailure) {
      throw new Error("Simulated email provider transport failure");
    }
    this.outbox.push(message);
    if (process.env.NODE_ENV !== "test") {
      console.log(
        `[Email Dispatch Mock] To: ${message.to} | Subject: ${message.subject}`
      );
    }
  }

  async sendVerificationEmail(
    to: string,
    token: string,
    name: string
  ): Promise<void> {
    const appUrl = getTrustedAppBaseUrl();
    const verificationUrl = `${appUrl}/verify-email?token=${token}`;
    const { subject, body, htmlBody } = buildVerificationEmailContent(
      name,
      verificationUrl,
      appUrl
    );

    await this.sendEmail({
      to,
      subject,
      body,
      htmlBody,
    });
  }

  async sendPasswordResetEmail(
    to: string,
    token: string,
    name: string
  ): Promise<void> {
    const appUrl = getTrustedAppBaseUrl();
    const resetUrl = `${appUrl}/reset-password?token=${token}`;

    await this.sendEmail({
      to,
      subject: "Reset your JMBTicket password",
      body: `Hello ${name},\n\nYou requested a password reset. Please click the link below to set a new password:\n${resetUrl}\n\nThis link will expire in 1 hour. If you did not request this, please ignore this email.`,
      htmlBody: `<p>Hello ${name},</p><p>You requested a password reset. Click below to set a new password:</p><p><a href="${resetUrl}">${resetUrl}</a></p><p>This link expires in 1 hour.</p>`,
    });
  }

  async sendTicketConfirmationEmail(
    payload: TicketConfirmationEmailPayload
  ): Promise<void> {
    const { subject, body, htmlBody } = buildTicketEmailContent(payload);
    const attachments = await generateTicketPdfAttachments(payload);
    await this.sendEmail({
      to: payload.customerEmail,
      subject,
      body,
      htmlBody,
      attachments,
    });
  }
}

export class ZeptoMailEmailProvider implements EmailProvider {
  public readonly providerName = "zeptomail" as const;

  constructor(
    private readonly apiKey: string,
    private readonly fromEmail: string = "tickets@jmbticket.com",
    private readonly apiHost: string = process.env.ZEPTO_MAIL_API_HOST?.trim() ||
      "https://cpaas.zoho.com"
  ) {}

  private getEndpointUrl(): string {
    const normalizedHost = this.apiHost
      .trim()
      .replace(/^https?:\/\//i, "")
      .replace(/\/+$/, "");
    return `https://${normalizedHost}/v1.1/email`;
  }

  private formatAuthHeader(): string {
    const raw = this.apiKey.trim();
    if (!raw.toLowerCase().startsWith("zoho-enczapikey")) {
      return `Zoho-enczapikey ${raw}`;
    }
    if (raw.toLowerCase().startsWith("zoho-enczapikey") && !raw.startsWith("Zoho-enczapikey ")) {
      return `Zoho-enczapikey ${raw.slice("zoho-enczapikey".length).trim()}`;
    }
    return raw;
  }

  private async dispatchZeptoRequest(
    message: EmailMessage,
    includeAttachments: boolean
  ): Promise<Response> {
    const payload: Record<string, unknown> = {
      from: { address: this.fromEmail, name: "JMBTicket" },
      to: [{ email_address: { address: message.to } }],
      subject: message.subject,
      textbody: message.body,
      htmlbody: message.htmlBody || `<pre>${message.body}</pre>`,
    };

    if (
      includeAttachments &&
      message.attachments &&
      message.attachments.length > 0
    ) {
      payload.attachments = message.attachments.map((att) => ({
        content: att.contentBase64,
        mime_type: att.mimeType,
        name: att.name,
      }));
    }

    return fetch(this.getEndpointUrl(), {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        Authorization: this.formatAuthHeader(),
      },
      body: JSON.stringify(payload),
    });
  }

  async sendEmail(message: EmailMessage): Promise<void> {
    const hasAttachments = Boolean(
      message.attachments && message.attachments.length > 0
    );
    const response = await this.dispatchZeptoRequest(message, hasAttachments);

    if (!response.ok) {
      const errorDetail = await response.text().catch(() => "");

      // Mirror legacy SiteMailer resilience: if gateway rejects payload with attachments
      // (e.g. HTTP 413 payload too large / attachment rejection), retry cleanly without
      // attachments because the email body carries direct PDF download buttons.
      if (
        hasAttachments &&
        (response.status === 413 ||
          response.status === 400 ||
          response.status === 422)
      ) {
        console.warn(
          `[ZeptoMail] Attachment dispatch returned HTTP ${response.status}; retrying without attachments.`
        );
        const fallbackRes = await this.dispatchZeptoRequest(message, false);
        if (fallbackRes.ok) {
          return;
        }
        const fallbackDetail = await fallbackRes.text().catch(() => "");
        throw new Error(
          `ZeptoMail HTTP ${fallbackRes.status} dispatch failure${fallbackDetail ? `: ${fallbackDetail.slice(0, 200)}` : ""}`
        );
      }

      throw new Error(
        `ZeptoMail HTTP ${response.status} dispatch failure${errorDetail ? `: ${errorDetail.slice(0, 200)}` : ""}`
      );
    }
  }

  async sendVerificationEmail(
    to: string,
    token: string,
    name: string
  ): Promise<void> {
    const appUrl = getTrustedAppBaseUrl();
    const verificationUrl = `${appUrl}/verify-email?token=${token}`;
    const { subject, body, htmlBody } = buildVerificationEmailContent(
      name,
      verificationUrl,
      appUrl
    );
    await this.sendEmail({
      to,
      subject,
      body,
      htmlBody,
    });
  }

  async sendPasswordResetEmail(
    to: string,
    token: string,
    name: string
  ): Promise<void> {
    const appUrl = getTrustedAppBaseUrl();
    const resetUrl = `${appUrl}/reset-password?token=${token}`;
    await this.sendEmail({
      to,
      subject: "Reset your JMBTicket password",
      body: `Hello ${name},\n\nReset your password: ${resetUrl}`,
      htmlBody: `<p>Hello ${name},</p><p><a href="${resetUrl}">Reset your password</a></p>`,
    });
  }

  async sendTicketConfirmationEmail(
    payload: TicketConfirmationEmailPayload
  ): Promise<void> {
    const { subject, body, htmlBody } = buildTicketEmailContent(payload);
    const attachments = await generateTicketPdfAttachments(payload);
    await this.sendEmail({
      to: payload.customerEmail,
      subject,
      body,
      htmlBody,
      attachments,
    });
  }
}

export const mockEmailProvider = new MockEmailProvider();

export class EmailConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EmailConfigurationError";
  }
}

export interface EmailEnvOptions {
  NODE_ENV?: string;
  VERCEL_ENV?: string;
  DISABLE_OUTBOUND_EMAIL?: string;
  ZEPTO_MAIL_API_KEY?: string;
  ZEPTO_MAIL_FROM_EMAIL?: string;
  ZEPTO_MAIL_API_HOST?: string;
  [key: string]: string | undefined;
}

export function isOutboundEmailDisabled(
  env: EmailEnvOptions = process.env
): boolean {
  // In Preview environments, outbound email is always disabled to ensure test safety
  if (env.VERCEL_ENV === "preview") {
    return true;
  }
  return env.DISABLE_OUTBOUND_EMAIL?.trim().toLowerCase() === "true";
}

/**
 * Validates required production email provider credentials without exposing secret values.
 */
export function assertProductionEmailConfig(
  env: EmailEnvOptions = process.env
): void {
  if (isOutboundEmailDisabled(env)) {
    return;
  }
  const isProd =
    env.NODE_ENV === "production" && env.VERCEL_ENV !== "preview";
  if (isProd) {
    const zeptoKey = env.ZEPTO_MAIL_API_KEY?.trim();
    const zeptoFrom = env.ZEPTO_MAIL_FROM_EMAIL?.trim();

    if (!zeptoKey) {
      throw new EmailConfigurationError(
        "Missing required production email credential: ZEPTO_MAIL_API_KEY must be configured."
      );
    }
    if (!zeptoFrom || !zeptoFrom.includes("@")) {
      throw new EmailConfigurationError(
        "Missing or invalid production sender address: ZEPTO_MAIL_FROM_EMAIL must be configured."
      );
    }
  }
}

export function getActiveEmailProvider(): EmailProvider {
  if (isOutboundEmailDisabled()) {
    return mockEmailProvider;
  }
  const isProd =
    process.env.NODE_ENV === "production" && process.env.VERCEL_ENV !== "preview";
  if (isProd) {
    assertProductionEmailConfig();
    const zeptoKey = process.env.ZEPTO_MAIL_API_KEY!.trim();
    const zeptoFrom = process.env.ZEPTO_MAIL_FROM_EMAIL!.trim();
    const zeptoHost = process.env.ZEPTO_MAIL_API_HOST?.trim();
    return new ZeptoMailEmailProvider(zeptoKey, zeptoFrom, zeptoHost);
  }
  return mockEmailProvider;
}

// Default dynamic email service proxy (always dispatches via getActiveEmailProvider())
export const emailService: EmailProvider = {
  get providerName() {
    return getActiveEmailProvider().providerName;
  },
  sendEmail: (message: EmailMessage) => getActiveEmailProvider().sendEmail(message),
  sendVerificationEmail: (to: string, token: string, name: string) =>
    getActiveEmailProvider().sendVerificationEmail(to, token, name),
  sendPasswordResetEmail: (to: string, token: string, name: string) =>
    getActiveEmailProvider().sendPasswordResetEmail(to, token, name),
  sendTicketConfirmationEmail: (payload: TicketConfirmationEmailPayload) =>
    getActiveEmailProvider().sendTicketConfirmationEmail(payload),
};

/**
 * Durable Transactional Email Outbox Processor.
 *
 * RELIABILITY GUARANTEES:
 * 1. Enqueues a single outbox job per booking using `idempotencyKey = "ticket-email:" + bookingId`.
 * 2. Prevents duplicate email jobs even if webhooks or verification endpoints are called 10 times.
 * 3. Email transport failures NEVER throw or invalidate a confirmed booking or issued tickets;
 *    instead, the failure is recorded in `EmailOutbox` (`status: "FAILED"`, `lastError`, `attempts`)
 *    and can be retried deterministically via `retryBookingTicketEmail(bookingId)`.
 */
export async function enqueueAndDispatchTicketEmail(
  payload: TicketConfirmationEmailPayload,
  providerOverride?: EmailProvider,
  options?: { forceResend?: boolean }
): Promise<{
  outboxId: string;
  status: "SENT" | "FAILED";
  attempts: number;
  error?: string;
}> {
  const idempotencyKey = `ticket-email:${payload.bookingId}`;
  const { subject } = buildTicketEmailContent(payload);

  // Upsert outbox record idempotently
  const existing = await prisma.emailOutbox.findUnique({
    where: { idempotencyKey },
  });

  if (existing && existing.status === "SENT" && !options?.forceResend) {
    return {
      outboxId: existing.id,
      status: "SENT",
      attempts: existing.attempts,
    };
  }

  const outboxRecord =
    existing
      ? await prisma.emailOutbox.update({
          where: { id: existing.id },
          data: {
            recipientEmail: payload.customerEmail,
            recipientName: payload.customerName,
            subject,
            payload: payload as unknown as Prisma.InputJsonValue,
            lastError: null,
          },
        })
      : await prisma.emailOutbox.create({
          data: {
            idempotencyKey,
            bookingId: payload.bookingId,
            recipientEmail: payload.customerEmail,
            recipientName: payload.customerName,
            subject,
            emailType: "TICKET_CONFIRMATION",
            payload: payload as unknown as Prisma.InputJsonValue,
            status: "PENDING",
            attempts: 0,
            maxAttempts: 3,
          },
        });

  const nextAttemptCount = outboxRecord.attempts + 1;

  try {
    const provider = providerOverride || getActiveEmailProvider();
    await provider.sendTicketConfirmationEmail(payload);

    await prisma.emailOutbox.update({
      where: { id: outboxRecord.id },
      data: {
        status: "SENT",
        attempts: nextAttemptCount,
        sentAt: new Date(),
        lastError: null,
      },
    });

    return {
      outboxId: outboxRecord.id,
      status: "SENT",
      attempts: nextAttemptCount,
    };
  } catch (err) {
    const errorMessage =
      err instanceof Error ? err.message : "Email dispatch failed";
    const backoffSeconds = Math.min(300, Math.pow(2, nextAttemptCount) * 15);

    await prisma.emailOutbox.update({
      where: { id: outboxRecord.id },
      data: {
        status: "FAILED",
        attempts: nextAttemptCount,
        lastError: errorMessage,
        nextAttemptAt: new Date(Date.now() + backoffSeconds * 1000),
      },
    });

    return {
      outboxId: outboxRecord.id,
      status: "FAILED",
      attempts: nextAttemptCount,
      error: errorMessage,
    };
  }
}

/**
 * Retries a failed or pending ticket confirmation email from the durable outbox.
 *
 * CONCURRENCY & BACKOFF GUARANTEES:
 * 1. Acquires a row-level `FOR UPDATE` lock on the `EmailOutbox` row inside a transaction.
 * 2. Throws `NotFoundError` (HTTP 404) if no outbox record exists for the booking.
 * 3. Returns immediately without re-sending if already `SENT`.
 * 4. Enforces `maxAttempts` (`409 EMAIL_MAX_ATTEMPTS_EXCEEDED`) and `nextAttemptAt`
 *    (`429 EMAIL_RETRY_COOLDOWN` with `retryAfter` seconds) atomically before dispatch.
 * 5. Atomically transitions `PENDING`/`FAILED` -> `PROCESSING` and increments `attempts`
 *    before releasing the lock so concurrent requests cannot exceed `maxAttempts` or
 *    dispatch duplicate emails.
 */
export async function retryBookingTicketEmail(
  bookingId: string,
  providerOverride?: EmailProvider,
  now: Date = new Date()
): Promise<{
  outboxId: string;
  status: "SENT" | "FAILED";
  attempts: number;
  error?: string;
}> {
  const idempotencyKey = `ticket-email:${bookingId}`;

  const claim = await prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT id FROM "EmailOutbox" WHERE "idempotencyKey" = ${idempotencyKey} FOR UPDATE`;

      const outboxRecord = await tx.emailOutbox.findUnique({
        where: { idempotencyKey },
      });

      if (!outboxRecord) {
        throw new NotFoundError(
          `No ticket email outbox record found for booking ${bookingId}.`,
          "EMAIL_OUTBOX_NOT_FOUND"
        );
      }

      if (outboxRecord.status === "SENT") {
        return {
          alreadySent: true as const,
          outboxId: outboxRecord.id,
          attempts: outboxRecord.attempts,
        };
      }

      if (outboxRecord.status === "PROCESSING") {
        throw new ConflictError(
          "A ticket email delivery attempt is already in progress for this booking.",
          "EMAIL_RETRY_IN_PROGRESS"
        );
      }

      if (outboxRecord.attempts >= outboxRecord.maxAttempts) {
        throw new ConflictError(
          "Maximum ticket email delivery retry attempts have been reached for this booking.",
          "EMAIL_MAX_ATTEMPTS_EXCEEDED",
          {
            attempts: outboxRecord.attempts,
            maxAttempts: outboxRecord.maxAttempts,
          }
        );
      }

      if (
        outboxRecord.nextAttemptAt &&
        outboxRecord.nextAttemptAt.getTime() > now.getTime()
      ) {
        const retryAfter = Math.max(
          1,
          Math.ceil((outboxRecord.nextAttemptAt.getTime() - now.getTime()) / 1000)
        );
        throw new TooManyRequestsError(
          `Ticket email retry is not yet eligible. Please try again in ${retryAfter} seconds.`,
          "EMAIL_RETRY_COOLDOWN",
          {
            retryAfter,
            nextAttemptAt: outboxRecord.nextAttemptAt.toISOString(),
          }
        );
      }

      const nextAttemptCount = outboxRecord.attempts + 1;
      const backoffSeconds = Math.min(300, Math.pow(2, nextAttemptCount) * 15);

      const updated = await tx.emailOutbox.updateMany({
        where: {
          id: outboxRecord.id,
          status: { in: ["PENDING", "FAILED"] },
          attempts: outboxRecord.attempts,
        },
        data: {
          status: "PROCESSING",
          attempts: nextAttemptCount,
          nextAttemptAt: new Date(now.getTime() + backoffSeconds * 1000),
        },
      });

      if (updated.count !== 1) {
        throw new ConflictError(
          "Ticket email retry state changed concurrently.",
          "EMAIL_RETRY_CONFLICT"
        );
      }

      return {
        alreadySent: false as const,
        outboxId: outboxRecord.id,
        attempts: nextAttemptCount,
        backoffSeconds,
        payload:
          outboxRecord.payload as unknown as TicketConfirmationEmailPayload,
      };
    },
    { maxWait: 10000, timeout: 15000 }
  );

  if (claim.alreadySent) {
    return {
      outboxId: claim.outboxId,
      status: "SENT",
      attempts: claim.attempts,
    };
  }

  try {
    const provider = providerOverride || getActiveEmailProvider();
    await provider.sendTicketConfirmationEmail(claim.payload);

    await prisma.emailOutbox.update({
      where: { id: claim.outboxId },
      data: {
        status: "SENT",
        sentAt: new Date(),
        lastError: null,
      },
    });

    return {
      outboxId: claim.outboxId,
      status: "SENT",
      attempts: claim.attempts,
    };
  } catch (err) {
    const errorMessage =
      err instanceof Error ? err.message : "Email dispatch failed";

    await prisma.emailOutbox.update({
      where: { id: claim.outboxId },
      data: {
        status: "FAILED",
        lastError: errorMessage,
        nextAttemptAt: new Date(Date.now() + claim.backoffSeconds * 1000),
      },
    });

    return {
      outboxId: claim.outboxId,
      status: "FAILED",
      attempts: claim.attempts,
      error: errorMessage,
    };
  }
}

export const DEFAULT_ORGANIZER_SIGNUP_ALERT_EMAILS = [
  "info@jmbticket.com",
  "support@jmbticket.com",
] as const;

export interface NewOrganizerSignupAlertPayload {
  organizerId: string;
  organizationName: string;
  organizerSlug?: string | null;
  fullName: string;
  email: string;
  phone?: string | null;
  signedUpAt?: Date | string;
}

/**
 * Builds branded plain-text and HTML alert email content sent to the JMB team
 * whenever a new organizer submits the registration form.
 */
export function buildNewOrganizerSignupAlertEmailContent(
  payload: NewOrganizerSignupAlertPayload,
  appUrlOverride?: string
): {
  subject: string;
  body: string;
  htmlBody: string;
  reviewUrl: string;
} {
  const appUrl = (appUrlOverride || getTrustedAppBaseUrl()).replace(/\/+$/, "");
  const orgName = payload.organizationName.trim() || "New Organizer";
  const fullName = payload.fullName.trim() || "Unknown";
  const email = payload.email.trim();
  const phone = payload.phone?.trim() || "Not provided";
  const signedUpAtDate = payload.signedUpAt
    ? new Date(payload.signedUpAt)
    : new Date();
  const signedUpLabel = formatEventDateTime(signedUpAtDate)
    ? `${formatEventDateTime(signedUpAtDate)} (WAT)`
    : signedUpAtDate.toISOString();
  const reviewUrl = payload.organizerId
    ? `${appUrl}/admin/organizers/${encodeURIComponent(payload.organizerId)}`
    : `${appUrl}/admin/organizers`;

  const subject = `New Organizer Signup: ${orgName} — JMBTicket`;

  const body = [
    "New Organizer Registration on JMBTicket",
    "",
    `Organization / Brand: ${orgName}`,
    `Full Name: ${fullName}`,
    `Email: ${email}`,
    `Phone: ${phone}`,
    `Signed Up: ${signedUpLabel}`,
    "Status: Pending Verification",
    "",
    `Review & Verify Organizer: ${reviewUrl}`,
  ].join("\n");

  const innerHtml = `
    <p style="margin:0 0 8px 0;font-size:12px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#b45309;">
      New Organizer Alert
    </p>
    <h1 style="margin:0 0 12px 0;font-size:22px;line-height:1.3;color:#141310;">
      ${escapeHtml(orgName)} just signed up
    </h1>
    <p style="margin:0 0 20px 0;font-size:15px;color:#555046;">
      A new event organizer has submitted the registration form on JMBTicket and is awaiting verification.
    </p>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"
           style="margin:0 0 24px 0;background:#faf8f3;border:1px solid #e4dfd2;border-radius:8px;">
      <tr>
        <td style="padding:12px 16px;border-bottom:1px solid #e4dfd2;font-size:13px;color:#8a857a;width:38%;">Brand / Organization</td>
        <td style="padding:12px 16px;border-bottom:1px solid #e4dfd2;font-size:14px;font-weight:700;color:#141310;">${escapeHtml(orgName)}</td>
      </tr>
      <tr>
        <td style="padding:12px 16px;border-bottom:1px solid #e4dfd2;font-size:13px;color:#8a857a;">Full Name</td>
        <td style="padding:12px 16px;border-bottom:1px solid #e4dfd2;font-size:14px;font-weight:600;color:#141310;">${escapeHtml(fullName)}</td>
      </tr>
      <tr>
        <td style="padding:12px 16px;border-bottom:1px solid #e4dfd2;font-size:13px;color:#8a857a;">Email Address</td>
        <td style="padding:12px 16px;border-bottom:1px solid #e4dfd2;font-size:14px;color:#141310;">
          <a href="mailto:${escapeHtml(email)}" style="color:#141310;text-decoration:underline;">${escapeHtml(email)}</a>
        </td>
      </tr>
      <tr>
        <td style="padding:12px 16px;border-bottom:1px solid #e4dfd2;font-size:13px;color:#8a857a;">Phone Number</td>
        <td style="padding:12px 16px;border-bottom:1px solid #e4dfd2;font-size:14px;color:#141310;">${escapeHtml(phone)}</td>
      </tr>
      <tr>
        <td style="padding:12px 16px;border-bottom:1px solid #e4dfd2;font-size:13px;color:#8a857a;">Signed Up At</td>
        <td style="padding:12px 16px;border-bottom:1px solid #e4dfd2;font-size:14px;color:#141310;">${escapeHtml(signedUpLabel)}</td>
      </tr>
      <tr>
        <td style="padding:12px 16px;font-size:13px;color:#8a857a;">Status</td>
        <td style="padding:12px 16px;font-size:13px;font-weight:700;color:#b45309;">Pending Verification</td>
      </tr>
    </table>
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 16px 0;">
      <tr>
        <td align="center" style="border-radius:6px;background:#141310;">
          <a href="${escapeHtml(reviewUrl)}"
             style="display:inline-block;padding:12px 22px;font-size:14px;font-weight:700;color:#f5b93c;text-decoration:none;">
            Review &amp; Verify Organizer &rarr;
          </a>
        </td>
      </tr>
    </table>
    <p style="margin:0;font-size:12px;color:#8a857a;">
      Or open directly: <a href="${escapeHtml(reviewUrl)}" style="color:#555046;">${escapeHtml(reviewUrl)}</a>
    </p>
  `;

  return {
    subject,
    body,
    htmlBody: wrapInLegacyEmailShell(innerHtml, "JMBTicket", appUrl),
    reviewUrl,
  };
}

/**
 * Resolves the deduplicated list of recipients for new-organizer signup alerts:
 * - Default JMB team mailboxes (`info@jmbticket.com`, `support@jmbticket.com`)
 * - All active ADMIN & SUPER_ADMIN accounts in the database
 * - Any optional comma-separated addresses in `ORGANIZER_SIGNUP_ALERT_EMAILS`
 */
export async function resolveOrganizerSignupAlertRecipients(options?: {
  extraEnvValue?: string;
  includeAdminUsers?: boolean;
}): Promise<string[]> {
  const recipients = new Set<string>();
  const addAddress = (raw: string | null | undefined) => {
    const clean = (raw || "").trim().toLowerCase();
    if (clean && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) {
      recipients.add(clean);
    }
  };

  for (const addr of DEFAULT_ORGANIZER_SIGNUP_ALERT_EMAILS) {
    addAddress(addr);
  }

  const envValue =
    options?.extraEnvValue ?? process.env.ORGANIZER_SIGNUP_ALERT_EMAILS;
  if (envValue) {
    for (const part of envValue.split(",")) {
      addAddress(part);
    }
  }

  if (options?.includeAdminUsers !== false) {
    try {
      const admins = await prisma.user.findMany({
        where: {
          isActive: true,
          role: { in: [UserRole.ADMIN, UserRole.SUPER_ADMIN] },
        },
        select: { email: true },
      });
      for (const admin of admins) {
        addAddress(admin.email);
      }
    } catch (err) {
      console.error(
        "[OrganizerSignupAlert] Failed to query admin emails, falling back to default addresses:",
        err
      );
    }
  }

  return Array.from(recipients);
}

/**
 * Sends a new-organizer signup alert to all resolved JMB admin/team mailboxes.
 * Individual transport failures are logged and never abort other recipients or throw.
 */
export async function sendNewOrganizerSignupAlertEmails(
  payload: NewOrganizerSignupAlertPayload,
  options?: {
    recipients?: string[];
    provider?: EmailProvider;
    appUrl?: string;
  }
): Promise<{ attempted: string[]; sent: string[]; failed: Array<{ email: string; error: string }> }> {
  const recipients =
    options?.recipients ?? (await resolveOrganizerSignupAlertRecipients());
  const provider = options?.provider ?? getActiveEmailProvider();
  const { subject, body, htmlBody } = buildNewOrganizerSignupAlertEmailContent(
    payload,
    options?.appUrl
  );

  const sent: string[] = [];
  const failed: Array<{ email: string; error: string }> = [];

  await Promise.allSettled(
    recipients.map(async (to) => {
      try {
        await provider.sendEmail({
          to,
          subject,
          body,
          htmlBody,
        });
        sent.push(to);
      } catch (err) {
        const message =
          err instanceof Error ? err.message : "Failed to send alert email";
        failed.push({ email: to, error: message });
        console.error(
          `[OrganizerSignupAlert] Failed to send signup alert to ${to}:`,
          err
        );
      }
    })
  );

  return { attempted: recipients, sent, failed };
}
