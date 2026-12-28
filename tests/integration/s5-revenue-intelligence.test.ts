import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { databaseConfig } from "../../lib/database-config";
import { transaction } from "../../lib/db";
import type { Actor } from "../../lib/security";
import {
  createRoomCategory,
  updatePropertyGlobalProfile,
} from "../../lib/s1b/property-model";
import { setCalendarCapacity } from "../../lib/s1b/inventory-ledger";
import { createRatePlan } from "../../lib/s1b/rate-service";
import {
  computeRevenueIntelligenceSnapshot,
  createDynamicPricingRule,
  createLocalDemandEvent,
  generateRateRecommendations,
  recordCompetitorRateSnapshot,
  reviewRateRecommendation,
  runForecastBacktest,
  upsertRevenueBudget,
} from "../../lib/s5/revenue-intelligence";

const ownerPool = new Pool(databaseConfig("migration"));

test.after(async () => {
  await ownerPool.end();
});

async function seedTenant(label: string) {
  const suffix = randomUUID();
  const email = `s51-${label}-${suffix}@example.test`.toLowerCase();
  const client = await ownerPool.connect();
  try {
    const userId = (
      await client.query<{ id: string }>(
        "INSERT INTO users(email,name,password_hash,platform_role,email_verified_at) VALUES($1,$2,'hash','customer',now()) RETURNING id",
        [email, `S51 ${label}`],
      )
    ).rows[0].id;
    const orgId = (
      await client.query<{ id: string }>(
        "INSERT INTO organizations(name,owner_id) VALUES($1,$2) RETURNING id",
        [`S51 Org ${label} ${suffix}`, userId],
      )
    ).rows[0].id;
    const propId = (
      await client.query<{ id: string }>(
        "INSERT INTO properties(organization_id,name,type,email,status) VALUES($1,$2,'resort',$3,'active') RETURNING id",
        [orgId, `S51 Resort ${label}`, email],
      )
    ).rows[0].id;
    await client.query(
      "INSERT INTO memberships(user_id,property_id,role) VALUES($1,$2,'owner')",
      [userId, propId],
    );
    const actor: Actor = {
      id: userId,
      name: `S51 ${label}`,
      email,
      platform_role: "customer",
      status: "active",
      email_verified_at: new Date(),
    };
    return { userId, orgId, propId, actor };
  } finally {
    client.release();
  }
}

test("Stage S5-1: extended KPIs (TRevPAR/GOPPAR), demand events, competitor parity boundary, guardrailed dynamic pricing caps, approval overrides, immutable backtest ledger, and strict tenant RLS", async () => {
  const tA = await seedTenant("alpha");
  const tB = await seedTenant("beta");

  // 1. Setup property A (INR), room category, calendar capacity, and BAR rate plan (10,000.00 INR = 1,000,000 minor).
  const { roomId, ratePlanId } = await transaction(tA.userId, async (db) => {
    await updatePropertyGlobalProfile(db, tA.actor, "owner", tA.propId, {
      name: "S51 Resort Alpha",
      type: "resort",
      email: tA.actor.email,
      countryCode: "IN",
      timezone: "Asia/Kolkata",
      currencyCode: "INR",
      locale: "en-IN",
      confirmLocationSettings: true,
    });
    const room = await createRoomCategory(db, tA.actor, "owner", tA.propId, {
      name: "Garden Villa",
      categoryKind: "villa",
      inventoryMode: "pooled",
      capacity: 2,
      units: 10,
    });
    await setCalendarCapacity(db, tA.actor, tA.propId, {
      roomTypeId: room.id,
      startDate: "2027-02-10",
      endDate: "2027-02-12",
      totalCapacity: 10,
    });
    const rp = await createRatePlan(db, tA.actor, tA.propId, {
      roomTypeId: room.id,
      code: "BAR-S51",
      name: "Best Available S51",
      channelScope: "direct",
      mealPlan: "room_only",
      baseRateMinor: 1000000,
    });
    return { roomId: room.id, ratePlanId: rp.id };
  });

  // 2. Configure budget, demand event, competitor parity snapshot, and guardrailed dynamic pricing rule.
  const recId = await transaction(tA.userId, async (db) => {
    const budget = await upsertRevenueBudget(db, tA.actor, {
      propertyId: tA.propId,
      budgetMonth: "2027-02-01",
      currencyCode: "INR",
      targetOccupancyBps: 7500,
      targetAdrMinor: BigInt(1100000),
      targetRoomRevenueMinor: BigInt(20000000),
      operatingExpenseMinor: BigInt(5000000),
    });
    assert.equal(budget.currency_code, "INR");

    const ev = await createLocalDemandEvent(db, tA.actor, {
      propertyId: tA.propId,
      eventName: "Coffee Blossom Festival",
      eventKind: "festival",
      startDate: "2027-02-10",
      endDate: "2027-02-11",
      demandMultiplierBps: 13000,
    });
    assert.equal(ev.demand_multiplier_bps, 13000);

    // Unapproved scraper source rejected by Zod schema!
    await assert.rejects(
      recordCompetitorRateSnapshot(db, tA.actor, {
        propertyId: tA.propId,
        roomTypeId: roomId,
        competitorName: "Nearby Estate",
        sourceKind: "unapproved_scraper",
        stayDate: "2027-02-10",
        currencyCode: "INR",
        competitorRateMinor: BigInt(1250000),
        ourRateMinor: BigInt(1000000),
      }),
    );

    const comp = await recordCompetitorRateSnapshot(db, tA.actor, {
      propertyId: tA.propId,
      roomTypeId: roomId,
      competitorName: "Nearby Estate",
      sourceKind: "manual_verified",
      stayDate: "2027-02-10",
      currencyCode: "INR",
      competitorRateMinor: BigInt(1250000),
      ourRateMinor: BigInt(1000000),
    });
    assert.equal(comp.parity_gap_minor, "-250000");

    // Rule adds +25% (+2500 bps) * 1.30 event = 1625000 -> MUST clamp cleanly to maxRateMinor 1400000!
    await createDynamicPricingRule(db, tA.actor, {
      propertyId: tA.propId,
      roomTypeId: roomId,
      ratePlanId,
      ruleName: "Peak Festival Guardrail",
      fenceKind: "standard",
      minOccupancyBps: 0,
      maxOccupancyBps: 10000,
      adjustmentBps: 2500,
      currencyCode: "INR",
      minRateMinor: BigInt(850000),
      maxRateMinor: BigInt(1400000),
      priority: 10,
    });

    const gen = await generateRateRecommendations(db, tA.actor, {
      propertyId: tA.propId,
      roomTypeId: roomId,
      ratePlanId,
      horizonStart: "2027-02-10",
      horizonEnd: "2027-02-11",
    });
    assert.equal(gen.count, 2);
    assert.equal(gen.recommendations[0].recommended_rate_minor, "1400000");
    assert.equal(gen.recommendations[0].rationale.capApplied, "max_cap");
    assert.ok(gen.recommendations[0].confidence_bps >= 8500);

    // Override outside [min_cap_minor, max_cap_minor] MUST be rejected!
    await assert.rejects(
      reviewRateRecommendation(db, tA.actor, {
        propertyId: tA.propId,
        recommendationId: gen.recommendations[0].id,
        decision: "overridden",
        overrideRateMinor: BigInt(2000000),
        reviewNotes: "Attempting out-of-bounds override",
      }),
      /guardrailed bounds/,
    );

    // Override inside bounds succeeds with audit trail!
    const reviewed = await reviewRateRecommendation(db, tA.actor, {
      propertyId: tA.propId,
      recommendationId: gen.recommendations[0].id,
      decision: "overridden",
      overrideRateMinor: BigInt(1350000),
      reviewNotes: "Approved slight festival discount",
    });
    assert.equal(reviewed.status, "overridden");
    assert.equal(reviewed.override_rate_minor, "1350000");

    // Snapshot & forecast backtest run.
    const snap = await computeRevenueIntelligenceSnapshot(
      db,
      tA.propId,
      "2027-02-10",
      "2027-02-12",
    );
    assert.equal(snap.currencyCode, "INR");
    assert.equal(snap.kpis.availableRoomNights, 30);
    assert.ok(snap.budgetVsActual);
    assert.equal(snap.heatmap.length, 3);
    assert.ok(snap.heatmap[0].events.includes("Coffee Blossom Festival"));

    const bt = await runForecastBacktest(db, tA.actor, {
      propertyId: tA.propId,
      horizonStart: "2027-02-10",
      horizonEnd: "2027-02-12",
      predictedOccupancyBps: 5000,
      predictedRevparMinor: BigInt(500000),
    });
    assert.ok(bt.id);
    return { recId: gen.recommendations[0].id, backtestId: bt.id };
  });

  // 3. Verify forecast_backtest_runs append-only immutability (UPDATE/DELETE rejected by trigger).
  await assert.rejects(
    transaction(tA.userId, async (db) => {
      await db.query(
        "UPDATE forecast_backtest_runs SET alert_severity='ok' WHERE id=$1",
        [recId.backtestId],
      );
    }),
  );

  // 4. Verify strict cross-tenant RLS isolation: Tenant B cannot read Tenant A's S5-1 data!
  await transaction(tB.userId, async (db) => {
    const leakedBudgets = await db.query(
      "SELECT id FROM revenue_budgets WHERE property_id=$1",
      [tA.propId],
    );
    const leakedRecs = await db.query(
      "SELECT id FROM rate_recommendations WHERE property_id=$1",
      [tA.propId],
    );
    const leakedBacktests = await db.query(
      "SELECT id FROM forecast_backtest_runs WHERE property_id=$1",
      [tA.propId],
    );
    assert.equal(leakedBudgets.rowCount, 0);
    assert.equal(leakedRecs.rowCount, 0);
    assert.equal(leakedBacktests.rowCount, 0);
  });
});
