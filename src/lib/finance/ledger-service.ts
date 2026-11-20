import {
  JournalDirection,
  JournalTransactionType,
  LedgerAccountType,
  Prisma,
} from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
} from "@/lib/api/api-error";

export const SYSTEM_LEDGER_ACCOUNTS = {
  PAYSTACK_UNSETTLED_RECEIVABLE: {
    code: "ASSET:PAYSTACK_UNSETTLED_RECEIVABLE",
    name: "Paystack Unsettled Commission Receivable",
    accountType: LedgerAccountType.ASSET,
  },
  PAYSTACK_SETTLED_CASH: {
    code: "ASSET:PAYSTACK_SETTLED_CASH",
    name: "Paystack Settled Merchant Cash",
    accountType: LedgerAccountType.ASSET,
  },
  PLATFORM_COMMISSION_REVENUE: {
    code: "REVENUE:PLATFORM_COMMISSION",
    name: "JMBTickets Platform Commission Revenue",
    accountType: LedgerAccountType.REVENUE,
  },
  PAYSTACK_PROCESSING_FEE_EXPENSE: {
    code: "EXPENSE:PAYSTACK_PROCESSING_FEE",
    name: "Paystack Processing Fee Expense",
    accountType: LedgerAccountType.EXPENSE,
  },
  PAYSTACK_FEE_PAYABLE: {
    code: "LIABILITY:PAYSTACK_FEE_PAYABLE",
    name: "Paystack Processing Fee Payable",
    accountType: LedgerAccountType.LIABILITY,
  },
  PAYSTACK_FEE_PENDING_RECONCILIATION: {
    code: "LIABILITY:PAYSTACK_FEE_PENDING_RECONCILIATION",
    name: "Paystack Fee Excess Pending Reconciliation",
    accountType: LedgerAccountType.LIABILITY,
  },
  REFUND_PAYABLE: {
    code: "LIABILITY:REFUND_PAYABLE",
    name: "Approved Customer Refund Payable",
    accountType: LedgerAccountType.LIABILITY,
  },
  REFUND_ABSORBED_EXPENSE: {
    code: "EXPENSE:REFUND_ABSORBED",
    name: "Platform Absorbed Refund Expense",
    accountType: LedgerAccountType.EXPENSE,
  },
  SUBACCOUNT_SPLIT_COLLECTED_MEMO: {
    code: "MEMO:SUBACCOUNT_SPLIT_COLLECTED",
    name: "Subaccount Split Collected (Memorandum)",
    accountType: LedgerAccountType.MEMORANDUM,
  },
} as const;

export function getOrganizerSubaccountMemoCode(organizerId: string): string {
  return `MEMO:ORG_SUBACCOUNT_PROCEEDS:${organizerId}`;
}

export interface JournalEntryLineInput {
  ledgerAccountId: string;
  direction: JournalDirection;
  amountKobo: bigint;
}

export interface PostJournalTransactionInput {
  idempotencyKey: string;
  transactionType: JournalTransactionType;
  description: string;
  bookingId?: string;
  paymentId?: string;
  organizerId?: string;
  reversesTransactionId?: string;
  currency?: "NGN";
  metadata?: Record<string, unknown>;
  createdById?: string;
  entries: JournalEntryLineInput[];
}

export interface PostReversalInput {
  idempotencyKey: string;
  originalTransactionId: string;
  reversalScope: "FULL" | "PARTIAL";
  description: string;
  createdById?: string;
  metadata?: Record<string, unknown>;
  entries?: JournalEntryLineInput[];
}

export type PaystackFeeExcessStatus =
  | "already_deducted"
  | "not_yet_deducted"
  | "unknown_status";

function normalSignForAccountType(
  accountType: LedgerAccountType,
  direction: JournalDirection
): 1n | -1n {
  // Debit-normal accounts: ASSET, EXPENSE (plus MEMORANDUM clearing debits)
  // Credit-normal accounts: LIABILITY, REVENUE
  const isDebitNormal =
    accountType === LedgerAccountType.ASSET ||
    accountType === LedgerAccountType.EXPENSE;
  if (isDebitNormal) {
    return direction === JournalDirection.DEBIT ? 1n : -1n;
  }
  return direction === JournalDirection.CREDIT ? 1n : -1n;
}

export class LedgerService {
  /**
   * Ensures a LedgerAccount exists and returns it.
   */
  static async ensureAccount(
    params: {
      code: string;
      name: string;
      accountType: LedgerAccountType;
      organizerId?: string;
      currency?: "NGN";
    },
    tx?: Prisma.TransactionClient
  ) {
    const db = tx ?? prisma;
    return db.ledgerAccount.upsert({
      where: { code: params.code },
      update: {},
      create: {
        code: params.code,
        name: params.name,
        accountType: params.accountType,
        organizerId: params.organizerId ?? null,
        currency: params.currency ?? "NGN",
        balanceKobo: 0n,
      },
    });
  }

  /**
   * Ensures all core JMBTickets system ledger accounts exist in minimal round-trips.
   */
  static async ensureSystemAccounts(tx?: Prisma.TransactionClient) {
    const db = tx ?? prisma;
    const entries = Object.values(SYSTEM_LEDGER_ACCOUNTS);
    const codes = entries.map((e) => e.code);
    let existing = await db.ledgerAccount.findMany({
      where: { code: { in: codes } },
    });
    if (existing.length < entries.length) {
      const existingCodes = new Set(existing.map((a) => a.code));
      const missing = entries.filter((e) => !existingCodes.has(e.code));
      if (missing.length > 0) {
        await db.ledgerAccount.createMany({
          data: missing.map((acct) => ({
            code: acct.code,
            name: acct.name,
            accountType: acct.accountType,
            organizerId: null,
            currency: "NGN",
            balanceKobo: 0n,
          })),
          skipDuplicates: true,
        });
        existing = await db.ledgerAccount.findMany({
          where: { code: { in: codes } },
        });
      }
    }
    const result: Record<string, (typeof existing)[number]> = {};
    for (const acct of existing) {
      result[acct.code] = acct;
    }
    return result;
  }

  /**
   * Atomically posts a balanced double-entry JournalTransaction and updates LedgerAccount balances.
   * - Validates >= 2 entries, all amounts > 0n, and SUM(DEBIT) === SUM(CREDIT).
   * - Locks LedgerAccount rows in deterministic sorted order to prevent deadlocks.
   * - Enforces idempotency via `@unique idempotencyKey`.
   * - Backed by PostgreSQL deferred balance triggers and immutability triggers.
   */
  static async postJournalTransaction(
    input: PostJournalTransactionInput,
    txOverride?: Prisma.TransactionClient
  ) {
    if (!input.idempotencyKey || !input.idempotencyKey.trim()) {
      throw new BadRequestError("Journal idempotencyKey is required.");
    }
    if (!input.entries || input.entries.length < 2) {
      throw new BadRequestError(
        "A journal transaction must contain at least 2 entries."
      );
    }

    let debitTotal = 0n;
    let creditTotal = 0n;
    for (const entry of input.entries) {
      if (entry.amountKobo <= 0n) {
        throw new BadRequestError(
          "Every journal entry amount must be strictly greater than zero kobo."
        );
      }
      if (entry.direction === JournalDirection.DEBIT) {
        debitTotal += entry.amountKobo;
      } else {
        creditTotal += entry.amountKobo;
      }
    }

    if (debitTotal !== creditTotal) {
      throw new BadRequestError(
        `Unbalanced journal transaction: debits (${debitTotal.toString()}) !== credits (${creditTotal.toString()}).`
      );
    }

    const executeInTx = async (tx: Prisma.TransactionClient) => {
      // Deterministic sorted row locking on all referenced LedgerAccounts first so
      // concurrent writers with the same idempotencyKey serialize before checking.
      const uniqueAccountIds = Array.from(
        new Set(input.entries.map((e) => e.ledgerAccountId))
      ).sort();

      const accounts = new Map<
        string,
        { id: string; accountType: LedgerAccountType; balanceKobo: bigint }
      >();

      if (uniqueAccountIds.length > 0) {
        const lockedRows = await tx.$queryRaw<
          Array<{ id: string; accountType: LedgerAccountType; balanceKobo: bigint }>
        >`SELECT id, "accountType"::text AS "accountType", "balanceKobo" FROM "LedgerAccount" WHERE id IN (${Prisma.join(uniqueAccountIds)}) ORDER BY id ASC FOR UPDATE`;

        for (const row of lockedRows) {
          accounts.set(row.id, row);
        }
        for (const accountId of uniqueAccountIds) {
          if (!accounts.has(accountId)) {
            throw new NotFoundError(`LedgerAccount ${accountId} not found.`);
          }
        }
      }

      const existing = await tx.journalTransaction.findUnique({
        where: { idempotencyKey: input.idempotencyKey },
        include: { entries: true },
      });
      if (existing) {
        return { transaction: existing, duplicate: true as const };
      }

      const createdTx = await tx.journalTransaction.create({
        data: {
          idempotencyKey: input.idempotencyKey,
          transactionType: input.transactionType,
          bookingId: input.bookingId ?? null,
          paymentId: input.paymentId ?? null,
          organizerId: input.organizerId ?? null,
          reversesTransactionId: input.reversesTransactionId ?? null,
          currency: input.currency ?? "NGN",
          description: input.description,
          metadata: (input.metadata ?? undefined) as
            | Prisma.InputJsonValue
            | undefined,
          createdById: input.createdById ?? null,
          entries: {
            create: input.entries.map((e) => ({
              ledgerAccountId: e.ledgerAccountId,
              direction: e.direction,
              amountKobo: e.amountKobo,
            })),
          },
        },
        include: { entries: true },
      });

      // Compute net balance deltas per account
      const netDeltaByAccount = new Map<string, bigint>();
      for (const entry of input.entries) {
        const acct = accounts.get(entry.ledgerAccountId)!;
        const sign = normalSignForAccountType(acct.accountType, entry.direction);
        const delta = sign * entry.amountKobo;
        netDeltaByAccount.set(
          entry.ledgerAccountId,
          (netDeltaByAccount.get(entry.ledgerAccountId) ?? 0n) + delta
        );
      }

      for (const accountId of uniqueAccountIds) {
        const delta = netDeltaByAccount.get(accountId) ?? 0n;
        if (delta !== 0n) {
          const current = accounts.get(accountId)!.balanceKobo;
          await tx.ledgerAccount.update({
            where: { id: accountId },
            data: { balanceKobo: current + delta },
          });
        }
      }

      return { transaction: createdTx, duplicate: false as const };
    };

    if (txOverride) {
      return executeInTx(txOverride);
    }

    try {
      return await prisma.$transaction(executeInTx, {
        maxWait: 10000,
        timeout: 30000,
      });
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === "P2002"
      ) {
        const existing = await prisma.journalTransaction.findUnique({
          where: { idempotencyKey: input.idempotencyKey },
          include: { entries: true },
        });
        if (existing) {
          return { transaction: existing, duplicate: true as const };
        }
      }
      throw err;
    }
  }

  /**
   * Atomically posts a FULL or PARTIAL reversal of a posted non-REVERSAL JournalTransaction.
   * - Locks the original JournalTransaction FOR UPDATE.
   * - Rejects chained reversals.
   * - Matches reversal lines 1-to-1 against original entries in exact opposite direction.
   * - Enforces per-account cumulative bounds and blocks FULL reversal after any PARTIAL reversal.
   */
  static async postReversalTransaction(
    input: PostReversalInput,
    txOverride?: Prisma.TransactionClient
  ) {
    const executeInTx = async (tx: Prisma.TransactionClient) => {
      const existingDup = await tx.journalTransaction.findUnique({
        where: { idempotencyKey: input.idempotencyKey },
        include: { entries: true },
      });
      if (existingDup) {
        return { transaction: existingDup, duplicate: true as const };
      }

      await tx.$executeRaw`SELECT id FROM "JournalTransaction" WHERE id = ${input.originalTransactionId} FOR UPDATE`;

      const original = await tx.journalTransaction.findUnique({
        where: { id: input.originalTransactionId },
        include: {
          entries: true,
          reversalTransactions: {
            include: { entries: true },
          },
        },
      });

      if (!original) {
        throw new NotFoundError(
          `Original JournalTransaction ${input.originalTransactionId} not found.`
        );
      }

      if (original.transactionType === JournalTransactionType.REVERSAL) {
        throw new ConflictError(
          "Chained reversals are forbidden: cannot reverse a REVERSAL transaction.",
          "CHAINED_REVERSAL_FORBIDDEN"
        );
      }

      // Map original entries by (ledgerAccountId, direction) -> amountKobo
      const originalByLeg = new Map<string, bigint>();
      for (const e of original.entries) {
        const key = `${e.ledgerAccountId}:${e.direction}`;
        originalByLeg.set(key, (originalByLeg.get(key) ?? 0n) + e.amountKobo);
      }

      // Map already-reversed amounts by (ledgerAccountId, reversalDirection) -> amountKobo
      const reversedByReversalLeg = new Map<string, bigint>();
      let anyPriorReversal = false;
      for (const rev of original.reversalTransactions) {
        anyPriorReversal = true;
        for (const e of rev.entries) {
          const key = `${e.ledgerAccountId}:${e.direction}`;
          reversedByReversalLeg.set(
            key,
            (reversedByReversalLeg.get(key) ?? 0n) + e.amountKobo
          );
        }
      }

      let reversalEntries: JournalEntryLineInput[];

      if (input.reversalScope === "FULL") {
        if (anyPriorReversal) {
          throw new ConflictError(
            "Cannot perform a FULL reversal because this transaction already has prior full or partial reversals.",
            "FULL_REVERSAL_CONFLICT"
          );
        }

        const expectedEntries = original.entries.map((e) => ({
          ledgerAccountId: e.ledgerAccountId,
          direction:
            e.direction === JournalDirection.DEBIT
              ? JournalDirection.CREDIT
              : JournalDirection.DEBIT,
          amountKobo: e.amountKobo,
        }));

        if (input.entries && input.entries.length > 0) {
          // Verify caller-supplied entries match every original entry 1-to-1 in opposite direction and full amount
          if (input.entries.length !== expectedEntries.length) {
            throw new BadRequestError(
              "FULL reversal must reverse every original journal entry."
            );
          }
          const suppliedMap = new Map<string, bigint>();
          for (const se of input.entries) {
            const k = `${se.ledgerAccountId}:${se.direction}`;
            suppliedMap.set(k, (suppliedMap.get(k) ?? 0n) + se.amountKobo);
          }
          for (const oe of original.entries) {
            const oppDir =
              oe.direction === JournalDirection.DEBIT
                ? JournalDirection.CREDIT
                : JournalDirection.DEBIT;
            const k = `${oe.ledgerAccountId}:${oppDir}`;
            if (suppliedMap.get(k) !== originalByLeg.get(`${oe.ledgerAccountId}:${oe.direction}`)) {
              throw new BadRequestError(
                "FULL reversal entries must match every original entry's account, opposite direction, and full amount."
              );
            }
          }
          reversalEntries = input.entries;
        } else {
          reversalEntries = expectedEntries;
        }
      } else {
        if (!input.entries || input.entries.length < 2) {
          throw new BadRequestError(
            "PARTIAL reversal requires at least 2 balanced reversal entries."
          );
        }
        // Check each reversal line against original entry direction and remaining reversible balance per account leg
        const requestedByLeg = new Map<string, bigint>();
        for (const reqLine of input.entries) {
          if (reqLine.amountKobo <= 0n) {
            throw new BadRequestError("Reversal entry amount must be > 0.");
          }
          const origOppositeDir =
            reqLine.direction === JournalDirection.DEBIT
              ? JournalDirection.CREDIT
              : JournalDirection.DEBIT;
          const origKey = `${reqLine.ledgerAccountId}:${origOppositeDir}`;
          const origAmount = originalByLeg.get(origKey);
          if (origAmount === undefined) {
            throw new BadRequestError(
              `Reversal entry for account ${reqLine.ledgerAccountId} (${reqLine.direction}) does not match an opposite-direction entry on the original transaction.`
            );
          }
          const revKey = `${reqLine.ledgerAccountId}:${reqLine.direction}`;
          const nextRequested =
            (requestedByLeg.get(revKey) ?? 0n) + reqLine.amountKobo;
          const alreadyReversed = reversedByReversalLeg.get(revKey) ?? 0n;
          if (alreadyReversed + nextRequested > origAmount) {
            throw new ConflictError(
              `Reversal exceeds remaining reversible amount for account ${reqLine.ledgerAccountId}.`,
              "REVERSAL_AMOUNT_EXCEEDED"
            );
          }
          requestedByLeg.set(revKey, nextRequested);
        }
        reversalEntries = input.entries;
      }

      return this.postJournalTransaction(
        {
          idempotencyKey: input.idempotencyKey,
          transactionType: JournalTransactionType.REVERSAL,
          description: input.description,
          bookingId: original.bookingId ?? undefined,
          paymentId: original.paymentId ?? undefined,
          organizerId: original.organizerId ?? undefined,
          reversesTransactionId: original.id,
          currency: "NGN",
          metadata: {
            ...(input.metadata ?? {}),
            reversalScope: input.reversalScope,
          },
          createdById: input.createdById,
          entries: reversalEntries,
        },
        tx
      );
    };

    if (txOverride) {
      return executeInTx(txOverride);
    }

    try {
      return await prisma.$transaction(executeInTx, {
        maxWait: 10000,
        timeout: 30000,
      });
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === "P2002"
      ) {
        const existing = await prisma.journalTransaction.findUnique({
          where: { idempotencyKey: input.idempotencyKey },
          include: { entries: true },
        });
        if (existing) {
          return { transaction: existing, duplicate: true as const };
        }
      }
      throw err;
    }
  }

  /**
   * Records verified Paystack processing-fee expense in integer kobo without ever driving
   * ASSET:PAYSTACK_UNSETTLED_RECEIVABLE artificially negative or touching organizer MEMORANDUM proceeds.
   */
  static async postPaystackFeeJournal(
    params: {
      idempotencyKey: string;
      paymentId?: string;
      bookingId?: string;
      organizerId?: string;
      platformCommissionKobo: bigint;
      paystackFeeKobo: bigint;
      excessStatus?: PaystackFeeExcessStatus;
      createdById?: string;
    },
    txOverride?: Prisma.TransactionClient
  ) {
    if (params.paystackFeeKobo <= 0n) {
      return null;
    }

    const executeInTx = async (tx: Prisma.TransactionClient) => {
      const accounts = await this.ensureSystemAccounts(tx);
      const feeExpenseAcct =
        accounts[SYSTEM_LEDGER_ACCOUNTS.PAYSTACK_PROCESSING_FEE_EXPENSE.code];
      const unsettledAcct =
        accounts[SYSTEM_LEDGER_ACCOUNTS.PAYSTACK_UNSETTLED_RECEIVABLE.code];
      const settledCashAcct =
        accounts[SYSTEM_LEDGER_ACCOUNTS.PAYSTACK_SETTLED_CASH.code];
      const feePayableAcct =
        accounts[SYSTEM_LEDGER_ACCOUNTS.PAYSTACK_FEE_PAYABLE.code];
      const feePendingReconAcct =
        accounts[
          SYSTEM_LEDGER_ACCOUNTS.PAYSTACK_FEE_PENDING_RECONCILIATION.code
        ];

      if (params.paystackFeeKobo <= params.platformCommissionKobo) {
        return this.postJournalTransaction(
          {
            idempotencyKey: params.idempotencyKey,
            transactionType: JournalTransactionType.PAYSTACK_FEE,
            bookingId: params.bookingId,
            paymentId: params.paymentId,
            organizerId: params.organizerId,
            description: `Verified Paystack processing fee for payment ${params.paymentId}`,
            createdById: params.createdById,
            entries: [
              {
                ledgerAccountId: feeExpenseAcct.id,
                direction: JournalDirection.DEBIT,
                amountKobo: params.paystackFeeKobo,
              },
              {
                ledgerAccountId: unsettledAcct.id,
                direction: JournalDirection.CREDIT,
                amountKobo: params.paystackFeeKobo,
              },
            ],
          },
          tx
        );
      }

      // Edge case: verified Paystack processing fee exceeds platform commission
      const excessKobo =
        params.paystackFeeKobo - params.platformCommissionKobo;
      const status: PaystackFeeExcessStatus =
        params.excessStatus ?? "unknown_status";

      const excessAccount =
        status === "already_deducted"
          ? settledCashAcct
          : status === "not_yet_deducted"
          ? feePayableAcct
          : feePendingReconAcct;

      const entries: JournalEntryLineInput[] = [
        {
          ledgerAccountId: feeExpenseAcct.id,
          direction: JournalDirection.DEBIT,
          amountKobo: params.paystackFeeKobo,
        },
      ];

      if (params.platformCommissionKobo > 0n) {
        entries.push({
          ledgerAccountId: unsettledAcct.id,
          direction: JournalDirection.CREDIT,
          amountKobo: params.platformCommissionKobo,
        });
      }

      entries.push({
        ledgerAccountId: excessAccount.id,
        direction: JournalDirection.CREDIT,
        amountKobo: excessKobo,
      });

      return this.postJournalTransaction(
        {
          idempotencyKey: params.idempotencyKey,
          transactionType: JournalTransactionType.PAYSTACK_FEE,
          bookingId: params.bookingId,
          paymentId: params.paymentId,
          organizerId: params.organizerId,
          description: `Verified Paystack processing fee (excess status: ${status}) for payment ${params.paymentId}`,
          metadata: {
            excessFeeKobo: excessKobo.toString(),
            excessStatus: status,
          },
          createdById: params.createdById,
          entries,
        },
        tx
      );
    };

    if (txOverride) {
      return executeInTx(txOverride);
    }
    return prisma.$transaction(executeInTx, { maxWait: 10000, timeout: 30000 });
  }
}
