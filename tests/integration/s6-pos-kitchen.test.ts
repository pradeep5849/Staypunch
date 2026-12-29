import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { databaseConfig } from "../../lib/database-config";
import { transaction } from "../../lib/db";
import type { Actor } from "../../lib/security";
import { issueGuestServiceToken } from "../../lib/s3/operations-service";
import {
  createPosOrderAndFireKot,
  getPosKitchenOverview,
  postPosOrderToRoomFolio,
  recordPosStockAdjustment,
  reversePosOrderRoomCharge,
  updateKotStatus,
  upsertMealPlanEntitlement,
  upsertPosMenuItem,
  upsertPosOutlet,
  upsertPosTable,
} from "../../lib/s6/pos-kitchen-service";

const ownerPool = new Pool(databaseConfig("migration"));

test.after(async () => {
  await ownerPool.end();
});

async function seedTenant(label: string) {
  const suffix = randomUUID();
  const email = `s61-${label}-${suffix}@example.test`.toLowerCase();
  const client = await ownerPool.connect();
  try {
    const userId = (
      await client.query<{ id: string }>(
        "INSERT INTO users(email,name,password_hash,platform_role,email_verified_at) VALUES($1,$2,'hash','customer',now()) RETURNING id",
        [email, `S61 ${label}`],
      )
    ).rows[0].id;
    const orgId = (
      await client.query<{ id: string }>(
        "INSERT INTO organizations(name,owner_id) VALUES($1,$2) RETURNING id",
        [`S61 Org ${label} ${suffix}`, userId],
      )
    ).rows[0].id;
    const propId = (
      await client.query<{ id: string }>(
        "INSERT INTO properties(organization_id,name,type,email,city,country_code,currency_code,timezone,status) VALUES($1,$2,'resort',$3,'Kochi','IN','INR','Asia/Kolkata','active') RETURNING id",
        [orgId, `S61 Resort ${label}`, email],
      )
    ).rows[0].id;
    await client.query(
      "INSERT INTO memberships(user_id,property_id,role) VALUES($1,$2,'owner')",
      [userId, propId],
    );
    const guestId = (
      await client.query<{ id: string }>(
        "INSERT INTO guests(organization_id,first_name,last_name,full_name,email) VALUES($1,'Dev','Menon','Dev Menon',$2) RETURNING id",
        [orgId, `guest-${suffix}@example.test`],
      )
    ).rows[0].id;
    const roomTypeId = (
      await client.query<{ id: string }>(
        "INSERT INTO room_types(property_id,name,capacity,units) VALUES($1,'Malabar Villa',2,4) RETURNING id",
        [propId],
      )
    ).rows[0].id;
    const unitId = (
      await client.query<{ id: string }>(
        "INSERT INTO inventory_units(property_id,room_type_id,unit_code,name) VALUES($1,$2,'204','Villa 204') RETURNING id",
        [propId, roomTypeId],
      )
    ).rows[0].id;
    const resId = (
      await client.query<{ id: string }>(
        `INSERT INTO reservations(
           organization_id,property_id,confirmation_code,primary_guest_id,booking_source,source_channel,
           status,check_in_date,check_out_date,currency_code,idempotency_key,business_date_created
         ) VALUES($1,$2,$3,$4,'direct_web','direct','in_house','2026-08-01','2026-08-04','INR',$5,'2026-08-01') RETURNING id`,
        [
          orgId,
          propId,
          `S61-${suffix.slice(0, 8).toUpperCase()}`,
          guestId,
          `idem-${suffix}`,
        ],
      )
    ).rows[0].id;
    await client.query(
      `INSERT INTO reservation_rooms(
         property_id,reservation_id,room_type_id,assigned_unit_id,
         check_in_date,check_out_date,adults,status
       ) VALUES($1,$2,$3,$4,'2026-08-01','2026-08-04',2,'checked_in')`,
      [propId, resId, roomTypeId, unitId],
    );
    const folioId = (
      await client.query<{ id: string }>(
        `INSERT INTO folios(organization_id,property_id,reservation_id,folio_number,currency_code,settlement_currency_code,status)
         VALUES($1,$2,$3,$4,'INR','INR','open') RETURNING id`,
        [orgId, propId, resId, `FOL-${suffix.slice(0, 8).toUpperCase()}`],
      )
    ).rows[0].id;
    const actor: Actor = {
      id: userId,
      name: `S61 ${label}`,
      email,
      platform_role: "customer",
      status: "active",
      email_verified_at: new Date(),
    };
    return { userId, orgId, propId, guestId, unitId, resId, folioId, actor };
  } finally {
    client.release();
  }
}

test("Stage S6-1: F&B POS, KOT routing, room-charge folio posting & reversal, QR room verification, meal-plan cap, retail stock immutability, and strict RLS", async () => {
  const tA = await seedTenant("alpha");
  const tB = await seedTenant("beta");

  const ids = await transaction(tA.userId, async (db) => {
    const outlet = await upsertPosOutlet(db, tA.actor, {
      propertyId: tA.propId,
      outletCode: "MAIN-REST",
      name: "Malabar Kitchen & Boutique",
      outletKind: "restaurant",
      currencyCode: "INR",
      taxInclusive: false,
      defaultTaxBps: 500,
    });
    const table = await upsertPosTable(db, tA.actor, {
      propertyId: tA.propId,
      outletId: outlet.id,
      tableCode: "T04",
      zone: "Veranda",
      seatCapacity: 4,
    });
    const dish = await upsertPosMenuItem(db, tA.actor, {
      propertyId: tA.propId,
      outletId: outlet.id,
      sku: "APPAM-STEW",
      name: "Kerala Appam & Stew",
      category: "Mains",
      station: "kitchen",
      currencyCode: "INR",
      priceMinor: 65000,
      taxBps: 500,
    });
    const retailTea = await upsertPosMenuItem(db, tA.actor, {
      propertyId: tA.propId,
      outletId: outlet.id,
      sku: "MUNNAR-TEA",
      name: "Munnar Estate Tea Tin",
      category: "Retail",
      station: "retail",
      currencyCode: "INR",
      priceMinor: 40000,
      taxBps: 1200,
      isRetailTracked: true,
      stockOnHand: 5,
      reorderLevel: 2,
    });

    // 1. Create dine-in + retail order -> fires 2 station KOTs & deducts retail stock!
    const created = await createPosOrderAndFireKot(db, tA.actor, {
      propertyId: tA.propId,
      outletId: outlet.id,
      orderKind: "dine_in",
      tableId: table.id,
      reservationId: tA.resId,
      guestId: tA.guestId,
      items: [
        { menuItemId: dish.id, quantity: 2, modifiers: "Less spice" },
        { menuItemId: retailTea.id, quantity: 2 },
      ],
    });
    assert.equal(created.kots.length, 2);
    const kotDone = await updateKotStatus(db, tA.actor, {
      propertyId: tA.propId,
      kotId: created.kots[0].id,
      kotStatus: "served",
    });
    assert.equal(kotDone.kot_status, "served");

    // 2. Post room charge to guest folio (I-02) and then reverse it cleanly!
    const posted = await postPosOrderToRoomFolio(db, tA.actor, {
      propertyId: tA.propId,
      orderId: created.order.id,
      folioId: tA.folioId,
      idempotencyKey: `pos-folio-${created.order.id}`,
    });
    assert.equal(posted.order.settlement_method, "room_charge");
    assert.equal(posted.folioLineItem.entry_type, "fb_charge");

    const reversed = await reversePosOrderRoomCharge(db, tA.actor, {
      propertyId: tA.propId,
      orderId: created.order.id,
      reason: "Guest billing adjustment",
      idempotencyKey: `pos-rev-${created.order.id}`,
    });
    assert.equal(reversed.order.order_status, "voided");
    assert.ok(reversed.reversalLineItem.id);

    // 3. QR in-room ordering requires valid room token (I-03).
    await assert.rejects(
      () =>
        createPosOrderAndFireKot(db, tA.actor, {
          propertyId: tA.propId,
          outletId: outlet.id,
          orderKind: "room_service_qr",
          qrToken: "invalid-token-123",
          items: [{ menuItemId: dish.id, quantity: 1 }],
        }),
      /Invalid or expired QR/,
    );
    const issuedQr = await issueGuestServiceToken(db, tA.actor, tA.propId, {
      reservationId: tA.resId,
      unitId: tA.unitId,
      ttlHours: 24,
    });
    const qrOrder = await createPosOrderAndFireKot(db, tA.actor, {
      propertyId: tA.propId,
      outletId: outlet.id,
      orderKind: "room_service_qr",
      qrToken: issuedQr.rawToken,
      roomNumber: "204",
      items: [{ menuItemId: dish.id, quantity: 1 }],
    });
    assert.equal(qrOrder.order.qr_verified, true);

    // 4. Meal plan entitlement consumption & exhaustion enforcement (I-04).
    const ent = await upsertMealPlanEntitlement(db, tA.actor, {
      propertyId: tA.propId,
      reservationId: tA.resId,
      planCode: "CP",
      includedMeals: ["breakfast"],
      totalAllowance: 1,
      validFrom: "2026-08-01",
      validTo: "2026-08-04",
    });
    const mpOrder = await createPosOrderAndFireKot(db, tA.actor, {
      propertyId: tA.propId,
      outletId: outlet.id,
      orderKind: "buffet_entitlement",
      reservationId: tA.resId,
      mealPlanEntitlementId: ent.id,
      items: [{ menuItemId: dish.id, quantity: 1 }],
    });
    assert.equal(mpOrder.order.settlement_method, "meal_plan");
    assert.equal(mpOrder.order.total_minor, "0");
    await assert.rejects(
      () =>
        createPosOrderAndFireKot(db, tA.actor, {
          propertyId: tA.propId,
          outletId: outlet.id,
          orderKind: "buffet_entitlement",
          reservationId: tA.resId,
          mealPlanEntitlementId: ent.id,
          items: [{ menuItemId: dish.id, quantity: 1 }],
        }),
      /exhausted/,
    );

    // 5. Retail stock adjustment & negative stock prevention (I-09).
    const restock = await recordPosStockAdjustment(db, tA.actor, {
      propertyId: tA.propId,
      menuItemId: retailTea.id,
      movementKind: "receive",
      quantityDelta: 10,
      notes: "Vendor delivery",
    });
    assert.equal(restock.balance_after, 13);
    await assert.rejects(
      () =>
        recordPosStockAdjustment(db, tA.actor, {
          propertyId: tA.propId,
          menuItemId: retailTea.id,
          movementKind: "waste",
          quantityDelta: -50,
        }),
      /negative stock/,
    );

    const overview = await getPosKitchenOverview(db, tA.propId);
    assert.equal(overview.outlets.length, 1);
    assert.equal(overview.orders.length, 3);
    assert.ok(overview.stockMovements.length >= 2);
    assert.ok(overview.auditEvents.length >= 4);
    return {
      stockMovementId: restock.id,
      auditEventId: overview.auditEvents[0].id,
    };
  });

  // 6. Append-only immutability on pos_stock_movements & pos_audit_events (even as owner!).
  await assert.rejects(
    () =>
      ownerPool.query("DELETE FROM pos_stock_movements WHERE id=$1", [
        ids.stockMovementId,
      ]),
    /append-only immutable ledger/,
  );
  await assert.rejects(
    () =>
      ownerPool.query(
        "UPDATE pos_audit_events SET reason='tampered' WHERE id=$1",
        [ids.auditEventId],
      ),
    /append-only immutable ledger/,
  );

  // 7. Strict RLS tenant isolation: Tenant B sees ZERO records from Tenant A.
  await transaction(tB.userId, async (db) => {
    const cross = await getPosKitchenOverview(db, tA.propId);
    assert.equal(cross.outlets.length, 0);
    assert.equal(cross.orders.length, 0);
    assert.equal(cross.kots.length, 0);
    assert.equal(cross.stockMovements.length, 0);
    assert.equal(cross.auditEvents.length, 0);
  });
});
