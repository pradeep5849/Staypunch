import { containsCardData } from "../card-boundary";
import { createHash } from "node:crypto";
import type { PoolClient } from "pg";
import { z } from "zod";
import { audit } from "../db";
import {
  addCalendarDays,
  assertIsoDate,
  calendarDaysBetween,
} from "../global/time";
import { HttpError, type Actor } from "../security";
import { createGuestProfile } from "../s2/guest-crm";
import {
  cancelReservation,
  createReservation,
  modifyReservation,
} from "../s2/reservation-service";
import type {
  AdapterEnvironment,
  AdapterRouteContext,
  AriDayInstruction,
  AriPushBatch,
  CanonicalInboundReservationEvent,
  ContentSyncPayload,
} from "./adapter-interface";
import {
  resolveConnectivityAdapter,
  resolveRouteAdapter,
} from "./adapter-registry";
import {
  applyChannelCommercialRule,
  getRouteMappingWarnings,
} from "./connectivity-foundation";
import { decryptProviderCredential } from "./credential-vault";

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

export const calendarEdit = z
  .object({
    target: z.string().uuid(),
    from: isoDate,
    to: isoDate,
    rate: z.number().int().positive().max(100000000).optional(),
    minimum: z.number().int().min(1).max(365).optional(),
    maximum: z.number().int().min(1).max(365).optional(),
    stop: z.boolean().optional(),
    cta: z.boolean().optional(),
    ctd: z.boolean().optional(),
    units: z.number().int().min(0).max(10000).optional(),
  })
  .strict()
  .refine(
    (e) =>
      e.from <= e.to &&
      (e.units !== undefined
        ? Object.keys(e).length === 4
        : Object.keys(e).length > 3),
    "Choose dates and either a room allotment or rate changes",
  );

// Calendar overrides inherit the current effective channel rule. Serialize
// concurrent edits and enqueue the rebuilt PMS snapshot in this transaction.
async function saveCalendar(
  db: PoolClient,
  user: Actor,
  d: z.infer<typeof ariSyncSchema>,
  channel: string,
) {
  await db.query(
    "SELECT id FROM property_channel_routes WHERE property_id=$1 AND id=$2 FOR UPDATE",
    [d.propertyId, d.routeId],
  );
  const dirty = new Set<string>();
  for (const edit of d.edits ?? []) {
    const stock = edit.units !== undefined;
    if (
      stock !== (d.operationType === "ari_availability") ||
      edit.from < d.horizonStart ||
      edit.to > d.horizonEnd ||
      (!stock && d.operationType !== "ari_restrictions")
    )
      throw new HttpError(400, "Invalid calendar scope");
    const targets = await db.query(
      `SELECT rp.id,rp.base_rate_minor,rp.room_type_id,m.external_rate_id,rt.units
 FROM channel_rate_mappings m JOIN rate_plans rp ON rp.id=m.rate_plan_id AND rp.property_id=m.property_id
 JOIN channel_room_mappings r ON r.room_type_id=rp.room_type_id AND r.route_id=m.route_id AND r.property_id=m.property_id
 JOIN room_types rt ON rt.id=rp.room_type_id
 WHERE m.property_id=$1 AND m.route_id=$2 AND m.mapping_status='mapped' AND r.mapping_status='mapped' AND ${stock ? "r" : "m"}.id=$3`,
      [d.propertyId, d.routeId, edit.target],
    );
    if (!targets.rowCount) throw new HttpError(400, "Unknown mapped target");
    for (const plan of targets.rows) {
      if (stock && edit.units! > plan.units)
        throw new HttpError(400, "Allotment exceeds room count");
      for (let day = edit.from; day <= edit.to; day = addCalendarDays(day, 1)) {
        const key = plan.external_rate_id + day;
        if (dirty.has(key) || dirty.size >= 3000)
          throw new HttpError(400, "Overlapping or oversized batch");
        dirty.add(key);
      }
      const args = [
        d.propertyId,
        d.routeId,
        plan.room_type_id,
        plan.id,
        edit.from,
        edit.to,
      ];
      await db.query(
        `INSERT INTO channel_commercial_rules(property_id,route_id,room_type_id,rate_plan_id,start_date,end_date,channel_id,created_by,rule_name,priority,markup_bps,fixed_adjustment_minor,commission_deduction_bps,min_los_override,max_los_override,stop_sell,closed_to_arrival,closed_to_departure,wholesale_allocation_cap)
 SELECT $1,$2,$3,$4,day,day,$7,$8,'Channel calendar',1,
 CASE WHEN $9::bigint IS NULL THEN coalesce(old.markup_bps,0) ELSE 0 END,
 coalesce($9,old.fixed_adjustment_minor,0),
 CASE WHEN $9 IS NULL THEN coalesce(old.commission_deduction_bps,0) ELSE 0 END,
 coalesce($10,old.min_los_override),coalesce($11,old.max_los_override),coalesce($12,old.stop_sell,false),coalesce($13,old.closed_to_arrival,false),coalesce($14,old.closed_to_departure,false),coalesce($15,old.wholesale_allocation_cap)
 FROM generate_series($5::date::timestamp,$6::date::timestamp,interval '1 day') day
 LEFT JOIN LATERAL (SELECT * FROM channel_commercial_rules WHERE property_id=$1 AND route_id=$2 AND is_active AND (room_type_id IS NULL OR room_type_id=$3) AND (rate_plan_id IS NULL OR rate_plan_id=$4) AND day BETWEEN start_date AND end_date ORDER BY priority,created_at LIMIT 1) old ON true`,
        [
          ...args,
          channel,
          user.id,
          edit.rate === undefined
            ? null
            : edit.rate - Number(plan.base_rate_minor),
          edit.minimum,
          edit.maximum,
          edit.stop,
          edit.cta,
          edit.ctd,
          edit.units,
        ],
      );
      await db.query(
        `UPDATE channel_commercial_rules SET is_active=false WHERE property_id=$1 AND route_id=$2 AND room_type_id=$3 AND rate_plan_id=$4 AND start_date BETWEEN $5 AND $6 AND is_active AND priority=1 AND rule_name='Channel calendar' AND created_at<transaction_timestamp()`,
        args,
      );
    }
  }
  return dirty;
}

const ariSyncSchema = z
  .object({
    propertyId: z.string().uuid(),
    routeId: z.string().uuid(),
    edits: z.array(calendarEdit).min(1).max(32).optional(),
    horizonStart: isoDate,
    horizonEnd: isoDate,
    operationType: z
      .enum([
        "ari_availability",
        "ari_rates",
        "ari_restrictions",
        "ari_full_sync",
        "stop_sell",
      ])
      .default("ari_full_sync"),
    idempotencyKey: z.string().trim().min(6).max(160),
  })
  .refine(
    (d) => d.horizonEnd >= d.horizonStart,
    "horizonEnd must be >= horizonStart",
  );

const contentSyncSchema = z.object({
  propertyId: z.string().uuid(),
  routeId: z.string().uuid(),
  description: z.string().trim().max(4000).default(""),
  idempotencyKey: z.string().trim().min(6).max(160),
});

const processOutboxSchema = z.object({
  propertyId: z.string().uuid(),
  routeId: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

const inboundEventSchema = z.object({
  propertyId: z.string().uuid(),
  routeId: z.string().uuid(),
  deliveryMode: z.enum(["webhook", "polling"]).default("webhook"),
  signatureHeader: z.string().nullable().optional(),
  payload: z.unknown(),
});

const migrationSchema = z.object({
  propertyId: z.string().uuid(),
  fromRouteId: z.string().uuid(),
  toRouteId: z.string().uuid(),
  horizonStart: isoDate.optional(),
  horizonEnd: isoDate.optional(),
  notes: z.string().max(1000).default(""),
});

const reconcileSchema = z
  .object({
    propertyId: z.string().uuid(),
    routeId: z.string().uuid(),
    horizonStart: isoDate,
    horizonEnd: isoDate,
    reconciliationType: z
      .enum([
        "ari_extranet_compare",
        "reservation_parity",
        "commission_payout",
        "migration_cutover",
      ])
      .default("ari_extranet_compare"),
    autoReplay: z.boolean().default(false),
  })
  .refine(
    (d) => d.horizonEnd >= d.horizonStart,
    "horizonEnd must be >= horizonStart",
  );

const payoutReconcileSchema = z.object({
  propertyId: z.string().uuid(),
  payoutId: z.string().uuid(),
  actualPayoutMinor: z.coerce.bigint(),
  payoutReference: z.string().trim().min(2).max(120),
});

function sha256Json(value: unknown): string {
  return createHash("sha256")
    .update(JSON.stringify(value), "utf8")
    .digest("hex");
}

/**
 * Pure deterministic exponential backoff calculator (E-05):
 * 30s, 60s, 120s, 240s, 480s ... capped at 3600s (1 hour).
 */
export function computeRetryBackoffSeconds(attemptNumber: number): number {
  const clamped = Math.max(1, Math.min(attemptNumber, 10));
  return Math.min(3600, 30 * 2 ** (clamped - 1));
}

async function loadRouteContext(
  db: PoolClient,
  propertyId: string,
  routeId: string,
) {
  const row = (
    await db.query<{
      id: string;
      property_id: string;
      channel_id: string;
      connectivity_provider_id: string;
      environment_mode: AdapterEnvironment;
      route_status: string;
      external_property_id: string;
      sync_mode: string;
      polling_cursor: string | null;
      currency_code: string | null;
      timezone: string | null;
      current_business_date: string | null;
      property_name: string;
      supports_content_sync: boolean;
    }>(
      `SELECT r.id, r.property_id, r.channel_id, r.connectivity_provider_id,
              r.environment_mode, r.route_status, r.external_property_id,
              r.sync_mode, r.polling_cursor,
              p.currency_code, p.timezone,
              to_char(p.current_business_date,'YYYY-MM-DD') AS current_business_date,
              p.name AS property_name,
              c.supports_content_sync
       FROM property_channel_routes r
       JOIN properties p ON p.id = r.property_id
       JOIN ota_channels c ON c.id = r.channel_id
       WHERE r.id=$1 AND r.property_id=$2`,
      [routeId, propertyId],
    )
  ).rows[0];
  if (!row) throw new HttpError(404, "Property channel route not found");

  const ctx: AdapterRouteContext = {
    propertyId: row.property_id,
    routeId: row.id,
    channelId: row.channel_id,
    connectivityProviderId: row.connectivity_provider_id,
    externalPropertyId: row.external_property_id || row.property_id,
    environmentMode: row.environment_mode,
    currencyCode: row.currency_code || "USD",
    timezone: row.timezone || "UTC",
  };
  return { row, ctx };
}

/**
 * Computes canonical ARI instructions for a route across [horizonStart, horizonEnd]
 * strictly from StayPunch360's canonical inventory_calendar, rate_plans, mappings, and
 * per-channel commercial rules (D-013: StayPunch360 is the single source of truth).
 */
export async function buildCanonicalAriInstructions(
  db: PoolClient,
  propertyId: string,
  routeId: string,
  horizonStart: string,
  horizonEnd: string,
  forceStopSell = false,
): Promise<AriDayInstruction[]> {
  const days = calendarDaysBetween(horizonStart, horizonEnd) + 1;
  if (days < 1 || days > 730) {
    throw new HttpError(
      400,
      "ARI horizon must be between 1 and 730 calendar days (supports 500-730 day full OTA horizons)",
    );
  }

  const roomMappings = (
    await db.query<{
      room_type_id: string;
      external_room_id: string;
      default_allotment: number | null;
      base_units: number;
    }>(
      `SELECT m.room_type_id, m.external_room_id, m.default_allotment, rt.units AS base_units
       FROM channel_room_mappings m
       JOIN room_types rt ON rt.id = m.room_type_id
       WHERE m.property_id=$1 AND m.route_id=$2 AND m.mapping_status='mapped'
       ORDER BY m.external_room_id`,
      [propertyId, routeId],
    )
  ).rows;
  if (roomMappings.length === 0) return [];

  const rateMappings = (
    await db.query<{
      rate_plan_id: string;
      room_type_id: string;
      external_rate_id: string;
      currency_code: string;
      base_rate_minor: string;
    }>(
      `SELECT m.rate_plan_id, rp.room_type_id, m.external_rate_id,
              m.currency_code, rp.base_rate_minor::text
       FROM channel_rate_mappings m
       JOIN rate_plans rp ON rp.id = m.rate_plan_id
       WHERE m.property_id=$1 AND m.route_id=$2 AND m.mapping_status='mapped'
       ORDER BY m.external_rate_id`,
      [propertyId, routeId],
    )
  ).rows;

  const calendarRows = (
    await db.query<{
      room_type_id: string;
      stay_date: string;
      total_capacity: number;
      blocked_count: number;
      committed_count: number;
      held_count: number;
    }>(
      `SELECT room_type_id, to_char(stay_date,'YYYY-MM-DD') AS stay_date,
              total_capacity, blocked_count, committed_count, held_count
       FROM inventory_calendar
       WHERE property_id=$1 AND stay_date BETWEEN $2::date AND $3::date`,
      [propertyId, horizonStart, horizonEnd],
    )
  ).rows;
  const calByRoomDate = new Map(
    calendarRows.map((r) => [`${r.room_type_id}:${r.stay_date}`, r]),
  );

  const rules = (
    await db.query<{
      room_type_id: string | null;
      rate_plan_id: string | null;
      markup_bps: number;
      fixed_adjustment_minor: string;
      commission_deduction_bps: number;
      min_los_override: number | null;
      max_los_override: number | null;
      closed_to_arrival: boolean;
      closed_to_departure: boolean;
      stop_sell: boolean;
      wholesale_allocation_cap: number | null;
      start_date: string;
      end_date: string;
      priority: number;
      rule_name: string;
    }>(
      `SELECT rule_name,room_type_id, rate_plan_id, markup_bps, fixed_adjustment_minor::text,
              commission_deduction_bps, min_los_override, max_los_override,
              closed_to_arrival, closed_to_departure, stop_sell,
              wholesale_allocation_cap,
              to_char(start_date,'YYYY-MM-DD') AS start_date,
              to_char(end_date,'YYYY-MM-DD') AS end_date,
              priority
       FROM channel_commercial_rules
       WHERE property_id=$1 AND route_id=$2 AND is_active=true
         AND start_date <= $4::date AND end_date >= $3::date
       ORDER BY priority ASC, created_at ASC`,
      [propertyId, routeId, horizonStart, horizonEnd],
    )
  ).rows;

  const propCurrency =
    (
      await db.query<{ currency_code: string | null }>(
        "SELECT currency_code FROM properties WHERE id=$1",
        [propertyId],
      )
    ).rows[0]?.currency_code || "USD";

  const instructions: AriDayInstruction[] = [];
  for (let offset = 0; offset < days; offset++) {
    const stayDate = addCalendarDays(horizonStart, offset);
    for (const rm of roomMappings) {
      const cal = calByRoomDate.get(`${rm.room_type_id}:${stayDate}`);
      let avail = cal
        ? Math.max(
            0,
            cal.total_capacity -
              cal.blocked_count -
              cal.committed_count -
              cal.held_count,
          )
        : Math.max(0, rm.base_units);
      if (rm.default_allotment !== null) {
        avail = Math.min(avail, rm.default_allotment);
      }

      const matchingRates = rateMappings.filter(
        (r) => r.room_type_id === rm.room_type_id,
      );
      const rateTargets =
        matchingRates.length > 0
          ? matchingRates
          : [
              {
                rate_plan_id: null as string | null,
                room_type_id: rm.room_type_id,
                external_rate_id: undefined as string | undefined,
                currency_code: propCurrency,
                base_rate_minor: undefined as string | undefined,
              },
            ];

      for (const rt of rateTargets) {
        const rule = rules.find(
          (r) =>
            stayDate >= r.start_date &&
            stayDate <= r.end_date &&
            (r.room_type_id === null || r.room_type_id === rm.room_type_id) &&
            (r.rate_plan_id === null || r.rate_plan_id === rt.rate_plan_id),
        );

        let effectiveAvail = avail;
        if (rule?.wholesale_allocation_cap != null) {
          effectiveAvail = Math.min(
            effectiveAvail,
            rule.wholesale_allocation_cap,
          );
        }
        const stopSell = forceStopSell || Boolean(rule?.stop_sell);
        if (
          stopSell &&
          (forceStopSell || rule?.rule_name !== "Channel calendar")
        )
          effectiveAvail = 0;

        let rateMinor: string | undefined = rt.base_rate_minor;
        if (rateMinor !== undefined && rule) {
          rateMinor = applyChannelCommercialRule(BigInt(rateMinor), {
            markupBps: rule.markup_bps,
            fixedAdjustmentMinor: BigInt(rule.fixed_adjustment_minor),
            commissionDeductionBps: rule.commission_deduction_bps,
          }).toString();
        }

        instructions.push({
          stayDate,
          externalRoomId: rm.external_room_id,
          externalRateId: rt.external_rate_id,
          availableUnits: effectiveAvail,
          rateMinor,
          currencyCode: rt.currency_code,
          minLos: rule?.min_los_override ?? null,
          maxLos: rule?.max_los_override ?? null,
          closedToArrival: Boolean(rule?.closed_to_arrival),
          closedToDeparture: Boolean(rule?.closed_to_departure),
          stopSell,
        });
      }
    }
  }
  return instructions;
}

// ─── 1. Outbound ARI & Capability-Gated Content Enqueue (E-01, E-05, E-08, E-10)

export async function enqueueAriHorizonSync(
  db: PoolClient,
  user: Actor,
  rawInput: unknown,
) {
  const d = ariSyncSchema.parse(rawInput);
  // Serialize snapshots before allocating outbox IDs, including concurrent edits.
  await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
    "ari:" + d.routeId,
  ]);
  const { row, ctx } = await loadRouteContext(db, d.propertyId, d.routeId);
  if (!["active_sandbox", "sandbox_testing"].includes(row.route_status)) {
    throw new HttpError(
      409,
      `Route status '${row.route_status}' cannot publish ARI; activate sandbox testing first`,
    );
  }
  const adapter = await resolveRouteAdapter(db, ctx);
  const caps = adapter.discoverCapabilities();
  const days = calendarDaysBetween(d.horizonStart, d.horizonEnd) + 1;
  if (days > caps.maxHorizonDays) {
    throw new HttpError(
      400,
      `Requested horizon (${days}d) exceeds adapter maxHorizonDays (${caps.maxHorizonDays}d)`,
    );
  }

  let dirty: Set<string> | undefined;
  if (d.edits) {
    if (ctx.environmentMode !== "sandbox" || !adapter.supportsCalendarEdits)
      throw new HttpError(403, "Staging calendar unavailable");
    dirty = await saveCalendar(db, user, d, row.channel_id);
  }
  let instructions = await buildCanonicalAriInstructions(
    db,
    d.propertyId,
    d.routeId,
    d.horizonStart,
    d.horizonEnd,
    d.operationType === "stop_sell",
  );
  if (dirty) {
    instructions = instructions.filter((i) =>
      dirty.has(i.externalRateId + i.stayDate),
    );
    if (instructions.length !== dirty.size)
      throw new HttpError(409, "Incomplete calendar mapping");
  }
  const warnings = await getRouteMappingWarnings(db, d.propertyId, d.routeId);
  const payload: AriPushBatch = {
    scope:
      d.operationType === "ari_full_sync"
        ? "full"
        : d.operationType === "ari_availability"
          ? "availability"
          : "restrictions",
    idempotencyKey: d.idempotencyKey,
    horizonStart: d.horizonStart,
    horizonEnd: d.horizonEnd,
    instructions,
  };
  const payloadHash = sha256Json(payload);

  const existing = (
    await db.query(
      "SELECT * FROM channel_sync_outbox WHERE property_id=$1 AND idempotency_key=$2",
      [d.propertyId, d.idempotencyKey],
    )
  ).rows[0];
  if (existing && d.edits)
    throw new HttpError(409, "Calendar batch already saved");
  if (existing) {
    return {
      outbox: existing,
      idempotentReplay: true,
      instructionCount: instructions.length,
      warnings,
      context: ctx,
    };
  }

  if (
    ctx.connectivityProviderId === "channex-staging" &&
    d.operationType === "ari_full_sync"
  ) {
    const recent = await db.query(
      `SELECT 1 FROM channel_sync_outbox WHERE property_id=$1 AND route_id=$2 AND operation_type='ari_full_sync'
      AND (status IN ('pending','retry_scheduled','processing') OR greatest(created_at,processed_at,updated_at)>clock_timestamp()-interval '24 hours') LIMIT 1`,
      [d.propertyId, d.routeId],
    );
    if (recent.rowCount)
      throw new HttpError(409, "Full sync pending or within 24 hours");
  }
  const inserted = (
    await db.query(
      `INSERT INTO channel_sync_outbox(
         property_id, route_id, channel_id, connectivity_provider_id,
         operation_type, idempotency_key, horizon_start, horizon_end,
         payload, payload_sha256, status
       )
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'pending')
       RETURNING *`,
      [
        d.propertyId,
        d.routeId,
        row.channel_id,
        row.connectivity_provider_id,
        d.operationType,
        d.idempotencyKey,
        d.horizonStart,
        d.horizonEnd,
        JSON.stringify(payload),
        payloadHash,
      ],
    )
  ).rows[0];

  await audit(
    db,
    user.id,
    "channel_sync.ari_enqueued",
    "channel_sync_outbox",
    String(inserted.id),
  );
  return {
    outbox: inserted,
    idempotentReplay: false,
    instructionCount: instructions.length,
    warnings,
    context: ctx,
  };
}

export async function enqueueContentSync(
  db: PoolClient,
  user: Actor,
  rawInput: unknown,
) {
  const d = contentSyncSchema.parse(rawInput);
  const { row, ctx } = await loadRouteContext(db, d.propertyId, d.routeId);
  const adapter = await resolveRouteAdapter(db, ctx);
  const caps = adapter.discoverCapabilities();
  if (!row.supports_content_sync || !caps.supportsContentSync) {
    throw new HttpError(
      422,
      `Content/photos/amenities sync is not supported by channel '${row.channel_id}' or provider '${row.connectivity_provider_id}' (E-10)`,
    );
  }

  const amenities = (
    await db.query<{ name: string }>(
      "SELECT name FROM amenities WHERE property_id=$1 ORDER BY name",
      [d.propertyId],
    )
  ).rows.map((a) => a.name);
  const photos = (
    await db.query<{ url: string }>(
      "SELECT url FROM property_images WHERE property_id=$1 ORDER BY sort_order, created_at LIMIT 30",
      [d.propertyId],
    )
  ).rows.map((img) => img.url);

  const payload: ContentSyncPayload = {
    idempotencyKey: d.idempotencyKey,
    propertyName: row.property_name,
    description: d.description,
    amenities,
    photoUrls: photos,
  };
  const inserted = (
    await db.query(
      `INSERT INTO channel_sync_outbox(
         property_id, route_id, channel_id, connectivity_provider_id,
         operation_type, idempotency_key, payload, payload_sha256, status
       )
       VALUES($1,$2,$3,$4,'content_sync',$5,$6,$7,'pending')
       ON CONFLICT(property_id, idempotency_key) DO UPDATE SET updated_at=now()
       RETURNING *`,
      [
        d.propertyId,
        d.routeId,
        row.channel_id,
        row.connectivity_provider_id,
        d.idempotencyKey,
        JSON.stringify(payload),
        sha256Json(payload),
      ],
    )
  ).rows[0];
  await audit(
    db,
    user.id,
    "channel_sync.content_enqueued",
    "channel_sync_outbox",
    String(inserted.id),
  );
  return inserted;
}

// ─── 2. Outbox Processor with Retry Backoff & Dead-Letter Queue (E-05, E-07) ─

export async function processChannelSyncOutbox(
  db: PoolClient,
  user: Actor,
  rawInput: unknown,
  nowUtc = new Date(),
) {
  const d = processOutboxSchema.parse(rawInput);
  const dueRows = (
    await db.query<{
      id: number;
      route_id: string;
      channel_id: string;
      connectivity_provider_id: string;
      operation_type: string;
      payload: Record<string, unknown>;
      attempt_count: number;
      max_attempts: number;
    }>(
      `SELECT id, route_id, channel_id, connectivity_provider_id,
              operation_type, payload, attempt_count, max_attempts
       FROM channel_sync_outbox q
       WHERE property_id=$1
         AND ($2::uuid IS NULL OR route_id=$2::uuid)
         AND status IN ('pending','retry_scheduled')
         AND (q.connectivity_provider_id<>'channex-staging' OR q.operation_type IN ('reservation_ack','content_sync') OR NOT EXISTS (
           SELECT 1 FROM channel_sync_outbox earlier
           WHERE earlier.property_id=q.property_id AND earlier.route_id=q.route_id AND earlier.id<q.id
           AND earlier.operation_type NOT IN ('reservation_ack','content_sync')
           AND earlier.status IN ('pending','retry_scheduled','processing')
         ))
         AND next_retry_at <= $3::timestamptz
       ORDER BY id ASC
       LIMIT $4
       FOR UPDATE SKIP LOCKED`,
      [d.propertyId, d.routeId ?? null, nowUtc.toISOString(), d.limit],
    )
  ).rows;

  const processed: {
    id: number;
    status: string;
    httpStatus: number;
    providerMessageId: string | null;
    errorCode?: string;
  }[] = [];

  for (const item of dueRows) {
    const { ctx } = await loadRouteContext(db, d.propertyId, item.route_id);
    const adapter = await resolveRouteAdapter(db, ctx);

    const nextAttempt = item.attempt_count + 1;
    let res;
    if (item.operation_type === "content_sync") {
      res = await adapter.pushContentUpdate(
        ctx,
        item.payload as unknown as ContentSyncPayload,
      );
    } else if (item.operation_type === "reservation_ack") {
      res = await adapter.acknowledgeReservation(
        ctx,
        String(item.payload.externalReservationId ?? ""),
        String(item.payload.canonicalConfirmationCode ?? ""),
        item.payload.revisionId ? String(item.payload.revisionId) : undefined,
      );
    } else {
      res = await adapter.pushAriUpdate(
        ctx,
        item.payload as unknown as AriPushBatch,
      );
    }

    if (res.accepted) {
      await db.query(
        `UPDATE channel_sync_outbox
         SET status='succeeded',
             attempt_count=$2,
             last_http_status=$3,
             last_latency_ms=$4,
             provider_message_id=$5,
             last_error_code=NULL,
             last_error_message=NULL,
             processed_at=$6::timestamptz
         WHERE id=$1`,
        [
          item.id,
          nextAttempt,
          res.httpStatus,
          res.latencyMs,
          res.providerMessageId,
          nowUtc.toISOString(),
        ],
      );
      await db.query(
        `UPDATE property_channel_routes
         SET last_sync_at=$2::timestamptz,
             last_success_at=$2::timestamptz,
             last_latency_ms=$3,
             consecutive_failures=0,
             last_error_code=NULL,
             last_error_message=NULL
         WHERE id=$1`,
        [item.route_id, nowUtc.toISOString(), res.latencyMs],
      );
      processed.push({
        id: item.id,
        status: "succeeded",
        httpStatus: res.httpStatus,
        providerMessageId: res.providerMessageId,
      });
    } else {
      const shouldDeadLetter =
        !res.retryable || nextAttempt >= item.max_attempts;
      const newStatus = shouldDeadLetter ? "dead_letter" : "retry_scheduled";
      const backoffSec = Math.max(
        computeRetryBackoffSeconds(nextAttempt),
        res.retryAfterSeconds ?? 0,
      );
      const nextRetryIso = new Date(
        Math.max(nowUtc.getTime(), res.retryAfterSeconds ? Date.now() : 0) +
          backoffSec * 1000,
      ).toISOString();

      await db.query(
        `UPDATE channel_sync_outbox
         SET status=$2,
             attempt_count=$3,
             next_retry_at=$4::timestamptz,
             last_http_status=$5,
             last_latency_ms=$6,
             last_error_code=$7,
             last_error_message=$8
         WHERE id=$1`,
        [
          item.id,
          newStatus,
          nextAttempt,
          nextRetryIso,
          res.httpStatus,
          res.latencyMs,
          res.errorCode ?? "DISPATCH_FAILED",
          res.errorMessage ?? "Channel dispatch failed",
        ],
      );
      await db.query(
        `UPDATE property_channel_routes
         SET last_sync_at=$2::timestamptz,
             last_latency_ms=$3,
             consecutive_failures=consecutive_failures+1,
             last_error_code=$4,
             last_error_message=$5
         WHERE id=$1`,
        [
          item.route_id,
          nowUtc.toISOString(),
          res.latencyMs,
          res.errorCode ?? "DISPATCH_FAILED",
          res.errorMessage ?? "Channel dispatch failed",
        ],
      );
      processed.push({
        id: item.id,
        status: newStatus,
        httpStatus: res.httpStatus,
        providerMessageId: null,
        errorCode: res.errorCode,
      });
    }
  }

  if (processed.length > 0) {
    await audit(
      db,
      user.id,
      "channel_sync.batch_processed",
      "property",
      d.propertyId,
    );
  }
  return { processedCount: processed.length, items: processed };
}

export async function replayDeadLetterItem(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  outboxId: number,
) {
  const row = (
    await db.query(
      `UPDATE channel_sync_outbox
       SET status='pending', attempt_count=0, next_retry_at=now(),
           last_error_code=NULL, last_error_message=NULL
       WHERE id=$1 AND property_id=$2 AND status='dead_letter'
       AND (connectivity_provider_id<>'channex-staging' OR operation_type IN ('reservation_ack','content_sync') OR NOT EXISTS (
         SELECT 1 FROM channel_sync_outbox newer WHERE newer.property_id=$2 AND newer.route_id=channel_sync_outbox.route_id
         AND newer.id>$1 AND newer.operation_type NOT IN ('reservation_ack','content_sync')
       ))
       RETURNING *`,
      [outboxId, propertyId],
    )
  ).rows[0];
  if (!row) {
    throw new HttpError(404, "Dead-letter outbox item not found");
  }
  await audit(
    db,
    user.id,
    "channel_sync.dlq_replayed",
    "channel_sync_outbox",
    String(outboxId),
  );
  return row;
}

// ─── 3. Inbound Reservation Intake, Deduplication & Out-of-Order Guard ───────

async function recordInboundWebhookLog(
  db: PoolClient,
  params: {
    propertyId: string;
    routeId: string;
    channelId: string;
    providerId: string;
    deliveryMode: "webhook" | "polling";
    externalEventId: string;
    externalReservationId: string;
    externalRevisionSeq: number;
    eventType: CanonicalInboundReservationEvent["eventType"];
    signatureVerified: boolean;
    outcome:
      | "applied"
      | "duplicate_ignored"
      | "stale_out_of_order_ignored"
      | "rejected"
      | "pending_reconciliation";
    canonicalReservationId: string | null;
  },
) {
  // Only identifiers needed for reconciliation belong in the durable audit.
  const sanitized = {
    eventId: params.externalEventId,
    reservationId: params.externalReservationId,
    revision: params.externalRevisionSeq,
    type: params.eventType,
  };
  return (
    await db.query(
      `INSERT INTO channel_inbound_webhooks(
         property_id, route_id, channel_id, connectivity_provider_id,
         delivery_mode, external_event_id, external_reservation_id,
         external_revision_seq, event_type, signature_verified,
         processing_outcome, canonical_reservation_id, payload_sha256, sanitized_payload
       )
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
       ON CONFLICT(property_id, channel_id, external_event_id) DO NOTHING
       RETURNING *`,
      [
        params.propertyId,
        params.routeId,
        params.channelId,
        params.providerId,
        params.deliveryMode,
        params.externalEventId,
        params.externalReservationId,
        params.externalRevisionSeq,
        params.eventType,
        params.signatureVerified,
        params.outcome,
        params.canonicalReservationId,
        sha256Json(sanitized),
        JSON.stringify(sanitized),
      ],
    )
  ).rows[0];
}

async function resolveStoredWebhookSecret(
  db: PoolClient,
  propertyId: string,
  routeId: string,
): Promise<string> {
  const creds = (
    await db.query<{
      storage_mode: string;
      credential_label: string;
      vault_reference: string | null;
      encrypted_payload: string | null;
      encryption_iv: string | null;
      encryption_tag: string | null;
      key_version: string;
      secret_fingerprint: string;
    }>(
      `SELECT storage_mode, credential_label, vault_reference,
              encrypted_payload, encryption_iv, encryption_tag,
              key_version, secret_fingerprint
       FROM provider_credentials
       WHERE property_id=$1 AND route_id=$2 AND status='active'
       ORDER BY CASE WHEN credential_label='webhook' THEN 0 ELSE 1 END, created_at DESC`,
      [propertyId, routeId],
    )
  ).rows;

  for (const cred of creds) {
    if (
      cred.storage_mode === "encrypted_envelope" &&
      cred.encrypted_payload &&
      cred.encryption_iv &&
      cred.encryption_tag
    ) {
      const fields = decryptProviderCredential({
        encryptedPayload: cred.encrypted_payload,
        encryptionIv: cred.encryption_iv,
        encryptionTag: cred.encryption_tag,
      });
      const candidate =
        fields.webhookSecret ||
        fields.webhook_secret ||
        fields.signingSecret ||
        fields.signing_secret;
      if (candidate && candidate.trim().length > 0) {
        return candidate.trim();
      }
    } else if (
      cred.storage_mode === "vault_ref" &&
      cred.vault_reference &&
      /^STAYPUNCH_OTA_WEBHOOK_[A-Z0-9_]{3,64}$/.test(cred.vault_reference)
    ) {
      const envVal = process.env[cred.vault_reference];
      if (envVal && envVal.trim().length > 0) {
        return envVal.trim();
      }
    }
  }

  throw new HttpError(
    401,
    "Route has no server-stored webhook signing secret configured",
  );
}

export async function ingestInboundChannelEvent(
  db: PoolClient,
  user: Actor,
  rawInput: unknown,
  nowUtc = new Date(),
) {
  const d = inboundEventSchema.parse(rawInput);
  const { row, ctx } = await loadRouteContext(db, d.propertyId, d.routeId);
  const adapter = await resolveRouteAdapter(db, ctx);

  let signatureVerified = false;
  if (d.deliveryMode === "webhook") {
    const serverWebhookSecret = await resolveStoredWebhookSecret(
      db,
      d.propertyId,
      d.routeId,
    );
    const rawStr =
      typeof d.payload === "string" ? d.payload : JSON.stringify(d.payload);
    signatureVerified = adapter.verifyWebhookSignature(
      rawStr,
      d.signatureHeader ?? null,
      serverWebhookSecret,
    );
    if (!signatureVerified) {
      throw new HttpError(401, "Invalid channel webhook HMAC signature");
    }
  } else if (d.deliveryMode === "polling") {
    signatureVerified = true;
  }

  const parsedPayload =
    typeof d.payload === "string" ? JSON.parse(d.payload) : d.payload;
  if (containsCardData(parsedPayload))
    throw new HttpError(400, "Card data is not accepted");
  const evt = adapter.parseInboundWebhook(ctx, parsedPayload);

  const queueAck = async (confirmation: string) => {
    // Enqueue reservation ACK in channel_sync_outbox.
    const ackPayload = {
      ...(adapter.revisionAcknowledgements
        ? { revisionId: evt.externalEventId }
        : {}),
      externalReservationId: evt.externalReservationId,
      canonicalConfirmationCode: confirmation,
    };
    await db.query(
      `INSERT INTO channel_sync_outbox(
           property_id, route_id, channel_id, connectivity_provider_id,
           operation_type, idempotency_key, payload, payload_sha256, status
         )
         VALUES($1,$2,$3,$4,'reservation_ack',$5,$6,$7,'pending')
         ON CONFLICT(property_id, idempotency_key) DO NOTHING`,
      [
        d.propertyId,
        d.routeId,
        row.channel_id,
        row.connectivity_provider_id,
        `ack:${row.channel_id}:${evt.externalReservationId}:${evt.externalRevisionSeq}`,
        JSON.stringify(ackPayload),
        sha256Json(ackPayload),
      ],
    );
  };
  // 1. Exact event deduplication via channel_inbound_webhooks(property_id, channel_id, external_event_id).
  const dupEvent = (
    await db.query(
      `SELECT id, processing_outcome, canonical_reservation_id
       FROM channel_inbound_webhooks
       WHERE property_id=$1 AND channel_id=$2 AND external_event_id=$3`,
      [d.propertyId, row.channel_id, evt.externalEventId],
    )
  ).rows[0];
  if (dupEvent) {
    return {
      outcome: "duplicate_ignored" as const,
      canonicalReservationId: dupEvent.canonical_reservation_id as
        string | null,
      event: evt,
    };
  }

  // 2. Provider-independent external reservation reference check (survives provider migration!).
  const existingRef = (
    await db.query<{
      id: string;
      reservation_id: string;
      last_external_revision_seq: string;
      external_status: string;
    }>(
      `SELECT id, reservation_id, last_external_revision_seq::text, external_status
       FROM external_reservation_refs
       WHERE property_id=$1 AND channel_id=$2 AND external_reservation_id=$3
       FOR UPDATE`,
      [d.propertyId, row.channel_id, evt.externalReservationId],
    )
  ).rows[0];

  // Out-of-order / stale revision protection (E-06): never overwrite newer state with older sequence!
  if (
    existingRef &&
    Number(existingRef.last_external_revision_seq) >= evt.externalRevisionSeq
  ) {
    await recordInboundWebhookLog(db, {
      propertyId: d.propertyId,
      routeId: d.routeId,
      channelId: row.channel_id,
      providerId: row.connectivity_provider_id,
      deliveryMode: d.deliveryMode,
      externalEventId: evt.externalEventId,
      externalReservationId: evt.externalReservationId,
      externalRevisionSeq: evt.externalRevisionSeq,
      eventType: evt.eventType,
      signatureVerified,
      outcome: "stale_out_of_order_ignored",
      canonicalReservationId: existingRef.reservation_id,
    });
    return {
      outcome: "stale_out_of_order_ignored" as const,
      canonicalReservationId: existingRef.reservation_id,
      event: evt,
    };
  }

  // Resolve mapped room & rate on this route.
  const roomMap = (
    await db.query<{ room_type_id: string }>(
      `SELECT room_type_id FROM channel_room_mappings
       WHERE property_id=$1 AND route_id=$2 AND external_room_id=$3 AND mapping_status='mapped'`,
      [d.propertyId, d.routeId, evt.externalRoomId],
    )
  ).rows[0];
  const rateMap = evt.externalRateId
    ? (
        await db.query<{ rate_plan_id: string }>(
          `SELECT rate_plan_id FROM channel_rate_mappings
           WHERE property_id=$1 AND route_id=$2 AND external_rate_id=$3 AND mapping_status='mapped'`,
          [d.propertyId, d.routeId, evt.externalRateId],
        )
      ).rows[0]
    : undefined;

  if (evt.eventType === "reservation_create") {
    // Provider-independent deduplication: if reservation already exists (e.g. from previous provider before migration), do NOT create a second reservation!
    if (existingRef) {
      await db.query(
        `UPDATE external_reservation_refs
         SET last_connectivity_provider_id=$2,
             last_external_revision_seq=$3
         WHERE id=$1`,
        [existingRef.id, row.connectivity_provider_id, evt.externalRevisionSeq],
      );
      await recordInboundWebhookLog(db, {
        propertyId: d.propertyId,
        routeId: d.routeId,
        channelId: row.channel_id,
        providerId: row.connectivity_provider_id,
        deliveryMode: d.deliveryMode,
        externalEventId: evt.externalEventId,
        externalReservationId: evt.externalReservationId,
        externalRevisionSeq: evt.externalRevisionSeq,
        eventType: evt.eventType,
        signatureVerified,
        outcome: "duplicate_ignored",
        canonicalReservationId: existingRef.reservation_id,
      });
      return {
        outcome: "duplicate_ignored" as const,
        canonicalReservationId: existingRef.reservation_id,
        event: evt,
      };
    }

    if (!roomMap) {
      await recordInboundWebhookLog(db, {
        propertyId: d.propertyId,
        routeId: d.routeId,
        channelId: row.channel_id,
        providerId: row.connectivity_provider_id,
        deliveryMode: d.deliveryMode,
        externalEventId: evt.externalEventId,
        externalReservationId: evt.externalReservationId,
        externalRevisionSeq: evt.externalRevisionSeq,
        eventType: evt.eventType,
        signatureVerified,
        outcome: "pending_reconciliation",
        canonicalReservationId: null,
      });
      return {
        outcome: "pending_reconciliation" as const,
        canonicalReservationId: null,
        reason: `Unmapped external room '${evt.externalRoomId}'`,
        event: evt,
      };
    }

    // Create canonical guest + canonical S2 reservation inside SAVEPOINT so inventory conflict becomes pending_reconciliation cleanly.
    const guest = await createGuestProfile(db, user, d.propertyId, {
      firstName: evt.guest.firstName,
      lastName: evt.guest.lastName,
      email: evt.guest.email,
      phone: evt.guest.phone,
    });

    await db.query("SAVEPOINT s4_inbound_create");
    try {
      const created = await createReservation(
        db,
        user,
        d.propertyId,
        {
          primaryGuestId: guest.id,
          bookingSource: "ota",
          sourceChannel: row.channel_id,
          confirmImmediately: true,
          idempotencyKey: `ota:${row.channel_id}:${evt.externalReservationId}`,
          notes:
            evt.notes || `OTA ${row.channel_id} #${evt.externalReservationId}`,
          rooms: [
            {
              roomTypeId: roomMap.room_type_id,
              ratePlanId: rateMap?.rate_plan_id ?? null,
              checkInDate: evt.checkInDate,
              checkOutDate: evt.checkOutDate,
              adults: evt.adults,
              childrenAges: evt.childrenAges,
            },
          ],
        },
        nowUtc,
      );
      await db.query("RELEASE SAVEPOINT s4_inbound_create");

      const gross = BigInt(evt.grossAmountMinor);
      const comm = BigInt(evt.commissionMinor);
      const net = BigInt(evt.netPayoutMinor);
      const commRateBps =
        gross > BigInt(0) ? Number((comm * BigInt(10000)) / gross) : 0;

      await db.query(
        `INSERT INTO external_reservation_refs(
           property_id, channel_id, external_reservation_id, reservation_id,
           origin_connectivity_provider_id, last_connectivity_provider_id,
           last_external_revision_seq, last_event_hash, external_status,
           currency_code, gross_amount_minor, commission_minor, net_payout_minor
         )
         VALUES($1,$2,$3,$4,$5,$5,$6,$7,'confirmed',$8,$9,$10,$11)`,
        [
          d.propertyId,
          row.channel_id,
          evt.externalReservationId,
          created.reservation.id,
          row.connectivity_provider_id,
          evt.externalRevisionSeq,
          sha256Json(evt),
          evt.currencyCode,
          gross.toString(),
          comm.toString(),
          net.toString(),
        ],
      );

      // Record channel commission & payout accrual (E-12).
      await db.query(
        `INSERT INTO channel_commission_payouts(
           property_id, channel_id, reservation_id, external_reservation_id,
           currency_code, gross_booking_minor, commission_rate_bps,
           commission_minor, tax_on_commission_minor, net_payout_minor,
           settlement_status, business_date
         )
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,0,$9,'accrued',$10::date)
         ON CONFLICT(property_id, channel_id, external_reservation_id) DO UPDATE SET
           gross_booking_minor=EXCLUDED.gross_booking_minor,
           commission_rate_bps=EXCLUDED.commission_rate_bps,
           commission_minor=EXCLUDED.commission_minor,
           net_payout_minor=EXCLUDED.net_payout_minor`,
        [
          d.propertyId,
          row.channel_id,
          created.reservation.id,
          evt.externalReservationId,
          evt.currencyCode,
          gross.toString(),
          commRateBps,
          comm.toString(),
          net.toString(),
          row.current_business_date || evt.checkInDate,
        ],
      );

      await queueAck(created.reservation.confirmation_code);
      await recordInboundWebhookLog(db, {
        propertyId: d.propertyId,
        routeId: d.routeId,
        channelId: row.channel_id,
        providerId: row.connectivity_provider_id,
        deliveryMode: d.deliveryMode,
        externalEventId: evt.externalEventId,
        externalReservationId: evt.externalReservationId,
        externalRevisionSeq: evt.externalRevisionSeq,
        eventType: evt.eventType,
        signatureVerified,
        outcome: "applied",
        canonicalReservationId: created.reservation.id,
      });

      return {
        outcome: "applied" as const,
        canonicalReservationId: created.reservation.id as string,
        confirmationCode: created.reservation.confirmation_code as string,
        event: evt,
      };
    } catch (err) {
      await db.query("ROLLBACK TO SAVEPOINT s4_inbound_create");
      await recordInboundWebhookLog(db, {
        propertyId: d.propertyId,
        routeId: d.routeId,
        channelId: row.channel_id,
        providerId: row.connectivity_provider_id,
        deliveryMode: d.deliveryMode,
        externalEventId: evt.externalEventId,
        externalReservationId: evt.externalReservationId,
        externalRevisionSeq: evt.externalRevisionSeq,
        eventType: evt.eventType,
        signatureVerified,
        outcome: "pending_reconciliation",
        canonicalReservationId: null,
      });
      return {
        outcome: "pending_reconciliation" as const,
        canonicalReservationId: null,
        reason: err instanceof Error ? err.message : "Inventory conflict",
        event: evt,
      };
    }
  }

  if (!existingRef) {
    await recordInboundWebhookLog(db, {
      propertyId: d.propertyId,
      routeId: d.routeId,
      channelId: row.channel_id,
      providerId: row.connectivity_provider_id,
      deliveryMode: d.deliveryMode,
      externalEventId: evt.externalEventId,
      externalReservationId: evt.externalReservationId,
      externalRevisionSeq: evt.externalRevisionSeq,
      eventType: evt.eventType,
      signatureVerified,
      outcome: "pending_reconciliation",
      canonicalReservationId: null,
    });
    return {
      outcome: "pending_reconciliation" as const,
      canonicalReservationId: null,
      reason: "External reservation reference not found for modify/cancel",
      event: evt,
    };
  }

  if (evt.eventType === "reservation_modify") {
    const resRoom = (
      await db.query<{ id: string }>(
        "SELECT id FROM reservation_rooms WHERE property_id=$1 AND reservation_id=$2 ORDER BY id LIMIT 1",
        [d.propertyId, existingRef.reservation_id],
      )
    ).rows[0];
    if (!resRoom)
      throw new HttpError(404, "Canonical reservation room not found");

    await modifyReservation(
      db,
      user,
      d.propertyId,
      {
        reservationId: existingRef.reservation_id,
        reservationRoomId: resRoom.id,
        newRoomTypeId: roomMap?.room_type_id,
        newRatePlanId: rateMap?.rate_plan_id,
        newCheckInDate: evt.checkInDate,
        newCheckOutDate: evt.checkOutDate,
        adults: evt.adults,
        reason: `OTA ${row.channel_id} modification rev ${evt.externalRevisionSeq} via ${row.connectivity_provider_id}`,
      },
      nowUtc,
    );

    await db.query(
      `UPDATE external_reservation_refs
       SET last_connectivity_provider_id=$2,
           last_external_revision_seq=$3,
           last_event_hash=$4,
           external_status='modified',
           gross_amount_minor=$5,
           commission_minor=$6,
           net_payout_minor=$7
       WHERE id=$1`,
      [
        existingRef.id,
        row.connectivity_provider_id,
        evt.externalRevisionSeq,
        sha256Json(evt),
        evt.grossAmountMinor,
        evt.commissionMinor,
        evt.netPayoutMinor,
      ],
    );

    await db.query(
      `UPDATE channel_commission_payouts
       SET gross_booking_minor=$3, commission_minor=$4, net_payout_minor=$5
       WHERE property_id=$1 AND channel_id=$2 AND external_reservation_id=$6`,
      [
        d.propertyId,
        row.channel_id,
        evt.grossAmountMinor,
        evt.commissionMinor,
        evt.netPayoutMinor,
        evt.externalReservationId,
      ],
    );

    if (adapter.revisionAcknowledgements)
      await queueAck(existingRef.reservation_id);
    await recordInboundWebhookLog(db, {
      propertyId: d.propertyId,
      routeId: d.routeId,
      channelId: row.channel_id,
      providerId: row.connectivity_provider_id,
      deliveryMode: d.deliveryMode,
      externalEventId: evt.externalEventId,
      externalReservationId: evt.externalReservationId,
      externalRevisionSeq: evt.externalRevisionSeq,
      eventType: evt.eventType,
      signatureVerified,
      outcome: "applied",
      canonicalReservationId: existingRef.reservation_id,
    });
    return {
      outcome: "applied" as const,
      canonicalReservationId: existingRef.reservation_id,
      event: evt,
    };
  }

  // reservation_cancel: atomically cancels canonical reservation & releases S1B inventory!
  await cancelReservation(
    db,
    user,
    d.propertyId,
    existingRef.reservation_id,
    `OTA ${row.channel_id} cancellation rev ${evt.externalRevisionSeq} via ${row.connectivity_provider_id}`,
    nowUtc,
  );
  await db.query(
    `UPDATE external_reservation_refs
     SET last_connectivity_provider_id=$2,
         last_external_revision_seq=$3,
         last_event_hash=$4,
         external_status='cancelled'
     WHERE id=$1`,
    [
      existingRef.id,
      row.connectivity_provider_id,
      evt.externalRevisionSeq,
      sha256Json(evt),
    ],
  );
  if (adapter.revisionAcknowledgements)
    await queueAck(existingRef.reservation_id);
  await recordInboundWebhookLog(db, {
    propertyId: d.propertyId,
    routeId: d.routeId,
    channelId: row.channel_id,
    providerId: row.connectivity_provider_id,
    deliveryMode: d.deliveryMode,
    externalEventId: evt.externalEventId,
    externalReservationId: evt.externalReservationId,
    externalRevisionSeq: evt.externalRevisionSeq,
    eventType: evt.eventType,
    signatureVerified,
    outcome: "applied",
    canonicalReservationId: existingRef.reservation_id,
  });
  return {
    outcome: "applied" as const,
    canonicalReservationId: existingRef.reservation_id,
    event: evt,
  };
}

export async function pollRouteReservations(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  routeId: string,
) {
  const { row, ctx } = await loadRouteContext(db, propertyId, routeId);
  const adapter = await resolveRouteAdapter(db, ctx);
  const polled = await adapter.pollReservations(ctx, row.polling_cursor);
  const outcomes = [];
  for (const evt of polled.events) {
    const res = await ingestInboundChannelEvent(db, user, {
      propertyId,
      routeId,
      deliveryMode: "polling",
      payload: evt,
    });
    outcomes.push(res);
  }
  await db.query(
    `UPDATE property_channel_routes
     SET polling_cursor=$2, last_sync_at=now(), last_success_at=now(), last_latency_ms=$3
     WHERE id=$1`,
    [routeId, polled.nextCursor, polled.latencyMs],
  );
  return {
    polledCount: polled.events.length,
    nextCursor: polled.nextCursor,
    outcomes,
  };
}

// ─── 4. Controlled Provider-to-Provider & Provider-to-Direct Migration (D-013)

export async function executeControlledRouteMigration(
  db: PoolClient,
  user: Actor,
  rawInput: unknown,
) {
  const d = migrationSchema.parse(rawInput);
  if (d.fromRouteId === d.toRouteId) {
    throw new HttpError(400, "Source and destination routes must differ");
  }

  const fromCtx = await loadRouteContext(db, d.propertyId, d.fromRouteId);
  const toCtx = await loadRouteContext(db, d.propertyId, d.toRouteId);

  if (fromCtx.row.channel_id !== toCtx.row.channel_id) {
    throw new HttpError(
      400,
      "Controlled migration requires both routes to belong to the same OTA channel",
    );
  }
  if (fromCtx.row.route_status !== "active_sandbox") {
    throw new HttpError(
      409,
      `Source route must be active_sandbox to migrate (found '${fromCtx.row.route_status}')`,
    );
  }
  if (toCtx.row.route_status === "active_sandbox") {
    throw new HttpError(409, "Target route is already active");
  }

  // Verify target provider sandbox eligibility & registration upfront BEFORE mutating source route.
  const targetProvider = (
    await db.query<{
      id: string;
      provider_kind: string;
      supported_channels: string[];
      certification_status: string;
      sandbox_enabled: boolean;
    }>(
      `SELECT id, provider_kind, supported_channels, certification_status, sandbox_enabled
       FROM connectivity_providers
       WHERE id=$1`,
      [toCtx.row.connectivity_provider_id],
    )
  ).rows[0];
  if (!targetProvider) {
    throw new HttpError(404, "Target connectivity provider not found");
  }
  if (!targetProvider.supported_channels.includes(toCtx.row.channel_id)) {
    throw new HttpError(
      400,
      `Target provider ${toCtx.row.connectivity_provider_id} does not support channel ${toCtx.row.channel_id}`,
    );
  }
  if (
    !targetProvider.sandbox_enabled &&
    targetProvider.provider_kind !== "mock_sandbox"
  ) {
    throw new HttpError(
      409,
      `Target provider ${toCtx.row.connectivity_provider_id} is not sandbox-enabled (${targetProvider.certification_status}); complete provider specification & sandbox certification before migration`,
    );
  }

  resolveConnectivityAdapter(
    toCtx.row.connectivity_provider_id,
    toCtx.row.channel_id,
    toCtx.row.environment_mode,
  );

  // Step 1: Create migration record & place source route into 'migrating_out' (still holding the unique active slot!).
  const mig = (
    await db.query<{ id: string }>(
      `INSERT INTO channel_route_migrations(
         property_id, channel_id, from_route_id, to_route_id,
         status, initiated_by, notes
       )
       VALUES($1,$2,$3,$4,'draining',$5,$6)
       RETURNING id`,
      [
        d.propertyId,
        fromCtx.row.channel_id,
        d.fromRouteId,
        d.toRouteId,
        user.id,
        d.notes,
      ],
    )
  ).rows[0];

  await db.query(
    "UPDATE property_channel_routes SET route_status='migrating_out' WHERE id=$1",
    [d.fromRouteId],
  );

  // Step 2: Drain / cancel any unsent pending outbox items on source route so zero duplicate pushes fire.
  const drained = await db.query(
    `UPDATE channel_sync_outbox
     SET status='cancelled', last_error_code='ROUTE_MIGRATED_OUT',
         last_error_message='Cancelled during controlled provider migration'
     WHERE property_id=$1 AND route_id=$2 AND status IN ('pending','retry_scheduled')`,
    [d.propertyId, d.fromRouteId],
  );
  const outboxDrainedCount = drained.rowCount ?? 0;

  // Step 3: Copy room mappings, rate mappings, and commercial rules to target route (idempotent).
  const copiedRooms = await db.query(
    `INSERT INTO channel_room_mappings(
       property_id, route_id, channel_id, room_type_id, external_room_id,
       external_room_name, max_occupancy_override, default_allotment, mapping_status
     )
     SELECT property_id, $2, channel_id, room_type_id, external_room_id,
            external_room_name, max_occupancy_override, default_allotment, mapping_status
     FROM channel_room_mappings
     WHERE property_id=$1 AND route_id=$3
     ON CONFLICT(route_id, room_type_id) DO NOTHING`,
    [d.propertyId, d.toRouteId, d.fromRouteId],
  );
  const copiedRates = await db.query(
    `INSERT INTO channel_rate_mappings(
       property_id, route_id, channel_id, rate_plan_id, external_rate_id,
       external_rate_name, currency_code, tax_basis, occupancy_basis, mapping_status
     )
     SELECT property_id, $2, channel_id, rate_plan_id, external_rate_id,
            external_rate_name, currency_code, tax_basis, occupancy_basis, mapping_status
     FROM channel_rate_mappings
     WHERE property_id=$1 AND route_id=$3
     ON CONFLICT(route_id, rate_plan_id) DO NOTHING`,
    [d.propertyId, d.toRouteId, d.fromRouteId],
  );
  const copiedRules = await db.query(
    `INSERT INTO channel_commercial_rules(
       property_id, route_id, channel_id, room_type_id, rate_plan_id,
       rule_name, markup_bps, fixed_adjustment_minor, commission_deduction_bps,
       min_los_override, max_los_override, closed_to_arrival, closed_to_departure,
       stop_sell, wholesale_allocation_cap, promo_code_tag,
       start_date, end_date, priority, is_active, created_by
     )
     SELECT property_id, $2, channel_id, room_type_id, rate_plan_id,
            rule_name, markup_bps, fixed_adjustment_minor, commission_deduction_bps,
            min_los_override, max_los_override, closed_to_arrival, closed_to_departure,
            stop_sell, wholesale_allocation_cap, promo_code_tag,
            start_date, end_date, priority, is_active, $4
     FROM channel_commercial_rules
     WHERE property_id=$1 AND route_id=$3 AND is_active=true`,
    [d.propertyId, d.toRouteId, d.fromRouteId, user.id],
  );
  const mappingsCopiedCount =
    (copiedRooms.rowCount ?? 0) +
    (copiedRates.rowCount ?? 0) +
    (copiedRules.rowCount ?? 0);

  // Step 4: Atomic single-transaction cutover (pause source -> activate target; NEVER two active routes!).
  await db.query(
    "UPDATE property_channel_routes SET route_status='paused' WHERE id=$1",
    [d.fromRouteId],
  );
  await db.query(
    `UPDATE property_channel_routes
     SET route_status='active_sandbox', authorized_by=$2, authorized_at=now()
     WHERE id=$1`,
    [d.toRouteId, user.id],
  );

  // Step 5: Seed fresh ARI baseline on target route & record cutover reconciliation.
  const hStart =
    d.horizonStart ||
    toCtx.row.current_business_date ||
    new Date().toISOString().slice(0, 10);
  const hEnd = d.horizonEnd || addCalendarDays(hStart, 7);

  const seedSync = await enqueueAriHorizonSync(db, user, {
    propertyId: d.propertyId,
    routeId: d.toRouteId,
    horizonStart: hStart,
    horizonEnd: hEnd,
    operationType: "ari_full_sync",
    idempotencyKey: `migration-cutover:${mig.id}`,
  });
  await processChannelSyncOutbox(db, user, {
    propertyId: d.propertyId,
    routeId: d.toRouteId,
    limit: 5,
  });

  const rec = await reconcileRouteWithExtranet(db, user, {
    propertyId: d.propertyId,
    routeId: d.toRouteId,
    horizonStart: hStart,
    horizonEnd: hEnd,
    reconciliationType: "migration_cutover",
    autoReplay: false,
  });

  const finalMig = (
    await db.query(
      `UPDATE channel_route_migrations
       SET status='completed',
           outbox_drained_count=$2,
           mappings_copied_count=$3,
           reconciliation_passed=$4,
           completed_by=$5
       WHERE id=$1
       RETURNING *`,
      [
        mig.id,
        outboxDrainedCount,
        mappingsCopiedCount,
        rec.run.mismatch_count === 0,
        user.id,
      ],
    )
  ).rows[0];

  await audit(
    db,
    user.id,
    "channel_route_migration.completed",
    "channel_route_migrations",
    mig.id,
  );
  return {
    migration: finalMig,
    seedOutboxId: seedSync.outbox.id,
    reconciliationRun: rec.run,
  };
}

// ─── 5. Extranet Comparison, Reconciliation, Replay & Health Dashboard ───────

export async function reconcileRouteWithExtranet(
  db: PoolClient,
  user: Actor,
  rawInput: unknown,
) {
  const d = reconcileSchema.parse(rawInput);
  const { row, ctx } = await loadRouteContext(db, d.propertyId, d.routeId);
  const adapter = await resolveRouteAdapter(db, ctx);

  const canonical = await buildCanonicalAriInstructions(
    db,
    d.propertyId,
    d.routeId,
    d.horizonStart,
    d.horizonEnd,
  );
  const extranet = await adapter.fetchExtranetSnapshot(
    ctx,
    d.horizonStart,
    d.horizonEnd,
  );

  const extMap = new Map(
    extranet.records.map((r) => [
      `${r.stayDate}:${r.externalRoomId}:${r.externalRateId ?? "*"}`,
      r,
    ]),
  );

  const mismatches: {
    stayDate: string;
    externalRoomId: string;
    externalRateId?: string;
    expectedAvailable: number;
    extranetAvailable: number | null;
    expectedRateMinor?: string;
    extranetRateMinor?: string;
    expectedStopSell: boolean;
    extranetStopSell: boolean | null;
  }[] = [];

  for (const exp of canonical) {
    const key = `${exp.stayDate}:${exp.externalRoomId}:${exp.externalRateId ?? "*"}`;
    const actual = extMap.get(key);
    const mismatch =
      !actual ||
      actual.availableUnits !== exp.availableUnits ||
      (exp.rateMinor !== undefined && actual.rateMinor !== exp.rateMinor) ||
      Boolean(actual.stopSell) !== Boolean(exp.stopSell);
    if (mismatch) {
      mismatches.push({
        stayDate: exp.stayDate,
        externalRoomId: exp.externalRoomId,
        externalRateId: exp.externalRateId,
        expectedAvailable: exp.availableUnits,
        extranetAvailable: actual ? actual.availableUnits : null,
        expectedRateMinor: exp.rateMinor,
        extranetRateMinor: actual?.rateMinor,
        expectedStopSell: Boolean(exp.stopSell),
        extranetStopSell: actual ? Boolean(actual.stopSell) : null,
      });
    }
  }

  let replayedCount = 0;
  if (mismatches.length > 0 && d.autoReplay) {
    const replayKey = `reconcile-replay:${d.routeId}:${d.horizonStart}:${d.horizonEnd}:${Date.now()}`;
    await enqueueAriHorizonSync(db, user, {
      propertyId: d.propertyId,
      routeId: d.routeId,
      horizonStart: d.horizonStart,
      horizonEnd: d.horizonEnd,
      operationType: "ari_full_sync",
      idempotencyKey: replayKey,
    });
    const proc = await processChannelSyncOutbox(db, user, {
      propertyId: d.propertyId,
      routeId: d.routeId,
      limit: 5,
    });
    replayedCount = proc.items.filter((i) => i.status === "succeeded").length;
  }

  const status =
    mismatches.length === 0
      ? "matched"
      : replayedCount > 0
        ? "replayed"
        : "mismatches_found";

  const run = (
    await db.query(
      `INSERT INTO channel_reconciliation_runs(
         property_id, route_id, channel_id, connectivity_provider_id,
         reconciliation_type, horizon_start, horizon_end,
         checked_items_count, mismatch_count, replayed_count,
         status, mismatches, initiated_by
       )
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
       RETURNING *`,
      [
        d.propertyId,
        d.routeId,
        row.channel_id,
        row.connectivity_provider_id,
        d.reconciliationType,
        d.horizonStart,
        d.horizonEnd,
        canonical.length,
        mismatches.length,
        replayedCount,
        status,
        JSON.stringify(mismatches.slice(0, 100)),
        user.id,
      ],
    )
  ).rows[0];

  await audit(
    db,
    user.id,
    "channel_reconciliation.executed",
    "channel_reconciliation_runs",
    String(run.id),
  );
  return { run, mismatches };
}

export async function reconcileChannelPayout(
  db: PoolClient,
  user: Actor,
  rawInput: unknown,
) {
  const d = payoutReconcileSchema.parse(rawInput);
  const existing = (
    await db.query<{ id: string; net_payout_minor: string }>(
      "SELECT id, net_payout_minor::text FROM channel_commission_payouts WHERE id=$1 AND property_id=$2 FOR UPDATE",
      [d.payoutId, d.propertyId],
    )
  ).rows[0];
  if (!existing) throw new HttpError(404, "Channel payout record not found");

  const expectedNet = BigInt(existing.net_payout_minor);
  const variance = d.actualPayoutMinor - expectedNet;
  const status = variance === BigInt(0) ? "settled" : "disputed";

  const updated = (
    await db.query(
      `UPDATE channel_commission_payouts
       SET actual_payout_minor=$2,
           variance_minor=$3,
           payout_reference=$4,
           settlement_status=$5,
           reconciled_at=now()
       WHERE id=$1
       RETURNING *`,
      [
        d.payoutId,
        d.actualPayoutMinor.toString(),
        variance.toString(),
        d.payoutReference,
        status,
      ],
    )
  ).rows[0];

  await audit(
    db,
    user.id,
    "channel_payout.reconciled",
    "channel_commission_payouts",
    d.payoutId,
  );
  return updated;
}

export async function getChannelSyncHealthSummary(
  db: PoolClient,
  propertyId: string,
) {
  const routes = (
    await db.query<{
      id: string;
      channel_id: string;
      channel_name: string;
      connectivity_provider_id: string;
      provider_name: string;
      route_status: string;
      environment_mode: string;
      last_sync_at: string | null;
      last_success_at: string | null;
      last_latency_ms: number | null;
      consecutive_failures: number;
      last_error_code: string | null;
      pending_count: number;
      retry_count: number;
      dead_letter_count: number;
      succeeded_count: number;
    }>(
      `SELECT r.id, r.channel_id, c.name AS channel_name,
              r.connectivity_provider_id, p.name AS provider_name,
              r.route_status, r.environment_mode,
              r.last_sync_at, r.last_success_at, r.last_latency_ms,
              r.consecutive_failures, r.last_error_code,
              count(o.id) FILTER (WHERE o.status='pending')::int AS pending_count,
              count(o.id) FILTER (WHERE o.status='retry_scheduled')::int AS retry_count,
              count(o.id) FILTER (WHERE o.status='dead_letter')::int AS dead_letter_count,
              count(o.id) FILTER (WHERE o.status='succeeded')::int AS succeeded_count
       FROM property_channel_routes r
       JOIN ota_channels c ON c.id = r.channel_id
       JOIN connectivity_providers p ON p.id = r.connectivity_provider_id
       LEFT JOIN channel_sync_outbox o ON o.route_id = r.id
       WHERE r.property_id=$1
       GROUP BY r.id, c.name, p.name
       ORDER BY c.name, r.created_at DESC`,
      [propertyId],
    )
  ).rows;

  const alerts = routes
    .filter(
      (r) =>
        r.consecutive_failures > 0 ||
        r.dead_letter_count > 0 ||
        r.retry_count > 0,
    )
    .map((r) => ({
      routeId: r.id,
      channelId: r.channel_id,
      providerId: r.connectivity_provider_id,
      severity: r.dead_letter_count > 0 ? "critical" : "warning",
      reason:
        r.dead_letter_count > 0
          ? `${r.dead_letter_count} dead-letter sync message(s) require inspection & replay`
          : r.consecutive_failures > 0
            ? `${r.consecutive_failures} consecutive sync failure(s) (${r.last_error_code ?? "ERROR"})`
            : `${r.retry_count} sync message(s) scheduled for retry backoff`,
    }));

  return {
    routeCount: routes.length,
    activeRoutes: routes.filter((r) => r.route_status === "active_sandbox")
      .length,
    totalDeadLetters: routes.reduce((s, r) => s + r.dead_letter_count, 0),
    alerts,
    routes,
  };
}
