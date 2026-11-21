/**
 * Phase 6B — Refund Retirement Verification Test
 * Per client-approved business requirements, JMBTickets does not offer refunds.
 * Verifies that all refund service methods reject with REFUNDS_NOT_SUPPORTED
 * and all legacy refund HTTP endpoints return HTTP 410 Gone.
 */

import { UserRole } from "@prisma/client";
import { RefundService } from "../src/lib/finance/refund-service";
import { POST as refundsPost } from "../src/app/api/refunds/route";
import { PATCH as adminRefundPatch } from "../src/app/api/admin/refunds/[id]/route";
import { POST as cancellationRefundsPost } from "../src/app/api/admin/events/[id]/cancellation-refunds/route";
import { POST as legacyAdminBookingRefundPost } from "../src/app/api/admin/bookings/[id]/refund/route";

let passed = 0;
let failed = 0;

function assert(condition: boolean, label: string) {
  if (condition) {
    passed++;
    console.log(`  PASS: ${label}`);
  } else {
    failed++;
    console.error(`  FAIL: ${label}`);
  }
}

async function expectRefundsNotSupported(fn: () => Promise<unknown>, label: string) {
  try {
    await fn();
    assert(false, `${label} (expected error, succeeded)`);
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code;
    assert(code === "REFUNDS_NOT_SUPPORTED", `${label} -> ${code}`);
  }
}

async function run() {
  console.log("=== Phase 6B: Refund Retirement Verification ===");

  await expectRefundsNotSupported(
    () =>
      RefundService.requestRefund(
        { id: "user-1", role: UserRole.CUSTOMER },
        { bookingId: "booking-1", reason: "Customer requested refund" }
      ),
    "RefundService.requestRefund permanently disabled"
  );

  await expectRefundsNotSupported(
    () =>
      RefundService.reviewRefund("admin-1", "refund-1", {
        decision: "APPROVED",
      }),
    "RefundService.reviewRefund permanently disabled"
  );

  await expectRefundsNotSupported(
    () => RefundService.executeApprovedRefund("refund-1", "admin-1"),
    "RefundService.executeApprovedRefund permanently disabled"
  );

  await expectRefundsNotSupported(
    () => RefundService.initiateEventCancellationRefunds("admin-1", "event-1"),
    "RefundService.initiateEventCancellationRefunds permanently disabled"
  );

  const r1 = await refundsPost();
  assert(r1.status === 410, "POST /api/refunds returns HTTP 410 Gone");

  const r2 = await adminRefundPatch();
  assert(r2.status === 410, "PATCH /api/admin/refunds/[id] returns HTTP 410 Gone");

  const r3 = await cancellationRefundsPost();
  assert(
    r3.status === 410,
    "POST /api/admin/events/[id]/cancellation-refunds returns HTTP 410 Gone"
  );

  const r4 = await legacyAdminBookingRefundPost();
  assert(
    r4.status === 410,
    "POST /api/admin/bookings/[id]/refund returns HTTP 410 Gone"
  );

  console.log(`\nResults: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

run().catch((err) => {
  console.error("Test suite error:", err);
  process.exit(1);
});
