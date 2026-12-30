import test from "node:test";
import assert from "node:assert/strict";
import {
  externalIntegrationLocks,
  moduleIsAvailable,
  moduleIsLive,
  modules,
} from "../lib/modules";
import {
  getModuleVisibility,
  getModuleVisibilitySummary,
  moduleVisibilityMap,
} from "../lib/module-visibility";

test("all 39 modules expose working workspace paths with explicit external integration locks", () => {
  assert.equal(modules.length, 39);
  assert.equal(Object.keys(moduleVisibilityMap).length, 39);
  assert.ok(modules.every((m) => moduleIsAvailable(m.id)));

  for (const m of modules) {
    const v = getModuleVisibility(m.id);
    assert.equal(v.id, m.id);
    assert.ok(
      v.workspacePath.startsWith("/app"),
      `Module ${m.id} must link directly to a working /app workspace route`,
    );
    assert.ok(v.implementedSummary.length > 0);
    if (externalIntegrationLocks[m.id]) {
      assert.equal(v.availability, "partial");
      assert.equal(v.externalIntegrationDisabled, true);
      assert.ok(
        v.externalIntegrationNote && v.externalIntegrationNote.length > 0,
      );
      assert.equal(moduleIsLive(m.id), false);
    } else {
      assert.equal(v.availability, "available");
      assert.equal(v.externalIntegrationDisabled, false);
      assert.equal(v.externalIntegrationNote, null);
    }
  }

  const summary = getModuleVisibilitySummary();
  assert.equal(summary.total, 39);
  assert.equal(summary.accessibleCount, 39);
  assert.equal(
    summary.externalLockedCount,
    Object.keys(externalIntegrationLocks).length,
  );
  assert.equal(
    summary.counts.available +
      summary.counts.partial +
      summary.counts.coming_soon,
    39,
  );
});
