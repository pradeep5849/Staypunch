import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { once } from "node:events";
import { setTimeout as wait } from "node:timers/promises";
import { pool, transaction } from "../lib/db";
import { bindingSchema, StagingClient } from "../lib/s4/channex-staging";
import {
  hotel,
  receipt,
  sectionWindow,
  validateBatch,
  compareWindow,
  fields,
} from "./section-one";
const env = process.env;
let phase = "isolation";
try {
  assert(
    env.GITHUB_ACTIONS === "true" &&
      env.GITHUB_RUN_ATTEMPT === "1" &&
      env.GITHUB_REF === "refs/heads/feat/channex-real-staging" &&
      !env.MIGRATION_DATABASE_URL &&
      !env.TEST_DATABASE_OWNER_URL &&
      env.DATABASE_URL === env.TEST_DATABASE_URL &&
      new URL(env.DATABASE_URL!).hostname === "127.0.0.1",
  );
  const binding = bindingSchema.parse(JSON.parse(env.CHANNEX_STAGING_BINDING!));
  const { propertyId, routeId, externalPropertyId } = binding;
  assert(externalPropertyId === hotel.property);
  for (const room of hotel.rooms)
    for (const plan of [room.base, room.breakfast])
      assert(binding.hotelRates?.[plan].room === room.room);
  phase = "property and cooldown";
  const client = new StagingClient(() => env.CHANNEX_STAGING_API_KEY!);
  const window = sectionWindow(
    await client.request("properties/" + externalPropertyId),
  );
  console.log(
    "Section 1 property",
    window.timezone,
    window.stateLength,
    window.start,
    window.end,
  );
  const actor = (
    await pool().query(
      "SELECT id FROM users WHERE email='sp76@example.invalid'",
    )
  ).rows[0];
  await transaction(actor.id, async (db) => {
    assert.equal(
      (
        await db.query(
          "SELECT id FROM channel_sync_outbox WHERE property_id=$1 AND route_id=$2",
          [propertyId, routeId],
        )
      ).rowCount,
      0,
    );
  });
  phase = "browser";
  const browser = fork(
    "scripts/section-one-browser.mjs",
    [window.start, window.end],
    {
      execArgv: [],
      env: {
        NODE_ENV: "test",
        GITHUB_ACTIONS: "true",
        FIXTURE_PASSWORD: env.FIXTURE_PASSWORD,
        HOME: env.HOME,
        PATH: env.PATH,
      },
    },
  );
  const messages: unknown[] = [];
  browser.on("message", (m) => messages.push(m));
  const [code] = await once(browser, "exit");
  assert(code === 0 && messages.length === 1);
  const proof = receipt.parse(messages[0]);
  console.log(
    "Section 1 accepted",
    new Date().toISOString(),
    proof.id,
    proof.hash,
    ...proof.tasks,
  );
  phase = "receipt and outbox";
  const batch = await transaction(actor.id, async (db) => {
    const result = await db.query(
      `SELECT payload FROM channel_sync_outbox WHERE property_id=$1 AND route_id=$2 AND id=$3 AND idempotency_key=$4 AND payload_sha256=$5 AND provider_message_id=$6 AND horizon_start=$7 AND horizon_end=$8 AND operation_type='ari_full_sync' AND connectivity_provider_id='channex-staging' AND status='succeeded' AND attempt_count=1 AND processed_at IS NOT NULL AND last_http_status BETWEEN 200 AND 299`,
      [
        propertyId,
        routeId,
        proof.id,
        proof.key,
        proof.hash,
        proof.tasks.join(","),
        window.start,
        window.end,
      ],
    );
    assert.equal(result.rowCount, 1);
    return result.rows[0].payload;
  });
  validateBatch(batch, window, proof.key);
  phase = "readback";
  let failed = false;
  for (let start = 0; start < 500; start += 100) {
    const first = window.days[start],
      last = window.days[start + 99];
    const q =
      "?filter[property_id]=" +
      externalPropertyId +
      "&filter[date][gte]=" +
      first +
      "&filter[date][lte]=" +
      last;
    for (let attempt = 1; attempt <= 4; attempt++) {
      if (start === 0 || attempt > 1) await wait(4000);
      const stock = (await client.request("availability" + q)) as {
        data: Parameters<typeof compareWindow>[3];
      };
      const rates = (await client.request(
        "restrictions" + q + "&filter[restrictions]=" + fields,
      )) as { data: Parameters<typeof compareWindow>[4] };
      const result = compareWindow(batch, first, last, stock.data, rates.data);
      console.log("Section 1 comparison", first, last, JSON.stringify(result));
      assert(result.rooms === 200 && result.plans === 400);
      if (!Object.keys(result.failures).length) break;
      if (attempt === 4) failed = true;
    }
  }
  assert(!failed);
  console.log("Section 1 verified 1000 room-days and 2000 plan-days");
} catch {
  console.error("Section 1 stopped at", phase);
  process.exitCode = 1;
} finally {
  await pool().end();
}
