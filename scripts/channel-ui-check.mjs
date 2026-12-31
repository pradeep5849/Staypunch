// Browser-only interactions. No provider credentials or direct API submissions.
import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
const local = !process.env.GITHUB_ACTIONS;
assert(
  !process.env.CHANNEX_STAGING_API_KEY && !process.env.MIGRATION_DATABASE_URL,
);
const browser = await chromium.launch(
  local ? { executablePath: "/usr/bin/chromium" } : {},
);
const page = await browser.newPage({ baseURL: "http://localhost:3100" });
const twin = "TWIN-BAR",
  double = "DOUBLE-BAR",
  bb = "DOUBLE-BB";
const cases = [
  [[twin, 22, 22, { rate: 333 }]],
  [
    [twin, 21, 21, { rate: 333 }],
    [double, 25, 25, { rate: 444 }],
    [bb, 29, 29, { rate: 456.23 }],
  ],
  [
    [twin, 1, 10, { rate: 241 }],
    [double, 10, 16, { rate: 312.66 }],
    [bb, 1, 20, { rate: 111 }],
  ],
  [
    [twin, 23, 23, { minimum: 3 }],
    [double, 25, 25, { minimum: 2 }],
    [bb, 15, 15, { minimum: 5 }],
  ],
  [
    [twin, 14, 14, { stop: "yes" }],
    [double, 16, 16, { stop: "yes" }],
    [bb, 20, 20, { stop: "yes" }],
  ],
  [
    [twin, 1, 10, { cta: "yes", ctd: "no", maximum: 4, minimum: 1 }],
    ["TWIN-BB", 12, 16, { cta: "no", ctd: "yes", minimum: 6 }],
    [double, 10, 16, { cta: "yes", minimum: 2 }],
    [bb, 1, 20, { minimum: 10 }],
  ],
  [
    [twin, "05-01", "12-01", { rate: 432, cta: "no", ctd: "no", minimum: 2 }],
    [double, "05-01", "12-01", { rate: 342, minimum: 3 }],
  ],
  [
    ["Twin Room", 21, 21, { units: 7 }],
    ["Double Room", 25, 25, { units: 0 }],
  ],
  [
    ["Twin Room", 10, 16, { units: 3 }],
    ["Double Room", 17, 24, { units: 4 }],
  ],
];
let stage = "login";
const date = (n) =>
  "2027-" + (typeof n === "number" ? "11-" + String(n).padStart(2, "0") : n);
async function submit(name, count) {
  const response = page.waitForResponse((r) =>
    r.url().endsWith("/channel-ari-sync"),
  );
  await page.getByRole("button", { name }).click();
  const r = await response;
  console.log("UI evidence", stage, "PMS", r.status());
  assert(r.ok());
  const msg = page
    .locator(".notice.ok")
    .filter({ hasText: "Outbox processed" })
    .first();
  await msg.waitFor();
  const text = await msg.innerText();
  const ids = text.match(/[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}/g) ?? [];
  console.log("UI evidence", stage, ids.join(",") || "no task");
  if (!local) {
    assert.equal(ids.length, count);
    await new Promise((resolve) => {
      process.once("message", resolve);
      process.send(stage);
    });
  }
}
try {
  await page.goto("/login");
  await page.getByLabel("Email address").fill("sp76@example.invalid");
  await page
    .getByLabel("Password", { exact: true })
    .fill(process.env.FIXTURE_PASSWORD);
  await page.getByRole("button", { name: /Sign in/i }).click();
  await page.waitForURL(/\/app/);
  stage = 1;
  await page.goto("/app/channels");
  const start = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  const end = new Date(Date.parse(start + "T00:00:00Z") + 499 * 86400000)
    .toISOString()
    .slice(0, 10);
  await page.locator("#s4-h-start").fill(start);
  await page.locator("#s4-h-end").fill(end);
  await submit(/Sync ARI & process outbox/, 2);
  for (const rows of cases) {
    stage++;
    await page.goto("/app/channels");
    await page.getByText("Bulk edit channel calendar", { exact: true }).click();
    const stock = stage >= 9;
    if (stock)
      await page
        .locator("details:has(summary:text('Bulk edit')) select")
        .first()
        .selectOption("1");
    for (const [i, [target, from, to, changes]] of rows.entries()) {
      if (i)
        await page
          .getByRole("button", { name: "Add change", exact: true })
          .click();
      const field = (k) => page.locator('[name="' + k + i + '"]');
      await field("target").selectOption({
        label: target + (stock ? "" : " · USD"),
      });
      await field("from").fill(date(from));
      await field("to").fill(date(to));
      for (const [k, v] of Object.entries(changes))
        if (typeof v === "string") await field(k).selectOption(v);
        else await field(k).fill(String(v));
    }
    await submit("Save channel changes", 1);
  }
} catch (e) {
  console.error("UI stopped", stage, e.name);
  if (local) console.error(e.message.split("\n")[0].slice(0, 100));
  process.exitCode = 1;
} finally {
  await browser.close();
}
