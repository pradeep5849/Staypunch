import type { PoolClient } from "pg";
import { z } from "zod";
import { audit } from "../db";
import { addCalendarDays, assertIsoDate } from "../global/time";
import { HttpError, type Actor } from "../security";

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((v) => {
    try {
      assertIsoDate(v);
      return true;
    } catch {
      return false;
    }
  }, "Invalid ISO date");

const budgetSchema = z.object({
  propertyId: z.string().uuid(),
  budgetMonth: z
    .string()
    .regex(/^\d{4}-\d{2}-01$/, "budgetMonth must be YYYY-MM-01"),
  currencyCode: z.string().regex(/^[A-Z]{3}$/),
  targetOccupancyBps: z.coerce.number().int().min(0).max(10000).default(7000),
  targetAdrMinor: z.coerce.bigint().min(BigInt(0)).default(BigInt(0)),
  targetRoomRevenueMinor: z.coerce.bigint().min(BigInt(0)).default(BigInt(0)),
  targetNonRoomRevenueMinor: z.coerce
    .bigint()
    .min(BigInt(0))
    .default(BigInt(0)),
  operatingExpenseMinor: z.coerce.bigint().min(BigInt(0)).default(BigInt(0)),
  notes: z.string().max(1000).default(""),
});

const demandEventSchema = z
  .object({
    propertyId: z.string().uuid(),
    eventName: z.string().trim().min(2).max(140),
    eventKind: z
      .enum([
        "holiday",
        "festival",
        "conference",
        "wedding_season",
        "sports",
        "local_event",
        "low_season",
      ])
      .default("local_event"),
    startDate: isoDate,
    endDate: isoDate,
    demandMultiplierBps: z.coerce
      .number()
      .int()
      .min(5000)
      .max(30000)
      .default(11500),
    notes: z.string().max(1000).default(""),
  })
  .refine(
    (d) => d.endDate >= d.startDate,
    "endDate must be on or after startDate",
  );

const competitorRateSchema = z.object({
  propertyId: z.string().uuid(),
  roomTypeId: z.string().uuid().nullable().optional(),
  competitorName: z.string().trim().min(2).max(120),
  sourceKind: z
    .enum(["manual_verified", "licensed_partner_sandbox"])
    .default("manual_verified"),
  sourceChannel: z.string().trim().min(2).max(48).default("direct"),
  deviceSurface: z
    .enum(["desktop", "mobile_web", "app_android", "app_ios"])
    .default("desktop"),
  taxBasis: z.enum(["tax_exclusive", "tax_inclusive"]).default("tax_exclusive"),
  stayDate: isoDate,
  currencyCode: z.string().regex(/^[A-Z]{3}$/),
  competitorRateMinor: z.coerce.bigint().min(BigInt(0)),
  ourRateMinor: z.coerce.bigint().min(BigInt(0)).default(BigInt(0)),
});

export function classifyRateParitySnapshot(input: {
  sourceChannel: string;
  deviceSurface: "desktop" | "mobile_web" | "app_android" | "app_ios";
  taxBasis: "tax_exclusive" | "tax_inclusive";
  ourRateMinor: bigint;
  competitorRateMinor: bigint;
}): {
  parityGapMinor: bigint;
  classification:
    | "in_parity"
    | "we_undercut_competitor"
    | "likely_ota_app_or_mobile_promo"
    | "verify_tax_basis_mismatch"
    | "actionable_parity_undercut";
  advisory: string;
} {
  const gap = input.ourRateMinor - input.competitorRateMinor;
  if (gap === BigInt(0)) {
    return {
      parityGapMinor: gap,
      classification: "in_parity",
      advisory: "Published rate matches observed rate on this surface.",
    };
  }
  if (gap < BigInt(0)) {
    return {
      parityGapMinor: gap,
      classification: "we_undercut_competitor",
      advisory:
        "Our published rate is lower than the observed competitor/channel rate.",
    };
  }
  if (
    input.deviceSurface === "app_android" ||
    input.deviceSurface === "app_ios" ||
    input.deviceSurface === "mobile_web"
  ) {
    return {
      parityGapMinor: gap,
      classification: "likely_ota_app_or_mobile_promo",
      advisory:
        "Observed undercut is on a mobile/app surface (e.g. OTA app-only or Genius/MMTBlack discount). Verify desktop web parity before adjusting canonical base rates.",
    };
  }
  if (input.taxBasis === "tax_inclusive") {
    return {
      parityGapMinor: gap,
      classification: "verify_tax_basis_mismatch",
      advisory:
        "Observed rate is tax-inclusive. Confirm our published rate is compared on an equivalent tax basis before changing rates.",
    };
  }
  return {
    parityGapMinor: gap,
    classification: "actionable_parity_undercut",
    advisory:
      "Desktop tax-exclusive rate is higher than observed competitor/channel rate; review channel markups or promotions.",
  };
}

const dynamicPricingRuleSchema = z
  .object({
    propertyId: z.string().uuid(),
    roomTypeId: z.string().uuid().nullable().optional(),
    ratePlanId: z.string().uuid().nullable().optional(),
    ruleName: z.string().trim().min(2).max(120),
    fenceKind: z
      .enum([
        "standard",
        "advance_purchase",
        "last_minute",
        "corporate",
        "promo",
        "package",
        "member",
      ])
      .default("standard"),
    minOccupancyBps: z.coerce.number().int().min(0).max(10000).default(0),
    maxOccupancyBps: z.coerce.number().int().min(0).max(10000).default(10000),
    minLeadDays: z.coerce.number().int().min(0).max(730).default(0),
    maxLeadDays: z.coerce.number().int().min(0).max(730).default(365),
    adjustmentBps: z.coerce.number().int().min(-8000).max(20000).default(0),
    adjustmentMinor: z.coerce.bigint().default(BigInt(0)),
    currencyCode: z.string().regex(/^[A-Z]{3}$/),
    minRateMinor: z.coerce.bigint().min(BigInt(0)),
    maxRateMinor: z.coerce.bigint().min(BigInt(0)),
    priority: z.coerce.number().int().min(1).max(1000).default(100),
    isActive: z.boolean().default(true),
  })
  .refine(
    (d) => d.maxOccupancyBps >= d.minOccupancyBps,
    "maxOccupancyBps must be >= minOccupancyBps",
  )
  .refine(
    (d) => d.maxLeadDays >= d.minLeadDays,
    "maxLeadDays must be >= minLeadDays",
  )
  .refine(
    (d) => d.maxRateMinor >= d.minRateMinor,
    "maxRateMinor must be >= minRateMinor",
  );

const generateRecsSchema = z
  .object({
    propertyId: z.string().uuid(),
    roomTypeId: z.string().uuid(),
    ratePlanId: z.string().uuid().nullable().optional(),
    horizonStart: isoDate,
    horizonEnd: isoDate,
  })
  .refine(
    (d) => d.horizonEnd >= d.horizonStart,
    "horizonEnd must be >= horizonStart",
  );

const reviewRecSchema = z
  .object({
    propertyId: z.string().uuid(),
    recommendationId: z.string().uuid(),
    decision: z.enum(["approved", "rejected", "overridden"]),
    overrideRateMinor: z.coerce.bigint().min(BigInt(0)).nullable().optional(),
    reviewNotes: z.string().max(1000).default(""),
  })
  .refine(
    (d) => d.decision !== "overridden" || d.overrideRateMinor != null,
    "overrideRateMinor is required when decision is overridden",
  );

const backtestSchema = z
  .object({
    propertyId: z.string().uuid(),
    horizonStart: isoDate,
    horizonEnd: isoDate,
    predictedOccupancyBps: z.coerce.number().int().min(0).max(10000),
    predictedRevparMinor: z.coerce.bigint().min(BigInt(0)),
  })
  .refine(
    (d) => d.horizonEnd >= d.horizonStart,
    "horizonEnd must be >= horizonStart",
  );

// ─── Pure Deterministic Calculators (Integer Minor Units & Basis Points) ─────

/**
 * Computes Occupancy (bps), ADR, RevPAR, TRevPAR, and GOPPAR (when expense inputs exist)
 * purely in integer minor units (D-010, F-01).
 */
export function computeExtendedHospitalityKpis(input: {
  availableRoomNights: number;
  soldRoomNights: number;
  roomRevenueMinor: bigint;
  nonRoomRevenueMinor: bigint;
  operatingExpenseMinor: bigint | null;
}) {
  const avail = Math.max(0, Math.floor(input.availableRoomNights));
  const sold = Math.max(0, Math.floor(input.soldRoomNights));
  const occupancyBps =
    avail > 0 ? Math.min(10000, Math.round((sold * 10000) / avail)) : 0;
  const adrMinor = sold > 0 ? input.roomRevenueMinor / BigInt(sold) : BigInt(0);
  const revparMinor =
    avail > 0 ? input.roomRevenueMinor / BigInt(avail) : BigInt(0);
  const totalRevenueMinor = input.roomRevenueMinor + input.nonRoomRevenueMinor;
  const trevparMinor =
    avail > 0 ? totalRevenueMinor / BigInt(avail) : BigInt(0);
  const gopparMinor =
    avail > 0 && input.operatingExpenseMinor !== null
      ? (totalRevenueMinor - input.operatingExpenseMinor) / BigInt(avail)
      : null;

  return {
    availableRoomNights: avail,
    soldRoomNights: sold,
    occupancyBps,
    adrMinor,
    revparMinor,
    totalRevenueMinor,
    trevparMinor,
    gopparMinor,
  };
}

/**
 * Deterministic guardrailed dynamic pricing calculation enforcing hard min/max caps (F-06).
 */
export function computeDynamicRateWithGuardrails(input: {
  baseRateMinor: bigint;
  adjustmentBps: number;
  adjustmentMinor: bigint;
  eventMultiplierBps?: number;
  minRateMinor: bigint;
  maxRateMinor: bigint;
}) {
  const afterRule =
    (input.baseRateMinor * BigInt(10000 + input.adjustmentBps)) /
      BigInt(10000) +
    input.adjustmentMinor;
  const eventMult = input.eventMultiplierBps ?? 10000;
  const unclamped = (afterRule * BigInt(eventMult)) / BigInt(10000);
  let recommended = unclamped;
  let capApplied: "none" | "min_cap" | "max_cap" = "none";
  if (recommended < input.minRateMinor) {
    recommended = input.minRateMinor;
    capApplied = "min_cap";
  } else if (recommended > input.maxRateMinor) {
    recommended = input.maxRateMinor;
    capApplied = "max_cap";
  }
  return {
    unclampedRateMinor: unclamped < BigInt(0) ? BigInt(0) : unclamped,
    recommendedRateMinor: recommended,
    capApplied,
  };
}

/**
 * Computes forecast accuracy MAE, MAPE (bps), and drift alert severity (F-09).
 */
export function computeForecastAccuracy(input: {
  predictedMinor: bigint;
  actualMinor: bigint;
}) {
  const diff =
    input.predictedMinor >= input.actualMinor
      ? input.predictedMinor - input.actualMinor
      : input.actualMinor - input.predictedMinor;
  const denom =
    input.actualMinor > BigInt(0)
      ? input.actualMinor
      : input.predictedMinor > BigInt(0)
        ? input.predictedMinor
        : BigInt(1);
  const mapeBps = Number((diff * BigInt(10000)) / denom);
  const alertSeverity: "ok" | "warning" | "critical" =
    mapeBps > 2000 ? "critical" : mapeBps > 1000 ? "warning" : "ok";
  return {
    maeMinor: diff,
    mapeBps,
    alertSeverity,
  };
}

// ─── PostgreSQL Domain Services ───────────────────────────────────────────────

export async function upsertRevenueBudget(
  db: PoolClient,
  user: Actor,
  rawInput: unknown,
) {
  const d = budgetSchema.parse(rawInput);
  const row = (
    await db.query(
      `INSERT INTO revenue_budgets(
         property_id, budget_month, currency_code, target_occupancy_bps,
         target_adr_minor, target_room_revenue_minor, target_non_room_revenue_minor,
         operating_expense_minor, notes, created_by
       )
       VALUES($1,$2::date,$3,$4,$5,$6,$7,$8,$9,$10)
       ON CONFLICT(property_id, budget_month) DO UPDATE SET
         currency_code=EXCLUDED.currency_code,
         target_occupancy_bps=EXCLUDED.target_occupancy_bps,
         target_adr_minor=EXCLUDED.target_adr_minor,
         target_room_revenue_minor=EXCLUDED.target_room_revenue_minor,
         target_non_room_revenue_minor=EXCLUDED.target_non_room_revenue_minor,
         operating_expense_minor=EXCLUDED.operating_expense_minor,
         notes=EXCLUDED.notes
       RETURNING id, property_id, to_char(budget_month,'YYYY-MM-DD') AS budget_month,
                 currency_code, target_occupancy_bps,
                 target_adr_minor::text, target_room_revenue_minor::text,
                 target_non_room_revenue_minor::text, operating_expense_minor::text, notes`,
      [
        d.propertyId,
        d.budgetMonth,
        d.currencyCode,
        d.targetOccupancyBps,
        d.targetAdrMinor.toString(),
        d.targetRoomRevenueMinor.toString(),
        d.targetNonRoomRevenueMinor.toString(),
        d.operatingExpenseMinor.toString(),
        d.notes,
        user.id,
      ],
    )
  ).rows[0];
  await audit(db, user.id, "revenue_budget.saved", "revenue_budgets", row.id);
  return row;
}

export async function createLocalDemandEvent(
  db: PoolClient,
  user: Actor,
  rawInput: unknown,
) {
  const d = demandEventSchema.parse(rawInput);
  const row = (
    await db.query(
      `INSERT INTO local_demand_events(
         property_id, event_name, event_kind, start_date, end_date,
         demand_multiplier_bps, notes, created_by
       )
       VALUES($1,$2,$3,$4::date,$5::date,$6,$7,$8)
       RETURNING id, property_id, event_name, event_kind,
                 to_char(start_date,'YYYY-MM-DD') AS start_date,
                 to_char(end_date,'YYYY-MM-DD') AS end_date,
                 demand_multiplier_bps, notes`,
      [
        d.propertyId,
        d.eventName,
        d.eventKind,
        d.startDate,
        d.endDate,
        d.demandMultiplierBps,
        d.notes,
        user.id,
      ],
    )
  ).rows[0];
  await audit(
    db,
    user.id,
    "local_demand_event.created",
    "local_demand_events",
    row.id,
  );
  return row;
}

export async function recordCompetitorRateSnapshot(
  db: PoolClient,
  user: Actor,
  rawInput: unknown,
) {
  const d = competitorRateSchema.parse(rawInput);
  const parity = classifyRateParitySnapshot({
    sourceChannel: d.sourceChannel,
    deviceSurface: d.deviceSurface,
    taxBasis: d.taxBasis,
    ourRateMinor: d.ourRateMinor,
    competitorRateMinor: d.competitorRateMinor,
  });
  const parityGap = parity.parityGapMinor;
  const taggedChannel =
    d.deviceSurface === "desktop" && d.taxBasis === "tax_exclusive"
      ? d.sourceChannel
      : `${d.sourceChannel}:${d.deviceSurface}:${d.taxBasis === "tax_inclusive" ? "incl" : "excl"}`.slice(
          0,
          48,
        );
  const row = (
    await db.query(
      `INSERT INTO competitor_rate_snapshots(
         property_id, room_type_id, competitor_name, source_kind, source_channel,
         stay_date, currency_code, competitor_rate_minor, our_rate_minor,
         parity_gap_minor, created_by
       )
       VALUES($1,$2,$3,$4,$5,$6::date,$7,$8,$9,$10,$11)
       RETURNING id, property_id, room_type_id, competitor_name, source_kind,
                 source_channel, to_char(stay_date,'YYYY-MM-DD') AS stay_date,
                 currency_code, competitor_rate_minor::text, our_rate_minor::text,
                 parity_gap_minor::text, captured_at`,
      [
        d.propertyId,
        d.roomTypeId ?? null,
        d.competitorName,
        d.sourceKind,
        taggedChannel,
        d.stayDate,
        d.currencyCode,
        d.competitorRateMinor.toString(),
        d.ourRateMinor.toString(),
        parityGap.toString(),
        user.id,
      ],
    )
  ).rows[0];
  await audit(
    db,
    user.id,
    "competitor_rate.recorded",
    "competitor_rate_snapshots",
    row.id,
  );
  return {
    ...row,
    deviceSurface: d.deviceSurface,
    taxBasis: d.taxBasis,
    parityClassification: parity.classification,
    parityAdvisory: parity.advisory,
  };
}

export async function createDynamicPricingRule(
  db: PoolClient,
  user: Actor,
  rawInput: unknown,
) {
  const d = dynamicPricingRuleSchema.parse(rawInput);
  const row = (
    await db.query(
      `INSERT INTO dynamic_pricing_rules(
         property_id, room_type_id, rate_plan_id, rule_name, fence_kind,
         min_occupancy_bps, max_occupancy_bps, min_lead_days, max_lead_days,
         adjustment_bps, adjustment_minor, currency_code, min_rate_minor,
         max_rate_minor, priority, is_active, created_by
       )
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
       RETURNING id, property_id, room_type_id, rate_plan_id, rule_name, fence_kind,
                 min_occupancy_bps, max_occupancy_bps, min_lead_days, max_lead_days,
                 adjustment_bps, adjustment_minor::text, currency_code,
                 min_rate_minor::text, max_rate_minor::text, priority, is_active`,
      [
        d.propertyId,
        d.roomTypeId ?? null,
        d.ratePlanId ?? null,
        d.ruleName,
        d.fenceKind,
        d.minOccupancyBps,
        d.maxOccupancyBps,
        d.minLeadDays,
        d.maxLeadDays,
        d.adjustmentBps,
        d.adjustmentMinor.toString(),
        d.currencyCode,
        d.minRateMinor.toString(),
        d.maxRateMinor.toString(),
        d.priority,
        d.isActive,
        user.id,
      ],
    )
  ).rows[0];
  await audit(
    db,
    user.id,
    "dynamic_pricing_rule.created",
    "dynamic_pricing_rules",
    row.id,
  );
  return row;
}

export async function generateRateRecommendations(
  db: PoolClient,
  user: Actor,
  rawInput: unknown,
) {
  const d = generateRecsSchema.parse(rawInput);
  const prop = (
    await db.query<{
      currency_code: string;
      business_date_iso: string;
    }>(
      "SELECT COALESCE(currency_code,'USD') AS currency_code, to_char(COALESCE(current_business_date,CURRENT_DATE),'YYYY-MM-DD') AS business_date_iso FROM properties WHERE id=$1",
      [d.propertyId],
    )
  ).rows[0];
  if (!prop) throw new HttpError(404, "Property not found");

  const room = (
    await db.query<{ id: string; name: string }>(
      "SELECT id, name FROM room_types WHERE id=$1 AND property_id=$2",
      [d.roomTypeId, d.propertyId],
    )
  ).rows[0];
  if (!room) throw new HttpError(404, "Room category not found");

  const ratePlan = d.ratePlanId
    ? (
        await db.query<{
          id: string;
          base_rate_minor: string;
          currency_code: string;
        }>(
          "SELECT id, base_rate_minor::text, currency_code FROM rate_plans WHERE id=$1 AND property_id=$2",
          [d.ratePlanId, d.propertyId],
        )
      ).rows[0]
    : (
        await db.query<{
          id: string;
          base_rate_minor: string;
          currency_code: string;
        }>(
          "SELECT id, base_rate_minor::text, currency_code FROM rate_plans WHERE property_id=$1 AND (room_type_id=$2 OR room_type_id IS NULL) ORDER BY created_at ASC LIMIT 1",
          [d.propertyId, d.roomTypeId],
        )
      ).rows[0];

  const currencyCode = (
    ratePlan?.currency_code ||
    prop.currency_code ||
    "USD"
  ).toUpperCase();
  const baseRateMinor = ratePlan
    ? BigInt(ratePlan.base_rate_minor)
    : BigInt(10000);

  const rules = (
    await db.query<{
      id: string;
      rule_name: string;
      fence_kind: string;
      min_occupancy_bps: number;
      max_occupancy_bps: number;
      min_lead_days: number;
      max_lead_days: number;
      adjustment_bps: number;
      adjustment_minor: string;
      min_rate_minor: string;
      max_rate_minor: string;
    }>(
      `SELECT id, rule_name, fence_kind, min_occupancy_bps, max_occupancy_bps,
              min_lead_days, max_lead_days, adjustment_bps, adjustment_minor::text,
              min_rate_minor::text, max_rate_minor::text
       FROM dynamic_pricing_rules
       WHERE property_id=$1 AND is_active=true
         AND (room_type_id IS NULL OR room_type_id=$2)
         AND (rate_plan_id IS NULL OR rate_plan_id=$3)
       ORDER BY priority ASC, created_at ASC`,
      [d.propertyId, d.roomTypeId, ratePlan?.id ?? null],
    )
  ).rows;

  const events = (
    await db.query<{
      event_name: string;
      start_date: string;
      end_date: string;
      demand_multiplier_bps: number;
    }>(
      `SELECT event_name, to_char(start_date,'YYYY-MM-DD') AS start_date,
              to_char(end_date,'YYYY-MM-DD') AS end_date, demand_multiplier_bps
       FROM local_demand_events
       WHERE property_id=$1 AND end_date >= $2::date AND start_date <= $3::date`,
      [d.propertyId, d.horizonStart, d.horizonEnd],
    )
  ).rows;

  const calRows = (
    await db.query<{
      stay_date: string;
      total_capacity: number;
      committed_count: number;
      blocked_count: number;
    }>(
      `SELECT to_char(stay_date,'YYYY-MM-DD') AS stay_date,
              total_capacity, committed_count, blocked_count
       FROM inventory_calendar
       WHERE property_id=$1 AND room_type_id=$2
         AND stay_date BETWEEN $3::date AND $4::date`,
      [d.propertyId, d.roomTypeId, d.horizonStart, d.horizonEnd],
    )
  ).rows;
  const calByDate = new Map(calRows.map((c) => [c.stay_date, c]));

  const compRows = (
    await db.query<{
      stay_date: string;
      avg_comp_minor: string;
      sample_count: string;
    }>(
      `SELECT to_char(stay_date,'YYYY-MM-DD') AS stay_date,
              round(avg(competitor_rate_minor))::bigint::text AS avg_comp_minor,
              count(*)::text AS sample_count
       FROM competitor_rate_snapshots
       WHERE property_id=$1 AND currency_code=$2
         AND stay_date BETWEEN $3::date AND $4::date
       GROUP BY stay_date`,
      [d.propertyId, currencyCode, d.horizonStart, d.horizonEnd],
    )
  ).rows;
  const compByDate = new Map(compRows.map((c) => [c.stay_date, c]));

  const created = [];
  let cursor = d.horizonStart;
  let guard = 0;
  while (cursor <= d.horizonEnd && guard < 31) {
    guard += 1;
    const cal = calByDate.get(cursor);
    const sellable = cal
      ? Math.max(0, cal.total_capacity - cal.blocked_count)
      : 0;
    const occBps =
      sellable > 0 && cal
        ? Math.min(10000, Math.round((cal.committed_count * 10000) / sellable))
        : 0;

    const leadDays = Math.max(
      0,
      Math.round(
        (Date.parse(`${cursor}T00:00:00Z`) -
          Date.parse(`${prop.business_date_iso}T00:00:00Z`)) /
          86400000,
      ),
    );

    const matchedRule =
      rules.find(
        (r) =>
          occBps >= r.min_occupancy_bps &&
          occBps <= r.max_occupancy_bps &&
          leadDays >= r.min_lead_days &&
          leadDays <= r.max_lead_days,
      ) ?? null;

    const dayEvents = events.filter(
      (ev) => cursor >= ev.start_date && cursor <= ev.end_date,
    );
    const eventMultBps =
      dayEvents.length > 0
        ? Math.max(...dayEvents.map((ev) => ev.demand_multiplier_bps))
        : 10000;

    const minCap = matchedRule
      ? BigInt(matchedRule.min_rate_minor)
      : (baseRateMinor * BigInt(70)) / BigInt(100);
    const maxCap = matchedRule
      ? BigInt(matchedRule.max_rate_minor)
      : (baseRateMinor * BigInt(200)) / BigInt(100);

    const calc = computeDynamicRateWithGuardrails({
      baseRateMinor,
      adjustmentBps: matchedRule?.adjustment_bps ?? 0,
      adjustmentMinor: matchedRule
        ? BigInt(matchedRule.adjustment_minor)
        : BigInt(0),
      eventMultiplierBps: eventMultBps,
      minRateMinor: minCap,
      maxRateMinor: maxCap,
    });

    const comp = compByDate.get(cursor);
    const confidenceBps =
      6500 +
      (cal ? 1000 : 0) +
      (matchedRule ? 1000 : 0) +
      (comp ? 1000 : 0) +
      (dayEvents.length > 0 ? 500 : 0);

    const rationale = {
      occupancyBps: occBps,
      leadDays,
      matchedRuleName: matchedRule?.rule_name ?? null,
      matchedFenceKind: matchedRule?.fence_kind ?? "standard",
      eventNames: dayEvents.map((e) => e.event_name),
      eventMultiplierBps: eventMultBps,
      competitorAverageMinor: comp?.avg_comp_minor ?? null,
      competitorSamples: comp ? Number(comp.sample_count) : 0,
      unclampedRateMinor: calc.unclampedRateMinor.toString(),
      capApplied: calc.capApplied,
    };

    const row = (
      await db.query(
        `INSERT INTO rate_recommendations(
           property_id, room_type_id, rate_plan_id, rule_id, stay_date,
           currency_code, current_rate_minor, recommended_rate_minor,
           min_cap_minor, max_cap_minor, confidence_bps, rationale, created_by
         )
         VALUES($1,$2,$3,$4,$5::date,$6,$7,$8,$9,$10,$11,$12,$13)
         RETURNING id, property_id, room_type_id, rate_plan_id, rule_id,
                   to_char(stay_date,'YYYY-MM-DD') AS stay_date, currency_code,
                   current_rate_minor::text, recommended_rate_minor::text,
                   min_cap_minor::text, max_cap_minor::text, confidence_bps,
                   rationale, status`,
        [
          d.propertyId,
          d.roomTypeId,
          ratePlan?.id ?? null,
          matchedRule?.id ?? null,
          cursor,
          currencyCode,
          baseRateMinor.toString(),
          calc.recommendedRateMinor.toString(),
          minCap.toString(),
          maxCap.toString(),
          Math.min(10000, confidenceBps),
          JSON.stringify(rationale),
          user.id,
        ],
      )
    ).rows[0];
    created.push(row);
    cursor = addCalendarDays(cursor, 1);
  }

  await audit(
    db,
    user.id,
    "rate_recommendations.generated",
    "rate_recommendations",
    d.propertyId,
  );
  return { count: created.length, recommendations: created };
}

export async function reviewRateRecommendation(
  db: PoolClient,
  user: Actor,
  rawInput: unknown,
) {
  const d = reviewRecSchema.parse(rawInput);
  const existing = (
    await db.query<{
      id: string;
      min_cap_minor: string;
      max_cap_minor: string;
      status: string;
    }>(
      "SELECT id, min_cap_minor::text, max_cap_minor::text, status FROM rate_recommendations WHERE id=$1 AND property_id=$2 FOR UPDATE",
      [d.recommendationId, d.propertyId],
    )
  ).rows[0];
  if (!existing) throw new HttpError(404, "Rate recommendation not found");

  if (d.decision === "overridden" && d.overrideRateMinor != null) {
    const minCap = BigInt(existing.min_cap_minor);
    const maxCap = BigInt(existing.max_cap_minor);
    if (d.overrideRateMinor < minCap || d.overrideRateMinor > maxCap) {
      throw new HttpError(
        400,
        `Override rate must remain within guardrailed bounds [${minCap.toString()}, ${maxCap.toString()}]`,
      );
    }
  }

  const row = (
    await db.query(
      `UPDATE rate_recommendations
       SET status=$3,
           override_rate_minor=$4,
           reviewed_by=$5,
           reviewed_at=now(),
           review_notes=$6
       WHERE id=$1 AND property_id=$2
       RETURNING id, to_char(stay_date,'YYYY-MM-DD') AS stay_date, currency_code,
                 current_rate_minor::text, recommended_rate_minor::text,
                 override_rate_minor::text, min_cap_minor::text, max_cap_minor::text,
                 status, reviewed_by, reviewed_at, review_notes`,
      [
        d.recommendationId,
        d.propertyId,
        d.decision,
        d.decision === "overridden" && d.overrideRateMinor != null
          ? d.overrideRateMinor.toString()
          : null,
        user.id,
        d.reviewNotes,
      ],
    )
  ).rows[0];

  await audit(
    db,
    user.id,
    `rate_recommendation.${d.decision}`,
    "rate_recommendations",
    row.id,
  );
  return row;
}

export async function runForecastBacktest(
  db: PoolClient,
  user: Actor,
  rawInput: unknown,
) {
  const d = backtestSchema.parse(rawInput);
  const prop = (
    await db.query<{ currency_code: string }>(
      "SELECT COALESCE(currency_code,'USD') AS currency_code FROM properties WHERE id=$1",
      [d.propertyId],
    )
  ).rows[0];
  if (!prop) throw new HttpError(404, "Property not found");

  const calAgg = (
    await db.query<{ avail: string; sold: string }>(
      `SELECT COALESCE(SUM(GREATEST(total_capacity - blocked_count, 0)), 0)::text AS avail,
              COALESCE(SUM(committed_count), 0)::text AS sold
       FROM inventory_calendar
       WHERE property_id=$1 AND stay_date BETWEEN $2::date AND $3::date`,
      [d.propertyId, d.horizonStart, d.horizonEnd],
    )
  ).rows[0];
  const revAgg = (
    await db.query<{ room_rev: string }>(
      `SELECT COALESCE(SUM(rr.room_total_minor), 0)::text AS room_rev
       FROM reservation_rooms rr
       JOIN reservations r ON r.id = rr.reservation_id
       WHERE r.property_id=$1 AND r.status IN ('confirmed','checked_in','checked_out')
         AND rr.check_in_date <= $3::date AND rr.check_out_date > $2::date`,
      [d.propertyId, d.horizonStart, d.horizonEnd],
    )
  ).rows[0];

  const avail = Number(calAgg?.avail ?? 0);
  const sold = Number(calAgg?.sold ?? 0);
  const actualOccBps =
    avail > 0 ? Math.min(10000, Math.round((sold * 10000) / avail)) : 0;
  const actualRevpar =
    avail > 0 ? BigInt(revAgg?.room_rev ?? "0") / BigInt(avail) : BigInt(0);

  const acc = computeForecastAccuracy({
    predictedMinor: d.predictedRevparMinor,
    actualMinor: actualRevpar,
  });

  const row = (
    await db.query(
      `INSERT INTO forecast_backtest_runs(
         property_id, horizon_start, horizon_end, currency_code,
         predicted_occupancy_bps, actual_occupancy_bps,
         predicted_revpar_minor, actual_revpar_minor,
         mae_minor, mape_bps, alert_severity, explainability_summary, created_by
       )
       VALUES($1,$2::date,$3::date,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
       RETURNING id, property_id, to_char(horizon_start,'YYYY-MM-DD') AS horizon_start,
                 to_char(horizon_end,'YYYY-MM-DD') AS horizon_end, currency_code,
                 predicted_occupancy_bps, actual_occupancy_bps,
                 predicted_revpar_minor::text, actual_revpar_minor::text,
                 mae_minor::text, mape_bps, alert_severity, model_version,
                 explainability_summary, created_at`,
      [
        d.propertyId,
        d.horizonStart,
        d.horizonEnd,
        prop.currency_code.toUpperCase(),
        d.predictedOccupancyBps,
        actualOccBps,
        d.predictedRevparMinor.toString(),
        actualRevpar.toString(),
        acc.maeMinor.toString(),
        acc.mapeBps,
        acc.alertSeverity,
        JSON.stringify({
          occupancyDeltaBps: actualOccBps - d.predictedOccupancyBps,
          availableRoomNights: avail,
          soldRoomNights: sold,
        }),
        user.id,
      ],
    )
  ).rows[0];
  await audit(
    db,
    user.id,
    "forecast_backtest.recorded",
    "forecast_backtest_runs",
    String(row.id),
  );
  return row;
}

export async function computeRevenueIntelligenceSnapshot(
  db: PoolClient,
  propertyId: string,
  startDate: string,
  endDate: string,
) {
  assertIsoDate(startDate);
  assertIsoDate(endDate);
  const prop = (
    await db.query<{ currency_code: string }>(
      "SELECT COALESCE(currency_code,'USD') AS currency_code FROM properties WHERE id=$1",
      [propertyId],
    )
  ).rows[0];
  if (!prop) throw new HttpError(404, "Property not found");
  const currencyCode = prop.currency_code.toUpperCase();

  // F-01: Extended KPIs (Occupancy, ADR, RevPAR, TRevPAR, GOPPAR).
  const calAgg = (
    await db.query<{ avail: string; sold: string }>(
      `SELECT COALESCE(SUM(GREATEST(total_capacity - blocked_count, 0)), 0)::text AS avail,
              COALESCE(SUM(committed_count), 0)::text AS sold
       FROM inventory_calendar
       WHERE property_id=$1 AND stay_date BETWEEN $2::date AND $3::date`,
      [propertyId, startDate, endDate],
    )
  ).rows[0];
  const revAgg = (
    await db.query<{ room_rev: string; non_room_rev: string }>(
      `SELECT
         COALESCE(SUM(CASE WHEN fl.entry_type='room_charge' AND fl.direction='debit' THEN fl.amount_minor ELSE 0 END), 0)::text AS room_rev,
         COALESCE(SUM(CASE WHEN fl.entry_type IN ('package','extra_fee','early_checkin','late_checkout') AND fl.direction='debit' THEN fl.amount_minor ELSE 0 END), 0)::text AS non_room_rev
       FROM folio_line_items fl
       WHERE fl.property_id=$1 AND fl.currency_code=$2
         AND fl.business_date BETWEEN $3::date AND $4::date`,
      [propertyId, currencyCode, startDate, endDate],
    )
  ).rows[0];
  const resRoomFallback = (
    await db.query<{ total: string }>(
      `SELECT COALESCE(SUM(rr.room_total_minor), 0)::text AS total
       FROM reservation_rooms rr
       JOIN reservations r ON r.id = rr.reservation_id
       WHERE r.property_id=$1 AND r.status IN ('confirmed','checked_in','checked_out')
         AND rr.check_in_date <= $3::date AND rr.check_out_date > $2::date`,
      [propertyId, startDate, endDate],
    )
  ).rows[0];

  const budgetMonth = `${startDate.slice(0, 7)}-01`;
  const budget = (
    await db.query<{
      target_occupancy_bps: number;
      target_room_revenue_minor: string;
      target_non_room_revenue_minor: string;
      operating_expense_minor: string;
    }>(
      `SELECT target_occupancy_bps, target_room_revenue_minor::text,
              target_non_room_revenue_minor::text, operating_expense_minor::text
       FROM revenue_budgets
       WHERE property_id=$1 AND budget_month=$2::date AND currency_code=$3`,
      [propertyId, budgetMonth, currencyCode],
    )
  ).rows[0];

  const folioRoomRev = BigInt(revAgg?.room_rev ?? "0");
  const roomRevenueMinor =
    folioRoomRev > BigInt(0)
      ? folioRoomRev
      : BigInt(resRoomFallback?.total ?? "0");
  const nonRoomRevenueMinor = BigInt(revAgg?.non_room_rev ?? "0");
  const operatingExpenseMinor = budget
    ? BigInt(budget.operating_expense_minor)
    : null;

  const kpis = computeExtendedHospitalityKpis({
    availableRoomNights: Number(calAgg?.avail ?? 0),
    soldRoomNights: Number(calAgg?.sold ?? 0),
    roomRevenueMinor,
    nonRoomRevenueMinor,
    operatingExpenseMinor,
  });

  // F-02: Pickup, pace, lead time, LOS, cancellation & no-show trends.
  const pace = (
    await db.query<{
      total_bookings: string;
      cancelled_count: string;
      no_show_count: string;
      avg_los_days: string;
      avg_lead_days: string;
    }>(
      `SELECT count(DISTINCT r.id)::text AS total_bookings,
              count(DISTINCT r.id) FILTER (WHERE r.status='cancelled')::text AS cancelled_count,
              count(DISTINCT r.id) FILTER (WHERE r.status='no_show')::text AS no_show_count,
              COALESCE(round(avg(GREATEST(rr.check_out_date - rr.check_in_date, 1)), 2), 0)::text AS avg_los_days,
              COALESCE(round(avg(GREATEST(rr.check_in_date - r.created_at::date, 0)), 1), 0)::text AS avg_lead_days
       FROM reservations r
       LEFT JOIN reservation_rooms rr ON rr.reservation_id = r.id
       WHERE r.property_id=$1 AND r.created_at::date BETWEEN $2::date AND $3::date`,
      [propertyId, startDate, endDate],
    )
  ).rows[0];

  // F-08: Channel mix, net revenue after commissions & acquisition cost.
  const channelMix = (
    await db.query<{
      channel: string;
      bookings_count: string;
      gross_minor: string;
      commission_minor: string;
    }>(
      `SELECT COALESCE(NULLIF(r.source_channel,''), r.booking_source) AS channel,
              count(DISTINCT r.id)::text AS bookings_count,
              COALESCE(SUM(rr.room_total_minor), 0)::text AS gross_minor,
              COALESCE(SUM(cp.commission_minor), 0)::text AS commission_minor
       FROM reservations r
       LEFT JOIN reservation_rooms rr ON rr.reservation_id = r.id
       LEFT JOIN channel_commission_payouts cp
         ON cp.property_id = r.property_id AND cp.reservation_id = r.id
       WHERE r.property_id=$1 AND r.status IN ('confirmed','checked_in','checked_out')
         AND rr.check_in_date <= $3::date AND rr.check_out_date > $2::date
       GROUP BY 1
       ORDER BY COALESCE(SUM(rr.room_total_minor), 0) DESC`,
      [propertyId, startDate, endDate],
    )
  ).rows.map((c) => {
    const gross = BigInt(c.gross_minor);
    const comm = BigInt(c.commission_minor);
    return {
      channel: c.channel,
      bookingsCount: Number(c.bookings_count),
      grossMinor: gross.toString(),
      commissionMinor: comm.toString(),
      netRevenueMinor: (gross - comm).toString(),
    };
  });

  // F-07: Daily revenue heatmap + demand event overlays.
  const events = (
    await db.query<{
      id: string;
      event_name: string;
      event_kind: string;
      start_date: string;
      end_date: string;
      demand_multiplier_bps: number;
    }>(
      `SELECT id, event_name, event_kind,
              to_char(start_date,'YYYY-MM-DD') AS start_date,
              to_char(end_date,'YYYY-MM-DD') AS end_date,
              demand_multiplier_bps
       FROM local_demand_events
       WHERE property_id=$1 AND end_date >= $2::date AND start_date <= $3::date
       ORDER BY start_date ASC`,
      [propertyId, startDate, endDate],
    )
  ).rows;

  const heatmap = (
    await db.query<{
      stay_date: string;
      avail: string;
      sold: string;
    }>(
      `SELECT to_char(stay_date,'YYYY-MM-DD') AS stay_date,
              COALESCE(SUM(GREATEST(total_capacity - blocked_count, 0)), 0)::text AS avail,
              COALESCE(SUM(committed_count), 0)::text AS sold
       FROM inventory_calendar
       WHERE property_id=$1 AND stay_date BETWEEN $2::date AND $3::date
       GROUP BY stay_date
       ORDER BY stay_date ASC`,
      [propertyId, startDate, endDate],
    )
  ).rows.map((d) => {
    const avail = Number(d.avail);
    const sold = Number(d.sold);
    const occBps =
      avail > 0 ? Math.min(10000, Math.round((sold * 10000) / avail)) : 0;
    const activeEvents = events
      .filter((e) => d.stay_date >= e.start_date && d.stay_date <= e.end_date)
      .map((e) => e.event_name);
    return {
      stayDate: d.stay_date,
      availableRooms: avail,
      soldRooms: sold,
      occupancyBps: occBps,
      demandBand: occBps >= 8000 ? "high" : occBps >= 5000 ? "medium" : "low",
      events: activeEvents,
    };
  });

  // F-04, F-05, F-06, F-09: Recent competitor snapshots, pricing rules, recommendations, backtest runs.
  const competitors = (
    await db.query(
      `SELECT id, competitor_name, source_kind, source_channel,
              to_char(stay_date,'YYYY-MM-DD') AS stay_date, currency_code,
              competitor_rate_minor::text, our_rate_minor::text, parity_gap_minor::text
       FROM competitor_rate_snapshots
       WHERE property_id=$1
       ORDER BY stay_date DESC, captured_at DESC LIMIT 30`,
      [propertyId],
    )
  ).rows;
  const rules = (
    await db.query(
      `SELECT id, rule_name, fence_kind, min_occupancy_bps, max_occupancy_bps,
              adjustment_bps, adjustment_minor::text, currency_code,
              min_rate_minor::text, max_rate_minor::text, priority, is_active
       FROM dynamic_pricing_rules
       WHERE property_id=$1
       ORDER BY priority ASC, created_at DESC LIMIT 30`,
      [propertyId],
    )
  ).rows;
  const recommendations = (
    await db.query(
      `SELECT id, room_type_id, rate_plan_id, to_char(stay_date,'YYYY-MM-DD') AS stay_date,
              currency_code, current_rate_minor::text, recommended_rate_minor::text,
              override_rate_minor::text, min_cap_minor::text, max_cap_minor::text,
              confidence_bps, rationale, status, review_notes
       FROM rate_recommendations
       WHERE property_id=$1
       ORDER BY stay_date ASC, created_at DESC LIMIT 50`,
      [propertyId],
    )
  ).rows;
  const backtests = (
    await db.query(
      `SELECT id, to_char(horizon_start,'YYYY-MM-DD') AS horizon_start,
              to_char(horizon_end,'YYYY-MM-DD') AS horizon_end, currency_code,
              predicted_occupancy_bps, actual_occupancy_bps,
              predicted_revpar_minor::text, actual_revpar_minor::text,
              mae_minor::text, mape_bps, alert_severity, model_version, created_at
       FROM forecast_backtest_runs
       WHERE property_id=$1
       ORDER BY id DESC LIMIT 20`,
      [propertyId],
    )
  ).rows;

  return {
    currencyCode,
    horizon: { startDate, endDate },
    kpis: {
      availableRoomNights: kpis.availableRoomNights,
      soldRoomNights: kpis.soldRoomNights,
      occupancyBps: kpis.occupancyBps,
      adrMinor: kpis.adrMinor.toString(),
      revparMinor: kpis.revparMinor.toString(),
      totalRevenueMinor: kpis.totalRevenueMinor.toString(),
      trevparMinor: kpis.trevparMinor.toString(),
      gopparMinor:
        kpis.gopparMinor !== null ? kpis.gopparMinor.toString() : null,
    },
    budgetVsActual: budget
      ? {
          budgetMonth,
          targetOccupancyBps: budget.target_occupancy_bps,
          actualOccupancyBps: kpis.occupancyBps,
          targetRoomRevenueMinor: budget.target_room_revenue_minor,
          actualRoomRevenueMinor: roomRevenueMinor.toString(),
          operatingExpenseMinor: budget.operating_expense_minor,
        }
      : null,
    paceTrends: {
      totalBookings: Number(pace?.total_bookings ?? 0),
      cancelledCount: Number(pace?.cancelled_count ?? 0),
      noShowCount: Number(pace?.no_show_count ?? 0),
      avgLosDays: Number(pace?.avg_los_days ?? 0),
      avgLeadDays: Number(pace?.avg_lead_days ?? 0),
    },
    channelMix,
    events,
    heatmap,
    competitors,
    rules,
    recommendations,
    backtests,
  };
}
