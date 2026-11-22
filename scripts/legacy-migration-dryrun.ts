/**
 * ==============================================================================
 * JMBTickets — Legacy Migration Dry-Run & Reconciliation Tool
 * ==============================================================================
 *
 * SAFETY INVARIANTS:
 * 1. STRICTLY READ-ONLY: This script DOES NOT connect to or write to any database.
 * 2. Parses the raw MySQL SQL dump file (e.g. legacy_prod_dump.sql).
 * 3. Profiles production entity counts, validates relationships, identifies
 *    payment inconsistencies, email/role collisions, and computes financial totals.
 * 4. Flags records requiring manual review before any live migration can proceed.
 *
 * USAGE:
 *   npx tsx scripts/legacy-migration-dryrun.ts [--file <path-to-sql-dump>]
 * ==============================================================================
 */

import fs from "fs";
import path from "path";
import readline from "readline";

interface TableRow {
  [column: string]: string | number | null;
}

interface DryRunStats {
  tableCounts: Record<string, number>;
  admins: TableRow[];
  organizers: TableRow[];
  organizerInfos: TableRow[];
  customers: TableRow[];
  events: TableRow[];
  eventContents: TableRow[];
  tickets: TableRow[];
  bookings: TableRow[];
  transactions: TableRow[];
  withdraws: TableRow[];
}

export class LegacyMigrationDryRunner {
  private filePath: string;
  private stats: DryRunStats = {
    tableCounts: {},
    admins: [],
    organizers: [],
    organizerInfos: [],
    customers: [],
    events: [],
    eventContents: [],
    tickets: [],
    bookings: [],
    transactions: [],
    withdraws: [],
  };

  constructor(filePath: string) {
    this.filePath = filePath;
  }

  /**
   * Resilient line-by-line SQL parser that extracts INSERT statements
   * into structured key-value rows.
   */
  async parseDump(): Promise<void> {
    if (!fs.existsSync(this.filePath)) {
      throw new Error(`Dump file not found at path: ${this.filePath}`);
    }

    const fileStream = fs.createReadStream(this.filePath, { encoding: "utf8" });
    const rl = readline.createInterface({
      input: fileStream,
      crlfDelay: Infinity,
    });

    let currentTable = "";
    let currentColumns: string[] = [];
    let sqlBuffer = "";

    const insertRegex = /^INSERT\s+INTO\s+[`"']?([A-Za-z0-9_]+)[`"']?\s*\(([^)]+)\)\s+VALUES\s*/i;

    for await (const line of rl) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("--") || trimmed.startsWith("/*")) {
        continue;
      }

      if (trimmed.toUpperCase().startsWith("INSERT INTO")) {
        const match = trimmed.match(insertRegex);
        if (match) {
          currentTable = match[1].toLowerCase();
          currentColumns = match[2]
            .split(",")
            .map((c) => c.trim().replace(/[`"']/g, ""));
          sqlBuffer = trimmed.substring(match[0].length);
        } else {
          sqlBuffer += " " + trimmed;
        }
      } else if (sqlBuffer) {
        sqlBuffer += " " + trimmed;
      }

      if (sqlBuffer.endsWith(";")) {
        this.processInsertValues(currentTable, currentColumns, sqlBuffer.slice(0, -1));
        sqlBuffer = "";
      }
    }
  }

  private processInsertValues(table: string, columns: string[], valuesClause: string): void {
    this.stats.tableCounts[table] = (this.stats.tableCounts[table] || 0);

    // Simple tuple value extractor matching `(...)` groups
    const rows = this.extractTuples(valuesClause);
    for (const rowVals of rows) {
      this.stats.tableCounts[table]++;
      const rowObj: TableRow = {};
      for (let i = 0; i < columns.length; i++) {
        rowObj[columns[i]] = i < rowVals.length ? rowVals[i] : null;
      }

      switch (table) {
        case "admins":
          this.stats.admins.push(rowObj);
          break;
        case "organizers":
          this.stats.organizers.push(rowObj);
          break;
        case "organizer_infos":
          this.stats.organizerInfos.push(rowObj);
          break;
        case "customers":
          this.stats.customers.push(rowObj);
          break;
        case "events":
          this.stats.events.push(rowObj);
          break;
        case "event_contents":
          this.stats.eventContents.push(rowObj);
          break;
        case "tickets":
          this.stats.tickets.push(rowObj);
          break;
        case "bookings":
          this.stats.bookings.push(rowObj);
          break;
        case "transactions":
          this.stats.transactions.push(rowObj);
          break;
        case "withdraws":
          this.stats.withdraws.push(rowObj);
          break;
      }
    }
  }

  private extractTuples(clause: string): (string | number | null)[][] {
    const tuples: (string | number | null)[][] = [];
    let insideStr = false;
    let strChar = "";
    let escapeNext = false;
    let currentVal = "";
    let currentTuple: (string | number | null)[] = [];
    let insideTuple = false;

    for (let i = 0; i < clause.length; i++) {
      const ch = clause[i];

      if (escapeNext) {
        currentVal += ch;
        escapeNext = false;
        continue;
      }

      if (ch === "\\") {
        escapeNext = true;
        continue;
      }

      if (insideStr) {
        if (ch === strChar) {
          insideStr = false;
        } else {
          currentVal += ch;
        }
        continue;
      }

      if (ch === "'" || ch === '"') {
        insideStr = true;
        strChar = ch;
        continue;
      }

      if (ch === "(" && !insideTuple) {
        insideTuple = true;
        currentTuple = [];
        currentVal = "";
        continue;
      }

      if (ch === ")" && insideTuple) {
        insideTuple = false;
        currentTuple.push(this.formatSqlVal(currentVal));
        tuples.push(currentTuple);
        currentVal = "";
        continue;
      }

      if (ch === "," && insideTuple) {
        currentTuple.push(this.formatSqlVal(currentVal));
        currentVal = "";
        continue;
      }

      if (insideTuple) {
        currentVal += ch;
      }
    }

    return tuples;
  }

  private formatSqlVal(raw: string): string | number | null {
    const trimmed = raw.trim();
    if (trimmed.toUpperCase() === "NULL" || trimmed === "") {
      return null;
    }
    const num = Number(trimmed);
    if (!isNaN(num) && !trimmed.startsWith("0x")) {
      return num;
    }
    return trimmed;
  }

  /**
   * Performs deep analysis of legacy data and prints comprehensive dry-run report.
   */
  analyzeAndReport(): {
    success: boolean;
    issuesFound: number;
    summary: Record<string, unknown>;
  } {
    console.log("\n=================================================================");
    console.log("  JMBTickets — Legacy MySQL Data Migration Dry-Run Audit");
    console.log("=================================================================\n");
    console.log(`Source File: ${this.filePath}`);

    let issuesCount = 0;

    // 1. Entity Counts
    console.log("\n--- [1] Production Entity Counts ---");
    console.log(`Admins:             ${this.stats.admins.length}`);
    console.log(`Organizers:         ${this.stats.organizers.length}`);
    console.log(`Customers:          ${this.stats.customers.length}`);
    console.log(`Events:             ${this.stats.events.length}`);
    console.log(`Ticket Tiers:       ${this.stats.tickets.length}`);
    console.log(`Bookings:           ${this.stats.bookings.length}`);
    console.log(`Transactions:       ${this.stats.transactions.length}`);
    console.log(`Withdraws/Payouts:  ${this.stats.withdraws.length}`);

    // 2. Email & Role Collision Analysis
    console.log("\n--- [2] Email & Role Collision Analysis ---");
    const adminEmails = new Set(
      this.stats.admins.map((a) => String(a.email || "").trim().toLowerCase()).filter(Boolean)
    );
    const orgEmails = new Set(
      this.stats.organizers.map((o) => String(o.email || "").trim().toLowerCase()).filter(Boolean)
    );
    const custEmails = new Set(
      this.stats.customers.map((c) => String(c.email || "").trim().toLowerCase()).filter(Boolean)
    );

    const adminOrgOverlap: string[] = [];
    for (const email of adminEmails) {
      if (orgEmails.has(email)) adminOrgOverlap.push(email);
    }

    const orgCustOverlap: string[] = [];
    for (const email of orgEmails) {
      if (custEmails.has(email)) orgCustOverlap.push(email);
    }

    console.log(`Admin <-> Organizer Overlaps: ${adminOrgOverlap.length}`);
    if (adminOrgOverlap.length > 0) {
      issuesCount += adminOrgOverlap.length;
      console.warn(`  ⚠️ Manual Review Required for Admin-Org email overlap:`, adminOrgOverlap);
    }

    console.log(`Organizer <-> Customer Overlaps: ${orgCustOverlap.length}`);
    if (orgCustOverlap.length > 0) {
      console.log(`  ℹ️ Multi-role users detected (Organizer + Customer). Target schema supports separate profiles.`);
    }

    // 3. Payment Verification & Reconciliation
    console.log("\n--- [3] Payment Status & Transaction Reconciliation ---");
    let completedBookings = 0;
    let pendingBookings = 0;
    let failedBookings = 0;
    let completedGrossKobo = 0;
    let completedWithoutTx = 0;
    const completedWithoutTxRefs: string[] = [];

    const txByBookingId = new Map<string, TableRow>();
    const txByReference = new Map<string, TableRow>();
    const duplicateTxRefs: string[] = [];

    for (const tx of this.stats.transactions) {
      const bookingId = String(tx.booking_id || "");
      const txnId = String(tx.transaction_id || tx.txn_id || tx.trans_id || "").trim();
      if (bookingId) txByBookingId.set(bookingId, tx);
      if (txnId) {
        if (txByReference.has(txnId)) {
          duplicateTxRefs.push(txnId);
        } else {
          txByReference.set(txnId, tx);
        }
      }
    }

    for (const b of this.stats.bookings) {
      const status = String(b.payment_status || b.status || "").toLowerCase();
      const amount = Number(b.price || b.amount || b.total_price || 0);
      const bId = String(b.id || "");
      const bRef = String(b.booking_id || b.booking_reference || b.id || "");

      if (status === "completed" || status === "success" || status === "1") {
        completedBookings++;
        completedGrossKobo += Math.round(amount * 100);

        if (!txByBookingId.has(bId) && !txByReference.has(bRef)) {
          completedWithoutTx++;
          if (completedWithoutTxRefs.length < 10) completedWithoutTxRefs.push(bRef);
        }
      } else if (status === "pending" || status === "0") {
        pendingBookings++;
      } else {
        failedBookings++;
      }
    }

    console.log(`Completed Bookings:   ${completedBookings} (Gross: NGN ${(completedGrossKobo / 100).toLocaleString()})`);
    console.log(`Pending Bookings:     ${pendingBookings}`);
    console.log(`Failed/Other Bookings:${failedBookings}`);
    console.log(`Duplicate Tx Refs:    ${duplicateTxRefs.length}`);
    if (duplicateTxRefs.length > 0) {
      issuesCount += duplicateTxRefs.length;
      console.warn(`  ⚠️ Duplicate Payment References Found:`, duplicateTxRefs.slice(0, 5));
    }

    console.log(`Completed Bookings without Tx Record: ${completedWithoutTx}`);
    if (completedWithoutTx > 0) {
      issuesCount += completedWithoutTx;
      console.warn(`  ⚠️ Unverified Completed Bookings (requires manual reconciliation):`, completedWithoutTxRefs);
    }

    // 4. Ticket Scans & QR Compatibility Audit
    console.log("\n--- [4] Ticket Quantities & QR Integrity ---");
    let totalTicketsCount = 0;
    let missingEventTickets = 0;
    const eventIds = new Set(this.stats.events.map((e) => String(e.id)));

    for (const t of this.stats.tickets) {
      totalTicketsCount++;
      const eId = String(t.event_id || "");
      if (!eventIds.has(eId)) missingEventTickets++;
    }

    console.log(`Total Ticket Tiers:        ${totalTicketsCount}`);
    console.log(`Ticket Tiers Missing Event: ${missingEventTickets}`);
    if (missingEventTickets > 0) {
      issuesCount += missingEventTickets;
      console.warn(`  ⚠️ Tickets referencing non-existent events: ${missingEventTickets}`);
    }

    // 5. Organizer Bank Accounts & Subaccounts
    console.log("\n--- [5] Organizer Bank Details ---");
    let orgsWithBankDetails = 0;
    let orgsWithSubaccount = 0;
    for (const o of this.stats.organizers) {
      if (o.bank_account || o.account_number) orgsWithBankDetails++;
      if (o.paystack_subaccount_code || o.subaccount_code) orgsWithSubaccount++;
    }
    console.log(`Organizers with bank details:      ${orgsWithBankDetails}`);
    console.log(`Organizers with subaccount codes:  ${orgsWithSubaccount}`);
    console.log(`  ℹ️ Safety Rule: Migrated bank accounts must NOT be marked isVerified=true automatically; fresh Paystack recipient verification will be required.`);

    // 6. Overall Verdict
    console.log("\n=================================================================");
    console.log(`  DRY-RUN RESULT: ${issuesCount === 0 ? "CLEAN" : "FLAGGED FOR REVIEW"}`);
    console.log(`  Total Anomaly Flags: ${issuesCount}`);
    console.log("=================================================================\n");

    return {
      success: issuesCount === 0,
      issuesFound: issuesCount,
      summary: {
        totalAdmins: this.stats.admins.length,
        totalOrganizers: this.stats.organizers.length,
        totalCustomers: this.stats.customers.length,
        totalEvents: this.stats.events.length,
        totalBookings: this.stats.bookings.length,
        completedBookings,
        pendingBookings,
        completedGrossNgn: completedGrossKobo / 100,
        completedWithoutTx,
        duplicateTxRefsCount: duplicateTxRefs.length,
      },
    };
  }
}

// CLI Execution entrypoint
if (require.main === module) {
  const args = process.argv.slice(2);
  let dumpFile = "./legacy_prod_dump.sql";
  const fileIdx = args.indexOf("--file");
  if (fileIdx !== -1 && args[fileIdx + 1]) {
    dumpFile = args[fileIdx + 1];
  }

  const resolvedPath = path.resolve(process.cwd(), dumpFile);

  if (!fs.existsSync(resolvedPath)) {
    console.log("=================================================================");
    console.log("  JMBTickets — Legacy Migration Dry-Run Tool");
    console.log("=================================================================");
    console.log(`File not found at: ${resolvedPath}`);
    console.log("\nUsage:");
    console.log("  npx tsx scripts/legacy-migration-dryrun.ts --file <path-to-legacy_prod_dump.sql>");
    console.log("\nPlease follow the export instructions in Phase 5 to place legacy_prod_dump.sql in the project root.");
    process.exit(0);
  }

  const runner = new LegacyMigrationDryRunner(resolvedPath);
  runner
    .parseDump()
    .then(() => {
      runner.analyzeAndReport();
    })
    .catch((err) => {
      console.error("Dry run execution error:", err);
      process.exit(1);
    });
}
