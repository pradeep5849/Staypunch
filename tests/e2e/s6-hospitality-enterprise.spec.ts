import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import AxeBuilder from "@axe-core/playwright";

test.describe.configure({ mode: "serial" });
test.setTimeout(180000);

const db = new Pool({ connectionString: process.env.TEST_DATABASE_OWNER_URL });

test.afterAll(async () => {
  await db.end();
});

test("Stage S6-4: F&B POS/KOT, Spa/Activities/Owner, Banquets/BEO, Enterprise SSO/MFA/API workbenches, 39/39 preview visibility, responsive layout, WCAG 2.1 AA, and 0/39 release lock", async ({
  page,
}) => {
  const suffix = randomUUID();
  const ownerEmail = `s64-owner-${suffix}@example.test`;
  const ownerCred = [randomUUID(), "Aa1!"].join("-");
  const shotDir = process.env.CAPTURE_S6_SCREENSHOTS || "";

  // 1. Register property owner and verify email.
  await page.goto("/register");
  await page.getByLabel("Your name").fill("S6 Hospitality Owner");
  await page.getByLabel("Property name").fill("Alleppey Backwater Resort");
  await page.getByLabel("Email address").fill(ownerEmail);
  await page.getByLabel("Password (12–72 bytes)").fill(ownerCred);
  await page.getByRole("button", { name: /Create my workspace/i }).click();
  await page.waitForURL(/\/app/);

  await db.query("UPDATE users SET email_verified_at=now() WHERE email=$1", [
    ownerEmail,
  ]);

  // 2. Verify /app/pos (S6-1): Outlet -> Menu Item -> POS Order & KOT -> Mark Served -> Stock Receipt.
  await page.goto("/app/pos");
  await expect(
    page.getByText(
      /F&B POS, Kitchen Order Tickets \(KOT\), QR Dining & Retail Stock Preview/,
    ),
  ).toBeVisible();

  await page.getByLabel("Outlet Name").fill("Backwater Spice Terrace");
  await page.getByRole("button", { name: "Save POS outlet" }).click();
  await expect(page.getByText("POS outlet saved.")).toBeVisible();
  await expect(
    page.getByLabel("Target Outlet").locator("option", {
      hasText: "Backwater Spice Terrace",
    }),
  ).toHaveCount(1);

  await page.getByLabel("Item Name").fill("Karimeen Pollichathu");
  await page.getByRole("button", { name: "Save menu item" }).click();
  await expect(page.getByText("Menu item saved.")).toBeVisible();
  await expect(
    page.getByLabel("Menu Item").locator("option", {
      hasText: "Karimeen Pollichathu",
    }),
  ).toHaveCount(1);

  await page
    .getByRole("button", { name: "Create POS order & fire KOT" })
    .click();
  await expect(
    page.getByText("POS order created and KOT fired."),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Mark served" }).first(),
  ).toBeVisible();
  await page.getByRole("button", { name: "Mark served" }).first().click();
  await expect(page.getByText(/marked served/)).toBeVisible();

  await page.getByRole("button", { name: "Record stock receipt" }).click();
  await expect(
    page.getByText("Immutable stock movement recorded."),
  ).toBeVisible();

  if (shotDir) {
    await page.setViewportSize({ width: 1440, height: 950 });
    await page.screenshot({ path: `${shotDir}/s6-pos-1440.png` });
  }
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 950 });
    const fits = await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    );
    expect(fits, `horizontal overflow on /app/pos at ${width}px`).toBe(true);
  }
  await page.setViewportSize({ width: 1440, height: 950 });
  const posAxe = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
    .analyze();
  expect(
    posAxe.violations.map((v) => ({
      id: v.id,
      nodes: v.nodes.map((n) => n.target),
    })),
    "accessibility violations on /app/pos",
  ).toEqual([]);

  // 3. Verify /app/activities (S6-2): Spa Resource -> Waiver Enforcement -> Book Slot -> Concierge -> Owner Account & Statement.
  await page.goto("/app/activities");
  await expect(
    page.getByText(
      /Spa, Resort Activities, Concierge & Owner\/Timeshare Portal Preview/,
    ),
  ).toBeVisible();

  await page.getByLabel("Resource Name").fill("Ayurveda Sanctuary Suite");
  await page.getByRole("button", { name: "Save activity resource" }).click();
  await expect(page.getByText("Activity resource saved.")).toBeVisible();
  await expect(
    page.getByLabel("Select Resource").locator("option", {
      hasText: "Ayurveda Sanctuary Suite",
    }),
  ).toHaveCount(1);

  // Attempt booking without signing mandatory waiver -> blocked with alert!
  await page.getByRole("button", { name: "Book activity slot" }).click();
  await expect(page.locator('.error[role="alert"]')).toContainText(/waiver/i);

  await page.getByLabel("Guest waiver signed").check();
  await page.getByRole("button", { name: "Book activity slot" }).click();
  await expect(page.getByText("Activity slot booked.")).toBeVisible();

  await page
    .getByLabel("Concierge Service Title")
    .fill("COK Airport Houseboat Transfer");
  await page.getByRole("button", { name: "Schedule concierge item" }).click();
  await expect(
    page.getByText("Concierge itinerary item scheduled."),
  ).toBeVisible();

  await page.getByLabel("Owner Name").fill("Lagoon Villa Trust");
  await page.getByRole("button", { name: "Save owner account" }).click();
  await expect(page.getByText("Owner portal account saved.")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Issue immutable statement" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Issue immutable statement" }).click();
  await expect(
    page.getByText("Immutable owner statement issued."),
  ).toBeVisible();

  if (shotDir) {
    await page.setViewportSize({ width: 1440, height: 950 });
    await page.screenshot({ path: `${shotDir}/s6-activities-1440.png` });
  }
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 950 });
    const fits = await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    );
    expect(fits, `horizontal overflow on /app/activities at ${width}px`).toBe(
      true,
    );
  }
  await page.setViewportSize({ width: 1440, height: 950 });
  const actAxe = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
    .analyze();
  expect(
    actAxe.violations.map((v) => ({
      id: v.id,
      nodes: v.nodes.map((n) => n.target),
    })),
    "accessibility violations on /app/activities",
  ).toEqual([]);

  // 4. Verify /app/banquets (S6-2): Venue -> Event & Profitability -> BEO Sheet.
  await page.goto("/app/banquets");
  await expect(
    page.getByText(/Banquets, Weddings, Conferences & BEO Management Preview/),
  ).toBeVisible();

  await page.getByLabel("Venue Name").fill("Lotus Waterfront Lawn");
  await page.getByRole("button", { name: "Save banquet venue" }).click();
  await expect(page.getByText("Banquet venue saved.")).toBeVisible();
  await expect(
    page.getByLabel("Banquet Venue").locator("option", {
      hasText: "Lotus Waterfront Lawn",
    }),
  ).toHaveCount(1);

  await page.getByLabel("Event Name").fill("Sunset Lagoon Wedding Reception");
  await page.getByRole("button", { name: "Save banquet event" }).click();
  await expect(
    page.getByText("Banquet event & profitability saved."),
  ).toBeVisible();
  await expect(page.getByText("55.00%")).toBeVisible();

  await page.getByRole("button", { name: "Save BEO sheet" }).click();
  await expect(
    page.getByText("Banquet Event Order (BEO) saved."),
  ).toBeVisible();

  if (shotDir) {
    await page.setViewportSize({ width: 1440, height: 950 });
    await page.screenshot({ path: `${shotDir}/s6-banquets-1440.png` });
  }
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 950 });
    const fits = await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    );
    expect(fits, `horizontal overflow on /app/banquets at ${width}px`).toBe(
      true,
    );
  }
  await page.setViewportSize({ width: 1440, height: 950 });
  const banqAxe = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
    .analyze();
  expect(
    banqAxe.violations.map((v) => ({
      id: v.id,
      nodes: v.nodes.map((n) => n.target),
    })),
    "accessibility violations on /app/banquets",
  ).toEqual([]);

  // 5. Verify /app/enterprise (S6-3): TOTP MFA enroll + single-use recovery code verify, SSO, RBAC, Public API, Webhook, Franchise, Ecosystem, Immutable Risk Ledger.
  await page.goto("/app/enterprise");
  await expect(
    page.getByText(
      /Enterprise SSO, RFC 6238 TOTP MFA, Custom RBAC, Public API & Ecosystem Boundaries Preview/,
    ),
  ).toBeVisible();

  await page.getByRole("button", { name: "Enroll TOTP MFA" }).click();
  await expect(
    page.getByText("TOTP MFA enrolled with 8 single-use recovery codes."),
  ).toBeVisible();
  const recoveryCode = (
    await page.getByTestId("first-recovery-code").textContent()
  )?.trim();
  expect(recoveryCode).toMatch(/^STAY-[A-F0-9]{4}-[A-F0-9]{4}$/);

  await page
    .getByLabel("TOTP 6-Digit or Recovery Code")
    .fill(recoveryCode ?? "");
  await page.getByRole("button", { name: "Verify MFA code" }).click();
  await expect(
    page.getByText(
      /MFA verified via recovery_code \(7 recovery codes remaining\)/,
    ),
  ).toBeVisible();

  await page.getByRole("button", { name: "Save SSO boundary" }).click();
  await expect(
    page.getByText("Enterprise SSO sandbox boundary saved."),
  ).toBeVisible();

  await page.getByRole("button", { name: "Save custom RBAC role" }).click();
  await expect(
    page.getByText("Custom granular RBAC role saved."),
  ).toBeVisible();

  await page.getByLabel("API Client Name").fill("Executive BI Warehouse");
  await page.getByRole("button", { name: "Create Public API key" }).click();
  await expect(
    page.getByText("Public API client created (SHA-256 hashed)."),
  ).toBeVisible();

  await page.getByRole("button", { name: "Save outbound webhook" }).click();
  await expect(
    page.getByText("Outbound webhook boundary saved (AES-256-GCM secret)."),
  ).toBeVisible();

  await page.getByRole("button", { name: "Save franchise standard" }).click();
  await expect(page.getByText("Franchise brand standard saved.")).toBeVisible();

  await page
    .getByRole("button", { name: "Save sandbox ecosystem boundaries" })
    .click();
  await expect(
    page.getByText(
      "Fiscalization, IoT smart-lock, and marketplace sandbox boundaries saved.",
    ),
  ).toBeVisible();

  await page.getByRole("button", { name: "Run fraud risk assessment" }).click();
  await expect(
    page.getByText("Immutable fraud/risk assessment recorded."),
  ).toBeVisible();
  await expect(page.getByText("Live Disabled (DB Lock)").first()).toBeVisible();

  if (shotDir) {
    await page.setViewportSize({ width: 1440, height: 950 });
    await page.screenshot({ path: `${shotDir}/s6-enterprise-1440.png` });
  }
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 950 });
    const fits = await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    );
    expect(fits, `horizontal overflow on /app/enterprise at ${width}px`).toBe(
      true,
    );
  }
  await page.setViewportSize({ width: 1440, height: 950 });
  const entAxe = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
    .analyze();
  expect(
    entAxe.violations.map((v) => ({
      id: v.id,
      nodes: v.nodes.map((n) => n.target),
    })),
    "accessibility violations on /app/enterprise",
  ).toEqual([]);

  // 6. Verify /app/modules: 39/39 previewable (0 Not Started), 0/39 commercially released!
  await page.goto("/app/modules");
  await expect(
    page.getByText(
      /Internal Testing & Roadmap Hub · Commercial Release: 0 \/ 39 Released/,
    ),
  ).toBeVisible();
  expect(await page.locator(".module-card").count()).toBe(39);
  expect(
    await page.getByRole("link", { name: "Open internal preview →" }).count(),
  ).toBe(39);
  expect(
    await page.getByRole("button", { name: "Not yet available" }).count(),
  ).toBe(0);

  if (shotDir) {
    await page.setViewportSize({ width: 1440, height: 950 });
    await page.screenshot({ path: `${shotDir}/s6-modules-39-of-39-1440.png` });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: `${shotDir}/s6-modules-39-of-39-390.png` });
  }

  const released = (
    await db.query<{ total: string }>(
      "SELECT count(*) total FROM feature_registry WHERE release_state='released'",
    )
  ).rows[0].total;
  expect(released).toBe("0");
});
