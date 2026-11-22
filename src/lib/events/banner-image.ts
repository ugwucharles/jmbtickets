import { BadRequestError } from "@/lib/api/api-error";

export const ALLOWED_BANNER_MIME_TYPES = [
  "image/png",
  "image/jpeg",
  "image/webp",
] as const;

export type AllowedBannerMimeType = (typeof ALLOWED_BANNER_MIME_TYPES)[number];

/**
 * 2 MB binary limit keeps base64-encoded payloads comfortably below Vercel's
 * 4.5 MB Serverless Function request body cap.
 */
export const MAX_BANNER_FILE_BYTES = 2 * 1024 * 1024;

/**
 * Inspects leading file magic bytes to verify actual image format
 * independently of client-supplied Content-Type or filename extensions.
 */
export function detectBannerMimeType(
  bytes: Uint8Array
): AllowedBannerMimeType | null {
  if (bytes.length >= 8) {
    // PNG: 89 50 4E 47 0D 0A 1A 0A
    if (
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47 &&
      bytes[4] === 0x0d &&
      bytes[5] === 0x0a &&
      bytes[6] === 0x1a &&
      bytes[7] === 0x0a
    ) {
      return "image/png";
    }
  }

  if (bytes.length >= 3) {
    // JPEG: FF D8 FF
    if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
      return "image/jpeg";
    }
  }

  if (bytes.length >= 12) {
    // WebP: "RIFF" .... "WEBP"
    if (
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50
    ) {
      return "image/webp";
    }
  }

  return null;
}

export function encodeValidatedBannerBuffer(bytes: Uint8Array): {
  dataUrl: string;
  mimeType: AllowedBannerMimeType;
  sizeBytes: number;
} {
  if (!bytes || bytes.byteLength === 0) {
    throw new BadRequestError("Uploaded banner file is empty.", "EMPTY_BANNER_FILE");
  }

  if (bytes.byteLength > MAX_BANNER_FILE_BYTES) {
    throw new BadRequestError(
      "Event banner file must be 2 MB or smaller.",
      "BANNER_FILE_TOO_LARGE"
    );
  }

  const detectedMime = detectBannerMimeType(bytes);
  if (!detectedMime) {
    throw new BadRequestError(
      "Unsupported banner image format. Only PNG, JPEG, and WebP files are allowed.",
      "INVALID_BANNER_FORMAT"
    );
  }

  const base64 = Buffer.from(bytes).toString("base64");
  return {
    dataUrl: `data:${detectedMime};base64,${base64}`,
    mimeType: detectedMime,
    sizeBytes: bytes.byteLength,
  };
}

const DATA_URL_REGEX =
  /^data:(image\/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=]+)$/;

const LEGACY_FLYER_PATH_REGEX =
  /^\/legacy-flyers\/[A-Za-z0-9_-]+\.(png|jpe?g|webp)$/i;

export function validateUploadedBannerDataUrl(
  raw: string
):
  | {
      valid: true;
      normalizedDataUrl: string;
      mimeType: AllowedBannerMimeType;
      sizeBytes: number;
    }
  | { valid: false; message: string } {
  const trimmed = raw.trim();

  // Allow first-party migrated legacy event flyers served from /legacy-flyers/
  const legacyMatch = LEGACY_FLYER_PATH_REGEX.exec(trimmed);
  if (legacyMatch) {
    const ext = legacyMatch[1].toLowerCase();
    const mimeType: AllowedBannerMimeType =
      ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : "image/jpeg";
    return {
      valid: true,
      normalizedDataUrl: trimmed,
      mimeType,
      sizeBytes: 0,
    };
  }

  if (
    /^https?:\/\//i.test(trimmed) ||
    /^javascript:/i.test(trimmed) ||
    !trimmed.startsWith("data:")
  ) {
    return {
      valid: false,
      message:
        "External image URLs are not allowed. Please upload the event banner image file directly.",
    };
  }

  const match = DATA_URL_REGEX.exec(trimmed);
  if (!match) {
    return {
      valid: false,
      message:
        "Event banner must be an uploaded PNG, JPEG, or WebP image file.",
    };
  }

  const declaredMime = match[1] === "image/jpg" ? "image/jpeg" : match[1];
  const base64Body = match[2];

  if (base64Body.length % 4 !== 0) {
    return {
      valid: false,
      message: "Uploaded banner image payload is malformed.",
    };
  }

  const bytes = Buffer.from(base64Body, "base64");
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_BANNER_FILE_BYTES) {
    return {
      valid: false,
      message: "Uploaded banner image file must be non-empty and at most 2 MB.",
    };
  }

  const detectedMime = detectBannerMimeType(bytes);
  if (!detectedMime || detectedMime !== declaredMime) {
    return {
      valid: false,
      message:
        "Uploaded banner file contents do not match a valid PNG, JPEG, or WebP image.",
    };
  }

  return {
    valid: true,
    normalizedDataUrl: `data:${detectedMime};base64,${bytes.toString("base64")}`,
    mimeType: detectedMime,
    sizeBytes: bytes.byteLength,
  };
}
