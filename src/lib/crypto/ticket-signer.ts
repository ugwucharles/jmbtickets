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
 * Packages canonical data and signature into a compact QR payload string.
 */
export function encodeTicketQRPayload(
  data: CanonicalTicketData,
  signature: string
): string {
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
 * Decodes a raw QR string and extracts canonical data + signature.
 */
export function decodeTicketQRPayload(rawQrString: string): {
  data: CanonicalTicketData;
  signature: string;
} | null {
  try {
    const jsonString = Buffer.from(rawQrString, "base64url").toString("utf8");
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
