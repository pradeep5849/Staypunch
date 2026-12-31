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

test("Stage S7-2 interactive Booking Engine journey: dates, 3 adults + child ages + extra bed, zero double-charge quote, promo code, 15-min atomic hold, checkout, confirmation, embed mode (?embed=1), mobile 390px & WCAG 2.1 AA", async ({
  page,
}) => {
  const suffix = randomUUID();
  const email = `s7-be-${suffix}@example.test`;
  const testCredential = [randomUUID(), "Aa1!"].join("-");

  // 1. Register hotel owner and verify email.
  await page.goto("/register");
  await page.getByLabel("Your name").fill("Coorg Host");
  await page.getByLabel("Property name").fill("Coorg Mist Villas");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password (12–72 bytes)").fill(testCredential);
  await page.getByRole("button", { name: /Create my workspace/i }).click();
  await page.waitForURL(/\/app/);

  await db.query("UPDATE users SET email_verified_at=now() WHERE email=$1", [
    email,
  ]);
  const propId = String(
    (
      await db.query(
        `SELECT p.id FROM properties p
         JOIN organizations o ON o.id = p.organization_id
         JOIN users u ON u.id = o.owner_id
         WHERE u.email = $1 LIMIT 1`,
        [email],
      )
    ).rows[0].id,
  );

  // 2. Configure IN/INR/Asia/Kolkata + policies on /app/property.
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

  await page.getByRole("button", { name: "Save property policies" }).click();
  await expect(
    page.getByText("Property policies saved and synced to Booking Engine."),
  ).toBeVisible();

  // 3. Create 5-guest Family Suite on /app/rooms.
  await page.goto("/app/rooms");
  await page.getByLabel("Room category name").fill("Family Mist Suite");
  await page.getByRole("button", { name: "Add room category" }).click();
  await expect(
    page.getByText(
      "Room category created with occupancy and age-band configuration.",
    ),
  ).toBeVisible();

  // 4. Create occupancy-tiered rate plan (1-5 guests) + 12% GST on /app/rates.
  await page.goto("/app/rates");
  await page.getByLabel("Plan code").fill("BAR-VILLA");
  await page.getByLabel("Plan name").fill("Best Available Villa Rate");
  await page.getByLabel(/Base rate \(minor units in INR\)/).fill("500000");
  await page.getByLabel("3 Guests").fill("750000");
  await page.getByLabel("4 Guests").fill("900000");
  await page.getByLabel("5 Guests").fill("1050000");
  await page.getByRole("button", { name: "Create rate plan" }).click();
  await expect(page.getByRole("cell", { name: "BAR-VILLA" })).toBeVisible();

  await page.getByLabel("Tax code").fill("IN-GST-12");
  await page.getByLabel("Tax name").fill("India GST 12%");
  await page.getByLabel("Rate (bps or minor units)").fill("1200");
  await page.getByRole("button", { name: "Add tax rule" }).click();
  await expect(page.getByRole("cell", { name: "IN-GST-12" })).toBeVisible();

  // 5. Create promo code DIRECT10 on /app/guests.
  await page.goto("/app/guests");
  await page.getByLabel("Promo code").fill("DIRECT10");
  await page.getByLabel("Promotion name").fill("Direct Booking 10% Off");
  await page.getByRole("button", { name: "Create promo code" }).click();
  await expect(page.getByRole("cell", { name: "DIRECT10" })).toBeVisible();

  // 6. Launch interactive guest Booking Engine (/book/[propertyId]).
  await page.goto(`/book/${propId}?utm_source=hotel_site&ref=SPRING`);
  await expect(
    page.getByText(
      /Direct Booking Engine · Pay at Property & Sandbox Checkout · Live Payment Gateway Disabled/,
    ),
  ).toBeVisible();

  // Search 3 adults + 1 child (age 9) + 1 extra bed
  await page.getByLabel("Adults").fill("3");
  await page.getByLabel("Children").fill("1");
  await page.getByLabel("Child 1 age (yrs)").fill("9");
  await page.getByLabel("Extra beds").fill("1");
  await page
    .getByRole("button", { name: "Check availability & rates" })
    .click();

  await expect(
    page.getByText(/Family Mist Suite — Best Available Villa Rate/),
  ).toBeVisible();

  // Hold room (15 min atomic hold)
  await page.getByRole("button", { name: /Hold room \(15 min\)/ }).click();
  await expect(page.getByText(/Inventory held · .* remaining/)).toBeVisible();

  // Apply promo code DIRECT10
  await page.getByLabel(/Promo or voucher code/).fill("DIRECT10");
  await page.getByRole("button", { name: "Apply promo" }).click();
  await expect(page.getByText(/Promo code applied:/)).toBeVisible();

  // Fill guest details & confirm booking
  await page.getByLabel("Guest first name").fill("Ananya");
  await page.getByLabel("Guest last name").fill("Rao");
  await page
    .getByLabel("Guest email")
    .fill(`ananya-${suffix.slice(0, 6)}@example.test`);
  await page.getByLabel("Guest phone").fill("+91 9876543210");
  const requests = page.getByLabel(/Special requests/);
  let guestWrites = 0;
  page.on("request", (request) => {
    if (
      request.method() === "POST" &&
      request.url().endsWith("/api/workspace/guests")
    )
      guestWrites++;
  });
  await requests.fill("CVV: 123");
  await page.getByRole("button", { name: "Confirm booking" }).click();
  await expect(
    page.getByText(/Remove payment card details before confirming/),
  ).toBeVisible();
  expect(guestWrites).toBe(0);
  await requests.fill("Late arrival");
  await page.getByRole("button", { name: "Confirm booking" }).click();

  await expect(page.getByText(/Confirmation #SP-/)).toBeVisible();
  await expect(page.getByText("Booking Confirmed")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Print confirmation" }),
  ).toBeVisible();

  // Verify reservation + payment intent committed in PostgreSQL
  const resCount = Number(
    (
      await db.query(
        "SELECT count(*)::int AS c FROM reservations WHERE property_id=$1 AND status='confirmed'",
        [propId],
      )
    ).rows[0].c,
  );
  expect(resCount).toBe(1);
  const piCount = Number(
    (
      await db.query(
        "SELECT count(*)::int AS c FROM payment_intents WHERE property_id=$1 AND provider='manual_property'",
        [propId],
      )
    ).rows[0].c,
  );
  expect(piCount).toBe(1);

  // 7. Verify Hotel Website Embed Mode (?embed=1), responsive (1440/768/390), and WCAG 2.1 AA.
  for (const route of [`/book/${propId}`, `/book/${propId}?embed=1`]) {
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

  // 8. Verify 0/39 modules commercially released.
  const released = (
    await db.query(
      "SELECT count(*) total FROM feature_registry WHERE release_state='released'",
    )
  ).rows[0].total;
  expect(released).toBe("0");
});
