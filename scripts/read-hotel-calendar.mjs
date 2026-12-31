// Read-only diagnostics, independent of the Section 1 acceptance check.
import { readFileSync } from "node:fs";
import { strict as assert } from "node:assert";
const { hotel } = JSON.parse(
  readFileSync(new URL("./channex-fixtures.json", import.meta.url), "utf8"),
);
async function get(path) {
  const response = await fetch("https://staging.channex.io/api/v1/" + path, {
    headers: { "user-api-key": process.env.CHANNEX_STAGING_API_KEY },
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  });
  console.log("Diagnostic GET", path.split(/[/?]/)[0], response.status);
  assert(response.ok);
  return (await response.json()).data;
}
try {
  const p = await get("properties/" + hotel.property);
  assert(
    p.id === hotel.property &&
      p.attributes.title === "StayPunch360 Certification Hotel" &&
      p.attributes.currency === "USD",
  );
  const { timezone, settings } = p.attributes;
  assert(timezone === "Asia/Kolkata");
  console.log(
    "Hotel timezone",
    timezone,
    "state_length",
    Number(settings?.state_length),
  );
  const query =
    "?filter[property_id]=" +
    hotel.property +
    "&filter[date][gte]=2027-11-24&filter[date][lte]=2027-11-26";
  const stock = await get("availability" + query);
  const rates = await get(
    "restrictions" + query + "&filter[restrictions]=stop_sell",
  );
  for (const [i, room] of hotel.rooms.entries()) {
    for (const day of ["2027-11-24", "2027-11-25", "2027-11-26"]) {
      const units = stock[room.room]?.[day];
      const stops = [room.base, room.breakfast].map(
        (id) => rates[id]?.[day]?.stop_sell,
      );
      assert(
        Number.isInteger(units) && stops.every((v) => typeof v === "boolean"),
      );
      console.log(
        "Historical stock",
        i ? "Double" : "Twin",
        day,
        units,
        "BAR/BB stop_sell",
        ...stops,
      );
    }
  }
  assert(
    Number.isInteger(settings.state_length) && settings.state_length >= 500,
  );
} catch {
  console.error("Hotel diagnostic incomplete");
  process.exitCode = 1;
}
