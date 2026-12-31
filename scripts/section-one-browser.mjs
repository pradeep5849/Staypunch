import assert from "node:assert/strict";
import { chromium } from "@playwright/test";
assert(
  process.send &&
    process.env.GITHUB_ACTIONS === "true" &&
    !process.env.CHANNEX_STAGING_API_KEY &&
    !process.env.DATABASE_URL,
);
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ baseURL: "http://localhost:3100" });
  await page.goto("/login");
  await page.getByLabel("Email address").fill("sp76@example.invalid");
  await page
    .getByLabel("Password", { exact: true })
    .fill(process.env.FIXTURE_PASSWORD);
  await page.getByRole("button", { name: /Sign in/i }).click();
  await page.waitForURL(/\/app/);
  await page.goto("/app/channels");
  const [start, end] = process.argv.slice(2);
  await page.locator("#s4-h-start").fill(start);
  await page.locator("#s4-h-end").fill(end);
  assert.equal(
    new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Kolkata" }).format(
      new Date(),
    ),
    start,
  );
  const watch = (path) =>
    page.waitForResponse(
      (r) => r.request().method() === "POST" && r.url().endsWith("/" + path),
    );
  const [enqueue, processResult] = await Promise.all([
    watch("channel-ari-sync"),
    watch("channel-outbox-process"),
    page.getByRole("button", { name: /Sync ARI & process outbox/ }).click(),
  ]);
  assert(enqueue.ok() && processResult.ok());
  const { outbox, idempotentReplay } = (await enqueue.json()).record;
  const { items } = (await processResult.json()).record;
  assert(
    idempotentReplay === false &&
      items.length === 1 &&
      String(items[0].id) === String(outbox.id) &&
      items[0].status === "succeeded",
  );
  const tasks = items[0].providerMessageId.split(",");
  await page
    .locator(".notice.ok")
    .filter({ hasText: items[0].providerMessageId })
    .first()
    .waitFor();
  process.send({
    id: String(outbox.id),
    key: outbox.idempotency_key,
    hash: outbox.payload_sha256,
    tasks,
  });
} catch {
  console.error(
    "Section 1 UI incomplete. Check provider history before any retry.",
  );
  process.exitCode = 1;
} finally {
  await browser.close();
}
