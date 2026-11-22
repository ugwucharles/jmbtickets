import { prisma } from "@/lib/prisma";
import { Prisma } from "@prisma/client";
import { getTrustedAppBaseUrl } from "@/lib/auth/csrf";
import {
  ConflictError,
  NotFoundError,
  TooManyRequestsError,
} from "@/lib/api/api-error";

export interface EmailMessage {
  to: string;
  subject: string;
  body: string;
  htmlBody?: string;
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
  customerName: string;
  customerEmail: string;
  eventTitle: string;
  eventStartsAt: string;
  eventVenue: string;
  meetingUrl?: string | null;
  websiteTitle?: string | null;
  totalAmount: string;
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

function buildTicketEmailContent(payload: TicketConfirmationEmailPayload): {
  subject: string;
  body: string;
  htmlBody: string;
} {
  const customerName = payload.customerName?.trim() || "Guest";
  const orderId = payload.bookingReference;
  const title = payload.eventTitle;
  const websiteTitle = payload.websiteTitle?.trim() || "JMBTickets";
  const meetingUrl = payload.meetingUrl?.trim() || null;

  const subject = `Your Tickets for ${title} (Order #${orderId})`;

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

  const body = bodyLines.join("\n");

  const safeCustomerName = escapeHtml(customerName);
  const safeOrderId = escapeHtml(orderId);
  const safeTitle = escapeHtml(title);
  const safeWebsiteTitle = escapeHtml(websiteTitle);

  let meetingLinkHtml = "";
  if (meetingUrl) {
    const safeMeetingUrl = escapeHtml(meetingUrl);
    const isSafeHttpUrl = /^https?:\/\//i.test(meetingUrl);
    meetingLinkHtml = isSafeHttpUrl
      ? `\n      <p style="margin:0 0 16px;word-break:break-word;">Meeting Link: <a href="${safeMeetingUrl}" target="_blank" rel="noopener noreferrer" style="color:#0f0e0c;text-decoration:underline;">${safeMeetingUrl}</a></p>`
      : `\n      <p style="margin:0 0 16px;word-break:break-word;">Meeting Link: ${safeMeetingUrl}</p>`;
  }

  const htmlBody = `
    <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0f0e0c;max-width:600px;width:100%;margin:0 auto;padding:20px;box-sizing:border-box;font-size:15px;line-height:1.6;">
      <p style="margin:0 0 16px;">Hi <span style="font-weight:600;">${safeCustomerName}</span>,</p>
      <p style="margin:0 0 16px;">You have successfully enrol in the following event.</p>
      <p style="margin:0 0 16px;">Booking Id: #${safeOrderId}<br />Event: ${safeTitle}</p>
      <p style="margin:0 0 16px;">Also, we have attached an invoice in this mail.</p>${meetingLinkHtml}
      <p style="margin:0;">Best regards.<br />${safeWebsiteTitle}</p>
    </div>
  `.trim();

  return { subject, body, htmlBody };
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

    await this.sendEmail({
      to,
      subject: "Verify your JMBTicket account",
      body: `Hello ${name},\n\nPlease verify your email address by clicking the link below:\n${verificationUrl}\n\nThis link will expire in 24 hours.`,
      htmlBody: `<p>Hello ${name},</p><p>Please verify your email address by clicking the link below:</p><p><a href="${verificationUrl}">${verificationUrl}</a></p><p>This link expires in 24 hours.</p>`,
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
    await this.sendEmail({
      to: payload.customerEmail,
      subject,
      body,
      htmlBody,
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

  async sendEmail(message: EmailMessage): Promise<void> {
    const response = await fetch(this.getEndpointUrl(), {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        Authorization: this.formatAuthHeader(),
      },
      body: JSON.stringify({
        from: { address: this.fromEmail, name: "JMBTicket" },
        to: [{ email_address: { address: message.to } }],
        subject: message.subject,
        textbody: message.body,
        htmlbody: message.htmlBody || `<pre>${message.body}</pre>`,
      }),
    });

    if (!response.ok) {
      const errorDetail = await response.text().catch(() => "");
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
    await this.sendEmail({
      to,
      subject: "Verify your JMBTicket account",
      body: `Hello ${name},\n\nVerify your account: ${verificationUrl}`,
      htmlBody: `<p>Hello ${name},</p><p><a href="${verificationUrl}">Verify your email address</a></p>`,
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
    await this.sendEmail({
      to: payload.customerEmail,
      subject,
      body,
      htmlBody,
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
  providerOverride?: EmailProvider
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

  if (existing && existing.status === "SENT") {
    return {
      outboxId: existing.id,
      status: "SENT",
      attempts: existing.attempts,
    };
  }

  const outboxRecord =
    existing ||
    (await prisma.emailOutbox.create({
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
    }));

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
