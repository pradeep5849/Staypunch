import { test } from "node:test";
import assert from "node:assert/strict";
import {
  computeSlaDueAt,
  evaluateSlaEscalation,
  hashQrServiceToken,
  isValidHousekeepingTransition,
  summarizeChecklist,
} from "../lib/s3/operations-service";

test("housekeeping room state transition policy enforces clean before inspection and permits out-of-service recovery", () => {
  assert.equal(isValidHousekeepingTransition("dirty", "clean"), true);
  assert.equal(isValidHousekeepingTransition("clean", "inspected"), true);
  assert.equal(isValidHousekeepingTransition("inspected", "dirty"), true);
  assert.equal(isValidHousekeepingTransition("dirty", "out_of_service"), true);
  assert.equal(isValidHousekeepingTransition("out_of_service", "dirty"), true);
  assert.equal(isValidHousekeepingTransition("out_of_service", "clean"), true);
  // Dirty rooms cannot jump straight to inspected without cleaning.
  assert.equal(isValidHousekeepingTransition("dirty", "inspected"), false);
  assert.equal(
    isValidHousekeepingTransition("out_of_service", "inspected"),
    false,
  );
});

test("SLA deadlines and multi-level escalation compute deterministically by priority and elapsed breach", () => {
  const base = new Date("2027-02-01T10:00:00Z");
  assert.equal(
    computeSlaDueAt("urgent", "guest_request", base).toISOString(),
    "2027-02-01T10:15:00.000Z",
  );
  assert.equal(
    computeSlaDueAt("high", "guest_request", base).toISOString(),
    "2027-02-01T10:30:00.000Z",
  );
  assert.equal(
    computeSlaDueAt("critical", "maintenance", base).toISOString(),
    "2027-02-01T10:30:00.000Z",
  );
  assert.equal(
    computeSlaDueAt("normal", "maintenance", base).toISOString(),
    "2027-02-01T18:00:00.000Z",
  );

  const due = new Date("2027-02-01T11:00:00Z");
  assert.deepEqual(
    evaluateSlaEscalation(due, true, 0, new Date("2027-02-01T10:59:00Z")),
    { breached: false, overdueMinutes: 0, nextLevel: 0 },
  );
  assert.deepEqual(
    evaluateSlaEscalation(due, true, 0, new Date("2027-02-01T11:20:00Z")),
    { breached: true, overdueMinutes: 20, nextLevel: 1 },
  );
  assert.deepEqual(
    evaluateSlaEscalation(due, true, 1, new Date("2027-02-01T12:15:00Z")),
    { breached: true, overdueMinutes: 75, nextLevel: 2 },
  );
  assert.deepEqual(
    evaluateSlaEscalation(due, true, 2, new Date("2027-02-01T15:30:00Z")),
    { breached: true, overdueMinutes: 270, nextLevel: 3 },
  );
  assert.deepEqual(
    evaluateSlaEscalation(due, false, 1, new Date("2027-02-01T15:30:00Z")),
    { breached: false, overdueMinutes: 0, nextLevel: 1 },
  );
});

test("checklist summarization gates inspection and QR token hashing produces 64-char SHA-256 hex", () => {
  assert.deepEqual(
    summarizeChecklist([
      { item: "Linens replaced", done: true },
      { item: "Bathroom sanitized", done: false },
    ]),
    { total: 2, completed: 1, percent: 50, allComplete: false },
  );
  assert.deepEqual(
    summarizeChecklist([
      { item: "Linens replaced", done: true },
      { item: "Bathroom sanitized", done: true },
    ]),
    { total: 2, completed: 2, percent: 100, allComplete: true },
  );
  const digest = hashQrServiceToken("abcdef1234567890abcdef1234567890");
  assert.equal(digest.length, 64);
  assert.match(digest, /^[a-f0-9]{64}$/);
});
