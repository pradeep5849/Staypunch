import { Pool } from "pg";
import {
  checkMailerReadiness,
  diagnoseMailerError,
  resolveMailerDatabaseConfig,
} from "../lib/email/mailer-readiness";

const mode = process.env.STAYPUNCH_MAILER_DATABASE_PASSWORD
  ? "password_derived"
  : "email_database_url";

let pool: Pool | undefined;
try {
  pool = new Pool(resolveMailerDatabaseConfig());
  const result = await checkMailerReadiness(pool);
  console.log(
    `Mailer database read-only check passed: ${JSON.stringify({ mode, ...result })}. No email was sent and no database row was modified.`,
  );
} catch (error) {
  console.error(
    `Mailer database read-only check failed: ${JSON.stringify({ mode, reason: diagnoseMailerError(error) })}. Credentials, addresses, SQL and message contents are not logged.`,
  );
  process.exitCode = 1;
} finally {
  await pool?.end();
}
