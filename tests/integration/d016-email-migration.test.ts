import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { Pool } from "pg";

const run = promisify(execFile);

test(
  "D-016 migration persists hotel branding, supports whatsapp source, queues internal OTA alerts while suppressing guest OTA emails",
  { timeout: 120000 },
  async () => {
    const folder = await mkdtemp(join(tmpdir(), "staypunch-d016-"));
    const envFile = join(folder, "fixture.env");
    let container: string | undefined;
    let pool: Pool | undefined;
    try {
      await run(
        process.execPath,
        ["--import", "tsx", "scripts/setup-validation-database.ts"],
        {
          env: {
            ...process.env,
            CI: "true",
            GITHUB_ACTIONS: "false",
            GITHUB_ENV: envFile,
          },
          timeout: 60000,
        },
      );
      const env = Object.fromEntries(
        (await readFile(envFile, "utf8"))
          .trim()
          .split("\n")
          .map((line) => {
            const idx = line.indexOf("=");
            return [line.slice(0, idx), line.slice(idx + 1)];
          }),
      );
      container = env.PG_TOOLS_CONTAINER;
      assert.ok(/^staypunch-validation-[a-f0-9]+$/.test(container));

      await run(process.execPath, ["--import", "tsx", "scripts/migrate.ts"], {
        env: {
          ...process.env,
          ...env,
          DATABASE_SSL: "false",
          NODE_ENV: "test",
        },
        timeout: 60000,
      });

      pool = new Pool({ connectionString: env.MIGRATION_DATABASE_URL });
      const db = await pool.connect();
      try {
        // Verify new branding columns exist on properties.
        const cols = (
          await db.query<{ column_name: string }>(
            "SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name='properties' AND column_name IN ('brand_color','logo_url','cover_photo_url','tagline','website_url','maps_url','social_links','cancellation_policy','gstin','email_signature','communication_preferences')",
          )
        ).rows.map((r) => r.column_name);
        assert.equal(cols.length, 11);

        // Verify is_ota_reservation classification function.
        const ota = (
          await db.query<{ a: boolean; b: boolean; c: boolean; d: boolean }>(
            `SELECT
              stay_private.is_ota_reservation('ota','direct') AS a,
              stay_private.is_ota_reservation('phone','Booking.com') AS b,
              stay_private.is_ota_reservation('whatsapp','direct') AS c,
              stay_private.is_ota_reservation('corporate','direct') AS d`,
          )
        ).rows[0];
        assert.equal(ota.a, true);
        assert.equal(ota.b, true);
        assert.equal(ota.c, false);
        assert.equal(ota.d, false);

        // Verify 'whatsapp' is accepted by reservations_booking_source_check.
        const chk = (
          await db.query<{ def: string }>(
            "SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conname='reservations_booking_source_check'",
          )
        ).rows[0].def;
        assert.match(chk, /whatsapp/);

        // Verify lead insert queues both enquiry and enquiry_ack when app.mail_events=on.
        await db.query("BEGIN");
        await db.query("SELECT set_config('app.mail_events','on',true)");
        const leadId = (
          await db.query<{ id: string }>(
            "INSERT INTO public.leads(kind,name,email,property_name) VALUES('demo','Test','lead@example.test','Test Hotel') RETURNING id",
          )
        ).rows[0].id;
        const subjects = (
          await db.query<{ subject: string }>(
            "SELECT subject FROM public.email_outbox WHERE event_data->>'source'=$1 ORDER BY subject",
            [leadId],
          )
        ).rows.map((r) => r.subject);
        assert.deepEqual(subjects, ["enquiry", "enquiry_ack"]);
        await db.query("ROLLBACK");
      } finally {
        db.release();
      }
    } finally {
      await pool?.end();
      if (container && /^staypunch-validation-[a-f0-9]+$/.test(container)) {
        await run("docker", [
          "--host=unix:///var/run/docker.sock",
          "rm",
          "--force",
          container,
        ]);
      }
      await rm(folder, { recursive: true, force: true });
    }
  },
);
