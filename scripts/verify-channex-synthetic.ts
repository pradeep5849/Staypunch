import { setTimeout as delay } from "node:timers/promises";
import { z } from "zod";
import { pool } from "../lib/db";
import { StagingClient } from "../lib/s4/channex-staging";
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
  for (const action of [
    "resort",
    "hotel",
    "inspect-resort",
    "inspect-hotel",
    "initialize-resort",
  ] as const) {
    console.log("Starting", action);
    const result = await stagingAdmin(actor, action);
    if (!("verified" in result) || !result.verified) throw new Error();
    console.log(
      action,
      "verified",
      result.roomTypes,
      result.plans,
      result.day,
      result.taskIds?.join(","),
    );
  }
  const api = new StagingClient(() => env.CHANNEX_STAGING_API_KEY || "");
  let count = 0;
  for (const target of ["resort", "hotel"]) {
    const property = z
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
} catch {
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
