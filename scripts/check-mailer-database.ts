import { Pool } from "pg";
import { databaseConfig } from "../lib/database-config";
import { checkMailerReadiness } from "../lib/email/mailer-readiness";

let pool: Pool | undefined;
try {
  pool = new Pool(databaseConfig("email"));
  const result = await checkMailerReadiness(pool);
  console.log(
    `Mailer database read-only check passed: ${JSON.stringify(result)}. No email was sent and no database row was modified.`,
  );
} catch {
  console.error(
    "Mailer database read-only check failed. Credentials, addresses, SQL and message contents are not logged.",
  );
  process.exitCode = 1;
} finally {
  await pool?.end();
}
