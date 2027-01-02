import test from "node:test";
import assert from "node:assert/strict";
import {
  MODULE_ENTITLEMENT_MATRIX,
  planIncludesModule,
  resolveModuleAccessState,
  verifyEntitlementMatrixCoversAllModules,
} from "../lib/billing/entitlements";
import {
  APPROVED_ROOM_SLABS,
  calculateMidCycleProration,
  calculateSubscriptionQuote,
  type CouponRule,
  mulBpsHalfUp,
  resolveRoomSlabKey,
  validateCouponForOrder,
} from "../lib/billing/pricing-engine";
import {
  getFallbackPublishedCatalogue,
  renderPrintableSaasInvoiceHtml,
} from "../lib/billing/service";

test("all 12 approved monthly INR prices match owner table exactly (in paise)", () => {
  const expected: Record<string, Record<string, bigint>> = {
    starter: {
      "1-10": BigInt(49900),
      "11-20": BigInt(74900),
      "21-50": BigInt(99900),
      "51-100": BigInt(179900),
    },
    professional: {
      "1-10": BigInt(119900),
      "11-20": BigInt(189900),
      "21-50": BigInt(299900),
      "51-100": BigInt(479900),
    },
    premium: {
      "1-10": BigInt(199900),
      "11-20": BigInt(319900),
      "21-50": BigInt(499900),
      "51-100": BigInt(799900),
    },
  };

  for (const [planId, slabs] of Object.entries(expected)) {
    const defs =
      APPROVED_ROOM_SLABS[planId as "starter" | "professional" | "premium"];
    assert.equal(defs.length, 4);
    for (const [slabKey, expectedMinor] of Object.entries(slabs)) {
      const found = defs.find((s) => s.slabKey === slabKey);
      assert.ok(found, `Missing ${planId}/${slabKey}`);
      assert.equal(found.monthlyPriceMinor, expectedMinor);
      assert.equal(found.currency, "INR");
    }
  }
});

test("room slab boundaries map 1..100 accurately and return null above 100", () => {
  assert.equal(resolveRoomSlabKey(0), null);
  assert.equal(resolveRoomSlabKey(-5), null);
  assert.equal(resolveRoomSlabKey(1), "1-10");
  assert.equal(resolveRoomSlabKey(10), "1-10");
  assert.equal(resolveRoomSlabKey(11), "11-20");
  assert.equal(resolveRoomSlabKey(20), "11-20");
  assert.equal(resolveRoomSlabKey(21), "21-50");
  assert.equal(resolveRoomSlabKey(50), "21-50");
  assert.equal(resolveRoomSlabKey(51), "51-100");
  assert.equal(resolveRoomSlabKey(100), "51-100");
  assert.equal(resolveRoomSlabKey(101), null);
  assert.equal(resolveRoomSlabKey(250), null);
});

test("entitlement matrix covers all 39 existing modules with zero gaps", () => {
  const check = verifyEntitlementMatrixCoversAllModules();
  assert.equal(check.totalModules, 39);
  assert.equal(check.mappedCount, 39);
  assert.deepEqual(check.missing, []);
  assert.equal(MODULE_ENTITLEMENT_MATRIX.length, 39);
});

test("plan hierarchy and module access states enforce entitlements properly", () => {
  assert.equal(planIncludesModule("starter", "pms-front-desk"), true);
  assert.equal(planIncludesModule("starter", "channel-manager"), false);
  assert.equal(planIncludesModule("professional", "channel-manager"), true);
  assert.equal(planIncludesModule("professional", "restaurant-pos"), false);
  assert.equal(planIncludesModule("premium", "restaurant-pos"), true);
  assert.equal(planIncludesModule("premium", "multi-property"), false);
  assert.equal(planIncludesModule("enterprise", "multi-property"), true);

  assert.equal(
    resolveModuleAccessState({ planId: "starter", moduleId: "restaurant-pos" }),
    "upgrade_required",
  );
  assert.equal(
    resolveModuleAccessState({
      planId: "starter",
      moduleId: "restaurant-pos",
      activeAddonCodes: ["restaurant-pos"],
    }),
    "included",
  );
  assert.equal(
    resolveModuleAccessState({
      planId: "starter",
      moduleId: "restaurant-pos",
      addonStatusByCode: { "restaurant-pos": "active" },
    }),
    "addon_available",
  );
  assert.equal(
    resolveModuleAccessState({
      planId: "professional",
      moduleId: "channel-manager",
    }),
    "provider_activation_required",
  );
});

test("quote engine computes integer minor units, add-ons, coupons, and 18% GST accurately", () => {
  const coupon: CouponRule = {
    code: "TEST10",
    discountType: "percentage",
    discountValue: BigInt(1000), // 10%
    applicablePlanIds: ["professional"],
    applicableSlabKeys: [],
    applicableAddonCodes: [],
    applicableBillingCycles: [],
    firstPurchaseOnly: false,
    renewalOnly: false,
    targetPropertyId: null,
    minPurchaseMinor: BigInt(0),
    maxDiscountMinor: BigInt(50000), // max ₹500 cap
    validFrom: null,
    validUntil: null,
    totalRedemptionLimit: 100,
    perCustomerLimit: 1,
    redeemedCount: 0,
    isActive: true,
  };

  const q = calculateSubscriptionQuote({
    planId: "professional",
    planName: "Professional",
    slabKey: "1-10",
    monthlyPriceMinor: BigInt(119900),
    billingCycle: "monthly",
    addons: [
      {
        code: "restaurant-pos",
        name: "Restaurant POS",
        chargeType: "recurring",
        unitPriceMinor: BigInt(50000),
        quantity: 1,
      },
      {
        code: "migration-onboarding",
        name: "Onboarding",
        chargeType: "one_time",
        unitPriceMinor: BigInt(100000),
        quantity: 1,
      },
    ],
    gstRateBps: 1800,
    coupon,
  });

  // 119900 + 50000 + 100000 = 269900 subtotal
  assert.equal(q.subtotalMinor, BigInt(269900));
  // 10% of 269900 = 26990 (< 50000 cap)
  assert.equal(q.couponDiscountMinor, BigInt(26990));
  // Taxable = 269900 - 26990 = 242910
  assert.equal(q.taxableMinor, BigInt(242910));
  // GST 18% = roundHalfUp(242910 * 1800 / 10000) = 43724
  assert.equal(q.taxMinor, mulBpsHalfUp(BigInt(242910), 1800));
  assert.equal(q.totalPayableMinor, BigInt(242910) + q.taxMinor);
});

test("coupon validator rejects expired, inactive, over-limit, and ineligible coupons", () => {
  const base: CouponRule = {
    code: "EXPIRED",
    discountType: "fixed_minor",
    discountValue: BigInt(20000),
    applicablePlanIds: [],
    applicableSlabKeys: [],
    applicableAddonCodes: [],
    applicableBillingCycles: [],
    firstPurchaseOnly: false,
    renewalOnly: false,
    targetPropertyId: null,
    minPurchaseMinor: BigInt(0),
    maxDiscountMinor: null,
    validFrom: new Date("2025-01-01"),
    validUntil: new Date("2025-12-31"),
    totalRedemptionLimit: 1,
    perCustomerLimit: 1,
    redeemedCount: 0,
    isActive: true,
  };
  const common = {
    planId: "starter",
    slabKey: "1-10",
    billingCycle: "monthly" as const,
    addonCodes: [],
    subtotalMinor: BigInt(49900),
    eligibleBaseMinor: BigInt(49900),
    now: new Date("2027-01-02"),
  };

  assert.equal(
    validateCouponForOrder({ ...common, coupon: base }).valid,
    false,
  );
  assert.equal(
    validateCouponForOrder({
      ...common,
      coupon: { ...base, validUntil: null, isActive: false },
    }).valid,
    false,
  );
  assert.equal(
    validateCouponForOrder({
      ...common,
      coupon: { ...base, validUntil: null, redeemedCount: 1 },
    }).valid,
    false,
  );
  assert.equal(
    validateCouponForOrder({
      ...common,
      customerRedemptions: 1,
      coupon: { ...base, validUntil: null },
    }).valid,
    false,
  );
  assert.equal(
    validateCouponForOrder({
      ...common,
      coupon: {
        ...base,
        validUntil: null,
        applicablePlanIds: ["premium"],
      },
    }).valid,
    false,
  );
  assert.equal(
    validateCouponForOrder({
      ...common,
      coupon: { ...base, validUntil: null },
    }).discountMinor,
    BigInt(20000),
  );
});

test("mid-cycle proration calculates exact integer credit and net adjustment", () => {
  const p = calculateMidCycleProration({
    oldPeriodAmountMinor: BigInt(100000),
    newPeriodAmountMinor: BigInt(200000),
    totalDaysInPeriod: 30,
    remainingDays: 15,
  });
  assert.equal(p.unusedOldCreditMinor, BigInt(50000));
  assert.equal(p.newRemainingChargeMinor, BigInt(100000));
  assert.equal(p.netAdjustmentMinor, BigInt(50000));
});

test("fallback catalogue has exactly 3 core plans + 1 Enterprise with no fixed slabs", () => {
  const cat = getFallbackPublishedCatalogue();
  const core = cat.plans.filter((p) => !p.isEnterprise);
  const ent = cat.plans.filter((p) => p.isEnterprise);
  assert.equal(core.length, 3);
  assert.equal(ent.length, 1);
  assert.equal(ent[0].slabs.length, 0);
  assert.deepEqual(
    core.map((p) => p.id),
    ["starter", "professional", "premium"],
  );
});

test("printable SaaS invoice escapes HTML and displays coupon & GST totals", () => {
  const html = renderPrintableSaasInvoiceHtml(
    {
      invoice_number: "SP360-2027-ABC123",
      status: "open",
      plan_id: "professional",
      billing_period_start: "2027-01-01",
      billing_period_end: "2027-02-01",
      subtotal_minor: "119900",
      discount_minor: "10000",
      taxable_minor: "109900",
      tax_minor: "19782",
      total_minor: "129682",
      coupon_code: "TEST<SCRIPT>",
      line_items: [],
    },
    "Test <Hotel>",
  );
  assert.ok(!html.includes("<SCRIPT>"));
  assert.ok(html.includes("&lt;Hotel&gt;"));
  assert.ok(html.includes("SP360-2027-ABC123"));
  assert.ok(html.includes("StayPunch360 Tax Invoice"));
});

test("Ruth AI is available across all 4 plans and enforces text-only hotel scope", async () => {
  const { classifyRuthAiPrompt } = await import("../lib/billing/ruth-ai");
  for (const plan of ["starter", "professional", "premium", "enterprise"]) {
    assert.equal(planIncludesModule(plan, "ai-automation"), true);
  }
  assert.equal(
    classifyRuthAiPrompt("Show occupancy and room rates for next weekend")
      .allowed,
    true,
  );
  assert.equal(
    classifyRuthAiPrompt("Tell me a joke about cricket").allowed,
    false,
  );
  assert.equal(
    classifyRuthAiPrompt("Send a WhatsApp voice call to guests").allowed,
    false,
  );
  assert.equal(
    classifyRuthAiPrompt("Search Google for weather tomorrow").allowed,
    false,
  );
});
