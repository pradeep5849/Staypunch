import test from "node:test";
import assert from "node:assert/strict";
import { computeRetryBackoffSeconds } from "../lib/s4/sync-engine";

test("computeRetryBackoffSeconds grows exponentially from 30s and caps cleanly at 3600s", () => {
  assert.equal(computeRetryBackoffSeconds(1), 30);
  assert.equal(computeRetryBackoffSeconds(2), 60);
  assert.equal(computeRetryBackoffSeconds(3), 120);
  assert.equal(computeRetryBackoffSeconds(4), 240);
  assert.equal(computeRetryBackoffSeconds(5), 480);
  assert.equal(computeRetryBackoffSeconds(10), 3600);
  assert.equal(computeRetryBackoffSeconds(50), 3600);
});
