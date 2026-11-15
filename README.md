# JMBTicket — Event Ticketing Platform

JMBTicket is an enterprise-ready event ticketing platform engineered with Next.js App Router (v15), React (v19), TypeScript (strict mode), Tailwind CSS, PostgreSQL (Neon), Prisma ORM, and Zod.

---

## Architectural Status: Phase 1, Phase 1.1, Phase 2, and Phase 2.1

* **Phase 1 & 1.1 (Foundation Architecture)**: Completed & Approved. Core schema (16 models, 8 enums), atomic inventory reservation manager, asymmetric Ed25519 ticket QR signer, multi-provider payment accounts, and error handling.
* **Phase 2 & 2.1 (Authentication & Access Control Security Remediation)**: Completed. Enterprise-grade user registration, login, session management (HTTP-only cookies & Bearer tokens), RBAC permissions matrix, and remediated security controls.

### Strict Boundaries & Live Website Isolation
* **Zero Disruption to Existing Website**: The legacy JMBTicket website operates completely independently.
* **No Database Migrations Run Yet**: The application is configured for a separate, dedicated development database. No database migrations have been executed against any database.
* **No Premature Phase 3 Features**: Event management, ticket checkout, payment gateway processing, scanning hardware interfaces, dashboards, and payouts remain strictly deferred to subsequent phases.

---

## Authentication & Access Control Security Architecture (Phase 2.1)

### 1. Distributed Rate Limiting (`src/lib/auth/rate-limiter.ts`)
* **Storage Independence**: Built on a modular `RateLimitAdapter` interface supporting both `UpstashRateLimitAdapter` (production sliding window) and `InMemoryRateLimitAdapter` (development & test fallback).
* **Fail-Closed Production Defense**: If deployed to production (`NODE_ENV === "production"`) without configured Upstash credentials or if the Redis cluster is unreachable, the system strictly **fails closed** (`success: false`, HTTP 429), preventing brute-force attacks during infrastructure outages.
* **Granular Endpoint Rules**:
  * `POST /api/auth/login`: 5 attempts per 5 minutes per `IP + email` combination.
  * `POST /api/auth/register`: 5 requests per 1 hour per IP.
  * `POST /api/auth/forgot-password`: 3 requests per 15 minutes per IP and per email.
  * `POST /api/auth/reset-password`: 5 attempts per 15 minutes per IP.
* **Standardized 429 Response**: Rejections emit HTTP 429 with both `Retry-After: <seconds>` HTTP header and `{ success: false, error: { code: "RATE_LIMIT_EXCEEDED", details: { retryAfter } } }` JSON body.
* **Zero Sensitive Exposure**: Rate-limit keys only store sanitized IPs and normalized emails; raw tokens or passwords are never embedded in keys or logs.

### 2. Anti-Spoofing Client IP Extraction (`src/lib/auth/client-ip.ts`)
* Extracts the leftmost IP from `x-forwarded-for` to obtain the genuine client IP before downstream proxies.
* Falls back to `x-real-ip`.
* Validates every IP candidate using Node's `net.isIP`. Malformed or injection payloads (e.g., `<script>`) are rejected and sanitized to `"127.0.0.1"`.

### 3. Safe Email Verification Flow (`/api/auth/verify-email` & `/verify-email`)
* **SafeLinks / Link-Scanner Immunity**:
  * `GET /api/auth/verify-email`: Strictly **READ-ONLY**. Inspects token validity without consuming the token or modifying `emailVerified`. Enterprise scanners (e.g. Microsoft Defender SafeLinks, Google Workspace) can pre-fetch without invalidating the token for the user.
* **Atomic User-Initiated Consumption**:
  * `POST /api/auth/verify-email`: Triggered only by an explicit user button click on `/verify-email`.
  * Consumes token atomically using a conditional database query:
    ```ts
    tx.emailVerificationToken.updateMany({
      where: { id: tokenRecord.id, usedAt: null, expiresAt: { gt: now } },
      data: { usedAt: now }
    });
    ```
  * Verifies `count === 1` inside an interactive transaction; concurrent requests or replays receive an immediate rejection.

### 4. Centralized CSRF Defense-in-Depth (`src/lib/auth/csrf.ts`)
* Enforces strict `Origin` header validation on all state-changing HTTP requests (`POST`, `PUT`, `PATCH`, `DELETE`).
* Compares request origin against configured `NEXT_PUBLIC_APP_URL`, `ALLOWED_ORIGINS`, and local dev hosts (`localhost:3000`).
* Safe read methods (`GET`, `HEAD`, `OPTIONS`) bypass origin verification.
* Non-browser API clients using `Authorization: Bearer <token>` without browser cookies are scoped out. Requests with browser session cookies and missing or untrusted origins are strictly rejected with HTTP 403 Forbidden.

### 5. Secure Super-Admin Provisioning (`scripts/provision-super-admin.ts`)
* **Elimination of CLI Argument Leakage**: Removed all `process.argv` secret passing. Passwords and setup keys are accepted strictly via environment variables (`SUPER_ADMIN_SETUP_KEY`, `INITIAL_SUPER_ADMIN_PASSWORD`) or masked interactive TTY prompts. No secrets leak into `ps aux` or shell history (`.bash_history`).
* **Constant-Time Verification**: `verifySetupKey` computes SHA-256 digests of input and configured keys, verifying them with `crypto.timingSafeEqual` to prevent timing attacks.
* **Multiple Root Account Guard**: Enforces single-root-admin policy. Provisioning a secondary `SUPER_ADMIN` is prohibited unless explicitly overridden with `ALLOW_MULTIPLE_SUPER_ADMINS=true`.

---

## Database Schema Overview (Prisma & Neon PostgreSQL)

The schema in `prisma/schema.prisma` models 16 entities and 8 enums:

* **User**: System accounts supporting multiple roles with unique email and credential hashes.
* **Session**: Server-side session tokens supporting both HTTP-only cookies and mobile/scanner Bearer headers.
* **EmailVerificationToken**: Single-use hashed email confirmation tokens with expiration.
* **PasswordResetToken**: Single-use hashed password reset tokens with automatic invalidation.
* **StaffAssignment**: Granular scanning permissions scoping staff scanners to specific events.
* **OrganizerProfile**: Multi-tenant event organizer profiles with slug and verification metadata.
* **PaymentAccount**: Multi-provider subaccounts (Paystack, Flutterwave, Stripe) linked to organizers.
* **OrganizerBalance**: High-precision decimal tracking (`DECIMAL(12, 2)`) for organizer balances and payouts.
* **Event**: Event catalog with timestamps, venue / online streaming links, currencies, and lifecycle statuses.
* **TicketType**: Tiered inventory management per event with total, available, and reserved capacity tracking.
* **Booking**: Order headers with unique references (`JMB-YYYY-XXXX`), monetary totals, hold expiration (`expiresAt`), and lifecycle statuses.
* **IndividualTicket**: **One booking contains multiple individual tickets.** Each ticket maintains its own unique `ticketNumber` (`TCK-XXXX-XXXX`), `secureHash`, Ed25519 `signature`, `keyId`, individual attendee metadata, price paid, and status.
* **Payment**: Payment transaction records with unique idempotency keys, provider transaction IDs, and webhook metadata.
* **Payout**: Organizer fund withdrawal requests with bank detail payloads, approval states, and audit trails.
* **TicketScan**: Comprehensive entry logs recording ticket checks, scanning agent/user IDs, device IDs, timestamps, and scan results.
* **AuditLog**: Immutable system audit trail capturing user action, entity type, ID, IP address, and metadata.

---

## Verification & Quality Assurance Scripts

* **Prisma Schema Validation**: `npx prisma validate`
* **Prisma Client Generation**: `npm run prisma:generate`
* **Type Check**: `npm run typecheck`
* **Linting**: `npm run lint`
* **Auth & Security Test Suite**: `npm run test:auth`
* **Production Build**: `npm run build`
