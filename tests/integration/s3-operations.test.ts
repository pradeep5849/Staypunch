import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Pool, type PoolClient } from "pg";
import {
  createInventoryUnit,
  createRoomCategory,
} from "../../lib/s1b/property-model";
import {
  queryAvailabilitySnapshot,
  setCalendarCapacity,
} from "../../lib/s1b/inventory-ledger";
import { createRatePlan } from "../../lib/s1b/rate-service";
import { createGuestProfile } from "../../lib/s2/guest-crm";
import {
  checkInReservation,
  checkOutReservation,
  confirmHeldReservation,
  createReservation,
} from "../../lib/s2/reservation-service";
import {
  addStaffTaskComment,
  createGuestServiceRequest,
  createHousekeepingTask,
  createLinenMinibarItem,
  createMaintenanceAsset,
  createMaintenanceTicket,
  generateDuePreventiveTickets,
  issueGuestServiceToken,
  recordLinenMinibarMovement,
  submitGuestPortalRequest,
  sweepSlaEscalations,
  transitionUnitHousekeepingStatus,
  updateGuestServiceRequest,
  updateHousekeepingTask,
  updateMaintenanceTicket,
  verifyAndLoadGuestPortal,
} from "../../lib/s3/operations-service";
import type { Actor } from "../../lib/security";

const dbUrl = process.env.TEST_DATABASE_URL;

async function withActor<T>(
  pool: Pool,
  actorId: string | null,
  fn: (db: PoolClient) => Promise<T>,
): Promise<T> {
  const db = await pool.connect();
  try {
    await db.query("BEGIN");
    if (actorId) {
      await db.query("SELECT set_config('app.user_id',$1,true)", [actorId]);
    }
    const res = await fn(db);
    await db.query("COMMIT");
    return res;
  } catch (err) {
    await db.query("ROLLBACK");
    throw err;
  } finally {
    db.release();
  }
}

async function seedTenant(pool: Pool, tag: string) {
  const userId = randomUUID();
  const orgId = randomUUID();
  const propId = randomUUID();
  const user: Actor = {
    id: userId,
    email: `s3-ops-${tag}-${userId.slice(0, 8)}@example.test`,
    name: `Ops Owner ${tag}`,
    platform_role: "customer",
    status: "active",
    email_verified_at: new Date(),
  };
  await withActor(pool, null, async (db) => {
    await db.query(
      "INSERT INTO users(id,email,name,password_hash) VALUES($1,$2,$3,$4)",
      [user.id, user.email, user.name, `hash-${randomUUID()}`],
    );
    await db.query("SELECT set_config('app.user_id',$1,true)", [user.id]);
    await db.query(
      "INSERT INTO organizations(id,name,owner_id) VALUES($1,$2,$3)",
      [orgId, `Ops Org ${tag}`, user.id],
    );
    await db.query(
      `INSERT INTO properties(
         id,organization_id,name,type,status,timezone,currency_code,currency_minor_units,
         locale,country_code,current_business_date
       )
       VALUES($1,$2,$3,'resort','active','Asia/Kolkata','INR',2,'en-IN','IN','2027-04-01')`,
      [propId, orgId, `Ops Resort ${tag}`],
    );
    await db.query(
      "INSERT INTO memberships(property_id,user_id,role) VALUES($1,$2,'owner')",
      [propId, user.id],
    );
  });

  const setup = await withActor(pool, user.id, async (db) => {
    const rt = await createRoomCategory(db, user, "owner", propId, {
      name: `Deluxe ${tag}`,
      categoryKind: "room",
      inventoryMode: "physical",
      capacity: 2,
      units: 2,
      baseOccupancy: 2,
      maxAdults: 2,
    });
    const u1 = await createInventoryUnit(db, user, propId, {
      roomTypeId: rt.id,
      unitCode: `R101-${tag.slice(0, 3).toUpperCase()}`,
      name: "Room 101",
      unitKind: "room",
    });
    const u2 = await createInventoryUnit(db, user, propId, {
      roomTypeId: rt.id,
      unitCode: `R102-${tag.slice(0, 3).toUpperCase()}`,
      name: "Room 102",
      unitKind: "room",
    });
    await setCalendarCapacity(db, user, propId, {
      roomTypeId: rt.id,
      startDate: "2027-04-01",
      endDate: "2027-04-15",
      totalCapacity: 2,
    });
    const rp = await createRatePlan(db, user, propId, {
      code: `BAR-${tag.slice(0, 3).toUpperCase()}`,
      name: "Best Available Rate",
      roomTypeId: rt.id,
      pricingMode: "tax_exclusive",
      baseRateMinor: 500000,
      baseOccupancy: 2,
      currencyCode: "INR",
    });
    return {
      roomTypeId: rt.id,
      unit1Id: u1.id,
      unit2Id: u2.id,
      ratePlanId: rp.id,
    };
  });

  return { user, orgId, propId, ...setup };
}

test(
  "Stage S3-1: housekeeping transitions, maintenance downtime sellability propagation, linen/minibar folio posting, scoped QR isolation, and RLS",
  { skip: !dbUrl },
  async () => {
    const pool = new Pool({ connectionString: dbUrl });
    try {
      const tenantA = await seedTenant(pool, "alpha");
      const tenantB = await seedTenant(pool, "beta");

      // 1. Housekeeping task offline idempotency, checklist gating, transitions & append-only state history (H-01, H-02, H-07).
      const hkResult = await withActor(pool, tenantA.user.id, async (db) => {
        await transitionUnitHousekeepingStatus(
          db,
          tenantA.user,
          tenantA.propId,
          {
            unitId: tenantA.unit1Id,
            toStatus: "dirty",
            reason: "Guest departed",
          },
        );

        await assert.rejects(
          () =>
            transitionUnitHousekeepingStatus(db, tenantA.user, tenantA.propId, {
              unitId: tenantA.unit1Id,
              toStatus: "inspected",
              reason: "Attempt skip clean",
            }),
          /Invalid room housekeeping transition/,
        );

        const opId = `offline-hk-${randomUUID()}`;
        const first = await createHousekeepingTask(
          db,
          tenantA.user,
          tenantA.propId,
          {
            unitId: tenantA.unit1Id,
            taskType: "checkout_clean",
            shiftLabel: "morning",
            priority: "high",
            checklist: [
              { item: "Replace bedsheets", done: false },
              { item: "Sanitize bathroom", done: false },
            ],
            clientOperationId: opId,
          },
        );
        const replay = await createHousekeepingTask(
          db,
          tenantA.user,
          tenantA.propId,
          {
            unitId: tenantA.unit1Id,
            taskType: "checkout_clean",
            shiftLabel: "morning",
            priority: "high",
            clientOperationId: opId,
          },
        );
        assert.equal(first.idempotentReplay, false);
        assert.equal(replay.idempotentReplay, true);
        assert.equal(replay.task.id, first.task.id);

        // Cannot inspect with incomplete checklist.
        await assert.rejects(
          () =>
            updateHousekeepingTask(db, tenantA.user, tenantA.propId, {
              taskId: first.task.id,
              status: "inspected",
            }),
          /checklist items completed/,
        );

        // Complete task with photo evidence -> unit becomes clean.
        const completed = await updateHousekeepingTask(
          db,
          tenantA.user,
          tenantA.propId,
          {
            taskId: first.task.id,
            status: "completed",
            checklist: [
              { item: "Replace bedsheets", done: true },
              { item: "Sanitize bathroom", done: true },
            ],
            appendPhoto: {
              url: "https://cdn.example.test/hk-clean-101.jpg",
              caption: "Bed & bath ready",
            },
          },
        );
        assert.equal(completed.roomTransition?.toStatus, "clean");

        // Supervisor inspects -> unit becomes inspected.
        const inspected = await updateHousekeepingTask(
          db,
          tenantA.user,
          tenantA.propId,
          {
            taskId: first.task.id,
            status: "inspected",
            inspectionNotes: "Spotless",
          },
        );
        assert.equal(inspected.roomTransition?.toStatus, "inspected");

        const historyRows = (
          await db.query(
            "SELECT from_status, to_status FROM housekeeping_state_history WHERE property_id=$1 AND unit_id=$2 ORDER BY id ASC",
            [tenantA.propId, tenantA.unit1Id],
          )
        ).rows;
        assert.equal(historyRows.length, 3);
        assert.equal(historyRows[2].to_status, "inspected");
        return first.task.id;
      });

      // Verify append-only immutability on housekeeping_state_history.
      await assert.rejects(() =>
        withActor(pool, tenantA.user.id, (db) =>
          db.query(
            "DELETE FROM housekeeping_state_history WHERE property_id=$1",
            [tenantA.propId],
          ),
        ),
      );

      // 2. Maintenance assets, preventive schedule generation & downtime sellability propagation (H-04).
      await withActor(pool, tenantA.user.id, async (db) => {
        const asset = await createMaintenanceAsset(
          db,
          tenantA.user,
          tenantA.propId,
          {
            unitId: tenantA.unit1Id,
            assetCode: "HVAC-101",
            name: "Split AC 1.5T Room 101",
            category: "hvac",
            preventiveIntervalDays: 90,
            nextServiceDueOn: "2027-04-01",
          },
        );

        const pmRun1 = await generateDuePreventiveTickets(
          db,
          tenantA.user,
          tenantA.propId,
          new Date("2027-04-01T08:00:00Z"),
        );
        assert.equal(pmRun1.createdCount, 1);
        const pmRun2 = await generateDuePreventiveTickets(
          db,
          tenantA.user,
          tenantA.propId,
          new Date("2027-04-01T09:00:00Z"),
        );
        assert.equal(pmRun2.createdCount, 0);

        // Before downtime block, sellable inventory on 2027-04-10 is 2.
        const beforeSnap = await queryAvailabilitySnapshot(
          db,
          tenantA.propId,
          tenantA.roomTypeId,
          "2027-04-10",
          "2027-04-11",
        );
        assert.equal(beforeSnap.days[0].sellableAvailable, 2);

        // Open downtime maintenance ticket blocking sellability on Room 101.
        const createdTicket = await createMaintenanceTicket(
          db,
          tenantA.user,
          tenantA.propId,
          {
            assetId: asset.id,
            unitId: tenantA.unit1Id,
            ticketType: "reactive",
            priority: "critical",
            title: "Compressor leak in Room 101",
            blocksSellability: true,
            downtimeStartDate: "2027-04-10",
            downtimeEndDate: "2027-04-11",
            clientOperationId: `mt-op-${randomUUID()}`,
          },
          new Date("2027-04-01T10:00:00Z"),
        );
        assert.ok(createdTicket.inventoryBlockId);

        const duringSnap = await queryAvailabilitySnapshot(
          db,
          tenantA.propId,
          tenantA.roomTypeId,
          "2027-04-10",
          "2027-04-11",
        );
        assert.equal(duringSnap.days[0].sellableAvailable, 1);

        const unitStatusDuring = (
          await db.query<{ housekeeping_status: string }>(
            "SELECT housekeeping_status FROM inventory_units WHERE id=$1",
            [tenantA.unit1Id],
          )
        ).rows[0].housekeeping_status;
        assert.equal(unitStatusDuring, "out_of_service");

        // Trigger SLA escalation sweep 2 hours later (critical SLA is 30m -> overdue 90m -> level 2).
        const sweep = await sweepSlaEscalations(
          db,
          tenantA.user,
          tenantA.propId,
          new Date("2027-04-01T12:00:00Z"),
        );
        assert.equal(sweep.escalatedMaintenance, 1);

        // Resolve ticket -> releases S1B inventory block, restores sellable=2, sets unit dirty for cleaning.
        const resolved = await updateMaintenanceTicket(
          db,
          tenantA.user,
          tenantA.propId,
          {
            ticketId: createdTicket.ticket.id,
            status: "resolved",
            resolutionNotes: "Compressor replaced and pressure tested",
          },
          new Date("2027-04-01T13:00:00Z"),
        );
        assert.ok(resolved.releasedBlock);

        const afterSnap = await queryAvailabilitySnapshot(
          db,
          tenantA.propId,
          tenantA.roomTypeId,
          "2027-04-10",
          "2027-04-11",
        );
        assert.equal(afterSnap.days[0].sellableAvailable, 2);

        const unitStatusAfter = (
          await db.query<{ housekeeping_status: string }>(
            "SELECT housekeeping_status FROM inventory_units WHERE id=$1",
            [tenantA.unit1Id],
          )
        ).rows[0].housekeeping_status;
        assert.equal(unitStatusAfter, "dirty");

        // Re-clean & inspect unit1 so check-in below succeeds cleanly.
        await transitionUnitHousekeepingStatus(
          db,
          tenantA.user,
          tenantA.propId,
          {
            unitId: tenantA.unit1Id,
            toStatus: "clean",
            reason: "Cleaned after maintenance",
          },
        );
        await transitionUnitHousekeepingStatus(
          db,
          tenantA.user,
          tenantA.propId,
          {
            unitId: tenantA.unit1Id,
            toStatus: "inspected",
            reason: "Inspected after maintenance",
          },
        );
      });

      // 3. Check in two guests into Room 101 and Room 102, test minibar folio posting (H-05) and scoped QR isolation (H-03, H-06).
      const stayCtx = await withActor(pool, tenantA.user.id, async (db) => {
        const g1 = await createGuestProfile(db, tenantA.user, tenantA.propId, {
          firstName: "Aarav",
          lastName: "Mehta",
          email: `aarav-${randomUUID().slice(0, 6)}@example.test`,
        });
        const g2 = await createGuestProfile(db, tenantA.user, tenantA.propId, {
          firstName: "Meera",
          lastName: "Nair",
          email: `meera-${randomUUID().slice(0, 6)}@example.test`,
        });

        const r1 = await createReservation(
          db,
          tenantA.user,
          tenantA.propId,
          {
            primaryGuestId: g1.id,
            bookingSource: "walk_in",
            idempotencyKey: `res1-${randomUUID()}`,
            confirmImmediately: false,
            rooms: [
              {
                roomTypeId: tenantA.roomTypeId,
                ratePlanId: tenantA.ratePlanId,
                checkInDate: "2027-04-01",
                checkOutDate: "2027-04-04",
                adults: 2,
              },
            ],
          },
          new Date("2027-04-01T09:00:00Z"),
        );
        await confirmHeldReservation(
          db,
          tenantA.user,
          tenantA.propId,
          r1.reservation.id,
        );
        await checkInReservation(db, tenantA.user, tenantA.propId, {
          reservationId: r1.reservation.id,
          unitAssignments: [
            { reservationRoomId: r1.rooms[0].id, unitId: tenantA.unit1Id },
          ],
        });

        const r2 = await createReservation(
          db,
          tenantA.user,
          tenantA.propId,
          {
            primaryGuestId: g2.id,
            bookingSource: "direct_web",
            idempotencyKey: `res2-${randomUUID()}`,
            confirmImmediately: false,
            rooms: [
              {
                roomTypeId: tenantA.roomTypeId,
                ratePlanId: tenantA.ratePlanId,
                checkInDate: "2027-04-01",
                checkOutDate: "2027-04-04",
                adults: 2,
              },
            ],
          },
          new Date("2027-04-01T09:05:00Z"),
        );
        await confirmHeldReservation(
          db,
          tenantA.user,
          tenantA.propId,
          r2.reservation.id,
        );
        await checkInReservation(db, tenantA.user, tenantA.propId, {
          reservationId: r2.reservation.id,
          unitAssignments: [
            { reservationRoomId: r2.rooms[0].id, unitId: tenantA.unit2Id },
          ],
        });

        // Linen laundry cycle + minibar consumption posted to Guest 1 folio.
        const towel = await createLinenMinibarItem(
          db,
          tenantA.user,
          tenantA.propId,
          {
            sku: "LIN-TOWEL",
            name: "Bath Towel 600GSM",
            itemKind: "linen",
            parLevel: 50,
            onHandQty: 30,
          },
        );
        await recordLinenMinibarMovement(db, tenantA.user, tenantA.propId, {
          itemId: towel.id,
          movementType: "laundry_send",
          quantity: 10,
          idempotencyKey: `laundry-send-${randomUUID()}`,
        });
        const afterReturn = await recordLinenMinibarMovement(
          db,
          tenantA.user,
          tenantA.propId,
          {
            itemId: towel.id,
            movementType: "laundry_return",
            quantity: 6,
            idempotencyKey: `laundry-ret-${randomUUID()}`,
          },
        );
        assert.equal(afterReturn.item.on_hand_qty, 26);
        assert.equal(afterReturn.item.in_laundry_qty, 4);

        const soda = await createLinenMinibarItem(
          db,
          tenantA.user,
          tenantA.propId,
          {
            sku: "MB-SODA",
            name: "Artisanal Ginger Ale",
            itemKind: "minibar",
            onHandQty: 12,
            unitPriceMinor: BigInt(25000), // INR 250.00
          },
        );
        const mbKey = `mb-consume-${randomUUID()}`;
        const mb1 = await recordLinenMinibarMovement(
          db,
          tenantA.user,
          tenantA.propId,
          {
            itemId: soda.id,
            unitId: tenantA.unit1Id,
            reservationId: r1.reservation.id,
            movementType: "minibar_consume",
            quantity: 2,
            postToFolio: true,
            idempotencyKey: mbKey,
          },
        );
        const mbReplay = await recordLinenMinibarMovement(
          db,
          tenantA.user,
          tenantA.propId,
          {
            itemId: soda.id,
            unitId: tenantA.unit1Id,
            reservationId: r1.reservation.id,
            movementType: "minibar_consume",
            quantity: 2,
            postToFolio: true,
            idempotencyKey: mbKey,
          },
        );
        assert.equal(mb1.item.on_hand_qty, 10);
        assert.ok(mb1.movement.folio_line_item_id);
        assert.equal(mbReplay.idempotentReplay, true);

        const folioCharge = (
          await db.query<{ amount_minor: string }>(
            "SELECT amount_minor::text FROM folio_line_items WHERE id=$1",
            [mb1.movement.folio_line_item_id],
          )
        ).rows[0];
        assert.equal(folioCharge.amount_minor, "50000"); // 2 * 250.00

        // Issue scoped QR tokens for Room 101 and Room 102.
        const qr1 = await issueGuestServiceToken(
          db,
          tenantA.user,
          tenantA.propId,
          {
            reservationId: r1.reservation.id,
            unitId: tenantA.unit1Id,
            ttlHours: 48,
          },
        );
        const qr2 = await issueGuestServiceToken(
          db,
          tenantA.user,
          tenantA.propId,
          {
            reservationId: r2.reservation.id,
            unitId: tenantA.unit2Id,
            ttlHours: 48,
          },
        );

        // Add append-only staff task chat comment on housekeeping task (H-06).
        const comment = await addStaffTaskComment(
          db,
          tenantA.user,
          tenantA.propId,
          {
            entityType: "housekeeping_task",
            entityId: hkResult,
            body: "Extra feather pillows stocked for Room 101 VIP arrival.",
          },
        );
        assert.ok(comment.id);

        return {
          res1Id: r1.reservation.id,
          res2Id: r2.reservation.id,
          token1: qr1.rawToken,
          token2: qr2.rawToken,
        };
      });

      // Guest 1 submits QR request anonymously (actor=null) via scoped stay_private helper with offline idempotency.
      const qrReqId = await withActor(pool, null, async (db) => {
        const opKey = `qr-op-${randomUUID()}`;
        const created = await submitGuestPortalRequest(db, stayCtx.token1, {
          category: "amenities",
          priority: "high",
          title: "Need 2 extra pillows",
          details: "Hypoallergenic please",
          clientOperationId: opKey,
        });
        const replay = await submitGuestPortalRequest(db, stayCtx.token1, {
          category: "amenities",
          priority: "high",
          title: "Need 2 extra pillows",
          clientOperationId: opKey,
        });
        assert.equal(replay.id, created.id);
        return created.id;
      });

      // Staff adds a strictly internal note + a guest-visible reply on Guest 1's request, and creates a request for Guest 2.
      await withActor(pool, tenantA.user.id, async (db) => {
        await updateGuestServiceRequest(db, tenantA.user, tenantA.propId, {
          requestId: qrReqId,
          status: "in_progress",
          internalComment: "SECRET_STAFF_NOTE_DO_NOT_SHOW_GUEST",
          guestReply: "On the way to Room 101 within 10 minutes!",
        });
        await createGuestServiceRequest(db, tenantA.user, tenantA.propId, {
          reservationId: stayCtx.res2Id,
          unitId: tenantA.unit2Id,
          category: "wake_up",
          priority: "normal",
          title: "Wake-up call 06:00",
        });
      });

      // Verify zero cross-room exposure AND zero internal_comments leakage on QR portal reads!
      await withActor(pool, null, async (db) => {
        const portal1 = await verifyAndLoadGuestPortal(db, stayCtx.token1);
        assert.ok(portal1);
        assert.equal(portal1.context.guest_first_name, "Aarav");
        assert.equal(portal1.requests.length, 1);
        assert.equal(portal1.requests[0].title, "Need 2 extra pillows");
        assert.equal("internal_comments" in portal1.requests[0], false);
        assert.ok(
          !JSON.stringify(portal1).includes(
            "SECRET_STAFF_NOTE_DO_NOT_SHOW_GUEST",
          ),
        );
        assert.ok(!JSON.stringify(portal1).includes("Wake-up call 06:00"));

        const portal2 = await verifyAndLoadGuestPortal(db, stayCtx.token2);
        assert.ok(portal2);
        assert.equal(portal2.context.guest_first_name, "Meera");
        assert.equal(portal2.requests.length, 1);
        assert.equal(portal2.requests[0].title, "Wake-up call 06:00");
        assert.ok(!JSON.stringify(portal2).includes("Need 2 extra pillows"));
      });

      // Checking out Guest 1 immediately invalidates QR token 1.
      await withActor(pool, tenantA.user.id, async (db) => {
        await checkOutReservation(db, tenantA.user, tenantA.propId, {
          reservationId: stayCtx.res1Id,
        });
      });
      await withActor(pool, null, async (db) => {
        const portal1AfterCheckout = await verifyAndLoadGuestPortal(
          db,
          stayCtx.token1,
        );
        assert.equal(portal1AfterCheckout, null);
        await assert.rejects(
          () =>
            submitGuestPortalRequest(db, stayCtx.token1, {
              category: "amenities",
              priority: "low",
              title: "Post-checkout attempt",
            }),
          /invalid or expired/i,
        );
      });

      // 4. Verify append-only immutability on linen_minibar_movements & staff_task_comments, plus strict cross-tenant RLS denial.
      await assert.rejects(() =>
        withActor(pool, tenantA.user.id, (db) =>
          db.query("DELETE FROM linen_minibar_movements WHERE property_id=$1", [
            tenantA.propId,
          ]),
        ),
      );
      await assert.rejects(() =>
        withActor(pool, tenantA.user.id, (db) =>
          db.query("DELETE FROM staff_task_comments WHERE property_id=$1", [
            tenantA.propId,
          ]),
        ),
      );

      await withActor(pool, tenantB.user.id, async (db) => {
        const leakedTasks = (
          await db.query(
            "SELECT id FROM housekeeping_tasks WHERE property_id=$1",
            [tenantA.propId],
          )
        ).rows;
        const leakedTickets = (
          await db.query(
            "SELECT id FROM maintenance_tickets WHERE property_id=$1",
            [tenantA.propId],
          )
        ).rows;
        const leakedRequests = (
          await db.query(
            "SELECT id FROM guest_service_requests WHERE property_id=$1",
            [tenantA.propId],
          )
        ).rows;
        assert.equal(leakedTasks.length, 0);
        assert.equal(leakedTickets.length, 0);
        assert.equal(leakedRequests.length, 0);
      });
    } finally {
      await pool.end();
    }
  },
);
