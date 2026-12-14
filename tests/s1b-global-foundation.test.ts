import { test } from "node:test";
import assert from "node:assert/strict";
import {
  currencyMinorUnits,
  formatMinorCurrency,
  isValidIso4217Currency,
  listIso4217Currencies,
  minorToMajorString,
  parseMajorToMinor,
} from "../lib/global/currency";
import {
  addCalendarDays,
  advanceBookingDays,
  computeBusinessDate,
  enumerateStayDates,
  isValidIanaTimeZone,
  listIanaTimeZones,
  propertyLocalToUtc,
  utcToPropertyLocalParts,
} from "../lib/global/time";
import {
  formatArea,
  formatCalendarDate,
  formatWallTime,
  isValidBcp47Locale,
  normalizeBcp47Locale,
} from "../lib/global/localization";
import { suggestPropertyLocationDefaults } from "../lib/global/suggestions";
import { PROPERTY_TEMPLATES } from "../lib/s1b/property-model";

test("supports all ISO 4217 currencies with currency-specific minor-unit precision (0, 2, 3 decimals)", () => {
  const all = listIso4217Currencies();
  assert.ok(all.length > 100, "Full ISO 4217 currency catalog expected");
  assert.equal(isValidIso4217Currency("USD"), true);
  assert.equal(isValidIso4217Currency("JPY"), true);
  assert.equal(isValidIso4217Currency("KWD"), true);
  assert.equal(isValidIso4217Currency("EUR"), true);
  assert.equal(isValidIso4217Currency("INR"), true);
  assert.equal(isValidIso4217Currency("ZZZ"), false);
  assert.equal(isValidIso4217Currency("US"), false);

  assert.equal(currencyMinorUnits("JPY"), 0);
  assert.equal(currencyMinorUnits("KRW"), 0);
  assert.equal(currencyMinorUnits("USD"), 2);
  assert.equal(currencyMinorUnits("EUR"), 2);
  assert.equal(currencyMinorUnits("INR"), 2);
  assert.equal(currencyMinorUnits("KWD"), 3);
  assert.equal(currencyMinorUnits("BHD"), 3);
  assert.equal(currencyMinorUnits("OMR"), 3);

  assert.equal(parseMajorToMinor("15000", "JPY"), BigInt(15000));
  assert.throws(() => parseMajorToMinor("15000.5", "JPY"));
  assert.equal(parseMajorToMinor("199.95", "USD"), BigInt(19995));
  assert.throws(() => parseMajorToMinor("199.955", "USD"));
  assert.equal(parseMajorToMinor("45.250", "KWD"), BigInt(45250));
  assert.equal(parseMajorToMinor("45.25", "KWD"), BigInt(45250));
  assert.throws(() => parseMajorToMinor("45.2501", "KWD"));

  assert.equal(minorToMajorString(BigInt(15000), "JPY"), "15000");
  assert.equal(minorToMajorString(BigInt(19995), "USD"), "199.95");
  assert.equal(minorToMajorString(BigInt(45250), "KWD"), "45.250");
  assert.ok(
    formatMinorCurrency(BigInt(45250), "KWD", "en-US").includes("45.250"),
  );
  assert.ok(
    formatMinorCurrency(BigInt(15000), "JPY", "ja-JP").includes("15,000"),
  );
});

test("supports all IANA timezones and DST-safe property-local conversions (spring-forward, fall-back, non-hour offsets)", () => {
  const zones = listIanaTimeZones();
  assert.ok(zones.length > 300, "Full IANA timezone catalog expected");
  for (const tz of [
    "UTC",
    "America/New_York",
    "America/Los_Angeles",
    "Europe/London",
    "Asia/Tokyo",
    "Asia/Kolkata",
    "Asia/Kathmandu",
    "Australia/Sydney",
    "Pacific/Auckland",
  ]) {
    assert.equal(isValidIanaTimeZone(tz), true, tz);
  }
  assert.equal(isValidIanaTimeZone("Mars/Olympus_Mons"), false);

  // Spring-forward gap: 2026-03-08 02:30 does not exist in America/New_York (jumps 02:00 -> 03:00).
  const springGap = propertyLocalToUtc(
    "2026-03-08",
    "02:30:00",
    "America/New_York",
  );
  assert.equal(springGap.adjustedForGap, true);
  assert.equal(springGap.ambiguous, false);
  const springLocal = utcToPropertyLocalParts(
    springGap.utc,
    "America/New_York",
  );
  assert.equal(springLocal.isoDate, "2026-03-08");
  assert.equal(springLocal.wallTime, "03:30:00");

  // Fall-back ambiguous hour: 2026-11-01 01:30 occurs twice in America/New_York (EDT UTC-4 and EST UTC-5).
  const fallEarly = propertyLocalToUtc(
    "2026-11-01",
    "01:30:00",
    "America/New_York",
    "earliest",
  );
  const fallLate = propertyLocalToUtc(
    "2026-11-01",
    "01:30:00",
    "America/New_York",
    "latest",
  );
  assert.equal(fallEarly.ambiguous, true);
  assert.equal(fallLate.ambiguous, true);
  assert.equal(fallLate.utc.getTime() - fallEarly.utc.getTime(), 3600_000);

  // Non-hour offset: Asia/Kathmandu (+05:45) and Asia/Kolkata (+05:30).
  const ktm = propertyLocalToUtc("2026-07-15", "12:00:00", "Asia/Kathmandu");
  assert.equal(ktm.utc.toISOString(), "2026-07-15T06:15:00.000Z");

  // Night-audit business date calculation before and after cutoff.
  const preCutoffUtc = propertyLocalToUtc(
    "2026-06-10",
    "02:15:00",
    "Europe/London",
  ).utc;
  assert.equal(
    computeBusinessDate(preCutoffUtc, "Europe/London", "04:00:00"),
    "2026-06-09",
  );
  const postCutoffUtc = propertyLocalToUtc(
    "2026-06-10",
    "04:00:00",
    "Europe/London",
  ).utc;
  assert.equal(
    computeBusinessDate(postCutoffUtc, "Europe/London", "04:00:00"),
    "2026-06-10",
  );

  // Pure calendar stay dates & property-local advance booking days.
  assert.deepEqual(enumerateStayDates("2026-03-07", "2026-03-10"), [
    "2026-03-07",
    "2026-03-08",
    "2026-03-09",
  ]);
  assert.equal(addCalendarDays("2026-02-28", 1), "2026-03-01");
  // Same UTC instant is 2026-06-10 in Tokyo (+9) and 2026-06-09 in New York (-4).
  const instant = new Date("2026-06-10T01:00:00.000Z");
  assert.equal(advanceBookingDays(instant, "2026-06-12", "Asia/Tokyo"), 2);
  assert.equal(
    advanceBookingDays(instant, "2026-06-12", "America/New_York"),
    3,
  );
});

test("location onboarding suggestions are advisory, require confirmation and cover global regions without hardcoded country bias", () => {
  const usWest = suggestPropertyLocationDefaults({
    countryCode: "us",
    region: "ca",
  });
  assert.equal(usWest.timezone, "America/Los_Angeles");
  assert.equal(usWest.currencyCode, "USD");
  assert.equal(usWest.currencyMinorUnits, 2);
  assert.equal(usWest.measurementUnit, "imperial");
  assert.equal(usWest.advisory, true);
  assert.equal(usWest.requiresConfirmation, true);

  const jp = suggestPropertyLocationDefaults({ countryCode: "JP" });
  assert.equal(jp.timezone, "Asia/Tokyo");
  assert.equal(jp.currencyCode, "JPY");
  assert.equal(jp.currencyMinorUnits, 0);

  const kw = suggestPropertyLocationDefaults({ countryCode: "KW" });
  assert.equal(kw.timezone, "Asia/Kuwait");
  assert.equal(kw.currencyCode, "KWD");
  assert.equal(kw.currencyMinorUnits, 3);

  const fallback = suggestPropertyLocationDefaults({ countryCode: "ZZ" });
  assert.equal(fallback.timezone, "UTC");
  assert.equal(fallback.advisory, true);
  assert.equal(fallback.requiresConfirmation, true);

  // Localization formatters & templates.
  assert.equal(isValidBcp47Locale("ja-JP"), true);
  assert.equal(normalizeBcp47Locale("en_gb".replace("_", "-")), "en-GB");
  assert.equal(formatCalendarDate("2026-12-14", "DD.MM.YYYY"), "14.12.2026");
  assert.equal(formatWallTime("15:30:00", "12h"), "3:30 PM");
  assert.equal(formatWallTime("15:30:00", "24h"), "15:30");
  assert.equal(formatArea(45.5, "metric", "en-US"), "45.5 m²");
  assert.equal(formatArea(490, "imperial", "en-US"), "490 sq ft");
  assert.ok(PROPERTY_TEMPLATES.length >= 8);
});
