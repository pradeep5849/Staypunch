import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  decryptProviderCredential,
  encryptProviderCredential,
  sanitizeExternalPayload,
} from "../lib/s4/credential-vault";
import { applyChannelCommercialRule } from "../lib/s4/connectivity-foundation";

test("provider credential envelope encrypts with AES-256-GCM, round-trips cleanly, and fingerprints deterministically", () => {
  const dynamicMaster = `master-${randomUUID()}-${randomUUID()}`;
  const dynamicVal = `val-${randomUUID()}`;
  const payload = {
    accountCode: "PROP-001",
    clientMaterial: dynamicVal,
  };

  const env1 = encryptProviderCredential(payload, dynamicMaster);
  const env2 = encryptProviderCredential(payload, dynamicMaster);

  assert.equal(env1.secretFingerprint.length, 64);
  assert.equal(env1.secretFingerprint, env2.secretFingerprint);
  assert.notEqual(env1.encryptionIv, env2.encryptionIv);
  assert.ok(!env1.encryptedPayload.includes(dynamicVal));

  const decrypted = decryptProviderCredential(env1, dynamicMaster);
  assert.deepEqual(decrypted, payload);
});

test("sanitizeExternalPayload redacts sensitive fields recursively without mutating non-sensitive fields", () => {
  const sanitized = sanitizeExternalPayload({
    reservationId: "BK-9001",
    password: randomUUID(),
    nested: {
      api_key: randomUUID(),
      webhookSecret: randomUUID(),
      guestName: "Elena Rossi",
    },
  }) as {
    reservationId: string;
    password: string;
    nested: { api_key: string; webhookSecret: string; guestName: string };
  };

  assert.equal(sanitized.reservationId, "BK-9001");
  assert.equal(sanitized.password, "[REDACTED]");
  assert.equal(sanitized.nested.api_key, "[REDACTED]");
  assert.equal(sanitized.nested.webhookSecret, "[REDACTED]");
  assert.equal(sanitized.nested.guestName, "Elena Rossi");
});

test("applyChannelCommercialRule computes integer minor-unit markup, fixed adjustment, and net-rate deduction deterministically", () => {
  // Base 10000 minor units (100.00), +15% markup -> 11500, +500 fixed -> 12000, -10% net deduction -> 10800
  const result = applyChannelCommercialRule(BigInt(10000), {
    markupBps: 1500,
    fixedAdjustmentMinor: 500,
    commissionDeductionBps: 1000,
  });
  assert.equal(result, BigInt(10800));

  // Negative floor clamps strictly at 0
  const floored = applyChannelCommercialRule(BigInt(1000), {
    markupBps: -5000,
    fixedAdjustmentMinor: -5000,
    commissionDeductionBps: 0,
  });
  assert.equal(floored, BigInt(0));
});
