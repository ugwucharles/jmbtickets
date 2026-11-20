import { NextRequest } from "next/server";
import { ForbiddenError } from "@/lib/api/api-error";
import { SESSION_COOKIE_NAME } from "./session";

/**
 * Safely parses and normalizes an explicit origin URL string.
 * Rejects any wildcard patterns (e.g. `*.vercel.app`) or invalid URLs.
 */
function parseExplicitOrigin(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.includes("*")) {
    return null;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    if (parsed.hostname.includes("*")) {
      return null;
    }
    return parsed.origin.toLowerCase();
  } catch {
    return null;
  }
}

/**
 * Safely normalizes a Vercel runtime system hostname (e.g. VERCEL_URL, VERCEL_BRANCH_URL,
 * VERCEL_PROJECT_PRODUCTION_URL) injected by the Vercel platform into an explicit HTTPS origin.
 * Never reads from request headers (Host / X-Forwarded-Host) and never allows wildcard `*.vercel.app`.
 */
function parseVercelDeploymentEnvHost(rawHost: string | undefined): string | null {
  if (!rawHost) return null;
  const trimmed = rawHost.trim().toLowerCase();
  if (!trimmed || trimmed.includes("*")) {
    return null;
  }
  const withProtocol =
    trimmed.startsWith("https://") || trimmed.startsWith("http://")
      ? trimmed
      : `https://${trimmed}`;
  return parseExplicitOrigin(withProtocol);
}

/**
 * Returns the list of explicitly trusted application origins.
 *
 * ORIGIN SECURITY POLICY:
 * 1. Includes configured `NEXT_PUBLIC_APP_URL` and comma-separated `ALLOWED_ORIGINS`.
 * 2. Wildcard entries (such as `*.vercel.app` or `https://*.vercel.app`) are strictly prohibited
 *    and ignored even if misconfigured in environment variables.
 * 3. Includes the current deployment's exact server-side Vercel runtime URLs
 *    (`VERCEL_URL`, `VERCEL_BRANCH_URL`, `VERCEL_PROJECT_PRODUCTION_URL`) so preview deployments
 *    are authorized solely for their own exact deployment origin without opening `*.vercel.app`.
 * 4. Request headers (`Host`, `X-Forwarded-Host`) are NEVER used to derive trusted origins.
 * 5. Includes `http://localhost:3000` and `http://127.0.0.1:3000` only when `NODE_ENV !== "production"`.
 */
export function getTrustedOrigins(): string[] {
  const trusted = new Set<string>();

  const appUrl = process.env.NEXT_PUBLIC_APP_URL;
  if (appUrl) {
    const origin = parseExplicitOrigin(appUrl);
    if (origin) trusted.add(origin);
  }

  const extraOrigins = process.env.ALLOWED_ORIGINS;
  if (extraOrigins) {
    for (const candidate of extraOrigins.split(",")) {
      const origin = parseExplicitOrigin(candidate);
      if (origin) trusted.add(origin);
    }
  }

  // Exact deployment origins injected by Vercel runtime environment (never from request headers)
  const vercelEnvHosts = [
    process.env.VERCEL_URL,
    process.env.VERCEL_BRANCH_URL,
    process.env.VERCEL_PROJECT_PRODUCTION_URL,
  ];
  for (const envHost of vercelEnvHosts) {
    const origin = parseVercelDeploymentEnvHost(envHost);
    if (origin) trusted.add(origin);
  }

  // Allow local development origins when not running in strict production
  if (process.env.NODE_ENV !== "production") {
    trusted.add("http://localhost:3000");
    trusted.add("http://127.0.0.1:3000");
  }

  return Array.from(trusted);
}

/**
 * Resolves the authoritative, server-configured application base URL for payment callbacks
 * and email links. NEVER derives the base URL from untrusted request Host / Origin headers.
 */
export function getTrustedAppBaseUrl(): string {
  const isVercelDeployment =
    process.env.VERCEL === "1" ||
    Boolean(process.env.VERCEL_ENV);

  if (process.env.VERCEL_ENV === "preview") {
    const previewOrigin = parseVercelDeploymentEnvHost(
      process.env.VERCEL_URL || process.env.VERCEL_BRANCH_URL
    );
    if (previewOrigin) {
      return previewOrigin;
    }
  }

  const configuredAppUrl = process.env.NEXT_PUBLIC_APP_URL;
  if (configuredAppUrl) {
    const parsed = parseExplicitOrigin(configuredAppUrl);
    if (
      parsed &&
      (!isVercelDeployment ||
        (!parsed.startsWith("http://localhost") &&
          !parsed.startsWith("http://127.0.0.1")))
    ) {
      return parsed;
    }
  }

  const vercelHost =
    process.env.VERCEL_ENV === "preview"
      ? process.env.VERCEL_URL || process.env.VERCEL_BRANCH_URL
      : process.env.VERCEL_PROJECT_PRODUCTION_URL ||
        process.env.VERCEL_BRANCH_URL ||
        process.env.VERCEL_URL;
  const parsedVercel = parseVercelDeploymentEnvHost(vercelHost);
  if (parsedVercel) {
    return parsedVercel;
  }

  if (process.env.NODE_ENV !== "production") {
    return "http://localhost:3000";
  }

  throw new ForbiddenError(
    "Server configuration error: No trusted application base URL is configured for payment callbacks."
  );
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
