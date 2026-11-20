import crypto from "crypto";
import { NextRequest } from "next/server";
import {
  BookingStatus,
  EventStatus,
  FeePayer,
  JournalDirection,
  JournalTransactionType,
  LedgerAccountType,
  PaymentProvider,
  Prisma,
  PrismaClient,
  UserRole,
} from "@prisma/client";
import { hashPassword } from "../src/lib/auth/password";
import { createSession } from "../src/lib/auth/session";
import {
  calculateBookingFeeBreakdown,
  calculateSingleTicketBreakdown,
  calculateTicketCommissionKobo,
  DEFAULT_COMMISSION_RULE,
  formatKoboToNaira,
  koboToNairaString,
} from "../src/lib/finance/fee-calculator";
import {
  getOrganizerSubaccountMemoCode,
  LedgerService,
  SYSTEM_LEDGER_ACCOUNTS,
} from "../src/lib/finance/ledger-service";
import {
  COMMISSION_CONFIG_KEY,
  PlatformSettingsService,
} from "../src/lib/finance/platform-settings-service";
import { EventService } from "../src/lib/events/event-service";
import { PaymentAccountService } from "../src/lib/payments/payment-account-service";
import {
  clearAllPaymentGatewayAdapterOverrides,
  setPaymentGatewayAdapterOverride,
} from "../src/lib/payments/payment-providers";
import { BookingService } from "../src/lib/bookings/booking-service";
import { TicketIssuanceService } from "../src/lib/tickets/ticket-issuance-service";
import {
  GET as adminSettingsGet,
  PATCH as adminSettingsPatch,
} from "../src/app/api/admin/settings/route";
import { POST as bookingsPost } from "../src/app/api/bookings/route";

let passedCount = 0;

function assert(condition: boolean, message: string) {
  if (!condition) {
    console.error(`  ❌ FAILED: ${message}`);
    throw new Error(`Assertion failed: ${message}`);
  }
  passedCount++;
  console.log(`  ✓ PASSED: ${message}`);
}

async function assertThrows(
  fn: () => Promise<unknown>,
  message: string,
  expectedSubstring?: string
) {
  let threw = false;
  let errText = "";
  try {
    await fn();
  } catch (err) {
    threw = true;
    const code =
      typeof err === "object" && err !== null && "code" in err
        ? String((err as { code?: unknown }).code ?? "")
        : "";
    errText = err instanceof Error ? `${err.message} ${code}`.trim() : String(err);
  }
  if (!threw) {
    console.error(`  ❌ FAILED (did not throw): ${message}`);
    throw new Error(`Expected throw: ${message}`);
  }
  if (expectedSubstring && !errText.includes(expectedSubstring)) {
    console.error(
      `  ❌ FAILED (unexpected error "${errText}"): ${message}`
    );
    throw new Error(`Unexpected error for "${message}": ${errText}`);
  }
  passedCount++;
  console.log(`  ✓ PASSED: ${message}`);
}

function makeJsonRequest(
  path: string,
  options: { method?: string; token?: string; body?: unknown } = {}
): NextRequest {
  const headers: Record<string, string> = {
    origin: "http://localhost:3000",
    host: "localhost:3000",
  };
  if (options.token) headers["authorization"] = `Bearer ${options.token}`;
  if (options.body !== undefined) headers["content-type"] = "application/json";
  return new NextRequest(`http://localhost:3000${path}`, {
    method: options.method || "GET",
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
}

async function run() {
  console.log("=================================================================");
  console.log("  JMBTicket — Phase 6A: Accounting Foundation & Settings Suite");
  console.log("=================================================================\n");

  const prisma = new PrismaClient();
  const runId = `p6a_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
  const passwordHash = await hashPassword("Phase6aTest123!");

  const createdUserIds: string[] = [];
  const createdOrgIds: string[] = [];
  const createdEventIds: string[] = [];
  const createdBookingIds: string[] = [];
  const createdJournalTxIds: string[] = [];
  const createdLedgerAccountIds: string[] = [];
  let originalCommissionSetting: Prisma.JsonValue | null = null;

  try {
    // Save existing PlatformSetting if any so we restore cleanly at end
    const existingSetting = await prisma.platformSetting.findUnique({
      where: { key: COMMISSION_CONFIG_KEY },
    });
    originalCommissionSetting = existingSetting?.value ?? null;

    // =========================================================================
    // PART 1: PURE BIGINT KOBO FEE CALCULATOR UNIT TESTS
    // =========================================================================
    console.log("[Part 1] BigInt Kobo FeeCalculator Unit Tests");

    assert(
      calculateTicketCommissionKobo(0n, 500, 10_000n) === 0n,
      "Free ticket (0n kobo) attracts 0n platform commission"
    );
    assert(
      calculateTicketCommissionKobo(20_000n, 500, 10_000n) === 11_000n,
      "₦200 ticket (20,000 kobo) attracts ₦110 (11,000 kobo) commission"
    );
    assert(
      calculateTicketCommissionKobo(500_000n, 500, 10_000n) === 35_000n,
      "₦5,000 ticket attracts ₦350 (35,000 kobo) commission"
    );
    assert(
      calculateTicketCommissionKobo(1_000_000n, 500, 10_000n) === 60_000n,
      "₦10,000 ticket attracts ₦600 (60,000 kobo) commission"
    );
    assert(
      calculateTicketCommissionKobo(2_000_000n, 500, 10_000n) === 110_000n,
      "₦20,000 ticket attracts ₦1,100 (110,000 kobo) commission"
    );

    const threeTickets = calculateBookingFeeBreakdown(
      [{ unitPriceKobo: 1_000_000n, quantity: 3 }],
      FeePayer.CUSTOMER_PAYS,
      DEFAULT_COMMISSION_RULE
    );
    assert(
      threeTickets.platformFeeKobo === 180_000n &&
        threeTickets.customerTotalKobo === 3_180_000n &&
        threeTickets.organizerProceedsKobo === 3_000_000n,
      "Three ₦10,000 tickets (CUSTOMER_PAYS): commission=₦1,800, customer=₦31,800, organizer=₦30,000"
    );

    const minOrgPays = calculateSingleTicketBreakdown(
      20_000n,
      FeePayer.ORGANIZER_PAYS,
      DEFAULT_COMMISSION_RULE
    );
    assert(
      minOrgPays.platformFeePerTicketKobo === 11_000n &&
        minOrgPays.organizerProceedsPerTicketKobo === 9_000n &&
        minOrgPays.customerPaysPerTicketKobo === 20_000n,
      "₦200 ticket (ORGANIZER_PAYS): commission=₦110, organizer=₦90 (>0), customer=₦200"
    );

    await assertThrows(
      async () =>
        calculateSingleTicketBreakdown(
          19_900n,
          FeePayer.CUSTOMER_PAYS,
          DEFAULT_COMMISSION_RULE
        ),
      "Paid ticket below ₦200 (19,900 kobo) rejected",
      "below the minimum paid ticket price"
    );

    await assertThrows(
      async () =>
        calculateSingleTicketBreakdown(20_000n, FeePayer.ORGANIZER_PAYS, {
          rateBps: 500,
          flatFeeKobo: 25_000n,
          minPaidTicketPriceKobo: 20_000n,
          currency: "NGN",
        }),
      "ORGANIZER_PAYS where commission >= ticket price throws error (never flips feePayer or goes negative)",
      "strictly less than ticket price"
    );

    assert(
      koboToNairaString(180_000n) === "1800.00" &&
        formatKoboToNaira(180_000n) === "₦1,800.00",
      "BigInt kobo formatting produces exact NGN strings without float math"
    );

    // =========================================================================
    // PART 2: LEDGER ATOMICITY, DB CONSTRAINTS, IMMUTABILITY & REVERSALS
    // =========================================================================
    console.log("\n[Part 2] Double-Entry Ledger, DB Triggers & Reversals (Supabase Dev DB)");

    const acctA = await LedgerService.ensureAccount({
      code: `TEST:${runId}:ASSET_A`,
      name: `Test Asset A ${runId}`,
      accountType: LedgerAccountType.ASSET,
    });
    createdLedgerAccountIds.push(acctA.id);

    const acctB = await LedgerService.ensureAccount({
      code: `TEST:${runId}:REV_B`,
      name: `Test Revenue B ${runId}`,
      accountType: LedgerAccountType.REVENUE,
    });
    createdLedgerAccountIds.push(acctB.id);

    await assertThrows(
      () =>
        LedgerService.postJournalTransaction({
          idempotencyKey: `${runId}:empty`,
          transactionType: JournalTransactionType.MANUAL_ADJUSTMENT,
          description: "Empty journal",
          entries: [],
        }),
      "LedgerService rejects empty journal"
    );

    await assertThrows(
      () =>
        LedgerService.postJournalTransaction({
          idempotencyKey: `${runId}:zero`,
          transactionType: JournalTransactionType.MANUAL_ADJUSTMENT,
          description: "Zero entry",
          entries: [
            { ledgerAccountId: acctA.id, direction: JournalDirection.DEBIT, amountKobo: 0n },
            { ledgerAccountId: acctB.id, direction: JournalDirection.CREDIT, amountKobo: 0n },
          ],
        }),
      "LedgerService rejects <= 0n entry amount"
    );

    await assertThrows(
      () =>
        LedgerService.postJournalTransaction({
          idempotencyKey: `${runId}:unbalanced`,
          transactionType: JournalTransactionType.MANUAL_ADJUSTMENT,
          description: "Unbalanced",
          entries: [
            { ledgerAccountId: acctA.id, direction: JournalDirection.DEBIT, amountKobo: 5_000n },
            { ledgerAccountId: acctB.id, direction: JournalDirection.CREDIT, amountKobo: 4_000n },
          ],
        }),
      "LedgerService rejects unbalanced debits !== credits"
    );

    // Verify PostgreSQL deferred constraint trigger rejects unbalanced raw SQL transaction at COMMIT.
    // Note: Prisma 5.22 logs `transaction failed to commit` + issues ROLLBACK when a deferred trigger
    // fails at COMMIT without rejecting the JS promise, so we verify BOTH:
    // (a) the committed row does not exist after $transaction returns (rolled back by PostgreSQL), and
    // (b) SET CONSTRAINTS ALL IMMEDIATE inside the transaction surfaces the exact trigger exception.
    const rawUnbalTxId = `${runId}_raw_unbal`;
    await prisma
      .$transaction(async (tx) => {
        await tx.$executeRaw`INSERT INTO "JournalTransaction" ("id","idempotencyKey","transactionType","currency","description") VALUES (${rawUnbalTxId}, ${rawUnbalTxId}, 'MANUAL_ADJUSTMENT', 'NGN', 'Raw unbalanced')`;
        await tx.$executeRaw`INSERT INTO "JournalEntry" ("id","journalTransactionId","ledgerAccountId","direction","amountKobo") VALUES (${rawUnbalTxId + "_1"}, ${rawUnbalTxId}, ${acctA.id}, 'DEBIT', 5000)`;
        await tx.$executeRaw`INSERT INTO "JournalEntry" ("id","journalTransactionId","ledgerAccountId","direction","amountKobo") VALUES (${rawUnbalTxId + "_2"}, ${rawUnbalTxId}, ${acctB.id}, 'CREDIT', 3000)`;
      })
      .catch(() => undefined);
    const persistedRawUnbal = await prisma.journalTransaction.findUnique({
      where: { id: rawUnbalTxId },
    });
    assert(
      persistedRawUnbal === null,
      "PostgreSQL deferred constraint trigger rolls back unbalanced raw SQL journal at COMMIT"
    );

    await assertThrows(
      () =>
        prisma.$transaction(async (tx) => {
          const txId = `${runId}_raw_unbal_imm`;
          await tx.$executeRaw`INSERT INTO "JournalTransaction" ("id","idempotencyKey","transactionType","currency","description") VALUES (${txId}, ${txId}, 'MANUAL_ADJUSTMENT', 'NGN', 'Raw unbalanced immediate')`;
          await tx.$executeRaw`INSERT INTO "JournalEntry" ("id","journalTransactionId","ledgerAccountId","direction","amountKobo") VALUES (${txId + "_1"}, ${txId}, ${acctA.id}, 'DEBIT', 5000)`;
          await tx.$executeRaw`INSERT INTO "JournalEntry" ("id","journalTransactionId","ledgerAccountId","direction","amountKobo") VALUES (${txId + "_2"}, ${txId}, ${acctB.id}, 'CREDIT', 3000)`;
          await tx.$executeRawUnsafe(`SET CONSTRAINTS ALL IMMEDIATE`);
        }),
      "PostgreSQL constraint trigger raises unbalanced error when checked",
      "unbalanced"
    );

    // Verify PostgreSQL rejects REVERSAL with NULL reversesTransactionId (trigger + CHECK constraint)
    await assertThrows(
      () =>
        prisma.$executeRaw`INSERT INTO "JournalTransaction" ("id","idempotencyKey","transactionType","currency","description") VALUES (${runId + "_nullrev"}, ${runId + "_nullrev"}, 'REVERSAL', 'NGN', 'Null ref')`,
      "PostgreSQL rejects REVERSAL with NULL reversesTransactionId",
      "reversal"
    );

    // Concurrent idempotent posting (5 simultaneous calls -> 1 transaction, balance += 10,000)
    const concPostResults = await Promise.all(
      Array.from({ length: 5 }, () =>
        LedgerService.postJournalTransaction({
          idempotencyKey: `${runId}:conc_post`,
          transactionType: JournalTransactionType.BOOKING_PAYMENT,
          description: "Concurrent idempotent post test",
          entries: [
            { ledgerAccountId: acctA.id, direction: JournalDirection.DEBIT, amountKobo: 10_000n },
            { ledgerAccountId: acctB.id, direction: JournalDirection.CREDIT, amountKobo: 10_000n },
          ],
        })
      )
    );
    const postedTxId = concPostResults[0].transaction.id;
    createdJournalTxIds.push(postedTxId);
    const acctAAfterPost = await prisma.ledgerAccount.findUnique({ where: { id: acctA.id } });
    const acctBAfterPost = await prisma.ledgerAccount.findUnique({ where: { id: acctB.id } });
    assert(
      concPostResults.filter((r) => !r.duplicate).length === 1 &&
        acctAAfterPost?.balanceKobo === 10_000n &&
        acctBAfterPost?.balanceKobo === 10_000n,
      "5 concurrent idempotent posts create exactly 1 JournalTransaction and update balances once (10,000n)"
    );

    // Immutability triggers block UPDATE and DELETE on posted JournalTransaction & JournalEntry
    await assertThrows(
      () =>
        prisma.$executeRaw`UPDATE "JournalTransaction" SET "description" = 'Tampered' WHERE "id" = ${postedTxId}`,
      "PostgreSQL immutability trigger blocks UPDATE on posted JournalTransaction",
      "immutable"
    );
    await assertThrows(
      () =>
        prisma.$executeRaw`DELETE FROM "JournalEntry" WHERE "journalTransactionId" = ${postedTxId}`,
      "PostgreSQL immutability trigger blocks DELETE on posted JournalEntry",
      "immutable"
    );

    // Partial reversal + bounded concurrency + blocking FULL reversal after PARTIAL
    const partial1 = await LedgerService.postReversalTransaction({
      idempotencyKey: `${runId}:partial1`,
      originalTransactionId: postedTxId,
      reversalScope: "PARTIAL",
      description: "Partial reversal 40%",
      entries: [
        { ledgerAccountId: acctA.id, direction: JournalDirection.CREDIT, amountKobo: 4_000n },
        { ledgerAccountId: acctB.id, direction: JournalDirection.DEBIT, amountKobo: 4_000n },
      ],
    });
    createdJournalTxIds.push(partial1.transaction.id);

    await assertThrows(
      () =>
        LedgerService.postReversalTransaction({
          idempotencyKey: `${runId}:full_after_partial`,
          originalTransactionId: postedTxId,
          reversalScope: "FULL",
          description: "Full reversal after partial must fail",
        }),
      "FULL reversal rejected after a PARTIAL reversal exists",
      "FULL_REVERSAL_CONFLICT"
    );

    await assertThrows(
      () =>
        LedgerService.postReversalTransaction({
          idempotencyKey: `${runId}:chained_rev`,
          originalTransactionId: partial1.transaction.id,
          reversalScope: "FULL",
          description: "Chained reversal must fail",
        }),
      "Chained reversal referencing another REVERSAL is forbidden",
      "CHAINED_REVERSAL_FORBIDDEN"
    );

    await assertThrows(
      () =>
        LedgerService.postReversalTransaction({
          idempotencyKey: `${runId}:over_reverse`,
          originalTransactionId: postedTxId,
          reversalScope: "PARTIAL",
          description: "Exceed remaining 6,000n",
          entries: [
            { ledgerAccountId: acctA.id, direction: JournalDirection.CREDIT, amountKobo: 7_000n },
            { ledgerAccountId: acctB.id, direction: JournalDirection.DEBIT, amountKobo: 7_000n },
          ],
        }),
      "Partial reversal exceeding remaining reversible amount per account is rejected",
      "REVERSAL_AMOUNT_EXCEEDED"
    );

    // Full reversal on a fresh transaction + duplicate full reversal guard
    const postForFull = await LedgerService.postJournalTransaction({
      idempotencyKey: `${runId}:for_full`,
      transactionType: JournalTransactionType.BOOKING_PAYMENT,
      description: "For full reversal test",
      entries: [
        { ledgerAccountId: acctA.id, direction: JournalDirection.DEBIT, amountKobo: 25_000n },
        { ledgerAccountId: acctB.id, direction: JournalDirection.CREDIT, amountKobo: 25_000n },
      ],
    });
    createdJournalTxIds.push(postForFull.transaction.id);

    const fullRev = await LedgerService.postReversalTransaction({
      idempotencyKey: `reversal:full:${postForFull.transaction.id}`,
      originalTransactionId: postForFull.transaction.id,
      reversalScope: "FULL",
      description: "Full reversal",
    });
    createdJournalTxIds.push(fullRev.transaction.id);

    await assertThrows(
      () =>
        LedgerService.postReversalTransaction({
          idempotencyKey: `${runId}:dup_full_different_key`,
          originalTransactionId: postForFull.transaction.id,
          reversalScope: "FULL",
          description: "Duplicate full reversal with different key",
        }),
      "Duplicate FULL reversal on same original transaction is blocked",
      "FULL_REVERSAL_CONFLICT"
    );

    // =========================================================================
    // PART 3: PAYSTACK FEE EXCESS ACCOUNTING (ALL 3 SITUATIONS)
    // =========================================================================
    console.log("\n[Part 3] Paystack Processing-Fee Excess Accounting (3 Situations)");
    const sysAccts = await LedgerService.ensureSystemAccounts();
    const orgMemoAcct = await LedgerService.ensureAccount({
      code: getOrganizerSubaccountMemoCode(`${runId}_memo_org`),
      name: "Test Org Memo",
      accountType: LedgerAccountType.MEMORANDUM,
    });
    createdLedgerAccountIds.push(orgMemoAcct.id);

    const feeBeforePayable = (await prisma.ledgerAccount.findUnique({
      where: { id: sysAccts[SYSTEM_LEDGER_ACCOUNTS.PAYSTACK_FEE_PAYABLE.code].id },
    }))!.balanceKobo;
    const feeBeforePendingRecon = (await prisma.ledgerAccount.findUnique({
      where: {
        id: sysAccts[SYSTEM_LEDGER_ACCOUNTS.PAYSTACK_FEE_PENDING_RECONCILIATION.code].id,
      },
    }))!.balanceKobo;
    const feeBeforeSettledCash = (await prisma.ledgerAccount.findUnique({
      where: { id: sysAccts[SYSTEM_LEDGER_ACCOUNTS.PAYSTACK_SETTLED_CASH.code].id },
    }))!.balanceKobo;

    // Unknown status (default at verify): ₦100 commission, ₦150 fee -> ₦50 to PENDING_RECONCILIATION
    const unknownFeeTx = await LedgerService.postPaystackFeeJournal({
      idempotencyKey: `${runId}:fee_unknown`,
      platformCommissionKobo: 10_000n,
      paystackFeeKobo: 15_000n,
      excessStatus: "unknown_status",
    });
    if (unknownFeeTx) createdJournalTxIds.push(unknownFeeTx.transaction.id);

    // Not yet deducted: ₦50 to PAYSTACK_FEE_PAYABLE
    const notDeductedFeeTx = await LedgerService.postPaystackFeeJournal({
      idempotencyKey: `${runId}:fee_not_deducted`,
      platformCommissionKobo: 10_000n,
      paystackFeeKobo: 15_000n,
      excessStatus: "not_yet_deducted",
    });
    if (notDeductedFeeTx) createdJournalTxIds.push(notDeductedFeeTx.transaction.id);

    // Already deducted: ₦50 reduces PAYSTACK_SETTLED_CASH
    const deductedFeeTx = await LedgerService.postPaystackFeeJournal({
      idempotencyKey: `${runId}:fee_deducted`,
      platformCommissionKobo: 10_000n,
      paystackFeeKobo: 15_000n,
      excessStatus: "already_deducted",
    });
    if (deductedFeeTx) createdJournalTxIds.push(deductedFeeTx.transaction.id);

    const feeAfterPayable = (await prisma.ledgerAccount.findUnique({
      where: { id: sysAccts[SYSTEM_LEDGER_ACCOUNTS.PAYSTACK_FEE_PAYABLE.code].id },
    }))!.balanceKobo;
    const feeAfterPendingRecon = (await prisma.ledgerAccount.findUnique({
      where: {
        id: sysAccts[SYSTEM_LEDGER_ACCOUNTS.PAYSTACK_FEE_PENDING_RECONCILIATION.code].id,
      },
    }))!.balanceKobo;
    const feeAfterSettledCash = (await prisma.ledgerAccount.findUnique({
      where: { id: sysAccts[SYSTEM_LEDGER_ACCOUNTS.PAYSTACK_SETTLED_CASH.code].id },
    }))!.balanceKobo;
    const orgMemoAfter = (await prisma.ledgerAccount.findUnique({
      where: { id: orgMemoAcct.id },
    }))!.balanceKobo;

    assert(
      feeAfterPendingRecon - feeBeforePendingRecon === 5_000n &&
        feeAfterPayable - feeBeforePayable === 5_000n &&
        feeBeforeSettledCash - feeAfterSettledCash === 5_000n &&
        orgMemoAfter === 0n,
      "All 3 Paystack fee-excess treatments post balanced entries without touching organizer MEMORANDUM proceeds"
    );

    // =========================================================================
    // PART 4: SUPER_ADMIN PLATFORM SETTINGS RBAC & BOUNDARIES
    // =========================================================================
    console.log("\n[Part 4] SUPER_ADMIN Platform Settings RBAC & Boundaries");

    const superAdmin = await prisma.user.create({
      data: {
        email: `${runId}_sa@example.com`,
        firstName: "Super",
        lastName: "Admin",
        passwordHash,
        role: UserRole.SUPER_ADMIN,
        isActive: true,
        emailVerified: new Date(),
      },
    });
    createdUserIds.push(superAdmin.id);

    const adminUser = await prisma.user.create({
      data: {
        email: `${runId}_adm@example.com`,
        firstName: "Regular",
        lastName: "Admin",
        passwordHash,
        role: UserRole.ADMIN,
        isActive: true,
        emailVerified: new Date(),
      },
    });
    createdUserIds.push(adminUser.id);

    const orgUser = await prisma.user.create({
      data: {
        email: `${runId}_org@example.com`,
        firstName: "Org",
        lastName: "Owner",
        passwordHash,
        role: UserRole.ORGANIZER,
        isActive: true,
        emailVerified: new Date(),
      },
    });
    createdUserIds.push(orgUser.id);

    const orgProfile = await prisma.organizerProfile.create({
      data: {
        userId: orgUser.id,
        organizationName: `Org ${runId}`,
        slug: `org-${runId}`,
        contactEmail: orgUser.email,
        isVerified: true,
        isSuspended: false,
      },
    });
    createdOrgIds.push(orgProfile.id);

    const custUser = await prisma.user.create({
      data: {
        email: `${runId}_cust@example.com`,
        firstName: "Cust",
        lastName: "Buyer",
        passwordHash,
        role: UserRole.CUSTOMER,
        isActive: true,
        emailVerified: new Date(),
      },
    });
    createdUserIds.push(custUser.id);

    const sessSA = await createSession(superAdmin.id);
    const sessAdmin = await createSession(adminUser.id);
    const sessOrg = await createSession(orgUser.id);
    const sessCust = await createSession(custUser.id);

    for (const [label, tok] of [
      ["ADMIN", sessAdmin.rawToken],
      ["ORGANIZER", sessOrg.rawToken],
      ["CUSTOMER", sessCust.rawToken],
    ] as const) {
      const r = await adminSettingsPatch(
        makeJsonRequest("/api/admin/settings", {
          method: "PATCH",
          token: tok,
          body: { rateBps: 500, flatFeeKobo: 10000, minPaidTicketPriceKobo: 20000 },
        })
      );
      assert(r.status === 403, `${label} blocked from PATCH /api/admin/settings (403)`);
    }

    const negRateRes = await adminSettingsPatch(
      makeJsonRequest("/api/admin/settings", {
        method: "PATCH",
        token: sessSA.rawToken,
        body: { rateBps: -10, flatFeeKobo: 10000, minPaidTicketPriceKobo: 20000 },
      })
    );
    const negFlatRes = await adminSettingsPatch(
      makeJsonRequest("/api/admin/settings", {
        method: "PATCH",
        token: sessSA.rawToken,
        body: { rateBps: 500, flatFeeKobo: -100, minPaidTicketPriceKobo: 20000 },
      })
    );
    const belowMinRes = await adminSettingsPatch(
      makeJsonRequest("/api/admin/settings", {
        method: "PATCH",
        token: sessSA.rawToken,
        body: { rateBps: 500, flatFeeKobo: 10000, minPaidTicketPriceKobo: 19999 },
      })
    );
    const exceedsMinProceedsRes = await adminSettingsPatch(
      makeJsonRequest("/api/admin/settings", {
        method: "PATCH",
        token: sessSA.rawToken,
        body: { rateBps: 500, flatFeeKobo: 20000, minPaidTicketPriceKobo: 20000 },
      })
    );
    assert(
      negRateRes.status === 422 &&
        negFlatRes.status === 422 &&
        belowMinRes.status === 422 &&
        exceedsMinProceedsRes.status === 422,
      "Settings validation rejects negative rate/flatFee, minPrice < ₦200, and commission >= minPrice"
    );

    const saGetRes = await adminSettingsGet(
      makeJsonRequest("/api/admin/settings", { method: "GET", token: sessSA.rawToken })
    );
    assert(saGetRes.status === 200, "SUPER_ADMIN GET /api/admin/settings returns 200");

    // =========================================================================
    // PART 5: EVENT FEE-PAYER LOCK, SUBACCOUNT GUARDS & IMMUTABLE SNAPSHOTS
    // =========================================================================
    console.log("\n[Part 5] Event FeePayer, Subaccount Guards & Immutable Snapshots");

    // Reset default rule to 5% + ₦100, min ₦200
    await PlatformSettingsService.updateCommissionSettings(
      { rateBps: 500, flatFeeKobo: 10_000, minPaidTicketPriceKobo: 20_000 },
      superAdmin.id
    );

    const startsAt = new Date(Date.now() + 7 * 86400_000).toISOString();
    const endsAt = new Date(Date.now() + 8 * 86400_000).toISOString();

    // Free event can be published WITHOUT a Paystack subaccount
    const freeEvent = await EventService.createEvent(orgProfile.id, {
      title: `Free Event ${runId}`,
      category: "Community",
      startsAt,
      endsAt,
      isOnline: true,
      onlineStreamUrl: "https://example.com/stream",
      feePayer: FeePayer.CUSTOMER_PAYS,
      currency: "NGN",
      status: EventStatus.PUBLISHED,
      ticketTypes: [
        {
          name: "Free Entry",
          price: 0,
          currency: "NGN",
          totalCapacity: 50,
          minPerBooking: 1,
          maxPerBooking: 5,
          isActive: true,
        },
      ],
    });
    createdEventIds.push(freeEvent.id);
    assert(
      freeEvent.status === EventStatus.PUBLISHED,
      "Free event publishes cleanly without requiring a Paystack subaccount"
    );

    // Paid event WITHOUT verified Paystack subaccount cannot be published
    const paidDraft = await EventService.createEvent(orgProfile.id, {
      title: `Paid Event ${runId}`,
      category: "Music",
      startsAt,
      endsAt,
      isOnline: false,
      venue: "Hall",
      feePayer: FeePayer.CUSTOMER_PAYS,
      currency: "NGN",
      status: EventStatus.DRAFT,
      ticketTypes: [
        {
          name: "VIP",
          price: 10000,
          currency: "NGN",
          totalCapacity: 50,
          minPerBooking: 1,
          maxPerBooking: 5,
          isActive: true,
        },
      ],
    });
    createdEventIds.push(paidDraft.id);

    await assertThrows(
      () =>
        EventService.updateEventStatus(
          orgProfile.id,
          paidDraft.id,
          EventStatus.PUBLISHED
        ),
      "Paid event publish blocked when organizer lacks verified Paystack subaccount",
      "verified Paystack payout subaccount is required"
    );

    // Add verified Paystack subaccount via mock adapter -> publish succeeds -> deletion blocked
    setPaymentGatewayAdapterOverride("PAYSTACK", {
      provider: "PAYSTACK",
      initializeTransaction: async () => {
        throw new Error("Unused");
      },
      verifyTransaction: async () => {
        throw new Error("Unused");
      },
      initiateRefund: async () => {
        throw new Error("Unused");
      },
      verifyRefund: async () => {
        throw new Error("Unused");
      },
      verifyWebhookSignature: () => false,
      parseWebhookEvent: () => {
        throw new Error("Unused");
      },
      verifySubaccount: async (subCode) => ({
        provider: "PAYSTACK",
        providerAccountId: subCode,
        verified: subCode.startsWith("ACCT_OK_"),
        businessName: "Test Org",
        bankName: "GTBank",
        accountNumberMasked: "******1234",
        active: subCode.startsWith("ACCT_OK_"),
      }),
    });

    const payAcct = await PaymentAccountService.createOrganizerAccount({
      organizerId: orgProfile.id,
      actorUserId: orgUser.id,
      provider: "PAYSTACK",
      providerAccountId: `ACCT_OK_${runId}_1`,
      currency: "NGN",
      verifyWithProvider: true,
    });

    await assertThrows(
      () =>
        PaymentAccountService.removeOrganizerAccount(
          orgProfile.id,
          payAcct.id,
          orgUser.id
        ),
      "Organizer cannot delete verified Paystack account directly (409 VERIFIED_SUBACCOUNT_LOCKED)",
      "cannot be removed directly"
    );

    await assertThrows(
      () =>
        PaymentAccountService.replaceVerifiedPaystackAccount({
          organizerId: orgProfile.id,
          actorUserId: orgUser.id,
          oldAccountId: payAcct.id,
          newProviderAccountId: `ACCT_BAD_${runId}`,
        }),
      "Unverified replacement fails while keeping old Paystack account active"
    );

    const replacedAcct = await PaymentAccountService.replaceVerifiedPaystackAccount({
      organizerId: orgProfile.id,
      actorUserId: orgUser.id,
      oldAccountId: payAcct.id,
      newProviderAccountId: `ACCT_OK_${runId}_2`,
    });
    assert(
      replacedAcct.isVerified && replacedAcct.isDefault,
      "Verified replacement Paystack subaccount succeeds and becomes default"
    );

    const publishedPaid = await EventService.updateEventStatus(
      orgProfile.id,
      paidDraft.id,
      EventStatus.PUBLISHED
    );
    assert(
      publishedPaid.status === EventStatus.PUBLISHED,
      "Paid event publishes cleanly once verified Paystack subaccount exists"
    );

    // feePayer locked after publication
    await assertThrows(
      () =>
        EventService.updateEvent(orgProfile.id, paidDraft.id, {
          feePayer: FeePayer.ORGANIZER_PAYS,
        }),
      "feePayer cannot be changed once event is PUBLISHED (409 FEE_PAYER_LOCKED)",
      "locked once an event has been published"
    );

    // Booking snapshot + tamper rejection + immutability after settings update
    const tierId = paidDraft.ticketTypes[0].id;
    const tamperedBookingRes = await bookingsPost(
      makeJsonRequest("/api/bookings", {
        method: "POST",
        token: sessCust.rawToken,
        body: {
          eventId: paidDraft.id,
          items: [{ ticketTypeId: tierId, quantity: 2 }],
          platformFeeKobo: 0,
        },
      })
    );
    assert(
      tamperedBookingRes.status === 422,
      "Client-submitted financial fields on POST /api/bookings rejected (422)"
    );

    const booking1 = await BookingService.createBooking(custUser.id, {
      eventId: paidDraft.id,
      items: [{ ticketTypeId: tierId, quantity: 2 }],
    });
    createdBookingIds.push(booking1.id);
    assert(
      booking1.ticketSubtotalKobo === 2_000_000n &&
        booking1.platformFeeKobo === 120_000n &&
        booking1.customerTotalKobo === 2_120_000n &&
        booking1.organizerProceedsKobo === 2_000_000n &&
        booking1.feePayer === FeePayer.CUSTOMER_PAYS &&
        booking1.commissionRateBps === 500 &&
        booking1.commissionFlatFeeKobo === 10_000n,
      "Booking snapshots exact kobo values (2 x ₦10,000 CUSTOMER_PAYS -> fee=₦1,200, total=₦21,200)"
    );

    // Confirm booking1 and issue tickets -> verify IndividualTicket kobo snapshots
    await prisma.booking.update({
      where: { id: booking1.id },
      data: { status: BookingStatus.CONFIRMED, confirmedAt: new Date() },
    });
    const issued = await TicketIssuanceService.issueTicketsForConfirmedBooking(
      booking1.id,
      { skipEmail: true }
    );
    assert(
      issued.tickets.length === 2 &&
        issued.tickets[0].faceValueKobo === 1_000_000n &&
        issued.tickets[0].platformFeeKobo === 60_000n &&
        issued.tickets[0].organizerProceedsKobo === 1_000_000n,
      "Issued IndividualTickets snapshot per-ticket faceValueKobo, platformFeeKobo, organizerProceedsKobo"
    );

    // Update commission settings -> historical booking1 must remain unchanged, new booking uses new rate
    await PlatformSettingsService.updateCommissionSettings(
      { rateBps: 1000, flatFeeKobo: 20_000, minPaidTicketPriceKobo: 30_000 },
      superAdmin.id
    );

    const booking1Reloaded = await prisma.booking.findUniqueOrThrow({
      where: { id: booking1.id },
    });
    const booking2 = await BookingService.createBooking(custUser.id, {
      eventId: paidDraft.id,
      items: [{ ticketTypeId: tierId, quantity: 1 }],
    });
    createdBookingIds.push(booking2.id);

    assert(
      booking1Reloaded.platformFeeKobo === 120_000n &&
        booking1Reloaded.commissionRateBps === 500 &&
        booking2.platformFeeKobo === 120_000n &&
        booking2.commissionRateBps === 1000 &&
        booking2.commissionFlatFeeKobo === 20_000n,
      "Historical booking retains original 5%+₦100 snapshot while new booking uses updated 10%+₦200 rule"
    );

    console.log(`\n=================================================================`);
    console.log(`  ALL ${passedCount} PHASE 6A ASSERTIONS PASSED SUCCESSFULLY!`);
    console.log(`=================================================================\n`);
  } finally {
    clearAllPaymentGatewayAdapterOverrides();

    // Restore PlatformSetting
    if (originalCommissionSetting !== null) {
      await prisma.platformSetting.upsert({
        where: { key: COMMISSION_CONFIG_KEY },
        update: { value: originalCommissionSetting as Prisma.InputJsonValue },
        create: {
          key: COMMISSION_CONFIG_KEY,
          value: originalCommissionSetting as Prisma.InputJsonValue,
        },
      });
    } else {
      await prisma.platformSetting.deleteMany({
        where: { key: COMMISSION_CONFIG_KEY },
      });
    }

    if (createdBookingIds.length > 0) {
      await prisma.individualTicket.deleteMany({
        where: { bookingId: { in: createdBookingIds } },
      });
      await prisma.booking.deleteMany({
        where: { id: { in: createdBookingIds } },
      });
    }
    if (createdEventIds.length > 0) {
      await prisma.ticketType.deleteMany({
        where: { eventId: { in: createdEventIds } },
      });
      await prisma.event.deleteMany({
        where: { id: { in: createdEventIds } },
      });
    }
    if (createdOrgIds.length > 0) {
      await prisma.paymentAccount.deleteMany({
        where: { organizerId: { in: createdOrgIds } },
      });
      await prisma.organizerProfile.deleteMany({
        where: { id: { in: createdOrgIds } },
      });
    }
    if (createdUserIds.length > 0) {
      await prisma.auditLog.deleteMany({
        where: { userId: { in: createdUserIds } },
      });
      await prisma.session.deleteMany({
        where: { userId: { in: createdUserIds } },
      });
      await prisma.user.deleteMany({
        where: { id: { in: createdUserIds } },
      });
    }
    // Note: posted JournalTransactions/JournalEntries are immutable by DB trigger;
    // test ledger accounts use unique per-run codes and system accounts are shared.
    console.log("[CLEANUP] All mutable Phase 6A test fixtures cleaned up.");
    await prisma.$disconnect();
  }
}

run().catch((err) => {
  console.error("Phase 6A test suite failed:", err);
  process.exit(1);
});
