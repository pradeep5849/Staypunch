import { z } from "zod";
import { audit, transaction } from "../db";
import { rateLimit } from "../security";
import { StagingClient, Failure, resort } from "./channex-staging";

const id = z.string().uuid();
const reference = z.object({ data: z.object({ id }) });
const resource = z.object({
  id,
  attributes: z.record(z.string(), z.unknown()),
  relationships: z
    .object({ property: reference.optional(), room_type: reference.optional() })
    .optional(),
});
const collection = z.object({
  data: z.array(resource),
  meta: z.object({ total: z.number() }),
});
const hotel = {
  ...resort,
  title: "StayPunch360 Certification Hotel",
  currency: "USD",
  property_type: "hotel",
};
export const actionSchema = z
  .object({
    action: z.enum([
      "check",
      "resort",
      "hotel",
      "inspect-resort",
      "inspect-hotel",
      "initialize-resort",
      "read-resort",
    ]),
  })
  .strict();
const catalogue = {
  resort: {
    property: resort,
    rooms: [{ title: "Cottages", count: 4, capacity: 4 }],
    plans: [
      { title: "Cottage room_only", meal: "room_only", rate: 400000 },
      { title: "Cottage breakfast", meal: "breakfast", rate: 460000 },
    ],
  },
  hotel: {
    property: hotel,
    rooms: [
      { title: "Twin Room", count: 8, capacity: 2 },
      { title: "Double Room", count: 4, capacity: 2 },
    ],
    plans: [
      { title: "Best Available Rate", meal: "room_only", rate: 10000 },
      { title: "Bed & Breakfast Rate", meal: "breakfast", rate: 12000 },
    ],
  },
};
function requireMatch(ok: unknown): asserts ok {
  if (!ok) throw new Failure(409);
}
export async function stagingAdmin(
  actor: string,
  action: z.infer<typeof actionSchema>["action"],
) {
  await transaction(actor, (db) =>
    rateLimit(db, "staging-admin:" + actor, 24, 60),
  );
  const api = new StagingClient(
    () => process.env.CHANNEX_STAGING_API_KEY || "",
  );
  const list = async (path: string) => {
    const result = collection.parse(await api.request(path));
    requireMatch(result.meta.total === result.data.length);
    return result.data;
  };
  if (action === "check") {
    collection.parse(await api.request("properties?pagination[limit]=1"));
    return { authenticated: true };
  }
  const target = action.endsWith("hotel") ? "hotel" : "resort";
  const create = action === "resort" || action === "hotel";
  const { property, rooms, plans } = catalogue[target];
  // The administrator cannot specify a property, arbitrary URL or remote ID.
  // Resume only against the UUID recorded by this application's own create.
  return transaction(actor, async (db) => {
    await db.query("SELECT pg_advisory_xact_lock(hashtext($1))", [
      "staging:" + target,
    ]);
    const logAction = "channex.staging.created." + target;
    const prior = await db.query(
      "SELECT entity_id FROM audit_logs WHERE action=$1 AND entity='channex_property' ORDER BY id DESC LIMIT 1",
      [logAction],
    );
    const matches = (await list("properties?pagination[limit]=100")).filter(
      (x) => x.attributes.title === property.title,
    );
    const insert = async (path: string, payload: unknown) =>
      z.object({ data: resource }).parse(await api.request(path, payload)).data
        .id;
    let property_id: string;
    if (prior.rowCount) {
      property_id = id.parse(prior.rows[0].entity_id);
      requireMatch(matches.length === 1 && matches[0].id === property_id);
    } else {
      requireMatch(create && matches.length === 0);
      property_id = await insert("properties", { property });
      await audit(db, actor, logAction, "channex_property", property_id);
    }
    // Preserve the creation receipt even when a subsequent provider call fails.
    try {
      const saved = z
        .object({ data: resource })
        .parse(await api.request("properties/" + property_id)).data;
      requireMatch(
        saved.id === property_id &&
          Object.entries(property).every(([k, v]) => saved.attributes[k] === v),
      );
      const filter =
        "?filter[property_id]=" + property_id + "&pagination[limit]=100";
      const fetchRooms = () => list("room_types" + filter);
      const fetchRates = () => list("rate_plans" + filter);
      const roomRows = await fetchRooms(),
        rateRows = await fetchRates();
      const mapping: { room: string; plans: string[] }[] = [];
      for (const room of rooms) {
        const found = roomRows.filter((x) => x.attributes.title === room.title);
        requireMatch(found.length === 1 || (!found.length && create));
        const room_type_id =
          found[0]?.id ??
          (await insert("room_types", {
            room_type: {
              property_id,
              title: room.title,
              count_of_rooms: room.count,
              occ_adults: room.capacity,
              occ_children: 0,
              occ_infants: 0,
              default_occupancy: 2,
            },
          }));
        if (found.length)
          requireMatch(
            found[0].relationships?.property?.data.id === property_id,
          );
        const planIds: string[] = [];
        for (const plan of plans) {
          const existing = rateRows.filter(
            (x) =>
              x.attributes.title === plan.title &&
              x.relationships?.room_type?.data.id === room_type_id,
          );
          requireMatch(existing.length === 1 || (!existing.length && create));
          const options = (target === "resort" ? [2, 3, 4] : [2]).map(
            (occupancy) => ({
              occupancy,
              is_primary: occupancy === 2,
              rate: plan.rate + (occupancy - 2) * 50000,
            }),
          );
          planIds.push(
            existing[0]?.id ??
              (await insert("rate_plans", {
                rate_plan: {
                  property_id,
                  room_type_id,
                  title: plan.title,
                  meal_type: plan.meal,
                  currency: property.currency,
                  sell_mode: target === "resort" ? "per_person" : "per_room",
                  rate_mode: "manual",
                  options,
                },
              })),
          );
        }
        mapping.push({ room: room_type_id, plans: planIds });
      }
      const verifiedRooms = create ? await fetchRooms() : roomRows,
        verifiedRates = create ? await fetchRates() : rateRows;
      requireMatch(
        verifiedRooms.length === rooms.length &&
          verifiedRates.length === rooms.length * plans.length,
      );
      for (const [n, m] of mapping.entries()) {
        const room = verifiedRooms.find((x) => x.id === m.room);
        requireMatch(
          room?.relationships?.property?.data.id === property_id &&
            room.attributes.title === rooms[n].title &&
            room.attributes.count_of_rooms === rooms[n].count &&
            room.attributes.occ_adults === rooms[n].capacity,
        );
        for (const [i, p] of m.plans.entries()) {
          const rate = verifiedRates.find((x) => x.id === p);
          requireMatch(
            rate?.relationships?.property?.data.id === property_id &&
              rate.relationships.room_type?.data.id === m.room &&
              rate.attributes.title === plans[i].title &&
              rate.attributes.currency === property.currency &&
              rate.attributes.meal_type === plans[i].meal,
          );
          const options = z
            .array(
              z.object({
                occupancy: z.number(),
                is_primary: z.boolean(),
                rate: z.string().regex(/^\d+(?:\.\d{1,2})?$/),
              }),
            )
            .parse(rate.attributes.options);
          requireMatch(
            options
              .map((o) => o.occupancy)
              .sort()
              .join(",") === (target === "resort" ? "2,3,4" : "2") &&
              options.every(
                (o) =>
                  o.is_primary === (o.occupancy === 2) &&
                  Number(o.rate) * 100 ===
                    plans[i].rate + (o.occupancy - 2) * 50000,
              ),
          );
        }
      }
      // Initial inventory for the isolated resort only. This is a transport
      // check and does not execute or claim the PMS certification scenarios.
      if (action === "initialize-resort" || action === "read-resort") {
        const day = new Date(Date.now() + 45 * 86400000)
          .toISOString()
          .slice(0, 10);
        const cottage = mapping[0];
        const values = cottage.plans.map((rate_plan_id, i) => ({
          property_id,
          rate_plan_id,
          date: day,
          min_stay_arrival: 2,
          stop_sell: i === 1,
          rates: [2, 3, 4].map((occupancy) => ({
            occupancy,
            rate: plans[i].rate + (occupancy - 2) * 50000,
          })),
        }));
        if (action === "initialize-resort") {
          const taskIds: string[] = [];
          for (const [path, rows] of [
            [
              "availability",
              [
                {
                  property_id,
                  room_type_id: cottage.room,
                  date: day,
                  availability: 4,
                },
              ],
            ],
            ["restrictions", values],
          ] as const) {
            const result = z
              .object({
                data: z.array(z.object({ type: z.literal("task"), id })).min(1),
                meta: z.object({ warnings: z.array(z.unknown()).max(0) }),
              })
              .parse(await api.request(path, { values: rows }, property_id));
            for (const task of result.data) {
              taskIds.push(task.id);
              await audit(
                db,
                actor,
                "channex.staging." + path,
                "channex_task",
                task.id,
              );
            }
          }
          return { authenticated: true, verified: true, day, taskIds };
        }
        const query =
          "?filter[property_id]=" + property_id + "&filter[date]=" + day;
        const available = z
          .object({ data: z.record(id, z.record(z.string(), z.number())) })
          .parse(await api.request("availability" + query)).data;
        const remote = z
          .object({
            data: z.record(
              id,
              z.record(
                z.string(),
                z.object({
                  min_stay_arrival: z.number(),
                  stop_sell: z.boolean(),
                  rate: z.string(),
                }),
              ),
            ),
          })
          .parse(
            await api.request(
              "restrictions" +
                query +
                "&filter[restrictions]=rate,min_stay_arrival,stop_sell",
            ),
          ).data;
        const calendarVerified =
          available[cottage.room]?.[day] === 4 &&
          values.every((v) => {
            const row = remote[v.rate_plan_id]?.[day];
            return (
              row?.min_stay_arrival === 2 &&
              row.stop_sell === v.stop_sell &&
              Number(row.rate) * 100 === v.rates[0].rate
            );
          });
        const feed = z
          .object({ data: z.array(z.unknown()) })
          .parse(
            await api.request(
              "booking_revisions/feed?filter[property_id]=" +
                property_id +
                "&order[inserted_at]=asc",
            ),
          );
        return {
          authenticated: true,
          verified: true,
          day,
          calendarVerified,
          pendingRevisions: feed.data.length,
        };
      }
      await audit(
        db,
        actor,
        "channex.staging.verified." + target,
        "channex_property",
        property_id,
      );
      return {
        authenticated: true,
        verified: true,
        roomTypes: verifiedRooms.length,
        plans: verifiedRates.length,
      };
    } catch (error) {
      return {
        authenticated: true,
        verified: false,
        status: error instanceof Failure ? error.status : 422,
      };
    }
  });
}
