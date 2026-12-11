import { NextRequest } from "next/server";
import { z } from "zod";
import { requireSuperAdminRole } from "@/lib/auth/authorization";
import { requireValidOrigin } from "@/lib/auth/csrf";
import {
  dispatchAdminBroadcast,
  getBroadcastAudienceOverview,
  resolveBroadcastRecipients,
} from "@/lib/email/broadcast-service";
import { apiSuccess } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function extractBearerToken(req: NextRequest): string | undefined {
  const authHeader = req.headers.get("authorization");
  return authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : undefined;
}

/**
 * GET /api/admin/mail
 * Returns deduplicated recipient counts (All, Organizers, Customers),
 * events list, recent broadcast history, and optional event recipient count.
 */
export const GET = withErrorHandler(async (req: NextRequest) => {
  await requireSuperAdminRole(extractBearerToken(req));

  const eventId = req.nextUrl.searchParams.get("eventId")?.trim();
  if (eventId) {
    const resolved = await resolveBroadcastRecipients({
      audienceType: "EVENT",
      eventId,
    });
    const res = apiSuccess({
      eventId,
      recipientCount: resolved.recipients.length,
      sampleRecipients: resolved.recipients.slice(0, 6).map((r) => r.email),
    });
    res.headers.set("Cache-Control", "no-store, max-age=0");
    return res;
  }

  const overview = await getBroadcastAudienceOverview();
  const res = apiSuccess(overview);
  res.headers.set("Cache-Control", "no-store, max-age=0");
  return res;
});

const sendBroadcastSchema = z.object({
  mode: z.enum(["TEST", "SEND"]),
  testEmail: z.string().trim().email("Enter a valid test email.").optional(),
  audienceType: z.enum(["ALL", "ORGANIZERS", "CUSTOMERS", "EVENT", "CUSTOM"]),
  eventId: z.string().trim().optional(),
  promotedEventId: z.string().trim().optional(),
  customEmails: z.string().max(50_000).optional(),
  offset: z.number().int().min(0).optional(),
  limit: z.number().int().min(1).max(100).optional(),
  cumulativeSent: z.number().int().min(0).optional(),
  cumulativeFailed: z.number().int().min(0).optional(),
  cumulativeFailedSample: z.array(z.string()).max(10).optional(),
  subject: z
    .string()
    .trim()
    .min(2, "Email subject is required.")
    .max(180, "Subject must be 180 characters or fewer."),
  heading: z
    .string()
    .trim()
    .max(180, "Heading must be 180 characters or fewer.")
    .optional(),
  body: z
    .string()
    .trim()
    .min(5, "Email message body is required.")
    .max(20_000, "Email message body is too long."),
  imageUrl: z
    .string()
    .trim()
    .max(2_600_000, "Uploaded image is too large.")
    .optional(),
  ctaLabel: z
    .string()
    .trim()
    .max(60, "Button text must be 60 characters or fewer.")
    .optional(),
  ctaUrl: z
    .string()
    .trim()
    .max(500, "Button URL is too long.")
    .optional(),
  includeGreeting: z.boolean().optional(),
});

/**
 * POST /api/admin/mail
 * Sends either a TEST preview email or a live bulk email broadcast via ZeptoMail.
 */
export const POST = withErrorHandler(async (req: NextRequest) => {
  requireValidOrigin(req);
  const admin = await requireSuperAdminRole(extractBearerToken(req));

  const rawBody = await req.json();
  const parsed = sendBroadcastSchema.parse(rawBody);

  const result = await dispatchAdminBroadcast({
    actorUserId: admin.id,
    actorEmail: admin.email,
    mode: parsed.mode,
    testEmail: parsed.testEmail,
    audienceType: parsed.audienceType,
    eventId: parsed.eventId,
    promotedEventId: parsed.promotedEventId,
    customEmails: parsed.customEmails,
    offset: parsed.offset,
    limit: parsed.limit,
    cumulativeSent: parsed.cumulativeSent,
    cumulativeFailed: parsed.cumulativeFailed,
    cumulativeFailedSample: parsed.cumulativeFailedSample,
    content: {
      subject: parsed.subject,
      heading: parsed.heading,
      body: parsed.body,
      imageUrl: parsed.imageUrl,
      ctaLabel: parsed.ctaLabel,
      ctaUrl: parsed.ctaUrl,
      includeGreeting: parsed.includeGreeting,
    },
  });

  const res = apiSuccess(result);
  res.headers.set("Cache-Control", "no-store, max-age=0");
  return res;
});
