# JMBTicket — Event Ticketing Platform

JMBTicket is an enterprise-ready event ticketing platform engineered with Next.js App Router (v15), React (v19), TypeScript (strict mode), Tailwind CSS, PostgreSQL (Neon), Prisma ORM, and Zod.

---

## Architectural Status: Phase 1, Phase 2, Phase 3, and Phase 3.1

* **Phase 1 & 1.1 (Foundation Architecture)**: Completed & Approved. Core schema (16 models, 8 enums), atomic inventory reservation manager, asymmetric Ed25519 ticket QR signer, multi-provider payment accounts, and error handling.
* **Phase 2 & 2.1 (Authentication & Access Control Security Remediation)**: Completed. Enterprise-grade user registration, login, session management (HTTP-only cookies & Bearer tokens), RBAC permissions matrix, and remediated security controls.
* **Phase 3 & 3.1 (Event Management, Inventory Integrity & Security Audit)**: Completed. Organizer event lifecycle, ticket tier management, NGN default currency enforcement, minor-unit exact price arithmetic, capacity reduction & concurrency guards, and hardened origin/IP boundary validation.

### Strict Boundaries & Live Website Isolation
* **Zero Disruption to Existing Website**: The legacy JMBTicket website operates completely independently.
* **Dedicated Supabase PostgreSQL Development Database**: The application is connected to a dedicated Supabase PostgreSQL 17.12 development database using Supavisor Transaction Mode (`:6543?pgbouncer=true`) for `DATABASE_URL` and Supavisor Session Mode (`:5432`) for `DIRECT_URL`. The initial migration (`20261118204353_init_jmbticket_schema`) has been applied exclusively to this development database.
* **No Premature Phase 4 Features**: Ticket checkout, payment gateway processing, scanning hardware interfaces, and payout processing remain strictly deferred to subsequent phases.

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
* In production, trusts only unforgeable edge/runtime sources (`x-vercel-forwarded-for` injected at the Vercel Edge layer, or runtime `req.ip`).
* Untrusted client-spoofable headers (`x-forwarded-for`, `x-real-ip`, `cf-connecting-ip`, `forwarded`) are strictly ignored in production so attackers cannot rotate forwarded headers to bypass rate limits.
* Validates every IP candidate using Node's `net.isIP`. Malformed or missing edge headers are quarantined into isolated cryptographic hash buckets (`malformed-ip:<hash>` or `untrusted-ip:<hash>`) to prevent collapsing traffic into a single shared `127.0.0.1` rate-limit bucket.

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
* Compares request origin against configured `NEXT_PUBLIC_APP_URL`, explicit `ALLOWED_ORIGINS`, exact server-side Vercel runtime deployment hosts (`VERCEL_URL`, `VERCEL_BRANCH_URL`, `VERCEL_PROJECT_PRODUCTION_URL`), and local dev hosts (`localhost:3000` when `NODE_ENV !== "production"`).
* Wildcard origins (such as `*.vercel.app`) are strictly prohibited and rejected. Request headers (`Host`, `X-Forwarded-Host`) are never used to derive trusted origins.
* Safe read methods (`GET`, `HEAD`, `OPTIONS`) bypass origin verification.
* Non-browser API clients using `Authorization: Bearer <token>` without browser cookies are scoped out. Requests with browser session cookies and missing or untrusted origins are strictly rejected with HTTP 403 Forbidden.

---

## Event Inventory, Capacity & Currency Architecture (Phase 3 & 3.1)

### 1. Inventory Calculation & Capacity Protection (`src/lib/events/event-service.ts` & `src/lib/inventory/inventory-manager.ts`)
* **Core Inventory Invariant**:
  For every `TicketType` tier:
  $$\text{totalCapacity} = \text{availableCapacity} + \text{reservedCapacity} + \text{soldCapacity}$$
  where $\text{allocatedCapacity} = \text{soldCapacity} + \text{reservedCapacity} = \text{totalCapacity} - \text{availableCapacity}$.
* **Capacity Reduction Guard**:
  When an organizer updates `totalCapacity` on an existing ticket tier, the service computes:
  $$\text{committedAndReserved} = \max(\text{existing.totalCapacity} - \text{existing.availableCapacity},\ \text{existing.reservedCapacity})$$
  If $\text{input.totalCapacity} < \text{committedAndReserved}$, the update is rejected with `BadRequestError` (`CAPACITY_BELOW_COMMITTED`), ensuring capacity can never be reduced below sold and reserved tickets.
* **Available Capacity Adjustment**:
  $$\text{capacityDiff} = \text{input.totalCapacity} - \text{existing.totalCapacity}$$
  $$\text{newAvailable} = \text{existing.availableCapacity} + \text{capacityDiff}$$
  The service verifies $\text{newAvailable} \ge 0$ and $\text{newAvailable} + \text{reservedCapacity} \le \text{input.totalCapacity}$ before persisting.
* **Optimistic & Atomic Concurrency Protection**:
  * Organizer capacity updates include `totalCapacity: existing.totalCapacity`, `availableCapacity: existing.availableCapacity`, and `reservedCapacity: existing.reservedCapacity` in the Prisma `update` `where` predicate. If a concurrent organizer update or concurrent customer reservation modifies inventory mid-flight, the conditional update fails and throws `ConflictError` (HTTP 409) instead of overwriting inventory changes.
  * Customer reservations (`reserveInventoryAtomically`) execute atomic PostgreSQL row-locked `UPDATE "TicketType" ... WHERE "isActive" = true AND "availableCapacity" >= $qty AND "minPerBooking" <= $qty AND "maxPerBooking" >= $qty AND ("salesStartAt" IS NULL OR "salesStartAt" <= NOW()) AND ("salesEndAt" IS NULL OR "salesEndAt" >= NOW())`.

### 2. Currency Support & Exact Price Arithmetic (`src/constants/index.ts`, `src/lib/utils.ts`, `src/lib/validations/event.schema.ts`)
* **NGN Default**: `NGN` is the default currency across `prisma/schema.prisma`, Zod schemas (`createEventSchema`, `ticketTypeInputSchema`, `createPaymentAccountSchema`), and frontend event/ticket forms.
* **Strict Currency Validation**: Validated against `SUPPORTED_CURRENCIES` (`NGN`, `USD`, `GBP`, `EUR`, `GHS`, `KES`). Unsupported currency codes are rejected with HTTP 422.
* **Non-Destructive Partial Updates**: `updateEventSchema` omits default values on optional fields so partial `PATCH` updates never silently overwrite an existing event's currency, status, or category.
* **Zero Floating-Point Drift**: Prices are validated to at most 2 decimal places, converted via integer minor units (kobo/cents) using `toMinorUnits` / `fromMinorUnits` / `normalizePriceDecimalString`, and stored as exact `Prisma.Decimal` strings (`DECIMAL(10, 2)`).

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

* **Booking Expiration & Scheduled Cleanup Requirement**:
  * Pending bookings reserve inventory for `APP_CONFIG.bookingHoldMinutes` (15 minutes).
  * `BookingService.expireStalePendingBookings()` atomically transitions expired `PENDING` bookings to `EXPIRED` and releases reserved inventory once.
  * **Operational Requirement (Production)**: Configure a scheduled cron job (e.g., Vercel Cron every 1–5 minutes) to invoke `BookingService.expireStalePendingBookings()` so abandoned checkouts release held capacity promptly even if customers never return to the checkout page.

## Verification & Quality Assurance Scripts

* **Prisma Schema Validation**: `npx prisma validate`
* **Prisma Client Generation**: `npm run prisma:generate`
* **Type Check**: `npm run typecheck`
* **Linting**: `npm run lint`
* **Auth & Security Test Suite (Mocked/Unit)**: `npm run test:auth`
* **Event Management Test Suite (Mocked/Unit)**: `npm run test:events`
* **Live Supabase PostgreSQL Integration Test Suite**: `npm run test:db`
* **Production Build**: `npm run build`
