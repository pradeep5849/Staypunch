// Read only. Expected ranges came from the disposable PMS outbox after
// the same ten browser saves. Later edits supersede the original full sync.
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const { hotel } = JSON.parse(
  readFileSync("scripts/channex-fixtures.json", "utf8"),
);
const ranges = readFileSync("scripts/hotel-calendar-expected.csv", "utf8")
  .trim()
  .split("\n")
  .slice(1)
  .map((r) => r.split(","));
const fields =
  "rate,min_stay_arrival,max_stay,closed_to_arrival,closed_to_departure,stop_sell";
const day = (i) =>
  new Date(Date.UTC(2027, 0, 1 + i)).toISOString().slice(0, 10);
async function get(path, a, b) {
  const r = await fetch(
    "https://staging.channex.io/api/v1/" +
      path +
      "?filter[property_id]=" +
      hotel.property +
      "&filter[date][gte]=" +
      day(a) +
      "&filter[date][lte]=" +
      day(b) +
      (path === "restrictions" ? "&filter[restrictions]=" + fields : ""),
    {
      redirect: "error",
      signal: AbortSignal.timeout(15000),
      headers: { "user-api-key": process.env.CHANNEX_STAGING_API_KEY },
    },
  );
  console.log("UI evidence GET", path, day(a), r.status);
  assert(r.ok);
  return (await r.json()).data;
}
try {
  for (let start = 0; start < 500; start += 100) {
    const stock = await get("availability", start, start + 99),
      rates = await get("restrictions", start, start + 99);
    const errors = new Map();
    for (let i = start; i < start + 100; i++)
      for (const room of hotel.rooms)
        for (const plan of [room.base, room.breakfast]) {
          const d = day(i);
          const row = ranges.find(
            ([a, b, id]) => d >= a && d <= b && id === plan,
          );
          assert(row);
          const actual = rates[plan]?.[d];
          const values = [
            stock[room.room]?.[d],
            Number(actual?.rate),
            ...fields
              .split(",")
              .slice(1)
              .map((k) => actual?.[k]),
          ];
          values.forEach((v, j) => {
            if (String(v) !== row[j + 3]) {
              const k = ("availability," + fields).split(",")[j];
              if (!errors.has(k))
                console.log(
                  "UI evidence first difference",
                  k,
                  d,
                  row[j + 3],
                  typeof v === "number" || typeof v === "boolean"
                    ? v
                    : "missing",
                );
              errors.set(k, 1 + (errors.get(k) || 0));
            }
          });
        }
    console.log(
      "UI evidence",
      day(start),
      day(start + 99),
      "400 checks",
      JSON.stringify(Object.fromEntries(errors)),
    );
    if (errors.size) process.exitCode = 1;
  }
} catch {
  console.error("UI stopped during GET");
  process.exitCode = 1;
}
