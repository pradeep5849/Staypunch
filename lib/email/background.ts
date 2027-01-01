import { Pool } from "pg";
import { emailLimits, sendingEnabled } from "./config";
import { resolveMailerDatabaseConfig } from "./mailer-readiness";
import { routedProvider } from "./routing";
import { deliverOne } from "./worker";

const runtime = globalThis as typeof globalThis & {
  mailTimer?: NodeJS.Timeout;
};
export function startMailWorker() {
  if (
    runtime.mailTimer ||
    process.env.EMAIL_WORKER_ENABLED !== "true" ||
    !sendingEnabled()
  )
    return;
  const tick = async () => {
    let pool: Pool | undefined;
    let provider: ReturnType<typeof routedProvider> | undefined;
    try {
      if (
        process.env.EMAIL_PROVIDER !== "smtp" ||
        !/^https:\/\/staypunch360\.com\/?$/.test(process.env.APP_URL ?? "")
      )
        throw new Error("Mail configuration");
      const limits = emailLimits();
      provider = routedProvider();
      pool = new Pool({ ...resolveMailerDatabaseConfig(), max: 1 });
      for (let n = 0; n < limits.batchSize; n++)
        if (
          !(await deliverOne(
            pool,
            provider,
            limits.maxPerMinute,
            process.env.APP_URL,
          ))
        )
          break;
    } catch {
      console.error(
        "Mail worker paused. Check configuration and outbox error codes.",
      );
    } finally {
      provider?.close?.();
      await pool?.end();
      runtime.mailTimer = setTimeout(tick, 60000);
      runtime.mailTimer.unref();
    }
  };
  runtime.mailTimer = setTimeout(tick, 5000);
  runtime.mailTimer.unref();
}
