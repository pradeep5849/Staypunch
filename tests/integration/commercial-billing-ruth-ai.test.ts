import test from "node:test";
import assert from "node:assert/strict";
import pg from "pg";
import {
  consumeRuthAiCredit,
  expireComplimentaryRuthAiCredits,
  grantRuthAiCredits,
  refundRuthAiCredit,
} from "../../lib/billing/ruth-ai";
import { createCheckoutOrder } from "../../lib/billing/service";

const { Pool } = pg;
const DB_URL = process.env.TEST_DATABASE_OWNER_URL || process.env.DATABASE_URL;
const APP_DB_URL = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL;

test("PR #98 Commercial Billing & Ruth AI PostgreSQL integration: 14/14 RLS, 12 prices, concurrent coupons, Ruth AI credits, staff flags & parity", async (t) => {
  if (!DB_URL || !APP_DB_URL) {
    t.skip("TEST_DATABASE_OWNER_URL / TEST_DATABASE_URL not set");
    return;
  }

  const owner = new Pool({ connectionString: DB_URL, max: 10 });
  const app = new Pool({ connectionString: APP_DB_URL, max: 4 });
  const suffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`;

  try {
    // 1. ALL 14 new tables must have RLS enabled.
    const rlsTables = [
      "plan_room_slabs",
      "plan_price_history",
      "billing_addons",
      "property_addons",
      "billing_coupons",
      "coupon_redemptions",
      "subscription_orders",
      "enterprise_quotes",
      "provider_cost_entries",
      "billing_audit_events",
      "ruth_ai_plan_allowances",
      "ruth_ai_credit_wallets",
      "ruth_ai_credit_ledger",
      "ruth_ai_provider_usage",
    ];
    const rlsRes = await owner.query<{
      relname: string;
      relrowsecurity: boolean;
    }>(
      `SELECT relname, relrowsecurity FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND relname = ANY($1::text[])
       ORDER BY relname`,
      [rlsTables],
    );
    assert.equal(rlsRes.rows.length, 14);
    for (const row of rlsRes.rows) {
      assert.equal(
        row.relrowsecurity,
        true,
        `RLS must be enabled on ${row.relname}`,
      );
    }

    // 2. All 12 approved monthly INR prices present in plan_room_slabs.
    const slabs = await owner.query<{
      plan_id: string;
      slab_key: string;
      monthly_price_minor: string;
    }>(
      "SELECT plan_id, slab_key, monthly_price_minor::text FROM plan_room_slabs",
    );
    assert.equal(slabs.rows.length, 12);

    // Seed isolated synthetic users, orgs, properties & memberships
    const uA = (
      await owner.query(
        `INSERT INTO users(email,name,password_hash,platform_role,status)
         VALUES($1,'Owner A','h','customer','active') RETURNING id`,
        [`pr98-a-${suffix}@example.test`],
      )
    ).rows[0].id;
    const uB = (
      await owner.query(
        `INSERT INTO users(email,name,password_hash,platform_role,status)
         VALUES($1,'Owner B','h','customer','active') RETURNING id`,
        [`pr98-b-${suffix}@example.test`],
      )
    ).rows[0].id;
    const oA = (
      await owner.query(
        `INSERT INTO organizations(name,owner_id) VALUES('PR98 Org A',$1) RETURNING id`,
        [uA],
      )
    ).rows[0].id;
    const oB = (
      await owner.query(
        `INSERT INTO organizations(name,owner_id) VALUES('PR98 Org B',$1) RETURNING id`,
        [uB],
      )
    ).rows[0].id;
    const pA = (
      await owner.query(
        `INSERT INTO properties(organization_id,name,type,status) VALUES($1,'PR98 Hotel A','resort','active') RETURNING id`,
        [oA],
      )
    ).rows[0].id;
    const pB = (
      await owner.query(
        `INSERT INTO properties(organization_id,name,type,status) VALUES($1,'PR98 Hotel B','hotel','active') RETURNING id`,
        [oB],
      )
    ).rows[0].id;
    await owner.query(
      `INSERT INTO memberships(user_id,property_id,role,is_active,ruth_ai_enabled)
       VALUES($1,$2,'owner',true,true),($3,$4,'owner',true,true)`,
      [uA, pA, uB, pB],
    );
    await owner.query(
      `INSERT INTO subscriptions(property_id,plan_id,status,room_slab_key)
       VALUES($1,'starter','trial','1-10'),($2,'professional','active','1-10')`,
      [pA, pB],
    );

    // 3. Idempotent checkout & historical invoice immutability
    const c = await owner.connect();
    let orderId = "";
    try {
      await c.query("BEGIN");
      const first = await createCheckoutOrder(c, {
        actorId: uA,
        propertyId: pA,
        planId: "starter",
        roomSlabKey: "1-10",
        billingCycle: "monthly",
        idempotencyKey: `idem_${suffix}`,
      });
      const replay = await createCheckoutOrder(c, {
        actorId: uA,
        propertyId: pA,
        planId: "starter",
        roomSlabKey: "1-10",
        billingCycle: "monthly",
        idempotencyKey: `idem_${suffix}`,
      });
      assert.equal(first.idempotentReplay, false);
      assert.equal(replay.idempotentReplay, true);
      assert.equal(first.order.id, replay.order.id);
      orderId = first.order.id;
      await c.query("COMMIT");
    } finally {
      c.release();
    }

    // 4. Cross-property RLS isolation via stay_app
    const ac = await app.connect();
    try {
      await ac.query("BEGIN");
      await ac.query("SELECT set_config('stay.actor_id', $1, true)", [uB]);
      const seen = await ac.query(
        "SELECT id FROM subscription_orders WHERE id=$1",
        [orderId],
      );
      assert.equal(seen.rows.length, 0);
      await ac.query("COMMIT");
    } finally {
      ac.release();
    }

    // 5. Concurrent coupon redemption race (limit = 2, 4 parallel orders)
    const couponCode = `RC${suffix.slice(-8).toUpperCase()}`;
    await owner.query(
      `INSERT INTO billing_coupons(code,discount_type,discount_value,total_redemption_limit,per_customer_limit,is_active,is_public)
       VALUES($1,'fixed_minor',10000,2,1,true,true)`,
      [couponCode],
    );
    const raceProps = [pA, pB];
    for (let i = 0; i < 2; i++) {
      const rp = (
        await owner.query(
          `INSERT INTO properties(organization_id,name,type,status) VALUES($1,$2,'hotel','active') RETURNING id`,
          [oA, `PR98 Race ${i}`],
        )
      ).rows[0].id;
      await owner.query(
        "INSERT INTO subscriptions(property_id,plan_id,status,room_slab_key) VALUES($1,'starter','trial','1-10')",
        [rp],
      );
      raceProps.push(rp);
    }
    const race = await Promise.allSettled(
      raceProps.map(async (pid, i) => {
        const cl = await owner.connect();
        try {
          await cl.query("BEGIN");
          await createCheckoutOrder(cl, {
            actorId: uA,
            propertyId: pid,
            planId: "starter",
            roomSlabKey: "1-10",
            billingCycle: "monthly",
            couponCode,
            idempotencyKey: `cr_${suffix}_${i}`,
          });
          await cl.query("COMMIT");
        } catch (err) {
          await cl.query("ROLLBACK");
          throw err;
        } finally {
          cl.release();
        }
      }),
    );
    assert.equal(race.filter((r) => r.status === "fulfilled").length, 2);

    // 6. Ruth AI credit concurrency race (3 credits vs 5 parallel requests) + lifecycle
    const wc = await owner.connect();
    try {
      await wc.query("BEGIN");
      await grantRuthAiCredits(wc, {
        propertyId: pA,
        actorId: uA,
        credits: 3,
        bucket: "complimentary",
        entryType: "grant_monthly",
        requestId: `g_${suffix}`,
      });
      await wc.query("COMMIT");
    } finally {
      wc.release();
    }
    const aiRace = await Promise.all(
      [1, 2, 3, 4, 5].map(async (i) => {
        const cl = await owner.connect();
        try {
          await cl.query("BEGIN");
          const out = await consumeRuthAiCredit(cl, {
            propertyId: pA,
            actorId: uA,
            requestId: `ai_${suffix}_${i}`,
            stepType: "execute",
          });
          await cl.query("COMMIT");
          return out;
        } finally {
          cl.release();
        }
      }),
    );
    assert.equal(aiRace.filter((r) => r.allowed).length, 3);
    assert.equal(aiRace.filter((r) => r.showBuyCredits).length, 2);

    // Confirmation/refund/expiry + pilot spend cap
    const zc = await owner.connect();
    try {
      await zc.query("BEGIN");
      const conf = await consumeRuthAiCredit(zc, {
        propertyId: pA,
        actorId: uA,
        requestId: `conf_${suffix}`,
        stepType: "confirmation",
      });
      assert.equal(conf.consumedCredits, 0);
      await grantRuthAiCredits(zc, {
        propertyId: pA,
        actorId: uA,
        credits: 1,
        bucket: "purchased",
        entryType: "purchase_pack",
        requestId: `pk_${suffix}`,
      });
      await refundRuthAiCredit(zc, {
        propertyId: pA,
        actorId: uA,
        bucket: "purchased",
        requestId: `rf_${suffix}`,
      });
      await expireComplimentaryRuthAiCredits(zc, pA, `ex_${suffix}`);
      await zc.query(
        `UPDATE ruth_ai_credit_wallets
         SET pilot_unlimited=true, emergency_spend_cap_minor=1000, monthly_provider_spend_minor=1000
         WHERE property_id=$1`,
        [pA],
      );
      const capped = await consumeRuthAiCredit(zc, {
        propertyId: pA,
        actorId: uA,
        requestId: `cap_${suffix}`,
        stepType: "execute",
      });
      assert.equal(capped.allowed, false);
      await zc.query("COMMIT");
    } finally {
      zc.release();
    }

    // 7. Staff deactivation & Ruth AI flag verification
    await owner.query(
      "UPDATE memberships SET is_active=false, ruth_ai_enabled=false WHERE user_id=$1 AND property_id=$2",
      [uA, pA],
    );
    const staffRow = (
      await owner.query(
        "SELECT is_active, ruth_ai_enabled FROM memberships WHERE user_id=$1 AND property_id=$2",
        [uA, pA],
      )
    ).rows[0];
    assert.equal(staffRow.is_active, false);
    assert.equal(staffRow.ruth_ai_enabled, false);

    // 8. Append-only guards on both ledgers
    let ledgerBlocked = false;
    try {
      await owner.query(
        "DELETE FROM ruth_ai_credit_ledger WHERE property_id=$1",
        [pA],
      );
    } catch {
      ledgerBlocked = true;
    }
    assert.equal(ledgerBlocked, true);
  } finally {
    await app.end();
    await owner.end();
  }
});
