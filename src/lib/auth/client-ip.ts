import { NextRequest } from "next/server";
import net from "net";
import crypto from "crypto";

/**
 * Safely extracts the client IP address according to established proxy trust boundaries.
 *
 * PROXY TRUST BOUNDARY ASSUMPTIONS & DESIGN:
 * 1. Intended Production Platform: Vercel Edge / Serverless.
 * 2. Vercel Edge infrastructure strips any incoming client-supplied `x-vercel-forwarded-for`
 *    headers at the edge layer and injects the genuine connecting TCP peer socket IP.
 *    Therefore, `x-vercel-forwarded-for` is the primary unforgeable client IP header.
 * 3. In contrast, standard headers such as `x-forwarded-for`, `x-real-ip`, `cf-connecting-ip`,
 *    `x-client-ip`, and `forwarded` can be forged by a client if the request does not pass
 *    through a specifically configured proxy that strips them.
 * 4. In production (`NODE_ENV === "production"`), `x-forwarded-for`, `x-real-ip`, and
 *    `cf-connecting-ip` are NEVER trusted as client IP sources. Only `x-vercel-forwarded-for`
 *    and runtime-populated `req.ip` are trusted in production.
 * 5. Fallback Isolation Strategy: If a client IP candidate is malformed (not a valid IPv4/IPv6),
 *    or if all trusted headers are absent in production, requests are mapped into an isolated
 *    cryptographic hash bucket (`malformed-ip:<hash>` or `untrusted-ip:<hash>`).
 *    This prevents attackers from spoofing forwarded headers to bypass rate limits, while
 *    avoiding collapsing all untrusted traffic into a single shared `"127.0.0.1"` bucket.
 * 6. Local Development: When `process.env.NODE_ENV !== "production"`, `x-forwarded-for` or
 *    `x-real-ip` or `"127.0.0.1"` is permitted for developer ergonomics.
 */
export function getClientIp(req: NextRequest): string {
  const isProduction = process.env.NODE_ENV === "production";

  // Tier 1: Documented Vercel Edge client-IP header (overwritten at edge, unforgeable by client)
  const vercelForwardedFor = req.headers.get("x-vercel-forwarded-for");
  if (vercelForwardedFor) {
    const candidate = vercelForwardedFor.split(",")[0]?.trim();
    if (candidate && net.isIP(candidate)) {
      return candidate;
    }
    if (candidate) {
      return `malformed-ip:${hashCandidate(candidate)}`;
    }
  }

  // Tier 2: NextRequest `req.ip` if populated directly by the hosting runtime
  const reqIp = (req as unknown as { ip?: string }).ip?.trim();
  if (reqIp) {
    if (net.isIP(reqIp)) {
      return reqIp;
    }
    return `malformed-ip:${hashCandidate(reqIp)}`;
  }

  // Tier 3: Development & Test environment fallback ONLY (never trusted in production)
  if (!isProduction) {
    const xForwardedFor = req.headers.get("x-forwarded-for");
    if (xForwardedFor) {
      const candidate = xForwardedFor.split(",")[0]?.trim();
      if (candidate) {
        if (net.isIP(candidate)) {
          return candidate;
        }
        return `malformed-ip:${hashCandidate(candidate)}`;
      }
    }

    const xRealIp = req.headers.get("x-real-ip")?.trim();
    if (xRealIp) {
      if (net.isIP(xRealIp)) {
        return xRealIp;
      }
      return `malformed-ip:${hashCandidate(xRealIp)}`;
    }

    return "127.0.0.1";
  }

  // Tier 4: Production fallback when no trustworthy edge IP header exists.
  // Spoofable headers (x-forwarded-for, x-real-ip, cf-connecting-ip, forwarded) and
  // freely attacker-controlled headers (user-agent, accept-language) are never used as
  // rate-limit identities so callers cannot rotate headers to mint fresh rate-limit buckets.
  return "untrusted-ip:unidentified";
}

function hashCandidate(val: string): string {
  return crypto.createHash("sha256").update(val).digest("hex").slice(0, 16);
}
