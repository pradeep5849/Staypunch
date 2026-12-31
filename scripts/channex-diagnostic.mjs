// Verify Channex's documented mixed-row HTTP 200 behavior. Use only the
// pinned synthetic resort. A valid row restates the current value.
import fixtures from "./channex-fixtures.json" with { type: "json" };
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
const {
  property: property_id,
  rooms: [{ base, breakfast }],
} = fixtures.resort;
const date = "2027-02-13";
async function request(values) {
  const query =
    "?filter[property_id]=" +
    property_id +
    "&filter[date]=" +
    date +
    "&filter[restrictions]=min_stay_arrival,stop_sell";
  const res = await fetch(
    "https://staging.channex.io/api/v1/restrictions" + (values ? "" : query),
    {
      method: values ? "POST" : "GET",
      redirect: "error",
      signal: AbortSignal.timeout(12000),
      headers: {
        "user-api-key": process.env.CHANNEX_STAGING_API_KEY,
        "content-type": "application/json",
      },
      body: values ? JSON.stringify({ values }) : undefined,
    },
  );
  console.log(values ? "POST" : "GET", "restrictions HTTP", res.status);
  const result = await res.json();
  if (values) {
    const warnings = result.meta?.warnings;
    console.log(
      "tasks",
      result.data?.length,
      "warnings",
      warnings?.length,
      "top-level errors",
      Boolean(result.errors),
    );
    for (const task of result.data ?? [])
      if (task.type === "task" && /^[a-f0-9-]{36}$/i.test(task.id))
        console.log("task", task.id);
    for (const w of warnings ?? [])
      console.log(
        "breakfast row",
        w.rate_plan_id === breakfast,
        "arrival error",
        Boolean(w.warning?.min_stay_arrival),
      );
    assert.equal(res.status, 200);
    assert.equal(result.data.length, 1);
    assert.equal(warnings.length, 1);
    assert.equal(warnings[0].rate_plan_id, breakfast);
    assert.ok(warnings[0].warning.min_stay_arrival.length);
  } else {
    assert.equal(res.status, 200);
    for (const [index, id] of [base, breakfast].entries()) {
      const row = result.data[id][date];
      assert.equal(row.min_stay_arrival, 2);
      assert.equal(row.stop_sell, Boolean(index));
    }
    console.log("Both plan states verified");
  }
}
try {
  await request();
  try {
    await request([
      { property_id, date, rate_plan_id: base, min_stay_arrival: 2 },
      { property_id, date, rate_plan_id: breakfast, min_stay_arrival: -2 },
    ]);
  } finally {
    await delay(4000);
    await request();
  }
} catch {
  console.error("Mixed-row check failed");
  process.exitCode = 1;
}
