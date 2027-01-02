import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mailerVerificationConfig } from "../scripts/lib/mailer-password-rotation";

const project = "urprqbipwzzezwaodriy";
const password = "synthetic-long-password-'@:/#?%";

test("fresh verification safely derives the custom mailer role and encodes the password", () => {
  for (const [operator, username] of [
    [
      `postgresql://postgres.${project}@aws-0-ap-south-1.pooler.supabase.com:5432/postgres`,
      `stay_mailer.${project}`,
    ],
    [`postgresql://postgres@db.${project}.supabase.co/postgres`, "stay_mailer"],
  ]) {
    const config = mailerVerificationConfig(
      {
        MIGRATION_DATABASE_URL: operator,
        SUPABASE_PROJECT_REF: project,
        DATABASE_SSL: "true",
      },
      password,
    );
    const url = new URL(config.connectionString!);
    assert.equal(url.username, username);
    assert.ok(decodeURIComponent(url.password) === password);
    assert.deepEqual(config.ssl, { rejectUnauthorized: true });
    assert.equal(config.application_name, "staypunch-email");
  }
});

test("mailer rotation configuration refuses weak inputs, another project, and transaction pooling", () => {
  const env = {
    MIGRATION_DATABASE_URL: `postgresql://postgres.${project}@aws-0-ap-south-1.pooler.supabase.com:5432/postgres`,
    SUPABASE_PROJECT_REF: project,
  };
  for (const value of ["", "short", "long-enough-password-with-null\0value"])
    assert.throws(() => mailerVerificationConfig(env, value));
  assert.throws(() =>
    mailerVerificationConfig(
      {
        MIGRATION_DATABASE_URL: "postgresql://postgres@localhost/test",
        NODE_ENV: "production",
      },
      password,
    ),
  );
  for (const url of [
    env.MIGRATION_DATABASE_URL.replace(project, "anotherprojectref0000"),
    env.MIGRATION_DATABASE_URL.replace(":5432", ":6543"),
    "postgresql://postgres@unknown.example/postgres",
  ])
    assert.throws(() =>
      mailerVerificationConfig(
        { ...env, MIGRATION_DATABASE_URL: url },
        password,
      ),
    );
});

test("production mailer rotation is manual, main-only, protected, serialized, and isolated from app secrets", () => {
  const workflow = readFileSync(
    ".github/workflows/manual-mailer-password-rotate.yml",
    "utf8",
  );
  assert.match(workflow, /workflow_dispatch:/);
  assert.match(workflow, /github.ref == 'refs\/heads\/main'/);
  assert.match(workflow, /ROTATE-STAYPUNCH-MAILER-PASSWORD/);
  assert.match(workflow, /environment: staypunch360-production/);
  assert.match(workflow, /group: staypunch360-production-database/);
  assert.match(workflow, /cancel-in-progress: false/);
  assert.match(workflow, /DATABASE_SSL: "true"/);
  assert.match(workflow, /EMAIL_SENDING_ENABLED: "false"/);
  assert.match(workflow, /secrets.STAYPUNCH_MAILER_DATABASE_PASSWORD/);
  assert.doesNotMatch(
    workflow,
    /STAYPUNCH_APP_DATABASE_PASSWORD|provision-database-roles|bootstrap-admin|stay_app/,
  );
});
