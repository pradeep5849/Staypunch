import { pool } from "../../lib/db";
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { databaseConfig } from "../../lib/database-config";
import { recoverOnce } from "../../lib/s4/staging-recovery";
import {
  pauseStaging,
  legJournal,
  reserveStaging,
  retryAfterSeconds,
} from "../../lib/s4/staging-coordination";
import { resort } from "../../lib/s4/channex-staging";

test("shared rolling property quotas, date Retry-After and crash safety", async () => {
  const property = randomUUID();
  const slots = await Promise.all(
    Array.from({ length: 12 }, () =>
      reserveStaging("ari_availability", property),
    ),
  );
  assert.equal(slots.filter((n) => n === 0).length, 8);
  assert.equal(await reserveStaging("ari_restrictions", property), 0);
  assert.equal(retryAfterSeconds("Thu, 01 Jan 1970 00:02:00 GMT", 1000), 119);
  assert.equal(retryAfterSeconds("invalid"), 0);
  const journal = legJournal(property, randomUUID(), "availability");
  await journal.record("started");
  await assert.rejects(journal.last(), /uncertain/);
});

test("browserless recovery retains partial receipts, orders delayed edits and drains revision ACKs", async (t) => {
  const db = new Pool(databaseConfig("migration"));
  t.after(async () => {
    await db.end();
    await pool().end();
  });
  const actor = randomUUID(),
    org = randomUUID(),
    propertyId = randomUUID(),
    routeId = randomUUID(),
    externalPropertyId = randomUUID(),
    room = randomUUID(),
    rate = randomUUID(),
    booking = randomUUID(),
    revisionId = randomUUID();
  await db.query(
    "INSERT INTO users(id,email,name,password_hash,email_verified_at) VALUES($1,$2,'Worker','disabled',now())",
    [actor, actor + "@example.invalid"],
  );
  await db.query(
    "INSERT INTO organizations(id,name,owner_id) VALUES($1,'Test',$2)",
    [org, actor],
  );
  await db.query(
    "INSERT INTO properties(id,organization_id,name,type,status,currency_code,timezone) VALUES($1,$2,$3,'resort','active','INR','Asia/Kolkata')",
    [propertyId, org, resort.title],
  );
  await db.query(
    "INSERT INTO memberships(property_id,user_id,role) VALUES($1,$2,'owner')",
    [propertyId, actor],
  );
  await db.query(
    "INSERT INTO connectivity_providers(id,name,provider_kind,sandbox_enabled) VALUES('channex-staging','Channex staging','third_party_aggregator',true) ON CONFLICT DO NOTHING",
  );
  await db.query(
    "INSERT INTO property_channel_routes(id,property_id,channel_id,connectivity_provider_id,environment_mode,route_status,external_property_id) VALUES($1,$2,'booking-com','channex-staging','sandbox','active_sandbox',$3)",
    [routeId, propertyId, externalPropertyId],
  );
  await db.query(
    "INSERT INTO provider_credentials(property_id,route_id,connectivity_provider_id,storage_mode,credential_label,vault_reference,secret_fingerprint) VALUES($1,$2,'channex-staging','vault_ref','staging','CHANNEX_STAGING_API_KEY',repeat('0',64))",
    [propertyId, routeId],
  );
  Object.assign(process.env, {
    CHANNEX_STAGING_ENABLED: "true",
    CHANNEX_STAGING_ACTOR_ID: actor,
    CHANNEX_STAGING_API_KEY: "fixture",
    CHANNEX_STAGING_BINDING: JSON.stringify({
      propertyId,
      routeId,
      externalPropertyId,
      room,
      plans: { [rate]: [1, 2] },
    }),
  });
  const day = "2027-02-20";
  async function enqueue(op: string, amount: number) {
    const key = randomUUID();
    const payload = amount
      ? {
          scope: amount === 100 ? "full" : "restrictions",
          idempotencyKey: key,
          horizonStart: day,
          horizonEnd: day,
          instructions: [
            {
              externalRoomId: room,
              externalRateId: rate,
              stayDate: day,
              availableUnits: 3,
              currencyCode: "INR",
              rateMinor: String(amount),
            },
          ],
        }
      : { externalReservationId: booking, revisionId };
    await db.query(
      "INSERT INTO channel_sync_outbox(property_id,route_id,channel_id,connectivity_provider_id,operation_type,idempotency_key,payload,payload_sha256) VALUES($1,$2,'booking-com','channex-staging',$3,$4,$5,repeat('a',64))",
      [propertyId, routeId, op, key, payload],
    );
  }
  await enqueue("ari_full_sync", 100);
  await enqueue("ari_restrictions", 200);
  await enqueue("reservation_ack", 0);
  const sent: string[] = [];
  const first = randomUUID();
  let failed = false;
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    if (url.includes("/properties/"))
      return Response.json({
        data: { id: externalPropertyId, attributes: resort },
      });
    if (url.endsWith("/ack")) {
      sent.push(url.split("/").at(-2)!);
      return Response.json({ meta: { message: "Success" } });
    }
    if (url.includes("/booking_revisions/"))
      return Response.json({
        data: {
          id: revisionId,
          type: "booking_revision",
          attributes: {
            property_id: externalPropertyId,
            booking_id: booking,
            status: "cancelled",
            amount: "1.00",
            currency: "INR",
            inserted_at: "2027-01-01T12:00:00",
            customer: {
              name: "Test",
              surname: "Guest",
              mail: "guest@example.invalid",
              phone: "0000000000",
            },
            rooms: [
              {
                room_type_id: room,
                rate_plan_id: rate,
                checkin_date: day,
                checkout_date: "2027-02-21",
                occupancy: { adults: 2, children: 0, infants: 0 },
              },
            ],
          },
        },
      });
    const stock = url.endsWith("/availability");
    sent.push(
      stock
        ? "stock"
        : String(JSON.parse(String(init.body)).values[0].rates[0].rate),
    );
    if (!stock && !failed) {
      failed = true;
      return new Response(null, { status: 503 });
    }
    return Response.json({
      data: [{ id: stock ? first : randomUUID(), type: "task" }],
    });
  });
  assert.equal((await recoverOnce())?.items[0].status, "retry_scheduled");
  await Promise.all([recoverOnce(), recoverOnce()]);
  assert.deepEqual(sent, ["stock", "100", revisionId]);
  await db.query(
    "UPDATE channel_sync_outbox SET next_retry_at=now() WHERE route_id=$1 AND status='retry_scheduled'",
    [routeId],
  );
  assert.equal(
    (await recoverOnce())?.items[0].providerMessageId?.split(",")[0],
    first,
  );
  await recoverOnce();
  assert.deepEqual(sent, ["stock", "100", revisionId, "100", "200"]);
  assert.equal((await recoverOnce())?.processedCount, 0);
  await pauseStaging(125);
  try {
    await pauseStaging(1);
    assert.ok((await reserveStaging("ari_restrictions", randomUUID())) >= 120);
  } finally {
    await db.query(
      "UPDATE rate_limits SET expires_at=now() WHERE key='channex:staging:cooldown'",
    );
  }
});
