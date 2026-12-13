import { Pool, type PoolConfig } from "pg";
import { databaseConfig } from "../lib/database-config";
import {
  checkMailerReadiness,
  diagnoseMailerError,
  inspectMailerUrlShape,
  mailerConfigFromPassword,
  type MailerReadinessResult,
} from "../lib/email/mailer-readiness";

type CheckAttempt =
  | { status: "passed"; result: MailerReadinessResult }
  | { status: "failed"; reason: string }
  | { status: "skipped"; reason: string };

async function runAttempt(configFn: () => PoolConfig): Promise<CheckAttempt> {
  let pool: Pool | undefined;
  try {
    pool = new Pool(configFn());
    const result = await checkMailerReadiness(pool);
    return { status: "passed", result };
  } catch (error) {
    return { status: "failed", reason: diagnoseMailerError(error) };
  } finally {
    await pool?.end();
  }
}

const project = process.env.SUPABASE_PROJECT_REF;
const urlShape = inspectMailerUrlShape(process.env.EMAIL_DATABASE_URL, project);
const configuredUrl = await runAttempt(() => databaseConfig("email"));
const derivedFromPassword: CheckAttempt = process.env
  .STAYPUNCH_MAILER_DATABASE_PASSWORD
  ? await runAttempt(() => mailerConfigFromPassword(process.env))
  : { status: "skipped", reason: "mailer_password_not_provided" };

const summary = {
  configuredUrl,
  urlShape,
  derivedFromPassword,
};

if (
  configuredUrl.status === "passed" ||
  derivedFromPassword.status === "passed"
) {
  console.log(
    `Mailer database read-only check completed: ${JSON.stringify(summary)}. No email was sent and no database row was modified.`,
  );
  if (configuredUrl.status !== "passed") {
    console.log(
      "Note: password-derived stay_mailer check passed, but configured EMAIL_DATABASE_URL failed with the fixed reason above.",
    );
  }
} else {
  console.error(
    `Mailer database read-only check failed: ${JSON.stringify(summary)}. Credentials, addresses, SQL and message contents are not logged.`,
  );
  process.exitCode = 1;
}
