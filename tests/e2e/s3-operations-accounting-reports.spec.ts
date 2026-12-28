import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import AxeBuilder from "@axe-core/playwright";

test.describe.configure({ mode: "serial" });
test.setTimeout(150000);

const db = new Pool({ connectionString: process.env.TEST_DATABASE_OWNER_URL });

test.afterAll(async () => {
  await db.end();
});

test("Stage S3 housekeeping, scoped QR guest portal, maintenance downtime, accounting/GST journals, reconciled KPI reports, responsive layout, WCAG 2.1 AA, and Coming Soon gates", async ({
  page,
}) => {
  const suffix = randomUUID();
  const email = `s3-ui-${suffix}@example.test`;
  const testCredential = [randomUUID(), "Aa1!"].join("-");

  // 1. Register property owner via UI and verify email in disposable DB.
  await page.goto("/register");
  await page.getByLabel("Your name").fill("S3 Operator");
  await page.getByLabel("Property name").fill("Malabar Grove Resort");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password (12–72 bytes)").fill(testCredential);
  await page.getByRole("button", { name: /Create my workspace/i }).click();
  await page.waitForURL(/\/app/);

  await db.query("UPDATE users SET email_verified_at=now() WHERE email=$1", [
    email,
  ]);

  // Configure global property (IN / Asia/Kolkata / INR) and apply sample categories.
  await page.goto("/app/property");
  await page.getByLabel("ISO Country (2-letter)").fill("IN");
  await page.getByRole("button", { name: "Suggest from location" }).click();
  await expect(
    page.getByText(/Suggested for IN: Asia\/Kolkata · INR/),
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

  // Add physical inventory units (101 for active stay + QR, 102 for maintenance downtime).
  await page.goto("/app/rooms");
  await page.getByLabel("Unit code").fill("101");
  await page.getByLabel("Unit name").fill("Garden Room 101");
  await page.getByRole("button", { name: "Add unit" }).click();
  await expect(
    page.getByRole("cell", { name: "101", exact: true }),
  ).toBeVisible();

  await page.getByLabel("Unit code").fill("102");
  await page.getByLabel("Unit name").fill("Garden Room 102");
  await page.getByRole("button", { name: "Add unit" }).click();
  await expect(
    page.getByRole("cell", { name: "102", exact: true }),
  ).toBeVisible();

  // Create guest and check in a reservation so an active in-house stay exists for QR scoping.
  await page.goto("/app/guests");
  await page.getByLabel("Guest first name").fill("Aarav");
  await page.getByLabel("Guest last name").fill("Menon");
  await page
    .getByLabel("Guest email")
    .fill(`aarav-${suffix.slice(0, 6)}@example.test`);
  await page.getByRole("button", { name: "Save guest profile" }).click();
  await expect(
    page.getByText("Guest profile and append-only consent entries saved."),
  ).toBeVisible();

  await page.goto("/app/reservations");
  await page.getByRole("button", { name: "Create reservation" }).click();
  await expect(
    page.getByText(/Reservation SP-.* created via canonical inventory ledger/),
  ).toBeVisible();
  await page.getByRole("button", { name: "Check in" }).first().click();
  await expect(page.getByText(/Check-in SP-.* completed/)).toBeVisible();

  // 2. Housekeeping board, room state transitions, linen/minibar ledger, and scoped QR issuance.
  await page.goto("/app/housekeeping");
  await page.getByRole("button", { name: "Update room state" }).click();
  await expect(
    page.getByText("Room housekeeping state transitioned to dirty."),
  ).toBeVisible();

  await page.getByRole("button", { name: "Create housekeeping task" }).click();
  await expect(
    page.getByText("Housekeeping task created with offline idempotency key."),
  ).toBeVisible();

  await page.getByRole("button", { name: "Mark clean" }).first().click();
  await expect(
    page.getByText("Housekeeping task marked completed."),
  ).toBeVisible();

  await page.getByRole("button", { name: "Inspect & approve" }).first().click();
  await expect(
    page.getByText("Housekeeping task marked inspected."),
  ).toBeVisible();

  await page.getByRole("button", { name: "Save stock item" }).click();
  await expect(page.getByText("Catalog item LIN-SHEET saved.")).toBeVisible();

  await page.getByRole("button", { name: "Record stock movement" }).click();
  await expect(
    page.getByText(
      "Stock movement (laundry_send) recorded in append-only ledger.",
    ),
  ).toBeVisible();

  await page.getByRole("button", { name: "Issue room QR link" }).click();
  await expect(
    page.getByText("Room-scoped QR guest service token issued."),
  ).toBeVisible();
  const qrHref = await page
    .getByRole("link", { name: "Open QR guest portal" })
    .getAttribute("href");
  expect(qrHref).toMatch(/^\/qr\//);

  // 3. Scoped QR Guest Portal: submit request, verify stay scoping, and confirm invalid token 404.
  await page.goto(qrHref!);
  await expect(
    page.getByText(
      /QR Guest Services Preview · Coming Soon · Scoped to Active Stay/,
    ),
  ).toBeVisible();
  await expect(page.getByText(/Welcome, Aarav — Room 101/)).toBeVisible();

  await page.getByLabel("Request summary").fill("Two extra bath towels");
  await page
    .getByLabel("Additional notes (optional)")
    .fill("Deliver after 6 PM please");
  await page.getByRole("button", { name: "Submit guest request" }).click();
  await expect(
    page.getByText("Your room service request has been sent to our team."),
  ).toBeVisible();
  await expect(page.getByText("Two extra bath towels")).toBeVisible();

  const invalidToken = `invalid-${randomUUID().replaceAll("-", "")}`;
  const invalidApiRes = await page.request.get(`/api/qr/${invalidToken}`);
  expect(invalidApiRes.status()).toBe(404);
  await page.goto(`/qr/${invalidToken}`);
  await expect(
    page.getByText(/This page could not be found|404/i),
  ).toBeVisible();
  await expect(page.getByText("Malabar Grove Resort")).toHaveCount(0);

  // 4. Maintenance: register asset, trigger PM schedule, open downtime ticket, resolve.
  await page.goto("/app/maintenance");
  await page.getByRole("button", { name: "Register asset" }).click();
  await expect(
    page.getByText("Maintenance asset AC-101 registered."),
  ).toBeVisible();

  await page.getByRole("button", { name: "Generate due PM tickets" }).click();
  await expect(
    page.getByText(/Preventive maintenance check complete \(\d+ due ticket/),
  ).toBeVisible();

  await page.getByRole("button", { name: "Open maintenance ticket" }).click();
  await expect(
    page.getByText(
      "Maintenance ticket opened and S1B sellability block applied.",
    ),
  ).toBeVisible();

  await page.getByRole("button", { name: "Resolve" }).first().click();
  await expect(page.getByText(/Maintenance ticket resolved/)).toBeVisible();

  // 5. Accounting: corporate city ledger, sequential India GST invoice, balanced double-entry journal.
  await page.goto("/app/accounting");
  await page.getByRole("button", { name: "Create corporate account" }).click();
  await expect(page.getByText("Corporate account CORP01 saved.")).toBeVisible();

  await page.getByRole("button", { name: "Issue tax invoice" }).click();
  await expect(
    page.getByText(/Sequential tax invoice .* issued/),
  ).toBeVisible();

  await page
    .getByRole("button", { name: "Generate balanced journal batch" })
    .click();
  await expect(
    page.getByText(/Balanced double-entry journal .* generated/),
  ).toBeVisible();
  await expect(page.getByLabel("Journal CSV preview")).toBeVisible();

  // 6. Reports: reconciled KPIs, currency-segregated owner rollup, custom report, CSV lineage export.
  await page.goto("/app/reports");
  await expect(page.getByText(/Reconciled manager KPIs/)).toBeVisible();
  await expect(
    page.getByText(/Multi-property owner rollup .*currency-segregated/),
  ).toBeVisible();

  await page.getByRole("button", { name: "Save custom report" }).click();
  await expect(
    page.getByText('Saved custom report "Daily Manager KPI Pack".'),
  ).toBeVisible();

  await page.getByRole("button", { name: "Export reconciled report" }).click();
  await expect(page.getByLabel("Export preview")).toBeVisible();
  await expect(
    page.getByText(/Recent append-only export lineage/),
  ).toBeVisible();

  // 7. Responsive overflow (1440px, 768px, 390px) and WCAG 2.1 AA across all Stage S3 routes!
  for (const route of [
    "/app/housekeeping",
    "/app/maintenance",
    "/app/accounting",
    "/app/reports",
    qrHref!,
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

  // 8. Confirm all 39 modules remain Coming Soon (zero released) in DB and UI.
  await page.goto("/app/modules");
  expect(await page.locator(".module-card").count()).toBe(39);
  const released = (
    await db.query(
      "SELECT count(*) total FROM feature_registry WHERE release_state='released'",
    )
  ).rows[0].total;
  expect(released).toBe("0");
});
