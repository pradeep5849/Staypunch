import fixtures from "./channex-fixtures.json" with { type: "json" };
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
const {
  property: property_id,
  rooms: [{ room, base, breakfast }],
} = fixtures.resort;
const day = "2027-02-13";
const query = "?filter[property_id]=" + property_id + "&filter[date]=" + day;
const safeId = (v) => (/^[a-f0-9-]{36}$/i.test(v) ? v : "not-uuid");
async function call(path, body) {
  const r = await fetch("https://staging.channex.io/api/v1/" + path, {
    method: body ? "POST" : "GET",
    headers: {
      "user-api-key": process.env.CHANNEX_STAGING_API_KEY,
      "Content-Type": "application/json",
    },
    redirect: "error",
    signal: AbortSignal.timeout(12000),
    body: body && JSON.stringify(body),
  });
  console.log(path.split("?")[0], r.status);
  const result = await r.json();
  if (body || !r.ok) {
    const { meta, data, errors } = result;
    const tasks = Array.isArray(data)
      ? data.filter((x) => x.type === "task").map((x) => safeId(x.id))
      : [];
    const warnings = meta?.warnings;
    console.log(
      "receipt",
      tasks.join(","),
      "warnings",
      Array.isArray(warnings) ? warnings.length : typeof warnings,
      "errors",
      Boolean(errors),
      "data count",
      data?.length,
    );
    for (const row of [
      ...(Array.isArray(warnings) ? warnings : []),
      errors,
    ].filter(Boolean)) {
      const fields = Object.keys(row.warning ?? row.details ?? {}).filter((k) =>
        /^[a-z_]{1,30}$/.test(k),
      );
      console.log(
        "row",
        safeId(row.rate_plan_id),
        "fields",
        fields.join(","),
        "reason",
        JSON.stringify(row)
          .match(
            /is invalid|can't be blank|is required|is not allowed|does not exist|must be greater than or equal to [01]|must be less than or equal to \d+|not found/g,
          )
          ?.slice(0, 6),
      );
    }
    if (
      !r.ok ||
      errors ||
      warnings?.length ||
      !tasks.length ||
      tasks.includes("not-uuid")
    )
      process.exitCode = 1;
  }
  return result.data;
}
async function read() {
  const rows = await call(
    "restrictions" +
      query +
      "&filter[restrictions]=rate,min_stay_arrival,min_stay_through,stop_sell",
  );
  return [base, breakfast]
    .map((id, i) => {
      const r = rows[id][day];
      console.log(
        i ? "breakfast" : "base",
        Number(r.rate),
        Number(r.min_stay_arrival),
        Number(r.min_stay_through),
        r.stop_sell === true,
      );
      return r.min_stay_arrival === 2 && r.stop_sell === Boolean(i);
    })
    .every(Boolean);
}
try {
  const app = (
    await call("applications/installed?filter[property_id]=" + property_id)
  )?.find(
    (x) =>
      x.attributes.property_id === property_id &&
      x.attributes.application_code === "booking_crs",
  );
  console.log("CRS installed", Boolean(app));
  const current = await call("availability" + query);
  assert.equal(current[room][day], 4);
  await call("availability", {
    values: [{ property_id, room_type_id: room, date: day, availability: 4 }],
  });
  if (!(await read())) {
    const values = [base, breakfast].map((rate_plan_id, i) => ({
      property_id,
      rate_plan_id,
      date: day,
      min_stay_arrival: 2,
      stop_sell: Boolean(i),
      rates: [2, 3, 4].map((occupancy) => ({
        occupancy,
        rate: 400000 + 60000 * i + (occupancy - 2) * 50000,
      })),
    }));
    await call("restrictions", { values });
    await delay(4500);
    if (!(await read())) {
      await call("restrictions", {
        values: values.map(
          ({ property_id, rate_plan_id, min_stay_arrival, stop_sell }) => ({
            property_id,
            rate_plan_id,
            date_from: day,
            date_to: day,
            min_stay_arrival,
            stop_sell,
          }),
        ),
      });
      await delay(4500);
      assert.ok(await read());
    }
  }
} catch {
  console.error("Staging diagnostic stopped");
  process.exitCode = 1;
}
