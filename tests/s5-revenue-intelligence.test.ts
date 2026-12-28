import test from "node:test";
import assert from "node:assert/strict";
import {
  computeDynamicRateWithGuardrails,
  computeExtendedHospitalityKpis,
  computeForecastAccuracy,
} from "../lib/s5/revenue-intelligence";

test("computeExtendedHospitalityKpis computes Occupancy, ADR, RevPAR, TRevPAR, and GOPPAR in exact integer minor units", () => {
  // 100 available room-nights, 75 sold, 750000 minor room revenue (7500.00), 150000 non-room, 300000 operating expense
  const kpis = computeExtendedHospitalityKpis({
    availableRoomNights: 100,
    soldRoomNights: 75,
    roomRevenueMinor: BigInt(750000),
    nonRoomRevenueMinor: BigInt(150000),
    operatingExpenseMinor: BigInt(300000),
  });
  assert.equal(kpis.occupancyBps, 7500);
  assert.equal(kpis.adrMinor, BigInt(10000));
  assert.equal(kpis.revparMinor, BigInt(7500));
  assert.equal(kpis.trevparMinor, BigInt(9000));
  assert.equal(kpis.gopparMinor, BigInt(6000));

  const withoutExpense = computeExtendedHospitalityKpis({
    availableRoomNights: 10,
    soldRoomNights: 0,
    roomRevenueMinor: BigInt(0),
    nonRoomRevenueMinor: BigInt(0),
    operatingExpenseMinor: null,
  });
  assert.equal(withoutExpense.gopparMinor, null);
  assert.equal(withoutExpense.adrMinor, BigInt(0));
});

test("computeDynamicRateWithGuardrails strictly clamps dynamic adjustments to min and max rate caps", () => {
  // Base 10000, +40% rule (+4000) * 1.25 event = 17500 -> clamped to maxRateMinor 15000
  const cappedHigh = computeDynamicRateWithGuardrails({
    baseRateMinor: BigInt(10000),
    adjustmentBps: 4000,
    adjustmentMinor: BigInt(0),
    eventMultiplierBps: 12500,
    minRateMinor: BigInt(8000),
    maxRateMinor: BigInt(15000),
  });
  assert.equal(cappedHigh.recommendedRateMinor, BigInt(15000));
  assert.equal(cappedHigh.capApplied, "max_cap");

  // Base 10000, -50% rule = 5000 -> clamped to minRateMinor 8000
  const cappedLow = computeDynamicRateWithGuardrails({
    baseRateMinor: BigInt(10000),
    adjustmentBps: -5000,
    adjustmentMinor: BigInt(0),
    minRateMinor: BigInt(8000),
    maxRateMinor: BigInt(15000),
  });
  assert.equal(cappedLow.recommendedRateMinor, BigInt(8000));
  assert.equal(cappedLow.capApplied, "min_cap");
});

test("computeForecastAccuracy calculates MAE, MAPE bps, and drift alert severity", () => {
  const ok = computeForecastAccuracy({
    predictedMinor: BigInt(10500),
    actualMinor: BigInt(10000),
  });
  assert.equal(ok.maeMinor, BigInt(500));
  assert.equal(ok.mapeBps, 500);
  assert.equal(ok.alertSeverity, "ok");

  const crit = computeForecastAccuracy({
    predictedMinor: BigInt(14000),
    actualMinor: BigInt(10000),
  });
  assert.equal(crit.mapeBps, 4000);
  assert.equal(crit.alertSeverity, "critical");
});
