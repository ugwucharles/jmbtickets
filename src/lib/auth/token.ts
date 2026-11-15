import crypto from "crypto";

/**
 * Generates a high-entropy, URL-safe cryptographic token (64 hex characters).
 */
export function generateRandomToken(): string {
  return crypto.randomBytes(32).toString("hex");
}

/**
 * Hashes a token using SHA-256 for secure database storage.
 * The database only ever stores token hashes, never raw tokens.
 */
export function hashToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}
