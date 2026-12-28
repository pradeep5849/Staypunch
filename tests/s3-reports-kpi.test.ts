import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildCsvExport,
  buildSpreadsheetXmlExport,
  computeHospitalityKpis,
  rollupMultiPropertyByCurrency,
} from "../lib/s3/reports-service";

test("hospitality KPIs (Occupancy, ADR, Net ADR, RevPAR) compute deterministically in integer minor units", () => {
  // 10 available room-nights, 6 sold, INR 30,000 room revenue (3000000 paise), INR 3,000 commission (300000 paise).
  const kpi = computeHospitalityKpis({
    availableRoomNights: 10,
    soldRoomNights: 6,
    roomRevenueMinor: BigInt(3000000),
    commissionMinor: BigInt(300000),
  });
  assert.equal(kpi.occupancyBps, 6000);
  assert.equal(kpi.occupancyPercent, 60);
  assert.equal(kpi.adrMinor, "500000"); // INR 5,000.00
  assert.equal(kpi.netAdrMinor, "450000"); // INR 4,500.00 after 10% commission
  assert.equal(kpi.revParMinor, "300000"); // INR 3,000.00

  // Zero-capacity & zero-sold edge cases never divide by zero or produce NaN.
  const empty = computeHospitalityKpis({
    availableRoomNights: 0,
    soldRoomNights: 0,
    roomRevenueMinor: BigInt(0),
    commissionMinor: BigInt(0),
  });
  assert.equal(empty.occupancyBps, 0);
  assert.equal(empty.adrMinor, "0");
  assert.equal(empty.netAdrMinor, "0");
  assert.equal(empty.revParMinor, "0");
});

test("multi-property owner rollups strictly group monetary totals by ISO 4217 currency (D-010)", () => {
  const rollups = rollupMultiPropertyByCurrency([
    {
      propertyId: "p1",
      propertyName: "Coorg Estate",
      countryCode: "IN",
      timezone: "Asia/Kolkata",
      currencyCode: "INR",
      availableRoomNights: 10,
      soldRoomNights: 8,
      roomRevenueMinor: BigInt(4000000),
      fbAndActivityRevenueMinor: BigInt(500000),
      taxCollectedMinor: BigInt(480000),
      commissionMinor: BigInt(400000),
    },
    {
      propertyId: "p2",
      propertyName: "Goa Villa",
      countryCode: "IN",
      timezone: "Asia/Kolkata",
      currencyCode: "INR",
      availableRoomNights: 10,
      soldRoomNights: 6,
      roomRevenueMinor: BigInt(3000000),
      fbAndActivityRevenueMinor: BigInt(200000),
      taxCollectedMinor: BigInt(360000),
      commissionMinor: BigInt(0),
    },
    {
      propertyId: "p3",
      propertyName: "Kyoto Ryokan",
      countryCode: "JP",
      timezone: "Asia/Tokyo",
      currencyCode: "JPY",
      availableRoomNights: 5,
      soldRoomNights: 4,
      roomRevenueMinor: BigInt(120000), // 0-decimal JPY
      fbAndActivityRevenueMinor: BigInt(20000),
      taxCollectedMinor: BigInt(12000),
      commissionMinor: BigInt(12000),
    },
  ]);

  assert.equal(rollups.length, 2);
  const inr = rollups.find((r) => r.currencyCode === "INR")!;
  const jpy = rollups.find((r) => r.currencyCode === "JPY")!;
  assert.equal(inr.propertyCount, 2);
  assert.equal(inr.availableRoomNights, 20);
  assert.equal(inr.soldRoomNights, 14);
  assert.equal(inr.occupancyPercent, 70);
  assert.equal(inr.roomRevenueMinor, "7000000");
  assert.equal(jpy.propertyCount, 1);
  assert.equal(jpy.roomRevenueMinor, "120000");
  assert.equal(jpy.adrMinor, "30000");
});

test("CSV and SpreadsheetML XLSX exports neutralize formula injection and produce verifiable SHA-256 digests", () => {
  const csv = buildCsvExport(
    ["propertyName", "note"],
    [{ propertyName: "Safe Resort", note: '=HYPERLINK("http://evil")' }],
  );
  assert.equal(csv.sha256.length, 64);
  assert.ok(csv.content.includes("'=HYPERLINK"));

  const xml = buildSpreadsheetXmlExport(
    "Manager Daily",
    ["propertyName", "note"],
    [{ propertyName: "A & B Resort", note: "+2+3" }],
  );
  assert.equal(xml.sha256.length, 64);
  assert.ok(xml.content.includes("A &amp; B Resort"));
  assert.ok(xml.content.includes("&apos;+2+3"));
});
