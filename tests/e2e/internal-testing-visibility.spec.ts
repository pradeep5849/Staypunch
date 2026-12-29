import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import AxeBuilder from "@axe-core/playwright";
import { hash as passwordHash } from "bcryptjs";

test.describe.configure({ mode: "serial" });
test.setTimeout(150000);

const db = new Pool({ connectionString: process.env.TEST_DATABASE_OWNER_URL });

test.afterAll(async () => {
  await db.end();
});

test("Step 3 (Approval B): 39-module separated dev/commercial hub, authorized internal previews, Super Admin read-only workspace inspection without RBAC bypass, responsive layout, and WCAG 2.1 AA", async ({
  page,
}) => {
  const suffix = randomUUID();
  const ownerEmail = `s3b-owner-${suffix}@example.test`;
  const ownerCred = [randomUUID(), "Aa1!"].join("-");
  const shotDir = process.env.CAPTURE_STEP3_SCREENSHOTS || "";

  // 1. Register property owner and verify email.
  await page.goto("/register");
  await page.getByLabel("Your name").fill("Visibility Tester");
  await page.getByLabel("Property name").fill("Wayanad Canopy Lodge");
  await page.getByLabel("Email address").fill(ownerEmail);
  await page.getByLabel("Password (12–72 bytes)").fill(ownerCred);
  await page.getByRole("button", { name: /Create my workspace/i }).click();
  await page.waitForURL(/\/app/);

  await db.query("UPDATE users SET email_verified_at=now() WHERE email=$1", [
    ownerEmail,
  ]);
  const propId = (
    await db.query<{ id: string }>(
      "SELECT p.id FROM properties p JOIN memberships m ON m.property_id=p.id JOIN users u ON u.id=m.user_id WHERE u.email=$1",
      [ownerEmail],
    )
  ).rows[0].id;

  // 2. Inspect /app/modules as authorized property owner.
  await page.goto("/app/modules");
  await expect(
    page.getByText(
      /Internal Testing & Roadmap Hub · Commercial Release: 0 \/ 39 Released/,
    ),
  ).toBeVisible();
  expect(await page.locator(".module-card").count()).toBe(39);

  // Verify separated dev status + Coming Soon badge + preview link for implemented modules.
  const propCard = page.locator("#property-setup");
  await expect(propCard).toContainText("Verified");
  await expect(propCard).toContainText("Coming Soon");
  await expect(propCard).toContainText("Implemented:");
  await expect(propCard).toContainText("Pending / Unavailable:");
  await expect(
    propCard.getByRole("link", { name: "Open internal preview →" }),
  ).toBeVisible();

  const channelCard = page.locator("#channel-manager");
  await expect(channelCard).toContainText("Verified");
  await expect(channelCard).toContainText("Coming Soon");
  await expect(
    channelCard.getByRole("link", { name: "Open internal preview →" }),
  ).toBeVisible();

  // Verify Stage S6 module now exposes internal testing preview while keeping commercial Coming Soon lock.
  const posCard = page.locator("#restaurant-pos");
  await expect(posCard).toContainText("Ready for Internal Testing");
  await expect(posCard).toContainText("Coming Soon");
  await expect(
    posCard.getByRole("link", { name: "Open internal preview →" }),
  ).toBeVisible();

  // Responsive & WCAG 2.1 AA on /app/modules across 1440px, 768px, 390px.
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 950 });
    const fits = await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    );
    expect(fits, `horizontal overflow on /app/modules at ${width}px`).toBe(
      true,
    );
    if (shotDir && (width === 1440 || width === 390)) {
      await page.screenshot({
        path: `${shotDir}/app-modules-${width}.png`,
        fullPage: false,
      });
    }
  }
  await page.setViewportSize({ width: 1440, height: 950 });
  const appModulesAxe = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
    .analyze();
  expect(
    appModulesAxe.violations.map((v) => ({
      id: v.id,
      nodes: v.nodes.map((n) => n.target),
    })),
    "accessibility violations on /app/modules",
  ).toEqual([]);

  // Click an internal preview link to confirm authorized navigation works.
  await channelCard
    .getByRole("link", { name: "Open internal preview →" })
    .click();
  await page.waitForURL(/\/app\/channels/);
  await expect(
    page.getByText(/Channel Manager & OTA Connectivity Preview/),
  ).toBeVisible();

  // 3. Super Admin authorized read-only testing workspace preview (ZERO property memberships, ZERO auto-created records).
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.waitForURL(/\/login|\//);

  const adminEmail = `s3b-admin-${suffix}@example.test`;
  const adminCred = [randomUUID(), "Aa1!"].join("-");
  await db.query(
    "INSERT INTO users(email,name,password_hash,platform_role,status,email_verified_at) VALUES($1,'Visibility Super Admin',$2,'super_admin','active',now())",
    [adminEmail, await passwordHash(adminCred, 12)],
  );

  const propCountBefore = (
    await db.query<{ c: string }>("SELECT count(*) c FROM properties")
  ).rows[0].c;

  await page.goto("/login");
  await page.getByLabel("Email address").fill(adminEmail);
  await page.getByLabel("Password").fill(adminCred);
  await page.getByRole("button", { name: /Sign in/i }).click();
  await page.waitForURL(/\/admin/);

  // Inspect /admin/modules separated development vs commercial status + responsive & axe.
  await page.goto("/admin/modules");
  await expect(
    page.getByText(
      /Technical release gate · Commercial Release: 0 \/ 39 Released/,
    ),
  ).toBeVisible();
  await expect(page.locator("#property-setup")).toContainText("Dev: Verified");
  await expect(page.locator("#channel-manager")).toContainText("Dev: Verified");
  if (shotDir) {
    await page.setViewportSize({ width: 1440, height: 950 });
    await page.screenshot({
      path: `${shotDir}/admin-modules-1440.png`,
      fullPage: false,
    });
  }
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 950 });
    const fits = await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    );
    expect(fits, `horizontal overflow on /admin/modules at ${width}px`).toBe(
      true,
    );
  }
  await page.setViewportSize({ width: 1440, height: 950 });
  const adminModulesAxe = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
    .analyze();
  expect(
    adminModulesAxe.violations.map((v) => ({
      id: v.id,
      nodes: v.nodes.map((n) => n.target),
    })),
    "accessibility violations on /admin/modules",
  ).toEqual([]);

  // Open read-only testing preview from /admin/properties without membership.
  await page.goto("/admin/properties");
  await page.getByText("Wayanad Canopy Lodge").first().click();
  await page
    .locator("details[open]")
    .getByRole("link", { name: "Open read-only testing preview →" })
    .click();
  await page.waitForURL(new RegExp(`/app\\?property=${propId}`));
  await expect(
    page.getByText(/Super Admin Authorized Read-Only Testing Preview/),
  ).toBeVisible();
  if (shotDir) {
    await page.screenshot({
      path: `${shotDir}/super-admin-readonly-preview-1440.png`,
      fullPage: false,
    });
  }

  // Navigate to /app/channels via sidebar preserving ?property= and confirm read-only mode (no tenant write bypass!).
  await page
    .getByRole("navigation", { name: "Property navigation" })
    .getByRole("link", { name: /Channels/ })
    .click();
  await expect(page).toHaveURL(
    new RegExp(`/app/channels\\?property=${propId}`),
  );
  await expect(
    page.getByText(/Super Admin Authorized Read-Only Testing Preview/),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Save channel route" }),
  ).toHaveCount(0);

  // Confirm API strictly denies tenant write by Super Admin without explicit membership (403).
  const writeAttempt = await page.request.post(
    "/api/workspace/channel-routes",
    {
      data: {
        propertyId: propId,
        channelId: "booking-com",
        connectivityProviderId: "mock-ota-provider",
        environmentMode: "mock",
        routeStatus: "draft",
      },
      headers: {
        Origin: process.env.TEST_BASE_URL ?? "http://localhost:3100",
      },
    },
  );
  expect(writeAttempt.status()).toBe(403);

  // Confirm zero production/property records were auto-created by Super Admin inspection.
  const propCountAfter = (
    await db.query<{ c: string }>("SELECT count(*) c FROM properties")
  ).rows[0].c;
  expect(propCountAfter).toBe(propCountBefore);

  // Confirm commercial release lock intact (0/39 released).
  const released = (
    await db.query<{ total: string }>(
      "SELECT count(*) total FROM feature_registry WHERE release_state='released'",
    )
  ).rows[0].total;
  expect(released).toBe("0");
});
