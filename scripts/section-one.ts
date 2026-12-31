import assert from "node:assert/strict";
import { z } from "zod";
import { hotelTitle } from "../lib/s4/channex-staging";
import type { AriPushBatch } from "../lib/s4/adapter-interface";
import fixtures from "./channex-fixtures.json" with { type: "json" };
export const { hotel } = fixtures;
// Runner time when both accepted task IDs were displayed, rounded UP.
export const previous = "2026-12-30T17:10:08Z";
export const priorTasks = [
  "377c36c6-8874-4349-9f0b-cf4e47c045c1",
  "7e18969c-4db5-4ff6-ac8d-99c683a921f6",
];
export function sectionWindow(response: unknown, now = Date.now()) {
  assert(now >= Date.parse(previous) + 86400000);
  const { timezone, settings } = z
    .object({
      data: z.object({
        id: z.literal(hotel.property),
        attributes: z.object({
          title: z.literal(hotelTitle),
          currency: z.literal("USD"),
          property_type: z.literal("hotel"),
          timezone: z.literal("Asia/Kolkata"),
          settings: z.object({
            state_length: z.number().int().min(500).max(730),
          }),
        }),
      }),
    })
    .parse(response).data.attributes;
  const start = new Intl.DateTimeFormat("sv-SE", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
  const days = Array.from({ length: 500 }, (_, i) =>
    new Date(Date.parse(start + "T00:00:00Z") + i * 86400000)
      .toISOString()
      .slice(0, 10),
  );
  return {
    start,
    end: days[499],
    days,
    timezone,
    stateLength: settings.state_length,
  };
}
export const receipt = z.object({
  id: z.string().regex(/^[1-9]\d*$/),
  key: z.string().regex(/^ari-ui-/),
  hash: z.string().regex(/^[a-f0-9]{64}$/),
  tasks: z
    .tuple([z.string().uuid(), z.string().uuid()])
    .refine(
      (ids) => ids[0] !== ids[1] && ids.every((id) => !priorTasks.includes(id)),
    ),
});
type Window = ReturnType<typeof sectionWindow>;
export function validateBatch(
  batch: AriPushBatch,
  window: Window,
  key: string,
) {
  assert(
    batch.scope === "full" &&
      batch.idempotencyKey === key &&
      batch.horizonStart === window.start &&
      batch.horizonEnd === window.end,
  );
  assert.equal(batch.instructions.length, 2000);
  const missing = new Set(
    hotel.rooms.flatMap((r) =>
      [r.base, r.breakfast].flatMap((p) =>
        window.days.map((d) => [r.room, p, d].join("/")),
      ),
    ),
  );
  const stock = new Map<string, number>();
  for (const r of batch.instructions) {
    assert(
      missing.delete(
        [r.externalRoomId, r.externalRateId, r.stayDate].join("/"),
      ),
    );
    const slot = r.externalRoomId + "/" + r.stayDate;
    assert(
      Number.isInteger(r.availableUnits) &&
        r.availableUnits >= 0 &&
        (!stock.has(slot) || stock.get(slot) === r.availableUnits),
    );
    stock.set(slot, r.availableUnits);
    assert(
      r.currencyCode === "USD" &&
        Number.isSafeInteger(Number(r.rateMinor)) &&
        Number(r.rateMinor) > 0,
    );
  }
  assert.equal(stock.size, 1000);
  assert.equal(missing.size, 0);
}
export const fields =
  "rate,min_stay_arrival,max_stay,closed_to_arrival,closed_to_departure,stop_sell";
export function compareWindow(
  batch: AriPushBatch,
  first: string,
  last: string,
  inventory: Record<string, Record<string, number>>,
  rates: Record<string, Record<string, Record<string, unknown>>>,
) {
  const failures: Record<string, number> = {};
  const seen = new Set<string>();
  let plans = 0;
  const fail = (key: string) => {
    failures[key] = (failures[key] ?? 0) + 1;
  };
  for (const row of batch.instructions) {
    const d = row.stayDate;
    if (d < first || d > last) continue;
    const slot = row.externalRoomId + d;
    if (!seen.has(slot)) {
      seen.add(slot);
      if (inventory[row.externalRoomId]?.[d] !== row.availableUnits)
        fail("availability");
    }
    plans++;
    const actual = rates[row.externalRateId!]?.[d];
    if (!actual) {
      fail("missingPlanDay");
      continue;
    }
    const price = actual.rate;
    if (
      !(typeof price === "string" || typeof price === "number") ||
      !/^\d+(\.\d{1,2})?$/.test(String(price)) ||
      Math.round(Number(price) * 100) !== Number(row.rateMinor)
    )
      fail("rate");
    for (const [field, want] of Object.entries({
      min_stay_arrival: row.minLos ?? 1,
      max_stay: row.maxLos ?? 0,
      closed_to_arrival: row.closedToArrival ?? false,
      closed_to_departure: row.closedToDeparture ?? false,
      stop_sell: row.stopSell ?? false,
    })) {
      if (actual[field] !== want) fail(field);
    }
  }
  return { rooms: seen.size, plans, failures };
}
