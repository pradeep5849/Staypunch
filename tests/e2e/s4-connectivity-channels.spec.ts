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

test("Stage S4 provider-independent OTA connectivity workbench, encrypted credentials, ARI sync, extranet reconciliation, Super Admin governance, responsive layout, WCAG 2.1 AA, and Coming Soon gates", async ({
  page,
}) => {
  const suffix = randomUUID();
  const ownerEmail = `s4-ui-${suffix}@example.test`;
  const ownerCred = [randomUUID(), "Aa1!"].join("-");

  // 1. Register property owner via UI and verify email in disposable DB.
  await page.goto("/register");
  await page.getByLabel("Your name").fill("S4 Operator");
  await page.getByLabel("Property name").fill("Coorg Mist Retreat");
  await page.getByLabel("Email address").fill(ownerEmail);
  await page.getByLabel("Password (12–72 bytes)").fill(ownerCred);
  await page.getByRole("button", { name: /Create my workspace/i }).click();
  await page.waitForURL(/\/app/);

  await db.query("UPDATE users SET email_verified_at=now() WHERE email=$1", [
    ownerEmail,
  ]);

  // Configure property (IN / Asia/Kolkata / INR), apply sample categories, and add 1 rate plan.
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

  await page.goto("/app/rates");
  await page.getByLabel("Plan code").fill("BAR-OTA");
  await page.getByLabel("Plan name").fill("OTA Best Available");
  await page.getByRole("button", { name: "Create rate plan" }).click();
  await expect(page.getByRole("cell", { name: "BAR-OTA" })).toBeVisible();

  // 2. Channels Workbench (/app/channels): activate mock-ota-provider for booking-com, store encrypted credential, map room & rate, add rule, sync ARI, reconcile extranet.
  await page.goto("/app/channels");
  await expect(
    page.getByText(
      /Channel Manager & OTA Connectivity · Configuration & Sandbox Mode · Live OTA Sync Disabled/,
    ),
  ).toBeVisible();

  await page
    .getByLabel("OTA / distribution channel")
    .selectOption("booking-com");
  await page.getByRole("button", { name: "Save channel route" }).click();
  await expect(
    page.getByText(/Saved booking-com route via mock-ota-provider/),
  ).toBeVisible();

  const syntheticToken = `sbx-${randomUUID()}`;
  await page.getByLabel("Sandbox token / key").fill(syntheticToken);
  await page
    .getByRole("button", { name: "Store encrypted credential" })
    .click();
  await expect(
    page.getByText(/Encrypted credential stored \(AES-256-GCM fingerprint/),
  ).toBeVisible();
  // Verify plaintext credential is NEVER rendered anywhere on the page!
  await expect(page.getByText(syntheticToken)).toHaveCount(0);

  await page.getByRole("button", { name: "Save room mapping" }).click();
  await expect(
    page.getByText("Mapped room category to external room OTA-RM-101."),
  ).toBeVisible();

  await page.getByRole("button", { name: "Save rate mapping" }).click();
  await expect(
    page.getByText(/Mapped rate plan to external rate OTA-BAR-1/),
  ).toBeVisible();

  await page
    .getByRole("button", { name: "Add channel commercial rule" })
    .click();
  await expect(
    page.getByText('Commercial rule "Channel +12% Markup" saved.'),
  ).toBeVisible();

  await page.getByRole("button", { name: /Sync ARI & process outbox/ }).click();
  await expect(page.getByText(/ARI horizon synced/)).toBeVisible();
  await expect(
    page.getByRole("cell", { name: "succeeded" }).first(),
  ).toBeVisible();

  await page.getByRole("button", { name: "Reconcile extranet" }).click();
  await expect(
    page.getByText(/Extranet reconciliation complete: matched/),
  ).toBeVisible();

  // Responsive overflow (1440px, 768px, 390px) & WCAG 2.1 AA on /app/channels!
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 950 });
    const fits = await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    );
    expect(fits, `horizontal overflow on /app/channels at ${width}px`).toBe(
      true,
    );
  }
  await page.setViewportSize({ width: 1440, height: 950 });
  const channelsAxe = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
    .analyze();
  expect(
    channelsAxe.violations.map((v) => ({
      id: v.id,
      nodes: v.nodes.map((n) => n.target),
    })),
    "accessibility violations on /app/channels",
  ).toEqual([]);

  // 3. Super Admin Governance (/admin/integrations): seed disposable Super Admin, sign in, verify SU API/AxisRooms/Direct OTAs/TravelPunch360/Mock providers & live lock.
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.waitForURL(/\/login|\//);

  const adminEmail = `s4-admin-${suffix}@example.test`;
  const adminCred = [randomUUID(), "Aa1!"].join("-");
  const adminHash = await passwordHash(adminCred, 12);
  await db.query(
    "INSERT INTO users(email,name,password_hash,platform_role,status,email_verified_at) VALUES($1,'S4 Super Admin',$2,'super_admin','active',now())",
    [adminEmail, adminHash],
  );

  await page.goto("/login");
  await page.getByLabel("Email address").fill(adminEmail);
  await page.getByLabel("Password").fill(adminCred);
  await page.getByRole("button", { name: /Sign in/i }).click();
  await page.waitForURL(/\/admin/);

  await page.goto("/admin/integrations");
  await expect(
    page.getByText("Provider-independent OTA connectivity registry (D-013)"),
  ).toBeVisible();
  const registryRegion = page.getByRole("region", {
    name: "Connectivity provider registry",
  });
  await expect(
    registryRegion.getByText("su-api", { exact: true }),
  ).toBeVisible();
  await expect(
    registryRegion.getByText("axisrooms", { exact: true }),
  ).toBeVisible();
  await expect(
    registryRegion.getByText("direct-booking-com", { exact: true }),
  ).toBeVisible();
  await expect(
    registryRegion.getByText("direct-travelpunch360", { exact: true }),
  ).toBeVisible();
  await expect(page.getByText("Coorg Mist Retreat").first()).toBeVisible();

  // Save governance update for su-api (keeping sandbox disabled & live production locked).
  await page
    .getByLabel("Certification & audit notes")
    .fill("Awaiting official SU API specification and sandbox credentials");
  await page.getByRole("button", { name: "Save provider governance" }).click();
  await expect(
    page.getByText(
      /Updated connectivity provider .* live production remains locked disabled/,
    ),
  ).toBeVisible();

  // Responsive overflow (1440px, 768px, 390px) & WCAG 2.1 AA on /admin/integrations!
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 950 });
    const fits = await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    );
    expect(
      fits,
      `horizontal overflow on /admin/integrations at ${width}px`,
    ).toBe(true);
  }
  await page.setViewportSize({ width: 1440, height: 950 });
  const adminAxe = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
    .analyze();
  expect(
    adminAxe.violations.map((v) => ({
      id: v.id,
      nodes: v.nodes.map((n) => n.target),
    })),
    "accessibility violations on /admin/integrations",
  ).toEqual([]);

  // 4. Confirm all 39 modules remain Coming Soon (0 released) and 0 live production providers exist in DB.
  const released = (
    await db.query(
      "SELECT count(*) total FROM feature_registry WHERE release_state='released'",
    )
  ).rows[0].total;
  expect(released).toBe("0");
  const liveCount = (
    await db.query(
      "SELECT count(*) total FROM connectivity_providers WHERE live_production_enabled=true",
    )
  ).rows[0].total;
  expect(liveCount).toBe("0");
});
