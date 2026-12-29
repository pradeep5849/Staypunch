import { createHash } from "node:crypto";
import type { PoolClient } from "pg";
import { z } from "zod";
import { audit } from "../db";
import { postFolioLineItem, reverseFolioLineItem } from "../s2/payments-folio";
import { HttpError, type Actor } from "../security";

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const isoCurrency = z.string().regex(/^[A-Z]{3}$/);

const outletSchema = z.object({
  propertyId: z.string().uuid(),
  outletCode: z.string().regex(/^[A-Z0-9_-]{2,40}$/),
  name: z.string().trim().min(2).max(120),
  outletKind: z
    .enum([
      "restaurant",
      "bar",
      "in_room_dining",
      "cafe",
      "retail_shop",
      "spa_retail",
    ])
    .default("restaurant"),
  currencyCode: isoCurrency,
  taxInclusive: z.boolean().default(false),
  defaultTaxBps: z.coerce.number().int().min(0).max(5000).default(500),
  isActive: z.boolean().default(true),
});

const tableSchema = z.object({
  propertyId: z.string().uuid(),
  outletId: z.string().uuid(),
  tableCode: z.string().trim().min(1).max(32),
  zone: z.string().trim().min(1).max(80).default("Main Dining"),
  seatCapacity: z.coerce.number().int().min(1).max(100).default(4),
  status: z
    .enum(["available", "occupied", "reserved", "out_of_service"])
    .default("available"),
});

const menuItemSchema = z.object({
  propertyId: z.string().uuid(),
  outletId: z.string().uuid(),
  sku: z.string().regex(/^[A-Z0-9_-]{2,48}$/),
  name: z.string().trim().min(2).max(160),
  category: z.string().trim().min(1).max(80).default("Mains"),
  station: z
    .enum(["kitchen", "bar", "bakery", "pantry", "retail"])
    .default("kitchen"),
  currencyCode: isoCurrency,
  priceMinor: z.coerce.bigint().min(BigInt(1)),
  taxBps: z.coerce.number().int().min(0).max(5000).default(500),
  dietaryTags: z.array(z.string().trim().min(1).max(40)).default([]),
  isRetailTracked: z.boolean().default(false),
  stockOnHand: z.coerce.number().int().min(0).default(0),
  reorderLevel: z.coerce.number().int().min(0).default(0),
  isAvailable: z.boolean().default(true),
});

const mealPlanEntitlementSchema = z
  .object({
    propertyId: z.string().uuid(),
    reservationId: z.string().uuid(),
    planCode: z.enum(["EP", "CP", "MAP", "AP", "AI", "BUFFET_PASS"]),
    includedMeals: z
      .array(z.enum(["breakfast", "lunch", "dinner", "high_tea", "buffet"]))
      .min(1)
      .default(["breakfast"]),
    totalAllowance: z.coerce.number().int().min(0),
    validFrom: isoDate,
    validTo: isoDate,
  })
  .refine((d) => d.validTo >= d.validFrom, "validTo must be >= validFrom");

const createOrderSchema = z.object({
  propertyId: z.string().uuid(),
  outletId: z.string().uuid(),
  orderKind: z
    .enum([
      "dine_in",
      "room_service_qr",
      "takeaway",
      "retail",
      "buffet_entitlement",
    ])
    .default("dine_in"),
  tableId: z.string().uuid().nullable().optional(),
  reservationId: z.string().uuid().nullable().optional(),
  guestId: z.string().uuid().nullable().optional(),
  roomNumber: z.string().max(32).default(""),
  qrToken: z.string().max(256).nullable().optional(),
  mealPlanEntitlementId: z.string().uuid().nullable().optional(),
  discountMinor: z.coerce.bigint().min(BigInt(0)).default(BigInt(0)),
  items: z
    .array(
      z.object({
        menuItemId: z.string().uuid(),
        quantity: z.coerce.number().int().min(1).max(500),
        modifiers: z.string().max(240).default(""),
      }),
    )
    .min(1),
});

const updateKotSchema = z.object({
  propertyId: z.string().uuid(),
  kotId: z.string().uuid(),
  kotStatus: z.enum(["queued", "preparing", "ready", "served", "cancelled"]),
});

const postRoomChargeSchema = z.object({
  propertyId: z.string().uuid(),
  orderId: z.string().uuid(),
  folioId: z.string().uuid(),
  idempotencyKey: z.string().trim().min(4).max(140),
});

const reverseRoomChargeSchema = z.object({
  propertyId: z.string().uuid(),
  orderId: z.string().uuid(),
  reason: z.string().trim().min(3).max(240),
  idempotencyKey: z.string().trim().min(4).max(140),
});

const stockAdjustSchema = z.object({
  propertyId: z.string().uuid(),
  menuItemId: z.string().uuid(),
  movementKind: z.enum(["receive", "waste", "return_restock", "audit_adjust"]),
  quantityDelta: z.coerce
    .number()
    .int()
    .refine((v) => v !== 0, "quantityDelta cannot be 0"),
  notes: z.string().max(300).default(""),
});

// ─── Pure Deterministic POS & Tax Helpers ────────────────────────────────────

export function calculatePosLineTotals(params: {
  quantity: number;
  unitPriceMinor: bigint;
  taxBps: number;
  taxInclusive: boolean;
}) {
  const gross = params.unitPriceMinor * BigInt(params.quantity);
  if (params.taxBps <= 0) {
    return { subtotalMinor: gross, taxMinor: BigInt(0), lineTotalMinor: gross };
  }
  if (params.taxInclusive) {
    // subtotal = round(gross * 10000 / (10000 + taxBps))
    const denom = BigInt(10000 + params.taxBps);
    const subtotalMinor = (gross * BigInt(10000) + denom / BigInt(2)) / denom;
    const taxMinor = gross - subtotalMinor;
    return { subtotalMinor, taxMinor, lineTotalMinor: gross };
  }
  const taxMinor =
    (gross * BigInt(params.taxBps) + BigInt(5000)) / BigInt(10000);
  return {
    subtotalMinor: gross,
    taxMinor,
    lineTotalMinor: gross + taxMinor,
  };
}

export function computeOutletSalesSummary(
  orders: Array<{
    outletId: string;
    outletName: string;
    currencyCode: string;
    orderStatus: string;
    settlementMethod: string;
    totalMinor: bigint;
    taxMinor: bigint;
  }>,
) {
  const buckets: Record<
    string,
    {
      outletId: string;
      outletName: string;
      currencyCode: string;
      activeOrders: number;
      voidedOrders: number;
      roomChargeMinor: string;
      grossSalesMinor: string;
      taxCollectedMinor: string;
    }
  > = {};

  for (const o of orders) {
    const key = `${o.outletId}:${o.currencyCode}`;
    const prev = buckets[key] ?? {
      outletId: o.outletId,
      outletName: o.outletName,
      currencyCode: o.currencyCode,
      activeOrders: 0,
      voidedOrders: 0,
      roomChargeMinor: "0",
      grossSalesMinor: "0",
      taxCollectedMinor: "0",
    };
    if (o.orderStatus === "voided") {
      prev.voidedOrders += 1;
    } else {
      prev.activeOrders += 1;
      prev.grossSalesMinor = (
        BigInt(prev.grossSalesMinor) + o.totalMinor
      ).toString();
      prev.taxCollectedMinor = (
        BigInt(prev.taxCollectedMinor) + o.taxMinor
      ).toString();
      if (o.settlementMethod === "room_charge") {
        prev.roomChargeMinor = (
          BigInt(prev.roomChargeMinor) + o.totalMinor
        ).toString();
      }
    }
    buckets[key] = prev;
  }

  return Object.values(buckets);
}

// ─── Database-Backed Services ────────────────────────────────────────────────

export async function upsertPosOutlet(
  db: PoolClient,
  actor: Actor,
  rawInput: unknown,
) {
  const d = outletSchema.parse(rawInput);
  const row = (
    await db.query(
      `INSERT INTO pos_outlets(
         property_id, outlet_code, name, outlet_kind, currency_code,
         tax_inclusive, default_tax_bps, is_active, created_by
       ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)
       ON CONFLICT(property_id, outlet_code) DO UPDATE SET
         name=EXCLUDED.name,
         outlet_kind=EXCLUDED.outlet_kind,
         currency_code=EXCLUDED.currency_code,
         tax_inclusive=EXCLUDED.tax_inclusive,
         default_tax_bps=EXCLUDED.default_tax_bps,
         is_active=EXCLUDED.is_active
       RETURNING *`,
      [
        d.propertyId,
        d.outletCode,
        d.name,
        d.outletKind,
        d.currencyCode,
        d.taxInclusive,
        d.defaultTaxBps,
        d.isActive,
        actor.id,
      ],
    )
  ).rows[0];
  await audit(db, actor.id, "s6.pos_outlet.upsert", "property", d.propertyId);
  return row;
}

export async function upsertPosTable(
  db: PoolClient,
  actor: Actor,
  rawInput: unknown,
) {
  const d = tableSchema.parse(rawInput);
  const outlet = await db.query(
    "SELECT id FROM pos_outlets WHERE id=$1 AND property_id=$2",
    [d.outletId, d.propertyId],
  );
  if (!outlet.rowCount) throw new HttpError(404, "POS outlet not found");
  const row = (
    await db.query(
      `INSERT INTO pos_tables(
         property_id, outlet_id, table_code, zone, seat_capacity, status
       ) VALUES($1,$2,$3,$4,$5,$6)
       ON CONFLICT(property_id, outlet_id, table_code) DO UPDATE SET
         zone=EXCLUDED.zone,
         seat_capacity=EXCLUDED.seat_capacity,
         status=EXCLUDED.status
       RETURNING *`,
      [d.propertyId, d.outletId, d.tableCode, d.zone, d.seatCapacity, d.status],
    )
  ).rows[0];
  await audit(db, actor.id, "s6.pos_table.upsert", "property", d.propertyId);
  return row;
}

export async function upsertPosMenuItem(
  db: PoolClient,
  actor: Actor,
  rawInput: unknown,
) {
  const d = menuItemSchema.parse(rawInput);
  const outlet = (
    await db.query<{ currency_code: string }>(
      "SELECT currency_code FROM pos_outlets WHERE id=$1 AND property_id=$2",
      [d.outletId, d.propertyId],
    )
  ).rows[0];
  if (!outlet) throw new HttpError(404, "POS outlet not found");
  if (outlet.currency_code !== d.currencyCode) {
    throw new HttpError(
      400,
      `Menu item currency ${d.currencyCode} must match outlet currency ${outlet.currency_code}`,
    );
  }
  const row = (
    await db.query(
      `INSERT INTO pos_menu_items(
         property_id, outlet_id, sku, name, category, station, currency_code,
         price_minor, tax_bps, dietary_tags, is_retail_tracked, stock_on_hand,
         reorder_level, is_available
       ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11,$12,$13,$14)
       ON CONFLICT(property_id, outlet_id, sku) DO UPDATE SET
         name=EXCLUDED.name,
         category=EXCLUDED.category,
         station=EXCLUDED.station,
         price_minor=EXCLUDED.price_minor,
         tax_bps=EXCLUDED.tax_bps,
         dietary_tags=EXCLUDED.dietary_tags,
         is_retail_tracked=EXCLUDED.is_retail_tracked,
         stock_on_hand=EXCLUDED.stock_on_hand,
         reorder_level=EXCLUDED.reorder_level,
         is_available=EXCLUDED.is_available
       RETURNING *`,
      [
        d.propertyId,
        d.outletId,
        d.sku,
        d.name,
        d.category,
        d.station,
        d.currencyCode,
        d.priceMinor.toString(),
        d.taxBps,
        JSON.stringify(d.dietaryTags),
        d.isRetailTracked,
        d.stockOnHand,
        d.reorderLevel,
        d.isAvailable,
      ],
    )
  ).rows[0];
  await audit(
    db,
    actor.id,
    "s6.pos_menu_item.upsert",
    "property",
    d.propertyId,
  );
  return row;
}

export async function upsertMealPlanEntitlement(
  db: PoolClient,
  actor: Actor,
  rawInput: unknown,
) {
  const d = mealPlanEntitlementSchema.parse(rawInput);
  const res = await db.query(
    "SELECT id FROM reservations WHERE id=$1 AND property_id=$2",
    [d.reservationId, d.propertyId],
  );
  if (!res.rowCount) throw new HttpError(404, "Reservation not found");
  const row = (
    await db.query(
      `INSERT INTO meal_plan_entitlements(
         property_id, reservation_id, plan_code, included_meals,
         total_allowance, valid_from, valid_to, created_by
       ) VALUES($1,$2,$3,$4::jsonb,$5,$6,$7,$8)
       RETURNING *`,
      [
        d.propertyId,
        d.reservationId,
        d.planCode,
        JSON.stringify(d.includedMeals),
        d.totalAllowance,
        d.validFrom,
        d.validTo,
        actor.id,
      ],
    )
  ).rows[0];
  await audit(
    db,
    actor.id,
    "s6.meal_plan_entitlement.create",
    "property",
    d.propertyId,
  );
  return row;
}

export async function createPosOrderAndFireKot(
  db: PoolClient,
  actor: Actor,
  rawInput: unknown,
) {
  const d = createOrderSchema.parse(rawInput);
  const outlet = (
    await db.query<{
      id: string;
      outlet_code: string;
      currency_code: string;
      tax_inclusive: boolean;
    }>(
      "SELECT id, outlet_code, currency_code, tax_inclusive FROM pos_outlets WHERE id=$1 AND property_id=$2 AND is_active=true",
      [d.outletId, d.propertyId],
    )
  ).rows[0];
  if (!outlet) throw new HttpError(404, "Active POS outlet not found");

  // I-03: Verify scoped QR stay token for room_service_qr orders when provided.
  let qrVerified = false;
  let resolvedReservationId = d.reservationId ?? null;
  if (d.orderKind === "room_service_qr") {
    if (!d.qrToken) {
      throw new HttpError(
        403,
        "QR in-room ordering requires a verified room guest service token",
      );
    }
    const tokenHash = createHash("sha256").update(d.qrToken).digest("hex");
    const qrRow = (
      await db.query<{ reservation_id: string }>(
        `SELECT reservation_id FROM guest_service_tokens
         WHERE property_id=$1 AND token_hash=$2 AND status='active' AND expires_at > now()`,
        [d.propertyId, tokenHash],
      )
    ).rows[0];
    if (!qrRow) {
      throw new HttpError(403, "Invalid or expired QR room verification token");
    }
    qrVerified = true;
    resolvedReservationId = resolvedReservationId ?? qrRow.reservation_id;
  }

  // I-04: Validate and consume meal plan entitlement if attached.
  let mealPlanConsumed = false;
  if (d.mealPlanEntitlementId) {
    const ent = (
      await db.query<{
        id: string;
        total_allowance: number;
        consumed_count: number;
        status: string;
      }>(
        "SELECT id, total_allowance, consumed_count, status FROM meal_plan_entitlements WHERE id=$1 AND property_id=$2 FOR UPDATE",
        [d.mealPlanEntitlementId, d.propertyId],
      )
    ).rows[0];
    if (!ent) throw new HttpError(404, "Meal plan entitlement not found");
    if (ent.status !== "active" || ent.consumed_count >= ent.total_allowance) {
      throw new HttpError(
        409,
        "Meal plan entitlement allowance is exhausted or inactive",
      );
    }
    const nextConsumed = ent.consumed_count + 1;
    await db.query(
      "UPDATE meal_plan_entitlements SET consumed_count=$2, status=$3 WHERE id=$1",
      [
        ent.id,
        nextConsumed,
        nextConsumed >= ent.total_allowance ? "exhausted" : "active",
      ],
    );
    mealPlanConsumed = true;
  }

  let subtotalMinor = BigInt(0);
  let taxMinor = BigInt(0);
  let grossTotal = BigInt(0);
  const resolvedLines: Array<{
    menuItemId: string;
    name: string;
    station: string;
    quantity: number;
    unitPriceMinor: bigint;
    taxBps: number;
    taxMinor: bigint;
    lineTotalMinor: bigint;
    modifiers: string;
    isRetailTracked: boolean;
    stockOnHand: number;
  }> = [];

  for (const line of d.items) {
    const item = (
      await db.query<{
        id: string;
        name: string;
        station: string;
        price_minor: string;
        tax_bps: number;
        is_retail_tracked: boolean;
        stock_on_hand: number;
        is_available: boolean;
      }>(
        "SELECT id, name, station, price_minor::text, tax_bps, is_retail_tracked, stock_on_hand, is_available FROM pos_menu_items WHERE id=$1 AND outlet_id=$2 AND property_id=$3 FOR UPDATE",
        [line.menuItemId, d.outletId, d.propertyId],
      )
    ).rows[0];
    if (!item || !item.is_available) {
      throw new HttpError(404, "Menu item not found or unavailable");
    }
    if (item.is_retail_tracked && item.stock_on_hand < line.quantity) {
      throw new HttpError(
        409,
        `Insufficient retail stock for ${item.name} (available: ${item.stock_on_hand})`,
      );
    }
    const calc = calculatePosLineTotals({
      quantity: line.quantity,
      unitPriceMinor: BigInt(item.price_minor),
      taxBps: item.tax_bps,
      taxInclusive: outlet.tax_inclusive,
    });
    subtotalMinor += calc.subtotalMinor;
    taxMinor += calc.taxMinor;
    grossTotal += calc.lineTotalMinor;
    resolvedLines.push({
      menuItemId: item.id,
      name: item.name,
      station: item.station,
      quantity: line.quantity,
      unitPriceMinor: BigInt(item.price_minor),
      taxBps: item.tax_bps,
      taxMinor: calc.taxMinor,
      lineTotalMinor: calc.lineTotalMinor,
      modifiers: line.modifiers,
      isRetailTracked: item.is_retail_tracked,
      stockOnHand: item.stock_on_hand,
    });
  }

  const effectiveTotal = mealPlanConsumed
    ? BigInt(0)
    : grossTotal > d.discountMinor
      ? grossTotal - d.discountMinor
      : BigInt(0);
  const orderNumber = `${outlet.outlet_code}-${Date.now().toString(36).toUpperCase()}`;

  const order = (
    await db.query(
      `INSERT INTO pos_orders(
         property_id, outlet_id, order_number, order_kind, table_id,
         reservation_id, guest_id, room_number, qr_verified,
         meal_plan_entitlement_id, currency_code, subtotal_minor, tax_minor,
         discount_minor, total_minor, order_status, settlement_method, created_by
       ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
       RETURNING *`,
      [
        d.propertyId,
        d.outletId,
        orderNumber,
        d.orderKind,
        d.tableId ?? null,
        resolvedReservationId,
        d.guestId ?? null,
        d.roomNumber,
        qrVerified,
        d.mealPlanEntitlementId ?? null,
        outlet.currency_code,
        subtotalMinor.toString(),
        taxMinor.toString(),
        d.discountMinor.toString(),
        effectiveTotal.toString(),
        mealPlanConsumed ? "settled" : "in_kitchen",
        mealPlanConsumed ? "meal_plan" : "unsettled",
        actor.id,
      ],
    )
  ).rows[0];

  const byStation = new Map<
    string,
    Array<{ name: string; quantity: number; modifiers: string }>
  >();

  for (const rl of resolvedLines) {
    await db.query(
      `INSERT INTO pos_order_items(
         property_id, order_id, menu_item_id, item_name, station, quantity,
         unit_price_minor, tax_bps, tax_minor, line_total_minor, modifiers
       ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [
        d.propertyId,
        order.id,
        rl.menuItemId,
        rl.name,
        rl.station,
        rl.quantity,
        rl.unitPriceMinor.toString(),
        rl.taxBps,
        rl.taxMinor.toString(),
        rl.lineTotalMinor.toString(),
        rl.modifiers,
      ],
    );
    if (rl.isRetailTracked) {
      const nextStock = rl.stockOnHand - rl.quantity;
      await db.query("UPDATE pos_menu_items SET stock_on_hand=$2 WHERE id=$1", [
        rl.menuItemId,
        nextStock,
      ]);
      await db.query(
        `INSERT INTO pos_stock_movements(
           property_id, outlet_id, menu_item_id, order_id,
           movement_kind, quantity_delta, balance_after, notes, created_by
         ) VALUES($1,$2,$3,$4,'sale_deduction',$5,$6,$7,$8)`,
        [
          d.propertyId,
          d.outletId,
          rl.menuItemId,
          order.id,
          -rl.quantity,
          nextStock,
          `POS order ${orderNumber}`,
          actor.id,
        ],
      );
    }
    const arr = byStation.get(rl.station) ?? [];
    arr.push({ name: rl.name, quantity: rl.quantity, modifiers: rl.modifiers });
    byStation.set(rl.station, arr);
  }

  // Fire station-routed Kitchen Order Tickets (KOT).
  const kots = [];
  let idx = 1;
  for (const [station, stationItems] of byStation.entries()) {
    const kot = (
      await db.query(
        `INSERT INTO kitchen_order_tickets(
           property_id, outlet_id, order_id, ticket_number, station,
           items_snapshot, fired_by
         ) VALUES($1,$2,$3,$4,$5,$6::jsonb,$7)
         RETURNING *`,
        [
          d.propertyId,
          d.outletId,
          order.id,
          `KOT-${orderNumber}-${idx++}`,
          station,
          JSON.stringify(stationItems),
          actor.id,
        ],
      )
    ).rows[0];
    kots.push(kot);
  }

  await db.query(
    `INSERT INTO pos_audit_events(
       property_id, order_id, event_kind, amount_minor, currency_code, reason, metadata, created_by
     ) VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,$8)`,
    [
      d.propertyId,
      order.id,
      qrVerified
        ? "qr_order_verified"
        : mealPlanConsumed
          ? "meal_plan_redeemed"
          : "kot_fired",
      effectiveTotal.toString(),
      outlet.currency_code,
      `Order ${orderNumber} created with ${kots.length} KOT(s)`,
      JSON.stringify({ kotCount: kots.length, qrVerified, mealPlanConsumed }),
      actor.id,
    ],
  );
  await audit(db, actor.id, "s6.pos_order.create", "property", d.propertyId);
  return { order, kots };
}

export async function updateKotStatus(
  db: PoolClient,
  actor: Actor,
  rawInput: unknown,
) {
  const d = updateKotSchema.parse(rawInput);
  const kot = (
    await db.query(
      `UPDATE kitchen_order_tickets
       SET kot_status=$3,
           completed_at=CASE WHEN $3 IN ('served','cancelled') THEN now() ELSE completed_at END
       WHERE id=$1 AND property_id=$2
       RETURNING *`,
      [d.kotId, d.propertyId, d.kotStatus],
    )
  ).rows[0];
  if (!kot) throw new HttpError(404, "Kitchen order ticket not found");

  const order = (
    await db.query<{ currency_code: string }>(
      "SELECT currency_code FROM pos_orders WHERE id=$1",
      [kot.order_id],
    )
  ).rows[0];
  await db.query(
    `INSERT INTO pos_audit_events(
       property_id, order_id, event_kind, amount_minor, currency_code, reason, metadata, created_by
     ) VALUES($1,$2,'kot_status_changed',0,$3,$4,$5::jsonb,$6)`,
    [
      d.propertyId,
      kot.order_id,
      order?.currency_code ?? "USD",
      `KOT ${kot.ticket_number} -> ${d.kotStatus}`,
      JSON.stringify({ kotId: kot.id, status: d.kotStatus }),
      actor.id,
    ],
  );
  await audit(db, actor.id, "s6.kot.status_update", "property", d.propertyId);
  return kot;
}

export async function postPosOrderToRoomFolio(
  db: PoolClient,
  actor: Actor,
  rawInput: unknown,
) {
  const d = postRoomChargeSchema.parse(rawInput);
  const order = (
    await db.query<{
      id: string;
      order_number: string;
      total_minor: string;
      currency_code: string;
      order_status: string;
      folio_line_item_id: string | null;
    }>(
      "SELECT id, order_number, total_minor::text, currency_code, order_status, folio_line_item_id::text FROM pos_orders WHERE id=$1 AND property_id=$2 FOR UPDATE",
      [d.orderId, d.propertyId],
    )
  ).rows[0];
  if (!order) throw new HttpError(404, "POS order not found");
  if (order.order_status === "voided") {
    throw new HttpError(409, "Cannot post a voided POS order to folio");
  }
  if (order.folio_line_item_id) {
    throw new HttpError(409, "POS order is already posted to a guest folio");
  }
  if (BigInt(order.total_minor) <= BigInt(0)) {
    throw new HttpError(
      400,
      "Zero-value POS order does not require folio posting",
    );
  }

  const posted = await postFolioLineItem(db, actor, d.propertyId, {
    folioId: d.folioId,
    entryType: "fb_charge",
    direction: "debit",
    description: `POS Room Charge ${order.order_number}`,
    amountMinor: BigInt(order.total_minor),
    idempotencyKey: d.idempotencyKey,
    metadata: { posOrderId: order.id, orderNumber: order.order_number },
  });

  const updated = (
    await db.query(
      `UPDATE pos_orders
       SET order_status='settled',
           settlement_method='room_charge',
           folio_id=$3,
           folio_line_item_id=$4
       WHERE id=$1 AND property_id=$2
       RETURNING *`,
      [d.orderId, d.propertyId, d.folioId, String(posted.lineItem.id)],
    )
  ).rows[0];

  await db.query(
    `INSERT INTO pos_audit_events(
       property_id, order_id, event_kind, amount_minor, currency_code, reason, metadata, created_by
     ) VALUES($1,$2,'folio_posted',$3,$4,$5,$6::jsonb,$7)`,
    [
      d.propertyId,
      d.orderId,
      order.total_minor,
      order.currency_code,
      `Posted to folio ${d.folioId}`,
      JSON.stringify({
        folioId: d.folioId,
        lineItemId: String(posted.lineItem.id),
      }),
      actor.id,
    ],
  );
  await audit(
    db,
    actor.id,
    "s6.pos_order.folio_post",
    "property",
    d.propertyId,
  );
  return { order: updated, folioLineItem: posted.lineItem };
}

export async function reversePosOrderRoomCharge(
  db: PoolClient,
  actor: Actor,
  rawInput: unknown,
) {
  const d = reverseRoomChargeSchema.parse(rawInput);
  const order = (
    await db.query<{
      id: string;
      order_number: string;
      total_minor: string;
      currency_code: string;
      folio_line_item_id: string | null;
      reversal_line_item_id: string | null;
    }>(
      "SELECT id, order_number, total_minor::text, currency_code, folio_line_item_id::text, reversal_line_item_id::text FROM pos_orders WHERE id=$1 AND property_id=$2 FOR UPDATE",
      [d.orderId, d.propertyId],
    )
  ).rows[0];
  if (!order) throw new HttpError(404, "POS order not found");
  if (!order.folio_line_item_id) {
    throw new HttpError(409, "POS order has not been posted to a folio");
  }
  if (order.reversal_line_item_id) {
    throw new HttpError(409, "POS order room charge was already reversed");
  }

  const reversal = await reverseFolioLineItem(
    db,
    actor,
    d.propertyId,
    BigInt(order.folio_line_item_id),
    d.reason,
    d.idempotencyKey,
  );

  const updated = (
    await db.query(
      `UPDATE pos_orders
       SET order_status='voided',
           reversal_line_item_id=$3
       WHERE id=$1 AND property_id=$2
       RETURNING *`,
      [d.orderId, d.propertyId, String(reversal.lineItem.id)],
    )
  ).rows[0];

  await db.query(
    `INSERT INTO pos_audit_events(
       property_id, order_id, event_kind, amount_minor, currency_code, reason, metadata, created_by
     ) VALUES($1,$2,'folio_reversed',$3,$4,$5,$6::jsonb,$7)`,
    [
      d.propertyId,
      d.orderId,
      order.total_minor,
      order.currency_code,
      d.reason,
      JSON.stringify({ reversalLineItemId: String(reversal.lineItem.id) }),
      actor.id,
    ],
  );
  await audit(
    db,
    actor.id,
    "s6.pos_order.folio_reverse",
    "property",
    d.propertyId,
  );
  return { order: updated, reversalLineItem: reversal.lineItem };
}

export async function recordPosStockAdjustment(
  db: PoolClient,
  actor: Actor,
  rawInput: unknown,
) {
  const d = stockAdjustSchema.parse(rawInput);
  const item = (
    await db.query<{
      id: string;
      outlet_id: string;
      name: string;
      stock_on_hand: number;
    }>(
      "SELECT id, outlet_id, name, stock_on_hand FROM pos_menu_items WHERE id=$1 AND property_id=$2 FOR UPDATE",
      [d.menuItemId, d.propertyId],
    )
  ).rows[0];
  if (!item) throw new HttpError(404, "Menu/retail item not found");
  const nextBalance = item.stock_on_hand + d.quantityDelta;
  if (nextBalance < 0) {
    throw new HttpError(
      409,
      `Stock adjustment would result in negative stock for ${item.name}`,
    );
  }
  await db.query(
    "UPDATE pos_menu_items SET stock_on_hand=$2, is_retail_tracked=true WHERE id=$1",
    [item.id, nextBalance],
  );
  const movement = (
    await db.query(
      `INSERT INTO pos_stock_movements(
         property_id, outlet_id, menu_item_id, movement_kind,
         quantity_delta, balance_after, notes, created_by
       ) VALUES($1,$2,$3,$4,$5,$6,$7,$8)
       RETURNING *`,
      [
        d.propertyId,
        item.outlet_id,
        item.id,
        d.movementKind,
        d.quantityDelta,
        nextBalance,
        d.notes,
        actor.id,
      ],
    )
  ).rows[0];
  await audit(db, actor.id, "s6.pos_stock.adjust", "property", d.propertyId);
  return movement;
}

export async function getPosKitchenOverview(
  db: PoolClient,
  propertyId: string,
) {
  const outlets = (
    await db.query(
      "SELECT * FROM pos_outlets WHERE property_id=$1 ORDER BY outlet_code",
      [propertyId],
    )
  ).rows;
  const tables = (
    await db.query(
      "SELECT * FROM pos_tables WHERE property_id=$1 ORDER BY outlet_id, table_code LIMIT 100",
      [propertyId],
    )
  ).rows;
  const menuItems = (
    await db.query(
      "SELECT *, price_minor::text FROM pos_menu_items WHERE property_id=$1 ORDER BY category, name LIMIT 150",
      [propertyId],
    )
  ).rows;
  const entitlements = (
    await db.query(
      "SELECT *, to_char(valid_from,'YYYY-MM-DD') AS valid_from_iso, to_char(valid_to,'YYYY-MM-DD') AS valid_to_iso FROM meal_plan_entitlements WHERE property_id=$1 ORDER BY created_at DESC LIMIT 50",
      [propertyId],
    )
  ).rows;
  const orders = (
    await db.query(
      `SELECT o.*, out.name AS outlet_name,
              o.subtotal_minor::text, o.tax_minor::text, o.discount_minor::text, o.total_minor::text
       FROM pos_orders o
       JOIN pos_outlets out ON out.id = o.outlet_id
       WHERE o.property_id=$1
       ORDER BY o.created_at DESC LIMIT 60`,
      [propertyId],
    )
  ).rows;
  const kots = (
    await db.query(
      "SELECT * FROM kitchen_order_tickets WHERE property_id=$1 ORDER BY fired_at DESC LIMIT 60",
      [propertyId],
    )
  ).rows;
  const stockMovements = (
    await db.query(
      "SELECT * FROM pos_stock_movements WHERE property_id=$1 ORDER BY id DESC LIMIT 50",
      [propertyId],
    )
  ).rows;
  const auditEvents = (
    await db.query(
      "SELECT *, amount_minor::text FROM pos_audit_events WHERE property_id=$1 ORDER BY id DESC LIMIT 50",
      [propertyId],
    )
  ).rows;

  const outletSummary = computeOutletSalesSummary(
    orders.map((o) => ({
      outletId: String(o.outlet_id),
      outletName: String(o.outlet_name),
      currencyCode: String(o.currency_code),
      orderStatus: String(o.order_status),
      settlementMethod: String(o.settlement_method),
      totalMinor: BigInt(o.total_minor),
      taxMinor: BigInt(o.tax_minor),
    })),
  );

  return {
    outlets,
    tables,
    menuItems,
    entitlements,
    orders,
    kots,
    stockMovements,
    auditEvents,
    outletSummary,
  };
}
