import { test } from "node:test";
import assert from "node:assert/strict";
import {
  assertValidStatusTransition,
  calculateCancellationRefundMinor,
  rankUnitAssignmentSuggestions,
} from "../lib/s2/reservation-service";

test("reservation status state machine allows valid lifecycle transitions and rejects illegal transitions", () => {
  assert.doesNotThrow(() => assertValidStatusTransition("held", "confirmed"));
  assert.doesNotThrow(() =>
    assertValidStatusTransition("confirmed", "in_house"),
  );
  assert.doesNotThrow(() =>
    assertValidStatusTransition("in_house", "checked_out"),
  );
  assert.doesNotThrow(() =>
    assertValidStatusTransition("cancelled", "confirmed"),
  );

  assert.throws(
    () => assertValidStatusTransition("checked_out", "in_house"),
    /Invalid reservation status transition/,
  );
  assert.throws(
    () => assertValidStatusTransition("held", "checked_out"),
    /Invalid reservation status transition/,
  );
  assert.throws(
    () => assertValidStatusTransition("in_house", "cancelled"),
    /Invalid reservation status transition/,
  );
});

test("cancellation refund eligibility enforces flexible, moderate, non-refundable, and half-up integer minor-unit rules", () => {
  // Flexible: >= 2 days before check-in -> full refund
  const free = calculateCancellationRefundMinor({
    policy: {
      policyType: "flexible",
      freeCancelDaysBeforeCheckIn: 2,
      penaltyPercentBps: 10000,
    },
    checkInDate: "2026-12-20",
    cancelBusinessDate: "2026-12-18",
    paidOrTotalMinor: BigInt(45000),
  });
  assert.equal(free.withinFreeWindow, true);
  assert.equal(free.refundEligibleMinor, BigInt(45000));
  assert.equal(free.penaltyMinor, BigInt(0));

  // Moderate: inside window with 50% penalty on KWD 3-decimal currency (35.005 KWD = 35005 fils)
  const partial = calculateCancellationRefundMinor({
    policy: {
      policyType: "moderate",
      freeCancelDaysBeforeCheckIn: 5,
      penaltyPercentBps: 5000,
    },
    checkInDate: "2026-12-20",
    cancelBusinessDate: "2026-12-19",
    paidOrTotalMinor: BigInt(35005),
  });
  assert.equal(partial.withinFreeWindow, false);
  assert.equal(partial.penaltyMinor, BigInt(17503));
  assert.equal(partial.refundEligibleMinor, BigInt(17502));

  // Non-refundable: 0 refund even 30 days early
  const nonRef = calculateCancellationRefundMinor({
    policy: {
      policyType: "non_refundable",
      freeCancelDaysBeforeCheckIn: 30,
      penaltyPercentBps: 10000,
    },
    checkInDate: "2027-01-20",
    cancelBusinessDate: "2026-12-15",
    paidOrTotalMinor: BigInt(80000),
  });
  assert.equal(nonRef.refundEligibleMinor, BigInt(0));
  assert.equal(nonRef.penaltyMinor, BigInt(80000));
});

test("room assignment suggestions filter occupied rooms and prefer inspected > clean > dirty (and accessible when requested)", () => {
  const ranked = rankUnitAssignmentSuggestions(
    [
      {
        id: "u1",
        unitCode: "101",
        housekeepingStatus: "dirty",
        isAccessible: false,
        occupied: false,
      },
      {
        id: "u2",
        unitCode: "102",
        housekeepingStatus: "clean",
        isAccessible: true,
        occupied: false,
      },
      {
        id: "u3",
        unitCode: "103",
        housekeepingStatus: "inspected",
        isAccessible: false,
        occupied: false,
      },
      {
        id: "u4",
        unitCode: "104",
        housekeepingStatus: "inspected",
        isAccessible: true,
        occupied: true,
      },
    ],
    false,
  );
  assert.deepEqual(
    ranked.map((r) => r.unitCode),
    ["103", "102", "101"],
  );

  const accessibleFirst = rankUnitAssignmentSuggestions(
    [
      {
        id: "u2",
        unitCode: "102",
        housekeepingStatus: "clean",
        isAccessible: true,
        occupied: false,
      },
      {
        id: "u3",
        unitCode: "103",
        housekeepingStatus: "inspected",
        isAccessible: false,
        occupied: false,
      },
    ],
    true,
  );
  assert.equal(accessibleFirst[0].unitCode, "102");
});
