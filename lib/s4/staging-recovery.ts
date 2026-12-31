import { z } from "zod";
import { transaction } from "../db";
import { type Actor, propertyAccess } from "../security";
import { bindingSchema } from "./channex-staging";
import { processChannelSyncOutbox } from "./sync-engine";

// Drain persisted work only. Never synthesize ARI or poll the provider on a timer.
export async function recoverOnce() {
  if (process.env.CHANNEX_STAGING_ENABLED !== "true") return;
  const actorId = z.string().uuid().parse(process.env.CHANNEX_STAGING_ACTOR_ID);
  const b = bindingSchema.parse(
    JSON.parse(process.env.CHANNEX_STAGING_BINDING || "null"),
  );
  return transaction(actorId, async (db) => {
    const { rows } = await db.query<Actor>(
      `SELECT id,name,email,platform_role,status,email_verified_at FROM users WHERE id=$1 AND status='active' AND email_verified_at IS NOT NULL`,
      [actorId],
    );
    if (!rows[0]) throw new Error("Recovery actor unavailable");
    await propertyAccess(
      db,
      rows[0],
      b.propertyId,
      "property.write",
      "channel-outbox-process",
    );
    const route = await db.query(
      `SELECT id FROM property_channel_routes WHERE id=$1 AND property_id=$2 AND external_property_id=$3 AND environment_mode='sandbox' AND route_status='active_sandbox' AND connectivity_provider_id='channex-staging' FOR UPDATE SKIP LOCKED`,
      [b.routeId, b.propertyId, b.externalPropertyId],
    );
    if (!route.rowCount) return;
    return processChannelSyncOutbox(db, rows[0], {
      propertyId: b.propertyId,
      routeId: b.routeId,
      limit: 1,
    });
  });
}
const runtime = globalThis as typeof globalThis & {
  stayRecovery?: NodeJS.Timeout;
};
export function startRecovery() {
  if (runtime.stayRecovery) return;
  const schedule = () => {
    runtime.stayRecovery = setTimeout(async () => {
      try {
        await recoverOnce();
      } catch {
        console.error("Staging outbox recovery unavailable");
      } finally {
        schedule();
      }
    }, 15000);
    runtime.stayRecovery.unref();
  };
  schedule();
}
