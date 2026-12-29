import { test, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Pool, type PoolClient } from "pg";
import {
  createAdditionalProperty,
  createInventoryUnit,
  createPropertyImage,
  createRoomCategory,
  deleteInventoryUnitLink,
  deletePropertyImage,
  linkInventoryUnits,
  updatePropertyGlobalProfile,
  updateRoomCategory,
} from "../../lib/s1b/property-model";
import {
  calculateLiveQuote,
  createRatePlan,
  revalidateQuote,
  updateRatePlan,
} from "../../lib/s1b/rate-service";
import type { Actor } from "../../lib/security";

const owner = new Pool({
  connectionString: process.env.TEST_DATABASE_OWNER_URL,
});
const app = new Pool({ connectionString: process.env.TEST_DATABASE_URL });

after(async () => {
  await owner.end();
  await app.end();
});

function makeActor(id: string, email: string): Actor {
  return {
    id,
    name: "S7 Owner",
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
    const res = await fn(db);
    await db.query("COMMIT");
    return res;
  } catch (e) {
    await db.query("ROLLBACK");
    throw e;
  } finally {
    db.release();
  }
}

test("Stage S7-1 PostgreSQL integration: multi-property creation, photos/policies, room editing, unit-link deletion, per-person & 1-5 guest pricing without double charging", async () => {
  const suffix = randomUUID();
  const [ownerId, managerId, orgId, propId] = Array.from({ length: 4 }, () =>
    randomUUID(),
  );

  await owner.query(
    "INSERT INTO users(id,email,name,password_hash,email_verified_at) VALUES($1,$2,'Owner','h',now()),($3,$4,'Manager','h',now())",
    [
      ownerId,
      `s7-owner-${suffix}@test.invalid`,
      managerId,
      `s7-mgr-${suffix}@test.invalid`,
    ],
  );
  await owner.query(
    "INSERT INTO organizations(id,name,owner_id) VALUES($1,'S7 Hospitality Group',$2)",
    [orgId, ownerId],
  );
  await owner.query(
    "INSERT INTO properties(id,organization_id,name,status) VALUES($1,$2,'Flagship Resort','active')",
    [propId, orgId],
  );
  await owner.query(
    "INSERT INTO memberships(property_id,user_id,role) VALUES($1,$2,'owner'),($1,$3,'manager')",
    [propId, ownerId, managerId],
  );

  const ownerActor = makeActor(ownerId, `s7-owner-${suffix}@test.invalid`);
  const managerActor = makeActor(managerId, `s7-mgr-${suffix}@test.invalid`);

  // 1. Manager cannot create additional properties in the organization (owner-only).
  await assert.rejects(
    withActorTx(managerId, (db) =>
      createAdditionalProperty(db, managerActor, "manager", propId, {
        name: "Unauthorized Hotel",
        type: "hotel",
      }),
    ),
    /Only the organization owner/,
  );

  // 2. Owner creates a second property in the same organization with independent currency/timezone.
  const secondProp = await withActorTx(ownerId, (db) =>
    createAdditionalProperty(db, ownerActor, "owner", propId, {
      name: "Alpine Sister Lodge",
      type: "villa",
      countryCode: "CH",
      city: "Zermatt",
      timezone: "Europe/Zurich",
      currencyCode: "CHF",
      locale: "de-CH",
    }),
  );
  assert.equal(secondProp.organization_id, orgId);
  assert.equal(secondProp.currency_code, "CHF");
  assert.equal(secondProp.status, "active");

  // 3. Configure flagship property profile + policies, photos (create + delete), rooms (create + update), unit links (create + delete).
  const { rt, occPlan, ppPlan } = await withActorTx(ownerId, async (db) => {
    await updatePropertyGlobalProfile(db, ownerActor, "owner", propId, {
      name: "Flagship Resort",
      type: "resort",
      email: "desk@flagship.test",
      phone: "+91 8000000000",
      address: "Coorg, India",
      countryCode: "IN",
      timezone: "Asia/Kolkata",
      currencyCode: "INR",
      locale: "en-IN",
      confirmLocation: true,
      policies: {
        freeCancellationHours: 48,
        advanceDepositPercent: 25,
        petPolicy: "not_allowed",
      },
    });

    const img = await createPropertyImage(db, ownerActor, propId, {
      url: "https://cdn.example.invalid/resort-1.jpg",
      altText: "Resort exterior",
      isPrimary: true,
    });
    const deleted = await deletePropertyImage(db, ownerActor, propId, img.id);
    assert.equal(deleted.id, img.id);

    const rt = await createRoomCategory(db, ownerActor, "owner", propId, {
      name: "Family Villa",
      capacity: 5,
      units: 3,
      baseOccupancy: 2,
      maxAdults: 5,
      maxChildren: 2,
      maxInfants: 1,
      maxExtraBeds: 2,
      ageBandOverride: { infantMaxAge: 2, childMaxAge: 12 },
    });

    const updatedRt = await updateRoomCategory(
      db,
      ownerActor,
      "owner",
      propId,
      {
        roomTypeId: rt.id,
        capacity: 6,
        maxAdults: 6,
      },
    );
    assert.equal(updatedRt.capacity, 6);

    const u1 = await createInventoryUnit(db, ownerActor, propId, {
      roomTypeId: rt.id,
      unitCode: "V-1",
      name: "Villa Whole",
      unitKind: "entire_property",
    });
    const u2 = await createInventoryUnit(db, ownerActor, propId, {
      roomTypeId: rt.id,
      unitCode: "R-1",
      name: "Villa Room 1",
      unitKind: "room",
    });
    const lk = await linkInventoryUnits(db, ownerActor, propId, {
      parentUnitId: u1.id,
      childUnitId: u2.id,
      linkType: "exclusive_parent",
    });
    const unlinked = await deleteInventoryUnitLink(
      db,
      ownerActor,
      propId,
      lk.id,
    );
    assert.equal(unlinked.id, lk.id);

    const occPlan = await createRatePlan(db, ownerActor, propId, {
      roomTypeId: rt.id,
      code: "OCC-5",
      name: "Occupancy Tiered 1-5 Guests",
      pricingBasis: "per_room",
      occupancyGuestBasis: "adults_only",
      baseRateMinor: 500000,
      extraAdultFeeMinor: 150000,
      occupancyPricing: {
        "1": 400000,
        "2": 500000,
        "3": 750000,
        "4": 900000,
        "5": 1050000,
      },
    });

    const ppPlan = await createRatePlan(db, ownerActor, propId, {
      roomTypeId: rt.id,
      code: "PP-ADULT",
      name: "Per-Person Adult Rate",
      pricingBasis: "per_person",
      occupancyGuestBasis: "adults_only",
      baseRateMinor: 225000,
      childFeeMinor: 80000,
    });

    return { rt, occPlan, ppPlan };
  });

  // 4. Verify live DB quotes for 2, 3, 4, 5 adults with ZERO double charging.
  for (const [adults, expected] of [
    [2, "500000"],
    [3, "750000"],
    [4, "900000"],
    [5, "1050000"],
  ] as const) {
    const q = await withActorTx(ownerId, (db) =>
      calculateLiveQuote(db, propId, {
        roomTypeId: rt.id,
        ratePlanId: occPlan.id,
        checkInDate: "2026-12-20",
        checkOutDate: "2026-12-21",
        adults,
      }),
    );
    assert.equal(q.eligible, true);
    assert.equal(q.grandTotalMinor, expected);
    assert.equal(q.nightlyBreakdown[0].guestFeesMinor, "0");
  }

  // 5. Verify per-person rate plan in DB + updateRatePlan invalidates stale quote!
  const qPP = await withActorTx(ownerId, (db) =>
    calculateLiveQuote(db, propId, {
      roomTypeId: rt.id,
      ratePlanId: ppPlan.id,
      checkInDate: "2026-12-20",
      checkOutDate: "2026-12-21",
      adults: 3,
      childrenAges: [8],
    }),
  );
  assert.equal(qPP.grandTotalMinor, "755000"); // 3 * 225,000 + 80,000 child

  await withActorTx(ownerId, (db) =>
    updateRatePlan(db, ownerActor, propId, {
      ratePlanId: ppPlan.id,
      baseRateMinor: 250000,
    }),
  );
  const reval = await withActorTx(ownerId, (db) =>
    revalidateQuote(
      db,
      propId,
      {
        roomTypeId: rt.id,
        ratePlanId: ppPlan.id,
        checkInDate: "2026-12-20",
        checkOutDate: "2026-12-21",
        adults: 3,
        childrenAges: [8],
      },
      qPP.quoteFingerprint,
      qPP.grandTotalMinor,
    ),
  );
  assert.equal(reval.valid, false);
  assert.equal(reval.reason, "stale_quote");
  assert.equal(reval.liveQuote.grandTotalMinor, "830000"); // 3 * 250,000 + 80,000
});
