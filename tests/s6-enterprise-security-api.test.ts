import test from "node:test";
import assert from "node:assert/strict";
import {
  buildOtpAuthUri,
  computeTotpCode,
  decodeBase32,
  encodeBase32,
  generateBase32Secret,
  hashPublicApiKey,
  scoreBookingFraudRisk,
  signOutboundWebhookPayload,
  verifyTotpCode,
} from "../lib/s6/enterprise-security-api-service";

test("S6-3 RFC 4648 Base32 and RFC 6238 TOTP test vector verification", () => {
  // RFC 6238 / RFC 4226 SHA1 secret "12345678901234567890" => GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ
  const secret = encodeBase32(Buffer.from("12345678901234567890", "ascii"));
  assert.equal(secret, "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
  assert.equal(decodeBase32(secret).toString("ascii"), "12345678901234567890");
  // Timestamp 59s => T=1 => 8-digit RFC 6238 vector is 94287082, 6-digit is 287082
  assert.equal(computeTotpCode(secret, 59_000, 30, 6), "287082");
  assert.equal(verifyTotpCode(secret, "287082", 59_000, 1), true);
  assert.equal(verifyTotpCode(secret, "000000", 59_000, 1), false);

  const randomSecret = generateBase32Secret(20);
  const code = computeTotpCode(randomSecret, 1_700_000_000_000);
  assert.match(code, /^\d{6}$/);
  assert.equal(verifyTotpCode(randomSecret, code, 1_700_000_000_000, 1), true);
  assert.equal(verifyTotpCode(randomSecret, code, 1_700_000_030_000, 1), true);
  assert.equal(verifyTotpCode(randomSecret, code, 1_700_000_120_000, 1), false);

  const uri = buildOtpAuthUri("StayPunch360", "owner@hotel.test", randomSecret);
  assert.ok(uri.includes("otpauth://totp/StayPunch360%3Aowner%40hotel.test"));
  assert.ok(uri.includes(`secret=${randomSecret}`));
});

test("S6-3 SHA-256 public API key hashing and HMAC-SHA256 webhook signing are deterministic", () => {
  const hash1 = hashPublicApiKey("sp360_sbx_testkey_01");
  const hash2 = hashPublicApiKey("sp360_sbx_testkey_01");
  assert.equal(hash1.length, 64);
  assert.equal(hash1, hash2);
  assert.notEqual(hash1, hashPublicApiKey("sp360_sbx_testkey_02"));

  const sig1 = signOutboundWebhookPayload(
    '{"event":"booking.created"}',
    "whsec_demo",
    1735000000,
  );
  const sig2 = signOutboundWebhookPayload(
    '{"event":"booking.created"}',
    "whsec_demo",
    1735000000,
  );
  assert.equal(sig1.length, 64);
  assert.equal(sig1, sig2);
  assert.notEqual(
    sig1,
    signOutboundWebhookPayload(
      '{"event":"booking.created"}',
      "whsec_demo",
      1735000001,
    ),
  );
});

test("N-07 deterministic booking fraud risk scoring reflects risk signals and consented ID verification", () => {
  const low = scoreBookingFraudRisk({
    amountMinor: 25_000,
    leadTimeHours: 120,
    isNewGuest: false,
    failedPaymentCount: 0,
    countryMismatch: false,
    identityConsentVerified: true,
  });
  assert.equal(low.riskLevel, "low");
  assert.equal(low.riskScore, 0);
  assert.ok(low.signals.includes("consented_identity_verified"));

  const blocked = scoreBookingFraudRisk({
    amountMinor: 350_000,
    leadTimeHours: 2,
    isNewGuest: true,
    failedPaymentCount: 3,
    countryMismatch: true,
    identityConsentVerified: false,
  });
  assert.equal(blocked.riskLevel, "blocked");
  assert.equal(blocked.riskScore, 100);
  assert.ok(blocked.signals.includes("multiple_failed_payment_attempts"));
  assert.ok(blocked.signals.includes("billing_country_mismatch"));
});
