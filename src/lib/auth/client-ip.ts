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
 * 3. In contrast, standard proxies append the connecting IP to any client-supplied
 *    `x-forwarded-for` header (i.e. "attacker-supplied-ip, proxy-ip"). Reading the leftmost
 *    address (ips[0]) from `x-forwarded-for` is attacker-controlled and strictly untrusted.
 * 4. In production, `x-forwarded-for` is NEVER trusted as a client IP source unless verified
 *    via trusted edge headers.
 * 5. Fallback Isolation Strategy: If a client IP candidate is malformed (not a valid IPv4/IPv6),
 *    or if all trusted headers are absent in production, requests are mapped into an isolated
 *    cryptographic hash bucket (`malformed-ip:<hash>` or `untrusted-ip:<hash>`).
 *    This prevents attackers or malformed requests from collapsing all untrusted traffic into a
 *    single shared identity ("127.0.0.1") and executing a denial-of-service attack against legitimate users.
 * 6. Local Development: When `process.env.NODE_ENV !== "production"`, `x-forwarded-for` or `"127.0.0.1"`
 *    is permitted for developer ergonomics.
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

  // Tier 3: Single-proxy `x-real-ip` (if set by a dedicated trusted ingress proxy)
  const xRealIp = req.headers.get("x-real-ip")?.trim();
  if (xRealIp) {
    if (net.isIP(xRealIp)) {
      return xRealIp;
    }
    return `malformed-ip:${hashCandidate(xRealIp)}`;
  }

  // Tier 4: Cloudflare CDN Connecting IP (if deployed behind Cloudflare)
  const cfConnectingIp = req.headers.get("cf-connecting-ip")?.trim();
  if (cfConnectingIp) {
    if (net.isIP(cfConnectingIp)) {
      return cfConnectingIp;
    }
    return `malformed-ip:${hashCandidate(cfConnectingIp)}`;
  }

  // Tier 5: Development & Test environment fallback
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
    return "127.0.0.1";
  }

  // Tier 6: Production fallback when no trustworthy IP header exists.
  // Isolate by request header fingerprint to prevent collapse into a shared rate-limit identity.
  const userAgent = req.headers.get("user-agent") || "";
  const acceptLang = req.headers.get("accept-language") || "";
  const fingerprint = `${userAgent}|${acceptLang}`;

  if (fingerprint.trim() !== "|") {
    return `untrusted-ip:${hashCandidate(fingerprint)}`;
  }

  return "untrusted-ip:unidentified";
}

function hashCandidate(val: string): string {
  return crypto.createHash("sha256").update(val).digest("hex").slice(0, 16);
}
