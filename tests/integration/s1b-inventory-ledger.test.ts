import { ownerOverview } from "../../lib/owner-overview";
import { createGuestProfile } from "../../lib/s2/guest-crm";
import {
  createReservation,
  cancelReservation,
} from "../../lib/s2/reservation-service";
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Pool, type PoolClient } from "pg";
import {
  createInventoryUnit,
  createRoomCategory,
  linkInventoryUnits,
  updatePropertyGlobalProfile,
} from "../../lib/s1b/property-model";
import {
  authorizeOverbooking,
  commitAvailabilityHold,
  createAvailabilityHold,
  createInventoryAllotment,
  createInventoryBlock,
  expireStaleHolds,
  queryAvailabilitySnapshot,
  releaseAvailabilityHold,
  releaseDueAllotments,
  releaseInventoryBlock,
  setCalendarCapacity,
} from "../../lib/s1b/inventory-ledger";
import type { Actor } from "../../lib/security";

const owner = new Pool({
  connectionString: process.env.TEST_DATABASE_OWNER_URL,
});
const app = new Pool({
  connectionString: process.env.TEST_DATABASE_URL,
  max: 20,
});

after(async () => {
  await owner.end();
  await app.end();
});

function makeActor(id: string, email: string): Actor {
  return {
    id,
    name: "Ledger Test User",
    email,
    platform_role: "customer",
    status: "active",
    email_verified_at: new Date(),
  };
}

async function withActorTx<T>(
  actorId: string,
  fn: (db: PoolClient) => Promise<T>,
): Promise<T> {
  const db = await app.connect();
  try {
    await db.query("BEGIN");
    await db.query("SELECT set_config('app.user_id',$1,true)", [actorId]);
    const result = await fn(db);
    await db.query("COMMIT");
    return result;
  } catch (e) {
    await db.query("ROLLBACK");
    throw e;
  } finally {
    db.release();
  }
}

async function seedTenant(timezone = "America/New_York", currencyCode = "USD") {
  const suffix = randomUUID();
  const [ownerId, managerId, rivalId, orgId, rivalOrgId, propId, rivalPropId] =
    Array.from({ length: 7 }, () => randomUUID());

  await owner.query(
    "INSERT INTO users(id,email,name,password_hash,email_verified_at) VALUES($1,$2,'Owner','h',now()),($3,$4,'Manager','h',now()),($5,$6,'Rival','h',now())",
    [
      ownerId,
      `ledger-owner-${suffix}@test.invalid`,
      managerId,
      `ledger-mgr-${suffix}@test.invalid`,
      rivalId,
      `ledger-rival-${suffix}@test.invalid`,
    ],
  );
  await owner.query(
    "INSERT INTO organizations(id,name,owner_id) VALUES($1,'Ledger Org',$2),($3,'Rival Org',$4)",
    [orgId, ownerId, rivalOrgId, rivalId],
  );
  await owner.query(
    "INSERT INTO properties(id,organization_id,name,status) VALUES($1,$2,'Ledger Hotel','active'),($3,$4,'Rival Hotel','active')",
    [propId, orgId, rivalPropId, rivalOrgId],
  );
  await owner.query(
    "INSERT INTO memberships(property_id,user_id,role) VALUES($1,$2,'owner'),($1,$3,'manager'),($4,$5,'owner')",
    [propId, ownerId, managerId, rivalPropId, rivalId],
  );

  const actor = makeActor(ownerId, `ledger-owner-${suffix}@test.invalid`);
  const manager = makeActor(managerId, `ledger-mgr-${suffix}@test.invalid`);
  const rival = makeActor(rivalId, `ledger-rival-${suffix}@test.invalid`);

  await withActorTx(ownerId, (db) =>
    updatePropertyGlobalProfile(db, actor, "owner", propId, {
      name: "Ledger Hotel",
      type: "resort",
      email: "ops@test.invalid",
      phone: "",
      address: "Global",
      countryCode: timezone === "Asia/Tokyo" ? "JP" : "US",
      timezone,
      currencyCode,
      nightAuditCutoffTime: "04:00:00",
      defaultHoldTtlMinutes: 15,
      confirmLocation: true,
    }),
  );

  return {
    ownerId,
    managerId,
    rivalId,
    propId,
    rivalPropId,
    actor,
    manager,
    rival,
  };
}

test("parallel last-room hold contention yields exactly 1 winner and N-1 clean failures", async () => {
  const { ownerId, propId, actor } = await seedTenant(
    "America/New_York",
    "USD",
  );
  const rt = await withActorTx(ownerId, (db) =>
    createRoomCategory(db, actor, "owner", propId, {
      name: "Last Room Suite",
      capacity: 2,
      units: 1,
      categoryKind: "pooled_category",
      inventoryMode: "pooled",
    }),
  );

  // Fire 10 concurrent holds against 1 remaining unit across 2 nights.
  const results = await Promise.allSettled(
    Array.from({ length: 10 }, (_, idx) =>
      withActorTx(ownerId, (db) =>
        createAvailabilityHold(db, actor, propId, {
          roomTypeId: rt.id,
          idempotencyKey: `race-${idx}-${randomUUID()}`,
          checkInDate: "2026-07-10",
          checkOutDate: "2026-07-12",
          quantity: 1,
        }),
      ),
    ),
  );

  const winners = results.filter((r) => r.status === "fulfilled");
  const losers = results.filter((r) => r.status === "rejected");
  assert.equal(
    winners.length,
    1,
    "Exactly 1 concurrent hold must win the last room",
  );
  assert.equal(losers.length, 9, "All 9 competing holds must fail cleanly");

  const snap = await withActorTx(ownerId, (db) =>
    queryAvailabilitySnapshot(db, propId, rt.id, "2026-07-10", "2026-07-11"),
  );
  for (const day of snap.days) {
    assert.equal(day.heldCount, 1);
    assert.equal(day.sellableAvailable, 0);
  }

  // Idempotent replay of the winning key returns the same hold without error or double deduction.
  const winningHold = (
    winners[0] as PromiseFulfilledResult<{
      hold: { id: string; idempotency_key: string };
    }>
  ).value.hold;
  const replay = await withActorTx(ownerId, (db) =>
    createAvailabilityHold(db, actor, propId, {
      roomTypeId: rt.id,
      idempotencyKey: winningHold.idempotency_key,
      checkInDate: "2026-07-10",
      checkOutDate: "2026-07-12",
      quantity: 1,
    }),
  );
  assert.equal(replay.idempotentReplay, true);
  assert.equal(replay.hold.id, winningHold.id);
});

test("parallel whole-villa vs child-suite exclusivity contention yields exactly 1 winner", async () => {
  const { ownerId, propId, actor } = await seedTenant("Europe/London", "GBP");
  const { catVilla, catSuite, villaUnit, suiteUnit } = await withActorTx(
    ownerId,
    async (db) => {
      const catVilla = await createRoomCategory(db, actor, "owner", propId, {
        name: "Whole Estate Villa",
        capacity: 8,
        units: 1,
        categoryKind: "entire_property",
        inventoryMode: "entire_property",
      });
      const catSuite = await createRoomCategory(db, actor, "owner", propId, {
        name: "Garden Suite",
        capacity: 2,
        units: 2,
        categoryKind: "villa",
        inventoryMode: "physical",
      });
      const villaUnit = await createInventoryUnit(db, actor, propId, {
        roomTypeId: catVilla.id,
        unitCode: "ESTATE-1",
        name: "Whole Estate",
        unitKind: "entire_property",
      });
      const suiteUnit = await createInventoryUnit(db, actor, propId, {
        roomTypeId: catSuite.id,
        unitCode: "SUITE-1A",
        name: "Garden Suite 1A",
        unitKind: "villa",
      });
      await linkInventoryUnits(db, actor, propId, {
        parentUnitId: villaUnit.id,
        childUnitId: suiteUnit.id,
        linkType: "exclusive_parent",
      });
      return { catVilla, catSuite, villaUnit, suiteUnit };
    },
  );

  // Fire concurrent holds for whole villa AND child suite on overlapping dates.
  const results = await Promise.allSettled([
    withActorTx(ownerId, (db) =>
      createAvailabilityHold(db, actor, propId, {
        roomTypeId: catVilla.id,
        unitId: villaUnit.id,
        idempotencyKey: `villa-${randomUUID()}`,
        checkInDate: "2026-08-01",
        checkOutDate: "2026-08-04",
        quantity: 1,
      }),
    ),
    withActorTx(ownerId, (db) =>
      createAvailabilityHold(db, actor, propId, {
        roomTypeId: catSuite.id,
        unitId: suiteUnit.id,
        idempotencyKey: `suite-${randomUUID()}`,
        checkInDate: "2026-08-02",
        checkOutDate: "2026-08-05",
        quantity: 1,
      }),
    ),
  ]);

  const winners = results.filter((r) => r.status === "fulfilled");
  const losers = results.filter((r) => r.status === "rejected");
  assert.equal(
    winners.length,
    1,
    "Exclusive parent and child unit cannot both be held",
  );
  assert.equal(losers.length, 1);
  for (const category of [catVilla.id, catSuite.id]) {
    const m = await withActorTx(ownerId, (db) =>
      ownerOverview(db, actor, propId, { date: "2026-08-02", category }),
    );
    assert.equal(m.shared, true);
    assert.equal(m.category, category);
    assert.equal(m.calendar[0]?.open, 0);
  }
});

test("concurrent expiry and cancellation release hold capacity exactly once (no double-release inflation)", async () => {
  const { ownerId, propId, actor } = await seedTenant("Asia/Tokyo", "JPY");
  const rt = await withActorTx(ownerId, (db) =>
    createRoomCategory(db, actor, "owner", propId, {
      name: "Ryokan Room",
      capacity: 2,
      units: 3,
    }),
  );

  const t0 = new Date("2026-09-01T10:00:00.000Z");
  const created = await withActorTx(ownerId, (db) =>
    createAvailabilityHold(
      db,
      actor,
      propId,
      {
        roomTypeId: rt.id,
        idempotencyKey: `single-release-${randomUUID()}`,
        checkInDate: "2026-09-10",
        checkOutDate: "2026-09-12",
        quantity: 2,
        ttlMinutes: 15,
      },
      t0,
    ),
  );
  // Default 15-min TTL verified; check expiry after 16 min.
  const tAfterExpiry = new Date(t0.getTime() + 16 * 60_000);
  // Expired hold cannot be committed.
  await assert.rejects(
    withActorTx(ownerId, (db) =>
      commitAvailabilityHold(db, actor, propId, created.hold.id, tAfterExpiry),
    ),
    /expired/,
  );

  // Race 5 concurrent expiry/cancel operations against the same hold.
  const races = await Promise.all([
    withActorTx(ownerId, (db) =>
      expireStaleHolds(db, actor, propId, tAfterExpiry),
    ),
    withActorTx(ownerId, (db) =>
      releaseAvailabilityHold(
        db,
        actor,
        propId,
        created.hold.id,
        "cancel",
        tAfterExpiry,
      ),
    ),
    withActorTx(ownerId, (db) =>
      releaseAvailabilityHold(
        db,
        actor,
        propId,
        created.hold.id,
        "release",
        tAfterExpiry,
      ),
    ),
    withActorTx(ownerId, (db) =>
      expireStaleHolds(db, actor, propId, tAfterExpiry),
    ),
    withActorTx(ownerId, (db) =>
      releaseAvailabilityHold(
        db,
        actor,
        propId,
        created.hold.id,
        "cancel",
        tAfterExpiry,
      ),
    ),
  ]);

  const totalReleasedTransitions = races.reduce((acc, r) => {
    if ("expiredCount" in r) return acc + r.expiredCount;
    return acc + (r.released ? 1 : 0);
  }, 0);
  assert.equal(
    totalReleasedTransitions,
    1,
    "Hold capacity must transition out of held exactly once",
  );

  const snap = await withActorTx(ownerId, (db) =>
    queryAvailabilitySnapshot(db, propId, rt.id, "2026-09-10", "2026-09-11"),
  );
  for (const day of snap.days) {
    assert.equal(day.heldCount, 0);
    assert.equal(day.sellableAvailable, 3);
  }
});

test("blocks, allotments, overbooking authorization, append-only ledger immutability, DST business dates, and tenant RLS", async () => {
  const { ownerId, managerId, rivalId, propId, actor, manager } =
    await seedTenant("America/New_York", "USD");

  const rt = await withActorTx(ownerId, (db) =>
    createRoomCategory(db, actor, "owner", propId, {
      name: "Standard King",
      capacity: 2,
      units: 5,
    }),
  );

  // 1. Capacity set + OOO block + release.
  await withActorTx(ownerId, async (db) => {
    await setCalendarCapacity(db, actor, propId, {
      roomTypeId: rt.id,
      startDate: "2026-11-01",
      endDate: "2026-11-03",
      totalCapacity: 4,
      notes: "Seasonal adjustment",
    });
    const block = await createInventoryBlock(db, actor, propId, {
      roomTypeId: rt.id,
      blockType: "ooo",
      startDate: "2026-11-01",
      endDate: "2026-11-02",
      quantity: 1,
      reason: "Plumbing maintenance",
    });
    const snapBlocked = await queryAvailabilitySnapshot(
      db,
      propId,
      rt.id,
      "2026-11-01",
      "2026-11-02",
    );
    assert.equal(snapBlocked.days[0].blockedCount, 1);
    assert.equal(snapBlocked.days[0].sellableAvailable, 3);

    const rel1 = await releaseInventoryBlock(db, actor, propId, block.id);
    const rel2 = await releaseInventoryBlock(db, actor, propId, block.id);
    assert.equal(rel1.released, true);
    assert.equal(
      rel2.released,
      false,
      "Block release must be single-release idempotent",
    );
  });

  // 2. Corporate allotment + hold from allotment + due release date in property-local timezone.
  await withActorTx(ownerId, async (db) => {
    const allot = await createInventoryAllotment(db, actor, propId, {
      roomTypeId: rt.id,
      partnerName: "Acme Corp",
      partnerType: "corporate",
      startDate: "2026-11-10",
      endDate: "2026-11-12",
      allocatedQuantity: 2,
      releaseCutoffDays: 3, // release_date = 2026-11-07
    });
    // Hold 1 unit from allotment + commit it.
    const held = await createAvailabilityHold(db, actor, propId, {
      roomTypeId: rt.id,
      allotmentId: allot.id,
      idempotencyKey: `allot-hold-${randomUUID()}`,
      checkInDate: "2026-11-10",
      checkOutDate: "2026-11-12",
      quantity: 1,
      sourceChannel: "corporate",
    });
    await commitAvailabilityHold(db, actor, propId, held.hold.id);
    // On property-local business date 2026-11-07, release remaining 1 unconsumed allotment unit.
    const dueRes = await releaseDueAllotments(
      db,
      actor,
      propId,
      new Date("2026-11-07T15:00:00.000Z"),
    );
    assert.equal(dueRes.releasedAllotments, 1);
    assert.equal(dueRes.releasedUnits, 1);
  });

  // 3. Overbooking strictly denied by default & for managers; owner may enable & authorize within limit.
  await assert.rejects(
    withActorTx(managerId, (db) =>
      authorizeOverbooking(db, manager, "manager", propId, {
        roomTypeId: rt.id,
        stayDate: "2026-11-01",
        extraUnits: 1,
        reason: "Unauthorized attempt",
      }),
    ),
    /disabled or requires an authorized property administrator/,
  );

  await withActorTx(ownerId, async (db) => {
    await updatePropertyGlobalProfile(db, actor, "owner", propId, {
      name: "Ledger Hotel",
      type: "resort",
      email: "ops@test.invalid",
      phone: "",
      address: "Global",
      overbookingEnabled: true,
    });
    await db.query("UPDATE room_types SET overbooking_limit=2 WHERE id=$1", [
      rt.id,
    ]);
    await authorizeOverbooking(db, actor, "owner", propId, {
      roomTypeId: rt.id,
      stayDate: "2026-11-01",
      extraUnits: 1,
      reason: "Controlled high-demand wash buffer",
    });
  });

  // 4. Append-only immutability on inventory_movements: stay_app lacks UPDATE/DELETE grants AND owner hits trigger.
  await assert.rejects(
    withActorTx(ownerId, (db) =>
      db.query("DELETE FROM inventory_movements WHERE property_id=$1", [
        propId,
      ]),
    ),
    /permission denied/,
  );
  await assert.rejects(
    owner.query(
      "UPDATE inventory_movements SET quantity_delta=999 WHERE property_id=$1",
      [propId],
    ),
    /append-only/,
  );

  // 5. Cross-tenant RLS denial on all S1B-2 tables.
  await withActorTx(rivalId, async (db) => {
    for (const t of [
      "inventory_calendar",
      "inventory_allotments",
      "inventory_blocks",
      "inventory_holds",
      "inventory_unit_nights",
      "overbooking_authorizations",
      "inventory_movements",
    ]) {
      const visible = (
        await db.query(`SELECT property_id FROM ${t} WHERE property_id=$1`, [
          propId,
        ])
      ).rows;
      assert.equal(visible.length, 0, `Rival must not read ${t}`);
    }
  });
});

test("simultaneous multi-OTA category-level holds (unitId=null) across coupled Entire Villa vs Individual Suites prevent cross-category double booking and synchronize availability snapshots", async () => {
  const { ownerId, propId, actor } = await seedTenant("Europe/London", "GBP");
  const { catVilla, catSuite } = await withActorTx(ownerId, async (db) => {
    const catVilla = await createRoomCategory(db, actor, "owner", propId, {
      name: "Entire Coastal Villa",
      capacity: 6,
      units: 1,
      categoryKind: "entire_property",
      inventoryMode: "entire_property",
    });
    const catSuite = await createRoomCategory(db, actor, "owner", propId, {
      name: "Villa Suite",
      capacity: 2,
      units: 2,
      categoryKind: "villa",
      inventoryMode: "physical",
    });
    const villaUnit = await createInventoryUnit(db, actor, propId, {
      roomTypeId: catVilla.id,
      unitCode: "COAST-VILLA",
      name: "Entire Coastal Villa",
      unitKind: "entire_property",
    });
    const suite1 = await createInventoryUnit(db, actor, propId, {
      roomTypeId: catSuite.id,
      unitCode: "COAST-S1",
      name: "Coastal Suite 1",
      unitKind: "villa",
    });
    const suite2 = await createInventoryUnit(db, actor, propId, {
      roomTypeId: catSuite.id,
      unitCode: "COAST-S2",
      name: "Coastal Suite 2",
      unitKind: "villa",
    });
    await linkInventoryUnits(db, actor, propId, {
      parentUnitId: villaUnit.id,
      childUnitId: suite1.id,
      linkType: "exclusive_parent",
    });
    await linkInventoryUnits(db, actor, propId, {
      parentUnitId: villaUnit.id,
      childUnitId: suite2.id,
      linkType: "exclusive_parent",
    });
    return { catVilla, catSuite };
  });

  // Fire 12 simultaneous category-level OTA holds (unitId omitted, matching real Booking.com/Airbnb/Expedia/Agoda requests):
  // 6 for Entire Villa + 6 for Villa Suite on overlapping stay dates.
  const channels = [
    "airbnb",
    "booking-com",
    "expedia",
    "agoda",
    "direct",
    "airbnb",
  ];
  const attempts = [
    ...channels.map((ch, idx) => ({
      kind: "villa" as const,
      promise: withActorTx(ownerId, (db) =>
        createAvailabilityHold(db, actor, propId, {
          roomTypeId: catVilla.id,
          idempotencyKey: `ota-villa-${idx}-${randomUUID()}`,
          checkInDate: "2026-10-10",
          checkOutDate: "2026-10-12",
          quantity: 1,
          sourceChannel: ch,
        }),
      ),
    })),
    ...channels.map((ch, idx) => ({
      kind: "suite" as const,
      promise: withActorTx(ownerId, (db) =>
        createAvailabilityHold(db, actor, propId, {
          roomTypeId: catSuite.id,
          idempotencyKey: `ota-suite-${idx}-${randomUUID()}`,
          checkInDate: "2026-10-10",
          checkOutDate: "2026-10-12",
          quantity: 1,
          sourceChannel: ch,
        }),
      ),
    })),
  ];

  const settled = await Promise.allSettled(attempts.map((a) => a.promise));
  const villaWins = settled.filter(
    (r, i) => attempts[i].kind === "villa" && r.status === "fulfilled",
  );
  const suiteWins = settled.filter(
    (r, i) => attempts[i].kind === "suite" && r.status === "fulfilled",
  );

  // Strict exclusivity invariant: EITHER 1 Entire Villa wins and 0 Suites win, OR 0 Entire Villas win and 2 Suites win!
  const validOutcome =
    (villaWins.length === 1 && suiteWins.length === 0) ||
    (villaWins.length === 0 && suiteWins.length === 2);
  assert.ok(
    validOutcome,
    `Cross-category exclusivity violated: villaWins=${villaWins.length}, suiteWins=${suiteWins.length}`,
  );

  // Centralized availability snapshots MUST report 0 sellableAvailable for BOTH categories (full capacity consumed/blocked)!
  const [villaSnap, suiteSnap] = await withActorTx(ownerId, async (db) => [
    await queryAvailabilitySnapshot(
      db,
      propId,
      catVilla.id,
      "2026-10-10",
      "2026-10-11",
    ),
    await queryAvailabilitySnapshot(
      db,
      propId,
      catSuite.id,
      "2026-10-10",
      "2026-10-11",
    ),
  ]);
  for (const day of villaSnap.days) {
    assert.equal(
      day.sellableAvailable,
      0,
      "Entire Villa must report 0 availability",
    );
    assert.ok(
      day.calendarVersion > 1,
      "Coupled calendar version must increment for OTA sync & stale-quote invalidation",
    );
  }
  for (const day of suiteSnap.days) {
    assert.equal(
      day.sellableAvailable,
      0,
      "Villa Suites must report 0 availability",
    );
    assert.ok(
      day.calendarVersion > 1,
      "Coupled calendar version must increment",
    );
  }

  // Cancel all winning holds and verify BOTH Entire Villa (1) AND Villa Suites (2) immediately restore to full availability!
  const winningHoldIds: string[] = [];
  for (const r of settled) {
    if (r.status === "fulfilled") winningHoldIds.push(String(r.value.hold.id));
  }
  for (const hid of winningHoldIds) {
    await withActorTx(ownerId, (db) =>
      releaseAvailabilityHold(db, actor, propId, hid, "cancel"),
    );
  }
  const [villaRestored, suiteRestored] = await withActorTx(
    ownerId,
    async (db) => [
      await queryAvailabilitySnapshot(
        db,
        propId,
        catVilla.id,
        "2026-10-10",
        "2026-10-11",
      ),
      await queryAvailabilitySnapshot(
        db,
        propId,
        catSuite.id,
        "2026-10-10",
        "2026-10-11",
      ),
    ],
  );
  assert.equal(villaRestored.days[0].sellableAvailable, 1);
  assert.equal(suiteRestored.days[0].sellableAvailable, 2);
});

test("owner overview follows pooled cottage nights, cancellation, access and cash entries", async () => {
  const { ownerId, actor, propId, rival, rivalId, managerId, manager } =
    await seedTenant();
  const date = "2027-04-10";
  const show = (day = date, days = "7") =>
    withActorTx(ownerId, (db) =>
      ownerOverview(db, actor, propId, { date: day, days }),
    );
  assert.equal((await show()).calendar[0], null);
  const { id, booking } = await withActorTx(ownerId, async (db) => {
    const { id } = await createRoomCategory(db, actor, "owner", propId, {
      name: "Cottage",
      categoryKind: "villa",
      inventoryMode: "pooled",
      units: 5,
      capacity: 4,
      maxAdults: 4,
    });
    await setCalendarCapacity(db, actor, propId, {
      roomTypeId: id,
      startDate: date,
      endDate: "2027-04-15",
      totalCapacity: 5,
    });
    const guest = await createGuestProfile(db, actor, propId, {
      firstName: "Test",
      lastName: "Guest",
      email: "test@example.invalid",
    });
    const booking = await createReservation(db, actor, propId, {
      primaryGuestId: guest.id,
      bookingSource: "phone",
      idempotencyKey: randomUUID(),
      confirmImmediately: true,
      rooms: [
        {
          roomTypeId: id,
          checkInDate: date,
          checkOutDate: "2027-04-12",
          adults: 4,
        },
      ],
    });
    await createInventoryBlock(db, actor, propId, {
      roomTypeId: id,
      blockType: "ooo",
      startDate: date,
      endDate: date,
      quantity: 1,
      reason: "Maintenance",
    });
    await createAvailabilityHold(db, actor, propId, {
      roomTypeId: id,
      idempotencyKey: randomUUID(),
      checkInDate: date,
      checkOutDate: "2027-04-11",
      quantity: 1,
    });
    return { id, booking };
  });
  const m = await show();
  assert.equal(m.rows[0].roomTypeId, id);
  assert.deepEqual(m.calendar[0], {
    total: 5,
    booked: 1,
    blocked: 1,
    held: 1,
    open: 2,
    allotted: 0,
    extra: 0,
    occupancy: 25,
  });
  assert.equal(m.movements.arrivals, 1);
  assert.equal(m.money.receipts, null);
  const departure = await show("2027-04-12", "30");
  assert.equal(departure.calendar.length, 30);
  assert.equal(departure.calendar[0]?.booked, 0);
  assert.equal(departure.movements.departures, 1);
  await withActorTx(ownerId, (db) =>
    cancelReservation(
      db,
      actor,
      propId,
      booking.reservation.id,
      "Guest plans changed",
    ),
  );
  await owner.query(
    "INSERT INTO cash_bank_ledger_entries(property_id,business_date,account_bucket,entry_direction,category,amount_minor,currency_code,description,idempotency_key) VALUES($1,$2,'cash_drawer','inflow','guest_payment',1200,'USD','Receipt','receipt'),($1,$2,'cash_drawer','outflow','petty_cash_expense',200,'USD','Expense','expense')",
    [propId, date],
  );
  const after = await show(date, "14");
  assert.equal(after.calendar.length, 14);
  assert.equal(after.calendar[0]?.open, 3);
  assert.equal(after.movements.arrivals, 0);
  assert.equal(after.money.cash, "1000");
  assert.equal(after.money.expenses, "200");
  assert.equal(after.money.receipts, "1200");
  await owner.query(
    "UPDATE memberships SET role='staff' WHERE property_id=$1 AND user_id=$2",
    [propId, managerId],
  );
  assert.equal(
    (
      await withActorTx(managerId, (db) =>
        ownerOverview(db, manager, propId, { date }),
      )
    ).money,
    null,
  );
  await assert.rejects(
    withActorTx(rivalId, (db) => ownerOverview(db, rival, propId, { date })),
    /access unavailable/i,
  );
});
