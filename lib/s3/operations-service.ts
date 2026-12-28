import { createHash, randomBytes } from "node:crypto";
import type { PoolClient } from "pg";
import { z } from "zod";
import { audit } from "../db";
import { isValidIso4217Currency } from "../global/currency";
import { assertIsoDate, computeBusinessDate } from "../global/time";
import {
  createInventoryBlock,
  releaseInventoryBlock,
} from "../s1b/inventory-ledger";
import {
  openOrGetReservationFolio,
  postFolioLineItem,
} from "../s2/payments-folio";
import { type Actor, HttpError } from "../security";

export const HOUSEKEEPING_STATUSES = [
  "clean",
  "dirty",
  "inspected",
  "out_of_service",
] as const;
export type HousekeepingStatus = (typeof HOUSEKEEPING_STATUSES)[number];

export const HK_TASK_TYPES = [
  "stayover",
  "checkout_clean",
  "deep_clean",
  "turndown",
  "inspection",
  "oos_prep",
] as const;

export const HK_TASK_STATUSES = [
  "pending",
  "in_progress",
  "completed",
  "inspected",
  "rejected",
  "cancelled",
] as const;

export const MAINTENANCE_CATEGORIES = [
  "hvac",
  "plumbing",
  "electrical",
  "furniture",
  "appliance",
  "elevator",
  "pool",
  "safety",
  "it",
  "other",
] as const;

export const MAINTENANCE_TICKET_STATUSES = [
  "open",
  "assigned",
  "in_progress",
  "waiting_parts",
  "resolved",
  "closed",
  "cancelled",
] as const;

export const LINEN_MINIBAR_KINDS = [
  "linen",
  "laundry",
  "minibar",
  "amenity",
] as const;

export const LINEN_MOVEMENT_TYPES = [
  "restock",
  "issue",
  "minibar_consume",
  "laundry_send",
  "laundry_return",
  "damage_writeoff",
  "adjustment",
] as const;

export const GUEST_REQUEST_CATEGORIES = [
  "housekeeping",
  "maintenance",
  "amenities",
  "room_service",
  "concierge",
  "laundry",
  "wake_up",
  "other",
] as const;

export const STAFF_COMMENT_ENTITIES = [
  "housekeeping_task",
  "maintenance_ticket",
  "guest_request",
  "incident",
  "lost_and_found",
  "shift_handover",
] as const;

// ─── Pure Deterministic Operational Helpers (Unit-Testable) ───────────────────

const HK_ALLOWED_TRANSITIONS: Record<
  HousekeepingStatus,
  readonly HousekeepingStatus[]
> = {
  dirty: ["clean", "out_of_service", "dirty"],
  clean: ["inspected", "dirty", "out_of_service", "clean"],
  inspected: ["dirty", "out_of_service", "inspected"],
  out_of_service: ["dirty", "clean", "out_of_service"],
};

export function isValidHousekeepingTransition(
  fromStatus: HousekeepingStatus,
  toStatus: HousekeepingStatus,
): boolean {
  return HK_ALLOWED_TRANSITIONS[fromStatus].includes(toStatus);
}

export function computeSlaDueAt(
  priority: "low" | "normal" | "high" | "urgent" | "critical",
  kind: "guest_request" | "maintenance",
  nowUtc = new Date(),
): Date {
  const minutesByPriority: Record<string, number> =
    kind === "guest_request"
      ? { urgent: 15, critical: 15, high: 30, normal: 60, low: 120 }
      : { critical: 30, urgent: 30, high: 120, normal: 480, low: 1440 };
  const mins = minutesByPriority[priority] ?? 60;
  return new Date(nowUtc.getTime() + mins * 60_000);
}

export type ChecklistItem = {
  item: string;
  done: boolean;
  note?: string;
};

export function summarizeChecklist(items: readonly ChecklistItem[]) {
  const total = items.length;
  const completed = items.filter((i) => i.done).length;
  return {
    total,
    completed,
    percent: total === 0 ? 100 : Math.round((completed * 100) / total),
    allComplete: total === 0 || completed === total,
  };
}

export function evaluateSlaEscalation(
  slaDueAt: Date,
  isActive: boolean,
  currentLevel: number,
  nowUtc = new Date(),
): { breached: boolean; overdueMinutes: number; nextLevel: number } {
  if (!isActive || nowUtc.getTime() <= slaDueAt.getTime()) {
    return { breached: false, overdueMinutes: 0, nextLevel: currentLevel };
  }
  const overdueMinutes = Math.max(
    1,
    Math.floor((nowUtc.getTime() - slaDueAt.getTime()) / 60_000),
  );
  const desiredLevel = overdueMinutes >= 240 ? 3 : overdueMinutes >= 60 ? 2 : 1;
  return {
    breached: true,
    overdueMinutes,
    nextLevel: Math.min(5, Math.max(currentLevel, desiredLevel)),
  };
}

export function hashQrServiceToken(rawToken: string): string {
  return createHash("sha256").update(rawToken).digest("hex");
}

// ─── Validation Schemas ───────────────────────────────────────────────────────

const isoDate = z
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

const photoEvidenceItemSchema = z.object({
  url: z
    .string()
    .trim()
    .min(1)
    .max(500)
    .refine(
      (u) =>
        u.startsWith("https://") ||
        u.startsWith("data:image/") ||
        u.startsWith("/uploads/"),
      "Photo evidence must be an HTTPS, relative upload, or image data URL",
    ),
  caption: z.string().trim().max(200).default(""),
  takenAt: z.string().trim().max(40).optional(),
});

const checklistItemSchema = z.object({
  item: z.string().trim().min(1).max(160),
  done: z.boolean().default(false),
  note: z.string().trim().max(240).optional(),
});

const createHkTaskSchema = z.object({
  unitId: z.string().uuid(),
  reservationId: z.string().uuid().nullable().optional(),
  businessDate: isoDate.optional(),
  taskType: z.enum(HK_TASK_TYPES).default("checkout_clean"),
  shiftLabel: z
    .enum(["morning", "afternoon", "evening", "night"])
    .default("morning"),
  priority: z.enum(["low", "normal", "high", "urgent"]).default("normal"),
  assignedTo: z.string().uuid().nullable().optional(),
  checklist: z.array(checklistItemSchema).max(40).default([]),
  photoEvidence: z.array(photoEvidenceItemSchema).max(12).default([]),
  notes: z.string().trim().max(1000).default(""),
  clientOperationId: z.string().trim().min(4).max(140).optional(),
});

const updateHkTaskSchema = z.object({
  taskId: z.string().uuid(),
  status: z.enum(HK_TASK_STATUSES).optional(),
  assignedTo: z.string().uuid().nullable().optional(),
  checklist: z.array(checklistItemSchema).max(40).optional(),
  appendPhoto: photoEvidenceItemSchema.optional(),
  notes: z.string().trim().max(1000).optional(),
  inspectionNotes: z.string().trim().max(500).optional(),
});

const transitionHkStatusSchema = z.object({
  unitId: z.string().uuid(),
  toStatus: z.enum(HOUSEKEEPING_STATUSES),
  reason: z.string().trim().max(300).default(""),
  taskId: z.string().uuid().nullable().optional(),
});

const createAssetSchema = z.object({
  unitId: z.string().uuid().nullable().optional(),
  assetCode: z
    .string()
    .trim()
    .min(2)
    .max(40)
    .transform((s) => s.toUpperCase()),
  name: z.string().trim().min(2).max(140),
  category: z.enum(MAINTENANCE_CATEGORIES),
  serialNumber: z.string().trim().max(100).default(""),
  locationLabel: z.string().trim().max(120).default(""),
  warrantyExpiresOn: isoDate.nullable().optional(),
  preventiveIntervalDays: z.coerce
    .number()
    .int()
    .min(1)
    .max(3650)
    .nullable()
    .optional(),
  lastServicedOn: isoDate.nullable().optional(),
  nextServiceDueOn: isoDate.nullable().optional(),
  notes: z.string().trim().max(1000).default(""),
});

const createMaintenanceTicketSchema = z.object({
  assetId: z.string().uuid().nullable().optional(),
  unitId: z.string().uuid().nullable().optional(),
  ticketType: z
    .enum(["reactive", "preventive", "inspection", "safety"])
    .default("reactive"),
  priority: z.enum(["low", "normal", "high", "critical"]).default("normal"),
  title: z.string().trim().min(3).max(180),
  description: z.string().trim().max(2000).default(""),
  assignedTo: z.string().uuid().nullable().optional(),
  blocksSellability: z.boolean().default(false),
  downtimeStartDate: isoDate.nullable().optional(),
  downtimeEndDate: isoDate.nullable().optional(),
  photoEvidence: z.array(photoEvidenceItemSchema).max(12).default([]),
  clientOperationId: z.string().trim().min(4).max(140).optional(),
});

const updateMaintenanceTicketSchema = z.object({
  ticketId: z.string().uuid(),
  status: z.enum(MAINTENANCE_TICKET_STATUSES).optional(),
  assignedTo: z.string().uuid().nullable().optional(),
  resolutionNotes: z.string().trim().max(1000).optional(),
  appendPhoto: photoEvidenceItemSchema.optional(),
});

const createLinenItemSchema = z.object({
  sku: z
    .string()
    .trim()
    .min(2)
    .max(40)
    .transform((s) => s.toUpperCase()),
  name: z.string().trim().min(2).max(140),
  itemKind: z.enum(LINEN_MINIBAR_KINDS),
  unitOfMeasure: z.string().trim().min(1).max(30).default("piece"),
  parLevel: z.coerce.number().int().min(0).max(100000).default(0),
  onHandQty: z.coerce.number().int().min(0).max(100000).default(0),
  inLaundryQty: z.coerce.number().int().min(0).max(100000).default(0),
  unitPriceMinor: z.coerce
    .bigint()
    .refine((v) => v >= BigInt(0), "Price must be >= 0")
    .default(BigInt(0)),
  currencyCode: z
    .string()
    .trim()
    .toUpperCase()
    .refine((c) => isValidIso4217Currency(c), "Invalid ISO 4217 currency")
    .optional(),
});

const recordLinenMovementSchema = z.object({
  itemId: z.string().uuid(),
  unitId: z.string().uuid().nullable().optional(),
  reservationId: z.string().uuid().nullable().optional(),
  movementType: z.enum(LINEN_MOVEMENT_TYPES),
  quantity: z.coerce.number().int().min(1).max(10000),
  postToFolio: z.boolean().default(false),
  notes: z.string().trim().max(500).default(""),
  idempotencyKey: z.string().trim().min(4).max(140),
});

const issueQrTokenSchema = z.object({
  reservationId: z.string().uuid(),
  unitId: z.string().uuid(),
  ttlHours: z.coerce.number().int().min(1).max(720).default(72),
});

const createGuestRequestSchema = z.object({
  reservationId: z.string().uuid().nullable().optional(),
  unitId: z.string().uuid().nullable().optional(),
  guestId: z.string().uuid().nullable().optional(),
  requestSource: z
    .enum(["qr_guest", "front_desk", "phone", "staff"])
    .default("front_desk"),
  category: z.enum(GUEST_REQUEST_CATEGORIES),
  priority: z.enum(["low", "normal", "high", "urgent"]).default("normal"),
  title: z.string().trim().min(2).max(180),
  details: z.string().trim().max(2000).default(""),
  assignedTo: z.string().uuid().nullable().optional(),
  clientOperationId: z.string().trim().min(4).max(140).optional(),
});

const updateGuestRequestSchema = z.object({
  requestId: z.string().uuid(),
  status: z
    .enum(["open", "acknowledged", "in_progress", "completed", "cancelled"])
    .optional(),
  assignedTo: z.string().uuid().nullable().optional(),
  internalComment: z.string().trim().min(1).max(1000).optional(),
  guestReply: z.string().trim().min(1).max(1000).optional(),
});

const addStaffCommentSchema = z.object({
  entityType: z.enum(STAFF_COMMENT_ENTITIES),
  entityId: z.string().uuid(),
  body: z.string().trim().min(1).max(2000),
  attachments: z.array(photoEvidenceItemSchema).max(6).default([]),
});

// ─── Internal Helpers ─────────────────────────────────────────────────────────

async function propertyContext(
  db: PoolClient,
  propertyId: string,
  nowUtc: Date,
) {
  const row = (
    await db.query<{
      timezone: string;
      currency_code: string;
      night_audit_cutoff_time: string | null;
      current_business_date: string | null;
    }>(
      `SELECT timezone, currency_code, night_audit_cutoff_time::text,
              to_char(current_business_date,'YYYY-MM-DD') AS current_business_date
       FROM properties WHERE id=$1`,
      [propertyId],
    )
  ).rows[0];
  if (!row) throw new HttpError(404, "Property not found");
  const businessDate =
    row.current_business_date ??
    computeBusinessDate(
      nowUtc,
      row.timezone,
      row.night_audit_cutoff_time ?? "04:00:00",
    );
  return {
    timezone: row.timezone,
    currencyCode: row.currency_code,
    businessDate,
  };
}

async function applyUnitHousekeepingTransition(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  unitId: string,
  toStatus: HousekeepingStatus,
  reason: string,
  taskId: string | null,
  forceFromMaintenance = false,
) {
  const unit = (
    await db.query<{ id: string; housekeeping_status: HousekeepingStatus }>(
      "SELECT id, housekeeping_status FROM inventory_units WHERE id=$1 AND property_id=$2 FOR UPDATE",
      [unitId, propertyId],
    )
  ).rows[0];
  if (!unit) throw new HttpError(404, "Inventory unit not found");
  if (
    !forceFromMaintenance &&
    !isValidHousekeepingTransition(unit.housekeeping_status, toStatus)
  ) {
    throw new HttpError(
      409,
      `Invalid room housekeeping transition from ${unit.housekeeping_status} to ${toStatus}`,
    );
  }
  await db.query(
    "UPDATE inventory_units SET housekeeping_status=$1 WHERE id=$2 AND property_id=$3",
    [toStatus, unitId, propertyId],
  );
  const hist = (
    await db.query(
      `INSERT INTO housekeeping_state_history(property_id,unit_id,task_id,from_status,to_status,reason,actor_id)
       VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
      [
        propertyId,
        unitId,
        taskId,
        unit.housekeeping_status,
        toStatus,
        reason,
        user.id,
      ],
    )
  ).rows[0];
  return {
    unitId,
    fromStatus: unit.housekeeping_status,
    toStatus,
    history: hist,
  };
}

// ─── Housekeeping Operations (H-01, H-02, H-07) ───────────────────────────────

export async function createHousekeepingTask(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  rawInput: unknown,
  nowUtc = new Date(),
) {
  const d = createHkTaskSchema.parse(rawInput);
  if (d.clientOperationId) {
    const existing = (
      await db.query(
        "SELECT * FROM housekeeping_tasks WHERE property_id=$1 AND client_operation_id=$2",
        [propertyId, d.clientOperationId],
      )
    ).rows[0];
    if (existing) return { task: existing, idempotentReplay: true };
  }
  const ctx = await propertyContext(db, propertyId, nowUtc);
  const task = (
    await db.query(
      `INSERT INTO housekeeping_tasks(
         property_id,unit_id,reservation_id,business_date,task_type,shift_label,priority,
         status,assigned_to,checklist,photo_evidence,notes,client_operation_id,created_by
       )
       VALUES($1,$2,$3,$4,$5,$6,$7,'pending',$8,$9::jsonb,$10::jsonb,$11,$12,$13)
       RETURNING *`,
      [
        propertyId,
        d.unitId,
        d.reservationId ?? null,
        d.businessDate ?? ctx.businessDate,
        d.taskType,
        d.shiftLabel,
        d.priority,
        d.assignedTo ?? null,
        JSON.stringify(d.checklist),
        JSON.stringify(d.photoEvidence),
        d.notes,
        d.clientOperationId ?? null,
        user.id,
      ],
    )
  ).rows[0];
  await audit(
    db,
    user.id,
    "housekeeping.task.create",
    "housekeeping_task",
    task.id,
  );
  return { task, idempotentReplay: false };
}

export async function updateHousekeepingTask(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  rawInput: unknown,
  nowUtc = new Date(),
) {
  const d = updateHkTaskSchema.parse(rawInput);
  const existing = (
    await db.query(
      "SELECT * FROM housekeeping_tasks WHERE id=$1 AND property_id=$2 FOR UPDATE",
      [d.taskId, propertyId],
    )
  ).rows[0];
  if (!existing) throw new HttpError(404, "Housekeeping task not found");

  const nextChecklist: ChecklistItem[] =
    d.checklist ?? (existing.checklist as ChecklistItem[]) ?? [];
  const nextPhotos = [
    ...((existing.photo_evidence as unknown[]) ?? []),
    ...(d.appendPhoto
      ? [
          {
            ...d.appendPhoto,
            takenAt: d.appendPhoto.takenAt ?? nowUtc.toISOString(),
          },
        ]
      : []),
  ];
  const nextStatus = d.status ?? (existing.status as string);
  if (nextStatus === "inspected") {
    const summary = summarizeChecklist(nextChecklist);
    if (!summary.allComplete) {
      throw new HttpError(
        409,
        `Cannot mark task inspected: ${summary.completed}/${summary.total} checklist items completed`,
      );
    }
  }

  const startedAt =
    nextStatus === "in_progress" && !existing.started_at
      ? nowUtc
      : existing.started_at;
  const completedAt =
    nextStatus === "completed" && !existing.completed_at
      ? nowUtc
      : existing.completed_at;
  const inspectedAt =
    nextStatus === "inspected" ? nowUtc : existing.inspected_at;
  const inspectedBy =
    nextStatus === "inspected" ? user.id : existing.inspected_by;

  const updated = (
    await db.query(
      `UPDATE housekeeping_tasks
       SET status=$1, assigned_to=$2, checklist=$3::jsonb, photo_evidence=$4::jsonb,
           notes=$5, started_at=$6, completed_at=$7, inspected_at=$8, inspected_by=$9
       WHERE id=$10 AND property_id=$11
       RETURNING *`,
      [
        nextStatus,
        d.assignedTo !== undefined ? d.assignedTo : existing.assigned_to,
        JSON.stringify(nextChecklist),
        JSON.stringify(nextPhotos),
        d.notes ?? existing.notes,
        startedAt,
        completedAt,
        inspectedAt,
        inspectedBy,
        d.taskId,
        propertyId,
      ],
    )
  ).rows[0];

  let roomTransition = null;
  if (d.status === "completed") {
    roomTransition = await applyUnitHousekeepingTransition(
      db,
      user,
      propertyId,
      existing.unit_id,
      "clean",
      d.inspectionNotes ?? "Housekeeping task completed",
      d.taskId,
    );
  } else if (d.status === "inspected") {
    roomTransition = await applyUnitHousekeepingTransition(
      db,
      user,
      propertyId,
      existing.unit_id,
      "inspected",
      d.inspectionNotes ?? "Supervisor inspection passed",
      d.taskId,
    );
  } else if (d.status === "rejected") {
    roomTransition = await applyUnitHousekeepingTransition(
      db,
      user,
      propertyId,
      existing.unit_id,
      "dirty",
      d.inspectionNotes ?? "Inspection rejected; re-clean required",
      d.taskId,
    );
  }

  await audit(
    db,
    user.id,
    "housekeeping.task.update",
    "housekeeping_task",
    updated.id,
  );
  return { task: updated, roomTransition };
}

export async function transitionUnitHousekeepingStatus(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  rawInput: unknown,
) {
  const d = transitionHkStatusSchema.parse(rawInput);
  const res = await applyUnitHousekeepingTransition(
    db,
    user,
    propertyId,
    d.unitId,
    d.toStatus,
    d.reason,
    d.taskId ?? null,
  );
  await audit(
    db,
    user.id,
    `housekeeping.unit.${d.toStatus}`,
    "inventory_unit",
    d.unitId,
  );
  return res;
}

// ─── Maintenance Assets, Preventive Schedules & Downtime Sellability (H-04) ───

export async function createMaintenanceAsset(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  rawInput: unknown,
) {
  const d = createAssetSchema.parse(rawInput);
  const asset = (
    await db.query(
      `INSERT INTO maintenance_assets(
         property_id,unit_id,asset_code,name,category,serial_number,location_label,
         warranty_expires_on,preventive_interval_days,last_serviced_on,next_service_due_on,
         notes,created_by
       )
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
       RETURNING *`,
      [
        propertyId,
        d.unitId ?? null,
        d.assetCode,
        d.name,
        d.category,
        d.serialNumber,
        d.locationLabel,
        d.warrantyExpiresOn ?? null,
        d.preventiveIntervalDays ?? null,
        d.lastServicedOn ?? null,
        d.nextServiceDueOn ?? null,
        d.notes,
        user.id,
      ],
    )
  ).rows[0];
  await audit(
    db,
    user.id,
    "maintenance.asset.create",
    "maintenance_asset",
    asset.id,
  );
  return asset;
}

export async function createMaintenanceTicket(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  rawInput: unknown,
  nowUtc = new Date(),
) {
  const d = createMaintenanceTicketSchema.parse(rawInput);
  if (d.clientOperationId) {
    const existing = (
      await db.query(
        "SELECT * FROM maintenance_tickets WHERE property_id=$1 AND client_operation_id=$2",
        [propertyId, d.clientOperationId],
      )
    ).rows[0];
    if (existing) {
      return {
        ticket: existing,
        inventoryBlockId: existing.inventory_block_id,
        idempotentReplay: true,
      };
    }
  }

  let unitId = d.unitId ?? null;
  if (!unitId && d.assetId) {
    const asset = (
      await db.query<{ unit_id: string | null }>(
        "SELECT unit_id FROM maintenance_assets WHERE id=$1 AND property_id=$2",
        [d.assetId, propertyId],
      )
    ).rows[0];
    if (!asset) throw new HttpError(404, "Maintenance asset not found");
    unitId = asset.unit_id;
  }

  let inventoryBlockId: string | null = null;
  if (d.blocksSellability) {
    if (!unitId || !d.downtimeStartDate || !d.downtimeEndDate) {
      throw new HttpError(
        400,
        "Blocking sellability requires unitId, downtimeStartDate, and downtimeEndDate",
      );
    }
    const unitRow = (
      await db.query<{ room_type_id: string }>(
        "SELECT room_type_id FROM inventory_units WHERE id=$1 AND property_id=$2",
        [unitId, propertyId],
      )
    ).rows[0];
    if (!unitRow) throw new HttpError(404, "Inventory unit not found");

    const block = await createInventoryBlock(
      db,
      user,
      propertyId,
      {
        roomTypeId: unitRow.room_type_id,
        unitId,
        blockType: "maintenance",
        startDate: d.downtimeStartDate,
        endDate: d.downtimeEndDate,
        quantity: 1,
        reason: `Maintenance downtime: ${d.title}`,
      },
      nowUtc,
    );
    inventoryBlockId = block.id;
    await applyUnitHousekeepingTransition(
      db,
      user,
      propertyId,
      unitId,
      "out_of_service",
      `Maintenance downtime block: ${d.title}`,
      null,
      true,
    );
    if (d.assetId) {
      await db.query(
        "UPDATE maintenance_assets SET status='down' WHERE id=$1 AND property_id=$2",
        [d.assetId, propertyId],
      );
    }
  }

  const ticketNumber = `MT-${randomBytes(3).toString("hex").toUpperCase()}`;
  const slaDueAt = computeSlaDueAt(d.priority, "maintenance", nowUtc);
  const ticket = (
    await db.query(
      `INSERT INTO maintenance_tickets(
         property_id,asset_id,unit_id,inventory_block_id,ticket_number,ticket_type,
         priority,status,title,description,assigned_to,blocks_sellability,
         downtime_start_date,downtime_end_date,sla_due_at,photo_evidence,
         client_operation_id,created_by
       )
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16::jsonb,$17,$18)
       RETURNING *`,
      [
        propertyId,
        d.assetId ?? null,
        unitId,
        inventoryBlockId,
        ticketNumber,
        d.ticketType,
        d.priority,
        d.assignedTo ? "assigned" : "open",
        d.title,
        d.description,
        d.assignedTo ?? null,
        d.blocksSellability,
        d.downtimeStartDate ?? null,
        d.downtimeEndDate ?? null,
        slaDueAt,
        JSON.stringify(d.photoEvidence),
        d.clientOperationId ?? null,
        user.id,
      ],
    )
  ).rows[0];
  await audit(
    db,
    user.id,
    "maintenance.ticket.create",
    "maintenance_ticket",
    ticket.id,
  );
  return { ticket, inventoryBlockId, idempotentReplay: false };
}

export async function updateMaintenanceTicket(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  rawInput: unknown,
  nowUtc = new Date(),
) {
  const d = updateMaintenanceTicketSchema.parse(rawInput);
  const existing = (
    await db.query(
      "SELECT * FROM maintenance_tickets WHERE id=$1 AND property_id=$2 FOR UPDATE",
      [d.ticketId, propertyId],
    )
  ).rows[0];
  if (!existing) throw new HttpError(404, "Maintenance ticket not found");

  const nextStatus = d.status ?? (existing.status as string);
  const nextPhotos = [
    ...((existing.photo_evidence as unknown[]) ?? []),
    ...(d.appendPhoto
      ? [
          {
            ...d.appendPhoto,
            takenAt: d.appendPhoto.takenAt ?? nowUtc.toISOString(),
          },
        ]
      : []),
  ];
  const isTerminal = ["resolved", "closed", "cancelled"].includes(nextStatus);
  const resolvedAt =
    nextStatus === "resolved" && !existing.resolved_at
      ? nowUtc
      : existing.resolved_at;
  const closedAt =
    nextStatus === "closed" && !existing.closed_at
      ? nowUtc
      : existing.closed_at;

  let releasedBlock = null;
  if (isTerminal && existing.inventory_block_id) {
    const blockStatus = (
      await db.query<{ status: string }>(
        "SELECT status FROM inventory_blocks WHERE id=$1 AND property_id=$2",
        [existing.inventory_block_id, propertyId],
      )
    ).rows[0]?.status;
    if (blockStatus === "active") {
      releasedBlock = await releaseInventoryBlock(
        db,
        user,
        propertyId,
        existing.inventory_block_id,
        nowUtc,
      );
    }
    if (existing.unit_id) {
      await applyUnitHousekeepingTransition(
        db,
        user,
        propertyId,
        existing.unit_id,
        "dirty",
        `Maintenance ticket ${existing.ticket_number} ${nextStatus}; room ready for cleaning`,
        null,
        true,
      );
    }
    if (existing.asset_id) {
      await db.query(
        "UPDATE maintenance_assets SET status='operational', last_serviced_on=CURRENT_DATE WHERE id=$1 AND property_id=$2",
        [existing.asset_id, propertyId],
      );
    }
  }

  const updated = (
    await db.query(
      `UPDATE maintenance_tickets
       SET status=$1, assigned_to=$2, resolution_notes=$3, photo_evidence=$4::jsonb,
           resolved_at=$5, closed_at=$6
       WHERE id=$7 AND property_id=$8
       RETURNING *`,
      [
        nextStatus,
        d.assignedTo !== undefined ? d.assignedTo : existing.assigned_to,
        d.resolutionNotes ?? existing.resolution_notes,
        JSON.stringify(nextPhotos),
        resolvedAt,
        closedAt,
        d.ticketId,
        propertyId,
      ],
    )
  ).rows[0];
  await audit(
    db,
    user.id,
    "maintenance.ticket.update",
    "maintenance_ticket",
    updated.id,
  );
  return { ticket: updated, releasedBlock };
}

export async function generateDuePreventiveTickets(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  nowUtc = new Date(),
) {
  const ctx = await propertyContext(db, propertyId, nowUtc);
  const dueAssets = (
    await db.query<{
      id: string;
      asset_code: string;
      name: string;
      unit_id: string | null;
      preventive_interval_days: number;
      next_service_due_on: string;
    }>(
      `SELECT id, asset_code, name, unit_id, preventive_interval_days,
              to_char(next_service_due_on,'YYYY-MM-DD') AS next_service_due_on
       FROM maintenance_assets
       WHERE property_id=$1
         AND status <> 'retired'
         AND preventive_interval_days IS NOT NULL
         AND next_service_due_on IS NOT NULL
         AND next_service_due_on <= $2::date`,
      [propertyId, ctx.businessDate],
    )
  ).rows;

  const created = [];
  for (const asset of dueAssets) {
    const clientOperationId = `pm:${asset.id}:${asset.next_service_due_on}`;
    const res = await createMaintenanceTicket(
      db,
      user,
      propertyId,
      {
        assetId: asset.id,
        unitId: asset.unit_id,
        ticketType: "preventive",
        priority: "normal",
        title: `Preventive maintenance: ${asset.name} (${asset.asset_code})`,
        description: `Scheduled ${asset.preventive_interval_days}-day preventive service due ${asset.next_service_due_on}.`,
        blocksSellability: false,
        clientOperationId,
      },
      nowUtc,
    );
    if (!res.idempotentReplay) {
      await db.query(
        `UPDATE maintenance_assets
         SET next_service_due_on = ($2::date + ($3 * interval '1 day'))::date
         WHERE id=$1 AND property_id=$4`,
        [
          asset.id,
          asset.next_service_due_on,
          asset.preventive_interval_days,
          propertyId,
        ],
      );
      created.push(res.ticket);
    }
  }
  return {
    businessDate: ctx.businessDate,
    createdCount: created.length,
    tickets: created,
  };
}

export async function sweepSlaEscalations(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  nowUtc = new Date(),
) {
  const openTickets = (
    await db.query<{
      id: string;
      sla_due_at: string;
      escalation_level: number;
    }>(
      `SELECT id, sla_due_at, escalation_level
       FROM maintenance_tickets
       WHERE property_id=$1 AND status IN ('open','assigned','in_progress','waiting_parts')
         AND sla_due_at < $2
       FOR UPDATE`,
      [propertyId, nowUtc],
    )
  ).rows;
  let escalatedMaintenance = 0;
  for (const t of openTickets) {
    const check = evaluateSlaEscalation(
      new Date(t.sla_due_at),
      true,
      t.escalation_level,
      nowUtc,
    );
    if (check.breached && check.nextLevel > t.escalation_level) {
      await db.query(
        "UPDATE maintenance_tickets SET escalation_level=$1, escalated_at=$2 WHERE id=$3 AND property_id=$4",
        [check.nextLevel, nowUtc, t.id, propertyId],
      );
      escalatedMaintenance++;
    }
  }

  const openRequests = (
    await db.query<{
      id: string;
      sla_due_at: string;
      escalation_level: number;
    }>(
      `SELECT id, sla_due_at, escalation_level
       FROM guest_service_requests
       WHERE property_id=$1 AND status IN ('open','acknowledged','in_progress')
         AND sla_due_at < $2
       FOR UPDATE`,
      [propertyId, nowUtc],
    )
  ).rows;
  let escalatedGuestRequests = 0;
  for (const r of openRequests) {
    const check = evaluateSlaEscalation(
      new Date(r.sla_due_at),
      true,
      r.escalation_level,
      nowUtc,
    );
    if (check.breached && check.nextLevel > r.escalation_level) {
      await db.query(
        "UPDATE guest_service_requests SET escalation_level=$1, escalated_at=$2 WHERE id=$3 AND property_id=$4",
        [check.nextLevel, nowUtc, r.id, propertyId],
      );
      escalatedGuestRequests++;
    }
  }
  await audit(db, user.id, "operations.sla.sweep", "property", propertyId);
  return { escalatedMaintenance, escalatedGuestRequests };
}

// ─── Linen, Laundry & Minibar Stock Ledger (H-05) ─────────────────────────────

export async function createLinenMinibarItem(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  rawInput: unknown,
  nowUtc = new Date(),
) {
  const d = createLinenItemSchema.parse(rawInput);
  const ctx = await propertyContext(db, propertyId, nowUtc);
  const item = (
    await db.query(
      `INSERT INTO linen_minibar_items(
         property_id,sku,name,item_kind,unit_of_measure,par_level,
         on_hand_qty,in_laundry_qty,unit_price_minor,currency_code
       )
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       RETURNING *`,
      [
        propertyId,
        d.sku,
        d.name,
        d.itemKind,
        d.unitOfMeasure,
        d.parLevel,
        d.onHandQty,
        d.inLaundryQty,
        d.unitPriceMinor.toString(),
        d.currencyCode ?? ctx.currencyCode,
      ],
    )
  ).rows[0];
  await audit(
    db,
    user.id,
    "linen_minibar.item.create",
    "linen_minibar_item",
    item.id,
  );
  return item;
}

export async function recordLinenMinibarMovement(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  rawInput: unknown,
  nowUtc = new Date(),
) {
  const d = recordLinenMovementSchema.parse(rawInput);
  const replay = (
    await db.query(
      "SELECT * FROM linen_minibar_movements WHERE property_id=$1 AND idempotency_key=$2",
      [propertyId, d.idempotencyKey],
    )
  ).rows[0];
  if (replay) {
    const item = (
      await db.query(
        "SELECT * FROM linen_minibar_items WHERE id=$1 AND property_id=$2",
        [replay.item_id, propertyId],
      )
    ).rows[0];
    return { movement: replay, item, idempotentReplay: true };
  }

  const item = (
    await db.query<{
      id: string;
      sku: string;
      name: string;
      item_kind: string;
      on_hand_qty: number;
      in_laundry_qty: number;
      unit_price_minor: string;
      currency_code: string;
    }>(
      "SELECT * FROM linen_minibar_items WHERE id=$1 AND property_id=$2 FOR UPDATE",
      [d.itemId, propertyId],
    )
  ).rows[0];
  if (!item) throw new HttpError(404, "Linen/minibar catalog item not found");

  let qtyDelta = 0;
  let laundryDelta = 0;
  switch (d.movementType) {
    case "restock":
      qtyDelta = d.quantity;
      break;
    case "issue":
    case "minibar_consume":
    case "damage_writeoff":
      qtyDelta = -d.quantity;
      break;
    case "laundry_send":
      qtyDelta = -d.quantity;
      laundryDelta = d.quantity;
      break;
    case "laundry_return":
      qtyDelta = d.quantity;
      laundryDelta = -d.quantity;
      break;
    case "adjustment":
      qtyDelta = d.quantity;
      break;
  }

  const nextOnHand = item.on_hand_qty + qtyDelta;
  const nextLaundry = item.in_laundry_qty + laundryDelta;
  if (nextOnHand < 0) {
    throw new HttpError(
      409,
      `Insufficient on-hand stock for ${item.sku}: available ${item.on_hand_qty}, requested ${d.quantity}`,
    );
  }
  if (nextLaundry < 0) {
    throw new HttpError(
      409,
      `Insufficient in-laundry quantity for ${item.sku}: in laundry ${item.in_laundry_qty}, returning ${d.quantity}`,
    );
  }

  const updatedItem = (
    await db.query(
      "UPDATE linen_minibar_items SET on_hand_qty=$1, in_laundry_qty=$2 WHERE id=$3 AND property_id=$4 RETURNING *",
      [nextOnHand, nextLaundry, item.id, propertyId],
    )
  ).rows[0];

  let folioLineItemId: string | null = null;
  if (
    d.movementType === "minibar_consume" &&
    d.postToFolio &&
    d.reservationId &&
    BigInt(item.unit_price_minor) > BigInt(0)
  ) {
    const folioRes = await openOrGetReservationFolio(
      db,
      user,
      propertyId,
      d.reservationId,
      nowUtc,
    );
    const totalMinor = BigInt(item.unit_price_minor) * BigInt(d.quantity);
    const posted = await postFolioLineItem(
      db,
      user,
      propertyId,
      {
        folioId: folioRes.folio.id,
        entryType: "extra_fee",
        direction: "debit",
        description: `Minibar: ${item.name} x${d.quantity}`,
        amountMinor: totalMinor,
        idempotencyKey: `minibar:${d.idempotencyKey}`,
        metadata: {
          source: "minibar",
          sku: item.sku,
          quantity: d.quantity,
          unitId: d.unitId ?? null,
        },
      },
      nowUtc,
    );
    folioLineItemId = String(posted.lineItem.id);
  }

  const movement = (
    await db.query(
      `INSERT INTO linen_minibar_movements(
         property_id,item_id,unit_id,reservation_id,movement_type,
         quantity_delta,laundry_delta,folio_line_item_id,notes,idempotency_key,actor_id
       )
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
       RETURNING *`,
      [
        propertyId,
        item.id,
        d.unitId ?? null,
        d.reservationId ?? null,
        d.movementType,
        qtyDelta,
        laundryDelta,
        folioLineItemId,
        d.notes,
        d.idempotencyKey,
        user.id,
      ],
    )
  ).rows[0];
  await audit(
    db,
    user.id,
    `linen_minibar.${d.movementType}`,
    "linen_minibar_item",
    item.id,
  );
  return { movement, item: updatedItem, idempotentReplay: false };
}

// ─── Scoped QR Guest Services & Staff Task Chat (H-03, H-06, H-07) ────────────

export async function issueGuestServiceToken(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  rawInput: unknown,
  nowUtc = new Date(),
) {
  const d = issueQrTokenSchema.parse(rawInput);
  const activeStay = (
    await db.query(
      `SELECT r.id, r.status, rr.assigned_unit_id
       FROM reservations r
       JOIN reservation_rooms rr
         ON rr.reservation_id = r.id AND rr.property_id = r.property_id
       WHERE r.id=$1 AND r.property_id=$2 AND rr.assigned_unit_id=$3
         AND r.status='in_house' AND rr.status='checked_in'
       LIMIT 1`,
      [d.reservationId, propertyId, d.unitId],
    )
  ).rows[0];
  if (!activeStay) {
    throw new HttpError(
      409,
      "QR guest service tokens can only be issued for an active in-house stay assigned to that unit",
    );
  }
  await db.query(
    "UPDATE guest_service_tokens SET status='revoked' WHERE property_id=$1 AND reservation_id=$2 AND unit_id=$3 AND status='active'",
    [propertyId, d.reservationId, d.unitId],
  );
  const rawToken = randomBytes(24).toString("hex");
  const tokenHash = hashQrServiceToken(rawToken);
  const expiresAt = new Date(nowUtc.getTime() + d.ttlHours * 3600_000);
  const record = (
    await db.query(
      `INSERT INTO guest_service_tokens(property_id,reservation_id,unit_id,token_hash,status,expires_at,created_by)
       VALUES($1,$2,$3,$4,'active',$5,$6)
       RETURNING id,property_id,reservation_id,unit_id,status,expires_at,created_at`,
      [propertyId, d.reservationId, d.unitId, tokenHash, expiresAt, user.id],
    )
  ).rows[0];
  await audit(
    db,
    user.id,
    "qr_guest.token.issue",
    "guest_service_token",
    record.id,
  );
  return {
    tokenRecord: record,
    rawToken,
    portalPath: `/qr/${rawToken}`,
  };
}

export async function verifyAndLoadGuestPortal(
  db: PoolClient,
  rawToken: string,
) {
  const clean = rawToken.trim();
  if (!/^[a-f0-9]{32,128}$/i.test(clean)) return null;
  const tokenHash = hashQrServiceToken(clean);
  const ctx = (
    await db.query(
      "SELECT * FROM stay_private.verify_guest_service_token($1)",
      [tokenHash],
    )
  ).rows[0];
  if (!ctx) return null;
  const requests = (
    await db.query(
      "SELECT * FROM stay_private.list_guest_portal_requests($1)",
      [tokenHash],
    )
  ).rows;
  return { context: ctx, requests };
}

const submitPortalRequestSchema = z.object({
  category: z.enum(GUEST_REQUEST_CATEGORIES),
  priority: z.enum(["low", "normal", "high", "urgent"]).default("normal"),
  title: z.string().trim().min(2).max(180),
  details: z.string().trim().max(1000).default(""),
  clientOperationId: z.string().trim().min(4).max(140).optional(),
});

export async function submitGuestPortalRequest(
  db: PoolClient,
  rawToken: string,
  rawInput: unknown,
) {
  const clean = rawToken.trim();
  if (!/^[a-f0-9]{32,128}$/i.test(clean)) {
    throw new HttpError(404, "Guest service link is invalid or expired");
  }
  const d = submitPortalRequestSchema.parse(rawInput);
  const tokenHash = hashQrServiceToken(clean);
  try {
    const row = (
      await db.query(
        "SELECT * FROM stay_private.submit_guest_portal_request($1,$2,$3,$4,$5,$6)",
        [
          tokenHash,
          d.category,
          d.priority,
          d.title,
          d.details,
          d.clientOperationId ?? null,
        ],
      )
    ).rows[0];
    return row;
  } catch (err) {
    if (
      err instanceof Error &&
      err.message.includes("Invalid or expired guest service token")
    ) {
      throw new HttpError(404, "Guest service link is invalid or expired");
    }
    throw err;
  }
}

export async function createGuestServiceRequest(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  rawInput: unknown,
  nowUtc = new Date(),
) {
  const d = createGuestRequestSchema.parse(rawInput);
  if (d.clientOperationId) {
    const existing = (
      await db.query(
        "SELECT * FROM guest_service_requests WHERE property_id=$1 AND client_operation_id=$2",
        [propertyId, d.clientOperationId],
      )
    ).rows[0];
    if (existing) return { request: existing, idempotentReplay: true };
  }
  const slaDueAt = computeSlaDueAt(d.priority, "guest_request", nowUtc);
  const req = (
    await db.query(
      `INSERT INTO guest_service_requests(
         property_id,reservation_id,unit_id,guest_id,request_source,
         category,priority,status,title,details,assigned_to,sla_due_at,
         client_operation_id,created_by
       )
       VALUES($1,$2,$3,$4,$5,$6,$7,'open',$8,$9,$10,$11,$12,$13)
       RETURNING *`,
      [
        propertyId,
        d.reservationId ?? null,
        d.unitId ?? null,
        d.guestId ?? null,
        d.requestSource,
        d.category,
        d.priority,
        d.title,
        d.details,
        d.assignedTo ?? null,
        slaDueAt,
        d.clientOperationId ?? null,
        user.id,
      ],
    )
  ).rows[0];
  await audit(
    db,
    user.id,
    "guest_request.create",
    "guest_service_request",
    req.id,
  );
  return { request: req, idempotentReplay: false };
}

export async function updateGuestServiceRequest(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  rawInput: unknown,
  nowUtc = new Date(),
) {
  const d = updateGuestRequestSchema.parse(rawInput);
  const existing = (
    await db.query(
      "SELECT * FROM guest_service_requests WHERE id=$1 AND property_id=$2 FOR UPDATE",
      [d.requestId, propertyId],
    )
  ).rows[0];
  if (!existing) throw new HttpError(404, "Guest service request not found");

  const internalComments = [
    ...((existing.internal_comments as unknown[]) ?? []),
    ...(d.internalComment
      ? [
          {
            authorId: user.id,
            body: d.internalComment,
            at: nowUtc.toISOString(),
          },
        ]
      : []),
  ];
  const guestMessages = [
    ...((existing.guest_messages as unknown[]) ?? []),
    ...(d.guestReply
      ? [{ sender: "staff", body: d.guestReply, at: nowUtc.toISOString() }]
      : []),
  ];
  const nextStatus = d.status ?? (existing.status as string);
  const resolvedAt =
    nextStatus === "completed" && !existing.resolved_at
      ? nowUtc
      : existing.resolved_at;

  const updated = (
    await db.query(
      `UPDATE guest_service_requests
       SET status=$1, assigned_to=$2, internal_comments=$3::jsonb,
           guest_messages=$4::jsonb, resolved_at=$5
       WHERE id=$6 AND property_id=$7
       RETURNING *`,
      [
        nextStatus,
        d.assignedTo !== undefined ? d.assignedTo : existing.assigned_to,
        JSON.stringify(internalComments),
        JSON.stringify(guestMessages),
        resolvedAt,
        d.requestId,
        propertyId,
      ],
    )
  ).rows[0];
  await audit(
    db,
    user.id,
    "guest_request.update",
    "guest_service_request",
    updated.id,
  );
  return updated;
}

export async function addStaffTaskComment(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  rawInput: unknown,
) {
  const d = addStaffCommentSchema.parse(rawInput);
  const comment = (
    await db.query(
      `INSERT INTO staff_task_comments(property_id,entity_type,entity_id,is_internal,body,attachments,author_id)
       VALUES($1,$2,$3,true,$4,$5::jsonb,$6)
       RETURNING *`,
      [
        propertyId,
        d.entityType,
        d.entityId,
        d.body,
        JSON.stringify(d.attachments),
        user.id,
      ],
    )
  ).rows[0];
  await audit(
    db,
    user.id,
    `staff_comment.${d.entityType}`,
    d.entityType,
    d.entityId,
  );
  return comment;
}
