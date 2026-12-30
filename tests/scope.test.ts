import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  modules,
  approvedReleases,
  externalIntegrationLocks,
  moduleIsAvailable,
  moduleIsLive,
} from "../lib/modules";
test("approved scope preserves all 39 modules, 146 original requirement IDs, regular availability, and fail-closed external locks", () => {
  const roadmap = JSON.parse(
    readFileSync("docs/planning/module-roadmap.json", "utf8"),
  );
  const register = JSON.parse(
    readFileSync("docs/planning/requirements-register.json", "utf8"),
  );
  assert.equal(modules.length, 39);
  assert.equal(roadmap.length, 39);
  assert.ok(register.length >= 146);
  assert.equal(
    new Set(register.map((r: { id: string }) => r.id)).size,
    register.length,
  );
  assert.deepEqual(
    roadmap.map((m: { id: string; name: string; category: string }) => [
      m.id,
      m.name,
      m.category,
    ]),
    modules.map((m) => [m.id, m.name, m.group]),
  );
  assert.equal(Object.keys(approvedReleases).length, 39);
  assert.ok(modules.every((m) => moduleIsAvailable(m.id)));
  // External integration modules must remain locked against live third-party activation.
  for (const lockedId of Object.keys(externalIntegrationLocks)) {
    assert.equal(
      moduleIsLive(lockedId),
      false,
      `External integration module ${lockedId} must keep integrationsOperational=false`,
    );
  }
  for (const r of register) {
    assert.ok(r.owner && r.acceptance && r.auditStatus);
    assert.ok(r.modules.length);
    for (const id of r.modules) assert.ok(modules.some((m) => m.id === id));
  }
});
