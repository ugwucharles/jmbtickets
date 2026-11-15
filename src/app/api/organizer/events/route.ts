import { NextRequest } from "next/server";
import { requireAuth } from "@/lib/auth/authorization";
import { getOrCreateOrganizerProfile, EventService } from "@/lib/events/event-service";
import { createEventSchema } from "@/lib/validations/event.schema";
import { requireValidOrigin } from "@/lib/auth/csrf";
import { apiSuccess } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";
import { EventStatus } from "@prisma/client";

export const dynamic = "force-dynamic";

/**
 * GET /api/organizer/events
 * Lists events belonging strictly to the authenticated organizer.
 */
export const GET = withErrorHandler(async (req: NextRequest) => {
  const authHeader = req.headers.get("authorization");
  const bearerToken = authHeader?.startsWith("Bearer ")
    ? authHeader.slice(7)
    : undefined;

  const user = await requireAuth(bearerToken);
  const organizerProfile = await getOrCreateOrganizerProfile(user.id);

  const { searchParams } = req.nextUrl;
  const statusParam = searchParams.get("status") as EventStatus | null;
  const search = searchParams.get("search") || undefined;
  const page = parseInt(searchParams.get("page") || "1", 10);
  const pageSize = parseInt(searchParams.get("pageSize") || "10", 10);

  const result = await EventService.getOrganizerEvents(organizerProfile.id, {
    status: statusParam || undefined,
    search,
    page,
    pageSize,
  });

  return apiSuccess(result.events, result.meta);
});

/**
 * POST /api/organizer/events
 * Creates a new event with initial ticket types under the organizer's profile.
 */
export const POST = withErrorHandler(async (req: NextRequest) => {
  requireValidOrigin(req);

  const authHeader = req.headers.get("authorization");
  const bearerToken = authHeader?.startsWith("Bearer ")
    ? authHeader.slice(7)
    : undefined;

  const user = await requireAuth(bearerToken);
  const organizerProfile = await getOrCreateOrganizerProfile(user.id);

  const body = await req.json();
  const validated = createEventSchema.parse(body);

  const created = await EventService.createEvent(organizerProfile.id, validated);

  return apiSuccess(created, undefined, 201);
});
