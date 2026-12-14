import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildPrintableRegistrationSnapshot,
  calculatePromoDiscountMinor,
  normalizeGuestEmail,
  normalizeGuestPhone,
  scoreGuestDuplicate,
} from "../lib/s2/guest-crm";

test("guest email/phone normalization and duplicate scoring detect exact email, phone, name and DOB matches", () => {
  assert.equal(
    normalizeGuestEmail("  Jane.Doe@Example.COM "),
    "jane.doe@example.com",
  );
  assert.equal(normalizeGuestEmail("not-an-email"), null);
  assert.equal(normalizeGuestPhone(" +1 (415) 555-0199 "), "+14155550199");
  assert.equal(normalizeGuestPhone("123"), null);

  const exactMatch = scoreGuestDuplicate(
    {
      firstName: "Aiko",
      lastName: "Tanaka",
      fullName: "Aiko Tanaka",
      emailNormalized: "aiko@example.jp",
      phoneNormalized: "+819012345678",
      dateOfBirth: "1990-05-14",
    },
    {
      id: "g-1",
      firstName: "Aiko",
      lastName: "Tanaka",
      fullName: "Aiko Tanaka",
      emailNormalized: "aiko@example.jp",
      phoneNormalized: "+819012345678",
      dateOfBirth: "1990-05-14",
    },
  );
  assert.equal(exactMatch.score, 100);
  assert.deepEqual(exactMatch.reasons, [
    "exact_email",
    "exact_phone",
    "exact_name",
    "exact_dob",
  ]);

  const phoneOnly = scoreGuestDuplicate(
    {
      firstName: "A.",
      lastName: "Tanaka",
      fullName: "A. Tanaka",
      emailNormalized: "different@example.jp",
      phoneNormalized: "+819012345678",
      dateOfBirth: null,
    },
    {
      id: "g-2",
      firstName: "Aiko",
      lastName: "Tanaka",
      fullName: "Aiko Tanaka",
      emailNormalized: "aiko@example.jp",
      phoneNormalized: "+819012345678",
      dateOfBirth: null,
    },
  );
  assert.equal(phoneOnly.score, 80);
  assert.deepEqual(phoneOnly.reasons, [
    "exact_phone",
    "matching_surname_and_initial",
  ]);
});

test("promo, voucher, and gift-card minor-unit discount calculations preserve integer precision and cap at subtotal/balance", () => {
  // 15% off 250.00 USD (25000 minor) -> 3750 minor
  assert.equal(
    calculatePromoDiscountMinor({
      discountType: "percent_bps",
      discountValue: BigInt(1500),
      subtotalMinor: BigInt(25000),
      remainingBalanceMinor: null,
    }),
    BigInt(3750),
  );

  // 10% off 1235 JPY (0-decimal currency) -> 124 JPY (half-up)
  assert.equal(
    calculatePromoDiscountMinor({
      discountType: "percent_bps",
      discountValue: BigInt(1000),
      subtotalMinor: BigInt(1235),
      remainingBalanceMinor: null,
    }),
    BigInt(124),
  );

  // Gift card capped by remaining balance (KWD 3-decimal: 12.500 KWD = 12500 fils)
  assert.equal(
    calculatePromoDiscountMinor({
      discountType: "fixed_minor",
      discountValue: BigInt(25000),
      subtotalMinor: BigInt(40000),
      remainingBalanceMinor: BigInt(12500),
    }),
    BigInt(12500),
  );

  // Fixed voucher capped by subtotal
  assert.equal(
    calculatePromoDiscountMinor({
      discountType: "fixed_minor",
      discountValue: BigInt(50000),
      subtotalMinor: BigInt(18000),
      remainingBalanceMinor: null,
    }),
    BigInt(18000),
  );
});

test("printable registration card snapshot captures property timezone/business date, fields and signature metadata", () => {
  const snapshot = buildPrintableRegistrationSnapshot({
    propertyName: "Kyoto Machiya Suites",
    propertyAddress: "Nakagyo Ward, Kyoto",
    timezone: "Asia/Tokyo",
    businessDate: "2026-12-15",
    guestFullName: "Kenji Sato",
    guestEmail: "kenji@example.jp",
    guestPhone: "+819011112222",
    countryCode: "JP",
    templateName: "Japan Standard Reg Card",
    termsText: "Quiet hours after 22:00.",
    footerText: "Thank you for staying.",
    fields: [
      { key: "passport_last4", label: "Passport Last 4", required: true },
      { key: "arrival_flight", label: "Arrival Flight" },
    ],
    formValues: { passport_last4: "4821", arrival_flight: "NH849" },
    reservationRef: "RES-2026-0001",
    signedByName: "Kenji Sato",
    signedAtIso: "2026-12-15T06:00:00.000Z",
  });
  assert.equal(snapshot.property.timezone, "Asia/Tokyo");
  assert.equal(snapshot.property.businessDate, "2026-12-15");
  assert.equal(snapshot.entries.length, 2);
  assert.equal(snapshot.entries[0].value, "4821");
  assert.equal(snapshot.signature.signedByName, "Kenji Sato");
});
