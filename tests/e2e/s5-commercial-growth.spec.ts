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

test("Stage S5-4: Revenue Intelligence, Guest Messaging/AI/KYC, and Distribution/SEO/Sales workbenches pass E2E, responsive, WCAG 2.1 AA, and 0/39 release lock checks", async ({
  page,
}) => {
  const suffix = randomUUID();
  const ownerEmail = `s54-owner-${suffix}@example.test`;
  const ownerCred = [randomUUID(), "Aa1!"].join("-");
  const origin = process.env.TEST_BASE_URL ?? "http://localhost:3100";

  // 1. Register property owner and verify email.
  await page.goto("/register");
  await page.getByLabel("Your name").fill("S5 Commercial Owner");
  await page.getByLabel("Property name").fill("Munnar Crest Resort");
  await page.getByLabel("Email address").fill(ownerEmail);
  await page.getByLabel("Password (12–72 bytes)").fill(ownerCred);
  await page.getByRole("button", { name: /Create my workspace/i }).click();
  await page.waitForURL(/\/app/);

  await db.query("UPDATE users SET email_verified_at=now() WHERE email=$1", [
    ownerEmail,
  ]);
  const propRow = (
    await db.query<{ id: string; organization_id: string }>(
      "SELECT p.id, p.organization_id FROM properties p JOIN memberships m ON m.property_id=p.id JOIN users u ON u.id=m.user_id WHERE u.email=$1",
      [ownerEmail],
    )
  ).rows[0];
  const propId = propRow.id;

  // Seed one room category and one guest (without marketing consent) for S5 workflows.
  await page.request.post("/api/workspace/rooms", {
    data: {
      propertyId: propId,
      name: "Valley Suite",
      categoryKind: "suite",
      inventoryMode: "physical",
      maxAdults: 2,
      maxChildren: 1,
      baseRateMinor: 12000,
    },
    headers: { Origin: origin },
  });
  const guestRes = await page.request.post("/api/workspace/guests", {
    data: {
      propertyId: propId,
      firstName: "Rohan",
      lastName: "Menon",
      email: `rohan-${suffix}@example.test`,
      phone: "+919800001122",
    },
    headers: { Origin: origin },
  });
  expect(guestRes.ok()).toBe(true);

  // 2. Verify /app/revenue (S5-1): Budget, Demand Event, Competitor Parity, Guardrailed Pricing Rule, Recommendation, Backtest.
  await page.goto("/app/revenue");
  await expect(
    page.getByRole("heading", {
      name: "Revenue Intelligence, Forecasting & Dynamic Pricing",
    }),
  ).toBeVisible();

  await page.getByRole("button", { name: "Save revenue budget" }).click();
  await expect(page.getByText("Revenue budget saved.")).toBeVisible();

  await page.getByLabel("Event Name").fill("Monsoon Music Festival");
  await page.getByRole("button", { name: "Add demand event" }).click();
  await expect(page.getByText("Demand event saved.")).toBeVisible();

  await page.getByLabel("Competitor Property Name").fill("Tea Hills Villa");
  await page
    .getByRole("button", { name: "Record competitor snapshot" })
    .click();
  await expect(
    page.getByText("Competitor parity snapshot recorded."),
  ).toBeVisible();

  await page.getByLabel("Rule Name").fill("Peak Weekend Guardrail");
  await page.getByRole("button", { name: "Save pricing rule" }).click();
  await expect(page.getByText("Dynamic pricing rule saved.")).toBeVisible();

  await page.getByRole("button", { name: "Run forecast backtest" }).click();
  await expect(
    page.getByText("Immutable forecast backtest recorded."),
  ).toBeVisible();

  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 950 });
    const fits = await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    );
    expect(fits, `horizontal overflow on /app/revenue at ${width}px`).toBe(
      true,
    );
  }
  await page.setViewportSize({ width: 1440, height: 950 });
  const revAxe = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
    .analyze();
  expect(
    revAxe.violations.map((v) => ({
      id: v.id,
      nodes: v.nodes.map((n) => n.target),
    })),
    "accessibility violations on /app/revenue",
  ).toEqual([]);

  // 3. Verify /app/messaging (S5-2): Fail-closed provider boundaries, template, consent block, grounded AI + handoff, masked KYC.
  await page.goto("/app/messaging");
  await expect(
    page.getByRole("heading", {
      name: "Guest Messaging, Loyalty, Grounded FAQ Concierge & KYC",
    }),
  ).toBeVisible();
  await expect(page.getByText("Live Disabled (DB Lock)").first()).toBeVisible();

  await page.getByLabel("Template Code (lowercase slug)").fill("welcome_stay");
  await page
    .getByLabel("Template Body")
    .fill("Welcome to Munnar Crest Resort!");
  await page.getByRole("button", { name: "Save message template" }).click();
  await expect(page.getByText("Message template saved.")).toBeVisible();

  // Attempt WhatsApp marketing dispatch without consent -> MUST be blocked with alert!
  await page.getByLabel("Message Body").fill("Special summer offer!");
  await page.getByRole("button", { name: "Dispatch sandbox message" }).click();
  await expect(page.locator('.error[role="alert"]')).toContainText(/consent/i);

  // Add grounded FAQ & ask grounded AI concierge (both grounded answer & sensitive handoff!).
  await page.getByLabel("FAQ Topic").fill("Breakfast Hours");
  await page
    .getByLabel("Grounding Keywords (comma-separated)")
    .fill("breakfast, buffet, morning");
  await page
    .getByLabel("Verified Property Answer")
    .fill("Breakfast is served from 07:30 to 10:30 daily.");
  await page.getByRole("button", { name: "Save knowledge base FAQ" }).click();
  await expect(page.getByText("Knowledge base entry saved.")).toBeVisible();

  await page
    .getByLabel("Ask Grounded AI Concierge")
    .fill("What time is breakfast?");
  await page.getByRole("button", { name: "Ask AI concierge" }).click();
  await expect(
    page.getByText(
      /Concierge Reply:.*Breakfast is served from 07:30 to 10:30 daily/,
    ),
  ).toBeVisible();

  await page
    .getByLabel("Ask Grounded AI Concierge")
    .fill("I need a refund for a billing dispute");
  await page.getByRole("button", { name: "Ask AI concierge" }).click();
  await expect(page.getByText(/Human Handoff Required:/)).toBeVisible();

  // Submit masked KYC check-in and verify raw ID is masked in UI.
  await page
    .getByLabel("Passport / ID Number (auto-masked before storage)")
    .fill("P98765432");
  await page
    .getByRole("button", { name: "Submit masked KYC check-in" })
    .click();
  await expect(
    page.getByText("Masked digital check-in KYC submitted."),
  ).toBeVisible();
  await expect(page.getByText("P98765432")).toHaveCount(0);

  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 950 });
    const fits = await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    );
    expect(fits, `horizontal overflow on /app/messaging at ${width}px`).toBe(
      true,
    );
  }
  await page.setViewportSize({ width: 1440, height: 950 });
  const msgAxe = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
    .analyze();
  expect(
    msgAxe.violations.map((v) => ({
      id: v.id,
      nodes: v.nodes.map((n) => n.target),
    })),
    "accessibility violations on /app/messaging",
  ).toEqual([]);

  // 4. Verify /app/growth (S5-3): Contracted rate, fail-closed Google Hotel Ads, parity, ROAS campaign, SEO page, OTA localization, group lead.
  await page.goto("/app/growth");
  await expect(
    page.getByRole("heading", {
      name: "Distribution, Metasearch/GDS, Campaigns, Website SEO & Group Sales",
    }),
  ).toBeVisible();

  await page.getByLabel("Partner Code (UPPERCASE)").fill("CORP-MNR-01");
  await page.getByLabel("Partner Name").fill("Kerala Tea Corp");
  await page.getByRole("button", { name: "Save contracted rate" }).click();
  await expect(page.getByText("Contracted partner rate saved.")).toBeVisible();

  await page.getByRole("button", { name: "Save metasearch profile" }).click();
  await expect(
    page.getByText(/Metasearch sandbox feed profile saved/),
  ).toBeVisible();
  await expect(page.getByText("Live Disabled (DB Lock)").first()).toBeVisible();

  await page.getByRole("button", { name: "Record parity check" }).click();
  await expect(page.getByText("Price parity check recorded.")).toBeVisible();

  await page.getByLabel("Campaign Code (lowercase slug)").fill("direct-brand");
  await page.getByLabel("Campaign Name").fill("Direct Brand Search");
  await page.getByRole("button", { name: "Save campaign & ROAS" }).click();
  await expect(
    page.getByText("Marketing campaign & ROAS saved."),
  ).toBeVisible();
  await expect(page.getByText(/ROAS 4.8x/)).toBeVisible();

  await page.getByLabel("SEO Page Title").fill("Munnar Crest — Book Direct");
  await page.getByRole("button", { name: "Generate SEO page" }).click();
  await expect(
    page.getByText("Website SEO page & JSON-LD generated."),
  ).toBeVisible();

  await page
    .getByLabel("Localized OTA Listing Title (Booking.com)")
    .fill("Munnar Crest Resort — Mountain Tea Retreat");
  await page
    .getByLabel(/Localized Description/)
    .fill(
      "Overlooking misty tea estates in Munnar, our boutique suites offer organic dining, guided plantation walks, wellness spa treatments, and panoramic valley sunrise views.",
    );
  await page.getByRole("button", { name: "Score OTA localization" }).click();
  await expect(
    page.getByText("OTA content localization & health score saved."),
  ).toBeVisible();
  await expect(page.getByText("Health Score 100/100")).toBeVisible();

  await page.getByLabel("Lead Code (UPPERCASE)").fill("GRP-2026-09");
  await page
    .getByLabel("Account / Event Name")
    .fill("South India Tech Offsite");
  await page.getByRole("button", { name: "Save group sales lead" }).click();
  await expect(page.getByText("Group sales lead saved.")).toBeVisible();

  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 950 });
    const fits = await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    );
    expect(fits, `horizontal overflow on /app/growth at ${width}px`).toBe(true);
  }
  await page.setViewportSize({ width: 1440, height: 950 });
  const growthAxe = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
    .analyze();
  expect(
    growthAxe.violations.map((v) => ({
      id: v.id,
      nodes: v.nodes.map((n) => n.target),
    })),
    "accessibility violations on /app/growth",
  ).toEqual([]);

  // 5. Verify /app/modules reflects active core modules and explicit External Sync Disabled locks.
  await page.goto("/app/modules");
  await expect(page.locator("#dynamic-pricing")).toContainText("Available");
  await expect(page.locator("#dynamic-pricing")).not.toContainText(
    "Coming Soon",
  );
  await expect(page.locator("#ai-chatbot")).toContainText(
    "External Sync Disabled",
  );
  await expect(page.locator("#google-hotel-ads")).toContainText(
    "External Sync Disabled",
  );
  await expect(page.locator("#restaurant-pos")).toContainText("Available");
  await expect(page.locator("#restaurant-pos")).not.toContainText(
    "Coming Soon",
  );

  const liveGrowth = (
    await db.query<{ total: string }>(
      "SELECT count(*) total FROM growth_provider_boundaries WHERE live_production_enabled=true",
    )
  ).rows[0].total;
  expect(liveGrowth).toBe("0");
});
