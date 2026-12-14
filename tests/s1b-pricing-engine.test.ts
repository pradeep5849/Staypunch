import { test } from "node:test";
import assert from "node:assert/strict";
import {
  evaluateDeterministicQuote,
  roundDivBigInt,
  type QuoteRequestInput,
} from "../lib/s1b/pricing-engine";

function baseQuoteInput(
  overrides: Partial<QuoteRequestInput> = {},
): QuoteRequestInput {
  return {
    propertyId: "prop-1",
    roomTypeId: "rt-1",
    timezone: "America/New_York",
    currencyCode: "USD",
    checkInDate: "2026-07-10", // Friday
    checkOutDate: "2026-07-12", // Sunday (2 nights: Fri + Sat)
    adults: 2,
    childrenAges: [],
    infants: 0,
    extraBeds: 0,
    roomsRequested: 1,
    nowUtc: new Date("2026-07-01T12:00:00.000Z"),
    ratePlan: {
      id: "rp-1",
      currencyCode: "USD",
      pricingMode: "tax_exclusive",
      baseRateMinor: BigInt(10000), // $100.00
      baseOccupancy: 2,
      extraAdultFeeMinor: BigInt(2500),
      childFeeMinor: BigInt(1500),
      infantFeeMinor: BigInt(0),
      extraBedFeeMinor: BigInt(2000),
      occupancyPricing: {},
      ageBandFees: [
        { minAge: 0, maxAge: 5, feeMinor: BigInt(0) },
        { minAge: 6, maxAge: 12, feeMinor: BigInt(1200) },
      ],
      derivedAdjustmentType: null,
      derivedAdjustmentValue: BigInt(0),
      version: 1,
    },
    rules: [],
    overrides: [],
    restrictions: [],
    taxRules: [],
    availabilityByDate: {
      "2026-07-10": { sellableAvailable: 3, calendarVersion: 1 },
      "2026-07-11": { sellableAvailable: 3, calendarVersion: 1 },
    },
    ...overrides,
  };
}

test("deterministic rounding and worldwide tax rules (percentage, fixed, per-person, tiered, inclusive, compound, effective-dated) across 0/2/3 minor-unit currencies", () => {
  assert.equal(roundDivBigInt(BigInt(5), BigInt(2), "half_up"), BigInt(3));
  assert.equal(roundDivBigInt(BigInt(5), BigInt(2), "half_even"), BigInt(2));
  assert.equal(roundDivBigInt(BigInt(7), BigInt(2), "half_even"), BigInt(4));

  // 1. USD (2 decimals): exclusive 10% base tax + compound 5% municipal surcharge + $2/person/night + $15/stay resort tax,
  //    plus effective-dated tax starting on the second night (2026-07-11)!
  const qUsd = evaluateDeterministicQuote(
    baseQuoteInput({
      adults: 2,
      childrenAges: [4, 9], // age 4 = $0, age 9 = $12.00
      extraBeds: 1, // $20.00
      taxRules: [
        {
          id: "t1",
          code: "STATE",
          name: "State Tax 10%",
          taxType: "percentage_bps",
          rateValue: BigInt(1000),
          tiers: [],
          inclusionMode: "exclusive",
          isCompound: false,
          calculationOrder: 10,
          roundingMode: "half_up",
          effectiveFrom: "2026-01-01",
          effectiveTo: null,
          version: 1,
        },
        {
          id: "t2",
          code: "MUNI_COMP",
          name: "Compound Municipal 5%",
          taxType: "percentage_bps",
          rateValue: BigInt(500),
          tiers: [],
          inclusionMode: "exclusive",
          isCompound: true, // applies to net + STATE tax!
          calculationOrder: 20,
          roundingMode: "half_up",
          effectiveFrom: "2026-01-01",
          effectiveTo: null,
          version: 1,
        },
        {
          id: "t3",
          code: "CITY_PPN",
          name: "City Levy",
          taxType: "fixed_per_person_per_night",
          rateValue: BigInt(200), // $2 x 4 persons = $8/night
          tiers: [],
          inclusionMode: "exclusive",
          isCompound: false,
          calculationOrder: 30,
          roundingMode: "half_up",
          effectiveFrom: "2026-07-11", // effective ONLY on night 2!
          effectiveTo: null,
          version: 1,
        },
        {
          id: "t4",
          code: "RESORT_STAY",
          name: "Stay Fee",
          taxType: "fixed_per_stay",
          rateValue: BigInt(1500),
          tiers: [],
          inclusionMode: "exclusive",
          isCompound: false,
          calculationOrder: 40,
          roundingMode: "half_up",
          effectiveFrom: "2026-01-01",
          effectiveTo: null,
          version: 1,
        },
      ],
    }),
  );
  assert.equal(qUsd.eligible, true);
  assert.equal(qUsd.currencyMinorUnits, 2);
  // Each night taxable base = 10000 + 1200 (child 9) + 2000 (extra bed) = 13200.
  // Night 1: STATE 10% = 1320; MUNI_COMP 5% of (13200+1320=14520) = 726; total tax = 2046; night total = 15246.
  // Night 2: same + CITY_PPN (4 * 200 = 800) => total tax = 2846; night total = 16046.
  // Stay fixed tax: 1500 => Grand total = 15246 + 16046 + 1500 = 32792 ($327.92).
  assert.equal(qUsd.nightlyBreakdown[0].nightTotalMinor, "15246");
  assert.equal(qUsd.nightlyBreakdown[1].nightTotalMinor, "16046");
  assert.equal(qUsd.grandTotalMinor, "32792");

  // 2. JPY (0 decimals): tax-inclusive 10% consumption tax preserves exact net + tax === gross.
  const qJpy = evaluateDeterministicQuote(
    baseQuoteInput({
      timezone: "Asia/Tokyo",
      currencyCode: "JPY",
      ratePlan: {
        ...baseQuoteInput().ratePlan,
        currencyCode: "JPY",
        pricingMode: "tax_inclusive",
        baseRateMinor: BigInt(22000), // ¥22,000 inclusive of 10% tax => ¥20,000 net + ¥2,000 tax
      },
      taxRules: [
        {
          id: "jp-ct",
          code: "JP-CT",
          name: "Consumption Tax 10%",
          taxType: "percentage_bps",
          rateValue: BigInt(1000),
          tiers: [],
          inclusionMode: "inclusive",
          isCompound: false,
          calculationOrder: 10,
          roundingMode: "half_up",
          effectiveFrom: "2020-01-01",
          effectiveTo: null,
          version: 1,
        },
      ],
    }),
  );
  assert.equal(qJpy.currencyMinorUnits, 0);
  assert.equal(qJpy.nightlyBreakdown[0].netBeforeTaxMinor, "20000");
  assert.equal(qJpy.nightlyBreakdown[0].taxInclusiveMinor, "2000");
  assert.equal(qJpy.nightlyBreakdown[0].nightTotalMinor, "22000");
  assert.equal(qJpy.grandTotalMinor, "44000");

  // 3. KWD (3 decimals) + tiered tariff-band tax: 50.000 KWD = 50000 fils; tier > 40.000 -> 15% (1500 bps) = 7500 fils.
  const qKwd = evaluateDeterministicQuote(
    baseQuoteInput({
      timezone: "Asia/Kuwait",
      currencyCode: "KWD",
      ratePlan: {
        ...baseQuoteInput().ratePlan,
        currencyCode: "KWD",
        baseRateMinor: BigInt(50000), // 50.000 KWD
      },
      taxRules: [
        {
          id: "tier-1",
          code: "TIER",
          name: "Tiered Luxury Levy",
          taxType: "tiered_percentage_bps",
          rateValue: BigInt(0),
          tiers: [
            {
              minNightlyMinor: BigInt(0),
              maxNightlyMinor: BigInt(40000),
              rateBps: 500,
            },
            {
              minNightlyMinor: BigInt(40001),
              maxNightlyMinor: null,
              rateBps: 1500,
            },
          ],
          inclusionMode: "exclusive",
          isCompound: false,
          calculationOrder: 10,
          roundingMode: "half_up",
          effectiveFrom: "2020-01-01",
          effectiveTo: null,
          version: 1,
        },
      ],
    }),
  );
  assert.equal(qKwd.currencyMinorUnits, 3);
  assert.equal(qKwd.nightlyBreakdown[0].taxExclusiveMinor, "7500");
  assert.equal(qKwd.grandTotalMinor, "115000"); // 2 * 57.500 KWD
});

test("deterministic rule precedence (approved override > date_override > event > weekend > seasonal > derived > base) and restriction denials", () => {
  // Derived plan (-10% from parent base 20000 = 18000), seasonal (+1000 = 19000), weekend (+2000 = 20000),
  // event (absolute 25000) on Fri, and approved override (22500) on Sat.
  const q = evaluateDeterministicQuote(
    baseQuoteInput({
      ratePlan: {
        ...baseQuoteInput().ratePlan,
        baseRateMinor: BigInt(10000),
        derivedAdjustmentType: "percent_bps",
        derivedAdjustmentValue: BigInt(-1000), // -10%
      },
      parentPlan: {
        plan: {
          ...baseQuoteInput().ratePlan,
          id: "parent",
          baseRateMinor: BigInt(20000),
        },
        rules: [],
        overrides: [],
      },
      rules: [
        {
          id: "r-season",
          ruleType: "seasonal",
          name: "Summer",
          startDate: "2026-07-01",
          endDate: "2026-07-31",
          daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
          adjustmentMode: "delta_minor",
          adjustmentValue: BigInt(1000),
          priority: 10,
          version: 1,
        },
        {
          id: "r-weekend",
          ruleType: "weekend",
          name: "Weekend",
          startDate: "2026-07-01",
          endDate: "2026-07-31",
          daysOfWeek: [5, 6],
          adjustmentMode: "delta_minor",
          adjustmentValue: BigInt(2000),
          priority: 10,
          version: 1,
        },
        {
          id: "r-event",
          ruleType: "event",
          name: "Festival",
          startDate: "2026-07-10",
          endDate: "2026-07-10",
          daysOfWeek: [5],
          adjustmentMode: "absolute_minor",
          adjustmentValue: BigInt(25000),
          priority: 1,
          version: 1,
        },
      ],
      overrides: [
        {
          id: "ov-1",
          stayDate: "2026-07-11",
          overrideRateMinor: BigInt(22500),
          version: 2,
        },
      ],
    }),
  );
  assert.equal(q.nightlyBreakdown[0].roomRateMinor, "25000"); // event beats weekend & seasonal
  assert.equal(q.nightlyBreakdown[1].roomRateMinor, "22500"); // approved override beats everything

  // Restrictions: stop-sell, CTA, min_stay, and property-local min_advance_days.
  const denied = evaluateDeterministicQuote(
    baseQuoteInput({
      restrictions: [
        {
          id: "rest-1",
          startDate: "2026-07-10",
          endDate: "2026-07-12",
          minStay: 3,
          maxStay: null,
          closedToArrival: true,
          closedToDeparture: false,
          stopSell: true,
          closedDate: false,
          minAdvanceDays: 14, // only 9 days ahead
          maxAdvanceDays: null,
          version: 1,
        },
      ],
    }),
  );
  assert.equal(denied.eligible, false);
  assert.ok(denied.denialReasons.includes("stop_sell:rest-1"));
  assert.ok(denied.denialReasons.includes("cta:2026-07-10"));
  assert.ok(denied.denialReasons.includes("min_stay:3"));
  assert.ok(denied.denialReasons.includes("min_advance:14"));
});
