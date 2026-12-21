import assert from "node:assert/strict";
import {
  computeTicketTierEarlyBirdPricing,
  normalizeEarlyBirdDiscountConfig,
  resolveEffectiveTicketEarlyBirdDiscount,
  validateEarlyBirdDiscountForPrice,
} from "../src/lib/events/early-bird-pricing";
import {
  createEventSchema,
  ticketTypeInputSchema,
  updateEventSchema,
} from "../src/lib/validations/event.schema";

async function runTests() {
  console.log("Running per-ticket Early Bird discount unit tests...");

  const now = new Date("2026-12-22T12:00:00Z");
  const fridayEnd = "2026-12-25T23:59:00+01:00";
  const sundayEnd = "2026-12-27T23:59:00+01:00";
  const pastEnd = "2026-12-20T00:00:00+01:00";

  // 1. Legacy / event-wide mode applies to all paid tiers
  {
    const ctx = {
      earlyBirdScope: "all" as const,
      earlyBirdDiscount: {
        enabled: true,
        discountType: "fixed" as const,
        amount: 5000,
        endsAt: fridayEnd,
      },
      ticketTypeDiscounts: {},
    };

    const regular = computeTicketTierEarlyBirdPricing(10000, ctx, "tier-reg", now);
    assert.equal(regular.hasEarlyBirdDiscount, true);
    assert.equal(regular.effectivePriceNgn, 5000);
    assert.equal(regular.originalPriceNgn, 10000);

    const vip = computeTicketTierEarlyBirdPricing(50000, ctx, "tier-vip", now);
    assert.equal(vip.hasEarlyBirdDiscount, true);
    assert.equal(vip.effectivePriceNgn, 45000);

    // Cheaper tier dropping below ₦200 is safely skipped
    const cheap = computeTicketTierEarlyBirdPricing(3000, ctx, "tier-cheap", now);
    assert.equal(cheap.hasEarlyBirdDiscount, false);
    assert.equal(cheap.effectivePriceNgn, 3000);

    // Free ticket untouched
    const free = computeTicketTierEarlyBirdPricing(0, ctx, "tier-free", now);
    assert.equal(free.hasEarlyBirdDiscount, false);
    assert.equal(free.effectivePriceNgn, 0);
  }

  // 2. Event-wide mode with per-ticket custom override & explicit opt-out
  {
    const ctx = {
      earlyBirdScope: "all" as const,
      earlyBirdDiscount: {
        enabled: true,
        discountType: "fixed" as const,
        amount: 5000,
        endsAt: fridayEnd,
      },
      ticketTypeDiscounts: {
        "tier-vip": {
          enabled: true,
          discountType: "percentage" as const,
          amount: 20,
          endsAt: sundayEnd,
        },
        "tier-table": {
          enabled: false,
          discountType: "fixed" as const,
          amount: 0,
          endsAt: "",
        },
      },
    };

    // Regular inherits event-wide
    const reg = computeTicketTierEarlyBirdPricing(10000, ctx, "tier-reg", now);
    assert.equal(reg.hasEarlyBirdDiscount, true);
    assert.equal(reg.effectivePriceNgn, 5000);

    // VIP uses its custom 20% discount
    const vip = computeTicketTierEarlyBirdPricing(50000, ctx, "tier-vip", now);
    assert.equal(vip.hasEarlyBirdDiscount, true);
    assert.equal(vip.effectivePriceNgn, 40000);
    assert.equal(vip.discountEndsAt, new Date(sundayEnd).toISOString());

    // Table explicitly opted out -> full price
    const table = computeTicketTierEarlyBirdPricing(200000, ctx, "tier-table", now);
    assert.equal(table.hasEarlyBirdDiscount, false);
    assert.equal(table.effectivePriceNgn, 200000);
  }

  // 3. Per-ticket mode ("per_ticket") isolates each tier and ignores event-wide discount
  {
    const ctx = {
      earlyBirdScope: "per_ticket" as const,
      earlyBirdDiscount: {
        enabled: true,
        discountType: "fixed" as const,
        amount: 5000,
        endsAt: fridayEnd,
      },
      ticketTypeDiscounts: {
        "tier-reg": {
          enabled: true,
          discountType: "fixed" as const,
          amount: 2000,
          endsAt: fridayEnd,
        },
        "tier-vip": {
          enabled: true,
          discountType: "percentage" as const,
          amount: 10,
          endsAt: sundayEnd,
        },
      },
    };

    const reg = computeTicketTierEarlyBirdPricing(10000, ctx, "tier-reg", now);
    assert.equal(reg.hasEarlyBirdDiscount, true);
    assert.equal(reg.effectivePriceNgn, 8000);

    const vip = computeTicketTierEarlyBirdPricing(50000, ctx, "tier-vip", now);
    assert.equal(vip.hasEarlyBirdDiscount, true);
    assert.equal(vip.effectivePriceNgn, 45000);

    // Unconfigured Table tier gets NO discount even though legacy event-wide field was enabled
    const table = computeTicketTierEarlyBirdPricing(200000, ctx, "tier-table", now);
    assert.equal(table.hasEarlyBirdDiscount, false);
    assert.equal(table.effectivePriceNgn, 200000);
    assert.equal(resolveEffectiveTicketEarlyBirdDiscount(ctx, "tier-table"), null);

    // 4. Independent deadlines: after Friday ends, Regular expires while VIP stays active
    const saturday = new Date("2026-12-26T12:00:00Z");
    const regAfterFriday = computeTicketTierEarlyBirdPricing(
      10000,
      ctx,
      "tier-reg",
      saturday
    );
    assert.equal(regAfterFriday.hasEarlyBirdDiscount, false);
    assert.equal(regAfterFriday.effectivePriceNgn, 10000);

    const vipOnSaturday = computeTicketTierEarlyBirdPricing(
      50000,
      ctx,
      "tier-vip",
      saturday
    );
    assert.equal(vipOnSaturday.hasEarlyBirdDiscount, true);
    assert.equal(vipOnSaturday.effectivePriceNgn, 45000);
  }

  // 5. Expired discount returns base price
  {
    const ctx = {
      earlyBirdScope: "per_ticket" as const,
      ticketTypeDiscounts: {
        "tier-reg": {
          enabled: true,
          discountType: "fixed" as const,
          amount: 2000,
          endsAt: pastEnd,
        },
      },
    };
    const res = computeTicketTierEarlyBirdPricing(10000, ctx, "tier-reg", now);
    assert.equal(res.hasEarlyBirdDiscount, false);
    assert.equal(res.effectivePriceNgn, 10000);
  }

  // 6. Validation rules
  {
    assert.ok(
      validateEarlyBirdDiscountForPrice(
        0,
        { enabled: true, discountType: "fixed", amount: 500, endsAt: fridayEnd },
        "Free"
      )
    );
    assert.ok(
      validateEarlyBirdDiscountForPrice(
        1000,
        { enabled: true, discountType: "fixed", amount: 900, endsAt: fridayEnd },
        "Regular"
      )
    );
    assert.ok(
      validateEarlyBirdDiscountForPrice(
        5000,
        { enabled: true, discountType: "percentage", amount: 100, endsAt: fridayEnd },
        "Regular"
      )
    );
    assert.equal(
      validateEarlyBirdDiscountForPrice(
        10000,
        { enabled: true, discountType: "fixed", amount: 2000, endsAt: fridayEnd },
        "Regular"
      ),
      null
    );
    assert.equal(
      validateEarlyBirdDiscountForPrice(
        10000,
        { enabled: false, discountType: "fixed", amount: 0, endsAt: "" },
        "Regular"
      ),
      null
    );
  }

  // 7. Normalization rejects >= 100% discounts
  {
    const badPct = normalizeEarlyBirdDiscountConfig({
      enabled: true,
      discountType: "percentage",
      amount: 100,
      endsAt: fridayEnd,
    });
    assert.equal(badPct, null);
  }

  // 8. Zod schemas accept per-ticket fields strictly
  {
    const parsedTicket = ticketTypeInputSchema.parse({
      name: "VIP",
      price: 50000,
      currency: "NGN",
      totalCapacity: 50,
      earlyBirdDiscount: {
        enabled: true,
        discountType: "percentage",
        amount: 10,
        endsAt: new Date(sundayEnd).toISOString(),
      },
    });
    assert.equal(parsedTicket.earlyBirdDiscount?.amount, 10);

    const parsedCreate = createEventSchema.parse({
      title: "Lagos Concert 2026",
      startsAt: "2026-12-28T18:00:00.000Z",
      endsAt: "2026-12-28T23:00:00.000Z",
      earlyBirdScope: "per_ticket",
      earlyBirdDiscount: { enabled: false, discountType: "fixed", amount: 0, endsAt: "" },
      ticketTypes: [
        {
          name: "Regular",
          price: 10000,
          totalCapacity: 100,
          earlyBirdDiscount: {
            enabled: true,
            discountType: "fixed",
            amount: 2000,
            endsAt: new Date(fridayEnd).toISOString(),
          },
        },
        {
          name: "VVIP Table",
          price: 200000,
          totalCapacity: 10,
        },
      ],
    });
    assert.equal(parsedCreate.earlyBirdScope, "per_ticket");
    assert.equal(parsedCreate.ticketTypes?.[0]?.earlyBirdDiscount?.enabled, true);
    assert.equal(parsedCreate.ticketTypes?.[1]?.earlyBirdDiscount, undefined);

    const parsedUpdate = updateEventSchema.parse({
      earlyBirdScope: "per_ticket",
      ticketTypeDiscounts: {
        "tier-1": {
          enabled: true,
          discountType: "fixed",
          amount: 2000,
          endsAt: new Date(fridayEnd).toISOString(),
        },
      },
    });
    assert.equal(parsedUpdate.earlyBirdScope, "per_ticket");
    assert.equal(parsedUpdate.ticketTypeDiscounts?.["tier-1"]?.amount, 2000);
  }

  console.log("✅ All per-ticket Early Bird discount unit tests passed!");
}

runTests().catch((err) => {
  console.error("❌ Test failed:", err);
  process.exit(1);
});
