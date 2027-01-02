import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  buildCheckoutInvoiceEventKey,
  buildDailyDigestEventKey,
  buildMfaEventKey,
  buildNewDeviceEventKey,
} from "../lib/email/events";

test("D-016 event key builders are deterministic and collision-free across topics", () => {
  const keys = new Set([
    buildMfaEventKey("mfa_enabled", "u1", "f1"),
    buildMfaEventKey("mfa_disabled", "u1", "f1"),
    buildNewDeviceEventKey("u1", "s1"),
    buildCheckoutInvoiceEventKey("inv1"),
    buildDailyDigestEventKey("p1", "2027-01-02"),
  ]);
  assert.equal(keys.size, 5);
  assert.equal(
    buildDailyDigestEventKey("p1", "2027-01-02"),
    "daily_digest:p1:2027-01-02",
  );
});

test("EmailBrandingPanel and CommunicationStatusBadge are mounted in workspace pages", () => {
  const page = readFileSync("app/app/[[...section]]/page.tsx", "utf8");
  assert.match(page, /<EmailBrandingPanel/);
  assert.match(page, /<CommunicationStatusBadge/);
});

test("email-branding API route enforces authentication, same-origin CSRF, RBAC and disabled test send", () => {
  const route = readFileSync(
    "app/api/workspace/email-branding/route.ts",
    "utf8",
  );
  assert.match(route, /checkOrigin\(req\)/);
  assert.match(route, /requireActor\(\)/);
  assert.match(route, /\["owner", "manager"\]\.includes\(member\.role\)/);
  assert.match(route, /EMAIL_SENDING_ENABLED !== "true"/);
  assert.match(route, /email_verified_at/);
  assert.match(route, /await audit\(/);
});

test("all five remaining D-016 email emitters are wired into application call sites", () => {
  const sec = readFileSync(
    "lib/s6/enterprise-security-api-service.ts",
    "utf8",
  );
  const auth = readFileSync("app/api/auth/[action]/route.ts", "utf8");
  const acct = readFileSync("lib/s3/accounting-gst-service.ts", "utf8");
  const events = readFileSync("lib/email/events.ts", "utf8");
  assert.match(sec, /topic: "mfa_enabled"/);
  assert.match(sec, /topic: "mfa_disabled"/);
  assert.match(auth, /topic: "new_device_login"/);
  assert.match(acct, /topic: "checkout_invoice"/);
  assert.match(events, /export async function queueDailyDigestForProperty/);
});
