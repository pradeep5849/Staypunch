import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import { SMTPServer } from "smtp-server";
import { mailboxes } from "../../lib/email/routing";
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { deliverOne } from "../../lib/email/worker";
import { checkMailerReadiness } from "../../lib/email/mailer-readiness";
import {
  DeliveryError,
  TestEmailProvider,
  type EmailProvider,
} from "../../lib/email/provider";
assert.ok(
  process.env.TEST_DATABASE_OWNER_URL &&
    process.env.TEST_DATABASE_URL &&
    process.env.TEST_EMAIL_DATABASE_URL,
  "Explicit disposable database connections required",
);
const owner = new Pool({
  connectionString: process.env.TEST_DATABASE_OWNER_URL,
});
const app = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
const mailer = new Pool({
  connectionString: process.env.TEST_EMAIL_DATABASE_URL,
});
after(async () => {
  await owner.end();
  await app.end();
  await mailer.end();
});
test("all app tables have RLS and hosted API roles cannot read private data or invoke helpers", async () => {
  assert.equal(
    (
      await owner.query(
        "SELECT count(*) total FROM pg_tables WHERE schemaname='public' AND NOT rowsecurity",
      )
    ).rows[0].total,
    "0",
  );
  for (const role of ["anon", "authenticated", "service_role"]) {
    const db = await owner.connect();
    try {
      await db.query("BEGIN");
      await db.query(`SET LOCAL ROLE ${role}`);
      await assert.rejects(
        db.query("SELECT * FROM users"),
        /permission denied/,
      );
      await db.query("ROLLBACK");
      await db.query("BEGIN");
      await db.query(`SET LOCAL ROLE ${role}`);
      await assert.rejects(
        db.query("SELECT stay_private.is_platform_admin()"),
        /permission denied/,
      );
      await db.query("ROLLBACK");
    } finally {
      db.release();
    }
  }
});
test("runtime cannot assign platform roles or read outbox/MFA; mailer cannot read identities", async () => {
  await assert.rejects(
    app.query(
      "INSERT INTO users(email,name,password_hash,platform_role) VALUES('forbidden@example.test','Forbidden','not-a-real-password','super_admin')",
    ),
    /permission denied/,
  );
  await assert.rejects(
    app.query("SELECT * FROM email_outbox"),
    /permission denied/,
  );
  assert.equal(
    (await app.query("SELECT count(*) total FROM auth_factors")).rows[0].total,
    "0",
    "Anonymous app context must not read any MFA factors under self-only RLS",
  );
  await assert.rejects(
    mailer.query("SELECT * FROM users"),
    /permission denied/,
  );
});
test("pooled actor context is cleared after transaction completion", async () => {
  const db = await app.connect();
  try {
    await db.query("BEGIN");
    const id = randomUUID();
    await db.query("SELECT set_config('app.user_id',$1,true)", [id]);
    assert.equal((await db.query("SELECT current_actor() id")).rows[0].id, id);
    await db.query("COMMIT");
    assert.equal(
      (await db.query("SELECT current_actor() id")).rows[0].id,
      null,
    );
  } finally {
    db.release();
  }
});
async function queue() {
  await owner.query("TRUNCATE email_outbox");
  return (
    await owner.query(
      "INSERT INTO email_outbox(recipient,subject,body) VALUES('worker@example.test','Test only','Disposable secret token') RETURNING id",
    )
  ).rows[0].id;
}
test("simulated transport never becomes sent and processed content is redacted", async () => {
  const id = await queue();
  const provider = new TestEmailProvider();
  assert.equal(await deliverOne(mailer, provider), true);
  const row = (
    await owner.query("SELECT * FROM email_outbox WHERE id=$1", [id])
  ).rows[0];
  assert.equal(row.status, "simulated");
  assert.ok(!row.body.includes("Disposable"));
  assert.equal(provider.messages.size, 1);
  assert.equal(await deliverOne(mailer, provider), false);
});
test("transient failures back off, exhaust after five attempts, and preserve idempotency", async () => {
  const id = await queue();
  const seen: string[] = [];
  const failing: EmailProvider = {
    async send(m) {
      seen.push(m.id);
      throw new DeliveryError("TEST_TRANSIENT");
    },
  };
  for (let i = 1; i <= 5; i++) {
    await owner.query(
      "UPDATE email_outbox SET next_attempt_at=now() WHERE id=$1",
      [id],
    );
    await deliverOne(mailer, failing);
    const row = (
      await owner.query(
        "SELECT status,attempts,next_attempt_at>now() future FROM email_outbox WHERE id=$1",
        [id],
      )
    ).rows[0];
    assert.equal(row.attempts, i);
    assert.equal(row.status, i === 5 ? "failed" : "queued");
    assert.equal(row.future, true);
    assert.equal(await deliverOne(mailer, failing), false);
  }
  assert.deepEqual([...new Set(seen)], [id]);
});
test("permanent failures dead-letter immediately; concurrent workers process one message once", async () => {
  const id = await queue();
  await deliverOne(mailer, {
    async send() {
      throw new DeliveryError("TEST_PERMANENT", true);
    },
  });
  assert.equal(
    (await owner.query("SELECT status FROM email_outbox WHERE id=$1", [id]))
      .rows[0].status,
    "failed",
  );
  await queue();
  const provider = new TestEmailProvider();
  let calls = 0;
  const counted: EmailProvider = {
    async send(message) {
      calls++;
      return provider.send(message);
    },
  };
  await Promise.all([deliverOne(mailer, counted), deliverOne(mailer, counted)]);
  assert.equal(calls, 1);
  assert.equal(provider.messages.size, 1);
});

test("expired and legacy token emails and unreleased operational mail are withheld and redacted", async () => {
  for (const [kind, body, created, code] of [
    [
      "password_reset",
      "https://example.test/reset?token=synthetic",
      "31 minutes",
      "TOKEN_EXPIRED",
    ],
    [
      "verification",
      "https://example.test/verify?token=synthetic",
      "25 hours",
      "TOKEN_EXPIRED",
    ],
    [
      "staff_invitation",
      "https://example.test/invite?token=synthetic",
      "4 days",
      "TOKEN_EXPIRED",
    ],
    [
      "account_notification",
      "https://example.test/reset?token=synthetic",
      "1 minute",
      "LEGACY_TOKEN_METADATA_MISSING",
    ],
    ["booking_confirmation", "synthetic", "1 minute", "UNRELEASED_EMAIL_KIND"],
  ]) {
    const id = await queue();
    await owner.query(
      "UPDATE email_outbox SET kind=$1,body=$2,created_at=clock_timestamp()-$3::interval WHERE id=$4",
      [kind, body, created, id],
    );
    const provider = new TestEmailProvider();
    assert.equal(await deliverOne(mailer, provider), true);
    const row = (
      await owner.query(
        "SELECT status,body,last_error_code,last_attempt_at FROM email_outbox WHERE id=$1",
        [id],
      )
    ).rows[0];
    assert.equal(row.status, "failed");
    assert.equal(row.last_error_code, code);
    assert.equal(row.last_attempt_at, null);
    assert.ok(!row.body.includes("token="));
    assert.equal(provider.messages.size, 0);
  }
});
test("superseded reset links are not delivered while the latest queued link remains eligible", async () => {
  const old = await queue();
  await owner.query(
    "UPDATE email_outbox SET kind='password_reset',created_at=now()-interval '5 minutes' WHERE id=$1",
    [old],
  );
  const latest = (
    await owner.query(
      "INSERT INTO email_outbox(recipient,subject,body,kind) VALUES('worker@example.test','Reset','synthetic-new-link','password_reset') RETURNING id",
    )
  ).rows[0].id;
  const provider = new TestEmailProvider();
  await deliverOne(mailer, provider);
  assert.equal(provider.messages.size, 0);
  assert.equal(
    (
      await owner.query(
        "SELECT last_error_code FROM email_outbox WHERE id=$1",
        [old],
      )
    ).rows[0].last_error_code,
    "TOKEN_SUPERSEDED",
  );
  await deliverOne(mailer, provider);
  assert.ok(provider.messages.has(latest));
});
test("SMTP attempt limits persist across mailer instances and concurrent workers", async () => {
  await queue();
  await owner.query(
    "INSERT INTO email_outbox(recipient,subject,body) VALUES('second@example.test','Test','synthetic')",
  );
  const second = new Pool({
    connectionString: process.env.TEST_EMAIL_DATABASE_URL,
  });
  const provider = new TestEmailProvider();
  try {
    await Promise.all([
      deliverOne(mailer, provider, 1),
      deliverOne(second, provider, 1),
    ]);
    assert.equal(provider.messages.size, 1);
    assert.equal(await deliverOne(second, provider, 1), false);
    assert.equal(
      (
        await owner.query(
          "SELECT count(*) AS n FROM email_outbox WHERE last_attempt_at IS NOT NULL",
        )
      ).rows[0].n,
      "1",
    );
    await owner.query(
      "UPDATE email_outbox SET last_attempt_at=now()-interval '61 seconds' WHERE last_attempt_at IS NOT NULL",
    );
    assert.equal(await deliverOne(second, provider, 1), true);
    assert.equal(provider.messages.size, 2);
  } finally {
    await second.end();
  }
});
test("global SMTP configuration failures stop the batch without attempting subsequent rows", async () => {
  await queue();
  await owner.query(
    "INSERT INTO email_outbox(recipient,subject,body) VALUES('second@example.test','Test','synthetic')",
  );
  await assert.rejects(
    deliverOne(mailer, {
      async send() {
        throw new DeliveryError("SMTP_AUTH", false, true);
      },
    }),
    (error) => error instanceof DeliveryError && error.haltBatch,
  );
  assert.equal(
    (await owner.query("SELECT sum(attempts) AS n FROM email_outbox")).rows[0]
      .n,
    "1",
  );
  assert.equal(
    (
      await owner.query(
        "SELECT count(*) AS n FROM email_outbox WHERE attempts=0",
      )
    ).rows[0].n,
    "1",
  );
});

test("queued rows that already exhausted attempts cannot be sent again", async () => {
  const id = await queue();
  await owner.query("UPDATE email_outbox SET attempts=5 WHERE id=$1", [id]);
  const provider = new TestEmailProvider();
  await deliverOne(mailer, provider);
  assert.equal(provider.messages.size, 0);
  const row = (
    await owner.query(
      "SELECT status,last_error_code FROM email_outbox WHERE id=$1",
      [id],
    )
  ).rows[0];
  assert.equal(row.status, "failed");
  assert.equal(row.last_error_code, "RETRY_EXHAUSTED");
});

test("worker refuses migration-owner credentials before reading or sending queue contents", async () => {
  const id = await queue(),
    provider = new TestEmailProvider();
  await assert.rejects(
    deliverOne(owner, provider),
    /Restricted mailer role required/,
  );
  assert.equal(provider.messages.size, 0);
  const row = (
    await owner.query("SELECT status,attempts FROM email_outbox WHERE id=$1", [
      id,
    ])
  ).rows[0];
  assert.equal(row.status, "queued");
  assert.equal(row.attempts, 0);
});

test("read-only mailer check verifies stay_mailer privileges without writes and rejects owner/app roles", async () => {
  const id = await queue();
  const result = await checkMailerReadiness(mailer);
  assert.deepEqual(result, {
    role: "stay_mailer",
    outboxByStatus: { queued: 1 },
    readyQueued: 1,
    attemptedCount: 0,
  });
  const row = (
    await owner.query(
      "SELECT status,attempts,last_attempt_at FROM email_outbox WHERE id=$1",
      [id],
    )
  ).rows[0];
  assert.equal(row.status, "queued");
  assert.equal(row.attempts, 0);
  assert.equal(row.last_attempt_at, null);
  await assert.rejects(
    checkMailerReadiness(owner),
    /Restricted mailer role required/,
  );
  await assert.rejects(
    checkMailerReadiness(app),
    /Restricted mailer role required/,
  );
});

test("routed jobs commit once, respect current consent and exclude OTA guests", async () => {
  const id = randomUUID(),
    db = await owner.connect();
  const sink = new TestEmailProvider(),
    origin = "https://staypunch360.com";
  const send = () => deliverOne(mailer, sink, 30, origin);
  const query = (sql: string) => db.query(sql, [id]);
  try {
    await db.query("TRUNCATE email_outbox");
    await db.query("BEGIN; SET LOCAL app.mail_events='on'");
    await query(
      "INSERT INTO leads(id,kind,name,email) VALUES($1,'demo','Example','demo@example.test')",
    );
    await db.query("ROLLBACK");
    assert.equal(await send(), false);
    await db.query("BEGIN; SET LOCAL app.mail_events='on'");
    await query(
      "INSERT INTO leads(id,kind,name,email) VALUES($1,'demo','Example','demo@example.test')",
    );
    await db.query("COMMIT");
    assert.equal((await query("SELECT 1 FROM leads WHERE id=$1")).rowCount, 1);
    assert.equal(await deliverOne(mailer, sink), false);
    await Promise.all([send(), send()]);
    assert.equal(sink.messages.size, 2);
    assert.deepEqual([...sink.messages.values()].map((m) => m.to).sort(), [
      "demo@example.test",
      "demo@staypunch360.com",
    ]);
    await db.query("BEGIN; SET LOCAL app.mail_events='on'");
    await query(
      "INSERT INTO users(id,email,name,password_hash,email_verified_at) VALUES($1,$1::uuid||'@example.test','Example','unused',now())",
    );
    await query(
      "INSERT INTO organizations(id,name,owner_id) VALUES($1,'Example',$1)",
    );
    await query(
      "INSERT INTO properties(id,organization_id,name,status,email,timezone) VALUES($1,$1,'Fern Hotel','active',$1::uuid||'@example.test','Asia/Kolkata')",
    );
    await query(
      "INSERT INTO memberships(property_id,user_id,role) VALUES($1,$1,'owner')",
    );
    await query(
      "INSERT INTO support_tickets(id,property_id,user_id,subject,message) VALUES($1,$1,$1,'Testing','Private content')",
    );
    await query(
      "INSERT INTO maintenance_tickets(id,property_id,ticket_number,priority,title,sla_due_at) VALUES($1,$1,'REF001','critical','Testing',now())",
    );
    await query(
      "INSERT INTO subscriptions(id,property_id,plan_id,status,renews_at) VALUES($1,$1,'starter','active',now()+interval '1 day')",
    );
    await query("UPDATE subscriptions SET renews_at=renews_at WHERE id=$1");
    await query(
      "INSERT INTO saas_subscription_invoices(id,property_id,subscription_id,plan_id,invoice_number,billing_period_start,billing_period_end,currency_code,subtotal_minor,total_minor,status,due_date,idempotency_key) VALUES($1,$1,$1,'starter','INV01',CURRENT_DATE,CURRENT_DATE,'INR',12500,12500,'open',CURRENT_DATE,'test')",
    );
    await query(
      "INSERT INTO guests(id,organization_id,primary_property_id,first_name,full_name,email,email_normalized) VALUES($1,$1,$1,'Example','Example Guest','guest@example.test','guest@example.test')",
    );
    await query(
      "INSERT INTO guest_consents(organization_id,property_id,guest_id,consent_type,granted) VALUES($1,$1,$1,'privacy_policy',true),($1,$1,$1,'booking_terms',true)",
    );
    await query(
      "INSERT INTO reservations(id,organization_id,property_id,confirmation_code,primary_guest_id,booking_source,status,check_in_date,check_out_date,currency_code,idempotency_key,business_date_created) VALUES($1,$1,$1,'HOTEL01',$1,'direct_web','confirmed',current_date+7,current_date+9,'INR','test',current_date)",
    );
    await query(
      "INSERT INTO reservation_status_history(property_id,reservation_id,event_type,to_status) VALUES($1,$1,'created','confirmed'),($1,$1,'modify','confirmed')",
    );
    await db.query("COMMIT");
    assert.equal(
      (
        await db.query(
          "SELECT count(*)::int n FROM email_outbox WHERE subject='pre_arrival'",
        )
      ).rows[0].n,
      1,
    );
    for (let i = 0; i < 7; i++) assert.ok(await send());
    assert.equal(await send(), false);
    const sent = [...sink.messages.values()];
    assert.deepEqual(sent.map((m) => m.mailbox).sort(), [
      "billing",
      "billing",
      "bookings",
      "bookings",
      "demo",
      "demo",
      "notifications",
      "support",
      "support",
    ]);
    assert.ok(sent.some((m) => m.text.includes("INR 125.00")));
    assert.ok(!JSON.stringify(sent).includes("Private content"));
    for (const m of sent.filter((m) => m.mailbox === "bookings")) {
      assert.equal(m.replyTo, id + "@example.test");
      assert.equal(m.brand, "Fern Hotel");
      assert.equal(m.to, "guest@example.test");
    }
    await db.query("BEGIN; SET LOCAL app.mail_events='on'");
    await query(
      "UPDATE saas_subscription_invoices SET status='paid',paid_at=now() WHERE id=$1",
    );
    await query("UPDATE reservations SET status='cancelled' WHERE id=$1");
    await query(
      "INSERT INTO reservation_status_history(property_id,reservation_id,event_type,to_status) VALUES($1,$1,'status_change','cancelled')",
    );
    await db.query("COMMIT");
    await send();
    await send();
    assert.ok(
      [...sink.messages.values()].some((m) => m.subject.includes("cancelled")),
    );
    assert.ok(
      [...sink.messages.values()].some((m) =>
        m.subject.includes("Subscription payment received"),
      ),
    );
    await query("UPDATE reservations SET status='confirmed' WHERE id=$1");
    const reminder = async () => {
      await db.query(
        "UPDATE email_outbox SET status='queued',next_attempt_at=now() WHERE subject='pre_arrival'",
      );
      assert.ok(await send());
    };
    await query(
      "UPDATE properties SET email='unverified@example.test' WHERE id=$1",
    );
    await reminder();
    await query(
      "UPDATE properties SET email=$1::uuid||'@example.test' WHERE id=$1",
    );
    await db.query("BEGIN; SET LOCAL app.mail_events='on'");
    await query(
      "INSERT INTO reservations(organization_id,property_id,confirmation_code,primary_guest_id,booking_source,status,check_in_date,check_out_date,currency_code,idempotency_key,business_date_created) VALUES($1,$1,'OTA01',$1,'ota','confirmed',current_date+7,current_date+9,'INR','ota',current_date)",
    );
    await query(
      "INSERT INTO reservation_status_history(property_id,reservation_id,event_type,to_status) SELECT property_id,id,'created','confirmed' FROM reservations WHERE property_id=$1 AND booking_source='ota'",
    );
    await db.query("COMMIT");
    // D-016: internal hotel OTA alert IS sent (to owner), guest OTA email is NEVER sent.
    assert.equal(await send(), true);
    assert.equal(await send(), false);
    assert.ok(
      [...sink.messages.values()].some(
        (m) =>
          m.mailbox === "notifications" &&
          m.subject.includes("OTA reservation alert") &&
          m.to !== "guest@example.test",
      ),
    );
    assert.ok(
      ![...sink.messages.values()].some(
        (m) => m.mailbox === "bookings" && m.text.includes("OTA01"),
      ),
    );
    await reminder();
    assert.equal(sink.messages.size, 13);
    await db.query("BEGIN; SET LOCAL app.mail_events='on'");
    await query(
      "INSERT INTO folios(id,organization_id,property_id,reservation_id,folio_number,currency_code,settlement_currency_code) VALUES($1,$1,$1,$1,'FOL01','INR','INR')",
    );
    await query(
      "INSERT INTO payment_intents(id,property_id,reservation_id,folio_id,provider,payment_method_type,intent_type,amount_minor,currency_code,display_currency_code,display_amount_minor,status,captured_minor,idempotency_key) VALUES($1,$1,$1,$1,'manual_property','cash','full_payment',10000,'INR','INR',10000,'captured',10000,'pay')",
    );
    await query(
      "INSERT INTO refunds(property_id,reservation_id,folio_id,payment_intent_id,amount_minor,currency_code,reason,status,idempotency_key) VALUES($1,$1,$1,$1,2000,'INR','test','succeeded','refund')",
    );
    await db.query("COMMIT");
    await send();
    await send();
    await send();
    assert.ok(
      [...sink.messages.values()].some(
        (m) =>
          m.mailbox === "billing" &&
          m.text.includes("INR 100.00") &&
          m.to === "guest@example.test",
      ),
    );
    assert.ok(
      [...sink.messages.values()].some(
        (m) => m.mailbox === "billing" && m.text.includes("INR 20.00"),
      ),
    );
    assert.ok(
      [...sink.messages.values()].some(
        (m) =>
          m.mailbox === "notifications" &&
          m.subject.includes("Hotel payment recorded"),
      ),
    );
    await db.query("BEGIN; SET LOCAL app.mail_events='on'");
    await query("UPDATE reservations SET status='checked_out' WHERE id=$1");
    await query(
      "INSERT INTO reservation_status_history(property_id,reservation_id,event_type,to_status) VALUES($1,$1,'status_change','checked_out')",
    );
    await db.query("COMMIT");
    assert.equal(await send(), false);
    await db.query(
      "UPDATE email_outbox SET next_attempt_at=now() WHERE subject='post_stay'",
    );
    assert.ok(await send());
    assert.equal(sink.messages.size, 16);
    await query(
      "INSERT INTO guest_consents(organization_id,property_id,guest_id,consent_type,granted) VALUES($1,$1,$1,'marketing_email',true)",
    );
    await db.query(
      "UPDATE email_outbox SET status='queued' WHERE subject='post_stay'",
    );
    assert.ok(await send());
    assert.equal(sink.messages.size, 17);
    await query("UPDATE reservations SET status='confirmed' WHERE id=$1");
    await query(
      "INSERT INTO guest_consents(organization_id,property_id,guest_id,consent_type,granted) VALUES($1,$1,$1,'booking_terms',false)",
    );
    await reminder();
    assert.equal(sink.messages.size, 17);
    await assert.rejects(
      app.query("SELECT stay_private.mail_context($1)", [id]),
    );
    await assert.rejects(mailer.query("SELECT * FROM guests"));
  } finally {
    await db.query("ROLLBACK");
    db.release();
  }
});

test("cron exits idle, skips overlap and resumes a delayed SMTP retry in a fresh process", async (t) => {
  const run = promisify(execFile);
  const dir = await mkdtemp(join(tmpdir(), "cron-mail-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const key = join(dir, "key.pem"),
    cert = join(dir, "cert.pem");
  await run("openssl", [
    "req",
    "-x509",
    "-newkey",
    "rsa:2048",
    "-nodes",
    "-keyout",
    key,
    "-out",
    cert,
    "-days",
    "1",
    "-subj",
    "/CN=localhost",
    "-addext",
    "subjectAltName=IP:127.0.0.1",
  ]);
  const pass = randomUUID();
  let denied = true,
    logins = 0;
  const ids: string[] = [];
  const server = new SMTPServer({
    secure: true,
    key: await readFile(key),
    cert: await readFile(cert),
    logger: false,
    onAuth(auth, session, done) {
      logins++;
      if (
        denied ||
        !session.secure ||
        auth.username !== "demo@staypunch360.com" ||
        auth.password !== pass
      )
        return done(new Error("Denied"));
      done(null, { user: "demo" });
    },
    onData(stream, session, done) {
      let body = "";
      stream.on("data", (chunk) => (body += chunk));
      stream.on("end", () => {
        assert.equal(
          session.envelope.rcptTo[0].address,
          "demo@staypunch360.com",
        );
        assert.match(body, /From: StayPunch360 <demo@staypunch360.com>/);
        ids.push(body.match(/Message-ID: <([^>]+)>/)![1]);
        if (ids.length === 1)
          return done(Object.assign(new Error("Retry"), { responseCode: 451 }));
        done();
      });
    },
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise<void>((resolve) => server.close(() => resolve())));
  const env = {
    NODE_ENV: "test" as const,
    EMAIL_PROVIDER: "smtp",
    APP_URL: "https://staypunch360.com",
    EMAIL_CRON_ENABLED: "true",
    EMAIL_SENDING_ENABLED: "true",
    SMTP_HOST: "127.0.0.1",
    SMTP_SECURE: "true",
    SMTP_PORT: String((server.server.address() as AddressInfo).port),
    EMAIL_DATABASE_URL: process.env.TEST_EMAIL_DATABASE_URL,
    NODE_EXTRA_CA_CERTS: cert,
    ...Object.fromEntries(
      mailboxes.map((box) => ["SMTP_" + box.toUpperCase() + "_PASSWORD", pass]),
    ),
  };
  const cron = () =>
    run(process.execPath, ["--import", "tsx", "scripts/deliver-email.ts"], {
      env,
      timeout: 20000,
    });
  await owner.query("TRUNCATE email_outbox");
  assert.match((await cron()).stdout, /processed: 0/);
  const lock = await mailer.connect();
  try {
    await lock.query("SELECT pg_advisory_lock(360466)");
    assert.match((await cron()).stdout, /already running/);
  } finally {
    await lock.query("SELECT pg_advisory_unlock(360466)");
    lock.release();
  }
  assert.equal(logins, 0);
  await owner.query(
    "BEGIN; SET LOCAL app.mail_events='on'; INSERT INTO leads(kind,name,email) VALUES('demo','Cron Test','cron@example.test'); DELETE FROM email_outbox WHERE subject='enquiry_ack'; COMMIT",
  );
  const row = async () =>
    (
      await owner.query(
        "SELECT id,status,attempts,next_attempt_at>now() delayed FROM email_outbox WHERE subject='enquiry'",
      )
    ).rows[0];
  await assert.rejects(cron(), (err) => {
    const e = err as { stderr: string };
    return e.stderr.includes("Email worker failed") && !e.stderr.includes(pass);
  });
  assert.ok(logins > 0);
  assert.equal((await row()).attempts, 0);
  denied = false;
  await cron();
  const saved = await row();
  assert.equal(saved.status, "queued");
  assert.equal(saved.delayed, true);
  assert.equal(saved.attempts, 1);
  await cron();
  assert.equal(ids.length, 1);
  await owner.query(
    "UPDATE email_outbox SET next_attempt_at=now() WHERE id=$1",
    [saved.id],
  );
  await Promise.all([cron(), cron()]);
  assert.equal((await row()).status, "sent");
  assert.equal((await row()).attempts, 2);
  assert.deepEqual(ids, Array(2).fill(saved.id + "@staypunch360.com"));
  assert.match((await cron()).stdout, /processed: 0/);
  assert.equal(ids.length, 2);
});
