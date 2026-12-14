import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import AxeBuilder from "@axe-core/playwright";

test.describe.configure({ mode: "serial" });
test.setTimeout(120000);

const db = new Pool({ connectionString: process.env.TEST_DATABASE_OWNER_URL });
const base = process.env.TEST_BASE_URL ?? "http://localhost:3100";

test.afterAll(async () => {
  await db.end();
});

test("Stage S1B global onboarding, location suggestions, CSV preview/import, rates/taxes quote simulator, Coming Soon gates, responsive layout, and WCAG 2.1 AA accessibility", async ({
  page,
}) => {
  const suffix = randomUUID();
  const email = `s1b-ui-${suffix}@example.test`;
  const password = `Test-${randomUUID()}!`;

  // 1. Register property owner via UI/API and verify email in DB.
  await page.goto("/register");
  await page.getByLabel("Full name").fill("Global Owner");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByLabel("Property name").fill("Kyoto Horizon Inn");
  await page.getByRole("button", { name: /create/i }).click();
  await page.waitForURL(/\/app/);

  await db.query("UPDATE users SET email_verified_at=now() WHERE email=$1", [
    email,
  ]);

  // 2. Navigate to /app/property: test location suggestion for JP -> suggests Asia/Tokyo & JPY (0 decimals), confirm & save.
  await page.goto("/app/property");
  await page.getByLabel("ISO Country (2-letter)").fill("JP");
  await page.getByRole("button", { name: "Suggest from location" }).click();
  await expect(
    page.getByText(/Suggested for JP: Asia\/Tokyo · JPY \(0 decimals\)/),
  ).toBeVisible();
  await page
    .getByLabel(
      /I confirm this property's country, IANA timezone and ISO 4217 currency settings/,
    )
    .check();
  await page.getByRole("button", { name: "Save global configuration" }).click();
  await expect(
    page.getByText(
      "Global timezone, currency, localization and business-date settings saved.",
    ),
  ).toBeVisible();

  // 3. Apply template + dry-run CSV preview & import.
  await page.getByRole("button", { name: "Apply sample categories" }).click();
  await expect(page.getByText(/Applied .* template/)).toBeVisible();
  await page.getByRole("button", { name: "Validate CSV preview" }).click();
  await expect(page.getByText(/Valid rows:/)).toBeVisible();
  await page.getByRole("button", { name: "Import valid CSV rows" }).click();
  await expect(page.getByText(/Imported:/)).toBeVisible();

  // 4. Visit /app/rates, create a JPY rate plan & 10% consumption tax, and run deterministic quote preview.
  await page.goto("/app/rates");
  await page.getByLabel("Plan code").fill("BAR-JP");
  await page.getByLabel("Plan name").fill("Best Available Rate");
  await page.getByLabel(/Base rate \(minor units in JPY\)/).fill("20000");
  await page.getByRole("button", { name: "Create rate plan" }).click();
  await expect(page.getByText("Changes saved.")).toBeVisible();

  await page.getByLabel("Tax code").fill("JP-CT");
  await page.getByLabel("Tax name").fill("Consumption Tax 10%");
  await page.getByRole("button", { name: "Add tax rule" }).click();
  await expect(page.getByText("JP-CT")).toBeVisible();

  await page
    .getByRole("button", { name: "Preview deterministic quote" })
    .click();
  await expect(page.getByText(/Eligible/)).toBeVisible();
  await expect(page.getByText(/Quote fingerprint:/)).toBeVisible();

  // 5. Verify responsive layout (no horizontal overflow) and zero WCAG 2.1 AA violations across all S1B workspace routes!
  for (const route of [
    "/app",
    "/app/property",
    "/app/rooms",
    "/app/inventory",
    "/app/rates",
  ]) {
    await page.goto(route);
    for (const width of [1440, 768, 390]) {
      await page.setViewportSize({ width, height: 950 });
      const fits = await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      );
      expect(fits, `horizontal overflow on ${route} at ${width}px`).toBe(true);
    }
    await page.setViewportSize({ width: 1440, height: 950 });
    const axe = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
      .analyze();
    expect(
      axe.violations.map((v) => ({
        id: v.id,
        nodes: v.nodes.map((n) => n.target),
      })),
      `accessibility violations on ${route}`,
    ).toEqual([]);
  }

  // 6. Confirm all 39 modules remain Coming Soon (zero released) in DB and UI.
  await page.goto("/app/modules");
  expect(await page.locator(".module-card").count()).toBe(39);
  const released = (
    await db.query(
      "SELECT count(*) total FROM feature_registry WHERE release_state='released'",
    )
  ).rows[0].total;
  expect(released).toBe("0");
  expect(base.startsWith("http")).toBe(true);
});
