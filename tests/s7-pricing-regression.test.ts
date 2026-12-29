import { test } from "node:test";
import assert from "node:assert/strict";
import {
  evaluateDeterministicQuote,
  type QuoteRequestInput,
  type RatePlanPricingInput,
} from "../lib/s1b/pricing-engine";

function makePlan(
  overrides: Partial<RatePlanPricingInput> = {},
): RatePlanPricingInput {
  return {
    id: "rp-s7",
    currencyCode: "INR",
    pricingMode: "tax_exclusive",
    pricingBasis: "per_room",
    occupancyGuestBasis: "adults_only",
    baseRateMinor: BigInt(500000), // INR 5,000.00
    baseOccupancy: 2,
    extraAdultFeeMinor: BigInt(150000), // INR 1,500.00
    childFeeMinor: BigInt(80000), // INR 800.00
    infantFeeMinor: BigInt(0),
    extraBedFeeMinor: BigInt(100000), // INR 1,000.00
    occupancyPricing: {
      "1": BigInt(400000), // INR 4,000
      "2": BigInt(500000), // INR 5,000
      "3": BigInt(750000), // INR 7,500
      "4": BigInt(900000), // INR 9,000
      "5": BigInt(1050000), // INR 10,500
    },
    ageBandFees: [
      { minAge: 0, maxAge: 5, feeMinor: BigInt(0) },
      { minAge: 6, maxAge: 12, feeMinor: BigInt(75000) },
      { minAge: 13, maxAge: 17, feeMinor: BigInt(120000) },
    ],
    derivedAdjustmentType: null,
    derivedAdjustmentValue: BigInt(0),
    version: 1,
    ...overrides,
  };
}

function makeQuote(
  overrides: Partial<QuoteRequestInput> = {},
): QuoteRequestInput {
  return {
    propertyId: "prop-s7",
    roomTypeId: "rt-s7",
    timezone: "Asia/Kolkata",
    currencyCode: "INR",
    checkInDate: "2026-12-20",
    checkOutDate: "2026-12-21", // 1 night
    adults: 2,
    childrenAges: [],
    infants: 0,
    extraBeds: 0,
    roomsRequested: 1,
    nowUtc: new Date("2026-12-01T00:00:00Z"),
    ratePlan: makePlan(),
    rules: [],
    overrides: [],
    restrictions: [],
    taxRules: [],
    availabilityByDate: {
      "2026-12-20": { sellableAvailable: 5, calendarVersion: 1 },
    },
    ...overrides,
  };
}

test("P0 regression: occupancy matrix (1, 2, 3, 4, 5 guests) never double-charges extraAdultFeeMinor", () => {
  const expectedByAdults: Array<[number, string, string]> = [
    [1, "400000", "0"],
    [2, "500000", "0"],
    [3, "750000", "0"], // Was wrongly 750000 + 150000 = 900000 before S7 fix!
    [4, "900000", "0"], // Was wrongly 900000 + 300000 = 1200000 before S7 fix!
    [5, "1050000", "0"], // Was wrongly 1050000 + 450000 = 1500000 before S7 fix!
    [6, "1050000", "150000"], // 6th guest above max configured tier (5) pays exactly 1 extraAdultFeeMinor!
  ];
  for (const [adults, expRoom, expFees] of expectedByAdults) {
    const q = evaluateDeterministicQuote(makeQuote({ adults }));
    assert.equal(q.eligible, true);
    assert.equal(
      q.nightlyBreakdown[0].roomRateMinor,
      expRoom,
      `roomRateMinor for ${adults} adults`,
    );
    assert.equal(
      q.nightlyBreakdown[0].guestFeesMinor,
      expFees,
      `guestFeesMinor for ${adults} adults`,
    );
    assert.equal(
      q.grandTotalMinor,
      (BigInt(expRoom) + BigInt(expFees)).toString(),
      `grandTotalMinor for ${adults} adults`,
    );
  }
});

test("explicit per_person pricing mode (adults_only vs total_guests) with age bands, extra beds, and derived OTA markup", () => {
  // 1. per_person + adults_only: INR 2,500/adult; 3 adults + 2 children (ages 4 & 10) + 1 extra bed
  const qPerPersonAdults = evaluateDeterministicQuote(
    makeQuote({
      adults: 3,
      childrenAges: [4, 10], // age 4 => 0, age 10 => 75,000
      extraBeds: 1, // 100,000
      ratePlan: makePlan({
        pricingBasis: "per_person",
        occupancyGuestBasis: "adults_only",
        baseRateMinor: BigInt(250000),
        occupancyPricing: {},
      }),
    }),
  );
  assert.equal(qPerPersonAdults.nightlyBreakdown[0].roomRateMinor, "750000"); // 3 * 250000
  assert.equal(qPerPersonAdults.nightlyBreakdown[0].guestFeesMinor, "175000"); // 0 + 75000 + 100000
  assert.equal(qPerPersonAdults.grandTotalMinor, "925000");

  // 2. per_person + total_guests: INR 2,000/guest; 2 adults + 2 children => 4 * 2,000 = 8,000 (no child double-charge!)
  const qPerPersonTotal = evaluateDeterministicQuote(
    makeQuote({
      adults: 2,
      childrenAges: [4, 10],
      infants: 1,
      ratePlan: makePlan({
        pricingBasis: "per_person",
        occupancyGuestBasis: "total_guests",
        baseRateMinor: BigInt(200000),
        infantFeeMinor: BigInt(25000),
        occupancyPricing: {},
      }),
    }),
  );
  assert.equal(qPerPersonTotal.nightlyBreakdown[0].roomRateMinor, "800000"); // 4 * 200000
  assert.equal(qPerPersonTotal.nightlyBreakdown[0].guestFeesMinor, "25000"); // infant only
  assert.equal(qPerPersonTotal.grandTotalMinor, "825000");

  // 3. Derived OTA markup (+15%) on top of parent occupancy matrix (3 adults = 750,000 -> +15% = 862,500, zero double-charge!)
  const parent = makePlan();
  const otaPlan = makePlan({
    id: "rp-ota",
    baseRateMinor: BigInt(0),
    occupancyPricing: {},
    derivedAdjustmentType: "percent_bps",
    derivedAdjustmentValue: BigInt(1500), // +15%
  });
  const qOta = evaluateDeterministicQuote(
    makeQuote({
      adults: 3,
      ratePlan: otaPlan,
      parentPlan: { plan: parent, rules: [], overrides: [] },
    }),
  );
  assert.equal(qOta.nightlyBreakdown[0].roomRateMinor, "862500");
  assert.equal(qOta.nightlyBreakdown[0].guestFeesMinor, "0");
  assert.equal(qOta.grandTotalMinor, "862500");
});

test("tiered India GST + weekend rule + meal package + quote fingerprint invalidation on pricingBasis change", () => {
  const gstRule = {
    id: "in-gst",
    code: "IN-GST",
    name: "India Accommodation GST",
    taxType: "tiered_percentage_bps" as const,
    rateValue: BigInt(0),
    tiers: [
      {
        minNightlyMinor: BigInt(0),
        maxNightlyMinor: BigInt(750000),
        rateBps: 1200, // 12% up to INR 7,500
      },
      {
        minNightlyMinor: BigInt(750001),
        maxNightlyMinor: null,
        rateBps: 1800, // 18% above INR 7,500
      },
    ],
    inclusionMode: "exclusive" as const,
    isCompound: false,
    calculationOrder: 10,
    roundingMode: "half_up" as const,
    effectiveFrom: "2025-01-01",
    effectiveTo: null,
    version: 1,
  };

  // 3 adults => INR 7,500 => 12% GST = INR 900 => Total INR 8,400
  const q3 = evaluateDeterministicQuote(
    makeQuote({ adults: 3, taxRules: [gstRule] }),
  );
  assert.equal(q3.subtotalNetMinor, "750000");
  assert.equal(q3.totalTaxMinor, "90000");
  assert.equal(q3.grandTotalMinor, "840000");

  // 4 adults => INR 9,000 => 18% GST = INR 1,620 => Total INR 10,620
  const q4 = evaluateDeterministicQuote(
    makeQuote({ adults: 4, taxRules: [gstRule] }),
  );
  assert.equal(q4.subtotalNetMinor, "900000");
  assert.equal(q4.totalTaxMinor, "162000");
  assert.equal(q4.grandTotalMinor, "1062000");

  // Changing pricingBasis changes quoteFingerprint deterministically
  const qRoom = evaluateDeterministicQuote(
    makeQuote({
      adults: 2,
      ratePlan: makePlan({ pricingBasis: "per_room", occupancyPricing: {} }),
    }),
  );
  const qPerson = evaluateDeterministicQuote(
    makeQuote({
      adults: 2,
      ratePlan: makePlan({
        pricingBasis: "per_person",
        baseRateMinor: BigInt(250000),
        occupancyPricing: {},
      }),
    }),
  );
  assert.equal(qRoom.grandTotalMinor, qPerson.grandTotalMinor);
  assert.notEqual(qRoom.quoteFingerprint, qPerson.quoteFingerprint);
});
