import { setTimeout as delay } from "node:timers/promises";
import { z } from "zod";
import { pool } from "../lib/db";
import { Failure, StagingClient } from "../lib/s4/channex-staging";
import { stagingAdmin } from "../lib/s4/channex-staging-admin";

let connection: ReturnType<typeof pool> | undefined;
async function verify() {
  const env = process.env;
  const url = new URL(env.DATABASE_URL || "");
  if (
    env.GITHUB_ACTIONS !== "true" ||
    env.GITHUB_REF !== "refs/heads/feat/channex-real-staging" ||
    !/^staypunch-validation-[a-f0-9]{12}$/.test(env.PG_TOOLS_CONTAINER || "") ||
    url.hostname !== "127.0.0.1" ||
    !url.port ||
    url.pathname !== "/staypunch" ||
    url.username !== "stay_app" ||
    url.search ||
    env.DATABASE_URL !== env.TEST_DATABASE_URL ||
    env.MIGRATION_DATABASE_URL ||
    env.TEST_DATABASE_OWNER_URL ||
    !env.CHANNEX_STAGING_API_KEY
  )
    throw new Error();
  const db = pool();
  connection = db;
  const actor = (
    await db.query(
      "INSERT INTO users(email,name,password_hash) VALUES('channex-test@example.invalid','Staging fixture','disabled') RETURNING id",
    )
  ).rows[0].id;
  const api = new StagingClient(() => env.CHANNEX_STAGING_API_KEY || "");
  // A new disposable database has no creation receipts. Never adopt a remote
  // match for writing. Reconcile only the two exact synthetic profiles by GET.
  const catalog = z
    .object({
      data: z.array(
        z.object({
          id: z.string().uuid(),
          attributes: z.object({ title: z.string() }),
        }),
      ),
      meta: z.object({ total: z.number() }),
    })
    .parse(await api.request("properties?pagination[limit]=100"));
  if (catalog.meta.total !== catalog.data.length) throw new Error();
  const existing = new Map<string, string>();
  for (const [target, title, currency, property_type] of [
    ["resort", "StayPunch360 Test Resort", "INR", "resort"],
    ["hotel", "StayPunch360 Certification Hotel", "USD", "hotel"],
  ]) {
    const matches = catalog.data.filter((x) => x.attributes.title === title);
    if (!matches.length) continue;
    if (matches.length !== 1) throw new Error();
    const id = matches[0].id;
    z.object({
      data: z.object({
        id: z.literal(id),
        attributes: z.object({
          title: z.literal(title),
          currency: z.literal(currency),
          property_type: z.literal(property_type),
          timezone: z.literal("Asia/Kolkata"),
        }),
      }),
    }).parse(await api.request("properties/" + id));
    existing.set(target, id);
  }
  if (existing.size) {
    if (existing.size !== 2) throw new Error();
    console.log("Existing synthetic properties verified. GET only.");
  } else {
    for (const action of [
      "resort",
      "hotel",
      "inspect-resort",
      "inspect-hotel",
      "initialize-resort",
    ] as const) {
      if (!process.argv.includes("--first-provision")) throw new Error();
      console.log("Starting", action);
      const result = await stagingAdmin(actor, action);
      if (!("verified" in result) || !result.verified) {
        console.log("Failed status", "status" in result ? result.status : 0);
        throw new Error();
      }
      console.log(
        action,
        "verified",
        result.roomTypes,
        result.plans,
        result.day,
        result.taskIds?.join(","),
      );
    }
  }
  let count = 0;
  for (const target of ["resort", "hotel"]) {
    const property =
      existing.get(target) ??
      z
        .string()
        .uuid()
        .parse(
          (
            await db.query(
              "SELECT entity_id FROM audit_logs WHERE action=$1 AND entity='channex_property' AND actor_id=$2",
              ["channex.staging.created." + target, actor],
            )
          ).rows[0]?.entity_id,
        );
    const record = z.object({
      type: z.literal("booking_revision"),
      id: z.string().uuid(),
      attributes: z.object({
        property_id: z.literal(property),
        booking_id: z.string().uuid(),
        status: z.enum(["new", "modified", "cancelled"]),
      }),
    });
    const feed = z
      .object({ data: z.array(record) })
      .parse(
        await api.request(
          "booking_revisions/feed?filter[property_id]=" +
            property +
            "&order[inserted_at]=asc",
        ),
      );
    for (const revision of feed.data) {
      const item = z
        .object({ data: record })
        .parse(await api.request("booking_revisions/" + revision.id)).data;
      if (
        item.id !== revision.id ||
        item.attributes.booking_id !== revision.attributes.booking_id ||
        item.attributes.status !== revision.attributes.status
      )
        throw new Error();
      count++;
    }
    console.log(target, "verified revision details", feed.data.length);
  }
  if (existing.size) {
    // Original initialization run 52786948987 targeted UTC +45 days.
    const day = "2027-02-13";
    const suffix = "?filter[property_id]=" + existing.get("resort");
    const query =
      suffix + "&filter[date][gte]=" + day + "&filter[date][lte]=" + day;
    const rooms = z
      .object({
        data: z.tuple([
          z.object({
            id: z.string().uuid(),
            attributes: z.object({
              title: z.literal("Cottages"),
              count_of_rooms: z.literal(4),
            }),
          }),
        ]),
      })
      .parse(await api.request("room_types" + suffix));
    const plans = z
      .object({
        data: z
          .array(
            z.object({
              id: z.string().uuid(),
              attributes: z.object({
                title: z.enum(["Cottage room_only", "Cottage breakfast"]),
              }),
            }),
          )
          .length(2),
      })
      .parse(await api.request("rate_plans" + suffix));
    console.log("Checking calendar", day);
    const available = z
      .object({ data: z.record(z.string(), z.record(z.string(), z.number())) })
      .parse(await api.request("availability" + query)).data[
      rooms.data[0].id
    ]?.[day];
    console.log("Availability", available ?? "absent");
    const restrictions = z
      .object({
        data: z.record(
          z.string(),
          z.record(
            z.string(),
            z.object({
              rate: z.coerce.number().optional(),
              min_stay_arrival: z.number().optional(),
              stop_sell: z.boolean().optional(),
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
    let ok =
      available === 4 &&
      new Set(plans.data.map((x) => x.attributes.title)).size === 2;
    for (const plan of plans.data) {
      const breakfast = plan.attributes.title === "Cottage breakfast";
      const row = restrictions[plan.id]?.[day];
      console.log(
        breakfast ? "Breakfast" : "Room only",
        "rate",
        row?.rate,
        "minimum",
        row?.min_stay_arrival,
        "stop sell",
        row?.stop_sell,
      );
      if (
        row?.rate !== (breakfast ? 4600 : 4000) ||
        row.min_stay_arrival !== 2 ||
        row.stop_sell !== breakfast
      )
        ok = false;
    }
    console.log("Calendar matches", ok, "revision count", count);
    return ok && count > 0;
  }
  for (let attempt = 0; attempt < 6; attempt++) {
    await delay(5000);
    const result = await stagingAdmin(actor, "read-resort");
    if ("calendarVerified" in result && result.calendarVerified) {
      console.log(
        "Verified resort availability, primary rates, minimum stay and stop sell",
        result.day,
      );
      if (!count)
        console.log(
          "No revisions available. Reservation verification incomplete.",
        );
      return count > 0;
    }
  }
  throw new Error();
}
try {
  if (!(await verify())) process.exitCode = 1;
} catch (error) {
  if (error instanceof Failure)
    console.error("HTTP or policy status", error.status);
  if (error instanceof z.ZodError)
    console.error(
      "Unexpected schema",
      error.issues.map((x) => x.code).slice(0, 3),
    );
  console.error(
    "Synthetic verification stopped. Check the last completed stage before any retry.",
  );
  process.exitCode = 1;
} finally {
  if (connection)
    await connection.end().catch(() => {
      process.exitCode = 1;
    });
}
