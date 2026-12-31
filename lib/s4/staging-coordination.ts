import { Pool } from "pg";
import { createHash } from "node:crypto";
import { databaseConfig } from "../database-config";
import type { RateLimitEndpointBucket } from "./ari-coalescer";

// A dispatch already owns an application transaction. Reserve one independent
// connection so a rollback cannot erase a provider receipt or quota charge.
let coordinator: Pool | undefined;
function pool() {
  return (coordinator ??= new Pool({
    ...databaseConfig("runtime"),
    max: 1,
    allowExitOnIdle: true,
  }));
}
export function retryAfterSeconds(value: string | null, now = Date.now()) {
  if (!value) return 0;
  const seconds = /^\d+$/.test(value.trim())
    ? Number(value)
    : Math.ceil((Date.parse(value) - now) / 1000);
  return Number.isFinite(seconds) && seconds > 0
    ? Math.min(seconds, 2147483647)
    : 0;
}
const cooldown = "channex:staging:cooldown";
export async function pauseStaging(seconds: number) {
  await pool().query(
    `INSERT INTO rate_limits(key,count,expires_at) VALUES($1,1,clock_timestamp()+$2*interval '1 second')
 ON CONFLICT(key) DO UPDATE SET expires_at=greatest(rate_limits.expires_at,excluded.expires_at)`,
    [cooldown, seconds],
  );
}
// Rolling slots, scoped to the shared staging account. 50 requests/minute
// overall also bounds hourly and daily use. Reserve two ARI slots for safety.
export async function reserveStaging(
  bucket: RateLimitEndpointBucket,
  property: string,
) {
  const db = await pool().connect();
  try {
    await db.query("BEGIN");
    await db.query(
      "SELECT pg_advisory_xact_lock(hashtext('channex:staging:quota'))",
    );
    const keys = ["channex:staging:all"];
    if (bucket.startsWith("ari_"))
      keys.push("channex:staging:" + bucket + ":" + property);
    const slots = keys.map((key, i) =>
      Array.from({ length: i ? 8 : 50 }, (_, j) => key + ":" + j),
    );
    const active = await db.query<{ key: string; delay: number }>(
      `SELECT key, ceil(extract(epoch from (expires_at-clock_timestamp())))::int AS delay FROM rate_limits WHERE key=ANY($1::text[]) AND expires_at>clock_timestamp()`,
      [[cooldown, ...slots.flat()]],
    );
    const waits = new Map(
      active.rows.map((r) => [r.key, Math.max(1, r.delay)]),
    );
    let delay = waits.get(cooldown) ?? 0;
    const free: string[] = [];
    for (const group of slots) {
      const slot = group.find((k) => !waits.has(k));
      if (slot) free.push(slot);
      else
        delay = Math.max(delay, Math.min(...group.map((k) => waits.get(k)!)));
    }
    if (!delay)
      await db.query(
        `INSERT INTO rate_limits(key,count,expires_at) SELECT k,1,clock_timestamp()+interval '60 seconds' FROM unnest($1::text[]) k ON CONFLICT(key) DO UPDATE SET expires_at=excluded.expires_at`,
        [free],
      );
    await db.query("COMMIT");
    return delay;
  } catch (e) {
    await db.query("ROLLBACK");
    throw e;
  } finally {
    db.release();
  }
}

// The locked outbox row serializes ownership. A crash after sending but
// before recording a response must not silently retransmit the same leg.
export function legJournal(route: string, key: string, leg: string) {
  const entity =
    "staging-leg:" +
    createHash("sha256")
      .update(JSON.stringify([route, key, leg]))
      .digest("hex");
  return {
    async last() {
      const { rows } = await pool().query(
        "SELECT action,entity_id FROM audit_logs WHERE entity=$1 ORDER BY id DESC LIMIT 1",
        [entity],
      );
      if (rows[0]?.action === "dispatch.started")
        throw new Error("Reconcile uncertain staging write");
      return rows[0]?.action === "dispatch.accepted"
        ? String(rows[0].entity_id)
        : null;
    },
    async record(state: "started" | "accepted" | "rejected", receipt?: string) {
      await pool().query(
        "INSERT INTO audit_logs(action,entity,entity_id) VALUES($1,$2,$3)",
        ["dispatch." + state, entity, receipt ?? null],
      );
    },
  };
}
