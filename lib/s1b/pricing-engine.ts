// Pure, deterministic integer minor-unit pricing, rule precedence, restriction evaluation,
// worldwide configurable tax engine, and stale-quote fingerprinting (B-05..B-09, B-11, B-12, D-010, D-011).

import { createHash } from "node:crypto";
import { currencyMinorUnits } from "../global/currency";
import {
  advanceBookingDays,
  assertIsoDate,
  enumerateStayDates,
} from "../global/time";

export type RoundingMode = "half_up" | "half_even" | "floor" | "ceil";

export type RateRuleInput = {
  id: string;
  ruleType: "seasonal" | "weekend" | "holiday" | "event" | "date_override";
  name: string;
  startDate: string;
  endDate: string;
  daysOfWeek: number[];
  adjustmentMode: "absolute_minor" | "delta_minor" | "percent_bps";
  adjustmentValue: bigint;
  priority: number;
  version: number;
};

export type ApprovedOverrideInput = {
  id: string;
  stayDate: string;
  overrideRateMinor: bigint;
  version: number;
};

export type RestrictionInput = {
  id: string;
  startDate: string;
  endDate: string;
  minStay: number | null;
  maxStay: number | null;
  closedToArrival: boolean;
  closedToDeparture: boolean;
  stopSell: boolean;
  closedDate: boolean;
  minAdvanceDays: number | null;
  maxAdvanceDays: number | null;
  version: number;
};

export type TaxTier = {
  minNightlyMinor: bigint;
  maxNightlyMinor: bigint | null;
  rateBps: number;
};

export type TaxRuleInput = {
  id: string;
  code: string;
  name: string;
  taxType:
    | "percentage_bps"
    | "fixed_per_night"
    | "fixed_per_person_per_night"
    | "fixed_per_stay"
    | "tiered_percentage_bps";
  rateValue: bigint;
  tiers: TaxTier[];
  inclusionMode: "exclusive" | "inclusive";
  isCompound: boolean;
  calculationOrder: number;
  roundingMode: RoundingMode;
  effectiveFrom: string;
  effectiveTo: string | null;
  version: number;
};

export type PackageComponentInput = {
  id: string;
  componentType: string;
  name: string;
  pricingBasis:
    "per_stay" | "per_night" | "per_person_per_night" | "per_person_per_stay";
  amountMinor: bigint;
  isTaxable: boolean;
};

export type RatePlanPricingInput = {
  id: string;
  currencyCode: string;
  pricingMode: "tax_exclusive" | "tax_inclusive";
  pricingBasis?: "per_room" | "per_person";
  occupancyGuestBasis?: "adults_only" | "total_guests";
  baseRateMinor: bigint;
  baseOccupancy: number;
  extraAdultFeeMinor: bigint;
  childFeeMinor: bigint;
  infantFeeMinor: bigint;
  extraBedFeeMinor: bigint;
  occupancyPricing: Record<string, bigint>;
  ageBandFees: Array<{ minAge: number; maxAge: number; feeMinor: bigint }>;
  derivedAdjustmentType: "fixed_minor" | "percent_bps" | null;
  derivedAdjustmentValue: bigint;
  version: number;
};

export type QuoteRequestInput = {
  propertyId: string;
  roomTypeId: string;
  timezone: string;
  currencyCode: string;
  checkInDate: string;
  checkOutDate: string;
  adults: number;
  childrenAges: number[];
  infants: number;
  extraBeds: number;
  roomsRequested: number;
  nowUtc: Date;
  ratePlan: RatePlanPricingInput;
  parentPlan?: {
    plan: RatePlanPricingInput;
    rules: RateRuleInput[];
    overrides: ApprovedOverrideInput[];
  };
  rules: RateRuleInput[];
  overrides: ApprovedOverrideInput[];
  restrictions: RestrictionInput[];
  taxRules: TaxRuleInput[];
  packageInfo?: {
    id: string;
    version: number;
    components: PackageComponentInput[];
  };
  availabilityByDate: Record<
    string,
    { sellableAvailable: number; calendarVersion: number }
  >;
};

export type TaxLineItem = {
  code: string;
  name: string;
  inclusionMode: "exclusive" | "inclusive";
  amountMinor: string;
};

export type NightlyQuoteBreakdown = {
  stayDate: string;
  appliedSource: string;
  roomRateMinor: string;
  guestFeesMinor: string;
  packageTaxableMinor: string;
  packageNonTaxableMinor: string;
  netBeforeTaxMinor: string;
  taxExclusiveMinor: string;
  taxInclusiveMinor: string;
  nightTotalMinor: string;
  taxes: TaxLineItem[];
};

export type DeterministicQuote = {
  eligible: boolean;
  denialReasons: string[];
  currencyCode: string;
  currencyMinorUnits: 0 | 2 | 3 | 4;
  nights: number;
  nightlyBreakdown: NightlyQuoteBreakdown[];
  stayPackageTaxableMinor: string;
  stayPackageNonTaxableMinor: string;
  stayFixedTaxes: TaxLineItem[];
  subtotalNetMinor: string;
  totalTaxMinor: string;
  grandTotalMinor: string;
  quoteFingerprint: string;
};

const ZERO = BigInt(0);
const ONE = BigInt(1);
const TWO = BigInt(2);
const BPS_SCALE = BigInt(10000);

export function roundDivBigInt(
  numerator: bigint,
  denominator: bigint,
  mode: RoundingMode = "half_up",
): bigint {
  if (denominator <= ZERO) throw new Error("Denominator must be positive");
  const negative = numerator < ZERO;
  const absNum = negative ? -numerator : numerator;
  const quotient = absNum / denominator;
  const remainder = absNum % denominator;
  if (remainder === ZERO) return negative ? -quotient : quotient;

  let rounded = quotient;
  const twiceRem = remainder * TWO;
  if (mode === "floor") {
    rounded = negative ? quotient + ONE : quotient;
  } else if (mode === "ceil") {
    rounded = negative ? quotient : quotient + ONE;
  } else if (mode === "half_up") {
    if (twiceRem >= denominator) rounded = quotient + ONE;
  } else if (mode === "half_even") {
    if (twiceRem > denominator) {
      rounded = quotient + ONE;
    } else if (twiceRem === denominator && quotient % TWO === ONE) {
      rounded = quotient + ONE;
    }
  }
  return negative ? -rounded : rounded;
}

function dayOfWeekForIsoDate(isoDate: string): number {
  const { year, month, day } = assertIsoDate(isoDate);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

const RULE_PRECEDENCE: Record<RateRuleInput["ruleType"], number> = {
  date_override: 500,
  event: 400,
  holiday: 300,
  weekend: 200,
  seasonal: 100,
};

function applyAdjustment(
  baseMinor: bigint,
  mode: RateRuleInput["adjustmentMode"],
  value: bigint,
): bigint {
  let result = baseMinor;
  if (mode === "absolute_minor") {
    result = value;
  } else if (mode === "delta_minor") {
    result = baseMinor + value;
  } else if (mode === "percent_bps") {
    const delta = roundDivBigInt(baseMinor * value, BPS_SCALE, "half_up");
    result = baseMinor + delta;
  }
  return result < ZERO ? ZERO : result;
}

function resolveOccupancyAnchor(
  plan: RatePlanPricingInput,
  adults: number,
  childrenCount: number,
): {
  anchor: bigint;
  source: string;
  coveredAdults: number;
  coveredChildren: number;
} {
  const pricingBasis = plan.pricingBasis ?? "per_room";
  const guestBasis = plan.occupancyGuestBasis ?? "adults_only";
  const occCount =
    guestBasis === "total_guests" ? adults + childrenCount : adults;

  // 1. Exact occupancy matrix match (e.g. explicit rates for 1, 2, 3, 4, 5, 6+ guests).
  //    Never double-charge extra-adult fees for guests already priced in this tier.
  const exact = plan.occupancyPricing[String(occCount)];
  if (exact !== undefined) {
    return {
      anchor: exact,
      source: `occupancy_matrix:${occCount}`,
      coveredAdults: adults,
      coveredChildren: guestBasis === "total_guests" ? childrenCount : 0,
    };
  }

  // 2. Highest configured occupancy matrix tier below requested occupancy:
  //    charge only guests strictly above that tier.
  const lowerTiers = Object.keys(plan.occupancyPricing)
    .map((k) => Number(k))
    .filter((n) => Number.isInteger(n) && n >= 1 && n <= occCount)
    .sort((a, b) => b - a);
  if (lowerTiers.length > 0) {
    const highestTier = lowerTiers[0];
    const coveredAdults = Math.min(adults, highestTier);
    const coveredChildren =
      guestBasis === "total_guests"
        ? Math.min(childrenCount, Math.max(0, highestTier - coveredAdults))
        : 0;
    return {
      anchor: plan.occupancyPricing[String(highestTier)],
      source: `occupancy_matrix_tier:${highestTier}`,
      coveredAdults,
      coveredChildren,
    };
  }

  // 3. Explicit per-person pricing mode: multiply base rate by billable guest count.
  if (pricingBasis === "per_person") {
    const billableCount = Math.max(1, occCount);
    return {
      anchor: plan.baseRateMinor * BigInt(billableCount),
      source: `per_person:${guestBasis}:${billableCount}`,
      coveredAdults: adults,
      coveredChildren: guestBasis === "total_guests" ? childrenCount : 0,
    };
  }

  // 4. Default per-room base rate covering baseOccupancy adults.
  return {
    anchor: plan.baseRateMinor,
    source: "base_rate",
    coveredAdults: plan.baseOccupancy,
    coveredChildren: 0,
  };
}

function resolvePlanNightlyBase(
  plan: RatePlanPricingInput,
  adults: number,
  childrenCount: number,
  stayDate: string,
  rules: RateRuleInput[],
  overrides: ApprovedOverrideInput[],
  parentContext?: {
    plan: RatePlanPricingInput;
    rules: RateRuleInput[];
    overrides: ApprovedOverrideInput[];
  },
): {
  rateMinor: bigint;
  source: string;
  coveredAdults: number;
  coveredChildren: number;
} {
  // Resolve occupancy coverage up front so approved overrides and rules never double-charge.
  const ownAnchor = resolveOccupancyAnchor(plan, adults, childrenCount);

  // Precedence 1: Approved override (newest version/id wins).
  const matchingOverrides = overrides
    .filter((o) => o.stayDate === stayDate)
    .sort((a, b) => b.version - a.version || b.id.localeCompare(a.id));
  if (matchingOverrides.length > 0) {
    return {
      rateMinor: matchingOverrides[0].overrideRateMinor,
      source: `approved_override:${matchingOverrides[0].id}`,
      coveredAdults: ownAnchor.coveredAdults,
      coveredChildren: ownAnchor.coveredChildren,
    };
  }

  // Starting anchor: derived parent rate (if linked) or plan's occupancy / per-person / base rate.
  let anchor = ownAnchor.anchor;
  let source = ownAnchor.source;
  let coveredAdults = ownAnchor.coveredAdults;
  let coveredChildren = ownAnchor.coveredChildren;

  if (parentContext && plan.derivedAdjustmentType) {
    const parentResolved = resolvePlanNightlyBase(
      parentContext.plan,
      adults,
      childrenCount,
      stayDate,
      parentContext.rules,
      parentContext.overrides,
    );
    if (plan.derivedAdjustmentType === "fixed_minor") {
      anchor = parentResolved.rateMinor + plan.derivedAdjustmentValue;
    } else {
      anchor =
        parentResolved.rateMinor +
        roundDivBigInt(
          parentResolved.rateMinor * plan.derivedAdjustmentValue,
          BPS_SCALE,
          "half_up",
        );
    }
    if (anchor < ZERO) anchor = ZERO;
    source = `derived_from:${parentContext.plan.id}`;
    coveredAdults = parentResolved.coveredAdults;
    coveredChildren = parentResolved.coveredChildren;
  }

  // Precedence 2..5: date_override > event > holiday > weekend > seasonal (then priority DESC, id ASC).
  const dow = dayOfWeekForIsoDate(stayDate);
  const matchingRules = rules
    .filter(
      (r) =>
        r.startDate <= stayDate &&
        stayDate <= r.endDate &&
        r.daysOfWeek.includes(dow),
    )
    .sort(
      (a, b) =>
        RULE_PRECEDENCE[b.ruleType] - RULE_PRECEDENCE[a.ruleType] ||
        b.priority - a.priority ||
        a.id.localeCompare(b.id),
    );

  if (matchingRules.length > 0) {
    const winner = matchingRules[0];
    return {
      rateMinor: applyAdjustment(
        anchor,
        winner.adjustmentMode,
        winner.adjustmentValue,
      ),
      source: `rule:${winner.ruleType}:${winner.name}`,
      coveredAdults,
      coveredChildren,
    };
  }

  return { rateMinor: anchor, source, coveredAdults, coveredChildren };
}

function computeChildAndGuestFees(
  plan: RatePlanPricingInput,
  adults: number,
  childrenAges: number[],
  infants: number,
  extraBeds: number,
  coveredAdults: number,
  coveredChildren: number,
): bigint {
  const extraAdults = Math.max(0, adults - coveredAdults);
  let total =
    BigInt(extraAdults) * plan.extraAdultFeeMinor +
    BigInt(infants) * plan.infantFeeMinor +
    BigInt(extraBeds) * plan.extraBedFeeMinor;

  // Only bill children not already covered by a total_guests occupancy matrix or per-person base.
  const billableChildren =
    coveredChildren > 0
      ? [...childrenAges].sort((a, b) => a - b).slice(coveredChildren)
      : childrenAges;

  for (const age of billableChildren) {
    const band = plan.ageBandFees.find(
      (b) => age >= b.minAge && age <= b.maxAge,
    );
    total += band ? band.feeMinor : plan.childFeeMinor;
  }
  return total;
}

function evaluateTaxRulesForNight(
  stayDate: string,
  taxableAmountMinor: bigint,
  nightlyBaseForTierMinor: bigint,
  totalPersons: number,
  roomsRequested: number,
  taxRules: TaxRuleInput[],
): {
  netMinor: bigint;
  taxExclusiveMinor: bigint;
  taxInclusiveMinor: bigint;
  lines: TaxLineItem[];
} {
  const active = taxRules
    .filter(
      (t) =>
        t.taxType !== "fixed_per_stay" &&
        t.effectiveFrom <= stayDate &&
        (!t.effectiveTo || stayDate <= t.effectiveTo),
    )
    .sort(
      (a, b) =>
        a.calculationOrder - b.calculationOrder || a.code.localeCompare(b.code),
    );

  const lines: TaxLineItem[] = [];
  let totalInclusiveTax = ZERO;
  let totalExclusiveTax = ZERO;

  // Step 1: Extract inclusive taxes from taxableAmountMinor so net + inclusiveTax === taxableAmountMinor.
  const inclusiveRules = active.filter((t) => t.inclusionMode === "inclusive");
  let combinedInclusiveBps = ZERO;
  const resolvedInclusiveBps = new Map<string, bigint>();
  for (const rule of inclusiveRules) {
    if (rule.taxType === "percentage_bps") {
      combinedInclusiveBps += rule.rateValue;
      resolvedInclusiveBps.set(rule.id, rule.rateValue);
    } else if (rule.taxType === "tiered_percentage_bps") {
      const tier = rule.tiers.find(
        (tr) =>
          nightlyBaseForTierMinor >= tr.minNightlyMinor &&
          (tr.maxNightlyMinor === null ||
            nightlyBaseForTierMinor <= tr.maxNightlyMinor),
      );
      const bps = BigInt(tier?.rateBps ?? 0);
      combinedInclusiveBps += bps;
      resolvedInclusiveBps.set(rule.id, bps);
    }
  }

  let workingBaseForInclusive = taxableAmountMinor;
  for (const rule of inclusiveRules) {
    if (rule.taxType === "fixed_per_night") {
      const amt = rule.rateValue * BigInt(roomsRequested);
      totalInclusiveTax += amt;
      workingBaseForInclusive =
        workingBaseForInclusive > amt ? workingBaseForInclusive - amt : ZERO;
      lines.push({
        code: rule.code,
        name: rule.name,
        inclusionMode: "inclusive",
        amountMinor: amt.toString(),
      });
    } else if (rule.taxType === "fixed_per_person_per_night") {
      const amt = rule.rateValue * BigInt(totalPersons);
      totalInclusiveTax += amt;
      workingBaseForInclusive =
        workingBaseForInclusive > amt ? workingBaseForInclusive - amt : ZERO;
      lines.push({
        code: rule.code,
        name: rule.name,
        inclusionMode: "inclusive",
        amountMinor: amt.toString(),
      });
    }
  }
  if (combinedInclusiveBps > ZERO) {
    for (const rule of inclusiveRules) {
      const bps = resolvedInclusiveBps.get(rule.id);
      if (bps === undefined) continue;
      const amt = roundDivBigInt(
        workingBaseForInclusive * bps,
        BPS_SCALE + combinedInclusiveBps,
        rule.roundingMode,
      );
      totalInclusiveTax += amt;
      lines.push({
        code: rule.code,
        name: rule.name,
        inclusionMode: "inclusive",
        amountMinor: amt.toString(),
      });
    }
  }

  const netMinor =
    taxableAmountMinor > totalInclusiveTax
      ? taxableAmountMinor - totalInclusiveTax
      : ZERO;

  // Step 2: Apply exclusive taxes in calculation_order, supporting compound taxes on net + prior exclusive taxes.
  const exclusiveRules = active.filter((t) => t.inclusionMode === "exclusive");
  let runningExclusiveTaxes = ZERO;
  for (const rule of exclusiveRules) {
    const basis = rule.isCompound ? netMinor + runningExclusiveTaxes : netMinor;
    let amt = ZERO;
    if (rule.taxType === "percentage_bps") {
      amt = roundDivBigInt(
        basis * rule.rateValue,
        BPS_SCALE,
        rule.roundingMode,
      );
    } else if (rule.taxType === "tiered_percentage_bps") {
      const tier = rule.tiers.find(
        (tr) =>
          nightlyBaseForTierMinor >= tr.minNightlyMinor &&
          (tr.maxNightlyMinor === null ||
            nightlyBaseForTierMinor <= tr.maxNightlyMinor),
      );
      amt = roundDivBigInt(
        basis * BigInt(tier?.rateBps ?? 0),
        BPS_SCALE,
        rule.roundingMode,
      );
    } else if (rule.taxType === "fixed_per_night") {
      amt = rule.rateValue * BigInt(roomsRequested);
    } else if (rule.taxType === "fixed_per_person_per_night") {
      amt = rule.rateValue * BigInt(totalPersons);
    }
    runningExclusiveTaxes += amt;
    totalExclusiveTax += amt;
    lines.push({
      code: rule.code,
      name: rule.name,
      inclusionMode: "exclusive",
      amountMinor: amt.toString(),
    });
  }

  return {
    netMinor,
    taxExclusiveMinor: totalExclusiveTax,
    taxInclusiveMinor: totalInclusiveTax,
    lines,
  };
}

export function evaluateDeterministicQuote(
  input: QuoteRequestInput,
): DeterministicQuote {
  const minorUnits = currencyMinorUnits(input.currencyCode);
  const stayDates = enumerateStayDates(input.checkInDate, input.checkOutDate);
  const nights = stayDates.length;
  const denialReasons: string[] = [];

  // 1. Inventory availability check across every stay night.
  for (const stayDate of stayDates) {
    const avail = input.availabilityByDate[stayDate];
    if (!avail || avail.sellableAvailable < input.roomsRequested) {
      denialReasons.push(`insufficient_availability:${stayDate}`);
    }
  }

  // 2. Deterministic restriction evaluation (property-local timezone for advance booking window).
  const advDays = advanceBookingDays(
    input.nowUtc,
    input.checkInDate,
    input.timezone,
  );
  for (const r of input.restrictions) {
    const overlapsStay = stayDates.some(
      (d) => r.startDate <= d && d <= r.endDate,
    );
    if (overlapsStay) {
      if (r.closedDate) denialReasons.push(`closed_date:${r.id}`);
      if (r.stopSell) denialReasons.push(`stop_sell:${r.id}`);
      if (r.minStay !== null && nights < r.minStay)
        denialReasons.push(`min_stay:${r.minStay}`);
      if (r.maxStay !== null && nights > r.maxStay)
        denialReasons.push(`max_stay:${r.maxStay}`);
      if (r.minAdvanceDays !== null && advDays < r.minAdvanceDays)
        denialReasons.push(`min_advance:${r.minAdvanceDays}`);
      if (r.maxAdvanceDays !== null && advDays > r.maxAdvanceDays)
        denialReasons.push(`max_advance:${r.maxAdvanceDays}`);
    }
    if (
      r.closedToArrival &&
      r.startDate <= input.checkInDate &&
      input.checkInDate <= r.endDate
    ) {
      denialReasons.push(`cta:${input.checkInDate}`);
    }
    if (
      r.closedToDeparture &&
      r.startDate <= input.checkOutDate &&
      input.checkOutDate <= r.endDate
    ) {
      denialReasons.push(`ctd:${input.checkOutDate}`);
    }
  }

  const totalPersons = input.adults + input.childrenAges.length + input.infants;
  const perNightPkgTaxable = (input.packageInfo?.components ?? [])
    .filter(
      (c) =>
        c.isTaxable &&
        (c.pricingBasis === "per_night" ||
          c.pricingBasis === "per_person_per_night"),
    )
    .reduce(
      (acc, c) =>
        acc +
        c.amountMinor *
          BigInt(
            c.pricingBasis === "per_person_per_night"
              ? totalPersons
              : input.roomsRequested,
          ),
      ZERO,
    );
  const perNightPkgNonTaxable = (input.packageInfo?.components ?? [])
    .filter(
      (c) =>
        !c.isTaxable &&
        (c.pricingBasis === "per_night" ||
          c.pricingBasis === "per_person_per_night"),
    )
    .reduce(
      (acc, c) =>
        acc +
        c.amountMinor *
          BigInt(
            c.pricingBasis === "per_person_per_night"
              ? totalPersons
              : input.roomsRequested,
          ),
      ZERO,
    );

  const stayPackageTaxable = (input.packageInfo?.components ?? [])
    .filter(
      (c) =>
        c.isTaxable &&
        (c.pricingBasis === "per_stay" ||
          c.pricingBasis === "per_person_per_stay"),
    )
    .reduce(
      (acc, c) =>
        acc +
        c.amountMinor *
          BigInt(
            c.pricingBasis === "per_person_per_stay"
              ? totalPersons
              : input.roomsRequested,
          ),
      ZERO,
    );
  const stayPackageNonTaxable = (input.packageInfo?.components ?? [])
    .filter(
      (c) =>
        !c.isTaxable &&
        (c.pricingBasis === "per_stay" ||
          c.pricingBasis === "per_person_per_stay"),
    )
    .reduce(
      (acc, c) =>
        acc +
        c.amountMinor *
          BigInt(
            c.pricingBasis === "per_person_per_stay"
              ? totalPersons
              : input.roomsRequested,
          ),
      ZERO,
    );

  const nightlyBreakdown: NightlyQuoteBreakdown[] = [];
  let subtotalNet = ZERO;
  let totalTax = ZERO;
  let grandTotal = ZERO;

  for (const stayDate of stayDates) {
    const resolved = resolvePlanNightlyBase(
      input.ratePlan,
      input.adults,
      input.childrenAges.length,
      stayDate,
      input.rules,
      input.overrides,
      input.parentPlan,
    );
    const roomRateMinor = resolved.rateMinor * BigInt(input.roomsRequested);
    const guestFeesMinor =
      computeChildAndGuestFees(
        input.ratePlan,
        input.adults,
        input.childrenAges,
        input.infants,
        input.extraBeds,
        resolved.coveredAdults,
        resolved.coveredChildren,
      ) * BigInt(input.roomsRequested);
    const taxableBase = roomRateMinor + guestFeesMinor + perNightPkgTaxable;
    const taxEval = evaluateTaxRulesForNight(
      stayDate,
      taxableBase,
      resolved.rateMinor,
      totalPersons,
      input.roomsRequested,
      input.taxRules,
    );

    const nightNet = taxEval.netMinor + perNightPkgNonTaxable;
    const nightTotal =
      taxEval.netMinor +
      taxEval.taxInclusiveMinor +
      taxEval.taxExclusiveMinor +
      perNightPkgNonTaxable;

    subtotalNet += nightNet;
    totalTax += taxEval.taxInclusiveMinor + taxEval.taxExclusiveMinor;
    grandTotal += nightTotal;

    nightlyBreakdown.push({
      stayDate,
      appliedSource: resolved.source,
      roomRateMinor: roomRateMinor.toString(),
      guestFeesMinor: guestFeesMinor.toString(),
      packageTaxableMinor: perNightPkgTaxable.toString(),
      packageNonTaxableMinor: perNightPkgNonTaxable.toString(),
      netBeforeTaxMinor: nightNet.toString(),
      taxExclusiveMinor: taxEval.taxExclusiveMinor.toString(),
      taxInclusiveMinor: taxEval.taxInclusiveMinor.toString(),
      nightTotalMinor: nightTotal.toString(),
      taxes: taxEval.lines,
    });
  }

  // Stay-level package components + fixed_per_stay taxes (effective on checkInDate).
  const stayTaxEval =
    stayPackageTaxable > ZERO
      ? evaluateTaxRulesForNight(
          input.checkInDate,
          stayPackageTaxable,
          stayPackageTaxable,
          totalPersons,
          input.roomsRequested,
          input.taxRules,
        )
      : {
          netMinor: ZERO,
          taxExclusiveMinor: ZERO,
          taxInclusiveMinor: ZERO,
          lines: [],
        };

  const stayFixedTaxes: TaxLineItem[] = [...stayTaxEval.lines];
  let fixedStayTaxTotal = ZERO;
  for (const rule of input.taxRules
    .filter(
      (t) =>
        t.taxType === "fixed_per_stay" &&
        t.effectiveFrom <= input.checkInDate &&
        (!t.effectiveTo || input.checkInDate <= t.effectiveTo),
    )
    .sort((a, b) => a.calculationOrder - b.calculationOrder)) {
    const amt = rule.rateValue * BigInt(input.roomsRequested);
    fixedStayTaxTotal += amt;
    stayFixedTaxes.push({
      code: rule.code,
      name: rule.name,
      inclusionMode: rule.inclusionMode,
      amountMinor: amt.toString(),
    });
  }

  subtotalNet += stayTaxEval.netMinor + stayPackageNonTaxable;
  totalTax +=
    stayTaxEval.taxInclusiveMinor +
    stayTaxEval.taxExclusiveMinor +
    fixedStayTaxTotal;
  grandTotal +=
    stayTaxEval.netMinor +
    stayTaxEval.taxInclusiveMinor +
    stayTaxEval.taxExclusiveMinor +
    stayPackageNonTaxable +
    fixedStayTaxTotal;

  // Deterministic stale-quote fingerprint covering inventory versions + rate/rule/restriction/tax/package/override versions.
  const fingerprintPayload = {
    propertyId: input.propertyId,
    roomTypeId: input.roomTypeId,
    currencyCode: input.currencyCode,
    timezone: input.timezone,
    checkInDate: input.checkInDate,
    checkOutDate: input.checkOutDate,
    adults: input.adults,
    childrenAges: input.childrenAges,
    infants: input.infants,
    extraBeds: input.extraBeds,
    roomsRequested: input.roomsRequested,
    pricingBasis: input.ratePlan.pricingBasis ?? "per_room",
    occupancyGuestBasis: input.ratePlan.occupancyGuestBasis ?? "adults_only",
    ratePlanVersion: input.ratePlan.version,
    parentPlanVersion: input.parentPlan?.plan.version ?? null,
    calendarVersions: stayDates.map((d) => [
      d,
      input.availabilityByDate[d]?.calendarVersion ?? 0,
    ]),
    ruleVersions: input.rules.map((r) => `${r.id}:${r.version}`).sort(),
    overrideVersions: input.overrides.map((o) => `${o.id}:${o.version}`).sort(),
    restrictionVersions: input.restrictions
      .map((r) => `${r.id}:${r.version}`)
      .sort(),
    taxVersions: input.taxRules.map((t) => `${t.id}:${t.version}`).sort(),
    packageVersion: input.packageInfo
      ? `${input.packageInfo.id}:${input.packageInfo.version}`
      : null,
    grandTotalMinor: grandTotal.toString(),
    denialReasons: [...new Set(denialReasons)].sort(),
  };

  const quoteFingerprint = createHash("sha256")
    .update(JSON.stringify(fingerprintPayload))
    .digest("hex");

  return {
    eligible: denialReasons.length === 0,
    denialReasons: [...new Set(denialReasons)],
    currencyCode: input.currencyCode,
    currencyMinorUnits: minorUnits,
    nights,
    nightlyBreakdown,
    stayPackageTaxableMinor: stayPackageTaxable.toString(),
    stayPackageNonTaxableMinor: stayPackageNonTaxable.toString(),
    stayFixedTaxes,
    subtotalNetMinor: subtotalNet.toString(),
    totalTaxMinor: totalTax.toString(),
    grandTotalMinor: grandTotal.toString(),
    quoteFingerprint,
  };
}
