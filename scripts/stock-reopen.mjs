// One reversible synthetic availability change. No restriction writes.
import { readFileSync } from "node:fs";
import { strict as assert } from "node:assert";
import { setTimeout as sleep } from "node:timers/promises";
const { hotel: h } = JSON.parse(
  readFileSync(new URL("./channex-fixtures.json", import.meta.url), "utf8"),
);
const day = "2027-11-25",
  room = h.rooms[1],
  control = h.rooms[0];
const q =
  "?filter[property_id]=" +
  h.property +
  "&filter[date][gte]=" +
  day +
  "&filter[date][lte]=" +
  day;
async function api(path, body) {
  const r = await fetch("https://staging.channex.io/api/v1/" + path, {
    method: body ? "POST" : "GET",
    headers: {
      "user-api-key": process.env.CHANNEX_STAGING_API_KEY,
      "Content-Type": "application/json",
    },
    redirect: "error",
    signal: AbortSignal.timeout(10000),
    body: JSON.stringify(body),
  });
  assert(r.ok);
  return r.json();
}
async function read() {
  const a = (await api("availability" + q)).data;
  const r = (await api("restrictions" + q + "&filter[restrictions]=stop_sell"))
    .data;
  const stops = (x) => [x.base, x.breakfast].map((id) => r[id][day].stop_sell);
  assert.equal(a[control.room][day], 8);
  assert.deepEqual(stops(control), [false, false]);
  const result = [a[room.room][day], ...stops(room)];
  assert(
    Number.isInteger(result[0]) &&
      result.slice(1).every((v) => typeof v === "boolean"),
  );
  console.log("Double units BAR BB", ...result);
  return result;
}
async function set(availability) {
  const result = await api("availability", {
    values: [
      {
        property_id: h.property,
        room_type_id: room.room,
        date: day,
        availability,
      },
    ],
  });
  for (const obj of [
    result,
    result.meta,
    result.data[0],
    result.data[0].attributes,
  ]) {
    if (obj)
      assert(
        !obj.error &&
          !obj.warning &&
          !obj.errors?.length &&
          !obj.warnings?.length,
      );
  }
  assert(result.data.length === 1 && result.data[0].type === "task");
  assert.match(
    result.data[0].id,
    /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i,
  );
  console.log("Stock task", availability, result.data[0].id);
  for (let i = 0; i < 5; i++) {
    await sleep(3000);
    const s = await read();
    if (s[0] === availability) return s;
  }
  throw Error();
}
try {
  assert(
    process.env.GITHUB_RUN_ATTEMPT === "1" &&
      process.env.GITHUB_REF === "refs/heads/feat/channex-real-staging",
  );
  const p = (await api("properties/" + h.property)).data;
  assert(
    p.id === h.property &&
      p.attributes.title === "StayPunch360 Certification Hotel" &&
      p.attributes.currency === "USD",
  );
  assert.deepEqual(await read(), [4, false, false]);
  try {
    await set(0);
    await sleep(3000);
    assert.equal((await read())[0], 0);
  } finally {
    await set(4);
    await sleep(3000);
    assert.deepEqual(await read(), [4, false, false]);
    console.log("Restored original state");
  }
} catch {
  console.error(
    "Stock probe incomplete. Inspect readback before further changes.",
  );
  process.exitCode = 1;
}
