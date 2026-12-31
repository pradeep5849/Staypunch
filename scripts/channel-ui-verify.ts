import { fork } from "node:child_process";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import assert from "node:assert/strict";
import { pool, transaction } from "../lib/db";
import { bindingSchema, StagingClient } from "../lib/s4/channex-staging";
import type { AriPushBatch } from "../lib/s4/adapter-interface";
import fixtures from "./channex-fixtures.json" with { type: "json" };
const env = process.env;
assert(
  env.GITHUB_ACTIONS === "true" &&
    env.GITHUB_REF === "refs/heads/feat/channex-real-staging" &&
    new URL(env.DATABASE_URL!).hostname === "127.0.0.1" &&
    !env.MIGRATION_DATABASE_URL,
);
const binding = bindingSchema.parse(JSON.parse(env.CHANNEX_STAGING_BINDING!));
assert(binding.externalPropertyId === fixtures.hotel.property);
const client = new StagingClient(() => env.CHANNEX_STAGING_API_KEY!);
async function readback(stage: number) {
  const { propertyId, routeId, externalPropertyId } = binding;
  const actor = (
    await pool().query(
      "SELECT id FROM users WHERE email='sp76@example.invalid'",
    )
  ).rows[0];
  const batch: AriPushBatch = await transaction(
    actor.id,
    async (db) =>
      (
        await db.query(
          "SELECT payload FROM channel_sync_outbox WHERE property_id=$1 AND route_id=$2 ORDER BY id DESC LIMIT 1",
          [propertyId, routeId],
        )
      ).rows[0].payload,
  );
  const q =
    "?filter[property_id]=" +
    externalPropertyId +
    "&filter[date][gte]=" +
    batch.horizonStart +
    "&filter[date][lte]=" +
    batch.horizonEnd;
  const fields =
    "rate,min_stay_arrival,max_stay,closed_to_arrival,closed_to_departure,stop_sell";
  for (let i = 0; i < 4; i++) {
    await delay(3500);
    const inventory =
      batch.scope === "restrictions"
        ? null
        : (
            (await client.request("availability" + q)) as {
              data: Record<string, Record<string, number>>;
            }
          ).data;
    const prices =
      batch.scope === "availability"
        ? null
        : (
            (await client.request(
              "restrictions" + q + "&filter[restrictions]=" + fields,
            )) as {
              data: Record<string, Record<string, Record<string, unknown>>>;
            }
          ).data;
    const failures = new Set<string>();
    for (const row of batch.instructions) {
      if (
        inventory &&
        inventory[row.externalRoomId]?.[row.stayDate] !== row.availableUnits
      )
        failures.add("availability");
      if (prices) {
        const actual = prices[row.externalRateId!]?.[row.stayDate];
        for (const [key, value] of Object.entries({
          rate: Number(row.rateMinor) / 100,
          min_stay_arrival: row.minLos ?? 1,
          max_stay: row.maxLos ?? 0,
          closed_to_arrival: row.closedToArrival,
          closed_to_departure: row.closedToDeparture,
          stop_sell: row.stopSell,
        })) {
          if ((key === "rate" ? Number(actual?.rate) : actual?.[key]) !== value)
            failures.add(key);
        }
      }
    }
    console.log(
      "UI evidence",
      stage,
      "compared",
      batch.instructions.length,
      "mismatches",
      Array.from(failures).join(",") || "none",
    );
    if (!failures.size) return true;
  }
  return false;
}
const browser = fork("scripts/channel-ui-check.mjs", [], {
  execArgv: [],
  env: {
    NODE_ENV: "test",
    GITHUB_ACTIONS: "true",
    FIXTURE_PASSWORD: env.FIXTURE_PASSWORD,
    HOME: env.HOME,
    PATH: env.PATH,
  },
});
let failed = false;
browser.on("message", async (stage) => {
  try {
    if (!(await readback(Number(stage)))) failed = true;
  } catch {
    console.log("UI stopped readback", Number(stage));
    failed = true;
  }
  if (browser.connected) browser.send("next");
});
const [code] = await once(browser, "exit");
await pool().end();
if (code !== 0 || failed) process.exitCode = 1;
