import type { PoolClient } from "pg";
import { z } from "zod";
import { audit } from "../db";
import {
  addCalendarDays,
  assertIsoDate,
  calendarDaysBetween,
  computeBusinessDate,
  enumerateStayDates,
} from "../global/time";
import { type Actor, HttpError } from "../security";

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

export const setCapacitySchema = z
  .object({
    roomTypeId: z.string().uuid(),
    startDate: isoDateField,
    endDate: isoDateField,
    totalCapacity: z.coerce.number().int().min(0).max(10000),
    notes: z.string().trim().max(240).default(""),
  })
  .refine(
    (v) => calendarDaysBetween(v.startDate, v.endDate) >= 0,
    "endDate must be >= startDate",
  )
  .refine(
    (v) => calendarDaysBetween(v.startDate, v.endDate) <= 366,
    "Date range exceeds 366 days",
  );

export const authorizeOverbookingSchema = z.object({
  roomTypeId: z.string().uuid(),
  stayDate: isoDateField,
  extraUnits: z.coerce.number().int().min(0).max(500),
  reason: z.string().trim().min(3).max(400),
});

export const createBlockSchema = z
  .object({
    roomTypeId: z.string().uuid(),
    unitId: z.string().uuid().nullable().optional(),
    blockType: z.enum(["ooo", "oos", "maintenance", "owner"]),
    startDate: isoDateField,
    endDate: isoDateField,
    quantity: z.coerce.number().int().min(1).max(1000).default(1),
    reason: z.string().trim().max(400).default(""),
  })
  .refine(
    (v) => calendarDaysBetween(v.startDate, v.endDate) >= 0,
    "endDate must be >= startDate",
  )
  .refine(
    (v) => calendarDaysBetween(v.startDate, v.endDate) <= 366,
    "Block range exceeds 366 days",
  );

export const createAllotmentSchema = z
  .object({
    roomTypeId: z.string().uuid(),
    partnerName: z.string().trim().min(2).max(160),
    partnerType: z.enum([
      "corporate",
      "wholesaler",
      "ota",
      "group",
      "travel_agent",
    ]),
    startDate: isoDateField,
    endDate: isoDateField,
    allocatedQuantity: z.coerce.number().int().min(1).max(1000),
    releaseCutoffDays: z.coerce.number().int().min(0).max(365).default(7),
  })
  .refine(
    (v) => calendarDaysBetween(v.startDate, v.endDate) >= 0,
    "endDate must be >= startDate",
  )
  .refine(
    (v) => calendarDaysBetween(v.startDate, v.endDate) <= 366,
    "Allotment range exceeds 366 days",
  );

export const createHoldSchema = z
  .object({
    roomTypeId: z.string().uuid(),
    unitId: z.string().uuid().nullable().optional(),
    allotmentId: z.string().uuid().nullable().optional(),
    idempotencyKey: z.string().trim().min(4).max(120),
    checkInDate: isoDateField,
    checkOutDate: isoDateField,
    quantity: z.coerce.number().int().min(1).max(500).default(1),
    sourceChannel: z.string().trim().min(1).max(60).default("direct"),
    ttlMinutes: z.coerce.number().int().min(1).max(1440).optional(),
  })
  .refine(
    (v) => calendarDaysBetween(v.checkInDate, v.checkOutDate) > 0,
    "checkOutDate must be strictly after checkInDate",
  );

function enumerateInclusiveDates(startDate: string, endDate: string): string[] {
  const days = calendarDaysBetween(startDate, endDate);
  if (days < 0) throw new HttpError(400, "endDate must be >= startDate");
  if (days > 366) throw new HttpError(400, "Date range exceeds 366 days");
  const out: string[] = [];
  for (let i = 0; i <= days; i++) out.push(addCalendarDays(startDate, i));
  return out;
}

async function propertyTimingContext(
  db: PoolClient,
  propertyId: string,
  nowUtc: Date,
) {
  const prop = (
    await db.query(
      "SELECT timezone,night_audit_cutoff_time,default_hold_ttl_minutes,overbooking_enabled FROM properties WHERE id=$1",
      [propertyId],
    )
  ).rows[0];
  if (!prop) throw new HttpError(404, "Property not found");
  const tz = prop.timezone || "UTC";
  const cutoff = String(prop.night_audit_cutoff_time ?? "04:00:00");
  const businessDate = computeBusinessDate(nowUtc, tz, cutoff);
  return {
    timezone: tz,
    cutoff,
    businessDate,
    defaultHoldTtlMinutes: Number(prop.default_hold_ttl_minutes ?? 15),
    overbookingEnabled: Boolean(prop.overbooking_enabled),
  };
}

type CalendarRow = {
  id: string;
  stay_date: string;
  total_capacity: number;
  blocked_count: number;
  allotted_count: number;
  held_count: number;
  committed_count: number;
  authorized_overbooking: number;
  version: string;
};

async function ensureAndLockCalendarRows(
  db: PoolClient,
  propertyId: string,
  roomTypeId: string,
  dates: string[],
): Promise<CalendarRow[]> {
  const rt = (
    await db.query(
      "SELECT id,units FROM room_types WHERE id=$1 AND property_id=$2",
      [roomTypeId, propertyId],
    )
  ).rows[0];
  if (!rt) throw new HttpError(404, "Room category not found");

  const sortedDates = [...new Set(dates)].sort();
  for (const stayDate of sortedDates) {
    await db.query(
      `INSERT INTO inventory_calendar(property_id,room_type_id,stay_date,total_capacity)
       VALUES($1,$2,$3,$4) ON CONFLICT(property_id,room_type_id,stay_date) DO NOTHING`,
      [propertyId, roomTypeId, stayDate, rt.units],
    );
  }
  const locked = (
    await db.query(
      `SELECT id,to_char(stay_date,'YYYY-MM-DD') AS stay_date,total_capacity,blocked_count,allotted_count,held_count,committed_count,authorized_overbooking,version
       FROM inventory_calendar
       WHERE property_id=$1 AND room_type_id=$2 AND stay_date = ANY($3::date[])
       ORDER BY stay_date ASC
       FOR UPDATE`,
      [propertyId, roomTypeId, sortedDates],
    )
  ).rows as CalendarRow[];
  return locked;
}

/**
 * Resolves the target unit plus all exclusive ancestors and descendants (whole-villa <-> suite,
 * dorm room <-> dorm beds, combination/space subdivision) in deterministic sorted order.
 */
async function resolveExclusiveUnitCluster(
  db: PoolClient,
  propertyId: string,
  unitId: string,
): Promise<string[]> {
  const unit = (
    await db.query(
      "SELECT id,is_sellable,status FROM inventory_units WHERE id=$1 AND property_id=$2",
      [unitId, propertyId],
    )
  ).rows[0];
  if (!unit) throw new HttpError(404, "Inventory unit not found");
  if (!unit.is_sellable || unit.status !== "active") {
    throw new HttpError(409, "Inventory unit is not sellable");
  }
  const linked = (
    await db.query(
      `WITH RECURSIVE
         ancestors AS (
           SELECT parent_unit_id AS uid FROM inventory_unit_links
           WHERE property_id=$1 AND child_unit_id=$2
             AND link_type IN ('exclusive_parent','dorm_bed_in_room','combination','space_subdivision')
           UNION
           SELECT l.parent_unit_id FROM inventory_unit_links l
           JOIN ancestors a ON a.uid=l.child_unit_id
           WHERE l.property_id=$1
             AND l.link_type IN ('exclusive_parent','dorm_bed_in_room','combination','space_subdivision')
         ),
         descendants AS (
           SELECT child_unit_id AS uid FROM inventory_unit_links
           WHERE property_id=$1 AND parent_unit_id=$2
             AND link_type IN ('exclusive_parent','dorm_bed_in_room','combination','space_subdivision')
           UNION
           SELECT l.child_unit_id FROM inventory_unit_links l
           JOIN descendants d ON d.uid=l.parent_unit_id
           WHERE l.property_id=$1
             AND l.link_type IN ('exclusive_parent','dorm_bed_in_room','combination','space_subdivision')
         )
       SELECT DISTINCT uid FROM (
         SELECT $2::uuid AS uid
         UNION SELECT uid FROM ancestors
         UNION SELECT uid FROM descendants
       ) s ORDER BY uid ASC`,
      [propertyId, unitId],
    )
  ).rows;
  return linked.map((r) => String(r.uid));
}

async function ensureAndLockUnitNights(
  db: PoolClient,
  propertyId: string,
  unitIds: string[],
  dates: string[],
) {
  const sortedUnits = [...new Set(unitIds)].sort();
  const sortedDates = [...new Set(dates)].sort();
  for (const uid of sortedUnits) {
    for (const d of sortedDates) {
      await db.query(
        `INSERT INTO inventory_unit_nights(property_id,unit_id,stay_date,state)
         VALUES($1,$2,$3,'available') ON CONFLICT(property_id,unit_id,stay_date) DO NOTHING`,
        [propertyId, uid, d],
      );
    }
  }
  return (
    await db.query(
      `SELECT unit_id,to_char(stay_date,'YYYY-MM-DD') AS stay_date,state,hold_id,block_id,version
       FROM inventory_unit_nights
       WHERE property_id=$1 AND unit_id = ANY($2::uuid[]) AND stay_date = ANY($3::date[])
       ORDER BY unit_id ASC, stay_date ASC
       FOR UPDATE`,
      [propertyId, sortedUnits, sortedDates],
    )
  ).rows;
}

async function appendMovement(
  db: PoolClient,
  input: {
    propertyId: string;
    roomTypeId: string;
    unitId?: string | null;
    stayDate: string;
    businessDate: string;
    movementType: string;
    quantityDelta: number;
    referenceType: "calendar" | "hold" | "block" | "allotment" | "overbooking";
    referenceId: string;
    calendarVersion: string | number;
    actorId: string | null;
    notes?: string;
  },
) {
  await db.query(
    `INSERT INTO inventory_movements(
       property_id,room_type_id,unit_id,stay_date,business_date,movement_type,
       quantity_delta,reference_type,reference_id,calendar_version,actor_id,notes
     ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
    [
      input.propertyId,
      input.roomTypeId,
      input.unitId ?? null,
      input.stayDate,
      input.businessDate,
      input.movementType,
      input.quantityDelta,
      input.referenceType,
      input.referenceId,
      input.calendarVersion,
      input.actorId,
      input.notes ?? "",
    ],
  );
}

export async function setCalendarCapacity(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  rawInput: unknown,
  nowUtc = new Date(),
) {
  const d = setCapacitySchema.parse(rawInput);
  const ctx = await propertyTimingContext(db, propertyId, nowUtc);
  const dates = enumerateInclusiveDates(d.startDate, d.endDate);
  const rows = await ensureAndLockCalendarRows(
    db,
    propertyId,
    d.roomTypeId,
    dates,
  );

  for (const row of rows) {
    const used =
      row.held_count +
      row.committed_count +
      row.blocked_count +
      row.allotted_count;
    if (d.totalCapacity + row.authorized_overbooking < used) {
      throw new HttpError(
        409,
        `Cannot reduce capacity on ${row.stay_date} below active allocations (${used})`,
      );
    }
    const updated = (
      await db.query(
        "UPDATE inventory_calendar SET total_capacity=$1,version=version+1 WHERE id=$2 RETURNING version",
        [d.totalCapacity, row.id],
      )
    ).rows[0];
    await appendMovement(db, {
      propertyId,
      roomTypeId: d.roomTypeId,
      stayDate: row.stay_date,
      businessDate: ctx.businessDate,
      movementType: "capacity_set",
      quantityDelta: d.totalCapacity - row.total_capacity,
      referenceType: "calendar",
      referenceId: row.id,
      calendarVersion: updated.version,
      actorId: user.id,
      notes: d.notes,
    });
  }
  await audit(db, user.id, "inventory.capacity.set", "room_type", d.roomTypeId);
  return { updatedDates: dates.length };
}

export async function authorizeOverbooking(
  db: PoolClient,
  user: Actor,
  role: string,
  propertyId: string,
  rawInput: unknown,
  nowUtc = new Date(),
) {
  const d = authorizeOverbookingSchema.parse(rawInput);
  const ctx = await propertyTimingContext(db, propertyId, nowUtc);
  if (
    !ctx.overbookingEnabled ||
    (role !== "owner" && user.platform_role !== "super_admin")
  ) {
    throw new HttpError(
      403,
      "Overbooking is disabled or requires an authorized property administrator",
    );
  }
  const rt = (
    await db.query(
      "SELECT id,overbooking_limit FROM room_types WHERE id=$1 AND property_id=$2",
      [d.roomTypeId, propertyId],
    )
  ).rows[0];
  if (!rt) throw new HttpError(404, "Room category not found");
  if (d.extraUnits > rt.overbooking_limit) {
    throw new HttpError(
      400,
      `Authorized overbooking exceeds room category limit (${rt.overbooking_limit})`,
    );
  }
  const [cal] = await ensureAndLockCalendarRows(db, propertyId, d.roomTypeId, [
    d.stayDate,
  ]);
  const used =
    cal.held_count +
    cal.committed_count +
    cal.blocked_count +
    cal.allotted_count;
  if (cal.total_capacity + d.extraUnits < used) {
    throw new HttpError(
      409,
      "Cannot lower authorized overbooking below active holds/commitments",
    );
  }
  const authRow = (
    await db.query(
      `INSERT INTO overbooking_authorizations(property_id,room_type_id,stay_date,extra_units,reason,authorized_by)
       VALUES($1,$2,$3,$4,$5,$6)
       ON CONFLICT(property_id,room_type_id,stay_date)
       DO UPDATE SET extra_units=excluded.extra_units,reason=excluded.reason,authorized_by=excluded.authorized_by
       RETURNING *`,
      [propertyId, d.roomTypeId, d.stayDate, d.extraUnits, d.reason, user.id],
    )
  ).rows[0];
  const updated = (
    await db.query(
      "UPDATE inventory_calendar SET authorized_overbooking=$1,version=version+1 WHERE id=$2 RETURNING version",
      [d.extraUnits, cal.id],
    )
  ).rows[0];
  await appendMovement(db, {
    propertyId,
    roomTypeId: d.roomTypeId,
    stayDate: d.stayDate,
    businessDate: ctx.businessDate,
    movementType: "overbooking_authorize",
    quantityDelta: d.extraUnits - cal.authorized_overbooking,
    referenceType: "overbooking",
    referenceId: authRow.id,
    calendarVersion: updated.version,
    actorId: user.id,
    notes: d.reason,
  });
  await audit(
    db,
    user.id,
    "inventory.overbooking.authorize",
    "overbooking",
    authRow.id,
  );
  return authRow;
}

export async function createInventoryBlock(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  rawInput: unknown,
  nowUtc = new Date(),
) {
  const d = createBlockSchema.parse(rawInput);
  if (d.unitId && d.quantity !== 1) {
    throw new HttpError(400, "Unit-level blocks must have quantity 1");
  }
  const ctx = await propertyTimingContext(db, propertyId, nowUtc);
  const dates = enumerateInclusiveDates(d.startDate, d.endDate);
  const calRows = await ensureAndLockCalendarRows(
    db,
    propertyId,
    d.roomTypeId,
    dates,
  );

  let cluster: string[] = [];
  if (d.unitId) {
    cluster = await resolveExclusiveUnitCluster(db, propertyId, d.unitId);
    const unitNights = await ensureAndLockUnitNights(
      db,
      propertyId,
      cluster,
      dates,
    );
    const conflict = unitNights.find((un) => un.state !== "available");
    if (conflict) {
      throw new HttpError(
        409,
        `Unit or exclusive linked unit unavailable on ${conflict.stay_date} (${conflict.state})`,
      );
    }
  }

  for (const row of calRows) {
    const avail =
      row.total_capacity +
      row.authorized_overbooking -
      row.held_count -
      row.committed_count -
      row.blocked_count -
      row.allotted_count;
    if (avail < d.quantity) {
      throw new HttpError(
        409,
        `Insufficient unallocated capacity to block ${d.quantity} unit(s) on ${row.stay_date}`,
      );
    }
  }

  const block = (
    await db.query(
      `INSERT INTO inventory_blocks(property_id,room_type_id,unit_id,block_type,start_date,end_date,quantity,reason,created_by)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
      [
        propertyId,
        d.roomTypeId,
        d.unitId ?? null,
        d.blockType,
        d.startDate,
        d.endDate,
        d.quantity,
        d.reason,
        user.id,
      ],
    )
  ).rows[0];

  const unitState = `blocked_${d.blockType}`;
  for (const row of calRows) {
    const updated = (
      await db.query(
        "UPDATE inventory_calendar SET blocked_count=blocked_count+$1,version=version+1 WHERE id=$2 RETURNING version",
        [d.quantity, row.id],
      )
    ).rows[0];
    if (d.unitId) {
      await db.query(
        "UPDATE inventory_unit_nights SET state=$1,block_id=$2,version=version+1 WHERE property_id=$3 AND unit_id=$4 AND stay_date=$5",
        [unitState, block.id, propertyId, d.unitId, row.stay_date],
      );
    }
    await appendMovement(db, {
      propertyId,
      roomTypeId: d.roomTypeId,
      unitId: d.unitId ?? null,
      stayDate: row.stay_date,
      businessDate: ctx.businessDate,
      movementType: "block_create",
      quantityDelta: -d.quantity,
      referenceType: "block",
      referenceId: block.id,
      calendarVersion: updated.version,
      actorId: user.id,
      notes: `${d.blockType}: ${d.reason}`,
    });
  }
  await audit(
    db,
    user.id,
    "inventory.block.create",
    "inventory_block",
    block.id,
  );
  return block;
}

export async function releaseInventoryBlock(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  blockId: string,
  nowUtc = new Date(),
) {
  const released = (
    await db.query(
      `UPDATE inventory_blocks SET status='released',released_by=$3,released_at=$4
       WHERE id=$1 AND property_id=$2 AND status='active'
       RETURNING id,room_type_id,unit_id,quantity,to_char(start_date,'YYYY-MM-DD') AS start_date,to_char(end_date,'YYYY-MM-DD') AS end_date`,
      [blockId, propertyId, user.id, nowUtc],
    )
  ).rows[0];
  if (!released) {
    return { released: false };
  }
  const ctx = await propertyTimingContext(db, propertyId, nowUtc);
  const dates = enumerateInclusiveDates(released.start_date, released.end_date);
  const calRows = await ensureAndLockCalendarRows(
    db,
    propertyId,
    released.room_type_id,
    dates,
  );
  for (const row of calRows) {
    const updated = (
      await db.query(
        "UPDATE inventory_calendar SET blocked_count=blocked_count-$1,version=version+1 WHERE id=$2 RETURNING version",
        [released.quantity, row.id],
      )
    ).rows[0];
    if (released.unit_id) {
      await db.query(
        "UPDATE inventory_unit_nights SET state='available',block_id=NULL,version=version+1 WHERE property_id=$1 AND unit_id=$2 AND stay_date=$3 AND block_id=$4",
        [propertyId, released.unit_id, row.stay_date, released.id],
      );
    }
    await appendMovement(db, {
      propertyId,
      roomTypeId: released.room_type_id,
      unitId: released.unit_id ?? null,
      stayDate: row.stay_date,
      businessDate: ctx.businessDate,
      movementType: "block_release",
      quantityDelta: released.quantity,
      referenceType: "block",
      referenceId: released.id,
      calendarVersion: updated.version,
      actorId: user.id,
    });
  }
  await audit(
    db,
    user.id,
    "inventory.block.release",
    "inventory_block",
    released.id,
  );
  return { released: true, blockId: released.id };
}

export async function createInventoryAllotment(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  rawInput: unknown,
  nowUtc = new Date(),
) {
  const d = createAllotmentSchema.parse(rawInput);
  const ctx = await propertyTimingContext(db, propertyId, nowUtc);
  const dates = enumerateInclusiveDates(d.startDate, d.endDate);
  const releaseDate = addCalendarDays(d.startDate, -d.releaseCutoffDays);
  const calRows = await ensureAndLockCalendarRows(
    db,
    propertyId,
    d.roomTypeId,
    dates,
  );

  for (const row of calRows) {
    const avail =
      row.total_capacity +
      row.authorized_overbooking -
      row.held_count -
      row.committed_count -
      row.blocked_count -
      row.allotted_count;
    if (avail < d.allocatedQuantity) {
      throw new HttpError(
        409,
        `Insufficient capacity to allot ${d.allocatedQuantity} unit(s) on ${row.stay_date}`,
      );
    }
  }

  const allotment = (
    await db.query(
      `INSERT INTO inventory_allotments(
         property_id,room_type_id,partner_name,partner_type,start_date,end_date,
         allocated_quantity,release_cutoff_days,release_date,created_by
       ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
      [
        propertyId,
        d.roomTypeId,
        d.partnerName,
        d.partnerType,
        d.startDate,
        d.endDate,
        d.allocatedQuantity,
        d.releaseCutoffDays,
        releaseDate,
        user.id,
      ],
    )
  ).rows[0];

  for (const row of calRows) {
    const updated = (
      await db.query(
        "UPDATE inventory_calendar SET allotted_count=allotted_count+$1,version=version+1 WHERE id=$2 RETURNING version",
        [d.allocatedQuantity, row.id],
      )
    ).rows[0];
    await appendMovement(db, {
      propertyId,
      roomTypeId: d.roomTypeId,
      stayDate: row.stay_date,
      businessDate: ctx.businessDate,
      movementType: "allotment_create",
      quantityDelta: -d.allocatedQuantity,
      referenceType: "allotment",
      referenceId: allotment.id,
      calendarVersion: updated.version,
      actorId: user.id,
      notes: `${d.partnerType}:${d.partnerName}`,
    });
  }
  await audit(
    db,
    user.id,
    "inventory.allotment.create",
    "inventory_allotment",
    allotment.id,
  );
  return allotment;
}

export async function releaseDueAllotments(
  db: PoolClient,
  user: Actor | null,
  propertyId: string,
  nowUtc = new Date(),
) {
  const ctx = await propertyTimingContext(db, propertyId, nowUtc);
  const due = (
    await db.query(
      `UPDATE inventory_allotments
       SET status='released',released_at=$3
       WHERE property_id=$1 AND status='active' AND release_date <= $2::date
       RETURNING id,room_type_id,allocated_quantity,consumed_quantity,to_char(start_date,'YYYY-MM-DD') AS start_date,to_char(end_date,'YYYY-MM-DD') AS end_date`,
      [propertyId, ctx.businessDate, nowUtc],
    )
  ).rows;

  let releasedUnits = 0;
  for (const a of due) {
    const remaining = a.allocated_quantity - a.consumed_quantity;
    if (remaining <= 0) continue;
    releasedUnits += remaining;
    const dates = enumerateInclusiveDates(a.start_date, a.end_date);
    const calRows = await ensureAndLockCalendarRows(
      db,
      propertyId,
      a.room_type_id,
      dates,
    );
    for (const row of calRows) {
      const updated = (
        await db.query(
          "UPDATE inventory_calendar SET allotted_count=allotted_count-$1,version=version+1 WHERE id=$2 RETURNING version",
          [remaining, row.id],
        )
      ).rows[0];
      await appendMovement(db, {
        propertyId,
        roomTypeId: a.room_type_id,
        stayDate: row.stay_date,
        businessDate: ctx.businessDate,
        movementType: "allotment_release",
        quantityDelta: remaining,
        referenceType: "allotment",
        referenceId: a.id,
        calendarVersion: updated.version,
        actorId: user?.id ?? null,
      });
    }
  }
  return {
    releasedAllotments: due.length,
    releasedUnits,
    businessDate: ctx.businessDate,
  };
}

export async function createAvailabilityHold(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  rawInput: unknown,
  nowUtc = new Date(),
) {
  const d = createHoldSchema.parse(rawInput);
  if (d.unitId && d.quantity !== 1) {
    throw new HttpError(400, "Unit-level holds must have quantity 1");
  }

  // Idempotent retry check: return existing hold for the same (property, idempotencyKey).
  const existing = (
    await db.query(
      "SELECT * FROM inventory_holds WHERE property_id=$1 AND idempotency_key=$2",
      [propertyId, d.idempotencyKey],
    )
  ).rows[0];
  if (existing) {
    return { hold: existing, idempotentReplay: true };
  }

  const ctx = await propertyTimingContext(db, propertyId, nowUtc);
  const nights = enumerateStayDates(d.checkInDate, d.checkOutDate);

  // Lock calendar rows in deterministic stay_date order.
  const calRows = await ensureAndLockCalendarRows(
    db,
    propertyId,
    d.roomTypeId,
    nights,
  );

  // If unit-level hold, lock the entire exclusivity cluster across all nights in deterministic (unit_id, stay_date) order.
  if (d.unitId) {
    const cluster = await resolveExclusiveUnitCluster(db, propertyId, d.unitId);
    const unitNights = await ensureAndLockUnitNights(
      db,
      propertyId,
      cluster,
      nights,
    );
    const conflict = unitNights.find((un) => un.state !== "available");
    if (conflict) {
      throw new HttpError(
        409,
        `Requested unit or exclusive parent/child unit is already ${conflict.state} on ${conflict.stay_date}`,
      );
    }
  }

  let consumingAllotment = false;
  if (d.allotmentId) {
    const allot = (
      await db.query(
        `SELECT id,room_type_id,allocated_quantity,consumed_quantity,status,
                to_char(start_date,'YYYY-MM-DD') AS start_date,to_char(end_date,'YYYY-MM-DD') AS end_date
         FROM inventory_allotments WHERE id=$1 AND property_id=$2 FOR UPDATE`,
        [d.allotmentId, propertyId],
      )
    ).rows[0];
    if (
      !allot ||
      allot.status !== "active" ||
      allot.room_type_id !== d.roomTypeId
    ) {
      throw new HttpError(
        409,
        "Allotment is unavailable for this room category",
      );
    }
    if (
      d.checkInDate < allot.start_date ||
      nights[nights.length - 1] > allot.end_date
    ) {
      throw new HttpError(409, "Stay dates fall outside allotment window");
    }
    if (allot.allocated_quantity - allot.consumed_quantity < d.quantity) {
      throw new HttpError(409, "Insufficient remaining allotment quantity");
    }
    const nextConsumed = allot.consumed_quantity + d.quantity;
    await db.query(
      "UPDATE inventory_allotments SET consumed_quantity=$1,status=CASE WHEN $1>=allocated_quantity THEN 'exhausted' ELSE 'active' END WHERE id=$2",
      [nextConsumed, allot.id],
    );
    consumingAllotment = true;
  } else {
    for (const row of calRows) {
      const avail =
        row.total_capacity +
        row.authorized_overbooking -
        row.held_count -
        row.committed_count -
        row.blocked_count -
        row.allotted_count;
      if (avail < d.quantity) {
        throw new HttpError(
          409,
          `Insufficient availability on ${row.stay_date} (available: ${avail}, requested: ${d.quantity})`,
        );
      }
    }
  }

  const ttlMinutes = d.ttlMinutes ?? ctx.defaultHoldTtlMinutes;
  const expiresAt = new Date(nowUtc.getTime() + ttlMinutes * 60_000);
  const maxVersion = Math.max(...calRows.map((r) => Number(r.version)));

  const hold = (
    await db.query(
      `INSERT INTO inventory_holds(
         property_id,room_type_id,unit_id,allotment_id,idempotency_key,
         check_in_date,check_out_date,quantity,source_channel,expires_at,
         business_date,calendar_version_snapshot,created_by
       ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING *`,
      [
        propertyId,
        d.roomTypeId,
        d.unitId ?? null,
        d.allotmentId ?? null,
        d.idempotencyKey,
        d.checkInDate,
        d.checkOutDate,
        d.quantity,
        d.sourceChannel,
        expiresAt,
        ctx.businessDate,
        maxVersion,
        user.id,
      ],
    )
  ).rows[0];

  for (const row of calRows) {
    const updated = (
      await db.query(
        consumingAllotment
          ? "UPDATE inventory_calendar SET allotted_count=allotted_count-$1,held_count=held_count+$1,version=version+1 WHERE id=$2 RETURNING version"
          : "UPDATE inventory_calendar SET held_count=held_count+$1,version=version+1 WHERE id=$2 RETURNING version",
        [d.quantity, row.id],
      )
    ).rows[0];
    if (d.unitId) {
      await db.query(
        "UPDATE inventory_unit_nights SET state='held',hold_id=$1,version=version+1 WHERE property_id=$2 AND unit_id=$3 AND stay_date=$4",
        [hold.id, propertyId, d.unitId, row.stay_date],
      );
    }
    await appendMovement(db, {
      propertyId,
      roomTypeId: d.roomTypeId,
      unitId: d.unitId ?? null,
      stayDate: row.stay_date,
      businessDate: ctx.businessDate,
      movementType: consumingAllotment ? "allotment_consume" : "hold_create",
      quantityDelta: -d.quantity,
      referenceType: "hold",
      referenceId: hold.id,
      calendarVersion: updated.version,
      actorId: user.id,
      notes: d.sourceChannel,
    });
  }

  await audit(db, user.id, "inventory.hold.create", "inventory_hold", hold.id);
  return { hold, idempotentReplay: false };
}

export async function commitAvailabilityHold(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  holdId: string,
  nowUtc = new Date(),
) {
  const hold = (
    await db.query(
      `SELECT id,room_type_id,unit_id,quantity,status,expires_at,
              to_char(check_in_date,'YYYY-MM-DD') AS check_in_date,
              to_char(check_out_date,'YYYY-MM-DD') AS check_out_date
       FROM inventory_holds WHERE id=$1 AND property_id=$2 FOR UPDATE`,
      [holdId, propertyId],
    )
  ).rows[0];
  if (!hold) throw new HttpError(404, "Hold not found");
  if (hold.status !== "held") {
    throw new HttpError(
      409,
      `Hold cannot be committed from status ${hold.status}`,
    );
  }
  if (new Date(hold.expires_at).getTime() <= nowUtc.getTime()) {
    throw new HttpError(409, "Hold has expired and cannot be committed");
  }
  const ctx = await propertyTimingContext(db, propertyId, nowUtc);
  const nights = enumerateStayDates(hold.check_in_date, hold.check_out_date);
  const calRows = await ensureAndLockCalendarRows(
    db,
    propertyId,
    hold.room_type_id,
    nights,
  );
  await db.query(
    "UPDATE inventory_holds SET status='committed',resolved_at=$2,resolution_reason='committed' WHERE id=$1",
    [hold.id, nowUtc],
  );
  for (const row of calRows) {
    const updated = (
      await db.query(
        "UPDATE inventory_calendar SET held_count=held_count-$1,committed_count=committed_count+$1,version=version+1 WHERE id=$2 RETURNING version",
        [hold.quantity, row.id],
      )
    ).rows[0];
    if (hold.unit_id) {
      await db.query(
        "UPDATE inventory_unit_nights SET state='committed',version=version+1 WHERE property_id=$1 AND unit_id=$2 AND stay_date=$3 AND hold_id=$4",
        [propertyId, hold.unit_id, row.stay_date, hold.id],
      );
    }
    await appendMovement(db, {
      propertyId,
      roomTypeId: hold.room_type_id,
      unitId: hold.unit_id ?? null,
      stayDate: row.stay_date,
      businessDate: ctx.businessDate,
      movementType: "hold_commit",
      quantityDelta: 0,
      referenceType: "hold",
      referenceId: hold.id,
      calendarVersion: updated.version,
      actorId: user.id,
    });
  }
  await audit(db, user.id, "inventory.hold.commit", "inventory_hold", hold.id);
  return { committed: true, holdId: hold.id };
}

async function transitionHeldToReleased(
  db: PoolClient,
  actorId: string | null,
  propertyId: string,
  hold: {
    id: string;
    room_type_id: string;
    unit_id: string | null;
    quantity: number;
    check_in_date: string;
    check_out_date: string;
  },
  movementType: "hold_release" | "hold_cancel" | "hold_expire",
  nowUtc: Date,
) {
  const ctx = await propertyTimingContext(db, propertyId, nowUtc);
  const nights = enumerateStayDates(hold.check_in_date, hold.check_out_date);
  const calRows = await ensureAndLockCalendarRows(
    db,
    propertyId,
    hold.room_type_id,
    nights,
  );
  for (const row of calRows) {
    const updated = (
      await db.query(
        "UPDATE inventory_calendar SET held_count=held_count-$1,version=version+1 WHERE id=$2 RETURNING version",
        [hold.quantity, row.id],
      )
    ).rows[0];
    if (hold.unit_id) {
      await db.query(
        "UPDATE inventory_unit_nights SET state='available',hold_id=NULL,version=version+1 WHERE property_id=$1 AND unit_id=$2 AND stay_date=$3 AND hold_id=$4",
        [propertyId, hold.unit_id, row.stay_date, hold.id],
      );
    }
    await appendMovement(db, {
      propertyId,
      roomTypeId: hold.room_type_id,
      unitId: hold.unit_id ?? null,
      stayDate: row.stay_date,
      businessDate: ctx.businessDate,
      movementType,
      quantityDelta: hold.quantity,
      referenceType: "hold",
      referenceId: hold.id,
      calendarVersion: updated.version,
      actorId,
    });
  }
}

export async function releaseAvailabilityHold(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  holdId: string,
  action: "cancel" | "release" = "cancel",
  nowUtc = new Date(),
) {
  const nextStatus = action === "cancel" ? "cancelled" : "released";
  // Single-release atomic guard: only ONE concurrent caller can transition status='held'.
  const row = (
    await db.query(
      `UPDATE inventory_holds
       SET status=$3,resolved_at=$4,resolution_reason=$3
       WHERE id=$1 AND property_id=$2 AND status='held'
       RETURNING id,room_type_id,unit_id,quantity,
                 to_char(check_in_date,'YYYY-MM-DD') AS check_in_date,
                 to_char(check_out_date,'YYYY-MM-DD') AS check_out_date`,
      [holdId, propertyId, nextStatus, nowUtc],
    )
  ).rows[0];
  if (!row) {
    return { released: false };
  }
  await transitionHeldToReleased(
    db,
    user.id,
    propertyId,
    row,
    action === "cancel" ? "hold_cancel" : "hold_release",
    nowUtc,
  );
  await audit(
    db,
    user.id,
    `inventory.hold.${action}`,
    "inventory_hold",
    row.id,
  );
  return { released: true, holdId: row.id, status: nextStatus };
}

export async function expireStaleHolds(
  db: PoolClient,
  user: Actor | null,
  propertyId: string,
  nowUtc = new Date(),
) {
  // Single-release atomic guard using FOR UPDATE SKIP LOCKED + status='held' transition.
  const expired = (
    await db.query(
      `WITH stale AS (
         SELECT id FROM inventory_holds
         WHERE property_id=$1 AND status='held' AND expires_at <= $2
         ORDER BY created_at ASC
         FOR UPDATE SKIP LOCKED
       )
       UPDATE inventory_holds h
       SET status='expired',resolved_at=$2,resolution_reason='expired'
       FROM stale
       WHERE h.id=stale.id AND h.status='held'
       RETURNING h.id,h.room_type_id,h.unit_id,h.quantity,
                 to_char(h.check_in_date,'YYYY-MM-DD') AS check_in_date,
                 to_char(h.check_out_date,'YYYY-MM-DD') AS check_out_date`,
      [propertyId, nowUtc],
    )
  ).rows;
  for (const row of expired) {
    await transitionHeldToReleased(
      db,
      user?.id ?? null,
      propertyId,
      row,
      "hold_expire",
      nowUtc,
    );
  }
  return { expiredCount: expired.length };
}

export async function queryAvailabilitySnapshot(
  db: PoolClient,
  propertyId: string,
  roomTypeId: string,
  startDate: string,
  endDate: string,
) {
  const dates = enumerateInclusiveDates(startDate, endDate);
  const rt = (
    await db.query(
      "SELECT id,name,units,overbooking_limit FROM room_types WHERE id=$1 AND property_id=$2",
      [roomTypeId, propertyId],
    )
  ).rows[0];
  if (!rt) throw new HttpError(404, "Room category not found");

  const existing = (
    await db.query(
      `SELECT to_char(stay_date,'YYYY-MM-DD') AS stay_date,total_capacity,blocked_count,allotted_count,held_count,committed_count,authorized_overbooking,version
       FROM inventory_calendar
       WHERE property_id=$1 AND room_type_id=$2 AND stay_date BETWEEN $3::date AND $4::date`,
      [propertyId, roomTypeId, startDate, endDate],
    )
  ).rows as CalendarRow[];
  const byDate = new Map(existing.map((r) => [r.stay_date, r]));

  const days = dates.map((stayDate) => {
    const r = byDate.get(stayDate);
    const totalCapacity = r ? r.total_capacity : Number(rt.units);
    const blockedCount = r ? r.blocked_count : 0;
    const allottedCount = r ? r.allotted_count : 0;
    const heldCount = r ? r.held_count : 0;
    const committedCount = r ? r.committed_count : 0;
    const authorizedOverbooking = r ? r.authorized_overbooking : 0;
    const sellableAvailable = Math.max(
      0,
      totalCapacity +
        authorizedOverbooking -
        blockedCount -
        allottedCount -
        heldCount -
        committedCount,
    );
    return {
      stayDate,
      totalCapacity,
      blockedCount,
      allottedCount,
      heldCount,
      committedCount,
      authorizedOverbooking,
      sellableAvailable,
      calendarVersion: r ? Number(r.version) : 0,
    };
  });
  return {
    propertyId,
    roomTypeId,
    roomTypeName: rt.name,
    days,
  };
}
