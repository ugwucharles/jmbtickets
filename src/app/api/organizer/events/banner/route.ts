import { NextRequest } from "next/server";
import { UserRole } from "@prisma/client";
import { requireOrganizerRole } from "@/lib/auth/authorization";
import { EventService, getOrCreateOrganizerProfile } from "@/lib/events/event-service";
import { requireValidOrigin } from "@/lib/auth/csrf";
import { getClientIp } from "@/lib/auth/client-ip";
import { rateLimitAuth } from "@/lib/auth/rate-limiter";
import { apiError, apiSuccess } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";
import { BadRequestError } from "@/lib/api/api-error";
import {
  encodeValidatedBannerBuffer,
  MAX_BANNER_FILE_BYTES,
  validateUploadedBannerDataUrl,
} from "@/lib/events/banner-image";

export const dynamic = "force-dynamic";

/**
 * POST /api/organizer/events/banner
 * Accepts a manually uploaded PNG, JPEG, or WebP banner file via:
 *   1. JSON `{ dataUrl: "data:image/...;base64,..." }`
 *   2. Raw binary body (`image/png`, `image/jpeg`, `image/webp`, `application/octet-stream`)
 *   3. `multipart/form-data` (`file` field)
 * Validates magic bytes and file size, and returns a normalized data URI for the event.
 */
export const POST = withErrorHandler(async (req: NextRequest) => {
  requireValidOrigin(req);

  const authHeader = req.headers.get("authorization");
  const bearerToken = authHeader?.startsWith("Bearer ")
    ? authHeader.slice(7)
    : undefined;

  const user = await requireOrganizerRole(bearerToken);
  const profile = await getOrCreateOrganizerProfile(user.id, user);
  const isAdmin =
    user.role === UserRole.ADMIN || user.role === UserRole.SUPER_ADMIN;
  await EventService.assertOrganizerVerifiedAndNotSuspended(profile.id, isAdmin);

  // 1. Trusted-IP rate limit (30 banner uploads / 15 min per IP across organizer accounts)
  const ip = getClientIp(req);
  const ipRateLimit = await rateLimitAuth("banner-upload-ip", ip);
  if (!ipRateLimit.success) {
    const res = apiError(
      `Too many banner uploads from this network. Please try again in ${ipRateLimit.resetInSeconds} seconds.`,
      429,
      "RATE_LIMIT_EXCEEDED",
      { retryAfter: ipRateLimit.resetInSeconds }
    );
    res.headers.set("Retry-After", String(ipRateLimit.resetInSeconds));
    return res;
  }

  // 2. Organizer-scoped rate limit (10 banner uploads / 15 min per organizer)
  const rateLimit = await rateLimitAuth("banner-upload", user.id);
  if (!rateLimit.success) {
    const res = apiError(
      `Too many banner uploads. Please try again in ${rateLimit.resetInSeconds} seconds.`,
      429,
      "RATE_LIMIT_EXCEEDED",
      { retryAfter: rateLimit.resetInSeconds }
    );
    res.headers.set("Retry-After", String(rateLimit.resetInSeconds));
    return res;
  }

  const contentType = (req.headers.get("content-type") || "").toLowerCase();

  // Mode 1: JSON { dataUrl } payload (immune to multipart boundary/filename bugs)
  if (contentType.includes("application/json")) {
    let body: { dataUrl?: unknown; fileDataUrl?: unknown } | null = null;
    try {
      body = (await req.json()) as { dataUrl?: unknown; fileDataUrl?: unknown };
    } catch {
      throw new BadRequestError(
        "Invalid JSON payload for banner image upload.",
        "INVALID_BANNER_JSON"
      );
    }

    const rawDataUrl =
      typeof body?.dataUrl === "string"
        ? body.dataUrl
        : typeof body?.fileDataUrl === "string"
        ? body.fileDataUrl
        : "";

    if (!rawDataUrl.trim()) {
      throw new BadRequestError(
        "Please select an image file to upload as the event banner.",
        "BANNER_FILE_REQUIRED"
      );
    }

    const validated = validateUploadedBannerDataUrl(rawDataUrl);
    if (!validated.valid) {
      throw new BadRequestError(validated.message, "INVALID_BANNER_FORMAT");
    }

    return apiSuccess(
      {
        bannerUrl: validated.normalizedDataUrl,
        mimeType: validated.mimeType,
        sizeBytes: validated.sizeBytes,
      },
      undefined,
      201
    );
  }

  // Mode 2: Raw binary image body (image/png, image/jpeg, image/webp, application/octet-stream)
  if (
    contentType.startsWith("image/") ||
    contentType.includes("application/octet-stream")
  ) {
    const rawBytes = new Uint8Array(await req.arrayBuffer());
    const encoded = encodeValidatedBannerBuffer(rawBytes);
    return apiSuccess(
      {
        bannerUrl: encoded.dataUrl,
        mimeType: encoded.mimeType,
        sizeBytes: encoded.sizeBytes,
      },
      undefined,
      201
    );
  }

  // Mode 3: Standard multipart/form-data upload
  let formData: FormData;
  try {
    formData = await req.formData();
  } catch {
    throw new BadRequestError(
      "Expected multipart/form-data containing a banner image file.",
      "INVALID_MULTIPART_REQUEST"
    );
  }

  const uploaded = formData.get("file");
  if (!uploaded || !(uploaded instanceof File)) {
    throw new BadRequestError(
      "Please select an image file to upload as the event banner.",
      "BANNER_FILE_REQUIRED"
    );
  }

  if (uploaded.size <= 0) {
    throw new BadRequestError(
      "Uploaded banner file is empty.",
      "EMPTY_BANNER_FILE"
    );
  }

  if (uploaded.size > MAX_BANNER_FILE_BYTES) {
    throw new BadRequestError(
      "Event banner file must be 2 MB or smaller.",
      "BANNER_FILE_TOO_LARGE"
    );
  }

  const buffer = new Uint8Array(await uploaded.arrayBuffer());
  const encoded = encodeValidatedBannerBuffer(buffer);

  return apiSuccess(
    {
      bannerUrl: encoded.dataUrl,
      mimeType: encoded.mimeType,
      sizeBytes: encoded.sizeBytes,
    },
    undefined,
    201
  );
});
