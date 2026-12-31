import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { Pool, type PoolClient } from "pg";
import { createRoomCategory } from "../../lib/s1b/property-model";
import { createRatePlan, createTaxRule } from "../../lib/s1b/rate-service";
import { createGuestProfile } from "../../lib/s2/guest-crm";
import { createReservation } from "../../lib/s2/reservation-service";
import {
  createPaymentIntent,
  openOrGetReservationFolio,
  processVerifiedPaymentEvent,
  reconcilePendingPayment,
  requestAndProcessRefund,
  reverseFolioLineItem,
  signWebhookPayload,
} from "../../lib/s2/payments-folio";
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
    const result = await fn(db);
    await db.query("COMMIT");
    return result;
  } catch (err) {
    await db.query("ROLLBACK");
    throw err;
  } finally {
    db.release();
  }
}

async function seedTenant(
  pool: Pool,
  label: string,
  country: string,
  tz: string,
  currency: string,
  minorUnits: number,
) {
  const uid = randomUUID();
  const orgId = randomUUID();
  const propId = randomUUID();
  const emailAddr = `${label}-${uid.slice(0, 8)}@example.test`;
  const syntheticHash = `hash-${randomUUID()}`;
  const actor: Actor = {
    id: uid,
    name: label,
    email: emailAddr,
    platform_role: "customer",
    status: "active",
    email_verified_at: new Date(),
  };
  await withActor(pool, null, async (db) => {
    await db.query(
      "INSERT INTO users(id,email,name,password_hash) VALUES($1,$2,$3,$4)",
      [uid, emailAddr, label, syntheticHash],
    );
    await db.query("UPDATE users SET email_verified_at=now() WHERE id=$1", [
      uid,
    ]);
  });
  await withActor(pool, uid, async (db) => {
    await db.query(
      "INSERT INTO organizations(id,name,owner_id) VALUES($1,$2,$3)",
      [orgId, `${label} Org`, uid],
    );
    await db.query(
      `INSERT INTO properties(
         id,organization_id,name,address,country_code,timezone,
         currency_code,currency_minor_units,locale,current_business_date
       ) VALUES($1,$2,$3,'Global Way',$4,$5,$6,$7,'en-US','2026-12-20'::date)`,
      [propId, orgId, `${label} Hotel`, country, tz, currency, minorUnits],
    );
    await db.query(
      "INSERT INTO memberships(property_id,user_id,role) VALUES($1,$2,'owner')",
      [propId, uid],
    );
  });
  return { actor, orgId, propId };
}

test(
  "Stage S2-3: Quote->Hold->PaymentIntent->VerifiedEvent->Confirm->Outbox, 10x duplicate webhook replay, pending_reconciliation, partial/full/over-refunds, append-only ledger & tenant RLS",
  { skip: !dbUrl },
  async () => {
    const pool = new Pool({ connectionString: dbUrl, max: 12 });
    const webhookKey = randomBytes(32).toString("hex");
    try {
      // Tenant A: Kuwait 3-decimal currency (KWD) to test non-2-decimal precision end-to-end!
      const tenantA = await seedTenant(
        pool,
        "s2-pay-kwd",
        "KW",
        "Asia/Kuwait",
        "KWD",
        3,
      );
      const tenantB = await seedTenant(
        pool,
        "s2-pay-other",
        "US",
        "America/New_York",
        "USD",
        2,
      );

      const rt = await withActor(pool, tenantA.actor.id, (db) =>
        createRoomCategory(db, tenantA.actor, "owner", tenantA.propId, {
          name: "Gulf Suite",
          categoryKind: "room",
          inventoryMode: "physical",
          capacity: 2,
          units: 3,
          baseOccupancy: 2,
          maxAdults: 2,
        }),
      );
      const rp = await withActor(pool, tenantA.actor.id, (db) =>
        createRatePlan(db, tenantA.actor, tenantA.propId, {
          roomTypeId: rt.id,
          code: "BAR-KWD",
          name: "Flexible KWD",
          currencyCode: "KWD",
          pricingMode: "tax_exclusive",
          baseRateMinor: 50000, // 50.000 KWD/night
          baseOccupancy: 2,
        }),
      );
      await withActor(pool, tenantA.actor.id, (db) =>
        createTaxRule(db, tenantA.actor, tenantA.propId, {
          code: "CITY-5",
          name: "Municipality Fee 5%",
          taxType: "percentage_bps",
          rateValue: 500,
          inclusionMode: "exclusive",
          effectiveFrom: "2026-01-01",
        }),
      );
      const guest = await withActor(pool, tenantA.actor.id, (db) =>
        createGuestProfile(db, tenantA.actor, tenantA.propId, {
          firstName: "Tariq",
          lastName: "Al-Mansoor",
          email: "tariq@example.kw",
        }),
      );

      // 1. Quote -> Hold (unconfirmed, waiting for verified payment).
      const heldRes = await withActor(pool, tenantA.actor.id, (db) =>
        createReservation(db, tenantA.actor, tenantA.propId, {
          primaryGuestId: guest.id,
          bookingSource: "direct_web",
          idempotencyKey: "pay-flow-1",
          confirmImmediately: false,
          rooms: [
            {
              roomTypeId: rt.id,
              ratePlanId: rp.id,
              checkInDate: "2026-12-22",
              checkOutDate: "2026-12-24", // 2 nights = 100.000 KWD + 5.000 KWD tax = 105.000 KWD (105000 fils)
              adults: 2,
            },
          ],
        }),
      );
      assert.equal(heldRes.reservation.status, "held");
      assert.equal(heldRes.reservation.quoted_total_minor, "105000");

      // 2. Payment intent with multi-currency display disclosure (displayed in USD, settled in KWD).
      const pi = await withActor(pool, tenantA.actor.id, (db) =>
        createPaymentIntent(db, tenantA.actor, tenantA.propId, {
          reservationId: heldRes.reservation.id,
          provider: "simulator",
          paymentMethodType: "card",
          intentType: "full_payment",
          amountMinor: 105000,
          displayCurrencyCode: "USD",
          displayAmountMinor: 34200,
          fxRateSnapshot: "3.257143",
          idempotencyKey: "pi-flow-1",
        }),
      );
      assert.equal(pi.disclosure.isCrossCurrency, true);
      assert.equal(pi.intent.currency_code, "KWD");

      // 3. Forged webhook signature MUST be rejected (HTTP 401) without confirming reservation!
      const rawBody = JSON.stringify({
        event: "payment.captured",
        intentId: pi.intent.id,
        amountMinor: "105000",
      });
      await assert.rejects(
        withActor(pool, tenantA.actor.id, (db) =>
          processVerifiedPaymentEvent(
            db,
            tenantA.actor,
            tenantA.propId,
            {
              paymentIntentId: pi.intent.id,
              provider: "simulator",
              providerEventId: "evt_capture_001",
              eventType: "payment.captured",
              amountMinor: 105000,
              currencyCode: "KWD",
              rawPayload: rawBody,
              signatureHex: "0".repeat(64),
            },
            webhookKey,
          ),
        ),
        /Invalid payment webhook signature/,
      );

      // 4. Valid signed webhook + 10x duplicate replay produces EXACTLY ONE folio payment posting & ONE outbox event!
      const blockedBody = JSON.stringify({
        event: "payment.captured",
        card: { cvv: "blocked-marker" },
      });
      await assert.rejects(
        withActor(pool, tenantA.actor.id, (db) =>
          processVerifiedPaymentEvent(
            db,
            tenantA.actor,
            tenantA.propId,
            {
              paymentIntentId: pi.intent.id,
              provider: "simulator",
              providerEventId: "evt_prohibited",
              eventType: "payment.captured",
              amountMinor: 105000,
              currencyCode: "KWD",
              rawPayload: blockedBody,
              signatureHex: signWebhookPayload(blockedBody, webhookKey),
            },
            webhookKey,
          ),
        ),
        /Card data is not accepted/,
      );
      const stored = await withActor(pool, tenantA.actor.id, (db) =>
        db.query(
          "SELECT id FROM payment_events WHERE property_id=$1 AND payment_intent_id=$2 AND provider_event_id='evt_prohibited'",
          [tenantA.propId, pi.intent.id],
        ),
      );
      assert.equal(stored.rowCount, 0);
      const validSig = signWebhookPayload(rawBody, webhookKey);
      const firstProcess = await withActor(pool, tenantA.actor.id, (db) =>
        processVerifiedPaymentEvent(
          db,
          tenantA.actor,
          tenantA.propId,
          {
            paymentIntentId: pi.intent.id,
            provider: "simulator",
            providerEventId: "evt_capture_001",
            eventType: "payment.captured",
            amountMinor: 105000,
            currencyCode: "KWD",
            rawPayload: rawBody,
            signatureHex: validSig,
          },
          webhookKey,
        ),
      );
      assert.equal(firstProcess.duplicateCallback, false);
      assert.equal(firstProcess.reservation.status, "confirmed");
      assert.equal(firstProcess.folio.balance_minor, "0");

      // Replay same webhook 9 more times concurrently!
      const replays = await Promise.all(
        Array.from({ length: 9 }, () =>
          withActor(pool, tenantA.actor.id, (db) =>
            processVerifiedPaymentEvent(
              db,
              tenantA.actor,
              tenantA.propId,
              {
                paymentIntentId: pi.intent.id,
                provider: "simulator",
                providerEventId: "evt_capture_001",
                eventType: "payment.captured",
                amountMinor: 105000,
                currencyCode: "KWD",
                rawPayload: rawBody,
                signatureHex: validSig,
              },
              webhookKey,
            ),
          ),
        ),
      );
      assert.ok(replays.every((r) => r.duplicateCallback === true));

      await withActor(pool, tenantA.actor.id, async (db) => {
        const payLines = (
          await db.query(
            "SELECT count(*)::int AS c FROM folio_line_items WHERE folio_id=$1 AND entry_type='payment'",
            [pi.intent.folio_id],
          )
        ).rows[0].c;
        assert.equal(
          payLines,
          1,
          "Replay must produce exactly 1 payment posting",
        );
        const outboxCnt = (
          await db.query(
            "SELECT count(*)::int AS c FROM booking_outbox_events WHERE aggregate_id=$1 AND event_type='reservation.confirmed_and_paid'",
            [heldRes.reservation.id],
          )
        ).rows[0].c;
        assert.equal(
          outboxCnt,
          1,
          "Replay must produce exactly 1 outbox event",
        );
      });

      // 5. Partial refund (40.000 KWD), second partial refund (65.000 KWD), and over-refund rejection!
      const rf1 = await withActor(pool, tenantA.actor.id, (db) =>
        requestAndProcessRefund(db, tenantA.actor, tenantA.propId, {
          paymentIntentId: pi.intent.id,
          amountMinor: 40000,
          reason: "Partial service credit",
          idempotencyKey: "rf-1",
        }),
      );
      assert.equal(rf1.refund.status, "succeeded");
      assert.equal(rf1.intent.refunded_minor, "40000");

      // Over-refund (70.000 > remaining 65.000) MUST fail with HTTP 409!
      await assert.rejects(
        withActor(pool, tenantA.actor.id, (db) =>
          requestAndProcessRefund(db, tenantA.actor, tenantA.propId, {
            paymentIntentId: pi.intent.id,
            amountMinor: 70000,
            reason: "Excessive refund attempt",
            idempotencyKey: "rf-over",
          }),
        ),
        /exceeds remaining captured balance/,
      );

      // Exact remaining 65.000 KWD refund succeeds & marks reservation payment_status='refunded'.
      const rf2 = await withActor(pool, tenantA.actor.id, (db) =>
        requestAndProcessRefund(db, tenantA.actor, tenantA.propId, {
          paymentIntentId: pi.intent.id,
          amountMinor: 65000,
          reason: "Full remaining balance refund",
          idempotencyKey: "rf-2",
        }),
      );
      assert.equal(rf2.intent.refunded_minor, "105000");

      // 6. Uncertain / timed-out payment transitions to pending_reconciliation -> explicit reconciliation confirms booking!
      const heldRes2 = await withActor(pool, tenantA.actor.id, (db) =>
        createReservation(db, tenantA.actor, tenantA.propId, {
          primaryGuestId: guest.id,
          bookingSource: "direct_widget",
          idempotencyKey: "pay-flow-2-timeout",
          confirmImmediately: false,
          rooms: [
            {
              roomTypeId: rt.id,
              ratePlanId: rp.id,
              checkInDate: "2026-12-26",
              checkOutDate: "2026-12-27",
              adults: 2,
            },
          ],
        }),
      );
      const pi2 = await withActor(pool, tenantA.actor.id, (db) =>
        createPaymentIntent(db, tenantA.actor, tenantA.propId, {
          reservationId: heldRes2.reservation.id,
          provider: "simulator",
          paymentMethodType: "upi",
          intentType: "deposit",
          amountMinor: 52500,
          idempotencyKey: "pi-flow-2",
        }),
      );
      const timeoutBody = JSON.stringify({
        event: "payment.timed_out",
        intentId: pi2.intent.id,
      });
      const timedOut = await withActor(pool, tenantA.actor.id, (db) =>
        processVerifiedPaymentEvent(
          db,
          tenantA.actor,
          tenantA.propId,
          {
            paymentIntentId: pi2.intent.id,
            provider: "simulator",
            providerEventId: "evt_timeout_002",
            eventType: "payment.timed_out",
            amountMinor: 52500,
            currencyCode: "KWD",
            rawPayload: timeoutBody,
            signatureHex: signWebhookPayload(timeoutBody, webhookKey),
          },
          webhookKey,
        ),
      );
      assert.equal(timedOut.intent.status, "pending_reconciliation");

      const reconciled = await withActor(pool, tenantA.actor.id, (db) =>
        reconcilePendingPayment(db, tenantA.actor, tenantA.propId, {
          paymentIntentId: pi2.intent.id,
          outcome: "captured",
          providerReference: "BANK-SETTLE-991",
          reason: "Confirmed in bank settlement report",
        }),
      );
      assert.equal(reconciled.intent.status, "captured");
      const res2After = await withActor(pool, tenantA.actor.id, (db) =>
        db.query("SELECT status,payment_status FROM reservations WHERE id=$1", [
          heldRes2.reservation.id,
        ]),
      );
      assert.equal(res2After.rows[0].status, "confirmed");
      assert.equal(res2After.rows[0].payment_status, "paid");

      // 7. Folio append-only immutability + compensating reversal entry!
      const folioData = await withActor(pool, tenantA.actor.id, (db) =>
        openOrGetReservationFolio(
          db,
          tenantA.actor,
          tenantA.propId,
          heldRes2.reservation.id,
        ),
      );
      const firstLineId = BigInt(folioData.items[0].id);
      await assert.rejects(
        withActor(pool, tenantA.actor.id, (db) =>
          db.query("UPDATE folio_line_items SET amount_minor=1 WHERE id=$1", [
            firstLineId.toString(),
          ]),
        ),
        /permission denied|append-only/i,
      );
      await assert.rejects(
        withActor(pool, tenantA.actor.id, (db) =>
          db.query("DELETE FROM payment_events WHERE payment_intent_id=$1", [
            pi.intent.id,
          ]),
        ),
        /permission denied|append-only/i,
      );
      const rev = await withActor(pool, tenantA.actor.id, (db) =>
        reverseFolioLineItem(
          db,
          tenantA.actor,
          tenantA.propId,
          firstLineId,
          "Correction test",
          "rev-test-1",
        ),
      );
      assert.equal(rev.lineItem.entry_type, "reversal");
      assert.equal(rev.lineItem.reverses_line_item_id, firstLineId.toString());

      // 8. Cross-tenant RLS isolation across all 6 S2-3 tables!
      await withActor(pool, tenantB.actor.id, async (db) => {
        for (const tbl of [
          "folios",
          "payment_intents",
          "refunds",
          "folio_line_items",
          "payment_events",
          "booking_outbox_events",
        ]) {
          const cnt = Number(
            (await db.query(`SELECT count(*)::int AS c FROM ${tbl}`)).rows[0].c,
          );
          assert.equal(cnt, 0, `Tenant B must see 0 rows in ${tbl}`);
        }
      });
    } finally {
      await pool.end();
    }
  },
);
