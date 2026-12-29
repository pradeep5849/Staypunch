import test from "node:test";
import assert from "node:assert/strict";
import {
  calculateBanquetProfitability,
  calculateOwnerStatementSplit,
} from "../lib/s6/activities-banquets-service";

test("I-08 banquet event profitability calculator computes gross revenue, net profit, and margin bps", () => {
  const p = calculateBanquetProfitability({
    rentalMinor: BigInt(500000),
    cateringMinor: BigInt(1500000),
    estimatedCostMinor: BigInt(900000),
  });
  assert.equal(p.grossRevenueMinor, "2000000");
  assert.equal(p.netProfitMinor, "1100000");
  assert.equal(p.marginBps, 5500);
});

test("N-01/N-02 owner statement split calculates management fee and net payout in exact minor units", () => {
  const split = calculateOwnerStatementSplit({
    grossRentalMinor: BigInt(1000000),
    managementFeeBps: 2000,
    maintenanceExpenseMinor: BigInt(75000),
  });
  assert.equal(split.managementFeeMinor, BigInt(200000));
  assert.equal(split.netOwnerPayoutMinor, BigInt(725000));
});
