import { NextRequest } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/authorization";
import { requireValidOrigin } from "@/lib/auth/csrf";
import { NotificationService } from "@/lib/notifications/notification-service";
import { apiSuccess } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";

export const dynamic = "force-dynamic";

const markReadSchema = z
  .object({
    notificationId: z.string().trim().min(1).optional(),
  })
  .strict();

function extractBearerToken(req: NextRequest): string | undefined {
  const authHeader = req.headers.get("authorization");
  return authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : undefined;
}

export const GET = withErrorHandler(async (req: NextRequest) => {
  const user = await requireAuth(extractBearerToken(req));
  const data = await NotificationService.listUserNotifications(user.id);
  return apiSuccess(data);
});

export const PATCH = withErrorHandler(async (req: NextRequest) => {
  requireValidOrigin(req);
  const user = await requireAuth(extractBearerToken(req));
  const body = await req.json().catch(() => ({}));
  const parsed = markReadSchema.parse(body);
  const result = await NotificationService.markAsRead(
    user.id,
    parsed.notificationId
  );
  return apiSuccess(result);
});
