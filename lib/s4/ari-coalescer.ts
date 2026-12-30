import { addCalendarDays, calendarDaysBetween } from "../global/time";

// ─── Dirty-Range Coalescing ARI Outbox, Priority Pacing & Rate-Limit Governor (BP-T02, BP-T05, BP-T06, BP-T07, BP-T08, BP-T10) ───

export type AriScope = "AVAIL" | "RESTR";

export interface DirtyRangeOutboxItem {
  id: string;
  propertyId: string;
  scope: AriScope;
  entityId: string; // roomTypeId for AVAIL, ratePlanId for RESTR
  dateFrom: string; // YYYY-MM-DD
  dateTo: string; // YYYY-MM-DD
  urgentFlash: boolean; // true for 0-availability or stop_sell flashes
  enqueuedAtMs: number;
}

export interface RoomTypeDayAvailability {
  externalRoomId: string;
  stayDate: string; // YYYY-MM-DD
  availableUnits: number; // non-negative integer
}

export interface CoalescedAvailabilityRange {
  room_type_id: string;
  date_from: string;
  date_to: string;
  availability: number;
}

export interface RatePlanDayRestriction {
  externalRateId: string;
  stayDate: string; // YYYY-MM-DD
  rateMinor: string; // integer minor units as string
  currencyCode: string;
  minStayArrival?: number | null;
  minStayThrough?: number | null;
  maxStay?: number | null;
  closedToArrival?: boolean;
  closedToDeparture?: boolean;
  stopSell?: boolean;
}

export interface CoalescedRestrictionRange {
  rate_plan_id: string;
  date_from: string;
  date_to: string;
  rate_minor: string;
  currency_code: string;
  min_stay_arrival?: number;
  min_stay_through?: number;
  max_stay?: number;
  closed_to_arrival?: boolean;
  closed_to_departure?: boolean;
  stop_sell?: boolean;
}

/**
 * Prioritizes urgent zero-availability and stop_sell flashes strictly ahead of
 * routine rate or availability edits, preserving FIFO order within each priority tier.
 */
export function prioritizeDirtyRanges(
  items: DirtyRangeOutboxItem[],
): DirtyRangeOutboxItem[] {
  return [...items].sort((a, b) => {
    if (a.urgentFlash !== b.urgentFlash) return a.urgentFlash ? -1 : 1;
    if (a.scope !== b.scope) return a.scope === "AVAIL" ? -1 : 1;
    if (a.enqueuedAtMs !== b.enqueuedAtMs)
      return a.enqueuedAtMs - b.enqueuedAtMs;
    return a.id.localeCompare(b.id);
  });
}

/**
 * Collapses overlapping or rapid-fire dirty ranges for the same (property, scope, entity)
 * into minimal merged contiguous windows so workers read the latest authoritative DB state
 * once per window (FIFO "last-win" semantics) instead of replaying stale historical deltas.
 */
export function mergeDirtyWindows(
  items: DirtyRangeOutboxItem[],
): DirtyRangeOutboxItem[] {
  const byKey = new Map<string, DirtyRangeOutboxItem[]>();
  for (const item of items) {
    const key = `${item.propertyId}::${item.scope}::${item.entityId}`;
    const list = byKey.get(key) ?? [];
    list.push(item);
    byKey.set(key, list);
  }
  const merged: DirtyRangeOutboxItem[] = [];
  for (const group of byKey.values()) {
    const sorted = [...group].sort((a, b) =>
      a.dateFrom.localeCompare(b.dateFrom),
    );
    let cur = { ...sorted[0] };
    for (let i = 1; i < sorted.length; i++) {
      const next = sorted[i];
      const nextExpectedContiguous = addCalendarDays(cur.dateTo, 1);
      if (next.dateFrom <= nextExpectedContiguous) {
        if (next.dateTo > cur.dateTo) cur.dateTo = next.dateTo;
        cur.urgentFlash = cur.urgentFlash || next.urgentFlash;
        cur.enqueuedAtMs = Math.max(cur.enqueuedAtMs, next.enqueuedAtMs);
      } else {
        merged.push(cur);
        cur = { ...next };
      }
    }
    merged.push(cur);
  }
  return prioritizeDirtyRanges(merged);
}

/**
 * Collapses day-level Room Type availability into minimal contiguous date ranges
 * so 500–730 days across all room types transmit in exactly 1 batched availability call.
 * Enforces non-negative integer availability.
 */
export function coalesceAvailabilityRanges(
  rows: RoomTypeDayAvailability[],
): CoalescedAvailabilityRange[] {
  const latestByRoomDate = new Map<string, RoomTypeDayAvailability>();
  for (const r of rows) {
    const avail = Math.max(0, Math.floor(r.availableUnits));
    latestByRoomDate.set(`${r.externalRoomId}::${r.stayDate}`, {
      externalRoomId: r.externalRoomId,
      stayDate: r.stayDate,
      availableUnits: avail,
    });
  }
  const sorted = Array.from(latestByRoomDate.values()).sort((a, b) => {
    const cmp = a.externalRoomId.localeCompare(b.externalRoomId);
    return cmp !== 0 ? cmp : a.stayDate.localeCompare(b.stayDate);
  });

  const out: CoalescedAvailabilityRange[] = [];
  for (const row of sorted) {
    const prev = out[out.length - 1];
    if (
      prev &&
      prev.room_type_id === row.externalRoomId &&
      prev.availability === row.availableUnits &&
      addCalendarDays(prev.date_to, 1) === row.stayDate
    ) {
      prev.date_to = row.stayDate;
    } else {
      out.push({
        room_type_id: row.externalRoomId,
        date_from: row.stayDate,
        date_to: row.stayDate,
        availability: row.availableUnits,
      });
    }
  }
  return out;
}

function restrictionSignature(r: RatePlanDayRestriction): string {
  return JSON.stringify([
    r.externalRateId,
    r.rateMinor,
    r.currencyCode,
    r.minStayArrival ?? null,
    r.minStayThrough ?? null,
    r.maxStay ?? null,
    Boolean(r.closedToArrival),
    Boolean(r.closedToDeparture),
    Boolean(r.stopSell),
  ]);
}

/**
 * Collapses day-level Rate Plan prices & restrictions into minimal contiguous date ranges
 * (latest-write wins per rate_plan + stay_date), so 500–730 day Full Sync, 7-month Half-Year
 * updates, or overlapping multi-rate updates transmit in exactly 1 batched restrictions call.
 */
export function coalesceRestrictionRanges(
  rows: RatePlanDayRestriction[],
): CoalescedRestrictionRange[] {
  const latestByRateDate = new Map<string, RatePlanDayRestriction>();
  for (const r of rows) {
    latestByRateDate.set(`${r.externalRateId}::${r.stayDate}`, r);
  }
  const sorted = Array.from(latestByRateDate.values()).sort((a, b) => {
    const cmp = a.externalRateId.localeCompare(b.externalRateId);
    return cmp !== 0 ? cmp : a.stayDate.localeCompare(b.stayDate);
  });

  const out: Array<{ sig: string; range: CoalescedRestrictionRange }> = [];
  for (const row of sorted) {
    const sig = restrictionSignature(row);
    const prev = out[out.length - 1];
    if (
      prev &&
      prev.sig === sig &&
      addCalendarDays(prev.range.date_to, 1) === row.stayDate
    ) {
      prev.range.date_to = row.stayDate;
    } else {
      const range: CoalescedRestrictionRange = {
        rate_plan_id: row.externalRateId,
        date_from: row.stayDate,
        date_to: row.stayDate,
        rate_minor: row.rateMinor,
        currency_code: row.currencyCode,
      };
      if (row.minStayArrival != null)
        range.min_stay_arrival = row.minStayArrival;
      if (row.minStayThrough != null)
        range.min_stay_through = row.minStayThrough;
      if (row.maxStay != null) range.max_stay = row.maxStay;
      if (row.closedToArrival) range.closed_to_arrival = true;
      if (row.closedToDeparture) range.closed_to_departure = true;
      if (row.stopSell) range.stop_sell = true;
      out.push({ sig, range });
    }
  }
  return out.map((x) => x.range);
}

// ─── Rate-Limit Governor (Post-14 Dec 2026 Schedule) ───────────────────────────

export type RateLimitEndpointBucket =
  "ari_availability" | "ari_restrictions" | "standard_rest" | "booking_or_msg";

export interface RateLimitConfig {
  ariAvailPerMinPerProperty: number; // default 10
  ariRestrPerMinPerProperty: number; // default 10
  orgSharedPerMin: number; // default 1800
  apiKeySharedPerMin: number; // default 600
  orgSingleRoutePerMin: number; // default 900
  apiKeySingleRoutePerMin: number; // default 300
  orgBookingMsgPerMin: number; // default 300
  apiKeyBookingMsgPerMin: number; // default 100
  reservedUrgentSlotsPerProperty: number; // default 2 slots held for 0-avail/stop_sell
}

export const DEFAULT_AGGREGATOR_RATE_LIMITS: Readonly<RateLimitConfig> =
  Object.freeze({
    ariAvailPerMinPerProperty: 10,
    ariRestrPerMinPerProperty: 10,
    orgSharedPerMin: 1800,
    apiKeySharedPerMin: 600,
    orgSingleRoutePerMin: 900,
    apiKeySingleRoutePerMin: 300,
    orgBookingMsgPerMin: 300,
    apiKeyBookingMsgPerMin: 100,
    reservedUrgentSlotsPerProperty: 2,
  });

export interface RateLimitDecision {
  allowed: boolean;
  retryAfterMs: number;
  reason?: string;
}

/**
 * Sliding 60-second multi-scope rate-limit governor simultaneously tracking:
 * - Per-property ARI availability (10/min) & restrictions (10/min), reserving urgent headroom
 * - API key shared (600/min) & organization shared (1,800/min)
 * - Single-route (300/min key, 900/min org) and booking/msg (100/min key, 300/min org)
 */
export class ProviderRateLimitGovernor {
  private readonly cfg: RateLimitConfig;
  private readonly buckets = new Map<string, number[]>();

  constructor(cfg: Partial<RateLimitConfig> = {}) {
    this.cfg = { ...DEFAULT_AGGREGATOR_RATE_LIMITS, ...cfg };
  }

  private prune(key: string, nowMs: number): number[] {
    const windowStart = nowMs - 60_000;
    const list = (this.buckets.get(key) ?? []).filter((ts) => ts > windowStart);
    this.buckets.set(key, list);
    return list;
  }

  private checkCap(
    key: string,
    cap: number,
    nowMs: number,
    label: string,
  ): RateLimitDecision | null {
    const list = this.prune(key, nowMs);
    if (list.length >= cap) {
      const oldest = list[0] ?? nowMs;
      return {
        allowed: false,
        retryAfterMs: Math.max(250, oldest + 60_000 - nowMs),
        reason: `${label} limit (${cap}/min) reached`,
      };
    }
    return null;
  }

  tryAcquire(input: {
    orgId: string;
    apiKeyId: string;
    propertyId: string;
    bucket: RateLimitEndpointBucket;
    routeName?: string;
    urgentFlash?: boolean;
    nowMs?: number;
  }): RateLimitDecision {
    const nowMs = input.nowMs ?? Date.now();
    const checks: Array<[string, number, string]> = [];

    if (input.bucket === "ari_availability") {
      const effectiveCap = input.urgentFlash
        ? this.cfg.ariAvailPerMinPerProperty
        : Math.max(
            1,
            this.cfg.ariAvailPerMinPerProperty -
              this.cfg.reservedUrgentSlotsPerProperty,
          );
      checks.push([
        `prop:${input.propertyId}:avail`,
        effectiveCap,
        input.urgentFlash
          ? "per-property availability"
          : "per-property routine availability (reserving urgent slots)",
      ]);
    } else if (input.bucket === "ari_restrictions") {
      const effectiveCap = input.urgentFlash
        ? this.cfg.ariRestrPerMinPerProperty
        : Math.max(
            1,
            this.cfg.ariRestrPerMinPerProperty -
              this.cfg.reservedUrgentSlotsPerProperty,
          );
      checks.push([
        `prop:${input.propertyId}:restr`,
        effectiveCap,
        input.urgentFlash
          ? "per-property restrictions"
          : "per-property routine restrictions (reserving urgent slots)",
      ]);
    } else if (input.bucket === "booking_or_msg") {
      checks.push([
        `key:${input.apiKeyId}:booking_msg`,
        this.cfg.apiKeyBookingMsgPerMin,
        "API key booking/msg",
      ]);
      checks.push([
        `org:${input.orgId}:booking_msg`,
        this.cfg.orgBookingMsgPerMin,
        "organization booking/msg",
      ]);
    }

    checks.push([
      `key:${input.apiKeyId}:shared`,
      this.cfg.apiKeySharedPerMin,
      "API key shared",
    ]);
    checks.push([
      `org:${input.orgId}:shared`,
      this.cfg.orgSharedPerMin,
      "organization shared",
    ]);

    if (input.routeName) {
      checks.push([
        `key:${input.apiKeyId}:route:${input.routeName}`,
        this.cfg.apiKeySingleRoutePerMin,
        `API key route ${input.routeName}`,
      ]);
      checks.push([
        `org:${input.orgId}:route:${input.routeName}`,
        this.cfg.orgSingleRoutePerMin,
        `organization route ${input.routeName}`,
      ]);
    }

    for (const [key, cap, label] of checks) {
      const blocked = this.checkCap(key, cap, nowMs, label);
      if (blocked) return blocked;
    }
    for (const [key] of checks) {
      const list = this.buckets.get(key) ?? [];
      list.push(nowMs);
      this.buckets.set(key, list);
    }
    return { allowed: true, retryAfterMs: 0 };
  }
}

/**
 * Exponential retry/backoff calculator for HTTP 429 and 5xx provider responses.
 */
export function computeProviderHttpBackoffMs(
  httpStatus: number,
  attempt: number,
  retryAfterSeconds?: number | null,
): { retryable: boolean; delayMs: number } {
  const retryable =
    httpStatus === 429 || (httpStatus >= 500 && httpStatus <= 599);
  if (!retryable) return { retryable: false, delayMs: 0 };
  if (retryAfterSeconds && retryAfterSeconds > 0) {
    return {
      retryable: true,
      delayMs: Math.min(3_600_000, retryAfterSeconds * 1000),
    };
  }
  const clamped = Math.max(1, Math.min(attempt, 8));
  const baseMs = httpStatus === 429 ? 6_000 : 2_000;
  return {
    retryable: true,
    delayMs: Math.min(3_600_000, baseMs * 2 ** (clamped - 1)),
  };
}

/**
 * Lightweight TTL cache for static aggregator descriptors (/channels/list, mappings).
 */
export class StaticDescriptorCache<T> {
  private readonly store = new Map<string, { value: T; expiresAtMs: number }>();

  constructor(private readonly defaultTtlMs = 15 * 60_000) {}

  get(key: string, nowMs = Date.now()): T | undefined {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    if (nowMs >= entry.expiresAtMs) {
      this.store.delete(key);
      return undefined;
    }
    return entry.value;
  }

  set(key: string, value: T, ttlMs = this.defaultTtlMs, nowMs = Date.now()) {
    this.store.set(key, { value, expiresAtMs: nowMs + ttlMs });
  }
}

// ─── Pre-Activation Zero-Rate Guard (BP-T06) ─────────────────────────────────

export interface RateMappingSeedState {
  ratePlanId: string;
  externalRateId: string;
  initialRateMinor: bigint;
  restrictionsSeeded: boolean;
  horizonDaysSeeded: number;
}

export function assertPreActivationRatesReady(
  mappings: RateMappingSeedState[],
  minHorizonDays = 365,
): { ready: boolean; blockingIssues: string[] } {
  const blockingIssues: string[] = [];
  if (mappings.length === 0) {
    blockingIssues.push(
      "At least one mapped rate plan with non-zero seeded rates is required before activating a channel mapping.",
    );
  }
  for (const m of mappings) {
    if (m.initialRateMinor <= BigInt(0)) {
      blockingIssues.push(
        `Rate plan '${m.externalRateId}' has Rate = 0. Aggregators default newly created rate plans to Rate=0, Stop sell=Off, Min Stay=1 — push non-zero initial rates before activating channel mapping.`,
      );
    }
    if (!m.restrictionsSeeded) {
      blockingIssues.push(
        `Rate plan '${m.externalRateId}' has unseeded restrictions; push initial restrictions before activating channel mapping.`,
      );
    }
    if (m.horizonDaysSeeded < minHorizonDays) {
      blockingIssues.push(
        `Rate plan '${m.externalRateId}' only seeded ${m.horizonDaysSeeded} days (minimum ${minHorizonDays} days recommended before activation).`,
      );
    }
  }
  return { ready: blockingIssues.length === 0, blockingIssues };
}

// ─── Chained derived_option & Non-Stacking Precedence (BP-T07) ───────────────

export type DerivedOptionOperation =
  | "increase_by_percent"
  | "increase_by_amount"
  | "decrease_by_percent"
  | "decrease_by_amount";

export interface DerivedOptionStep {
  operation: DerivedOptionOperation;
  /** For percent: percentage value (e.g. 15 for 15%, strictly <100 for decrease_by_percent). For amount: integer minor units. */
  value: number;
}

export function evaluateDerivedOptionChain(
  baseRateMinor: bigint,
  steps: DerivedOptionStep[],
): {
  finalRateMinor: bigint;
  trace: Array<{ step: DerivedOptionStep; afterMinor: string }>;
} {
  let current = baseRateMinor;
  const trace: Array<{ step: DerivedOptionStep; afterMinor: string }> = [];
  for (const step of steps) {
    if (step.operation === "decrease_by_percent") {
      const rounded = Math.round(step.value * 100) / 100;
      if (rounded >= 100 || rounded < 0) {
        throw new Error(
          `decrease_by_percent must be >= 0 and strictly below 100 when rounded to two decimals (received ${step.value})`,
        );
      }
      const bps = BigInt(Math.round(rounded * 100));
      const delta = (current * bps + BigInt(5000)) / BigInt(10000);
      current = current > delta ? current - delta : BigInt(0);
    } else if (step.operation === "increase_by_percent") {
      if (step.value < 0)
        throw new Error("increase_by_percent cannot be negative");
      const bps = BigInt(Math.round(step.value * 100));
      const delta = (current * bps + BigInt(5000)) / BigInt(10000);
      current = current + delta;
    } else if (step.operation === "increase_by_amount") {
      current = current + BigInt(Math.round(step.value));
    } else if (step.operation === "decrease_by_amount") {
      const dec = BigInt(Math.round(step.value));
      current = current > dec ? current - dec : BigInt(0);
    }
    trace.push({ step, afterMinor: current.toString() });
  }
  return { finalRateMinor: current, trace };
}

export interface CommercialRuleScope {
  ruleName: string;
  scope: "connection" | "mapping";
  markupBps: number;
  minStayArrival?: number | null;
  minStayThrough?: number | null;
  stopSell?: boolean;
}

/**
 * Detects non-stacking precedence conflicts: in aggregators like Channex, mapping-level
 * rules override connection-level rules restriction-by-restriction rather than stacking,
 * meaning a room-level promo can silently drop a connection-wide 15% OTA markup.
 */
export function detectNonStackingPrecedenceWarnings(
  connectionRules: CommercialRuleScope[],
  mappingRules: CommercialRuleScope[],
): string[] {
  const warnings: string[] = [];
  const connMarkup = connectionRules.find((r) => r.markupBps !== 0);
  if (connMarkup) {
    for (const m of mappingRules) {
      if (m.markupBps !== 0 && m.markupBps < connMarkup.markupBps) {
        warnings.push(
          `Non-stacking precedence warning: mapping-level rule '${m.ruleName}' (${(m.markupBps / 100).toFixed(2)}%) OVERRIDES rather than stacks on connection-level rule '${connMarkup.ruleName}' (${(connMarkup.markupBps / 100).toFixed(2)}%). Include the full connection markup inside the mapping rule if you intend both to apply.`,
        );
      }
    }
  }
  return warnings;
}

// ─── 2:00 AM Rollover Cut-Off Guardrail (BP-T08) ─────────────────────────────

export function evaluateSameDayCutoffRolloverWarning(input: {
  cutoffTimeHHMM: string;
  cutoffDaysBeforeArrival: number;
  providerRolloverHourLocal?: number; // Channex defaults to 2 (2:00 AM property time)
}): { warning: string | null; recommendedSetting: string | null } {
  const rolloverHour = input.providerRolloverHourLocal ?? 2;
  const [hhStr] = input.cutoffTimeHHMM.split(":");
  const hh = Number(hhStr);
  if (
    input.cutoffDaysBeforeArrival <= 1 &&
    Number.isFinite(hh) &&
    hh < rolloverHour
  ) {
    return {
      warning: `Aggregator internal date rolls over at 0${rolloverHour}:00 property time. A ${input.cutoffTimeHHMM} same-day cut-off blocks bookings only between midnight and 0${rolloverHour}:00.`,
      recommendedSetting:
        "Use 11:30 with 2 days prior cut-off for a reliable 24-hour booking cut-off.",
    };
  }
  return { warning: null, recommendedSetting: null };
}

// ─── Entity-Cap & Overage Preflight Validator (BP-T10) ───────────────────────

export interface ProviderEntityCounts {
  activeOrgApiKeys: number;
  propertyApiKeys: number;
  propertyWebhooks: number;
  orgGlobalWebhooks: number;
  channelsPerProperty: number;
  taxesPerProperty: number;
  taxSetsPerProperty: number;
  cancellationPoliciesPerProperty: number;
  hotelPoliciesPerProperty: number;
  extrasPerProperty: number;
  roomTypesPerProperty: number;
  ratePlansPerProperty: number;
  duplicateOtaConnections: number;
  chatReviewsAddonEnabled?: boolean;
  firstLiveOtaAuthorized?: boolean;
}

export interface EntityCapPreflightResult {
  passedHardCaps: boolean;
  hardCapErrors: string[];
  overageWarnings: string[];
  governanceAdvice: string[];
}

export function validateProviderEntityCaps(
  counts: ProviderEntityCounts,
): EntityCapPreflightResult {
  const hardCapErrors: string[] = [];
  const overageWarnings: string[] = [];
  const governanceAdvice: string[] = [];

  if (counts.activeOrgApiKeys > 20)
    hardCapErrors.push(
      `Active org user_api_keys (${counts.activeOrgApiKeys}) exceeds 20/org cap.`,
    );
  if (counts.activeOrgApiKeys > 3)
    governanceAdvice.push(
      "Use 1–2 organization API keys plus 1 rotation slot rather than provisioning one key per hotel.",
    );
  if (counts.propertyApiKeys > 2)
    hardCapErrors.push(
      `Property API keys (${counts.propertyApiKeys}) exceeds 2/property cap.`,
    );
  if (counts.propertyWebhooks > 10)
    hardCapErrors.push(
      `Property webhooks (${counts.propertyWebhooks}) exceeds 10/property cap.`,
    );
  if (counts.propertyWebhooks > 0 && counts.orgGlobalWebhooks === 0)
    governanceAdvice.push(
      "Prefer org-level global_webhooks (50/org cap) routed by property_id instead of per-property webhooks.",
    );
  if (counts.orgGlobalWebhooks > 50)
    hardCapErrors.push(
      `Global webhooks (${counts.orgGlobalWebhooks}) exceeds 50/org cap.`,
    );
  if (counts.channelsPerProperty > 50)
    hardCapErrors.push(
      `Channels (${counts.channelsPerProperty}) exceeds 50/property cap.`,
    );
  if (counts.taxesPerProperty > 20)
    hardCapErrors.push(
      `Taxes (${counts.taxesPerProperty}) exceeds 20/property cap.`,
    );
  if (counts.taxSetsPerProperty > 10)
    hardCapErrors.push(
      `Tax sets (${counts.taxSetsPerProperty}) exceeds 10/property cap.`,
    );
  if (counts.cancellationPoliciesPerProperty > 10)
    hardCapErrors.push(
      `Cancellation policies (${counts.cancellationPoliciesPerProperty}) exceeds 10/property cap. Reuse canonical policy mappings rather than cloning per stay.`,
    );
  if (counts.hotelPoliciesPerProperty > 1)
    hardCapErrors.push(
      `Hotel policies (${counts.hotelPoliciesPerProperty}) exceeds 1/property cap.`,
    );
  if (counts.extrasPerProperty > 200)
    hardCapErrors.push(
      `Extras (${counts.extrasPerProperty}) exceeds 200/property cap.`,
    );

  if (counts.roomTypesPerProperty > 20) {
    overageWarnings.push(
      `Property has ${counts.roomTypesPerProperty} room types (>20 included in standard $7 aggregator allowance; extra room types incur pass-through overage fees).`,
    );
  }
  if (counts.ratePlansPerProperty > 200) {
    overageWarnings.push(
      `Property has ${counts.ratePlansPerProperty} rate plans (>200 included in standard $7 aggregator allowance; extra rate plans incur pass-through overage fees).`,
    );
  }
  if (counts.duplicateOtaConnections > 0) {
    overageWarnings.push(
      `${counts.duplicateOtaConnections} duplicate connection(s) to the same OTA detected (incurs per-connection overage fees; D-013 enforces 1 active route per property+OTA).`,
    );
  }
  if (counts.chatReviewsAddonEnabled) {
    overageWarnings.push(
      "Optional Chat & Reviews aggregator add-on enabled (pass through as paid add-on).",
    );
  }
  if (counts.firstLiveOtaAuthorized === false) {
    governanceAdvice.push(
      "Do not mark this property active inside the wholesale aggregator until its first live OTA connection authorizes (unconnected properties stay unbilled; billing is in advance on the 1st of each month with no mid-cycle pro-rata credits).",
    );
  }

  return {
    passedHardCaps: hardCapErrors.length === 0,
    hardCapErrors,
    overageWarnings,
    governanceAdvice,
  };
}

// ─── Real-World OTA Mapping Pitfalls Checklist (BP-T07) ──────────────────────

export function buildOtaMappingPitfallChecklist(channelId: string): string[] {
  const base = [
    "Push initial non-zero rates and restrictions BEFORE activating channel mapping (prevents Rate=0 / Stop sell=Off defaults).",
    "Verify mapping-level commercial rules include connection-wide OTA markups (mapping overrides connection; rules do not stack).",
    "Confirm 500-day (or up to 730-day) full sync completes in 2 batched calls (1 availability + 1 restrictions).",
  ];
  if (channelId === "booking-com") {
    return [
      ...base,
      "Booking.com post-connect audit: re-verify EVERY derived rate and minimum stay immediately after connecting (Booking.com can auto-alter derived settings on connect).",
      "Map or retire all legacy unused derived rates on Booking.com to prevent 'unmapped booking' failures.",
      "For occupancy-based setups, select an explicit Primary Rate to carry stay restrictions.",
      "Historical imported bookings from Booking.com strip taxes, fees, and guest PII (email, phone, address) — reconcile manually.",
      "Isolate Booking.com OTA-withheld collected_taxes separately from net property collections.",
    ];
  }
  if (channelId === "traveloka") {
    return [
      ...base,
      "Traveloka models meal plans at the room-type level: map multiple virtual room types anchored to one canonical RETAIL parent room category.",
    ];
  }
  return base;
}

export function validateHorizonDays(
  horizonStart: string,
  horizonEnd: string,
  maxDays = 730,
): number {
  const days = calendarDaysBetween(horizonStart, horizonEnd) + 1;
  if (days < 1 || days > maxDays) {
    throw new Error(`Horizon (${days}d) must be between 1 and ${maxDays} days`);
  }
  return days;
}
