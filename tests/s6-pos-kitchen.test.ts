import test from "node:test";
import assert from "node:assert/strict";
import {
  calculatePosLineTotals,
  computeOutletSalesSummary,
} from "../lib/s6/pos-kitchen-service";

test("I-01 POS line tax calculator handles exclusive and inclusive menu taxes in exact minor units", () => {
  const excl = calculatePosLineTotals({
    quantity: 2,
    unitPriceMinor: BigInt(10000),
    taxBps: 500,
    taxInclusive: false,
  });
  assert.equal(excl.subtotalMinor, BigInt(20000));
  assert.equal(excl.taxMinor, BigInt(1000));
  assert.equal(excl.lineTotalMinor, BigInt(21000));

  const incl = calculatePosLineTotals({
    quantity: 1,
    unitPriceMinor: BigInt(10500),
    taxBps: 500,
    taxInclusive: true,
  });
  assert.equal(incl.subtotalMinor, BigInt(10000));
  assert.equal(incl.taxMinor, BigInt(500));
  assert.equal(incl.lineTotalMinor, BigInt(10500));
});

test("I-09 outlet sales summary isolates currencies and excludes voided orders from gross sales", () => {
  const summary = computeOutletSalesSummary([
    {
      outletId: "out-1",
      outletName: "Spice Courtyard",
      currencyCode: "INR",
      orderStatus: "settled",
      settlementMethod: "room_charge",
      totalMinor: BigInt(125000),
      taxMinor: BigInt(6250),
    },
    {
      outletId: "out-1",
      outletName: "Spice Courtyard",
      currencyCode: "INR",
      orderStatus: "voided",
      settlementMethod: "room_charge",
      totalMinor: BigInt(50000),
      taxMinor: BigInt(2500),
    },
    {
      outletId: "out-2",
      outletName: "Lobby Boutique",
      currencyCode: "USD",
      orderStatus: "in_kitchen",
      settlementMethod: "unsettled",
      totalMinor: BigInt(4500),
      taxMinor: BigInt(360),
    },
  ]);
  assert.equal(summary.length, 2);
  const inr = summary.find((s) => s.currencyCode === "INR");
  assert.ok(inr);
  assert.equal(inr.activeOrders, 1);
  assert.equal(inr.voidedOrders, 1);
  assert.equal(inr.grossSalesMinor, "125000");
  assert.equal(inr.roomChargeMinor, "125000");
});
