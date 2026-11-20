-- CreateEnum
CREATE TYPE "FeePayer" AS ENUM ('CUSTOMER_PAYS', 'ORGANIZER_PAYS');

-- CreateEnum
CREATE TYPE "LedgerAccountType" AS ENUM ('ASSET', 'LIABILITY', 'REVENUE', 'EXPENSE', 'MEMORANDUM');

-- CreateEnum
CREATE TYPE "JournalDirection" AS ENUM ('DEBIT', 'CREDIT');

-- CreateEnum
CREATE TYPE "JournalTransactionType" AS ENUM ('BOOKING_PAYMENT', 'PAYSTACK_FEE', 'SUBACCOUNT_PASS_THROUGH', 'REFUND', 'REVERSAL', 'MANUAL_ADJUSTMENT');

-- AlterTable
ALTER TABLE "Booking" ADD COLUMN     "commissionFlatFeeKobo" BIGINT,
ADD COLUMN     "commissionRateBps" INTEGER,
ADD COLUMN     "customerTotalKobo" BIGINT,
ADD COLUMN     "feePayer" "FeePayer",
ADD COLUMN     "organizerProceedsKobo" BIGINT,
ADD COLUMN     "platformFeeKobo" BIGINT,
ADD COLUMN     "ticketSubtotalKobo" BIGINT;

-- AlterTable
ALTER TABLE "BookingItem" ADD COLUMN     "commissionFlatFeeKobo" BIGINT,
ADD COLUMN     "commissionRateBps" INTEGER,
ADD COLUMN     "feePayer" "FeePayer",
ADD COLUMN     "organizerProceedsKobo" BIGINT,
ADD COLUMN     "platformFeeKobo" BIGINT,
ADD COLUMN     "subtotalKobo" BIGINT,
ADD COLUMN     "unitPriceKobo" BIGINT;

-- AlterTable
ALTER TABLE "Event" ADD COLUMN     "feePayer" "FeePayer" NOT NULL DEFAULT 'CUSTOMER_PAYS';

-- AlterTable
ALTER TABLE "IndividualTicket" ADD COLUMN     "faceValueKobo" BIGINT,
ADD COLUMN     "organizerProceedsKobo" BIGINT,
ADD COLUMN     "platformFeeKobo" BIGINT;

-- AlterTable
ALTER TABLE "Payment" ADD COLUMN     "amountKobo" BIGINT,
ADD COLUMN     "commissionFlatFeeKobo" BIGINT,
ADD COLUMN     "commissionRateBps" INTEGER,
ADD COLUMN     "feePayer" "FeePayer",
ADD COLUMN     "organizerProceedsKobo" BIGINT,
ADD COLUMN     "paystackBearer" TEXT,
ADD COLUMN     "paystackFeeKobo" BIGINT,
ADD COLUMN     "platformCommissionKobo" BIGINT,
ADD COLUMN     "routingMode" TEXT;

-- CreateTable
CREATE TABLE "PlatformSetting" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "description" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PlatformSetting_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LedgerAccount" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "accountType" "LedgerAccountType" NOT NULL,
    "organizerId" TEXT,
    "currency" TEXT NOT NULL DEFAULT 'NGN',
    "balanceKobo" BIGINT NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LedgerAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JournalTransaction" (
    "id" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "transactionType" "JournalTransactionType" NOT NULL,
    "bookingId" TEXT,
    "paymentId" TEXT,
    "organizerId" TEXT,
    "reversesTransactionId" TEXT,
    "currency" TEXT NOT NULL DEFAULT 'NGN',
    "description" TEXT NOT NULL,
    "metadata" JSONB,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "JournalTransaction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JournalEntry" (
    "id" TEXT NOT NULL,
    "journalTransactionId" TEXT NOT NULL,
    "ledgerAccountId" TEXT NOT NULL,
    "direction" "JournalDirection" NOT NULL,
    "amountKobo" BIGINT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "JournalEntry_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PlatformSetting_key_key" ON "PlatformSetting"("key");

-- CreateIndex
CREATE UNIQUE INDEX "LedgerAccount_code_key" ON "LedgerAccount"("code");

-- CreateIndex
CREATE INDEX "LedgerAccount_accountType_idx" ON "LedgerAccount"("accountType");

-- CreateIndex
CREATE INDEX "LedgerAccount_organizerId_idx" ON "LedgerAccount"("organizerId");

-- CreateIndex
CREATE UNIQUE INDEX "JournalTransaction_idempotencyKey_key" ON "JournalTransaction"("idempotencyKey");

-- CreateIndex
CREATE INDEX "JournalTransaction_transactionType_idx" ON "JournalTransaction"("transactionType");

-- CreateIndex
CREATE INDEX "JournalTransaction_bookingId_idx" ON "JournalTransaction"("bookingId");

-- CreateIndex
CREATE INDEX "JournalTransaction_paymentId_idx" ON "JournalTransaction"("paymentId");

-- CreateIndex
CREATE INDEX "JournalTransaction_organizerId_idx" ON "JournalTransaction"("organizerId");

-- CreateIndex
CREATE INDEX "JournalTransaction_reversesTransactionId_idx" ON "JournalTransaction"("reversesTransactionId");

-- CreateIndex
CREATE INDEX "JournalTransaction_createdAt_idx" ON "JournalTransaction"("createdAt");

-- CreateIndex
CREATE INDEX "JournalEntry_journalTransactionId_idx" ON "JournalEntry"("journalTransactionId");

-- CreateIndex
CREATE INDEX "JournalEntry_ledgerAccountId_idx" ON "JournalEntry"("ledgerAccountId");

-- AddForeignKey
ALTER TABLE "PlatformSetting" ADD CONSTRAINT "PlatformSetting_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LedgerAccount" ADD CONSTRAINT "LedgerAccount_organizerId_fkey" FOREIGN KEY ("organizerId") REFERENCES "OrganizerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JournalTransaction" ADD CONSTRAINT "JournalTransaction_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JournalTransaction" ADD CONSTRAINT "JournalTransaction_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JournalTransaction" ADD CONSTRAINT "JournalTransaction_organizerId_fkey" FOREIGN KEY ("organizerId") REFERENCES "OrganizerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JournalTransaction" ADD CONSTRAINT "JournalTransaction_reversesTransactionId_fkey" FOREIGN KEY ("reversesTransactionId") REFERENCES "JournalTransaction"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JournalEntry" ADD CONSTRAINT "JournalEntry_journalTransactionId_fkey" FOREIGN KEY ("journalTransactionId") REFERENCES "JournalTransaction"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JournalEntry" ADD CONSTRAINT "JournalEntry_ledgerAccountId_fkey" FOREIGN KEY ("ledgerAccountId") REFERENCES "LedgerAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ==============================================================================
-- Phase 6A Database-Level Double-Entry Ledger Integrity & Immutability
-- ==============================================================================

-- 1. Strictly positive journal entry amounts
ALTER TABLE "JournalEntry"
  ADD CONSTRAINT "JournalEntry_amountKobo_positive"
  CHECK ("amountKobo" > 0);

-- 2. Every REVERSAL transaction must reference an original transaction
ALTER TABLE "JournalTransaction"
  ADD CONSTRAINT "JournalTransaction_reversal_ref_required"
  CHECK ("transactionType" <> 'REVERSAL' OR "reversesTransactionId" IS NOT NULL);

-- 3. Prevent self-reversal
ALTER TABLE "JournalTransaction"
  ADD CONSTRAINT "JournalTransaction_no_self_reversal"
  CHECK ("reversesTransactionId" IS NULL OR "reversesTransactionId" <> "id");

-- 4. Prevent duplicate FULL reversals of the same original transaction
CREATE UNIQUE INDEX "JournalTransaction_unique_full_reversal"
  ON "JournalTransaction"("reversesTransactionId")
  WHERE "transactionType" = 'REVERSAL' AND ("metadata"->>'reversalScope') = 'FULL';

-- 5. Prevent chained reversals (a REVERSAL cannot reference another REVERSAL)
CREATE OR REPLACE FUNCTION fn_prevent_chained_journal_reversal()
RETURNS TRIGGER AS $$
DECLARE
  orig_type TEXT;
BEGIN
  IF NEW."transactionType"::TEXT = 'REVERSAL' THEN
    SELECT "transactionType"::TEXT INTO orig_type
    FROM "JournalTransaction"
    WHERE "id" = NEW."reversesTransactionId";

    IF orig_type IS NULL THEN
      RAISE EXCEPTION 'Original JournalTransaction % not found for reversal', NEW."reversesTransactionId";
    END IF;

    IF orig_type = 'REVERSAL' THEN
      RAISE EXCEPTION 'Chained reversals are forbidden: cannot reverse REVERSAL transaction %', NEW."reversesTransactionId";
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_prevent_chained_journal_reversal
  BEFORE INSERT ON "JournalTransaction"
  FOR EACH ROW
  EXECUTE FUNCTION fn_prevent_chained_journal_reversal();

-- 6. Immutability triggers: posted JournalTransaction and JournalEntry rows cannot be updated or deleted
CREATE OR REPLACE FUNCTION fn_reject_journal_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'Journal records are immutable; create a REVERSAL transaction instead';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_immutable_journal_transaction
  BEFORE UPDATE OR DELETE ON "JournalTransaction"
  FOR EACH ROW
  EXECUTE FUNCTION fn_reject_journal_mutation();

CREATE TRIGGER trg_immutable_journal_entry
  BEFORE UPDATE OR DELETE ON "JournalEntry"
  FOR EACH ROW
  EXECUTE FUNCTION fn_reject_journal_mutation();

-- 7. Deferred constraint trigger enforcing >= 2 entries and SUM(DEBIT) = SUM(CREDIT) at COMMIT
CREATE OR REPLACE FUNCTION fn_verify_journal_balance()
RETURNS TRIGGER AS $$
DECLARE
  target_tx_id TEXT;
  entry_count INTEGER;
  debit_sum BIGINT;
  credit_sum BIGINT;
BEGIN
  IF TG_TABLE_NAME = 'JournalTransaction' THEN
    target_tx_id := NEW."id";
  ELSE
    target_tx_id := COALESCE(NEW."journalTransactionId", OLD."journalTransactionId");
  END IF;

  SELECT
    COUNT(*),
    COALESCE(SUM(CASE WHEN "direction"::TEXT = 'DEBIT' THEN "amountKobo" ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN "direction"::TEXT = 'CREDIT' THEN "amountKobo" ELSE 0 END), 0)
  INTO entry_count, debit_sum, credit_sum
  FROM "JournalEntry"
  WHERE "journalTransactionId" = target_tx_id;

  IF entry_count < 2 THEN
    RAISE EXCEPTION 'JournalTransaction % must contain at least 2 JournalEntry rows (found %)', target_tx_id, entry_count;
  END IF;

  IF debit_sum <> credit_sum THEN
    RAISE EXCEPTION 'JournalTransaction % is unbalanced: debits (%) <> credits (%)', target_tx_id, debit_sum, credit_sum;
  END IF;

  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE CONSTRAINT TRIGGER trg_verify_journal_tx_balance
  AFTER INSERT ON "JournalTransaction"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW
  EXECUTE FUNCTION fn_verify_journal_balance();

CREATE CONSTRAINT TRIGGER trg_verify_journal_entry_balance
  AFTER INSERT OR UPDATE OR DELETE ON "JournalEntry"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW
  EXECUTE FUNCTION fn_verify_journal_balance();
