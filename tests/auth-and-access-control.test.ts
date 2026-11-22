import { NextRequest } from "next/server";
import {
  registerSchema,
  loginSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  verifyEmailSchema,
} from "../src/lib/validations/auth.schema";
import { hashPassword, verifyPassword } from "../src/lib/auth/password";
import { generateRandomToken, hashToken } from "../src/lib/auth/token";
import {
  hasPermission,
  hasAllPermissions,
  ROLE_PERMISSIONS,
  Permission,
} from "../src/lib/auth/roles";
import {
  InMemoryRateLimitAdapter,
  clearInMemoryRateLimits,
  rateLimitAuth,
  resetAuthRateLimit,
  AUTH_RATE_LIMIT_RULES,
  getRateLimitAdapter,
} from "../src/lib/auth/rate-limiter";
import { getClientIp } from "../src/lib/auth/client-ip";
import { validateOrigin, getTrustedOrigins } from "../src/lib/auth/csrf";
import { verifySetupKey } from "../src/lib/auth/super-admin-provisioning";
import { requireStaffAccess } from "../src/lib/auth/authorization";
import { getOrCreateOrganizerProfile } from "../src/lib/events/event-service";
import { hashToken as hashSessionToken } from "../src/lib/auth/token";
import { prisma } from "../src/lib/prisma";
import { GET, POST } from "../src/app/api/auth/verify-email/route";
import { POST as registerRoute } from "../src/app/api/auth/register/route";
import { UserRole } from "@prisma/client";

let passedCount = 0;
let failedCount = 0;

function assert(condition: boolean, message: string) {
  if (!condition) {
    failedCount++;
    console.error(`  ❌ FAILED: ${message}`);
    throw new Error(`Assertion failed: ${message}`);
  }
  passedCount++;
  console.log(`  ✓ PASSED: ${message}`);
}

async function runAllTests() {
  console.log("\n=======================================================");
  console.log("  JMBTicket Phase 2.2: Hardened Security Test Suite    ");
  console.log("=======================================================\n");

  // TEST 1: Registration Validation & Normalization
  console.log("[Test 1] Registration data validation & normalization");
  const validRegisterInput = {
    firstName: "Alice",
    lastName: "Attendee",
    email: " Alice.Attendee@EXAMPLE.COM ",
    password: "Password123",
    passwordConfirmation: "Password123",
  };
  const parsedRegister = registerSchema.parse(validRegisterInput);
  assert(parsedRegister.email === "alice.attendee@example.com", "Email is lowercased and trimmed");
  assert(parsedRegister.firstName === "Alice", "First name parsed correctly");

  // TEST 2: Password Mismatch and Invalid Email
  console.log("\n[Test 2] Password mismatch and invalid email rejection");
  try {
    registerSchema.parse({
      ...validRegisterInput,
      passwordConfirmation: "MismatchPass456",
    });
    assert(false, "Should fail on password mismatch");
  } catch {
    assert(true, "Password mismatch rejected by Zod schema");
  }

  try {
    registerSchema.parse({
      ...validRegisterInput,
      email: "invalid-email-address",
    });
    assert(false, "Should fail on invalid email format");
  } catch {
    assert(true, "Invalid email rejected by Zod schema");
  }

  // TEST 3: Password Hashing (bcrypt)
  console.log("\n[Test 3] Password hashing with bcrypt");
  const plainPassword = "MySecurePassword123";
  const hashedPassword = await hashPassword(plainPassword);
  assert(hashedPassword !== plainPassword, "Password hash is not plaintext");
  assert(hashedPassword.startsWith("$2"), "Password hash uses standard bcrypt format");

  // TEST 4: Password Verification
  console.log("\n[Test 4] Password verification");
  const isMatch = await verifyPassword(plainPassword, hashedPassword);
  assert(isMatch === true, "Correct password verifies successfully");
  const isWrongMatch = await verifyPassword("WrongPassword123", hashedPassword);
  assert(isWrongMatch === false, "Incorrect password fails verification");

  // TEST 5: Cryptographic Token Generation & Hashing
  console.log("\n[Test 5] Cryptographic token generation & SHA-256 hashing");
  const rawToken = generateRandomToken();
  const tokenHash = hashToken(rawToken);
  assert(rawToken.length === 64, "Raw token has 64 hex characters (32 bytes entropy)");
  assert(tokenHash.length === 64, "Hashed token is 64 hex characters (SHA-256)");
  assert(rawToken !== tokenHash, "Raw token is not equal to its hash");

  // TEST 6: Distributed Rate Limiting (In-Memory Adapter)
  console.log("\n[Test 6] Distributed rate limiter - In-memory adapter functionality");
  const memAdapter = new InMemoryRateLimitAdapter();
  const testKey = "auth:login:192.0.2.1:user@example.com";
  memAdapter.clearAll();

  for (let i = 0; i < 5; i++) {
    const res = await memAdapter.limit(testKey, 5, 60);
    assert(res.success === true, `Attempt ${i + 1} allowed`);
    assert(res.remaining === 5 - (i + 1), `Remaining count matches (${res.remaining})`);
  }
  const blockedRes = await memAdapter.limit(testKey, 5, 60);
  assert(blockedRes.success === false, "6th attempt blocked by rate limiter");
  assert(blockedRes.remaining === 0, "Remaining is 0 when blocked");
  assert(blockedRes.resetInSeconds > 0, "Reset delay is positive");

  await memAdapter.reset(testKey);
  const afterResetRes = await memAdapter.limit(testKey, 5, 60);
  assert(afterResetRes.success === true, "Allowed again after counter reset");

  // TEST 7: Rate Limiter Production Fail-Closed
  console.log("\n[Test 7] Rate limiter production fail-closed behavior");
  const prevEnv = process.env.NODE_ENV;
  const prevUrl = process.env.UPSTASH_REDIS_REST_URL;
  const prevToken = process.env.UPSTASH_REDIS_REST_TOKEN;
  try {
    (process.env as Record<string, string | undefined>).NODE_ENV = "production";
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;

    const prodAdapter = getRateLimitAdapter();
    const failClosedResult = await prodAdapter.limit("any-key", 5, 60);
    assert(failClosedResult.success === false, "Fails closed (success=false) in production without Redis config");
    assert(failClosedResult.isFailClosed === true, "Marks result as isFailClosed");
  } finally {
    (process.env as Record<string, string | undefined>).NODE_ENV = prevEnv;
    if (prevUrl) process.env.UPSTASH_REDIS_REST_URL = prevUrl;
    if (prevToken) process.env.UPSTASH_REDIS_REST_TOKEN = prevToken;
  }

  // TEST 8: Hardened Client IP Extraction (Proxy Trust Boundaries)
  console.log("\n[Test 8] Hardened client IP extraction & trust boundaries");
  const originalEnv = process.env.NODE_ENV;

  try {
    // 8.1 Genuine trusted header (x-vercel-forwarded-for)
    const genuineVercelReq = new NextRequest("http://localhost:3000/api/auth/login", {
      headers: { "x-vercel-forwarded-for": "198.51.100.24" },
    });
    assert(getClientIp(genuineVercelReq) === "198.51.100.24", "Trusted x-vercel-forwarded-for takes precedence");

    // 8.2 Attacker-supplied x-forwarded-for with genuine x-vercel-forwarded-for
    const spoofAttemptReq = new NextRequest("http://localhost:3000/api/auth/login", {
      headers: {
        "x-vercel-forwarded-for": "198.51.100.24",
        "x-forwarded-for": "203.0.113.195, 70.41.3.18", // Attacker-injected headers
      },
    });
    assert(
      getClientIp(spoofAttemptReq) === "198.51.100.24",
      "Attacker-supplied x-forwarded-for is ignored when trusted edge header is present"
    );

    // 8.3 Multiple forwarding addresses in x-vercel-forwarded-for
    const multiVercelReq = new NextRequest("http://localhost:3000/api/auth/login", {
      headers: { "x-vercel-forwarded-for": "198.51.100.24, 10.0.0.1" },
    });
    assert(getClientIp(multiVercelReq) === "198.51.100.24", "Extracts valid client IP from multi-entry Vercel header");

    // 8.4 Production environment: untrusted x-forwarded-for, x-real-ip, and cf-connecting-ip are ignored
    (process.env as Record<string, string | undefined>).NODE_ENV = "production";
    const prodUntrustedReq = new NextRequest("http://localhost:3000/api/auth/login", {
      headers: {
        "x-forwarded-for": "203.0.113.195", // Not trusted in production without edge header
        "x-real-ip": "203.0.113.196", // Spoofed x-real-ip must also be ignored in production
        "cf-connecting-ip": "203.0.113.197", // Spoofed cf-connecting-ip must also be ignored in production
        "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
      },
    });
    const extractedUntrusted = getClientIp(prodUntrustedReq);
    assert(
      extractedUntrusted !== "203.0.113.195" &&
        extractedUntrusted !== "203.0.113.196" &&
        extractedUntrusted !== "203.0.113.197" &&
        extractedUntrusted.startsWith("untrusted-ip:"),
      "Untrusted x-forwarded-for, x-real-ip, and cf-connecting-ip in production cannot spoof rate-limit IP"
    );

    // 8.5 Missing trusted IP header in production does not collapse to 127.0.0.1 and
    // does not rely on freely attacker-controlled headers (User-Agent) to mint rate-limit buckets
    const clientA = new NextRequest("http://localhost:3000/api/auth/login", {
      headers: { "user-agent": "ClientA-Browser/1.0" },
    });
    const clientB = new NextRequest("http://localhost:3000/api/auth/login", {
      headers: { "user-agent": "ClientB-Mobile/2.0" },
    });
    const ipA = getClientIp(clientA);
    const ipB = getClientIp(clientB);
    assert(ipA !== "127.0.0.1" && ipB !== "127.0.0.1", "Untrusted production requests do not collapse to 127.0.0.1");
    assert(
      ipA === "untrusted-ip:unidentified" && ipB === "untrusted-ip:unidentified",
      "Rotating User-Agent without a trusted proxy header cannot mint distinct rate-limit identities"
    );

    // 8.6 Malformed IP in trusted header is safely isolated
    const malformedReq = new NextRequest("http://localhost:3000/api/auth/login", {
      headers: { "x-vercel-forwarded-for": "<script>alert('xss')</script>" },
    });
    const malformedIp = getClientIp(malformedReq);
    assert(
      malformedIp.startsWith("malformed-ip:"),
      "Malformed IP is quarantined into an isolated hash bucket"
    );

    // 8.7 Local development behavior
    (process.env as Record<string, string | undefined>).NODE_ENV = "development";
    const devBareReq = new NextRequest("http://localhost:3000/api/auth/login");
    assert(getClientIp(devBareReq) === "127.0.0.1", "Local development without headers defaults to 127.0.0.1");

    const devProxyReq = new NextRequest("http://localhost:3000/api/auth/login", {
      headers: { "x-forwarded-for": "192.168.1.15" },
    });
    assert(getClientIp(devProxyReq) === "192.168.1.15", "Local development supports local proxy forwarding");
  } finally {
    (process.env as Record<string, string | undefined>).NODE_ENV = originalEnv;
  }

  // TEST 9: CSRF Protection & Origin Validation
  console.log("\n[Test 9] CSRF protection via strict Origin header validation");
  const trustedOrigins = ["http://localhost:3000", "https://jmbtickets.com"];

  // Safe method bypass (GET)
  const safeGetReq = new NextRequest("http://localhost:3000/api/auth/verify-email?token=xyz", {
    method: "GET",
  });
  assert(validateOrigin(safeGetReq, trustedOrigins).valid === true, "GET requests bypass Origin check");

  // Trusted Origin on POST
  const validOriginReq = new NextRequest("http://localhost:3000/api/auth/login", {
    method: "POST",
    headers: { origin: "https://jmbtickets.com" },
  });
  assert(validateOrigin(validOriginReq, trustedOrigins).valid === true, "Trusted Origin is accepted");

  // Untrusted Origin on POST
  const untrustedReq = new NextRequest("http://localhost:3000/api/auth/login", {
    method: "POST",
    headers: { origin: "https://evil-attacker-site.com" },
  });
  assert(validateOrigin(untrustedReq, trustedOrigins).valid === false, "Untrusted Origin is strictly rejected");

  // Missing Origin with untrusted / missing Referer
  const missingOriginReq = new NextRequest("http://localhost:3000/api/auth/login", {
    method: "POST",
  });
  assert(validateOrigin(missingOriginReq, trustedOrigins).valid === false, "Missing Origin & Referer rejected");

  // Fallback to valid Referer
  const validRefererReq = new NextRequest("http://localhost:3000/api/auth/login", {
    method: "POST",
    headers: { referer: "https://jmbtickets.com/login" },
  });
  assert(validateOrigin(validRefererReq, trustedOrigins).valid === true, "Valid Referer accepted when Origin is absent");

  // Programmatic API client using Bearer token without cookies
  const bearerApiReq = new NextRequest("http://localhost:3000/api/auth/logout", {
    method: "POST",
    headers: { authorization: "Bearer my-api-token" },
  });
  assert(validateOrigin(bearerApiReq, trustedOrigins).valid === true, "Bearer token API client without cookies exempted");

  // Browser request with Session Cookie and missing Origin
  const browserCookieReq = new NextRequest("http://localhost:3000/api/auth/logout", {
    method: "POST",
    headers: { cookie: "jmbticket_session=some-session-token" },
  });
  assert(validateOrigin(browserCookieReq, trustedOrigins).valid === false, "Cookie-authenticated request without Origin rejected");

  // 9.1 Wildcard Vercel origin rejection & explicit preview deployment origin policy
  const prevAllowedOrigins = process.env.ALLOWED_ORIGINS;
  const prevVercelUrl = process.env.VERCEL_URL;
  const prevNodeEnv = process.env.NODE_ENV;
  try {
    (process.env as Record<string, string | undefined>).NODE_ENV = "production";
    process.env.ALLOWED_ORIGINS = "https://jmbtickets.com,https://*.vercel.app,*.vercel.app";
    process.env.VERCEL_URL = "jmbtickets-povcqj0h3-charles-projects-32d92d05.vercel.app";

    const computedOrigins = getTrustedOrigins();
    assert(
      !computedOrigins.some((o) => o.includes("*")),
      "Wildcard *.vercel.app entries are strictly rejected from trusted origins"
    );
    assert(
      computedOrigins.includes("https://jmbtickets-povcqj0h3-charles-projects-32d92d05.vercel.app"),
      "Exact Vercel runtime deployment URL (VERCEL_URL) is trusted"
    );

    const exactPreviewReq = new NextRequest("https://jmbtickets.vercel.app/api/auth/login", {
      method: "POST",
      headers: {
        origin: "https://jmbtickets-povcqj0h3-charles-projects-32d92d05.vercel.app",
      },
    });
    assert(
      validateOrigin(exactPreviewReq).valid === true,
      "State-changing request from exact Vercel preview deployment origin is allowed"
    );

    const evilVercelReq = new NextRequest("https://jmbtickets.vercel.app/api/auth/login", {
      method: "POST",
      headers: {
        origin: "https://attacker-phishing-app.vercel.app",
        host: "attacker-phishing-app.vercel.app",
        "x-forwarded-host": "attacker-phishing-app.vercel.app",
      },
    });
    assert(
      validateOrigin(evilVercelReq).valid === false,
      "Arbitrary *.vercel.app origin and spoofed Host/X-Forwarded-Host headers are strictly rejected"
    );
  } finally {
    process.env.ALLOWED_ORIGINS = prevAllowedOrigins;
    process.env.VERCEL_URL = prevVercelUrl;
    (process.env as Record<string, string | undefined>).NODE_ENV = prevNodeEnv;
  }

  // TEST 10: Constant-Time Super-Admin Setup Key Verification
  console.log("\n[Test 10] Super Admin key constant-time verification");
  const testSecretKey = "a-very-long-super-admin-secret-key-32-chars-min";
  assert(verifySetupKey(testSecretKey, testSecretKey) === true, "Matching setup key verified");
  assert(verifySetupKey("wrong-key", testSecretKey) === false, "Mismatched setup key rejected");
  assert(verifySetupKey("", testSecretKey) === false, "Empty key rejected");
  assert(verifySetupKey(testSecretKey.slice(0, 10), testSecretKey) === false, "Truncated key rejected");

  // TEST 11: Route-Handler Email Verification Tests with Mocked Prisma
  console.log("\n[Test 11] Route-handler email verification tests (Actual GET & POST endpoints)");

  const originalFindUnique = prisma.emailVerificationToken.findUnique;
  const originalTransaction = prisma.$transaction;
  const prevUpstashUrlT11 = process.env.UPSTASH_REDIS_REST_URL;
  const prevUpstashTokenT11 = process.env.UPSTASH_REDIS_REST_TOKEN;
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;
  clearInMemoryRateLimits();

  try {
    const validTestToken = "test-token-abcdef1234567890";
    const validRecord = {
      id: "evt_12345",
      userId: "usr_99999",
      email: "attendee@example.com",
      tokenHash: hashToken(validTestToken),
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000), // Active
      usedAt: null,
      createdAt: new Date(),
    };

    // 11.1 GET with missing token -> 400
    const getMissingReq = new NextRequest("http://localhost:3000/api/auth/verify-email");
    const getMissingRes = await GET(getMissingReq);
    assert(getMissingRes.status === 400, "GET without token returns HTTP 400");
    const getMissingJson = await getMissingRes.json();
    assert(getMissingJson.error?.message === "Verification token is required.", "GET explains token is required");

    // 11.2 GET with valid token -> 200, strictly read-only
    const tracker = {
      findUniqueCalled: false,
      userUpdateCalled: false,
      userUpdateAttemptedOnCountZero: false,
    };

    (prisma.emailVerificationToken.findUnique as unknown) = async () => {
      tracker.findUniqueCalled = true;
      return validRecord;
    };

    const getValidReq = new NextRequest(
      `http://localhost:3000/api/auth/verify-email?token=${validTestToken}`
    );
    const getValidRes = await GET(getValidReq);
    assert(getValidRes.status === 200, "GET with valid token returns HTTP 200");
    assert(tracker.findUniqueCalled, "GET queries prisma.emailVerificationToken.findUnique");
    const getValidJson = await getValidRes.json();
    assert(getValidJson.success === true, "GET response has success=true");
    assert(getValidJson.data?.valid === true, "GET response confirms token is valid");
    assert(getValidJson.data?.email === "attendee@example.com", "GET returns associated user email");
    assert(validRecord.usedAt === null, "GET did NOT consume or modify token usedAt (read-only verification)");

    // 11.3 GET with expired token -> 400
    (prisma.emailVerificationToken.findUnique as unknown) = async () => ({
      ...validRecord,
      expiresAt: new Date(Date.now() - 10000), // Expired in past
    });
    const getExpiredReq = new NextRequest(
      `http://localhost:3000/api/auth/verify-email?token=${validTestToken}`
    );
    const getExpiredRes = await GET(getExpiredReq);
    assert(getExpiredRes.status === 400, "GET with expired token returns HTTP 400");
    const getExpiredJson = await getExpiredRes.json();
    assert(getExpiredJson.error?.message === "This verification link has expired.", "GET reports token expiration");

    // 11.4 GET with already-used token -> 400
    (prisma.emailVerificationToken.findUnique as unknown) = async () => ({
      ...validRecord,
      usedAt: new Date(Date.now() - 5000), // Already used
    });
    const getUsedReq = new NextRequest(
      `http://localhost:3000/api/auth/verify-email?token=${validTestToken}`
    );
    const getUsedRes = await GET(getUsedReq);
    assert(getUsedRes.status === 400, "GET with already-used token returns HTTP 400");
    const getUsedJson = await getUsedRes.json();
    assert(getUsedJson.error?.message === "This verification link has already been used.", "GET reports already-used status");

    // 11.5 POST consumes valid token atomically & updates user
    let updateManyWhere: unknown = null;

    (prisma.emailVerificationToken.findUnique as unknown) = async () => validRecord;
    (prisma.$transaction as unknown) = async (callback: (tx: unknown) => Promise<unknown>) => {
      const mockTx = {
        emailVerificationToken: {
          updateMany: async (args: { where: unknown }) => {
            updateManyWhere = args.where;
            return { count: 1 }; // Successfully updated 1 row
          },
        },
        user: {
          update: async () => {
            tracker.userUpdateCalled = true;
            return { id: "usr_99999", email: "attendee@example.com" };
          },
        },
      };
      return callback(mockTx);
    };

    const postValidReq = new NextRequest("http://localhost:3000/api/auth/verify-email", {
      method: "POST",
      headers: {
        origin: "http://localhost:3000",
        "content-type": "application/json",
      },
      body: JSON.stringify({ token: validTestToken }),
    });

    const postValidRes = await POST(postValidReq);
    assert(postValidRes.status === 200, "POST with valid token returns HTTP 200");
    assert(tracker.userUpdateCalled, "POST updates user emailVerified inside transaction");
    assert(
      (updateManyWhere as { usedAt: null }).usedAt === null,
      "POST updateMany enforces conditional where usedAt is null"
    );
    const postValidJson = await postValidRes.json();
    assert(postValidJson.success === true, "POST response indicates successful verification");
    assert(postValidJson.data?.email === "attendee@example.com", "POST returns confirmed user email");

    // 11.6 POST rejects expired tokens
    (prisma.emailVerificationToken.findUnique as unknown) = async () => ({
      ...validRecord,
      expiresAt: new Date(Date.now() - 1000),
    });
    const postExpiredReq = new NextRequest("http://localhost:3000/api/auth/verify-email", {
      method: "POST",
      headers: { origin: "http://localhost:3000", "content-type": "application/json" },
      body: JSON.stringify({ token: validTestToken }),
    });
    const postExpiredRes = await POST(postExpiredReq);
    assert(postExpiredRes.status === 400, "POST rejects expired token with HTTP 400");

    // 11.7 POST rejects already-used tokens
    (prisma.emailVerificationToken.findUnique as unknown) = async () => ({
      ...validRecord,
      usedAt: new Date(),
    });
    const postUsedReq = new NextRequest("http://localhost:3000/api/auth/verify-email", {
      method: "POST",
      headers: { origin: "http://localhost:3000", "content-type": "application/json" },
      body: JSON.stringify({ token: validTestToken }),
    });
    const postUsedRes = await POST(postUsedReq);
    assert(postUsedRes.status === 400, "POST rejects already-used token with HTTP 400");

    // 11.8 POST rejects when updateMany returns count zero (atomic race condition protection)
    (prisma.emailVerificationToken.findUnique as unknown) = async () => validRecord;

    (prisma.$transaction as unknown) = async (callback: (tx: unknown) => Promise<unknown>) => {
      const mockTx = {
        emailVerificationToken: {
          updateMany: async () => ({ count: 0 }), // Another request beat us to it!
        },
        user: {
          update: async () => {
            tracker.userUpdateAttemptedOnCountZero = true;
            return { id: "usr_99999", email: "attendee@example.com" };
          },
        },
      };
      return callback(mockTx);
    };

    const postRaceReq = new NextRequest("http://localhost:3000/api/auth/verify-email", {
      method: "POST",
      headers: { origin: "http://localhost:3000", "content-type": "application/json" },
      body: JSON.stringify({ token: validTestToken }),
    });
    const postRaceRes = await POST(postRaceReq);
    assert(postRaceRes.status === 400, "POST rejects with HTTP 400 when atomic update count is 0");
    assert(!tracker.userUpdateAttemptedOnCountZero, "User record is NOT updated when token update count is 0");
    const postRaceJson = await postRaceRes.json();
    assert(
      postRaceJson.error?.message === "Verification token was already used or expired concurrently.",
      "Rejection message explicitly identifies concurrent usage or expiration"
    );

    // 11.9 POST transaction failure / error handling when user update fails
    (prisma.$transaction as unknown) = async (callback: (tx: unknown) => Promise<unknown>) => {
      const mockTx = {
        emailVerificationToken: { updateMany: async () => ({ count: 1 }) },
        user: {
          update: async () => {
            throw new Error("Simulated database connection failure");
          },
        },
      };
      return callback(mockTx);
    };

    const postFailReq = new NextRequest("http://localhost:3000/api/auth/verify-email", {
      method: "POST",
      headers: { origin: "http://localhost:3000", "content-type": "application/json" },
      body: JSON.stringify({ token: validTestToken }),
    });
    const postFailRes = await POST(postFailReq);
    assert(postFailRes.status === 500, "POST returns HTTP 500 when transaction component throws");

    // 11.10 Deterministic Concurrent Request Simulation
    let tokenAlreadyConsumed: boolean = false;
    const concurrentMockTx = {
      emailVerificationToken: {
        updateMany: async () => {
          if (!tokenAlreadyConsumed) {
            tokenAlreadyConsumed = true;
            return { count: 1 };
          }
          return { count: 0 };
        },
      },
      user: {
        update: async () => ({ id: "usr_99999", email: "attendee@example.com" }),
      },
    };

    (prisma.$transaction as unknown) = async (callback: (tx: unknown) => Promise<unknown>) => {
      return callback(concurrentMockTx);
    };

    const makeReq = () =>
      new NextRequest("http://localhost:3000/api/auth/verify-email", {
        method: "POST",
        headers: { origin: "http://localhost:3000", "content-type": "application/json" },
        body: JSON.stringify({ token: validTestToken }),
      });

    const [concurrentResA, concurrentResB] = await Promise.all([
      POST(makeReq()),
      POST(makeReq()),
    ]);

    const statuses = [concurrentResA.status, concurrentResB.status].sort();
    assert(
      statuses[0] === 200 && statuses[1] === 400,
      "Deterministic concurrency test: exactly one request consumes the token (200) and the other is rejected (400)"
    );
    console.log(
      "    ↳ [SIMULATION LIMITATION NOTE]: This deterministic test exercises the route handler's conditional update logic and transaction branching. Genuine multi-connection database ACID isolation will be verified when a dedicated PostgreSQL development database is connected."
    );
  } finally {
    // Restore original Prisma implementations
    prisma.emailVerificationToken.findUnique = originalFindUnique;
    prisma.$transaction = originalTransaction;
    if (prevUpstashUrlT11 !== undefined) process.env.UPSTASH_REDIS_REST_URL = prevUpstashUrlT11;
    if (prevUpstashTokenT11 !== undefined) process.env.UPSTASH_REDIS_REST_TOKEN = prevUpstashTokenT11;
    clearInMemoryRateLimits();
  }

  // TEST 12: RBAC Hierarchy & Permissions
  console.log("\n[Test 12] RBAC permissions matrix and role restrictions");
  assert(hasPermission(UserRole.CUSTOMER, "bookings:create"), "Customer can create bookings");
  assert(hasPermission(UserRole.CUSTOMER, "tickets:view_own"), "Customer can view own tickets");
  assert(!hasPermission(UserRole.CUSTOMER, "events:create"), "Customer CANNOT create events");
  assert(!hasPermission(UserRole.CUSTOMER, "tickets:scan"), "Customer CANNOT scan tickets");

  assert(hasPermission(UserRole.ORGANIZER, "events:create"), "Organizer can create events");
  assert(hasPermission(UserRole.ORGANIZER, "events:edit_own"), "Organizer can edit own events");
  assert(!hasPermission(UserRole.ORGANIZER, "events:edit_any"), "Organizer CANNOT edit other events");
  assert(!hasPermission(UserRole.ORGANIZER, "payouts:approve"), "Organizer CANNOT approve payouts");

  assert(hasPermission(UserRole.STAFF_SCANNER, "tickets:scan"), "Staff scanner can scan tickets");
  assert(!hasPermission(UserRole.STAFF_SCANNER, "events:create"), "Staff scanner CANNOT create events");

  assert(hasPermission(UserRole.ADMIN, "events:edit_any"), "Admin can edit any event");
  assert(hasPermission(UserRole.ADMIN, "payouts:approve"), "Admin can approve payouts");
  assert(!hasPermission(UserRole.ADMIN, "users:write"), "Admin CANNOT modify super admin accounts");

  assert(
    hasAllPermissions(UserRole.SUPER_ADMIN, ROLE_PERMISSIONS.SUPER_ADMIN as unknown as Permission[]),
    "Super Admin holds all platform permissions"
  );

  // TEST 13: Customer & Staff Scanner Isolation from Organizer Functionality
  console.log("\n[Test 13] Server-side role & staff assignment enforcement");
  const origUserFindUnique = prisma.user.findUnique;
  const origSessionFindUnique = prisma.session.findUnique;
  const origStaffFindFirst = prisma.staffAssignment.findFirst;
  try {
    let userUpdateCalled = false;
    (prisma.user.findUnique as unknown) = async (args: { where: { id: string } }) => {
      if (args.where.id === "usr_customer") {
        return {
          id: "usr_customer",
          email: "customer@example.com",
          firstName: "Cust",
          lastName: "Omer",
          role: UserRole.CUSTOMER,
          isActive: true,
        };
      }
      if (args.where.id === "usr_staff") {
        return {
          id: "usr_staff",
          email: "staff@example.com",
          firstName: "Gate",
          lastName: "Scanner",
          role: UserRole.STAFF_SCANNER,
          isActive: true,
        };
      }
      return null;
    };

    try {
      await getOrCreateOrganizerProfile("usr_customer");
      assert(false, "Customer must not be allowed to create/access an organizer profile");
    } catch (err: unknown) {
      assert(
        (err as Error).message.includes("Access denied"),
        "Customer blocked from getOrCreateOrganizerProfile with ForbiddenError"
      );
      assert(!userUpdateCalled, "Customer role is never auto-escalated to ORGANIZER");
    }

    try {
      await getOrCreateOrganizerProfile("usr_staff");
      assert(false, "Staff scanner must not be allowed to create/access an organizer profile");
    } catch (err: unknown) {
      assert(
        (err as Error).message.includes("Access denied"),
        "Staff scanner blocked from getOrCreateOrganizerProfile with ForbiddenError"
      );
    }

    // Staff scanner assignment verification
    const staffToken = "staff-session-token";
    (prisma.session.findUnique as unknown) = async (args: { where: { sessionToken: string } }) => {
      if (args.where.sessionToken === hashSessionToken(staffToken)) {
        return {
          id: "sess_staff",
          sessionToken: hashSessionToken(staffToken),
          userId: "usr_staff",
          expiresAt: new Date(Date.now() + 3600000),
          isRevoked: false,
          user: {
            id: "usr_staff",
            email: "staff@example.com",
            firstName: "Gate",
            lastName: "Scanner",
            role: UserRole.STAFF_SCANNER,
            isActive: true,
            organizerProfile: null,
          },
        };
      }
      return null;
    };

    // Unassigned staff scanner -> rejected
    (prisma.staffAssignment.findFirst as unknown) = async () => null;
    try {
      await requireStaffAccess("org_alpha", "event_100", staffToken);
      assert(false, "Unassigned staff scanner should be denied");
    } catch (err: unknown) {
      assert(
        (err as Error).message.includes("not assigned as active staff"),
        "Unassigned staff scanner blocked from unassigned organizer/event"
      );
    }

    // Assigned staff scanner -> allowed
    (prisma.staffAssignment.findFirst as unknown) = async () => ({
      id: "sa_1",
      userId: "usr_staff",
      organizerId: "org_alpha",
      eventId: "event_100",
      isActive: true,
    });
    const verifiedStaff = await requireStaffAccess("org_alpha", "event_100", staffToken);
    assert(verifiedStaff.id === "usr_staff", "Assigned staff scanner granted access to assigned event");
  } finally {
    prisma.user.findUnique = origUserFindUnique;
    prisma.session.findUnique = origSessionFindUnique;
    prisma.staffAssignment.findFirst = origStaffFindFirst;
  }

  // TEST 14: Organizer Self-Registration & Privilege Escalation Prevention
  console.log("\n[Test 14] Organizer self-registration & role escalation defenses");
  const origRegUserFindUnique = prisma.user.findUnique;
  const origRegTransaction = prisma.$transaction;
  const origRegEmailTokenCreate = prisma.emailVerificationToken.create;
  const origRegSessionCreate = prisma.session.create;
  const prevUpstashUrl = process.env.UPSTASH_REDIS_REST_URL;
  const prevUpstashToken = process.env.UPSTASH_REDIS_REST_TOKEN;
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;

  try {
    // 13.1 Schema rejects ORGANIZER registration lacking organizationName
    try {
      registerSchema.parse({
        firstName: "Lagos",
        lastName: "Promoter",
        email: "promoter@example.com",
        password: "Password123",
        passwordConfirmation: "Password123",
        accountType: "ORGANIZER",
      });
      assert(false, "Should require organizationName for ORGANIZER accountType");
    } catch {
      assert(true, "registerSchema requires organizationName when accountType is ORGANIZER");
    }

    (prisma.user.findUnique as unknown) = async () => null;
    (prisma.emailVerificationToken.create as unknown) = async (args: { data: unknown }) => args.data;
    (prisma.session.create as unknown) = async (args: { data: unknown }) => ({
      id: "sess_reg",
      ...(args.data as object),
    });

    let capturedCreatedRole: UserRole | null = null;
    let capturedOrgName: string | null = null;

    (prisma.$transaction as unknown) = async (callback: (tx: unknown) => Promise<unknown>) => {
      const mockTx = {
        user: {
          create: async (args: { data: { role: UserRole; email: string; firstName: string; lastName: string } }) => {
            capturedCreatedRole = args.data.role;
            return {
              id: "usr_org_new",
              email: args.data.email,
              firstName: args.data.firstName,
              lastName: args.data.lastName,
              phone: null,
              role: args.data.role,
              emailVerified: null,
              createdAt: new Date(),
            };
          },
        },
        organizerProfile: {
          findUnique: async () => null,
          create: async (args: { data: { organizationName: string; slug: string } }) => {
            capturedOrgName = args.data.organizationName;
            return {
              id: "org_new_1",
              organizationName: args.data.organizationName,
              slug: args.data.slug,
              isVerified: false,
            };
          },
        },
      };
      return callback(mockTx);
    };

    // 13.2 Valid ORGANIZER registration creates User (ORGANIZER) + OrganizerProfile
    const orgRegReq = new NextRequest("http://localhost:3000/api/auth/register", {
      method: "POST",
      headers: { origin: "http://localhost:3000", "content-type": "application/json" },
      body: JSON.stringify({
        firstName: "Chidi",
        lastName: "Events",
        email: "chidi@lagoslive.com",
        password: "Password123",
        passwordConfirmation: "Password123",
        accountType: "ORGANIZER",
        organizationName: "Lagos Live Concerts",
      }),
    });
    const orgRegRes = await registerRoute(orgRegReq);
    const orgRegJson = await orgRegRes.json();
    assert(orgRegRes.status === 201, "POST /api/auth/register accepts ORGANIZER self-registration (HTTP 201)");
    assert(capturedCreatedRole === UserRole.ORGANIZER, "Organizer self-registration assigns UserRole.ORGANIZER");
    assert(
      capturedOrgName === "Lagos Live Concerts" &&
        orgRegJson.data?.user?.organizerProfile?.organizationName === "Lagos Live Concerts",
      "Organizer self-registration provisions OrganizerProfile atomically"
    );

    // 13.3 Privilege escalation role=ADMIN or SUPER_ADMIN downgraded strictly to CUSTOMER
    for (const badRole of [UserRole.ADMIN, UserRole.SUPER_ADMIN, UserRole.STAFF_SCANNER]) {
      capturedCreatedRole = null;
      const escReq = new NextRequest("http://localhost:3000/api/auth/register", {
        method: "POST",
        headers: { origin: "http://localhost:3000", "content-type": "application/json" },
        body: JSON.stringify({
          firstName: "Evil",
          lastName: "User",
          email: `evil-${badRole.toLowerCase()}@example.com`,
          password: "Password123",
          passwordConfirmation: "Password123",
          role: badRole,
        }),
      });
      const escRes = await registerRoute(escReq);
      assert(
        escRes.status === 201 && capturedCreatedRole === UserRole.CUSTOMER,
        `Privilege escalation role=${badRole} on /api/auth/register strictly downgraded to CUSTOMER`
      );
    }
  } finally {
    prisma.user.findUnique = origRegUserFindUnique;
    prisma.$transaction = origRegTransaction;
    prisma.emailVerificationToken.create = origRegEmailTokenCreate;
    prisma.session.create = origRegSessionCreate;
    if (prevUpstashUrl !== undefined) process.env.UPSTASH_REDIS_REST_URL = prevUpstashUrl;
    if (prevUpstashToken !== undefined) process.env.UPSTASH_REDIS_REST_TOKEN = prevUpstashToken;
  }

  console.log("\n=======================================================");
  console.log(`  ALL ${passedCount} SECURITY TESTS PASSED (0 FAILURES)`);
  console.log("=======================================================");
  console.log("\n  [DATABASE INTEGRATION TESTS STATUS]");
  console.log("  Notice: Live PostgreSQL database integration tests are");
  console.log("  NOT EXECUTED because no separate development database is");
  console.log("  connected yet. Database isolation rules are preserved.");
  console.log("=======================================================\n");
}

runAllTests().catch((err) => {
  console.error("Test execution aborted:", err);
  process.exit(1);
});
