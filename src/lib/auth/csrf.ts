import { NextRequest } from "next/server";
import { ForbiddenError } from "@/lib/api/api-error";
import { SESSION_COOKIE_NAME } from "./session";

/**
 * Returns the list of trusted application origins.
 * Includes configured NEXT_PUBLIC_APP_URL, ALLOWED_ORIGINS, and local dev hosts when not in production.
 */
export function getTrustedOrigins(): string[] {
  const trusted = new Set<string>();

  const appUrl = process.env.NEXT_PUBLIC_APP_URL;
  if (appUrl) {
    try {
      const parsed = new URL(appUrl);
      trusted.add(parsed.origin.toLowerCase());
    } catch {
      // Ignore malformed appUrl
    }
  }

  const extraOrigins = process.env.ALLOWED_ORIGINS;
  if (extraOrigins) {
    for (const origin of extraOrigins.split(",")) {
      const trimmed = origin.trim();
      if (trimmed) {
        try {
          const parsed = new URL(trimmed);
          trusted.add(parsed.origin.toLowerCase());
        } catch {
          // Ignore malformed origin
        }
      }
    }
  }

  // Allow local development origins when not running in strict production
  if (process.env.NODE_ENV !== "production") {
    trusted.add("http://localhost:3000");
    trusted.add("http://127.0.0.1:3000");
  }

  return Array.from(trusted);
}

export interface OriginValidationResult {
  valid: boolean;
  reason?: string;
}

/**
 * Validates the Origin header for state-changing HTTP requests (POST, PUT, PATCH, DELETE).
 *
 * RULES:
 * 1. Safe methods (GET, HEAD, OPTIONS) bypass Origin verification.
 * 2. If an Authorization Bearer token is provided without cookies, it is scoped as a machine-to-machine API client.
 * 3. Browser requests (especially those presenting session cookies) MUST supply a valid, trusted Origin header.
 * 4. Missing, malformed, or untrusted origins are strictly rejected with HTTP 403.
 */
export function validateOrigin(
  req: NextRequest,
  trustedOriginsOverride?: string[]
): OriginValidationResult {
  const method = req.method.toUpperCase();

  // Safe read-only methods do not require Origin CSRF checks
  if (["GET", "HEAD", "OPTIONS"].includes(method)) {
    return { valid: true };
  }

  // Scoped exemption for non-browser programmatic clients using Bearer tokens without browser cookies
  const hasAuthHeader = Boolean(req.headers.get("authorization")?.startsWith("Bearer "));
  const hasSessionCookie = Boolean(req.cookies.get(SESSION_COOKIE_NAME)?.value);

  if (hasAuthHeader && !hasSessionCookie) {
    return { valid: true };
  }

  const originHeader = req.headers.get("origin");

  // Missing Origin on state-changing browser request
  if (!originHeader) {
    // Check referer as secondary fallback
    const refererHeader = req.headers.get("referer");
    if (!refererHeader) {
      return {
        valid: false,
        reason: "Missing Origin and Referer headers on state-changing request.",
      };
    }

    try {
      const refererUrl = new URL(refererHeader);
      const refererOrigin = refererUrl.origin.toLowerCase();
      const trusted = trustedOriginsOverride || getTrustedOrigins();

      if (trusted.includes(refererOrigin)) {
        return { valid: true };
      }
      return {
        valid: false,
        reason: `Untrusted Referer origin [${refererOrigin}].`,
      };
    } catch {
      return {
        valid: false,
        reason: "Malformed Referer header on state-changing request.",
      };
    }
  }

  // Parse and validate Origin header
  try {
    const parsed = new URL(originHeader);
    const normalizedOrigin = parsed.origin.toLowerCase();
    const trusted = trustedOriginsOverride || getTrustedOrigins();

    if (!trusted.includes(normalizedOrigin)) {
      return {
        valid: false,
        reason: `Untrusted request Origin [${normalizedOrigin}].`,
      };
    }

    return { valid: true };
  } catch {
    return {
      valid: false,
      reason: "Malformed Origin header on state-changing request.",
    };
  }
}

/**
 * Throws a ForbiddenError (HTTP 403) if Origin validation fails.
 */
export function requireValidOrigin(
  req: NextRequest,
  trustedOriginsOverride?: string[]
): void {
  const result = validateOrigin(req, trustedOriginsOverride);
  if (!result.valid) {
    throw new ForbiddenError(result.reason || "Cross-Site Request Forgery (CSRF) validation failed.");
  }
}
