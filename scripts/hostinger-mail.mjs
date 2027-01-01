// Hostinger Node.js cron launcher. Run it without --env-file so the full web
// application environment never enters this process. It reads the documented
// hbuilds/config/.env file, keeps only the allowlisted mailer settings and starts
// the worker with nothing else. DATABASE_URL, migration and unrelated secrets
// are never copied.
//
// Usage: node scripts/hostinger-mail.mjs [--check-database | --verify-mailboxes] [/absolute/path/.env]
import { spawn } from "node:child_process";
import { lstatSync, readFileSync } from "node:fs";
import { dirname, isAbsolute, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";

export const ALLOWED_KEYS = [
  "APP_URL",
  "EMAIL_PROVIDER",
  "SMTP_HOST",
  "SMTP_PORT",
  "SMTP_SECURE",
  "EMAIL_BATCH_SIZE",
  "EMAIL_MAX_PER_MINUTE",
  "EMAIL_CRON_ENABLED",
  "EMAIL_SENDING_ENABLED",
  "SMTP_DEMO_PASSWORD",
  "SMTP_SUPPORT_PASSWORD",
  "SMTP_NOTIFICATIONS_PASSWORD",
  "SMTP_BOOKINGS_PASSWORD",
  "SMTP_BILLING_PASSWORD",
  "STAYPUNCH_MAILER_DATABASE_PASSWORD",
  "SUPABASE_PROJECT_REF",
  "SUPABASE_POOLER_HOST",
  "DATABASE_CA_CERT_FILE",
];

const MODES = {
  "--check-database": "scripts/check-mailer-database.ts",
  "--verify-mailboxes": "scripts/verify-mailboxes.ts",
};

function fail(message) {
  console.error(message);
  process.exit(1);
}

const appRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const mode = args.find((a) => a.startsWith("--"));
if (mode && !MODES[mode]) fail("Unknown option.");
const explicit = args.find((a) => !a.startsWith("--"));
// Default: <site>/hbuilds/current/nodejs -> <site>/hbuilds/config/.env
const envFile = explicit ?? resolve(appRoot, "../../config/.env");
if (!isAbsolute(envFile)) fail("Environment file path must be absolute.");

let stat;
try {
  stat = lstatSync(envFile);
} catch {
  fail("Mailer environment file not found.");
}
if (
  !stat.isFile() ||
  stat.isSymbolicLink() ||
  stat.uid !== process.getuid() ||
  (stat.mode & 0o022) !== 0
) {
  fail(
    "Mailer environment file must be a regular file owned by the cron user and not group/world writable.",
  );
}

const parsed = parseEnv(readFileSync(envFile, "utf8"));
const env = { PATH: "/usr/bin:/bin", NODE_ENV: "production" };
if (process.env.HOME) env.HOME = process.env.HOME;
for (const key of ALLOWED_KEYS) {
  if (parsed[key] !== undefined && parsed[key] !== "") env[key] = parsed[key];
}

if (
  !mode &&
  (env.EMAIL_CRON_ENABLED !== "true" || env.EMAIL_SENDING_ENABLED !== "true")
) {
  console.log("Email sending disabled. No database or SMTP connection opened.");
  process.exit(0);
}

const child = spawn(
  process.execPath,
  ["--import", "tsx", MODES[mode] ?? "scripts/deliver-email.ts"],
  { cwd: appRoot, env, stdio: "inherit" },
);
const term = setTimeout(() => {
  child.kill("SIGTERM");
  setTimeout(() => child.kill("SIGKILL"), 5000).unref();
}, 110000);
child.on("exit", (code, signal) => {
  clearTimeout(term);
  process.exit(signal ? 1 : (code ?? 1));
});
child.on("error", () => fail("Email worker could not start."));
