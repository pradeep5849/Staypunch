import { test, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Pool, type PoolClient } from "pg";
import {
  createRoomCategory,
  updatePropertyGlobalProfile,
} from "../../lib/s1b/property-model";
import { createAvailabilityHold } from "../../lib/s1b/inventory-ledger";
import {
  calculateLiveQuote,
  copyRatePlanRules,
  createPackage,
  createRatePlan,
  createRateRestriction,
  createRateRule,
  createTaxRule,
  requestRateOverride,
  revalidateQuote,
  reviewRateOverride,
  upsertOtaRateMapping,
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
    name: "Rate Test User",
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

test("rate plans, derived plans, bulk copy, packages, worldwide taxes, role-based override approvals, OTA rate mappings, stale-quote invalidation, and tenant RLS", async () => {
  const suffix = randomUUID();
  const [ownerId, managerId, rivalId, orgId, rivalOrgId, propId, rivalPropId] =
    Array.from({ length: 7 }, () => randomUUID());

  await owner.query(
    "INSERT INTO users(id,email,name,password_hash,email_verified_at) VALUES($1,$2,'Owner','h',now()),($3,$4,'Manager','h',now()),($5,$6,'Rival','h',now())",
    [
      ownerId,
      `rates-owner-${suffix}@test.invalid`,
      managerId,
      `rates-mgr-${suffix}@test.invalid`,
      rivalId,
      `rates-rival-${suffix}@test.invalid`,
    ],
  );
  await owner.query(
    "INSERT INTO organizations(id,name,owner_id) VALUES($1,'Rate Org',$2),($3,'Rival Org',$4)",
    [orgId, ownerId, rivalOrgId, rivalId],
  );
  await owner.query(
    "INSERT INTO properties(id,organization_id,name,status) VALUES($1,$2,'Zurich Alpine Hotel','active'),($3,$4,'Rival Hotel','active')",
    [propId, orgId, rivalPropId, rivalOrgId],
  );
  await owner.query(
    "INSERT INTO memberships(property_id,user_id,role) VALUES($1,$2,'owner'),($1,$3,'manager'),($4,$5,'owner')",
    [propId, ownerId, managerId, rivalPropId, rivalId],
  );

  const actor = makeActor(ownerId, `rates-owner-${suffix}@test.invalid`);
  const manager = makeActor(managerId, `rates-mgr-${suffix}@test.invalid`);

  await withActorTx(ownerId, async (db) => {
    await updatePropertyGlobalProfile(db, actor, "owner", propId, {
      name: "Zurich Alpine Hotel",
      type: "hotel",
      email: "zurich@test.invalid",
      phone: "",
      address: "Zurich, Switzerland",
      countryCode: "CH",
      timezone: "Europe/Zurich",
      currencyCode: "CHF",
      locale: "de-CH",
      taxJurisdiction: "CH-ZH",
      confirmLocation: true,
    });
  });

  const { rt, barPlan, derivedOtaPlan, pkg } = await withActorTx(
    ownerId,
    async (db) => {
      const rt = await createRoomCategory(db, actor, "owner", propId, {
        name: "Alpine Deluxe",
        capacity: 4,
        units: 2,
        baseOccupancy: 2,
      });
      // Cross-currency rate plan is strictly rejected!
      await assert.rejects(
        createRatePlan(db, actor, propId, {
          roomTypeId: rt.id,
          code: "BAD-EUR",
          name: "Mismatched Currency Plan",
          currencyCode: "EUR",
          baseRateMinor: 20000,
        }),
        /Cross-currency rate plan rejected/,
      );

      const barPlan = await createRatePlan(db, actor, propId, {
        roomTypeId: rt.id,
        code: "BAR",
        name: "Best Available Rate",
        mealPlan: "bed_and_breakfast",
        channelScope: "direct",
        baseRateMinor: 30000, // CHF 300.00
        extraAdultFeeMinor: 5000,
        childFeeMinor: 2500,
      });

      const derivedOtaPlan = await createRatePlan(db, actor, propId, {
        roomTypeId: rt.id,
        code: "OTA-BCOM",
        name: "Booking.com Derived (+10%)",
        mealPlan: "bed_and_breakfast",
        channelScope: "ota",
        parentRatePlanId: barPlan.id,
        derivedAdjustmentType: "percent_bps",
        derivedAdjustmentValue: 1000, // +10%
        baseRateMinor: 0,
      });

      // Seasonal rule on BAR + bulk copy to a separate corporate plan.
      await createRateRule(db, actor, propId, {
        ratePlanId: barPlan.id,
        ruleType: "seasonal",
        name: "Winter Ski Season",
        startDate: "2026-12-20",
        endDate: "2026-12-31",
        adjustmentMode: "delta_minor",
        adjustmentValue: 5000, // +CHF 50.00 -> 350.00 on BAR, 385.00 on derived OTA
      });

      const corpPlan = await createRatePlan(db, actor, propId, {
        roomTypeId: rt.id,
        code: "CORP",
        name: "Corporate Rate",
        channelScope: "corporate",
        baseRateMinor: 26000,
      });
      const copied = await copyRatePlanRules(db, actor, propId, {
        sourceRatePlanId: barPlan.id,
        targetRatePlanId: corpPlan.id,
      });
      assert.equal(copied.copied, 1);

      // Worldwide tax rules: 3.8% accommodation VAT + CHF 3.50/person/night city tax.
      await createTaxRule(db, actor, propId, {
        code: "CH-VAT",
        name: "Swiss Accommodation VAT 3.8%",
        jurisdiction: "CH",
        taxType: "percentage_bps",
        rateValue: 380,
        inclusionMode: "exclusive",
        calculationOrder: 10,
        effectiveFrom: "2025-01-01",
      });
      await createTaxRule(db, actor, propId, {
        code: "ZH-CITY",
        name: "Zurich City Tax",
        jurisdiction: "CH-ZH",
        taxType: "fixed_per_person_per_night",
        rateValue: 350,
        inclusionMode: "exclusive",
        calculationOrder: 20,
        effectiveFrom: "2025-01-01",
      });

      // Package: Ski Pass & Fondue Dinner.
      const pkg = await createPackage(db, actor, propId, {
        ratePlanId: barPlan.id,
        code: "SKI-PKG",
        name: "Alpine Ski & Dinner",
        startDate: "2026-12-20",
        endDate: "2026-12-31",
        components: [
          {
            componentType: "experience",
            name: "Day Ski Pass",
            pricingBasis: "per_person_per_night",
            amountMinor: 4000,
            isTaxable: true,
          },
          {
            componentType: "meal",
            name: "Welcome Fondue Dinner",
            pricingBasis: "per_stay",
            amountMinor: 9000,
            isTaxable: true,
          },
        ],
      });

      // OTA rate mapping foundation (ota_providers stays disabled).
      const rateMap = await upsertOtaRateMapping(db, actor, propId, {
        providerId: "booking-com",
        ratePlanId: derivedOtaPlan.id,
        externalRateId: "BCOM-RATE-01",
        externalRateName: "Alpine Deluxe BB",
        mappingStatus: "mapped",
      });
      assert.equal(rateMap.mapping_status, "mapped");

      return { rt, barPlan, derivedOtaPlan, pkg: pkg.package };
    },
  );

  // Live quote on derived OTA plan reflects parent seasonal rule (30000 + 5000 = 35000 -> +10% = 38500/night).
  const quoteInput = {
    roomTypeId: rt.id,
    ratePlanId: derivedOtaPlan.id,
    checkInDate: "2026-12-22",
    checkOutDate: "2026-12-24",
    adults: 2,
    roomsRequested: 1,
  };
  const q1 = await withActorTx(ownerId, (db) =>
    calculateLiveQuote(
      db,
      propId,
      quoteInput,
      new Date("2026-12-10T10:00:00.000Z"),
    ),
  );
  assert.equal(q1.eligible, true);
  assert.equal(q1.currencyCode, "CHF");
  assert.equal(q1.nightlyBreakdown[0].roomRateMinor, "38500");

  // Package quote succeeds and includes both per-person-per-night & per-stay components.
  const qPkg = await withActorTx(ownerId, (db) =>
    calculateLiveQuote(
      db,
      propId,
      {
        roomTypeId: rt.id,
        ratePlanId: barPlan.id,
        packageId: pkg.id,
        checkInDate: "2026-12-22",
        checkOutDate: "2026-12-24",
        adults: 2,
        roomsRequested: 1,
      },
      new Date("2026-12-10T10:00:00.000Z"),
    ),
  );
  assert.equal(qPkg.eligible, true);
  assert.equal(qPkg.nightlyBreakdown[0].packageTaxableMinor, "8000");
  assert.equal(qPkg.stayPackageTaxableMinor, "9000");

  // Role-based override approval: manager requests override -> manager CANNOT self-approve -> owner approves!
  const overrideReq = await withActorTx(managerId, (db) =>
    requestRateOverride(db, manager, propId, {
      ratePlanId: derivedOtaPlan.id,
      stayDate: "2026-12-22",
      overrideRateMinor: 42000,
      reason: "Peak holiday demand override",
    }),
  );
  await assert.rejects(
    withActorTx(managerId, (db) =>
      reviewRateOverride(db, manager, "manager", propId, {
        overrideId: overrideReq.id,
        decision: "approved",
      }),
    ),
    /authorized property owner/,
  );
  await withActorTx(ownerId, (db) =>
    reviewRateOverride(db, actor, "owner", propId, {
      overrideId: overrideReq.id,
      decision: "approved",
      reviewNotes: "Approved for Dec 22",
    }),
  );

  // Stale-quote prevention (B-12): prior quote q1 MUST now fail revalidation because an approved override changed the rate!
  const revalAfterOverride = await withActorTx(ownerId, (db) =>
    revalidateQuote(
      db,
      propId,
      quoteInput,
      q1.quoteFingerprint,
      q1.grandTotalMinor,
      new Date("2026-12-10T10:00:00.000Z"),
    ),
  );
  assert.equal(revalAfterOverride.valid, false);
  assert.equal(revalAfterOverride.reason, "stale_quote");
  assert.equal(
    revalAfterOverride.liveQuote.nightlyBreakdown[0].roomRateMinor,
    "42000",
  );

  // Inventory mutation also invalidates the fresh quote fingerprint (B-12) AND approved overrides NEVER bypass stop-sell!
  const q2 = revalAfterOverride.liveQuote;
  await withActorTx(ownerId, (db) =>
    createAvailabilityHold(db, actor, propId, {
      roomTypeId: rt.id,
      idempotencyKey: `quote-inval-${randomUUID()}`,
      checkInDate: "2026-12-22",
      checkOutDate: "2026-12-24",
      quantity: 1,
    }),
  );
  const revalAfterHold = await withActorTx(ownerId, (db) =>
    revalidateQuote(
      db,
      propId,
      quoteInput,
      q2.quoteFingerprint,
      q2.grandTotalMinor,
      new Date("2026-12-10T10:00:00.000Z"),
    ),
  );
  assert.equal(
    revalAfterHold.valid,
    false,
    "Inventory calendar version bump must invalidate stale quote fingerprint",
  );

  // Stop-sell restriction blocks quote even though an approved rate override exists on 2026-12-22!
  await withActorTx(ownerId, (db) =>
    createRateRestriction(db, actor, propId, {
      roomTypeId: rt.id,
      ratePlanId: derivedOtaPlan.id,
      startDate: "2026-12-22",
      endDate: "2026-12-22",
      stopSell: true,
    }),
  );
  const qStop = await withActorTx(ownerId, (db) =>
    calculateLiveQuote(
      db,
      propId,
      quoteInput,
      new Date("2026-12-10T10:00:00.000Z"),
    ),
  );
  assert.equal(qStop.eligible, false);
  assert.ok(qStop.denialReasons.some((r) => r.startsWith("stop_sell:")));

  // Cross-tenant RLS denial on ALL 8 S1B-3 tables.
  await withActorTx(rivalId, async (db) => {
    for (const t of [
      "rate_plans",
      "rate_rules",
      "rate_restrictions",
      "tax_rules",
      "packages",
      "package_components",
      "rate_override_requests",
      "ota_rate_mappings",
    ]) {
      const visible = (
        await db.query(`SELECT id FROM ${t} WHERE property_id=$1`, [propId])
      ).rows;
      assert.equal(visible.length, 0, `Rival must not read ${t}`);
    }
  });
});
