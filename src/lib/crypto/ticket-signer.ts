import crypto from "crypto";

/**
 * ==============================================================================
 * TICKET QR CRYPTOGRAPHIC SIGNING & VERIFICATION ENGINE (Ed25519)
 * ==============================================================================
 *
 * ARCHITECTURE OVERVIEW:
 * ----------------------
 * JMBTicket uses asymmetric Ed25519 cryptography for secure ticket validation:
 * 1. BACKEND SIGNING (Private Key):
 *    When a booking is confirmed, the backend cryptographically signs the
 *    canonical ticket data using a private Ed25519 key. Private keys are never
 *    shared with clients or scanners.
 *
 * 2. KEY ROTATION:
 *    Every signature carries a `keyId` (e.g., "k2026_01"). Scanners maintain
 *    a registry of trusted public keys indexed by `keyId`.
 *
 * 3. OFFLINE AUTHENTICITY VERIFICATION:
 *    A scanner possessing the public key can verify with mathematical certainty
 *    that the ticket was genuinely minted by JMBTicket and has not been forged
 *    or altered.
 *    LIMITATION: Offline verification CANNOT verify if a ticket has already
 *    been scanned (double check-in), cancelled, or refunded.
 *
 * 4. ONLINE TICKET-STATUS VERIFICATION:
 *    The scanner queries the backend / database in real time. The backend checks:
 *    - Authenticity (valid signature)
 *    - Status (status === 'VALID')
 *    - Check-in history (checkedInAt === null)
 *    If valid, it performs an atomic transition to status = 'USED', sets checkedInAt,
 *    and appends a TicketScan record to prevent duplicate entry.
 * ==============================================================================
 */

export interface CanonicalTicketData {
  ticketNumber: string;
  eventId: string;
  bookingId: string;
  ticketTypeId: string;
  keyId: string;
}

export interface TicketQRPayload {
  v: number; // Schema version (e.g. 1)
  t: string; // ticketNumber
  e: string; // eventId
  b: string; // bookingId
  y: string; // ticketTypeId
  k: string; // keyId
  s: string; // Ed25519 signature (base64url)
}

/**
 * Serializes canonical ticket fields into a deterministic byte sequence for signing.
 */
export function serializeCanonicalTicketData(data: CanonicalTicketData): Buffer {
  // Deterministic order: ticketNumber:eventId:bookingId:ticketTypeId:keyId
  const canonicalString = [
    data.ticketNumber,
    data.eventId,
    data.bookingId,
    data.ticketTypeId,
    data.keyId,
  ].join(":");
  return Buffer.from(canonicalString, "utf8");
}

/**
 * Generates an Ed25519 Key Pair (SPKI public key and PKCS#8 private key in PEM format).
 * Useful for development setup and key rotation workflows.
 */
export function generateEd25519KeyPair(): {
  publicKeyPem: string;
  privateKeyPem: string;
} {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519", {
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });
  return { publicKeyPem: publicKey, privateKeyPem: privateKey };
}

// ASN.1 DER prefix for an Ed25519 32-byte private seed in PKCS#8 format (RFC 8410)
const ED25519_PKCS8_PREFIX = Buffer.from(
  "302e020100300506032b657004220420",
  "hex"
);

/**
 * Resolves the server-side Ed25519 signing key pair and active keyId.
 * - Uses TICKET_SIGNING_PRIVATE_KEY / TICKET_SIGNING_PUBLIC_KEY when configured in environment.
 * - Otherwise deterministically derives a valid Ed25519 key pair from TICKET_SIGNING_SECRET + keyId
 *   so signatures remain verifiable across serverless invocations.
 * - NEVER expose privateKeyPem outside server-side execution.
 */
export function getServerSigningKeyPair(requestedKeyId?: string): {
  keyId: string;
  privateKeyPem: string;
  publicKeyPem: string;
} {
  const keyId = requestedKeyId || process.env.TICKET_KEY_ID || "v1";
  const envPriv = process.env.TICKET_SIGNING_PRIVATE_KEY?.trim();
  const envPub = process.env.TICKET_SIGNING_PUBLIC_KEY?.trim();

  if (envPriv && envPub && envPriv.includes("BEGIN PRIVATE KEY")) {
    return {
      keyId,
      privateKeyPem: envPriv.replace(/\\n/g, "\n"),
      publicKeyPem: envPub.replace(/\\n/g, "\n"),
    };
  }

  const secret =
    process.env.TICKET_SIGNING_SECRET ||
    "dev-only-jmbticket-ticket-signing-secret-32chars";
  const seed = crypto
    .createHash("sha256")
    .update(`jmbticket-ed25519:${keyId}:${secret}`)
    .digest();

  const pkcs8Der = Buffer.concat([ED25519_PKCS8_PREFIX, seed]);
  const privateKeyObj = crypto.createPrivateKey({
    key: pkcs8Der,
    format: "der",
    type: "pkcs8",
  });
  const publicKeyObj = crypto.createPublicKey(privateKeyObj);

  return {
    keyId,
    privateKeyPem: privateKeyObj
      .export({ format: "pem", type: "pkcs8" })
      .toString(),
    publicKeyPem: publicKeyObj
      .export({ format: "pem", type: "spki" })
      .toString(),
  };
}

export interface TrustedKeyRegistryOptions {
  revokedKeyIds?: string[];
  trustedPublicKeysOverride?: Record<string, string>;
}

/**
 * Returns the server-side map of trusted public keys indexed by `keyId`,
 * excluding any revoked key identifiers.
 * Unknown or revoked key IDs are never dynamically derived during verification.
 */
export function getTrustedPublicKeyRegistry(
  options?: TrustedKeyRegistryOptions
): {
  trustedKeys: Record<string, string>;
  revokedKeyIds: Set<string>;
} {
  const revoked = new Set<string>(
    (process.env.TICKET_REVOKED_KEY_IDS || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
  );
  if (options?.revokedKeyIds) {
    for (const r of options.revokedKeyIds) {
      if (r.trim()) revoked.add(r.trim());
    }
  }

  const trustedKeys: Record<string, string> = {};

  // 1. Optional JSON key-rotation registry (e.g. {"v1":"-----BEGIN PUBLIC KEY-----...","v2":"..."})
  const rawRegistry = process.env.TICKET_TRUSTED_PUBLIC_KEYS?.trim();
  if (rawRegistry) {
    try {
      const parsed = JSON.parse(rawRegistry) as Record<string, unknown>;
      for (const [k, v] of Object.entries(parsed)) {
        if (typeof v === "string" && v.includes("BEGIN PUBLIC KEY")) {
          trustedKeys[k] = v.replace(/\\n/g, "\n");
        }
      }
    } catch {
      // Ignore malformed JSON registry
    }
  }

  // 2. Active server signing key's public key
  const activePair = getServerSigningKeyPair();
  trustedKeys[activePair.keyId] = activePair.publicKeyPem;

  // 3. Explicit overrides (used for key-rotation tests)
  if (options?.trustedPublicKeysOverride) {
    for (const [k, v] of Object.entries(options.trustedPublicKeysOverride)) {
      trustedKeys[k] = v;
    }
  }

  return { trustedKeys, revokedKeyIds: revoked };
}

export interface VerifiedTicketQRResult {
  valid: boolean;
  reason?:
    | "MALFORMED_QR"
    | "KEY_REVOKED"
    | "UNKNOWN_KEY_ID"
    | "INVALID_SIGNATURE";
  data?: CanonicalTicketData;
}

/**
 * Verifies a raw ticket QR payload strictly against the trusted public key registry.
 * Rejects malformed payloads, revoked key IDs, unknown key IDs, and tampered signatures.
 */
export function verifyTicketQRPayloadServerSide(
  rawQrString: string,
  options?: TrustedKeyRegistryOptions
): VerifiedTicketQRResult {
  const decoded = decodeTicketQRPayload(rawQrString);
  if (!decoded) {
    return { valid: false, reason: "MALFORMED_QR" };
  }

  const { trustedKeys, revokedKeyIds } = getTrustedPublicKeyRegistry(options);

  if (revokedKeyIds.has(decoded.data.keyId)) {
    return { valid: false, reason: "KEY_REVOKED" };
  }

  const publicKeyPem = trustedKeys[decoded.data.keyId];
  if (!publicKeyPem) {
    return { valid: false, reason: "UNKNOWN_KEY_ID" };
  }

  const sigValid = verifyTicketSignature(
    decoded.data,
    decoded.signature,
    publicKeyPem
  );
  if (!sigValid) {
    return { valid: false, reason: "INVALID_SIGNATURE" };
  }

  return { valid: true, data: decoded.data };
}

/**
 * Signs canonical ticket data using an Ed25519 private key.
 * Returns a URL-safe Base64 signature string.
 */
export function signTicketData(
  data: CanonicalTicketData,
  privateKeyPem: string
): string {
  const buffer = serializeCanonicalTicketData(data);
  const signature = crypto.sign(null, buffer, privateKeyPem);
  return signature.toString("base64url");
}

/**
 * Verifies an Ed25519 signature against canonical ticket data using a public key.
 * Can be run completely offline in scanner hardware with a bundled public key.
 */
export function verifyTicketSignature(
  data: CanonicalTicketData,
  signatureBase64Url: string,
  publicKeyPem: string
): boolean {
  try {
    const buffer = serializeCanonicalTicketData(data);
    const signatureBuffer = Buffer.from(signatureBase64Url, "base64url");
    return crypto.verify(null, buffer, publicKeyPem, signatureBuffer);
  } catch {
    return false;
  }
}

/**
 * Packages canonical data and signature into a compact, low-density QR payload string.
 *
 * Format v2 ("J2.<t>.<e>.<b>.<y>.<k>.<s>"):
 * - ~37% shorter than legacy base64url(JSON) (~193 chars vs ~303 chars), dropping QR density
 *   from Version 13 (69x69) down to Version 8 (49x49) for much faster mobile camera lock-on.
 * - Preserves full Ed25519 asymmetric signature and offline key-rotation metadata.
 * - Falls back to v1 base64url(JSON) if any field contains a dot delimiter.
 */
export function encodeTicketQRPayload(
  data: CanonicalTicketData,
  signature: string
): string {
  const fields = [
    data.ticketNumber,
    data.eventId,
    data.bookingId,
    data.ticketTypeId,
    data.keyId,
    signature,
  ];
  if (fields.every((f) => typeof f === "string" && f.length > 0 && !f.includes("."))) {
    return `J2.${fields.join(".")}`;
  }

  const payload: TicketQRPayload = {
    v: 1,
    t: data.ticketNumber,
    e: data.eventId,
    b: data.bookingId,
    y: data.ticketTypeId,
    k: data.keyId,
    s: signature,
  };
  return Buffer.from(JSON.stringify(payload)).toString("base64url");
}

/**
 * Decodes a raw QR string (supporting both compact v2 `J2.*` and legacy v1 base64url-JSON)
 * and extracts canonical data + signature.
 */
export function decodeTicketQRPayload(rawQrString: string): {
  data: CanonicalTicketData;
  signature: string;
} | null {
  try {
    const trimmed = (rawQrString || "").trim();
    if (!trimmed) return null;

    // Fast compact v2 format: J2.<ticketNumber>.<eventId>.<bookingId>.<ticketTypeId>.<keyId>.<signature>
    if (trimmed.startsWith("J2.")) {
      const parts = trimmed.split(".");
      if (parts.length !== 7) return null;
      const [, ticketNumber, eventId, bookingId, ticketTypeId, keyId, signature] =
        parts;
      if (
        !ticketNumber ||
        !eventId ||
        !bookingId ||
        !ticketTypeId ||
        !keyId ||
        !signature
      ) {
        return null;
      }
      return {
        data: {
          ticketNumber,
          eventId,
          bookingId,
          ticketTypeId,
          keyId,
        },
        signature,
      };
    }

    // Legacy v1 format: base64url(JSON)
    const jsonString = Buffer.from(trimmed, "base64url").toString("utf8");
    const parsed = JSON.parse(jsonString) as TicketQRPayload;

    if (!parsed.t || !parsed.e || !parsed.b || !parsed.y || !parsed.k || !parsed.s) {
      return null;
    }

    return {
      data: {
        ticketNumber: parsed.t,
        eventId: parsed.e,
        bookingId: parsed.b,
        ticketTypeId: parsed.y,
        keyId: parsed.k,
      },
      signature: parsed.s,
    };
  } catch {
    return null;
  }
}
