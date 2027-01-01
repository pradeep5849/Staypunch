import { test } from "node:test";
import assert from "node:assert/strict";
import {
  chmodSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";

const DUMMY = "dummy-not-a-secret";

function layout(envText: string, mode = 0o600) {
  const site = mkdtempSync(join(tmpdir(), "hmail-"));
  const app = join(site, "hbuilds/current/nodejs");
  mkdirSync(join(app, "scripts"), { recursive: true });
  mkdirSync(join(site, "hbuilds/config"), { recursive: true });
  copyFileSync(
    resolve("scripts/hostinger-mail.mjs"),
    join(app, "scripts/hostinger-mail.mjs"),
  );
  // Stub worker: reports which variable names it received, never values.
  for (const name of [
    "deliver-email",
    "check-mailer-database",
    "verify-mailboxes",
  ])
    writeFileSync(
      join(app, `scripts/${name}.ts`),
      `console.log("ran ${name}", JSON.stringify(Object.keys(process.env).sort()));`,
    );
  symlinkSync(resolve("node_modules"), join(app, "node_modules"));
  const envPath = join(site, "hbuilds/config/.env");
  writeFileSync(envPath, envText);
  chmodSync(envPath, mode);
  return { site, app };
}

function run(app: string, args: string[] = []) {
  return spawnSync(
    process.execPath,
    [join(app, "scripts/hostinger-mail.mjs"), ...args],
    {
      env: {
        PATH: process.env.PATH,
        HOME: "/tmp",
      } as unknown as NodeJS.ProcessEnv,
      encoding: "utf8",
    },
  );
}

const base = `DATABASE_URL=postgres://x:${DUMMY}@h/db
MIGRATION_DATABASE_URL=postgres://m:${DUMMY}@h/db
SESSION_SECRET=${DUMMY}
APP_URL=https://staypunch360.com
EMAIL_PROVIDER=smtp
SMTP_HOST=smtp.hostinger.com
SMTP_PORT=465
SMTP_SECURE=true
SMTP_DEMO_PASSWORD=${DUMMY}
STAYPUNCH_MAILER_DATABASE_PASSWORD=${DUMMY}
`;

test("disabled path exits cleanly without starting the worker", () => {
  const { site, app } = layout(
    `${base}EMAIL_CRON_ENABLED=true\nEMAIL_SENDING_ENABLED=false\n`,
  );
  const r = run(app);
  rmSync(site, { recursive: true });
  assert.equal(r.status, 0);
  assert.match(r.stdout, /Email sending disabled/);
  assert.doesNotMatch(r.stdout, /ran deliver-email/);
});

test("enabled path passes only allowlisted variables", () => {
  const { site, app } = layout(
    `${base}EMAIL_CRON_ENABLED=true\nEMAIL_SENDING_ENABLED=true\n`,
  );
  const r = run(app);
  rmSync(site, { recursive: true });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /ran deliver-email/);
  const keys: string[] = JSON.parse(r.stdout.match(/\[.*\]/)![0]);
  for (const forbidden of [
    "DATABASE_URL",
    "MIGRATION_DATABASE_URL",
    "SESSION_SECRET",
  ])
    assert.ok(!keys.includes(forbidden), forbidden);
  assert.ok(keys.includes("SMTP_DEMO_PASSWORD"));
  assert.ok(keys.includes("STAYPUNCH_MAILER_DATABASE_PASSWORD"));
  assert.ok(keys.includes("NODE_ENV"));
  assert.ok(!r.stdout.includes(DUMMY) && !r.stderr.includes(DUMMY));
});

test("check modes run the selected script regardless of send flags", () => {
  const { site, app } = layout(base);
  const r = run(app, ["--verify-mailboxes"]);
  rmSync(site, { recursive: true });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /ran verify-mailboxes/);
});

test("rejects unsafe or missing environment files", () => {
  const writable = layout(base, 0o666);
  const a = run(writable.app);
  rmSync(writable.site, { recursive: true });
  assert.equal(a.status, 1);
  const missing = layout(base);
  rmSync(join(missing.site, "hbuilds/config/.env"));
  const b = run(missing.app);
  rmSync(missing.site, { recursive: true });
  assert.equal(b.status, 1);
});
