import { randomBytes } from "node:crypto";
import type { PoolClient } from "pg";
import { z } from "zod";
import { audit } from "../db";
import { currencyMinorUnits, isValidIso4217Currency } from "../global/currency";
import {
  addCalendarDays,
  assertIsoDate,
  assertWallTime,
  calendarDaysBetween,
  computeBusinessDate,
  enumerateStayDates,
} from "../global/time";
import {
  commitAvailabilityHold,
  createAvailabilityHold,
  moveCommittedUnitAssignment,
  releaseAvailabilityHold,
  releaseCommittedInventoryHold,
} from "../s1b/inventory-ledger";
import { calculateLiveQuote } from "../s1b/rate-service";
import { type Actor, HttpError, propertyAccess } from "../security";
import { consumePromoCodeInTransaction } from "./guest-crm";

export const BOOKING_SOURCES = [
  "direct_web",
  "direct_widget",
  "walk_in",
  "phone",
  "travel_agent",
  "group",
  "corporate",
  "ota",
  "crs_transfer",
] as const;

export const STAY_TYPES = [
  "overnight",
  "day_use",
  "hourly",
  "long_stay",
  "complimentary",
  "house_use",
] as const;

export const RESERVATION_STATUSES = [
  "tentative",
  "held",
  "confirmed",
  "in_house",
  "checked_out",
  "cancelled",
  "no_show",
] as const;

export type ReservationStatus = (typeof RESERVATION_STATUSES)[number];

export const ALLOWED_STATUS_TRANSITIONS: Record<
  ReservationStatus,
  ReservationStatus[]
> = {
  tentative: ["held", "confirmed", "cancelled"],
  held: ["confirmed", "cancelled"],
  confirmed: ["in_house", "cancelled", "no_show"],
  in_house: ["checked_out"],
  checked_out: [],
  cancelled: ["confirmed"], // reinstatement (D-09)
  no_show: ["confirmed"], // reinstatement if guest arrives late
};

export function assertValidStatusTransition(
  from: ReservationStatus,
  to: ReservationStatus,
) {
  if (from === to) return;
  const allowed = ALLOWED_STATUS_TRANSITIONS[from] ?? [];
  if (!allowed.includes(to)) {
    throw new HttpError(
      409,
      `Invalid reservation status transition: ${from} -> ${to}`,
    );
  }
}

export type CancellationPolicySnapshot = {
  policyType: "flexible" | "moderate" | "strict" | "non_refundable" | "custom";
  freeCancelDaysBeforeCheckIn: number;
  penaltyPercentBps: number; // e.g. 5000 = 50% penalty after cutoff
};

export function calculateCancellationRefundMinor(params: {
  policy: CancellationPolicySnapshot;
  checkInDate: string;
  cancelBusinessDate: string;
  paidOrTotalMinor: bigint;
}): {
  refundEligibleMinor: bigint;
  penaltyMinor: bigint;
  withinFreeWindow: boolean;
} {
  if (params.paidOrTotalMinor <= BigInt(0)) {
    return {
      refundEligibleMinor: BigInt(0),
      penaltyMinor: BigInt(0),
      withinFreeWindow: true,
    };
  }
  if (params.policy.policyType === "non_refundable") {
    return {
      refundEligibleMinor: BigInt(0),
      penaltyMinor: params.paidOrTotalMinor,
      withinFreeWindow: false,
    };
  }
  const daysUntilCheckIn = calendarDaysBetween(
    params.cancelBusinessDate,
    params.checkInDate,
  );
  if (daysUntilCheckIn >= params.policy.freeCancelDaysBeforeCheckIn) {
    return {
      refundEligibleMinor: params.paidOrTotalMinor,
      penaltyMinor: BigInt(0),
      withinFreeWindow: true,
    };
  }
  const bps = BigInt(
    Math.max(0, Math.min(10000, params.policy.penaltyPercentBps)),
  );
  const penaltyMinor =
    (params.paidOrTotalMinor * bps + BigInt(5000)) / BigInt(10000);
  const refundEligibleMinor = params.paidOrTotalMinor - penaltyMinor;
  return {
    refundEligibleMinor:
      refundEligibleMinor < BigInt(0) ? BigInt(0) : refundEligibleMinor,
    penaltyMinor,
    withinFreeWindow: false,
  };
}

export type UnitCandidate = {
  id: string;
  unitCode: string;
  housekeepingStatus: "inspected" | "clean" | "dirty";
  isAccessible: boolean;
  occupied: boolean;
};

export function rankUnitAssignmentSuggestions(
  candidates: UnitCandidate[],
  preferAccessible = false,
): UnitCandidate[] {
  const rankHk: Record<UnitCandidate["housekeepingStatus"], number> = {
    inspected: 0,
    clean: 1,
    dirty: 2,
  };
  return candidates
    .filter((c) => !c.occupied)
    .sort((a, b) => {
      if (preferAccessible && a.isAccessible !== b.isAccessible) {
        return a.isAccessible ? -1 : 1;
      }
      if (rankHk[a.housekeepingStatus] !== rankHk[b.housekeepingStatus]) {
        return rankHk[a.housekeepingStatus] - rankHk[b.housekeepingStatus];
      }
      return a.unitCode.localeCompare(b.unitCode);
    });
}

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

const roomLineSchema = z
  .object({
    roomTypeId: z.string().uuid(),
    ratePlanId: z.string().uuid().nullable().optional(),
    packageId: z.string().uuid().nullable().optional(),
    unitId: z.string().uuid().nullable().optional(),
    allotmentId: z.string().uuid().nullable().optional(),
    checkInDate: isoDateField,
    checkOutDate: isoDateField,
    adults: z.coerce.number().int().min(1).max(50).default(2),
    childrenAges: z.array(z.coerce.number().int().min(0).max(17)).default([]),
    infants: z.coerce.number().int().min(0).max(20).default(0),
    extraBeds: z.coerce.number().int().min(0).max(20).default(0),
    expectedQuoteFingerprint: z.string().trim().min(16).optional(),
    manualRateMinor: z.coerce.bigint().optional(),
    sharerGuestIds: z.array(z.string().uuid()).default([]),
  })
  .refine(
    (v) => calendarDaysBetween(v.checkInDate, v.checkOutDate) > 0,
    "Room line checkOutDate must be after checkInDate",
  );

export const createReservationSchema = z.object({
  primaryGuestId: z.string().uuid(),
  groupBookingId: z.string().uuid().nullable().optional(),
  parentReservationId: z.string().uuid().nullable().optional(),
  bookingSource: z.enum(BOOKING_SOURCES).default("direct_web"),
  sourceChannel: z.string().trim().min(1).max(60).default("direct"),
  stayType: z.enum(STAY_TYPES).default("overnight"),
  dayUseStartTime: z.string().trim().nullable().optional(),
  dayUseEndTime: z.string().trim().nullable().optional(),
  idempotencyKey: z.string().trim().min(4).max(120),
  confirmImmediately: z.boolean().default(false),
  holdTtlMinutes: z.coerce.number().int().min(1).max(1440).optional(),
  depositDueMinutes: z.coerce.number().int().min(1).max(43200).optional(),
  promoCode: z.string().trim().min(3).max(40).nullable().optional(),
  cancellationPolicy: z
    .object({
      policyType: z
        .enum(["flexible", "moderate", "strict", "non_refundable", "custom"])
        .default("flexible"),
      freeCancelDaysBeforeCheckIn: z.coerce
        .number()
        .int()
        .min(0)
        .max(365)
        .default(2),
      penaltyPercentBps: z.coerce
        .number()
        .int()
        .min(0)
        .max(10000)
        .default(10000),
    })
    .default({
      policyType: "flexible",
      freeCancelDaysBeforeCheckIn: 2,
      penaltyPercentBps: 10000,
    }),
  attribution: z.record(z.string(), z.unknown()).default({}),
  notes: z.string().trim().max(2000).default(""),
  rooms: z.array(roomLineSchema).min(1).max(25),
});

export const modifyReservationSchema = z
  .object({
    reservationId: z.string().uuid(),
    reservationRoomId: z.string().uuid(),
    newRoomTypeId: z.string().uuid().optional(),
    newRatePlanId: z.string().uuid().nullable().optional(),
    newUnitId: z.string().uuid().nullable().optional(),
    newCheckInDate: isoDateField,
    newCheckOutDate: isoDateField,
    adults: z.coerce.number().int().min(1).max(50).optional(),
    reason: z.string().trim().min(2).max(400).default("Guest modification"),
  })
  .refine(
    (v) => calendarDaysBetween(v.newCheckInDate, v.newCheckOutDate) > 0,
    "newCheckOutDate must be after newCheckInDate",
  );

export const checkInSchema = z.object({
  reservationId: z.string().uuid(),
  unitAssignments: z
    .array(
      z.object({
        reservationRoomId: z.string().uuid(),
        unitId: z.string().uuid(),
      }),
    )
    .default([]),
  earlyCheckInFeeMinor: z.coerce
    .bigint()
    .refine((v) => v >= BigInt(0))
    .default(BigInt(0)),
  allowDirtyOverride: z.boolean().default(false),
});

export const moveRoomSchema = z.object({
  reservationId: z.string().uuid(),
  reservationRoomId: z.string().uuid(),
  targetUnitId: z.string().uuid(),
  isUpgrade: z.boolean().default(false),
  reason: z.string().trim().min(2).max(400),
});

export const checkOutSchema = z.object({
  reservationId: z.string().uuid(),
  lateCheckOutFeeMinor: z.coerce
    .bigint()
    .refine((v) => v >= BigInt(0))
    .default(BigInt(0)),
  notes: z.string().trim().max(400).default(""),
});

export const createGroupBookingSchema = z
  .object({
    groupCode: z
      .string()
      .trim()
      .min(3)
      .max(40)
      .transform((s) => s.toUpperCase()),
    name: z.string().trim().min(2).max(160),
    organizerName: z.string().trim().max(160).default(""),
    contactGuestId: z.string().uuid().nullable().optional(),
    allotmentId: z.string().uuid().nullable().optional(),
    arrivalDate: isoDateField,
    departureDate: isoDateField,
    contractedRooms: z.coerce.number().int().min(1).max(5000),
    attritionCutoffDate: isoDateField.nullable().optional(),
    attritionPercentBps: z.coerce
      .number()
      .int()
      .min(0)
      .max(10000)
      .default(8000),
    notes: z.string().trim().max(1000).default(""),
  })
  .refine(
    (v) => calendarDaysBetween(v.arrivalDate, v.departureDate) > 0,
    "departureDate must be after arrivalDate",
  );

export const createWaitlistSchema = z
  .object({
    guestId: z.string().uuid(),
    roomTypeId: z.string().uuid(),
    checkInDate: isoDateField,
    checkOutDate: isoDateField,
    roomsRequested: z.coerce.number().int().min(1).max(100).default(1),
    priority: z.coerce.number().int().min(1).max(1000).default(100),
    notes: z.string().trim().max(500).default(""),
  })
  .refine(
    (v) => calendarDaysBetween(v.checkInDate, v.checkOutDate) > 0,
    "checkOutDate must be after checkInDate",
  );

export const openShiftSchema = z.object({
  shiftLabel: z.enum(["morning", "day", "evening", "night"]).default("day"),
  openingCashMinor: z.coerce
    .bigint()
    .refine((v) => v >= BigInt(0))
    .default(BigInt(0)),
  handoverNotes: z.string().trim().max(1000).default(""),
});

export const closeShiftSchema = z.object({
  shiftId: z.string().uuid(),
  expectedCashMinor: z.coerce.bigint(),
  actualCashMinor: z.coerce.bigint().refine((v) => v >= BigInt(0)),
  handoverNotes: z.string().trim().max(1000).default(""),
});

export const incidentSchema = z.object({
  reservationId: z.string().uuid().nullable().optional(),
  guestId: z.string().uuid().nullable().optional(),
  category: z.string().trim().min(2).max(80).default("service"),
  severity: z.enum(["low", "medium", "high", "critical"]).default("medium"),
  summary: z.string().trim().min(3).max(2000),
});

export const lostFoundSchema = z.object({
  unitId: z.string().uuid().nullable().optional(),
  reservationId: z.string().uuid().nullable().optional(),
  itemDescription: z.string().trim().min(2).max(500),
  foundLocation: z.string().trim().max(200).default(""),
});

export const crsTransferSchema = z.object({
  reservationId: z.string().uuid(),
  targetPropertyId: z.string().uuid(),
  targetRoomTypeId: z.string().uuid(),
  targetRatePlanId: z.string().uuid().nullable().optional(),
  reason: z.string().trim().min(3).max(400),
});

function generateConfirmationCode() {
  return `SP-${randomBytes(4).toString("hex").toUpperCase()}`;
}

async function loadPropertyContext(
  db: PoolClient,
  propertyId: string,
  nowUtc: Date,
) {
  const prop = (
    await db.query(
      `SELECT id,organization_id,name,timezone,currency_code,currency_minor_units,
              night_audit_cutoff_time,to_char(current_business_date,'YYYY-MM-DD') AS cur_bdate
       FROM properties WHERE id=$1`,
      [propertyId],
    )
  ).rows[0];
  if (!prop) throw new HttpError(404, "Property not found");
  const tz = prop.timezone || "UTC";
  const currencyCode = (prop.currency_code || "USD").toUpperCase();
  if (!isValidIso4217Currency(currencyCode)) {
    throw new HttpError(400, "Property has invalid ISO 4217 currency");
  }
  const minorUnits =
    prop.currency_minor_units !== null &&
    prop.currency_minor_units !== undefined
      ? Number(prop.currency_minor_units)
      : currencyMinorUnits(currencyCode);
  const businessDate =
    prop.cur_bdate ||
    computeBusinessDate(
      nowUtc,
      tz,
      String(prop.night_audit_cutoff_time ?? "04:00:00"),
    );
  return {
    id: prop.id as string,
    organizationId: prop.organization_id as string,
    name: prop.name as string,
    timezone: tz,
    currencyCode,
    minorUnits,
    businessDate,
  };
}

async function appendStatusHistory(
  db: PoolClient,
  input: {
    propertyId: string;
    reservationId: string;
    eventType:
      | "created"
      | "status_change"
      | "room_assign"
      | "room_move"
      | "upgrade"
      | "modify"
      | "reinstate"
      | "crs_transfer"
      | "deposit_expired";
    fromStatus?: string | null;
    toStatus?: string | null;
    fromUnitId?: string | null;
    toUnitId?: string | null;
    reason?: string;
    metadata?: Record<string, unknown>;
    actorId: string | null;
  },
) {
  await db.query(
    `INSERT INTO reservation_status_history(
       property_id,reservation_id,event_type,from_status,to_status,
       from_unit_id,to_unit_id,reason,metadata,actor_id
     ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
    [
      input.propertyId,
      input.reservationId,
      input.eventType,
      input.fromStatus ?? null,
      input.toStatus ?? null,
      input.fromUnitId ?? null,
      input.toUnitId ?? null,
      input.reason ?? "",
      JSON.stringify(input.metadata ?? {}),
      input.actorId,
    ],
  );
}

export async function createReservation(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  rawInput: unknown,
  nowUtc = new Date(),
) {
  const d = createReservationSchema.parse(rawInput);

  if (d.dayUseStartTime) assertWallTime(d.dayUseStartTime);
  if (d.dayUseEndTime) assertWallTime(d.dayUseEndTime);

  // Idempotent replay check: return existing reservation for same (property, idempotencyKey).
  const existing = (
    await db.query(
      "SELECT * FROM reservations WHERE property_id=$1 AND idempotency_key=$2",
      [propertyId, d.idempotencyKey],
    )
  ).rows[0];
  if (existing) {
    const rooms = (
      await db.query(
        "SELECT * FROM reservation_rooms WHERE property_id=$1 AND reservation_id=$2 ORDER BY created_at",
        [propertyId, existing.id],
      )
    ).rows;
    return { reservation: existing, rooms, idempotentReplay: true };
  }

  const prop = await loadPropertyContext(db, propertyId, nowUtc);
  const guest = (
    await db.query(
      "SELECT id FROM guests WHERE id=$1 AND organization_id=$2 AND merged_into_guest_id IS NULL",
      [d.primaryGuestId, prop.organizationId],
    )
  ).rows[0];
  if (!guest) {
    throw new HttpError(404, "Active primary guest profile not found");
  }

  const isCompOrHouse =
    d.stayType === "complimentary" || d.stayType === "house_use";

  let overallCheckIn = d.rooms[0].checkInDate;
  let overallCheckOut = d.rooms[0].checkOutDate;
  let subtotalMinor = BigInt(0);
  let taxMinor = BigInt(0);
  const fingerprints: string[] = [];

  type PreparedRoom = {
    line: (typeof d.rooms)[number];
    holdId: string;
    assignedUnitId: string | null;
    roomTotalMinor: bigint;
    taxTotalMinor: bigint;
    nightlyBreakdown: unknown[];
  };
  const preparedRooms: PreparedRoom[] = [];

  for (let idx = 0; idx < d.rooms.length; idx++) {
    const line = d.rooms[idx];
    if (line.checkInDate < overallCheckIn) overallCheckIn = line.checkInDate;
    if (line.checkOutDate > overallCheckOut)
      overallCheckOut = line.checkOutDate;

    let roomTotalMinor = BigInt(0);
    let taxTotalMinor = BigInt(0);
    let nightlyBreakdown: unknown[] = [];

    if (!isCompOrHouse) {
      if (line.ratePlanId) {
        const quote = await calculateLiveQuote(
          db,
          propertyId,
          {
            roomTypeId: line.roomTypeId,
            ratePlanId: line.ratePlanId,
            packageId: line.packageId ?? null,
            checkInDate: line.checkInDate,
            checkOutDate: line.checkOutDate,
            adults: line.adults,
            childrenAges: line.childrenAges,
            infants: line.infants,
            extraBeds: line.extraBeds,
            roomsRequested: 1,
          },
          nowUtc,
        );
        if (!quote.eligible) {
          throw new HttpError(
            409,
            `Quote ineligible for booking: ${quote.denialReasons.join("; ")}`,
          );
        }
        if (
          line.expectedQuoteFingerprint &&
          quote.quoteFingerprint !== line.expectedQuoteFingerprint
        ) {
          throw new HttpError(
            409,
            "Quote has gone stale due to inventory, rate, or tax changes; please re-quote",
          );
        }
        roomTotalMinor = BigInt(quote.subtotalNetMinor);
        taxTotalMinor =
          BigInt(quote.grandTotalMinor) - BigInt(quote.subtotalNetMinor);
        if (taxTotalMinor < BigInt(0)) taxTotalMinor = BigInt(0);
        nightlyBreakdown = quote.nightlyBreakdown;
        fingerprints.push(quote.quoteFingerprint);
      } else if (line.manualRateMinor !== undefined) {
        if (line.manualRateMinor < BigInt(0)) {
          throw new HttpError(400, "manualRateMinor cannot be negative");
        }
        roomTotalMinor = line.manualRateMinor;
      } else {
        const rt = (
          await db.query(
            "SELECT id FROM room_types WHERE id=$1 AND property_id=$2",
            [line.roomTypeId, propertyId],
          )
        ).rows[0];
        if (!rt) throw new HttpError(404, "Room category not found");
        const defaultPlan = (
          await db.query(
            "SELECT base_rate_minor FROM rate_plans WHERE property_id=$1 AND room_type_id=$2 AND is_active=true ORDER BY created_at ASC LIMIT 1",
            [propertyId, line.roomTypeId],
          )
        ).rows[0];
        const nights = enumerateStayDates(
          line.checkInDate,
          line.checkOutDate,
        ).length;
        roomTotalMinor = defaultPlan
          ? BigInt(defaultPlan.base_rate_minor) * BigInt(nights)
          : BigInt(0);
      }
    }

    // Acquire atomic S1B availability hold (respecting cross-category shared-inventory exclusivity).
    const holdResult = await createAvailabilityHold(
      db,
      user,
      propertyId,
      {
        roomTypeId: line.roomTypeId,
        unitId: line.unitId ?? null,
        allotmentId: line.allotmentId ?? null,
        idempotencyKey: `res:${d.idempotencyKey}:room:${idx}`,
        checkInDate: line.checkInDate,
        checkOutDate: line.checkOutDate,
        quantity: 1,
        sourceChannel: d.sourceChannel,
        ttlMinutes: d.holdTtlMinutes,
      },
      nowUtc,
    );

    if (d.confirmImmediately) {
      await commitAvailabilityHold(
        db,
        user,
        propertyId,
        holdResult.hold.id,
        nowUtc,
      );
    }

    subtotalMinor += roomTotalMinor;
    taxMinor += taxTotalMinor;

    const assignedUnitId =
      line.unitId ??
      (holdResult.hold.unit_id ? String(holdResult.hold.unit_id) : null);

    preparedRooms.push({
      line,
      holdId: holdResult.hold.id,
      assignedUnitId,
      roomTotalMinor,
      taxTotalMinor,
      nightlyBreakdown,
    });
  }

  let discountMinor = BigInt(0);
  let promoCodeApplied: string | null = null;
  if (d.promoCode && !isCompOrHouse) {
    const nights = Math.max(
      1,
      calendarDaysBetween(overallCheckIn, overallCheckOut),
    );
    const consumed = await consumePromoCodeInTransaction(
      db,
      propertyId,
      d.promoCode,
      overallCheckIn,
      nights,
      subtotalMinor,
      prop.currencyCode,
    );
    discountMinor = consumed.discountMinor;
    promoCodeApplied = consumed.code;
  }

  const grandTotalMinor =
    subtotalMinor + taxMinor - discountMinor < BigInt(0)
      ? BigInt(0)
      : subtotalMinor + taxMinor - discountMinor;

  const initialStatus: ReservationStatus = d.confirmImmediately
    ? "confirmed"
    : "held";
  const depositDueAt =
    !d.confirmImmediately && d.depositDueMinutes
      ? new Date(nowUtc.getTime() + d.depositDueMinutes * 60_000)
      : null;

  const confirmationCode = generateConfirmationCode();
  const reservation = (
    await db.query(
      `INSERT INTO reservations(
         organization_id,property_id,confirmation_code,primary_guest_id,
         group_booking_id,parent_reservation_id,booking_source,source_channel,
         stay_type,status,payment_status,channel_sync_status,
         check_in_date,check_out_date,day_use_start_time,day_use_end_time,
         currency_code,currency_minor_units,quoted_subtotal_minor,quoted_tax_minor,
         quoted_discount_minor,quoted_total_minor,quote_fingerprint,promo_code_applied,
         cancellation_policy_snapshot,attribution,deposit_due_at,idempotency_key,
         business_date_created,notes,created_by
       ) VALUES(
         $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'unpaid',
         CASE WHEN $7='ota' THEN 'pending' ELSE 'not_applicable' END,
         $11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29
       ) RETURNING *`,
      [
        prop.organizationId,
        propertyId,
        confirmationCode,
        d.primaryGuestId,
        d.groupBookingId ?? null,
        d.parentReservationId ?? null,
        d.bookingSource,
        d.sourceChannel,
        d.stayType,
        initialStatus,
        overallCheckIn,
        overallCheckOut,
        d.dayUseStartTime ?? null,
        d.dayUseEndTime ?? null,
        prop.currencyCode,
        prop.minorUnits,
        subtotalMinor.toString(),
        taxMinor.toString(),
        discountMinor.toString(),
        grandTotalMinor.toString(),
        fingerprints.join("|"),
        promoCodeApplied,
        JSON.stringify(d.cancellationPolicy),
        JSON.stringify(d.attribution),
        depositDueAt,
        d.idempotencyKey,
        prop.businessDate,
        d.notes,
        user.id,
      ],
    )
  ).rows[0];

  const insertedRooms = [];
  for (const pr of preparedRooms) {
    const rr = (
      await db.query(
        `INSERT INTO reservation_rooms(
           property_id,reservation_id,room_type_id,rate_plan_id,package_id,
           assigned_unit_id,hold_id,check_in_date,check_out_date,
           adults,children_ages,infants,extra_beds,nightly_breakdown,
           room_total_minor,tax_total_minor
         ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
         RETURNING *`,
        [
          propertyId,
          reservation.id,
          pr.line.roomTypeId,
          pr.line.ratePlanId ?? null,
          pr.line.packageId ?? null,
          pr.assignedUnitId,
          pr.holdId,
          pr.line.checkInDate,
          pr.line.checkOutDate,
          pr.line.adults,
          JSON.stringify(pr.line.childrenAges),
          pr.line.infants,
          pr.line.extraBeds,
          JSON.stringify(pr.nightlyBreakdown),
          pr.roomTotalMinor.toString(),
          pr.taxTotalMinor.toString(),
        ],
      )
    ).rows[0];
    insertedRooms.push(rr);

    await db.query(
      `INSERT INTO reservation_guests(
         organization_id,property_id,reservation_id,reservation_room_id,guest_id,is_primary,guest_role
       ) VALUES($1,$2,$3,$4,$5,true,$6)`,
      [
        prop.organizationId,
        propertyId,
        reservation.id,
        rr.id,
        d.primaryGuestId,
        d.groupBookingId ? "group_member" : "primary",
      ],
    );
    for (const sharerId of pr.line.sharerGuestIds) {
      await db.query(
        `INSERT INTO reservation_guests(
           organization_id,property_id,reservation_id,reservation_room_id,guest_id,is_primary,guest_role
         ) VALUES($1,$2,$3,$4,$5,false,'sharer')`,
        [prop.organizationId, propertyId, reservation.id, rr.id, sharerId],
      );
    }
  }

  if (d.groupBookingId) {
    await db.query(
      "UPDATE group_bookings SET picked_up_rooms=picked_up_rooms+$1 WHERE id=$2 AND property_id=$3",
      [preparedRooms.length, d.groupBookingId, propertyId],
    );
  }

  await appendStatusHistory(db, {
    propertyId,
    reservationId: reservation.id,
    eventType: "created",
    fromStatus: null,
    toStatus: initialStatus,
    reason: d.notes || `Created via ${d.bookingSource}`,
    metadata: {
      rooms: preparedRooms.length,
      stayType: d.stayType,
      promoCodeApplied,
    },
    actorId: user.id,
  });

  await audit(db, user.id, "reservation.create", "reservation", reservation.id);
  return { reservation, rooms: insertedRooms, idempotentReplay: false };
}

export async function confirmHeldReservation(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  reservationId: string,
  reason = "Confirmed",
  nowUtc = new Date(),
) {
  const res = (
    await db.query(
      "SELECT * FROM reservations WHERE id=$1 AND property_id=$2 FOR UPDATE",
      [reservationId, propertyId],
    )
  ).rows[0];
  if (!res) throw new HttpError(404, "Reservation not found");
  if (res.status === "confirmed") {
    return { reservation: res, alreadyConfirmed: true };
  }
  assertValidStatusTransition(res.status, "confirmed");

  const rooms = (
    await db.query(
      "SELECT id,hold_id FROM reservation_rooms WHERE property_id=$1 AND reservation_id=$2 ORDER BY id FOR UPDATE",
      [propertyId, reservationId],
    )
  ).rows;
  for (const r of rooms) {
    if (r.hold_id) {
      await commitAvailabilityHold(db, user, propertyId, r.hold_id, nowUtc);
    }
  }

  const updated = (
    await db.query(
      "UPDATE reservations SET status='confirmed' WHERE id=$1 AND property_id=$2 RETURNING *",
      [reservationId, propertyId],
    )
  ).rows[0];

  await appendStatusHistory(db, {
    propertyId,
    reservationId,
    eventType: "status_change",
    fromStatus: res.status,
    toStatus: "confirmed",
    reason,
    actorId: user.id,
  });
  await audit(db, user.id, "reservation.confirm", "reservation", reservationId);
  return { reservation: updated, alreadyConfirmed: false };
}

export async function cancelReservation(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  reservationId: string,
  reason = "Cancelled",
  nowUtc = new Date(),
) {
  const res = (
    await db.query(
      `SELECT *,to_char(check_in_date,'YYYY-MM-DD') AS ci_iso
       FROM reservations WHERE id=$1 AND property_id=$2 FOR UPDATE`,
      [reservationId, propertyId],
    )
  ).rows[0];
  if (!res) throw new HttpError(404, "Reservation not found");
  if (res.status === "cancelled") {
    return {
      reservation: res,
      alreadyCancelled: true,
      refundEligibleMinor: String(res.refund_eligible_minor),
    };
  }
  assertValidStatusTransition(res.status, "cancelled");

  const prop = await loadPropertyContext(db, propertyId, nowUtc);
  const policy: CancellationPolicySnapshot = {
    policyType: res.cancellation_policy_snapshot?.policyType ?? "flexible",
    freeCancelDaysBeforeCheckIn: Number(
      res.cancellation_policy_snapshot?.freeCancelDaysBeforeCheckIn ?? 2,
    ),
    penaltyPercentBps: Number(
      res.cancellation_policy_snapshot?.penaltyPercentBps ?? 10000,
    ),
  };
  const refundCalc = calculateCancellationRefundMinor({
    policy,
    checkInDate: res.ci_iso,
    cancelBusinessDate: prop.businessDate,
    paidOrTotalMinor: BigInt(res.quoted_total_minor),
  });

  const rooms = (
    await db.query(
      "SELECT id,hold_id FROM reservation_rooms WHERE property_id=$1 AND reservation_id=$2 ORDER BY id FOR UPDATE",
      [propertyId, reservationId],
    )
  ).rows;
  for (const r of rooms) {
    if (!r.hold_id) continue;
    const holdRow = (
      await db.query(
        "SELECT status FROM inventory_holds WHERE id=$1 AND property_id=$2",
        [r.hold_id, propertyId],
      )
    ).rows[0];
    if (holdRow?.status === "held") {
      await releaseAvailabilityHold(
        db,
        user,
        propertyId,
        r.hold_id,
        "cancel",
        nowUtc,
      );
    } else if (holdRow?.status === "committed") {
      await releaseCommittedInventoryHold(
        db,
        user,
        propertyId,
        r.hold_id,
        "reservation_cancel",
        reservationId,
        reason,
        nowUtc,
      );
    }
    await db.query(
      "UPDATE reservation_rooms SET status='cancelled' WHERE id=$1",
      [r.id],
    );
  }

  if (res.group_booking_id) {
    await db.query(
      "UPDATE group_bookings SET picked_up_rooms=GREATEST(0,picked_up_rooms-$1) WHERE id=$2 AND property_id=$3",
      [rooms.length, res.group_booking_id, propertyId],
    );
  }

  const updated = (
    await db.query(
      `UPDATE reservations
       SET status='cancelled',cancelled_at=$3,cancellation_reason=$4,refund_eligible_minor=$5
       WHERE id=$1 AND property_id=$2 RETURNING *`,
      [
        reservationId,
        propertyId,
        nowUtc,
        reason,
        refundCalc.refundEligibleMinor.toString(),
      ],
    )
  ).rows[0];

  await appendStatusHistory(db, {
    propertyId,
    reservationId,
    eventType: "status_change",
    fromStatus: res.status,
    toStatus: "cancelled",
    reason,
    metadata: {
      refundEligibleMinor: refundCalc.refundEligibleMinor.toString(),
      penaltyMinor: refundCalc.penaltyMinor.toString(),
      withinFreeWindow: refundCalc.withinFreeWindow,
    },
    actorId: user.id,
  });
  await audit(db, user.id, "reservation.cancel", "reservation", reservationId);

  return {
    reservation: updated,
    alreadyCancelled: false,
    refundEligibleMinor: refundCalc.refundEligibleMinor.toString(),
    penaltyMinor: refundCalc.penaltyMinor.toString(),
    withinFreeWindow: refundCalc.withinFreeWindow,
  };
}

export async function markReservationNoShow(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  reservationId: string,
  reason = "Guest did not arrive",
  nowUtc = new Date(),
) {
  const res = (
    await db.query(
      "SELECT * FROM reservations WHERE id=$1 AND property_id=$2 FOR UPDATE",
      [reservationId, propertyId],
    )
  ).rows[0];
  if (!res) throw new HttpError(404, "Reservation not found");
  if (res.status === "no_show")
    return { reservation: res, alreadyNoShow: true };
  assertValidStatusTransition(res.status, "no_show");

  const rooms = (
    await db.query(
      "SELECT id,hold_id FROM reservation_rooms WHERE property_id=$1 AND reservation_id=$2 ORDER BY id FOR UPDATE",
      [propertyId, reservationId],
    )
  ).rows;
  for (const r of rooms) {
    if (r.hold_id) {
      await releaseCommittedInventoryHold(
        db,
        user,
        propertyId,
        r.hold_id,
        "reservation_no_show",
        reservationId,
        reason,
        nowUtc,
      );
    }
    await db.query(
      "UPDATE reservation_rooms SET status='cancelled' WHERE id=$1",
      [r.id],
    );
  }

  const updated = (
    await db.query(
      "UPDATE reservations SET status='no_show',cancellation_reason=$3 WHERE id=$1 AND property_id=$2 RETURNING *",
      [reservationId, propertyId, reason],
    )
  ).rows[0];

  await appendStatusHistory(db, {
    propertyId,
    reservationId,
    eventType: "status_change",
    fromStatus: res.status,
    toStatus: "no_show",
    reason,
    actorId: user.id,
  });
  await audit(db, user.id, "reservation.no_show", "reservation", reservationId);
  return { reservation: updated, alreadyNoShow: false };
}

export async function reinstateCancelledReservation(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  reservationId: string,
  reason = "Reinstated",
  nowUtc = new Date(),
) {
  const res = (
    await db.query(
      "SELECT * FROM reservations WHERE id=$1 AND property_id=$2 FOR UPDATE",
      [reservationId, propertyId],
    )
  ).rows[0];
  if (!res) throw new HttpError(404, "Reservation not found");
  assertValidStatusTransition(res.status, "confirmed");

  const rooms = (
    await db.query(
      `SELECT id,room_type_id,assigned_unit_id,
              to_char(check_in_date,'YYYY-MM-DD') AS ci,
              to_char(check_out_date,'YYYY-MM-DD') AS co
       FROM reservation_rooms WHERE property_id=$1 AND reservation_id=$2 ORDER BY id FOR UPDATE`,
      [propertyId, reservationId],
    )
  ).rows;

  const suffix = randomBytes(4).toString("hex");
  for (const r of rooms) {
    const newHold = await createAvailabilityHold(
      db,
      user,
      propertyId,
      {
        roomTypeId: r.room_type_id,
        unitId: r.assigned_unit_id ?? null,
        idempotencyKey: `reinstate:${reservationId}:${r.id}:${suffix}`,
        checkInDate: r.ci,
        checkOutDate: r.co,
        quantity: 1,
        sourceChannel: res.source_channel,
      },
      nowUtc,
    );
    await commitAvailabilityHold(db, user, propertyId, newHold.hold.id, nowUtc);
    await db.query(
      "UPDATE reservation_rooms SET hold_id=$1,status='reserved' WHERE id=$2",
      [newHold.hold.id, r.id],
    );
  }

  if (res.group_booking_id) {
    await db.query(
      "UPDATE group_bookings SET picked_up_rooms=picked_up_rooms+$1 WHERE id=$2 AND property_id=$3",
      [rooms.length, res.group_booking_id, propertyId],
    );
  }

  const updated = (
    await db.query(
      "UPDATE reservations SET status='confirmed',cancelled_at=NULL,cancellation_reason=NULL WHERE id=$1 AND property_id=$2 RETURNING *",
      [reservationId, propertyId],
    )
  ).rows[0];

  await appendStatusHistory(db, {
    propertyId,
    reservationId,
    eventType: "reinstate",
    fromStatus: res.status,
    toStatus: "confirmed",
    reason,
    actorId: user.id,
  });
  await audit(
    db,
    user.id,
    "reservation.reinstate",
    "reservation",
    reservationId,
  );
  return updated;
}

export async function modifyReservation(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  rawInput: unknown,
  nowUtc = new Date(),
) {
  const d = modifyReservationSchema.parse(rawInput);
  const res = (
    await db.query(
      "SELECT * FROM reservations WHERE id=$1 AND property_id=$2 FOR UPDATE",
      [d.reservationId, propertyId],
    )
  ).rows[0];
  if (!res) throw new HttpError(404, "Reservation not found");
  if (!["held", "confirmed", "in_house"].includes(res.status)) {
    throw new HttpError(
      409,
      `Cannot modify reservation in status ${res.status}`,
    );
  }

  const room = (
    await db.query(
      "SELECT * FROM reservation_rooms WHERE id=$1 AND reservation_id=$2 AND property_id=$3 FOR UPDATE",
      [d.reservationRoomId, d.reservationId, propertyId],
    )
  ).rows[0];
  if (!room) throw new HttpError(404, "Reservation room line not found");

  const nextRoomTypeId = d.newRoomTypeId ?? room.room_type_id;
  const nextRatePlanId =
    d.newRatePlanId !== undefined ? d.newRatePlanId : room.rate_plan_id;
  const nextAdults = d.adults ?? room.adults;

  // Release old hold first inside this transaction (if the new hold fails, transaction rolls back atomically!).
  if (room.hold_id) {
    const oldHold = (
      await db.query(
        "SELECT status FROM inventory_holds WHERE id=$1 AND property_id=$2",
        [room.hold_id, propertyId],
      )
    ).rows[0];
    if (oldHold?.status === "held") {
      await releaseAvailabilityHold(
        db,
        user,
        propertyId,
        room.hold_id,
        "release",
        nowUtc,
      );
    } else if (oldHold?.status === "committed") {
      await releaseCommittedInventoryHold(
        db,
        user,
        propertyId,
        room.hold_id,
        "reservation_modify",
        d.reservationId,
        d.reason,
        nowUtc,
      );
    }
  }

  // Reprice if rate plan exists and stay is not comp/house_use.
  let nextRoomTotal = BigInt(room.room_total_minor);
  let nextTaxTotal = BigInt(room.tax_total_minor);
  let nextBreakdown = room.nightly_breakdown;
  if (
    nextRatePlanId &&
    res.stay_type !== "complimentary" &&
    res.stay_type !== "house_use"
  ) {
    const quote = await calculateLiveQuote(
      db,
      propertyId,
      {
        roomTypeId: nextRoomTypeId,
        ratePlanId: nextRatePlanId,
        packageId: room.package_id ?? null,
        checkInDate: d.newCheckInDate,
        checkOutDate: d.newCheckOutDate,
        adults: nextAdults,
        childrenAges: room.children_ages ?? [],
        infants: room.infants,
        extraBeds: room.extra_beds,
        roomsRequested: 1,
      },
      nowUtc,
    );
    if (!quote.eligible) {
      throw new HttpError(
        409,
        `Modified stay is not eligible: ${quote.denialReasons.join("; ")}`,
      );
    }
    nextRoomTotal = BigInt(quote.subtotalNetMinor);
    nextTaxTotal =
      BigInt(quote.grandTotalMinor) - BigInt(quote.subtotalNetMinor);
    if (nextTaxTotal < BigInt(0)) nextTaxTotal = BigInt(0);
    nextBreakdown = quote.nightlyBreakdown;
  }

  const suffix = randomBytes(4).toString("hex");
  const newHold = await createAvailabilityHold(
    db,
    user,
    propertyId,
    {
      roomTypeId: nextRoomTypeId,
      unitId: d.newUnitId ?? null,
      idempotencyKey: `modify:${d.reservationId}:${room.id}:${suffix}`,
      checkInDate: d.newCheckInDate,
      checkOutDate: d.newCheckOutDate,
      quantity: 1,
      sourceChannel: res.source_channel,
    },
    nowUtc,
  );
  if (res.status === "confirmed" || res.status === "in_house") {
    await commitAvailabilityHold(db, user, propertyId, newHold.hold.id, nowUtc);
  }

  const updatedRoom = (
    await db.query(
      `UPDATE reservation_rooms
       SET room_type_id=$1,rate_plan_id=$2,assigned_unit_id=$3,hold_id=$4,
           check_in_date=$5,check_out_date=$6,adults=$7,nightly_breakdown=$8,
           room_total_minor=$9,tax_total_minor=$10
       WHERE id=$11 RETURNING *`,
      [
        nextRoomTypeId,
        nextRatePlanId,
        d.newUnitId ?? newHold.hold.unit_id ?? null,
        newHold.hold.id,
        d.newCheckInDate,
        d.newCheckOutDate,
        nextAdults,
        JSON.stringify(nextBreakdown),
        nextRoomTotal.toString(),
        nextTaxTotal.toString(),
        room.id,
      ],
    )
  ).rows[0];

  // Recompute reservation aggregate dates & totals.
  const agg = (
    await db.query(
      `SELECT min(check_in_date) AS min_ci, max(check_out_date) AS max_co,
              coalesce(sum(room_total_minor),0)::text AS sub,
              coalesce(sum(tax_total_minor),0)::text AS tax
       FROM reservation_rooms WHERE reservation_id=$1 AND property_id=$2`,
      [d.reservationId, propertyId],
    )
  ).rows[0];
  const nextSubtotal = BigInt(agg.sub);
  const nextTax = BigInt(agg.tax);
  const nextTotal =
    nextSubtotal + nextTax - BigInt(res.quoted_discount_minor) < BigInt(0)
      ? BigInt(0)
      : nextSubtotal + nextTax - BigInt(res.quoted_discount_minor);

  const updatedRes = (
    await db.query(
      `UPDATE reservations
       SET check_in_date=$1,check_out_date=$2,quoted_subtotal_minor=$3,
           quoted_tax_minor=$4,quoted_total_minor=$5
       WHERE id=$6 RETURNING *`,
      [
        agg.min_ci,
        agg.max_co,
        nextSubtotal.toString(),
        nextTax.toString(),
        nextTotal.toString(),
        d.reservationId,
      ],
    )
  ).rows[0];

  await appendStatusHistory(db, {
    propertyId,
    reservationId: d.reservationId,
    eventType: "modify",
    fromStatus: res.status,
    toStatus: res.status,
    fromUnitId: room.assigned_unit_id,
    toUnitId: updatedRoom.assigned_unit_id,
    reason: d.reason,
    metadata: {
      newCheckInDate: d.newCheckInDate,
      newCheckOutDate: d.newCheckOutDate,
      newRoomTypeId: nextRoomTypeId,
    },
    actorId: user.id,
  });
  await audit(
    db,
    user.id,
    "reservation.modify",
    "reservation",
    d.reservationId,
  );
  return { reservation: updatedRes, room: updatedRoom };
}

export async function suggestRoomsForCheckIn(
  db: PoolClient,
  propertyId: string,
  roomTypeId: string,
  checkInDate: string,
  checkOutDate: string,
  preferAccessible = false,
) {
  const nights = enumerateStayDates(checkInDate, checkOutDate);
  const units = (
    await db.query(
      `SELECT id,unit_code,housekeeping_status,is_accessible
       FROM inventory_units
       WHERE property_id=$1 AND room_type_id=$2 AND is_sellable=true AND status='active'`,
      [propertyId, roomTypeId],
    )
  ).rows;
  if (units.length === 0) return [];
  const busy = (
    await db.query(
      `SELECT DISTINCT unit_id
       FROM inventory_unit_nights
       WHERE property_id=$1 AND unit_id = ANY($2::uuid[])
         AND stay_date = ANY($3::date[])
         AND state <> 'available'`,
      [propertyId, units.map((u) => u.id), nights],
    )
  ).rows;
  const busySet = new Set(busy.map((b) => String(b.unit_id)));
  const candidates: UnitCandidate[] = units.map((u) => ({
    id: u.id,
    unitCode: u.unit_code,
    housekeepingStatus: u.housekeeping_status,
    isAccessible: Boolean(u.is_accessible),
    occupied: busySet.has(String(u.id)),
  }));
  return rankUnitAssignmentSuggestions(candidates, preferAccessible);
}

export async function checkInReservation(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  rawInput: unknown,
  nowUtc = new Date(),
) {
  const d = checkInSchema.parse(rawInput);
  const res = (
    await db.query(
      "SELECT * FROM reservations WHERE id=$1 AND property_id=$2 FOR UPDATE",
      [d.reservationId, propertyId],
    )
  ).rows[0];
  if (!res) throw new HttpError(404, "Reservation not found");
  assertValidStatusTransition(res.status, "in_house");

  const rooms = (
    await db.query(
      `SELECT id,room_type_id,assigned_unit_id,hold_id,
              to_char(check_in_date,'YYYY-MM-DD') AS ci,
              to_char(check_out_date,'YYYY-MM-DD') AS co
       FROM reservation_rooms WHERE property_id=$1 AND reservation_id=$2 ORDER BY id FOR UPDATE`,
      [propertyId, d.reservationId],
    )
  ).rows;

  const assignmentMap = new Map(
    d.unitAssignments.map((a) => [a.reservationRoomId, a.unitId]),
  );

  for (const r of rooms) {
    let targetUnitId =
      assignmentMap.get(r.id) ?? (r.assigned_unit_id as string | null);
    if (!targetUnitId) {
      const suggestions = await suggestRoomsForCheckIn(
        db,
        propertyId,
        r.room_type_id,
        r.ci,
        r.co,
      );
      const ready = d.allowDirtyOverride
        ? suggestions[0]
        : suggestions.find((s) => s.housekeepingStatus !== "dirty");
      if (ready) targetUnitId = ready.id;
    }
    if (targetUnitId) {
      const unitRow = (
        await db.query(
          "SELECT id,housekeeping_status FROM inventory_units WHERE id=$1 AND property_id=$2",
          [targetUnitId, propertyId],
        )
      ).rows[0];
      if (!unitRow) throw new HttpError(404, "Assigned unit not found");
      if (unitRow.housekeeping_status === "dirty" && !d.allowDirtyOverride) {
        throw new HttpError(
          409,
          "Assigned room is marked dirty; inspect/clean it or pass allowDirtyOverride",
        );
      }
      if (r.hold_id && targetUnitId !== r.assigned_unit_id) {
        await moveCommittedUnitAssignment(
          db,
          user,
          propertyId,
          r.hold_id,
          targetUnitId,
          d.reservationId,
          "check_in_assignment",
          nowUtc,
        );
      }
      await db.query(
        "UPDATE reservation_rooms SET assigned_unit_id=$1,status='checked_in' WHERE id=$2",
        [targetUnitId, r.id],
      );
    } else {
      await db.query(
        "UPDATE reservation_rooms SET status='checked_in' WHERE id=$1",
        [r.id],
      );
    }
  }

  const updated = (
    await db.query(
      `UPDATE reservations
       SET status='in_house',checked_in_at=$3,
           early_checkin_fee_minor=early_checkin_fee_minor+$4
       WHERE id=$1 AND property_id=$2 RETURNING *`,
      [d.reservationId, propertyId, nowUtc, d.earlyCheckInFeeMinor.toString()],
    )
  ).rows[0];

  await appendStatusHistory(db, {
    propertyId,
    reservationId: d.reservationId,
    eventType: "status_change",
    fromStatus: res.status,
    toStatus: "in_house",
    reason: "Guest checked in",
    metadata: { earlyCheckInFeeMinor: d.earlyCheckInFeeMinor.toString() },
    actorId: user.id,
  });
  await audit(
    db,
    user.id,
    "reservation.check_in",
    "reservation",
    d.reservationId,
  );
  return updated;
}

export async function moveOrUpgradeReservationRoom(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  rawInput: unknown,
  nowUtc = new Date(),
) {
  const d = moveRoomSchema.parse(rawInput);
  const res = (
    await db.query(
      "SELECT * FROM reservations WHERE id=$1 AND property_id=$2 FOR UPDATE",
      [d.reservationId, propertyId],
    )
  ).rows[0];
  if (!res) throw new HttpError(404, "Reservation not found");
  if (!["confirmed", "in_house"].includes(res.status)) {
    throw new HttpError(
      409,
      `Cannot move room while reservation is ${res.status}`,
    );
  }
  const room = (
    await db.query(
      "SELECT * FROM reservation_rooms WHERE id=$1 AND reservation_id=$2 AND property_id=$3 FOR UPDATE",
      [d.reservationRoomId, d.reservationId, propertyId],
    )
  ).rows[0];
  if (!room) throw new HttpError(404, "Reservation room line not found");
  const targetUnit = (
    await db.query(
      "SELECT id,room_type_id,housekeeping_status FROM inventory_units WHERE id=$1 AND property_id=$2",
      [d.targetUnitId, propertyId],
    )
  ).rows[0];
  if (!targetUnit) throw new HttpError(404, "Target unit not found");

  if (room.hold_id) {
    await moveCommittedUnitAssignment(
      db,
      user,
      propertyId,
      room.hold_id,
      d.targetUnitId,
      d.reservationId,
      d.reason,
      nowUtc,
    );
  }

  const prevUnitId = room.assigned_unit_id as string | null;
  if (prevUnitId && res.status === "in_house") {
    await db.query(
      "UPDATE inventory_units SET housekeeping_status='dirty' WHERE id=$1 AND property_id=$2",
      [prevUnitId, propertyId],
    );
  }

  const updatedRoom = (
    await db.query(
      "UPDATE reservation_rooms SET assigned_unit_id=$1,room_type_id=$2 WHERE id=$3 RETURNING *",
      [d.targetUnitId, targetUnit.room_type_id, room.id],
    )
  ).rows[0];

  await appendStatusHistory(db, {
    propertyId,
    reservationId: d.reservationId,
    eventType: d.isUpgrade ? "upgrade" : "room_move",
    fromStatus: res.status,
    toStatus: res.status,
    fromUnitId: prevUnitId,
    toUnitId: d.targetUnitId,
    reason: d.reason,
    actorId: user.id,
  });
  await audit(
    db,
    user.id,
    d.isUpgrade ? "reservation.upgrade" : "reservation.room_move",
    "reservation",
    d.reservationId,
  );
  return updatedRoom;
}

export async function checkOutReservation(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  rawInput: unknown,
  nowUtc = new Date(),
) {
  const d = checkOutSchema.parse(rawInput);
  const res = (
    await db.query(
      "SELECT * FROM reservations WHERE id=$1 AND property_id=$2 FOR UPDATE",
      [d.reservationId, propertyId],
    )
  ).rows[0];
  if (!res) throw new HttpError(404, "Reservation not found");
  assertValidStatusTransition(res.status, "checked_out");

  const rooms = (
    await db.query(
      "SELECT id,assigned_unit_id FROM reservation_rooms WHERE property_id=$1 AND reservation_id=$2 FOR UPDATE",
      [propertyId, d.reservationId],
    )
  ).rows;
  for (const r of rooms) {
    await db.query(
      "UPDATE reservation_rooms SET status='checked_out' WHERE id=$1",
      [r.id],
    );
    if (r.assigned_unit_id) {
      await db.query(
        "UPDATE inventory_units SET housekeeping_status='dirty' WHERE id=$1 AND property_id=$2",
        [r.assigned_unit_id, propertyId],
      );
    }
  }

  const updated = (
    await db.query(
      `UPDATE reservations
       SET status='checked_out',checked_out_at=$3,
           late_checkout_fee_minor=late_checkout_fee_minor+$4
       WHERE id=$1 AND property_id=$2 RETURNING *`,
      [d.reservationId, propertyId, nowUtc, d.lateCheckOutFeeMinor.toString()],
    )
  ).rows[0];

  await appendStatusHistory(db, {
    propertyId,
    reservationId: d.reservationId,
    eventType: "status_change",
    fromStatus: res.status,
    toStatus: "checked_out",
    reason: d.notes || "Guest checked out",
    metadata: { lateCheckOutFeeMinor: d.lateCheckOutFeeMinor.toString() },
    actorId: user.id,
  });
  await audit(
    db,
    user.id,
    "reservation.check_out",
    "reservation",
    d.reservationId,
  );
  return updated;
}

export async function updateUnitHousekeepingStatus(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  unitId: string,
  status: "clean" | "dirty" | "inspected",
) {
  const updated = (
    await db.query(
      "UPDATE inventory_units SET housekeeping_status=$1 WHERE id=$2 AND property_id=$3 RETURNING *",
      [status, unitId, propertyId],
    )
  ).rows[0];
  if (!updated) throw new HttpError(404, "Inventory unit not found");
  await audit(
    db,
    user.id,
    "unit.housekeeping.update",
    "inventory_unit",
    unitId,
  );
  return updated;
}

export async function sweepExpiredDepositDeadlines(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  nowUtc = new Date(),
) {
  const overdue = (
    await db.query(
      `SELECT id FROM reservations
       WHERE property_id=$1
         AND status IN ('tentative','held')
         AND payment_status IN ('unpaid','pending','failed')
         AND deposit_due_at IS NOT NULL
         AND deposit_due_at <= $2
       ORDER BY deposit_due_at ASC`,
      [propertyId, nowUtc],
    )
  ).rows;
  let releasedCount = 0;
  for (const row of overdue) {
    await cancelReservation(
      db,
      user,
      propertyId,
      row.id,
      "Auto-released: deposit deadline expired",
      nowUtc,
    );
    await appendStatusHistory(db, {
      propertyId,
      reservationId: row.id,
      eventType: "deposit_expired",
      fromStatus: "held",
      toStatus: "cancelled",
      reason: "Deposit deadline passed without verified payment",
      actorId: user.id,
    });
    releasedCount++;
  }
  return { releasedCount };
}

export async function transferReservationAcrossProperties(
  db: PoolClient,
  user: Actor,
  sourcePropertyId: string,
  rawInput: unknown,
  nowUtc = new Date(),
) {
  const d = crsTransferSchema.parse(rawInput);
  if (d.targetPropertyId === sourcePropertyId) {
    throw new HttpError(
      400,
      "Target property must differ from source property",
    );
  }

  // Enforce explicit permission check on BOTH source and target properties (D-14).
  await propertyAccess(db, user, sourcePropertyId, "property.write");
  await propertyAccess(db, user, d.targetPropertyId, "property.write");

  const srcProp = await loadPropertyContext(db, sourcePropertyId, nowUtc);
  const dstProp = await loadPropertyContext(db, d.targetPropertyId, nowUtc);
  if (srcProp.organizationId !== dstProp.organizationId) {
    throw new HttpError(
      403,
      "CRS transfers are only permitted between properties in the same organization",
    );
  }

  const srcRes = (
    await db.query(
      `SELECT *,to_char(check_in_date,'YYYY-MM-DD') AS ci,to_char(check_out_date,'YYYY-MM-DD') AS co
       FROM reservations WHERE id=$1 AND property_id=$2 FOR UPDATE`,
      [d.reservationId, sourcePropertyId],
    )
  ).rows[0];
  if (!srcRes) throw new HttpError(404, "Source reservation not found");
  if (!["held", "confirmed"].includes(srcRes.status)) {
    throw new HttpError(
      409,
      `Cannot transfer reservation in status ${srcRes.status}`,
    );
  }

  // Create target reservation preserving original booking_source (roadmap invariant).
  const createdTarget = await createReservation(
    db,
    user,
    d.targetPropertyId,
    {
      primaryGuestId: srcRes.primary_guest_id,
      bookingSource: srcRes.booking_source,
      sourceChannel: srcRes.source_channel,
      stayType: srcRes.stay_type,
      idempotencyKey: `crs-transfer:${srcRes.id}:${d.targetPropertyId}`,
      confirmImmediately: srcRes.status === "confirmed",
      notes: `CRS transfer from ${srcProp.name}: ${d.reason}`,
      attribution: {
        ...(srcRes.attribution ?? {}),
        crsTransferredFromPropertyId: sourcePropertyId,
        crsTransferredFromReservationId: srcRes.id,
      },
      rooms: [
        {
          roomTypeId: d.targetRoomTypeId,
          ratePlanId: d.targetRatePlanId ?? null,
          checkInDate: srcRes.ci,
          checkOutDate: srcRes.co,
          adults: 2,
        },
      ],
    },
    nowUtc,
  );

  await db.query(
    "UPDATE reservations SET transferred_from_reservation_id=$1 WHERE id=$2",
    [srcRes.id, createdTarget.reservation.id],
  );

  await cancelReservation(
    db,
    user,
    sourcePropertyId,
    srcRes.id,
    `CRS transferred to property ${dstProp.name}: ${d.reason}`,
    nowUtc,
  );

  await appendStatusHistory(db, {
    propertyId: sourcePropertyId,
    reservationId: srcRes.id,
    eventType: "crs_transfer",
    fromStatus: srcRes.status,
    toStatus: "cancelled",
    reason: d.reason,
    metadata: {
      targetPropertyId: d.targetPropertyId,
      targetReservationId: createdTarget.reservation.id,
    },
    actorId: user.id,
  });
  await appendStatusHistory(db, {
    propertyId: d.targetPropertyId,
    reservationId: createdTarget.reservation.id,
    eventType: "crs_transfer",
    fromStatus: null,
    toStatus: createdTarget.reservation.status,
    reason: d.reason,
    metadata: {
      sourcePropertyId,
      sourceReservationId: srcRes.id,
    },
    actorId: user.id,
  });

  return {
    sourceReservationId: srcRes.id,
    targetReservation: createdTarget.reservation,
  };
}

export async function createGroupBooking(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  rawInput: unknown,
  nowUtc = new Date(),
) {
  const d = createGroupBookingSchema.parse(rawInput);
  const prop = await loadPropertyContext(db, propertyId, nowUtc);
  const group = (
    await db.query(
      `INSERT INTO group_bookings(
         organization_id,property_id,group_code,name,organizer_name,
         contact_guest_id,allotment_id,arrival_date,departure_date,
         contracted_rooms,attrition_cutoff_date,attrition_percent_bps,
         currency_code,notes,created_by
       ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
       RETURNING *`,
      [
        prop.organizationId,
        propertyId,
        d.groupCode,
        d.name,
        d.organizerName,
        d.contactGuestId ?? null,
        d.allotmentId ?? null,
        d.arrivalDate,
        d.departureDate,
        d.contractedRooms,
        d.attritionCutoffDate ?? null,
        d.attritionPercentBps,
        prop.currencyCode,
        d.notes,
        user.id,
      ],
    )
  ).rows[0];
  await audit(db, user.id, "group_booking.create", "group_booking", group.id);
  return group;
}

export async function groupBulkCheckInOrOut(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  groupBookingId: string,
  action: "check_in" | "check_out",
  nowUtc = new Date(),
) {
  const group = (
    await db.query(
      "SELECT * FROM group_bookings WHERE id=$1 AND property_id=$2 FOR UPDATE",
      [groupBookingId, propertyId],
    )
  ).rows[0];
  if (!group) throw new HttpError(404, "Group booking not found");
  const targetStatus = action === "check_in" ? "confirmed" : "in_house";
  const rows = (
    await db.query(
      "SELECT id FROM reservations WHERE property_id=$1 AND group_booking_id=$2 AND status=$3 ORDER BY created_at",
      [propertyId, groupBookingId, targetStatus],
    )
  ).rows;
  for (const r of rows) {
    if (action === "check_in") {
      await checkInReservation(
        db,
        user,
        propertyId,
        { reservationId: r.id, allowDirtyOverride: false },
        nowUtc,
      );
    } else {
      await checkOutReservation(
        db,
        user,
        propertyId,
        { reservationId: r.id },
        nowUtc,
      );
    }
  }
  await db.query(
    "UPDATE group_bookings SET status=$1 WHERE id=$2 AND property_id=$3",
    [
      action === "check_in" ? "in_house" : "completed",
      groupBookingId,
      propertyId,
    ],
  );
  return { groupBookingId, action, processedReservations: rows.length };
}

export async function createWaitlistEntry(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  rawInput: unknown,
  nowUtc = new Date(),
) {
  const d = createWaitlistSchema.parse(rawInput);
  const prop = await loadPropertyContext(db, propertyId, nowUtc);
  const entry = (
    await db.query(
      `INSERT INTO waitlist_entries(
         organization_id,property_id,guest_id,room_type_id,
         check_in_date,check_out_date,rooms_requested,priority,notes,created_by
       ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
      [
        prop.organizationId,
        propertyId,
        d.guestId,
        d.roomTypeId,
        d.checkInDate,
        d.checkOutDate,
        d.roomsRequested,
        d.priority,
        d.notes,
        user.id,
      ],
    )
  ).rows[0];
  await audit(db, user.id, "waitlist.create", "waitlist_entry", entry.id);
  return entry;
}

export async function openFrontDeskShift(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  rawInput: unknown,
  nowUtc = new Date(),
) {
  const d = openShiftSchema.parse(rawInput);
  const prop = await loadPropertyContext(db, propertyId, nowUtc);
  const shift = (
    await db.query(
      `INSERT INTO front_desk_shifts(
         property_id,business_date,staff_user_id,shift_label,currency_code,
         opening_cash_minor,expected_cash_minor,handover_notes
       ) VALUES($1,$2,$3,$4,$5,$6,$6,$7) RETURNING *`,
      [
        propertyId,
        prop.businessDate,
        user.id,
        d.shiftLabel,
        prop.currencyCode,
        d.openingCashMinor.toString(),
        d.handoverNotes,
      ],
    )
  ).rows[0];
  await audit(db, user.id, "shift.open", "front_desk_shift", shift.id);
  return shift;
}

export async function closeFrontDeskShift(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  rawInput: unknown,
  nowUtc = new Date(),
) {
  const d = closeShiftSchema.parse(rawInput);
  const variance = d.actualCashMinor - d.expectedCashMinor;
  const shift = (
    await db.query(
      `UPDATE front_desk_shifts
       SET status='closed',expected_cash_minor=$3,actual_cash_minor=$4,
           variance_minor=$5,handover_notes=$6,closed_at=$7,closed_by=$8
       WHERE id=$1 AND property_id=$2 AND status='open'
       RETURNING *`,
      [
        d.shiftId,
        propertyId,
        d.expectedCashMinor.toString(),
        d.actualCashMinor.toString(),
        variance.toString(),
        d.handoverNotes,
        nowUtc,
        user.id,
      ],
    )
  ).rows[0];
  if (!shift) throw new HttpError(404, "Open front-desk shift not found");
  await audit(db, user.id, "shift.close", "front_desk_shift", shift.id);
  return shift;
}

export async function recordFrontDeskIncident(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  rawInput: unknown,
) {
  const d = incidentSchema.parse(rawInput);
  const inc = (
    await db.query(
      `INSERT INTO front_desk_incidents(
         property_id,reservation_id,guest_id,category,severity,summary,reported_by
       ) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
      [
        propertyId,
        d.reservationId ?? null,
        d.guestId ?? null,
        d.category,
        d.severity,
        d.summary,
        user.id,
      ],
    )
  ).rows[0];
  await audit(db, user.id, "incident.create", "front_desk_incident", inc.id);
  return inc;
}

export async function recordLostAndFoundItem(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  rawInput: unknown,
) {
  const d = lostFoundSchema.parse(rawInput);
  const item = (
    await db.query(
      `INSERT INTO lost_and_found_items(
         property_id,unit_id,reservation_id,item_description,found_location,recorded_by
       ) VALUES($1,$2,$3,$4,$5,$6) RETURNING *`,
      [
        propertyId,
        d.unitId ?? null,
        d.reservationId ?? null,
        d.itemDescription,
        d.foundLocation,
        user.id,
      ],
    )
  ).rows[0];
  await audit(
    db,
    user.id,
    "lost_and_found.create",
    "lost_and_found_item",
    item.id,
  );
  return item;
}

export async function runNightAuditDayClose(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  options: { markOverdueNoShows?: boolean } = {},
  nowUtc = new Date(),
) {
  const prop = await loadPropertyContext(db, propertyId, nowUtc);
  const businessDate = prop.businessDate;
  const nextBusinessDate = addCalendarDays(businessDate, 1);

  const alreadyClosed = (
    await db.query(
      "SELECT id FROM night_audit_runs WHERE property_id=$1 AND closed_business_date=$2",
      [propertyId, businessDate],
    )
  ).rows[0];
  if (alreadyClosed) {
    throw new HttpError(
      409,
      `Business date ${businessDate} has already been closed by night audit`,
    );
  }

  let noShowsMarked = 0;
  if (options.markOverdueNoShows) {
    const overdueArrivals = (
      await db.query(
        "SELECT id FROM reservations WHERE property_id=$1 AND status='confirmed' AND check_in_date <= $2::date",
        [propertyId, businessDate],
      )
    ).rows;
    for (const row of overdueArrivals) {
      await markReservationNoShow(
        db,
        user,
        propertyId,
        row.id,
        `Night audit auto no-show for ${businessDate}`,
        nowUtc,
      );
      noShowsMarked++;
    }
  }

  const stats = (
    await db.query(
      `SELECT
         count(*) FILTER (WHERE status='in_house' AND check_in_date=$2::date)::int AS arrivals_checked_in,
         count(*) FILTER (WHERE status='checked_out' AND check_out_date=$2::date)::int AS departures_checked_out,
         count(*) FILTER (WHERE status='in_house')::int AS in_house_count,
         coalesce(sum(quoted_subtotal_minor) FILTER (WHERE status IN ('in_house','checked_out') AND check_in_date <= $2::date AND check_out_date > $2::date),0)::text AS room_rev,
         coalesce(sum(quoted_tax_minor) FILTER (WHERE status IN ('in_house','checked_out') AND check_in_date <= $2::date AND check_out_date > $2::date),0)::text AS tax_rev
       FROM reservations WHERE property_id=$1`,
      [propertyId, businessDate],
    )
  ).rows[0];

  const shiftVariance = (
    await db.query(
      "SELECT coalesce(sum(variance_minor),0)::text AS v FROM front_desk_shifts WHERE property_id=$1 AND business_date=$2::date AND status='closed'",
      [propertyId, businessDate],
    )
  ).rows[0];

  const run = (
    await db.query(
      `INSERT INTO night_audit_runs(
         property_id,closed_business_date,next_business_date,
         arrivals_checked_in,departures_checked_out,no_shows_marked,in_house_count,
         room_revenue_minor,tax_revenue_minor,cashier_variance_minor,
         currency_code,summary_snapshot,closed_by,closed_at
       ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
       RETURNING *`,
      [
        propertyId,
        businessDate,
        nextBusinessDate,
        stats.arrivals_checked_in,
        stats.departures_checked_out,
        noShowsMarked,
        stats.in_house_count,
        stats.room_rev,
        stats.tax_rev,
        shiftVariance.v,
        prop.currencyCode,
        JSON.stringify({
          timezone: prop.timezone,
          closedBusinessDate: businessDate,
          nextBusinessDate,
          currencyCode: prop.currencyCode,
        }),
        user.id,
        nowUtc,
      ],
    )
  ).rows[0];

  await db.query("UPDATE properties SET current_business_date=$1 WHERE id=$2", [
    nextBusinessDate,
    propertyId,
  ]);

  await audit(db, user.id, "night_audit.day_close", "property", propertyId);
  return run;
}
