import type { PoolClient } from "pg";
import { z } from "zod";
import { audit } from "../db";
import { isValidIso4217Currency } from "../global/currency";
import { assertIsoDate, calendarDaysBetween } from "../global/time";
import { type Actor, HttpError } from "../security";
import { queryAvailabilitySnapshot } from "./inventory-ledger";
import {
  evaluateDeterministicQuote,
  type ApprovedOverrideInput,
  type DeterministicQuote,
  type PackageComponentInput,
  type RatePlanPricingInput,
  type RateRuleInput,
  type RestrictionInput,
  type TaxRuleInput,
  type TaxTier,
} from "./pricing-engine";

const isoDateField = z
  .string()
  .trim()
  .refine((v) => {
    try {
      assertIsoDate(v);
      return true;
    } catch {
      return false;
    }
  }, "Invalid ISO date (YYYY-MM-DD)");

const nonNegMinor = z.coerce.number().int().min(0);
const signedInt = z.coerce.number().int();

export const createRatePlanSchema = z.object({
  roomTypeId: z.string().uuid(),
  code: z.string().trim().min(1).max(60),
  name: z.string().trim().min(2).max(160),
  currencyCode: z
    .string()
    .trim()
    .refine(isValidIso4217Currency, "Invalid ISO 4217 currency")
    .transform((c) => c.toUpperCase())
    .optional(),
  mealPlan: z
    .enum([
      "room_only",
      "bed_and_breakfast",
      "half_board",
      "full_board",
      "all_inclusive",
      "custom",
    ])
    .default("room_only"),
  channelScope: z
    .enum(["all", "direct", "ota", "corporate", "wholesaler", "member"])
    .default("all"),
  pricingMode: z
    .enum(["tax_exclusive", "tax_inclusive"])
    .default("tax_exclusive"),
  pricingBasis: z.enum(["per_room", "per_person"]).default("per_room"),
  occupancyGuestBasis: z
    .enum(["adults_only", "total_guests"])
    .default("adults_only"),
  parentRatePlanId: z.string().uuid().nullable().optional(),
  derivedAdjustmentType: z
    .enum(["fixed_minor", "percent_bps"])
    .nullable()
    .optional(),
  derivedAdjustmentValue: signedInt.default(0),
  baseRateMinor: nonNegMinor,
  extraAdultFeeMinor: nonNegMinor.default(0),
  childFeeMinor: nonNegMinor.default(0),
  infantFeeMinor: nonNegMinor.default(0),
  extraBedFeeMinor: nonNegMinor.default(0),
  ageBandFees: z
    .array(
      z.object({
        minAge: z.number().int().min(0).max(120),
        maxAge: z.number().int().min(0).max(120),
        feeMinor: nonNegMinor,
      }),
    )
    .max(12)
    .default([]),
  occupancyPricing: z.record(z.string(), nonNegMinor).default({}),
  cancellationPolicy: z.record(z.string(), z.unknown()).default({}),
});

export const updateRatePlanSchema = z.object({
  ratePlanId: z.string().uuid(),
  name: z.string().trim().min(2).max(160).optional(),
  mealPlan: z
    .enum([
      "room_only",
      "bed_and_breakfast",
      "half_board",
      "full_board",
      "all_inclusive",
      "custom",
    ])
    .optional(),
  channelScope: z
    .enum(["all", "direct", "ota", "corporate", "wholesaler", "member"])
    .optional(),
  pricingMode: z.enum(["tax_exclusive", "tax_inclusive"]).optional(),
  pricingBasis: z.enum(["per_room", "per_person"]).optional(),
  occupancyGuestBasis: z.enum(["adults_only", "total_guests"]).optional(),
  baseRateMinor: nonNegMinor.optional(),
  extraAdultFeeMinor: nonNegMinor.optional(),
  childFeeMinor: nonNegMinor.optional(),
  infantFeeMinor: nonNegMinor.optional(),
  extraBedFeeMinor: nonNegMinor.optional(),
  ageBandFees: z
    .array(
      z.object({
        minAge: z.number().int().min(0).max(120),
        maxAge: z.number().int().min(0).max(120),
        feeMinor: nonNegMinor,
      }),
    )
    .max(12)
    .optional(),
  occupancyPricing: z.record(z.string(), nonNegMinor).optional(),
  cancellationPolicy: z.record(z.string(), z.unknown()).optional(),
  isActive: z.boolean().optional(),
});

export const createRateRuleSchema = z
  .object({
    ratePlanId: z.string().uuid(),
    ruleType: z.enum([
      "seasonal",
      "weekend",
      "holiday",
      "event",
      "date_override",
    ]),
    name: z.string().trim().min(1).max(160),
    startDate: isoDateField,
    endDate: isoDateField,
    daysOfWeek: z
      .array(z.number().int().min(0).max(6))
      .min(1)
      .max(7)
      .default([0, 1, 2, 3, 4, 5, 6]),
    adjustmentMode: z.enum(["absolute_minor", "delta_minor", "percent_bps"]),
    adjustmentValue: signedInt,
    priority: z.coerce.number().int().min(-1000).max(1000).default(0),
  })
  .refine(
    (v) => calendarDaysBetween(v.startDate, v.endDate) >= 0,
    "endDate must be >= startDate",
  );

export const copyRateRulesSchema = z.object({
  sourceRatePlanId: z.string().uuid(),
  targetRatePlanId: z.string().uuid(),
  deltaMinor: signedInt.default(0),
});

export const createRestrictionSchema = z
  .object({
    roomTypeId: z.string().uuid(),
    ratePlanId: z.string().uuid().nullable().optional(),
    startDate: isoDateField,
    endDate: isoDateField,
    minStay: z.coerce.number().int().min(1).max(365).nullable().optional(),
    maxStay: z.coerce.number().int().min(1).max(365).nullable().optional(),
    closedToArrival: z.boolean().default(false),
    closedToDeparture: z.boolean().default(false),
    stopSell: z.boolean().default(false),
    closedDate: z.boolean().default(false),
    minAdvanceDays: z.coerce
      .number()
      .int()
      .min(0)
      .max(1095)
      .nullable()
      .optional(),
    maxAdvanceDays: z.coerce
      .number()
      .int()
      .min(0)
      .max(1095)
      .nullable()
      .optional(),
  })
  .refine(
    (v) => calendarDaysBetween(v.startDate, v.endDate) >= 0,
    "endDate must be >= startDate",
  );

export const createTaxRuleSchema = z.object({
  code: z.string().trim().min(1).max(40),
  name: z.string().trim().min(2).max(160),
  jurisdiction: z.string().trim().max(80).default(""),
  taxType: z.enum([
    "percentage_bps",
    "fixed_per_night",
    "fixed_per_person_per_night",
    "fixed_per_stay",
    "tiered_percentage_bps",
  ]),
  rateValue: nonNegMinor.default(0),
  tiers: z
    .array(
      z.object({
        minNightlyMinor: nonNegMinor,
        maxNightlyMinor: nonNegMinor.nullable(),
        rateBps: z.number().int().min(0).max(10000),
      }),
    )
    .max(20)
    .default([]),
  inclusionMode: z.enum(["exclusive", "inclusive"]).default("exclusive"),
  isCompound: z.boolean().default(false),
  calculationOrder: z.coerce.number().int().min(0).max(10000).default(100),
  roundingMode: z
    .enum(["half_up", "half_even", "floor", "ceil"])
    .default("half_up"),
  effectiveFrom: isoDateField,
  effectiveTo: isoDateField.nullable().optional(),
});

export const createPackageSchema = z
  .object({
    ratePlanId: z.string().uuid(),
    code: z.string().trim().min(1).max(60),
    name: z.string().trim().min(2).max(160),
    startDate: isoDateField,
    endDate: isoDateField,
    components: z
      .array(
        z.object({
          componentType: z.enum([
            "meal",
            "experience",
            "transport",
            "activity",
            "spa",
            "addon",
          ]),
          name: z.string().trim().min(1).max(160),
          pricingBasis: z.enum([
            "per_stay",
            "per_night",
            "per_person_per_night",
            "per_person_per_stay",
          ]),
          amountMinor: nonNegMinor,
          isTaxable: z.boolean().default(true),
        }),
      )
      .min(1)
      .max(25),
  })
  .refine(
    (v) => calendarDaysBetween(v.startDate, v.endDate) >= 0,
    "endDate must be >= startDate",
  );

export const requestOverrideSchema = z.object({
  ratePlanId: z.string().uuid(),
  stayDate: isoDateField,
  overrideRateMinor: nonNegMinor,
  reason: z.string().trim().min(3).max(400),
});

export const reviewOverrideSchema = z.object({
  overrideId: z.string().uuid(),
  decision: z.enum(["approved", "rejected", "revoked"]),
  reviewNotes: z.string().trim().max(400).default(""),
});

export const otaRateMappingSchema = z.object({
  providerId: z.string().trim().min(1).max(60),
  ratePlanId: z.string().uuid(),
  externalRateId: z.string().trim().min(1).max(120),
  externalRateName: z.string().trim().max(160).default(""),
  mappingStatus: z.enum(["draft", "mapped", "paused"]).default("draft"),
});

export const quotePreviewSchema = z
  .object({
    roomTypeId: z.string().uuid(),
    ratePlanId: z.string().uuid(),
    packageId: z.string().uuid().nullable().optional(),
    checkInDate: isoDateField,
    checkOutDate: isoDateField,
    adults: z.coerce.number().int().min(1).max(100).default(2),
    childrenAges: z
      .array(z.coerce.number().int().min(0).max(25))
      .max(20)
      .default([]),
    infants: z.coerce.number().int().min(0).max(20).default(0),
    extraBeds: z.coerce.number().int().min(0).max(20).default(0),
    roomsRequested: z.coerce.number().int().min(1).max(100).default(1),
  })
  .refine(
    (v) => calendarDaysBetween(v.checkInDate, v.checkOutDate) > 0,
    "checkOutDate must be strictly after checkInDate",
  );

export async function createRatePlan(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  rawInput: unknown,
) {
  const d = createRatePlanSchema.parse(rawInput);
  const prop = (
    await db.query("SELECT currency_code FROM properties WHERE id=$1", [
      propertyId,
    ])
  ).rows[0];
  if (!prop) throw new HttpError(404, "Property not found");
  const propCurrency = prop.currency_code;
  if (!propCurrency) {
    throw new HttpError(
      400,
      "Configure and confirm property ISO 4217 currency before creating rate plans",
    );
  }
  const currencyCode = d.currencyCode ?? propCurrency;
  if (currencyCode !== propCurrency) {
    throw new HttpError(
      400,
      `Cross-currency rate plan rejected: property uses ${propCurrency}, got ${currencyCode}`,
    );
  }
  if (d.parentRatePlanId) {
    const parent = (
      await db.query(
        "SELECT id,currency_code,parent_rate_plan_id FROM rate_plans WHERE id=$1 AND property_id=$2",
        [d.parentRatePlanId, propertyId],
      )
    ).rows[0];
    if (!parent) throw new HttpError(404, "Parent rate plan not found");
    if (parent.currency_code !== currencyCode) {
      throw new HttpError(400, "Derived rate plan must match parent currency");
    }
    if (parent.parent_rate_plan_id) {
      throw new HttpError(
        400,
        "Multi-hop derived rate chains are restricted to single-level derivation for determinism",
      );
    }
    if (!d.derivedAdjustmentType) {
      throw new HttpError(
        400,
        "derivedAdjustmentType is required when parentRatePlanId is set",
      );
    }
  }
  const hasBasisCols = Boolean(
    (
      await db.query(
        `SELECT count(*)::int AS c FROM information_schema.columns
         WHERE table_schema='public' AND table_name='rate_plans'
           AND column_name IN ('pricing_basis','occupancy_guest_basis')`,
      )
    ).rows[0]?.c === 2,
  );
  const row = (
    hasBasisCols
      ? await db.query(
          `INSERT INTO rate_plans(
             property_id,room_type_id,code,name,currency_code,meal_plan,channel_scope,pricing_mode,
             pricing_basis,occupancy_guest_basis,
             parent_rate_plan_id,derived_adjustment_type,derived_adjustment_value,base_rate_minor,
             extra_adult_fee_minor,child_fee_minor,infant_fee_minor,extra_bed_fee_minor,
             age_band_fees,occupancy_pricing,cancellation_policy
           ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21) RETURNING *`,
          [
            propertyId,
            d.roomTypeId,
            d.code,
            d.name,
            currencyCode,
            d.mealPlan,
            d.channelScope,
            d.pricingMode,
            d.pricingBasis,
            d.occupancyGuestBasis,
            d.parentRatePlanId ?? null,
            d.derivedAdjustmentType ?? null,
            d.derivedAdjustmentValue,
            d.baseRateMinor,
            d.extraAdultFeeMinor,
            d.childFeeMinor,
            d.infantFeeMinor,
            d.extraBedFeeMinor,
            JSON.stringify(d.ageBandFees),
            JSON.stringify(d.occupancyPricing),
            JSON.stringify(d.cancellationPolicy),
          ],
        )
      : await db.query(
          `INSERT INTO rate_plans(
             property_id,room_type_id,code,name,currency_code,meal_plan,channel_scope,pricing_mode,
             parent_rate_plan_id,derived_adjustment_type,derived_adjustment_value,base_rate_minor,
             extra_adult_fee_minor,child_fee_minor,infant_fee_minor,extra_bed_fee_minor,
             age_band_fees,occupancy_pricing,cancellation_policy
           ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19) RETURNING *`,
          [
            propertyId,
            d.roomTypeId,
            d.code,
            d.name,
            currencyCode,
            d.mealPlan,
            d.channelScope,
            d.pricingMode,
            d.parentRatePlanId ?? null,
            d.derivedAdjustmentType ?? null,
            d.derivedAdjustmentValue,
            d.baseRateMinor,
            d.extraAdultFeeMinor,
            d.childFeeMinor,
            d.infantFeeMinor,
            d.extraBedFeeMinor,
            JSON.stringify(d.ageBandFees),
            JSON.stringify(d.occupancyPricing),
            JSON.stringify(d.cancellationPolicy),
          ],
        )
  ).rows[0];
  await audit(db, user.id, "rate_plan.create", "rate_plan", row.id);
  return row;
}

export async function updateRatePlan(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  rawInput: unknown,
) {
  const d = updateRatePlanSchema.parse(rawInput);
  const hasBasisCols = Boolean(
    (
      await db.query(
        `SELECT count(*)::int AS c FROM information_schema.columns
         WHERE table_schema='public' AND table_name='rate_plans'
           AND column_name IN ('pricing_basis','occupancy_guest_basis')`,
      )
    ).rows[0]?.c === 2,
  );
  const sets: string[] = ["version = version + 1"];
  const params: unknown[] = [];
  const push = (col: string, val: unknown) => {
    params.push(val);
    sets.push(`${col} = $${params.length}`);
  };
  if (d.name !== undefined) push("name", d.name);
  if (d.mealPlan !== undefined) push("meal_plan", d.mealPlan);
  if (d.channelScope !== undefined) push("channel_scope", d.channelScope);
  if (d.pricingMode !== undefined) push("pricing_mode", d.pricingMode);
  if (hasBasisCols && d.pricingBasis !== undefined)
    push("pricing_basis", d.pricingBasis);
  if (hasBasisCols && d.occupancyGuestBasis !== undefined)
    push("occupancy_guest_basis", d.occupancyGuestBasis);
  if (d.baseRateMinor !== undefined) push("base_rate_minor", d.baseRateMinor);
  if (d.extraAdultFeeMinor !== undefined)
    push("extra_adult_fee_minor", d.extraAdultFeeMinor);
  if (d.childFeeMinor !== undefined) push("child_fee_minor", d.childFeeMinor);
  if (d.infantFeeMinor !== undefined)
    push("infant_fee_minor", d.infantFeeMinor);
  if (d.extraBedFeeMinor !== undefined)
    push("extra_bed_fee_minor", d.extraBedFeeMinor);
  if (d.ageBandFees !== undefined)
    push("age_band_fees", JSON.stringify(d.ageBandFees));
  if (d.occupancyPricing !== undefined)
    push("occupancy_pricing", JSON.stringify(d.occupancyPricing));
  if (d.cancellationPolicy !== undefined)
    push("cancellation_policy", JSON.stringify(d.cancellationPolicy));
  if (d.isActive !== undefined) push("is_active", d.isActive);

  params.push(d.ratePlanId, propertyId);
  const row = (
    await db.query(
      `UPDATE rate_plans SET ${sets.join(", ")}
       WHERE id=$${params.length - 1} AND property_id=$${params.length}
       RETURNING *`,
      params,
    )
  ).rows[0];
  if (!row) throw new HttpError(404, "Rate plan not found");
  await audit(db, user.id, "rate_plan.update", "rate_plan", row.id);
  return row;
}

export async function createRateRule(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  rawInput: unknown,
) {
  const d = createRateRuleSchema.parse(rawInput);
  const row = (
    await db.query(
      `INSERT INTO rate_rules(
         property_id,rate_plan_id,rule_type,name,start_date,end_date,days_of_week,
         adjustment_mode,adjustment_value,priority
       ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
      [
        propertyId,
        d.ratePlanId,
        d.ruleType,
        d.name,
        d.startDate,
        d.endDate,
        d.daysOfWeek,
        d.adjustmentMode,
        d.adjustmentValue,
        d.priority,
      ],
    )
  ).rows[0];
  await db.query(
    "UPDATE rate_plans SET version=version+1 WHERE id=$1 AND property_id=$2",
    [d.ratePlanId, propertyId],
  );
  await audit(db, user.id, "rate_rule.create", "rate_rule", row.id);
  return row;
}

export async function copyRatePlanRules(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  rawInput: unknown,
) {
  const d = copyRateRulesSchema.parse(rawInput);
  const plans = (
    await db.query(
      "SELECT id,currency_code FROM rate_plans WHERE property_id=$1 AND id IN ($2,$3)",
      [propertyId, d.sourceRatePlanId, d.targetRatePlanId],
    )
  ).rows;
  if (plans.length !== 2)
    throw new HttpError(404, "Source or target rate plan not found");
  if (plans[0].currency_code !== plans[1].currency_code) {
    throw new HttpError(400, "Cannot copy rules across different currencies");
  }
  const sourceRules = (
    await db.query(
      `SELECT rule_type,name,to_char(start_date,'YYYY-MM-DD') AS start_date,
              to_char(end_date,'YYYY-MM-DD') AS end_date,days_of_week,
              adjustment_mode,adjustment_value,priority
       FROM rate_rules WHERE property_id=$1 AND rate_plan_id=$2 AND is_active=true`,
      [propertyId, d.sourceRatePlanId],
    )
  ).rows;
  let copied = 0;
  for (const r of sourceRules) {
    const adjusted =
      r.adjustment_mode === "absolute_minor"
        ? Math.max(0, Number(r.adjustment_value) + d.deltaMinor)
        : Number(r.adjustment_value);
    await db.query(
      `INSERT INTO rate_rules(
         property_id,rate_plan_id,rule_type,name,start_date,end_date,days_of_week,
         adjustment_mode,adjustment_value,priority
       ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [
        propertyId,
        d.targetRatePlanId,
        r.rule_type,
        r.name,
        r.start_date,
        r.end_date,
        r.days_of_week,
        r.adjustment_mode,
        adjusted,
        r.priority,
      ],
    );
    copied++;
  }
  await db.query(
    "UPDATE rate_plans SET version=version+1 WHERE id=$1 AND property_id=$2",
    [d.targetRatePlanId, propertyId],
  );
  await audit(db, user.id, "rate_rules.copy", "rate_plan", d.targetRatePlanId);
  return { copied };
}

export async function createRateRestriction(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  rawInput: unknown,
) {
  const d = createRestrictionSchema.parse(rawInput);
  const row = (
    await db.query(
      `INSERT INTO rate_restrictions(
         property_id,room_type_id,rate_plan_id,start_date,end_date,min_stay,max_stay,
         closed_to_arrival,closed_to_departure,stop_sell,closed_date,min_advance_days,max_advance_days
       ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING *`,
      [
        propertyId,
        d.roomTypeId,
        d.ratePlanId ?? null,
        d.startDate,
        d.endDate,
        d.minStay ?? null,
        d.maxStay ?? null,
        d.closedToArrival,
        d.closedToDeparture,
        d.stopSell,
        d.closedDate,
        d.minAdvanceDays ?? null,
        d.maxAdvanceDays ?? null,
      ],
    )
  ).rows[0];
  await audit(
    db,
    user.id,
    "rate_restriction.create",
    "rate_restriction",
    row.id,
  );
  return row;
}

export async function createTaxRule(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  rawInput: unknown,
) {
  const d = createTaxRuleSchema.parse(rawInput);
  const row = (
    await db.query(
      `INSERT INTO tax_rules(
         property_id,code,name,jurisdiction,tax_type,rate_value,tiers,inclusion_mode,
         is_compound,calculation_order,rounding_mode,effective_from,effective_to
       ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING *`,
      [
        propertyId,
        d.code,
        d.name,
        d.jurisdiction,
        d.taxType,
        d.rateValue,
        JSON.stringify(d.tiers),
        d.inclusionMode,
        d.isCompound,
        d.calculationOrder,
        d.roundingMode,
        d.effectiveFrom,
        d.effectiveTo ?? null,
      ],
    )
  ).rows[0];
  await audit(db, user.id, "tax_rule.create", "tax_rule", row.id);
  return row;
}

export async function createPackage(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  rawInput: unknown,
) {
  const d = createPackageSchema.parse(rawInput);
  const plan = (
    await db.query(
      "SELECT id,currency_code FROM rate_plans WHERE id=$1 AND property_id=$2",
      [d.ratePlanId, propertyId],
    )
  ).rows[0];
  if (!plan) throw new HttpError(404, "Rate plan not found");

  const pkg = (
    await db.query(
      `INSERT INTO packages(property_id,rate_plan_id,code,name,currency_code,start_date,end_date)
       VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
      [
        propertyId,
        d.ratePlanId,
        d.code,
        d.name,
        plan.currency_code,
        d.startDate,
        d.endDate,
      ],
    )
  ).rows[0];
  const components = [];
  for (const c of d.components) {
    const comp = (
      await db.query(
        `INSERT INTO package_components(property_id,package_id,component_type,name,pricing_basis,amount_minor,is_taxable)
         VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
        [
          propertyId,
          pkg.id,
          c.componentType,
          c.name,
          c.pricingBasis,
          c.amountMinor,
          c.isTaxable,
        ],
      )
    ).rows[0];
    components.push(comp);
  }
  await audit(db, user.id, "package.create", "package", pkg.id);
  return { package: pkg, components };
}

export async function requestRateOverride(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  rawInput: unknown,
) {
  const d = requestOverrideSchema.parse(rawInput);
  const row = (
    await db.query(
      `INSERT INTO rate_override_requests(property_id,rate_plan_id,stay_date,override_rate_minor,reason,requested_by)
       VALUES($1,$2,$3,$4,$5,$6) RETURNING *`,
      [
        propertyId,
        d.ratePlanId,
        d.stayDate,
        d.overrideRateMinor,
        d.reason,
        user.id,
      ],
    )
  ).rows[0];
  await audit(
    db,
    user.id,
    "rate_override.request",
    "rate_override_request",
    row.id,
  );
  return row;
}

export async function reviewRateOverride(
  db: PoolClient,
  user: Actor,
  role: string,
  propertyId: string,
  rawInput: unknown,
) {
  const d = reviewOverrideSchema.parse(rawInput);
  if (role !== "owner" && user.platform_role !== "super_admin") {
    throw new HttpError(
      403,
      "Only an authorized property owner can approve, reject or revoke rate overrides",
    );
  }
  const row = (
    await db.query(
      `UPDATE rate_override_requests
       SET status=$3,reviewed_by=$4,reviewed_at=now(),review_notes=$5,version=version+1
       WHERE id=$1 AND property_id=$2
       RETURNING *`,
      [d.overrideId, propertyId, d.decision, user.id, d.reviewNotes],
    )
  ).rows[0];
  if (!row) throw new HttpError(404, "Rate override request not found");
  await audit(
    db,
    user.id,
    `rate_override.${d.decision}`,
    "rate_override_request",
    row.id,
  );
  return row;
}

export async function upsertOtaRateMapping(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  rawInput: unknown,
) {
  const d = otaRateMappingSchema.parse(rawInput);
  const provider = await db.query("SELECT id FROM ota_providers WHERE id=$1", [
    d.providerId,
  ]);
  if (!provider.rowCount) throw new HttpError(404, "Unknown OTA provider");
  const row = (
    await db.query(
      `INSERT INTO ota_rate_mappings(property_id,provider_id,rate_plan_id,external_rate_id,external_rate_name,mapping_status)
       VALUES($1,$2,$3,$4,$5,$6)
       ON CONFLICT(property_id,provider_id,external_rate_id)
       DO UPDATE SET rate_plan_id=excluded.rate_plan_id,external_rate_name=excluded.external_rate_name,mapping_status=excluded.mapping_status
       RETURNING *`,
      [
        propertyId,
        d.providerId,
        d.ratePlanId,
        d.externalRateId,
        d.externalRateName,
        d.mappingStatus,
      ],
    )
  ).rows[0];
  await audit(
    db,
    user.id,
    "ota_rate_mapping.upsert",
    "ota_rate_mapping",
    row.id,
  );
  return row;
}

function mapRatePlanRow(
  row: Record<string, unknown>,
  baseOccupancy: number,
): RatePlanPricingInput {
  const occRaw = (row.occupancy_pricing ?? {}) as Record<
    string,
    number | string
  >;
  const occupancyPricing: Record<string, bigint> = {};
  for (const [k, v] of Object.entries(occRaw)) {
    occupancyPricing[k] = BigInt(v);
  }
  const bandsRaw = (row.age_band_fees ?? []) as Array<{
    minAge: number;
    maxAge: number;
    feeMinor: number | string;
  }>;
  return {
    id: String(row.id),
    currencyCode: String(row.currency_code),
    pricingMode: row.pricing_mode as "tax_exclusive" | "tax_inclusive",
    pricingBasis:
      row.pricing_basis === "per_person" ? "per_person" : "per_room",
    occupancyGuestBasis:
      row.occupancy_guest_basis === "total_guests"
        ? "total_guests"
        : "adults_only",
    baseRateMinor: BigInt(String(row.base_rate_minor)),
    baseOccupancy,
    extraAdultFeeMinor: BigInt(String(row.extra_adult_fee_minor ?? 0)),
    childFeeMinor: BigInt(String(row.child_fee_minor ?? 0)),
    infantFeeMinor: BigInt(String(row.infant_fee_minor ?? 0)),
    extraBedFeeMinor: BigInt(String(row.extra_bed_fee_minor ?? 0)),
    occupancyPricing,
    ageBandFees: bandsRaw.map((b) => ({
      minAge: Number(b.minAge),
      maxAge: Number(b.maxAge),
      feeMinor: BigInt(b.feeMinor),
    })),
    derivedAdjustmentType:
      (row.derived_adjustment_type as "fixed_minor" | "percent_bps" | null) ??
      null,
    derivedAdjustmentValue: BigInt(String(row.derived_adjustment_value ?? 0)),
    version: Number(row.version),
  };
}

async function loadPlanRulesAndOverrides(
  db: PoolClient,
  propertyId: string,
  ratePlanId: string,
  checkInDate: string,
  checkOutDate: string,
) {
  const rulesRows = (
    await db.query(
      `SELECT id,rule_type,name,to_char(start_date,'YYYY-MM-DD') AS start_date,
              to_char(end_date,'YYYY-MM-DD') AS end_date,days_of_week,
              adjustment_mode,adjustment_value,priority,version
       FROM rate_rules
       WHERE property_id=$1 AND rate_plan_id=$2 AND is_active=true
         AND start_date <= $4::date AND end_date >= $3::date`,
      [propertyId, ratePlanId, checkInDate, checkOutDate],
    )
  ).rows;
  const rules: RateRuleInput[] = rulesRows.map((r) => ({
    id: String(r.id),
    ruleType: r.rule_type,
    name: String(r.name),
    startDate: String(r.start_date),
    endDate: String(r.end_date),
    daysOfWeek: (r.days_of_week as number[]).map(Number),
    adjustmentMode: r.adjustment_mode,
    adjustmentValue: BigInt(String(r.adjustment_value)),
    priority: Number(r.priority),
    version: Number(r.version),
  }));

  const overrideRows = (
    await db.query(
      `SELECT id,to_char(stay_date,'YYYY-MM-DD') AS stay_date,override_rate_minor,version
       FROM rate_override_requests
       WHERE property_id=$1 AND rate_plan_id=$2 AND status='approved'
         AND stay_date >= $3::date AND stay_date < $4::date`,
      [propertyId, ratePlanId, checkInDate, checkOutDate],
    )
  ).rows;
  const overrides: ApprovedOverrideInput[] = overrideRows.map((o) => ({
    id: String(o.id),
    stayDate: String(o.stay_date),
    overrideRateMinor: BigInt(String(o.override_rate_minor)),
    version: Number(o.version),
  }));

  return { rules, overrides };
}

export async function calculateLiveQuote(
  db: PoolClient,
  propertyId: string,
  rawInput: unknown,
  nowUtc = new Date(),
): Promise<DeterministicQuote> {
  const d = quotePreviewSchema.parse(rawInput);
  const prop = (
    await db.query(
      "SELECT timezone,currency_code FROM properties WHERE id=$1",
      [propertyId],
    )
  ).rows[0];
  if (!prop || !prop.currency_code) {
    throw new HttpError(
      400,
      "Property currency and timezone must be configured",
    );
  }
  const rt = (
    await db.query(
      "SELECT id,base_occupancy FROM room_types WHERE id=$1 AND property_id=$2",
      [d.roomTypeId, propertyId],
    )
  ).rows[0];
  if (!rt) throw new HttpError(404, "Room category not found");

  const planRow = (
    await db.query(
      "SELECT * FROM rate_plans WHERE id=$1 AND property_id=$2 AND room_type_id=$3 AND is_active=true",
      [d.ratePlanId, propertyId, d.roomTypeId],
    )
  ).rows[0];
  if (!planRow) throw new HttpError(404, "Active rate plan not found");

  const ratePlan = mapRatePlanRow(planRow, Number(rt.base_occupancy));
  const { rules, overrides } = await loadPlanRulesAndOverrides(
    db,
    propertyId,
    d.ratePlanId,
    d.checkInDate,
    d.checkOutDate,
  );

  let parentPlan:
    | {
        plan: RatePlanPricingInput;
        rules: RateRuleInput[];
        overrides: ApprovedOverrideInput[];
      }
    | undefined;
  if (planRow.parent_rate_plan_id) {
    const pRow = (
      await db.query(
        "SELECT * FROM rate_plans WHERE id=$1 AND property_id=$2",
        [planRow.parent_rate_plan_id, propertyId],
      )
    ).rows[0];
    if (pRow) {
      const pExtras = await loadPlanRulesAndOverrides(
        db,
        propertyId,
        String(pRow.id),
        d.checkInDate,
        d.checkOutDate,
      );
      parentPlan = {
        plan: mapRatePlanRow(pRow, Number(rt.base_occupancy)),
        rules: pExtras.rules,
        overrides: pExtras.overrides,
      };
    }
  }

  const restrictionRows = (
    await db.query(
      `SELECT id,to_char(start_date,'YYYY-MM-DD') AS start_date,to_char(end_date,'YYYY-MM-DD') AS end_date,
              min_stay,max_stay,closed_to_arrival,closed_to_departure,stop_sell,closed_date,
              min_advance_days,max_advance_days,version
       FROM rate_restrictions
       WHERE property_id=$1 AND room_type_id=$2
         AND (rate_plan_id IS NULL OR rate_plan_id=$3)
         AND start_date <= $5::date AND end_date >= $4::date`,
      [propertyId, d.roomTypeId, d.ratePlanId, d.checkInDate, d.checkOutDate],
    )
  ).rows;
  const restrictions: RestrictionInput[] = restrictionRows.map((r) => ({
    id: String(r.id),
    startDate: String(r.start_date),
    endDate: String(r.end_date),
    minStay: r.min_stay === null ? null : Number(r.min_stay),
    maxStay: r.max_stay === null ? null : Number(r.max_stay),
    closedToArrival: Boolean(r.closed_to_arrival),
    closedToDeparture: Boolean(r.closed_to_departure),
    stopSell: Boolean(r.stop_sell),
    closedDate: Boolean(r.closed_date),
    minAdvanceDays:
      r.min_advance_days === null ? null : Number(r.min_advance_days),
    maxAdvanceDays:
      r.max_advance_days === null ? null : Number(r.max_advance_days),
    version: Number(r.version),
  }));

  const taxRows = (
    await db.query(
      `SELECT id,code,name,tax_type,rate_value,tiers,inclusion_mode,is_compound,
              calculation_order,rounding_mode,
              to_char(effective_from,'YYYY-MM-DD') AS effective_from,
              to_char(effective_to,'YYYY-MM-DD') AS effective_to,version
       FROM tax_rules
       WHERE property_id=$1 AND is_active=true
         AND effective_from <= $3::date AND (effective_to IS NULL OR effective_to >= $2::date)`,
      [propertyId, d.checkInDate, d.checkOutDate],
    )
  ).rows;
  const taxRules: TaxRuleInput[] = taxRows.map((t) => ({
    id: String(t.id),
    code: String(t.code),
    name: String(t.name),
    taxType: t.tax_type,
    rateValue: BigInt(String(t.rate_value)),
    tiers: (
      (t.tiers ?? []) as Array<{
        minNightlyMinor: number | string;
        maxNightlyMinor: number | string | null;
        rateBps: number;
      }>
    ).map((tr): TaxTier => ({
      minNightlyMinor: BigInt(tr.minNightlyMinor),
      maxNightlyMinor:
        tr.maxNightlyMinor === null ? null : BigInt(tr.maxNightlyMinor),
      rateBps: Number(tr.rateBps),
    })),
    inclusionMode: t.inclusion_mode,
    isCompound: Boolean(t.is_compound),
    calculationOrder: Number(t.calculation_order),
    roundingMode: t.rounding_mode,
    effectiveFrom: String(t.effective_from),
    effectiveTo: t.effective_to ? String(t.effective_to) : null,
    version: Number(t.version),
  }));

  let packageInfo:
    | { id: string; version: number; components: PackageComponentInput[] }
    | undefined;
  if (d.packageId) {
    const pkg = (
      await db.query(
        "SELECT id,rate_plan_id,currency_code,version FROM packages WHERE id=$1 AND property_id=$2 AND is_active=true",
        [d.packageId, propertyId],
      )
    ).rows[0];
    if (!pkg || pkg.rate_plan_id !== d.ratePlanId) {
      throw new HttpError(404, "Active package not found for this rate plan");
    }
    const compRows = (
      await db.query(
        "SELECT id,component_type,name,pricing_basis,amount_minor,is_taxable FROM package_components WHERE property_id=$1 AND package_id=$2",
        [propertyId, pkg.id],
      )
    ).rows;
    packageInfo = {
      id: String(pkg.id),
      version: Number(pkg.version),
      components: compRows.map((c) => ({
        id: String(c.id),
        componentType: String(c.component_type),
        name: String(c.name),
        pricingBasis: c.pricing_basis,
        amountMinor: BigInt(String(c.amount_minor)),
        isTaxable: Boolean(c.is_taxable),
      })),
    };
  }

  const snap = await queryAvailabilitySnapshot(
    db,
    propertyId,
    d.roomTypeId,
    d.checkInDate,
    d.checkOutDate,
  );
  const availabilityByDate: Record<
    string,
    { sellableAvailable: number; calendarVersion: number }
  > = {};
  for (const day of snap.days) {
    availabilityByDate[day.stayDate] = {
      sellableAvailable: day.sellableAvailable,
      calendarVersion: day.calendarVersion,
    };
  }

  return evaluateDeterministicQuote({
    propertyId,
    roomTypeId: d.roomTypeId,
    timezone: String(prop.timezone ?? "UTC"),
    currencyCode: String(prop.currency_code),
    checkInDate: d.checkInDate,
    checkOutDate: d.checkOutDate,
    adults: d.adults,
    childrenAges: d.childrenAges,
    infants: d.infants,
    extraBeds: d.extraBeds,
    roomsRequested: d.roomsRequested,
    nowUtc,
    ratePlan,
    parentPlan,
    rules,
    overrides,
    restrictions,
    taxRules,
    packageInfo,
    availabilityByDate,
  });
}

export async function revalidateQuote(
  db: PoolClient,
  propertyId: string,
  rawInput: unknown,
  priorFingerprint: string,
  priorGrandTotalMinor: string,
  nowUtc = new Date(),
) {
  const liveQuote = await calculateLiveQuote(db, propertyId, rawInput, nowUtc);
  const valid =
    liveQuote.eligible &&
    liveQuote.quoteFingerprint === priorFingerprint &&
    liveQuote.grandTotalMinor === priorGrandTotalMinor;
  return {
    valid,
    reason: valid
      ? "valid"
      : !liveQuote.eligible
        ? "ineligible"
        : "stale_quote",
    liveQuote,
  };
}
