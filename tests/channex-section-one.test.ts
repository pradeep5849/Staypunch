import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import {
  hotel,
  sectionWindow,
  validateBatch,
  compareWindow,
  receipt,
  priorTasks,
} from "../scripts/section-one";
const property = {
  data: {
    id: hotel.property,
    attributes: {
      title: "StayPunch360 Certification Hotel",
      timezone: "Asia/Kolkata",
      currency: "USD",
      property_type: "hotel",
      settings: { state_length: 500 },
    },
  },
};
const window = sectionWindow(property, Date.parse("2026-12-31T18:30:00Z"));
test("Section 1 enforces cooldown, inventory length and hotel date across midnight", () => {
  assert.throws(() =>
    sectionWindow(property, Date.parse("2026-12-31T17:10:07Z")),
  );
  assert.equal(
    sectionWindow(property, Date.parse("2026-12-31T17:10:08Z")).start,
    "2026-12-31",
  );
  assert.equal(window.start, "2027-01-01");
  assert.equal(window.end, "2028-05-14");
  const bad = structuredClone(property);
  bad.data.attributes.settings.state_length = 499;
  assert.throws(() => sectionWindow(bad, Date.parse("2027-01-01")));
  bad.data.attributes.settings.state_length = 500;
  bad.data.attributes.timezone = "UTC";
  assert.throws(() => sectionWindow(bad, Date.parse("2027-01-01")));
});
test("Section 1 rejects stale receipts, duplicates and incomplete or unrelated full batches", () => {
  const proof = {
    id: "1",
    hash: "a".repeat(64),
    key: "ari-ui-" + randomUUID(),
    tasks: [randomUUID(), randomUUID()],
  };
  receipt.parse(proof);
  for (const tasks of [
    priorTasks,
    [proof.tasks[0]],
    [proof.tasks[0], proof.tasks[0]],
  ])
    assert(!receipt.safeParse({ ...proof, tasks }).success);
  const instructions = hotel.rooms.flatMap((room) =>
    [room.base, room.breakfast].flatMap((externalRateId) =>
      window.days.map((stayDate) => ({
        stayDate,
        externalRateId,
        externalRoomId: room.room,
        currencyCode: "USD",
        rateMinor: "12345",
        availableUnits: 0,
        stopSell: false,
      })),
    ),
  );
  const batch = {
    scope: "full" as const,
    horizonStart: window.start,
    horizonEnd: window.end,
    idempotencyKey: proof.key,
    instructions,
  };
  validateBatch(batch, window, proof.key);
  assert.throws(() => validateBatch(batch, window, "wrong"));
  assert.throws(() =>
    validateBatch(
      { ...batch, instructions: instructions.slice(1) },
      window,
      proof.key,
    ),
  );
  assert.throws(() =>
    validateBatch(
      { ...batch, instructions: [instructions[1], ...instructions.slice(1)] },
      window,
      proof.key,
    ),
  );
  const data = {
    rate: "123.45",
    stop_sell: false,
    closed_to_arrival: false,
    closed_to_departure: false,
    min_stay_arrival: 1,
    max_stay: 0,
  };
  const rates = Object.fromEntries(
    hotel.rooms.flatMap((room) =>
      [room.base, room.breakfast].map((id) => [
        id,
        { [window.start]: { ...data } },
      ]),
    ),
  );
  const stock = Object.fromEntries(
    hotel.rooms.map((room) => [room.room, { [window.start]: 0 }]),
  );
  const read = () =>
    compareWindow(batch, window.start, window.start, stock, rates);
  assert.deepEqual(read(), { rooms: 2, plans: 4, failures: {} });
  rates[hotel.rooms[1].base][window.start].stop_sell = true;
  delete stock[hotel.rooms[0].room];
  assert.deepEqual(read().failures, { availability: 1, stop_sell: 1 });
});
test("Section 1 workflow cannot fall through to later staff scenarios or the CSV", () => {
  const workflow = readFileSync(
    ".github/workflows/manual-channex-staging.yml",
    "utf8",
  );
  assert.match(workflow, /scripts\/verify-section-one.ts/);
  assert.doesNotMatch(workflow, /scripts\/channel-ui-verify/);
  for (const path of [
    "verify-section-one.ts",
    "section-one-browser.mjs",
    "section-one.ts",
    "read-hotel-calendar.mjs",
  ])
    assert.doesNotMatch(
      readFileSync("scripts/" + path, "utf8"),
      /\.csv|channel-ui-check|Save channel changes|ORDER BY id DESC/i,
    );
});
