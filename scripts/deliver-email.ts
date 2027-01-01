import { Pool } from "pg";
import { sendingEnabled, emailLimits } from "../lib/email/config";
import { routedProvider } from "../lib/email/routing";
import { resolveMailerDatabaseConfig } from "../lib/email/mailer-readiness";
import { deliverOne } from "../lib/email/worker";

async function batch() {
  const env = process.env;
  if (!sendingEnabled() || env.EMAIL_CRON_ENABLED !== "true") {
    console.log(
      "Email sending disabled. No database or SMTP connection opened.",
    );
    return;
  }
  const test = env.NODE_ENV === "test";
  const origin = env.APP_URL;
  if (env.GITHUB_ACTIONS === "true" && !test) throw new Error("Hostinger only");
  if (
    env.EMAIL_PROVIDER !== "smtp" ||
    !origin ||
    !/^https:\/\/staypunch360\.com\/?$/.test(origin)
  )
    throw new Error("Invalid origin");
  if (test) {
    if (
      env.SMTP_HOST !== "127.0.0.1" ||
      env.STAYPUNCH_MAILER_DATABASE_PASSWORD ||
      new URL(env.EMAIL_DATABASE_URL ?? "").hostname !== "127.0.0.1"
    )
      throw new Error("Loopback only");
  } else if (
    env.NODE_ENV !== "production" ||
    !env.STAYPUNCH_MAILER_DATABASE_PASSWORD ||
    !env.SUPABASE_POOLER_HOST ||
    env.EMAIL_DATABASE_URL ||
    env.DATABASE_URL ||
    env.MIGRATION_DATABASE_URL
  ) {
    throw new Error("Dedicated session credentials required");
  }
  const limits = emailLimits();
  const provider = routedProvider();
  const pool = new Pool({ ...resolveMailerDatabaseConfig(), max: 1 });
  try {
    const client = await pool.connect();
    try {
      // A single session owns both the batch lock and every row transaction.
      const { rows } = await client.query(
        "SELECT pg_try_advisory_lock(360466) AS acquired",
      );
      if (!rows[0].acquired) {
        console.log("Email batch already running.");
        return;
      }
      try {
        const deadline = performance.now() + 35000;
        let count = 0;
        while (count < limits.batchSize && performance.now() < deadline) {
          if (
            !(await deliverOne(client, provider, limits.maxPerMinute, origin))
          )
            break;
          count++;
        }
        console.log("Email rows processed:", count);
      } finally {
        await client.query("SELECT pg_advisory_unlock(360466)");
      }
    } finally {
      client.release(true);
    }
  } finally {
    provider.close?.();
    await pool.end();
  }
}

try {
  await batch();
} catch {
  console.error(
    "Email worker failed. Check private settings and outbox error codes.",
  );
  process.exitCode = 1;
}
