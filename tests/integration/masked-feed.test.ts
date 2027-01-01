import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { Pool } from "pg";
import { databaseConfig } from "../../lib/database-config";
import { pool, transaction } from "../../lib/db";
import {
  pollRouteReservations,
  processChannelSyncOutbox,
} from "../../lib/s4/sync-engine";
import { resort } from "../../lib/s4/channex-staging";
import fixtures from "../../scripts/channex-fixtures.json";

test("offline mixed feed commits three clean reservations before revision ACKs", async (t) => {
  const db = new Pool(databaseConfig("migration"));
  t.after(async () => {
    await db.end();
    await pool().end();
  });
  const env = { ...process.env };
  delete env.GITHUB_ACTIONS;
  delete env.CHANNEX_STAGING_API_KEY;
  execFileSync(
    process.execPath,
    ["--import", "tsx", "scripts/channex-lifecycle.ts", "--seed"],
    { env, stdio: "pipe" },
  );
  const actor = (
    await db.query("SELECT * FROM users WHERE email='sp76@example.invalid'")
  ).rows[0];
  const {
    property: ext,
    rooms: [{ room, base }],
  } = fixtures.resort;
  const { id: route, property_id: pid } = (
    await db.query(
      "SELECT id,property_id FROM property_channel_routes WHERE external_property_id=$1",
      [ext],
    )
  ).rows[0];
  Object.assign(process.env, {
    CHANNEX_STAGING_ENABLED: "true",
    CHANNEX_STAGING_API_KEY: "offline",
    CHANNEX_STAGING_BINDING: JSON.stringify({
      propertyId: pid,
      routeId: route,
      externalPropertyId: ext,
      room,
      plans: { [base]: [50000, 100000] },
    }),
  });
  const guarantee = {
    card_number: "411111******1111",
    cvv: "***",
    card_type: "VI",
    expiration_date: "10/2020",
    cardholder_name: "Channex User",
  };
  const virtual = {
    ...guarantee,
    is_virtual: true,
    meta: {
      virtual_card_currency_code: "EUR",
      virtual_card_current_balance: "6755",
      virtual_card_decimal_places: "2",
      virtual_card_effective_date: "2020-09-12",
      virtual_card_expiration_date: "2021-09-12",
    },
  };
  const entries = [0, 1, 2].map((i) => ({
    id: randomUUID(),
    type: "booking_revision",
    attributes: {
      property_id: ext,
      booking_id: randomUUID(),
      status: "new",
      currency: "INR",
      amount: "8000.00",
      inserted_at: "2027-01-01T12:00:0" + i,
      customer: {
        name: "Example",
        surname: "Guest",
        mail: "offline" + i + "@example.invalid",
        phone: "+1202555012" + i,
      },
      rooms: [
        {
          room_type_id: room,
          rate_plan_id: base,
          checkin_date: "2027-02-20",
          checkout_date: "2027-02-22",
          occupancy: { adults: 2, children: 0, infants: 0 },
        },
      ],
      ...(i === 1 ? {} : { guarantee: i === 0 ? guarantee : virtual }),
    },
  }));
  const logs: unknown[] = [];
  for (const method of ["log", "error", "warn", "info", "debug"] as const)
    t.mock.method(console, method, (...args: unknown[]) => {
      logs.push(args);
    });
  const acks: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string) => {
    if (url.includes("/properties/"))
      return Response.json({ data: { id: ext, attributes: resort } });
    if (url.includes("/feed?")) return Response.json({ data: entries });
    if (url.endsWith("/ack")) {
      acks.push(url.split("/").at(-2)!);
      return Response.json({ meta: { message: "Success" } });
    }
    return Response.json({ data: entries.find((e) => url.endsWith(e.id)) });
  });
  const poll = () =>
    transaction(actor.id, (c) => pollRouteReservations(c, actor, pid, route));
  assert.deepEqual(
    (await poll()).outcomes.map((o) => o.outcome),
    entries.map(() => "applied"),
  );
  assert.deepEqual(
    (await poll()).outcomes.map((o) => o.outcome),
    entries.map(() => "duplicate_ignored"),
  );
  assert.equal(acks.length, 0);
  const ids = entries.map((e) => e.id).sort();
  assert.equal(
    (
      await db.query(
        "SELECT id FROM reservations WHERE property_id=$1 AND status='confirmed'",
        [pid],
      )
    ).rowCount,
    entries.length,
  );
  assert.deepEqual(
    (
      await db.query(
        "SELECT payload->>'revisionId' AS rev FROM channel_sync_outbox WHERE route_id=$1 AND operation_type='reservation_ack' AND status='pending'",
        [route],
      )
    ).rows
      .map((r) => r.rev)
      .sort(),
    ids,
  );
  const result = await transaction(actor.id, (c) =>
    processChannelSyncOutbox(c, actor, { propertyId: pid, routeId: route }),
  );
  assert.deepEqual(
    result.items.map((i) => i.status),
    entries.map(() => "succeeded"),
  );
  assert.deepEqual(acks.sort(), ids);
  const markers =
    /guarantee|virtual_card_|card_type|2020-09-12|2021-09-12|Channex User|411111\*|10\/2020|card_number|cardholder_name|\bcvv\b|expiration_date|is_virtual|\*\*\*/i;
  for (const table of [
    "guests",
    "reservations",
    "reservation_rooms",
    "channel_inbound_webhooks",
    "external_reservation_refs",
    "channel_sync_outbox",
    "audit_logs",
  ]) {
    const rows = (
      await db.query(
        "SELECT * FROM " +
          table +
          (table === "audit_logs"
            ? " WHERE actor_id=$1"
            : table === "guests"
              ? " WHERE primary_property_id=$1"
              : " WHERE property_id=$1"),
        [table === "audit_logs" ? actor.id : pid],
      )
    ).rows;
    assert.ok(rows.length, table);
    assert.equal(markers.test(JSON.stringify(rows)), false, table);
  }
  assert.equal(markers.test(JSON.stringify(logs)), false);
});
