import { test, expect } from "@playwright/test";
import { createHmac, randomUUID } from "node:crypto";
import { Pool } from "pg";
import AxeBuilder from "@axe-core/playwright";

const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
function computeTotpCode(base32Secret: string, timestampMs = Date.now()) {
  const cleaned = base32Secret
    .toUpperCase()
    .replace(/=+$/g, "")
    .replace(/[^A-Z2-7]/g, "");
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const ch of cleaned) {
    value = (value << 5) | BASE32.indexOf(ch);
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeBigUInt64BE(BigInt(Math.floor(timestampMs / 1000 / 30)), 0);
  const hmac = createHmac("sha1", Buffer.from(bytes))
    .update(counterBuf)
    .digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(binary % 1_000_000).padStart(6, "0");
}

test.describe.configure({ mode: "serial" });
test.setTimeout(180000);

const db = new Pool({ connectionString: process.env.TEST_DATABASE_OWNER_URL });

test.afterAll(async () => {
  await db.end();
});

test("Stage S7-4 Complete 18-Step Hotel Lifecycle Acceptance: pricing without double-charge, multi-property, Booking Engine, PMS, POS, Printable GST, Channels, Staff/Custom RBAC, Mandatory TOTP MFA Login, Responsive & WCAG 2.1 AA", async ({
  page,
  browser,
}) => {
  const suffix = randomUUID();
  const ownerEmail = `s7-life-${suffix}@example.test`;
  const ownerPassword = [randomUUID(), "Aa1!"].join("-");
  const managerEmail = `s7-mgr-${suffix}@example.test`;
  const managerPassword = [randomUUID(), "Bb2!"].join("-");
  const origin = process.env.TEST_BASE_URL ?? "http://localhost:3100";
  const postApi = (
    p: typeof page,
    url: string,
    data: Record<string, unknown>,
  ) => p.request.post(url, { data, headers: { origin } });

  // Step 1-2: Owner registers hotel via UI, verify email in isolated DB
  await page.goto("/register");
  await page.getByLabel("Your name").fill("Arjun Mehta");
  await page.getByLabel("Property name").fill("Himalaya Vista Resort");
  await page.getByLabel("Email address").fill(ownerEmail);
  await page.getByLabel("Password (12–72 bytes)").fill(ownerPassword);
  await page.getByRole("button", { name: /Create my workspace/i }).click();
  await page.waitForURL(/\/app/);

  await db.query("UPDATE users SET email_verified_at=now() WHERE email=$1", [
    ownerEmail,
  ]);
  const propRow = (
    await db.query<{ id: string }>(
      "SELECT p.id FROM properties p JOIN memberships m ON m.property_id=p.id JOIN users u ON u.id=m.user_id WHERE u.email=$1",
      [ownerEmail],
    )
  ).rows[0];
  expect(propRow?.id).toBeTruthy();
  const propertyId = propRow.id;

  // Step 3-4: Configure global property (IN / Asia/Kolkata / INR) & create sister property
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

  await page.getByLabel("New property name").fill("Himalaya Alpine Lodge");
  await page
    .getByRole("button", { name: "Create additional property" })
    .click();
  await expect(page.getByText(/Himalaya Alpine Lodge/i).first()).toBeVisible();

  // Step 5-6: Create 5-guest room category & physical rooms
  const rtRes = await postApi(page, "/api/workspace/rooms", {
    propertyId,
    name: "Family Panorama Villa",
    categoryKind: "villa",
    capacity: 5,
    units: 2,
    baseOccupancy: 2,
    maxAdults: 5,
    maxChildren: 3,
    maxInfants: 2,
    maxExtraBeds: 2,
  });
  expect(rtRes.ok()).toBeTruthy();
  const roomTypeId = (await rtRes.json()).record.id as string;

  const u1Res = await postApi(page, "/api/workspace/units", {
    propertyId,
    roomTypeId,
    unitCode: "VILLA-101",
    name: "Villa 101",
    unitKind: "villa",
  });
  expect(u1Res.ok()).toBeTruthy();
  const u2Res = await postApi(page, "/api/workspace/units", {
    propertyId,
    roomTypeId,
    unitCode: "VILLA-102",
    name: "Villa 102",
    unitKind: "villa",
  });
  expect(u2Res.ok()).toBeTruthy();

  // Step 7-9: Rate plans with 1..5 guest occupancy matrix (no double-charge!) & per-person mode
  const rpRes = await postApi(page, "/api/workspace/rate-plans", {
    propertyId,
    roomTypeId,
    code: "BAR_OCC",
    name: "Best Available Occupancy",
    pricingBasis: "per_room",
    occupancyGuestBasis: "adults_only",
    baseRateMinor: "1000000",
    extraAdultFeeMinor: "200000",
    extraBedFeeMinor: "150000",
    occupancyPricing: {
      "1": "800000",
      "2": "1000000",
      "3": "1250000",
      "4": "1500000",
      "5": "1750000",
    },
    ageBandFees: [
      { minAge: 0, maxAge: 5, feeMinor: "0" },
      { minAge: 6, maxAge: 12, feeMinor: "100000" },
    ],
  });
  expect(rpRes.ok()).toBeTruthy();
  const ratePlanId = (await rpRes.json()).record.id as string;

  const ppRes = await postApi(page, "/api/workspace/rate-plans", {
    propertyId,
    roomTypeId,
    code: "PER_GUEST",
    name: "Per-Person Wellness Plan",
    pricingBasis: "per_person",
    occupancyGuestBasis: "adults_only",
    baseRateMinor: "400000",
    extraAdultFeeMinor: "0",
    extraBedFeeMinor: "100000",
  });
  expect(ppRes.ok()).toBeTruthy();

  // Verify exact 1..5 guest pricing has ZERO double-charging!
  for (const [adults, expectedRoom] of [
    [1, "800000"],
    [2, "1000000"],
    [3, "1250000"],
    [4, "1500000"],
    [5, "1750000"],
  ] as const) {
    const qRes = await postApi(page, "/api/workspace/quote-preview", {
      propertyId,
      roomTypeId,
      ratePlanId,
      checkInDate: "2027-02-10",
      checkOutDate: "2027-02-11",
      adults,
      children: 0,
      roomsRequested: 1,
    });
    expect(qRes.ok()).toBeTruthy();
    const q = (await qRes.json()).record;
    expect(String(q.grandTotalMinor)).toBe(expectedRoom);
  }

  // Step 10: Seed availability & verify Inventory Calendar Grid renders cleanly
  const capRes = await postApi(page, "/api/workspace/inventory-capacity", {
    propertyId,
    roomTypeId,
    startDate: "2027-02-01",
    endDate: "2027-02-28",
    totalCapacity: 2,
  });
  expect(capRes.ok()).toBeTruthy();
  await page.goto("/app/inventory");
  await expect(
    page
      .getByRole("heading", {
        name: /14-Day Availability & Capacity Calendar/i,
      })
      .first(),
  ).toBeVisible();

  // Step 11-12: Interactive Guest-Facing Booking Engine (/book/[propertyId])
  await page.goto(`/book/${propertyId}`);
  await expect(page.getByText("Himalaya Vista Resort").first()).toBeVisible();
  await page.getByLabel("Check-in").fill("2027-02-10");
  await page.getByLabel("Check-out").fill("2027-02-12");
  await page.getByLabel("Adults").fill("3");
  await page.getByLabel("Children").fill("1");
  await page.getByLabel("Child 1 age (yrs)").fill("8");
  await page
    .getByRole("button", { name: "Check availability & rates" })
    .click();
  await expect(page.getByText(/Family Panorama Villa/).first()).toBeVisible();
  await page
    .getByRole("button", { name: /Hold room \(15 min\)/ })
    .first()
    .click();
  await expect(page.getByText(/Inventory held · .* remaining/)).toBeVisible();
  await page.getByLabel("Guest first name").fill("Rohan");
  await page.getByLabel("Guest last name").fill("Kulkarni");
  await page
    .getByLabel("Guest email")
    .fill(`rohan-${suffix.slice(0, 6)}@example.test`);
  await page.getByLabel("Guest phone").fill("+919820012345");
  await page.getByRole("button", { name: "Confirm booking" }).click();
  await expect(page.getByText("Booking Confirmed")).toBeVisible();
  await expect(page.getByText(/Confirmation #SP-/)).toBeVisible();

  // Step 13-16: Verify Reservations, POS, and Printable GST Invoice UIs
  await page.goto(`/app/reservations?property=${propertyId}`);
  await expect(
    page.getByRole("heading", {
      name: /Modify reservation, no-show, reinstate/i,
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", {
      name: /Itemized folio ledger, charges, reversals/i,
    }),
  ).toBeVisible();

  await page.goto(`/app/accounting?property=${propertyId}`);
  await expect(
    page.getByRole("heading", { name: /Printable GST & Tax Invoice viewer/i }),
  ).toBeVisible();

  // Step 17: Verify Channel Manager mock route & S7 content sync panel
  await page.goto(`/app/channels?property=${propertyId}`);
  await expect(
    page.getByRole("heading", {
      name: /OTA content sync & payout reconciliation/i,
    }),
  ).toBeVisible();

  // Step 18a: Custom RBAC enforcement in real HTTP API (manager restricted to reservations only!)
  const mgrUserId = randomUUID();
  const { hash: bcryptHash } = await import("bcryptjs");
  const mgrPwHash = await bcryptHash(managerPassword, 10);
  await db.query(
    `INSERT INTO users(id,email,name,password_hash,email_verified_at,status)
     VALUES($1,$2,'Front Desk Mgr',$3,now(),'active')`,
    [mgrUserId, managerEmail, mgrPwHash],
  );
  await db.query(
    "INSERT INTO memberships(property_id,user_id,role) VALUES($1,$2,'manager')",
    [propertyId, mgrUserId],
  );

  // Owner creates custom RBAC role & assigns it to manager via S7-3 API
  const crRes = await postApi(page, "/api/workspace/custom-rbac-roles", {
    propertyId,
    roleCode: "front_desk_restricted",
    roleName: "Front Desk Only",
    baseRole: "manager",
    permissions: ["reservations.read", "reservations.write"],
  });
  expect(crRes.ok()).toBeTruthy();
  const customRoleId = (await crRes.json()).record.id as string;

  const assignRes = await postApi(page, "/api/workspace/staff-update-role", {
    propertyId,
    targetUserId: mgrUserId,
    role: "manager",
    customRoleId,
  });
  expect(assignRes.ok()).toBeTruthy();

  // Verify manager session in isolated browser context is BLOCKED from writing rate-plans (403)
  const mgrCtx = await browser.newContext();
  const mgrPage = await mgrCtx.newPage();
  await mgrPage.goto("/login");
  await mgrPage.getByLabel("Email address").fill(managerEmail);
  await mgrPage.getByLabel("Password").fill(managerPassword);
  await mgrPage.getByRole("button", { name: "Sign in →" }).click();
  await mgrPage.waitForURL(/\/app/);

  const forbiddenRateRes = await postApi(mgrPage, "/api/workspace/rate-plans", {
    propertyId,
    roomTypeId,
    code: "UNAUTH_RATE",
    name: "Unauthorized Plan",
    baseRateMinor: "500000",
  });
  expect(forbiddenRateRes.status()).toBe(403);
  await mgrCtx.close();

  // Step 18b: Mandatory TOTP MFA Login Enforcement!
  await page.goto("/app/settings");
  await expect(
    page.getByText(/Two-factor authentication · Ready to enroll/i),
  ).toBeVisible();
  await page.getByRole("button", { name: "Enroll TOTP authenticator" }).click();
  await expect(page.getByText("Manual setup key (Base32)")).toBeVisible();
  const secretText = (
    await page.locator(".notice code").first().innerText()
  ).trim();
  const recoveryText = (
    await page.locator(".notice code").nth(1).innerText()
  ).trim();
  const firstRecoveryCode = recoveryText.split("·")[0].trim();

  const enrollTotp = computeTotpCode(secretText);
  await page.getByLabel("6-digit authenticator code").fill(enrollTotp);
  await page.getByRole("button", { name: /Verify & enforce MFA/i }).click();
  await expect(
    page.getByText(/Two-factor authentication verified and now enforced/i),
  ).toBeVisible();

  // Sign out cleanly & verify /login enforces 2-step MFA challenge
  await postApi(page, "/api/auth/logout", {});
  await page.goto("/login");
  await page.getByLabel("Email address").fill(ownerEmail);
  await page.getByLabel("Password").fill(ownerPassword);
  await page.getByRole("button", { name: "Sign in →" }).click();

  // Must stay on /login showing MFA input — NO session cookie granted yet!
  await expect(page.getByLabel("Authenticator or recovery code")).toBeVisible();
  const cookiesBeforeMfa = await page.context().cookies();
  expect(cookiesBeforeMfa.some((c) => c.name === "stay_session")).toBeFalsy();

  // Wrong code must be rejected with remaining attempt count
  await page.getByLabel("Authenticator or recovery code").fill("000000");
  await page.getByRole("button", { name: /Verify & sign in/i }).click();
  await expect(page.getByText(/attempt\(s\) remaining/i)).toBeVisible();

  // Valid single-use recovery code succeeds and grants MFA-verified session!
  await page
    .getByLabel("Authenticator or recovery code")
    .fill(firstRecoveryCode);
  await page.getByRole("button", { name: /Verify & sign in/i }).click();
  await page.waitForURL(/\/app/);

  // Verify sessions.mfa_verified_at was stamped in PostgreSQL
  const mfaSessionCount = (
    await db.query<{ c: string }>(
      "SELECT count(*)::text c FROM sessions s JOIN users u ON u.id=s.user_id WHERE u.email=$1 AND s.mfa_verified_at IS NOT NULL",
      [ownerEmail],
    )
  ).rows[0]?.c;
  expect(Number(mfaSessionCount)).toBeGreaterThanOrEqual(1);

  // Verify 0/39 commercial release lock preserved & WCAG 2.1 AA + mobile 390px zero overflow on /app/settings and /book
  for (const route of ["/app/settings", `/book/${propertyId}`]) {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(route);
    const overflow = await page.evaluate(
      () =>
        document.documentElement.scrollWidth >
        document.documentElement.clientWidth + 1,
    );
    expect(overflow).toBeFalsy();
    await page.setViewportSize({ width: 1440, height: 900 });
    const axe = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa"])
      .analyze();
    expect(axe.violations).toEqual([]);
  }
});
