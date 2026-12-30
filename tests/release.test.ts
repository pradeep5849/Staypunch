import { test } from "node:test";
import assert from "node:assert/strict";
import {
  canUseModule,
  externalIntegrationLocks,
  moduleIsLive,
  modules,
} from "../lib/modules";
import { registration, leadSchema, roomSchema } from "../lib/validation";
test("module authorization enforces permissions, disabled-module blocks, unknown-module rejection, and external integration locks", () => {
  for (const m of modules) {
    // Authorized property member can access available workspace module
    assert.equal(
      canUseModule({
        id: m.id,
        releaseState: "planned",
        planEnabled: true,
        propertyEnabled: true,
        permissions: ["modules.use"],
      }),
      true,
    );
    // Explicitly disabled module is always blocked
    assert.equal(
      canUseModule({
        id: m.id,
        releaseState: "disabled",
        planEnabled: true,
        propertyEnabled: true,
        permissions: ["modules.use"],
      }),
      false,
    );
    // Missing modules.use permission is always blocked
    assert.equal(
      canUseModule({
        id: m.id,
        releaseState: "released",
        planEnabled: true,
        propertyEnabled: true,
        permissions: [],
      }),
      false,
    );
  }
  assert.equal(
    canUseModule({
      id: "nonexistent-module",
      releaseState: "released",
      planEnabled: true,
      propertyEnabled: true,
      permissions: ["modules.use"],
    }),
    false,
  );
  // Every external-integration-bound module must remain non-live for external third-party execution
  for (const id of Object.keys(externalIntegrationLocks)) {
    assert.equal(moduleIsLive(id), false);
  }
});
test("roadmap retains legacy modules and includes the requested foundation catalogue", () => {
  for (const name of [
    "Corporate Ledger",
    "Marketing & Reviews",
    "Rate Shopping",
    "Inventory Management",
    "Dynamic Pricing",
    "AI Chatbot",
  ])
    assert.ok(modules.some((m) => m.name === name));
  assert.equal(new Set(modules.map((m) => m.id)).size, modules.length);
});
test("registration rejects weak and over-byte-limit passwords and honeypot bots", () => {
  const input = {
    name: "Test Owner",
    email: "owner@example.test",
    propertyName: "Test Hotel",
    password: "strong-test-password",
  };
  assert.ok(registration.safeParse(input).success);
  assert.ok(!registration.safeParse({ ...input, password: "short" }).success);
  assert.ok(
    !registration.safeParse({ ...input, password: "😀".repeat(25) }).success,
  );
  assert.ok(
    !registration.safeParse({ ...input, website: "bot.example" }).success,
  );
});
test("lead and room validation reject malformed input", () => {
  assert.ok(
    !leadSchema.safeParse({ kind: "demo", name: "A", email: "invalid" })
      .success,
  );
  assert.ok(
    !roomSchema.safeParse({ name: "Suite", capacity: 0, units: -1 }).success,
  );
});
