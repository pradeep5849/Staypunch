import test from "node:test";
import assert from "node:assert/strict";
import { approvedReleases, modules } from "../lib/modules";
import {
  getModuleVisibility,
  getModuleVisibilitySummary,
  moduleVisibilityMap,
} from "../lib/module-visibility";

const ALLOWED_DEV_STATUSES = new Set([
  "Verified",
  "Ready for Internal Testing",
  "In Development",
  "Not Started",
]);

test("all 39 modules have separated development visibility metadata while commercial releases stay locked", () => {
  assert.equal(modules.length, 39);
  assert.equal(Object.keys(moduleVisibilityMap).length, 39);
  assert.deepEqual(Object.keys(approvedReleases), []);
  assert.ok(modules.every((m) => m.status === "coming_soon"));

  for (const m of modules) {
    const v = getModuleVisibility(m.id);
    assert.equal(v.id, m.id);
    assert.ok(ALLOWED_DEV_STATUSES.has(v.devStatus));
    assert.ok(v.roadmapStages.length > 0);
    assert.ok(v.implementedSummary.length > 0);
    assert.ok(v.pendingSummary.length > 0);
    if (v.devStatus === "Not Started") {
      assert.equal(v.previewPath, null);
    } else {
      assert.ok(
        v.previewPath && v.previewPath.startsWith("/app"),
        `Module ${m.id} (${v.devStatus}) must expose an authorized /app internal preview path`,
      );
    }
  }

  const summary = getModuleVisibilitySummary();
  assert.equal(summary.total, 39);
  assert.equal(
    summary.counts.Verified +
      summary.counts["Ready for Internal Testing"] +
      summary.counts["In Development"] +
      summary.counts["Not Started"],
    39,
  );
  assert.ok(summary.previewableCount >= 18);
});
