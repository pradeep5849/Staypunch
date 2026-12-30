import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import AxeBuilder from "@axe-core/playwright";

test.describe.configure({ mode: "serial" });
test.setTimeout(120000);

const db = new Pool({ connectionString: process.env.TEST_DATABASE_OWNER_URL });

test.afterAll(async () => {
  await db.end();
});

test("Stage S2 guest CRM, registration cards, promo codes, reservations lifecycle, folios, front-desk night audit, hosted booking preview, responsive layout, WCAG 2.1 AA, and Coming Soon gates", async ({
  page,
}) => {
  const suffix = randomUUID();
  const email = `s2-ui-${suffix}@example.test`;
  const testCredential = [randomUUID(), "Aa1!"].join("-");

  // 1. Register property owner via UI and verify email in disposable DB.
  await page.goto("/register");
  await page.getByLabel("Your name").fill("S2 Operator");
  await page.getByLabel("Property name").fill("Thames Heritage Suites");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password (12–72 bytes)").fill(testCredential);
  await page.getByRole("button", { name: /Create my workspace/i }).click();
  await page.waitForURL(/\/app/);

  await db.query("UPDATE users SET email_verified_at=now() WHERE email=$1", [
    email,
  ]);

  // Configure global property (GB / Europe/London / GBP) and apply sample room categories.
  await page.goto("/app/property");
  await page.getByLabel("ISO Country (2-letter)").fill("GB");
  await page.getByRole("button", { name: "Suggest from location" }).click();
  await expect(
    page.getByText(/Suggested for GB: Europe\/London · GBP/),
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
  await page.getByRole("button", { name: "Apply sample categories" }).click();
  await expect(page.getByText(/Applied .* template/)).toBeVisible();

  // 2. Guest CRM: create guest profile with consent, registration card, and promo code.
  await page.goto("/app/guests");
  await page.getByLabel("Guest first name").fill("Clara");
  await page.getByLabel("Guest last name").fill("Bennett");
  await page
    .getByLabel("Guest email")
    .fill(`clara-${suffix.slice(0, 6)}@example.test`);
  await page.getByRole("button", { name: "Save guest profile" }).click();
  await expect(
    page.getByText("Guest profile and append-only consent entries saved."),
  ).toBeVisible();
  await expect(page.getByRole("cell", { name: "Clara Bennett" })).toBeVisible();

  await page
    .getByRole("button", { name: "Save registration template" })
    .click();
  await expect(
    page.getByText("Registration card template saved."),
  ).toBeVisible();
  await page.getByLabel("Signed by name").fill("Clara Bennett");
  await page.getByRole("button", { name: "Capture registration card" }).click();
  await expect(
    page.getByText("Printable guest registration card captured."),
  ).toBeVisible();

  await page.getByLabel("Promo code").fill("LONDON10");
  await page.getByLabel("Promotion name").fill("London Direct 10%");
  await page.getByRole("button", { name: "Create promo code" }).click();
  await expect(page.getByRole("cell", { name: "LONDON10" })).toBeVisible();

  // 3. Reservations & Folios: create confirmed booking, open folio, check in, check out.
  await page.goto("/app/reservations");
  await page.getByRole("button", { name: "Create reservation" }).click();
  await expect(
    page.getByText(/Reservation SP-.* created via canonical inventory ledger/),
  ).toBeVisible();

  await page.getByRole("button", { name: "Open folio" }).first().click();
  await expect(page.getByText(/Open folio for SP-.* completed/)).toBeVisible();

  await page.getByRole("button", { name: "Check in" }).first().click();
  await expect(page.getByText(/Check-in SP-.* completed/)).toBeVisible();

  await page.getByRole("button", { name: "Check out" }).first().click();
  await expect(page.getByText(/Check-out SP-.* completed/)).toBeVisible();

  // Open Direct Booking Engine link from Reservations workbench!
  const previewHref = await page
    .getByRole("link", { name: "Open Direct Booking Engine" })
    .getAttribute("href");
  expect(previewHref).toMatch(/^\/book\//);

  // 4. Front Desk: create group block, open shift, run immutable night audit day-close.
  await page.goto("/app/front-desk");
  await page.getByLabel("Group code").fill("SUMMIT26");
  await page.getByLabel("Group name").fill("Thames Summit 2026");
  await page.getByRole("button", { name: "Create group block" }).click();
  await expect(page.getByRole("cell", { name: "SUMMIT26" })).toBeVisible();

  await page.getByRole("button", { name: "Open front-desk shift" }).click();
  await expect(page.getByText("Front-desk shift opened.")).toBeVisible();

  await page.getByRole("button", { name: "Run night audit day-close" }).click();
  await expect(
    page.getByText(/Immutable night audit day-close completed/),
  ).toBeVisible();

  // 5. Direct Booking Engine page with UTM & settlement currency clarity + live payment gateway disabled notice.
  const previewUrl = `${previewHref}&displayCurrency=USD&ref=VIP10`;
  await page.goto(previewUrl);
  await expect(
    page.getByText(
      /Direct Booking Engine · Pay at Property & Sandbox Checkout · Live Payment Gateway Disabled/,
    ),
  ).toBeVisible();
  await expect(
    page.getByText(/Authoritative charge and settlement occur in GBP/),
  ).toBeVisible();
  await expect(page.getByText(/referral=VIP10/)).toBeVisible();

  // 6. Responsive overflow (1440px, 768px, 390px) and WCAG 2.1 AA across all Stage S2 routes!
  for (const route of [
    "/app/guests",
    "/app/reservations",
    "/app/front-desk",
    previewUrl,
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

  // 7. Confirm all 39 modules remain Coming Soon (zero released) in DB and UI.
  await page.goto("/app/modules");
  expect(await page.locator(".module-card").count()).toBe(39);
  const released = (
    await db.query(
      "SELECT count(*) total FROM feature_registry WHERE release_state='released'",
    )
  ).rows[0].total;
  expect(released).toBe("0");
});
