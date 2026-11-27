import { detectBannerMimeType } from "@/lib/events/banner-image";

/**
 * 512 KB decoded limit keeps circular organizer avatars sharp (256x256–512x512)
 * while keeping database rows, session payloads, and JSON lists fast and small.
 */
export const MAX_AVATAR_BYTES = 512 * 1024;

const AVATAR_DATA_URL_REGEX =
  /^data:(image\/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=\s]+)$/i;

const SAFE_RELATIVE_IMAGE_REGEX =
  /^\/(images|brand|legacy-flyers)\/[A-Za-z0-9._/-]+\.(png|jpe?g|webp)$/i;

export function validateOrganizerAvatarUrl(
  raw: string
): { valid: true; normalizedUrl: string } | { valid: false; message: string } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { valid: true, normalizedUrl: "" };
  }

  // 1. Uploaded image data URL (validate magic bytes & size — reject SVG/HTML/oversized payloads)
  if (trimmed.toLowerCase().startsWith("data:")) {
    const match = AVATAR_DATA_URL_REGEX.exec(trimmed);
    if (!match) {
      return {
        valid: false,
        message: "Avatar must be a valid PNG, JPEG, or WebP image.",
      };
    }

    const base64Body = match[2].replace(/\s+/g, "");
    const decoded = Buffer.from(base64Body, "base64");
    if (decoded.byteLength === 0) {
      return { valid: false, message: "Uploaded avatar image is empty." };
    }
    if (decoded.byteLength > MAX_AVATAR_BYTES) {
      return {
        valid: false,
        message: "Avatar image must be 512 KB or smaller after compression.",
      };
    }

    const detectedMime = detectBannerMimeType(new Uint8Array(decoded));
    if (!detectedMime) {
      return {
        valid: false,
        message:
          "Unsupported avatar image format. Only PNG, JPEG, and WebP files are allowed.",
      };
    }

    return {
      valid: true,
      normalizedUrl: `data:${detectedMime};base64,${decoded.toString("base64")}`,
    };
  }

  // 2. First-party relative image path
  if (SAFE_RELATIVE_IMAGE_REGEX.test(trimmed) && !trimmed.includes("..")) {
    return { valid: true, normalizedUrl: trimmed };
  }

  // 3. Valid HTTPS image URL
  if (trimmed.length <= 500) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === "https:") {
        return { valid: true, normalizedUrl: parsed.toString() };
      }
    } catch {
      // Fall through to error
    }
  }

  return {
    valid: false,
    message: "Avatar must be an uploaded PNG/JPEG/WebP image or a valid HTTPS URL.",
  };
}

export function isValidOptionalOrganizerAvatar(value?: string | null): boolean {
  if (!value || !value.trim()) return true;
  return validateOrganizerAvatarUrl(value).valid;
}

export function normalizeOptionalOrganizerAvatar(
  value?: string | null
): string | null {
  if (!value || !value.trim()) return null;
  const result = validateOrganizerAvatarUrl(value);
  return result.valid && result.normalizedUrl ? result.normalizedUrl : null;
}
