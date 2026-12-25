import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import {
  computeFolioBalanceSummary,
  formatSettlementDisclosure,
  resolvePaymentAdapter,
  signWebhookPayload,
  verifyWebhookSignature,
} from "../lib/s2/payments-folio";

test("webhook HMAC-SHA256 verification accepts valid signatures and rejects tampered or malformed signatures", () => {
  const signingKey = randomBytes(32).toString("hex");
  const payload = JSON.stringify({
    event: "payment.captured",
    amountMinor: "25000",
  });
  const sig = signWebhookPayload(payload, signingKey);

  assert.equal(verifyWebhookSignature(payload, sig, signingKey), true);
  assert.equal(
    verifyWebhookSignature(payload + " ", sig, signingKey),
    false,
    "Tampered payload must fail",
  );
  assert.equal(
    verifyWebhookSignature(
      payload,
      sig.replace(/^./, sig[0] === "a" ? "b" : "a"),
      signingKey,
    ),
    false,
    "Altered signature must fail",
  );
  assert.equal(verifyWebhookSignature(payload, "not-hex", signingKey), false);
});

test("provider-agnostic PSP adapter blocks disabled provider and blocks simulator in production by default (D-012)", () => {
  const disabled = resolvePaymentAdapter("disabled");
  assert.throws(
    () =>
      disabled.createIntent({
        propertyId: "p1",
        reservationId: "r1",
        amountMinor: BigInt(10000),
        currencyCode: "USD",
        paymentMethodType: "card",
        idempotencyKey: "k1",
      }),
    /disabled until separate provider approval/,
  );

  assert.throws(
    () => resolvePaymentAdapter("simulator", { NODE_ENV: "production" }),
    /disabled in production/,
  );

  const sim = resolvePaymentAdapter("simulator", { NODE_ENV: "test" });
  const intent = sim.createIntent({
    propertyId: "p1",
    reservationId: "r1",
    amountMinor: BigInt(10000),
    currencyCode: "JPY",
    paymentMethodType: "card",
    idempotencyKey: "k1",
  });
  assert.match(intent.providerIntentId, /^sim_pi_/);
});

test("folio balance summary and multi-currency settlement disclosure preserve exact integer minor-unit precision", () => {
  // KWD 3-decimal: 100.000 room + 5.000 tax - 10.000 discount - 95.000 payment + 20.000 refund = 20.000 balance
  const summary = computeFolioBalanceSummary([
    {
      entryType: "room_charge",
      direction: "debit",
      amountMinor: BigInt(100000),
    },
    { entryType: "tax", direction: "debit", amountMinor: BigInt(5000) },
    { entryType: "discount", direction: "credit", amountMinor: BigInt(10000) },
    { entryType: "payment", direction: "credit", amountMinor: BigInt(95000) },
    { entryType: "refund", direction: "debit", amountMinor: BigInt(20000) },
  ]);
  assert.equal(summary.totalChargesMinor, BigInt(100000));
  assert.equal(summary.totalTaxesMinor, BigInt(5000));
  assert.equal(summary.totalPaymentsMinor, BigInt(95000));
  assert.equal(summary.totalRefundsMinor, BigInt(20000));
  assert.equal(summary.balanceMinor, BigInt(20000));

  const cross = formatSettlementDisclosure({
    settlementCurrencyCode: "JPY",
    settlementAmountMinor: BigInt(30000),
    displayCurrencyCode: "USD",
    displayAmountMinor: BigInt(20000),
    fxRateSnapshot: "0.006667",
  });
  assert.equal(cross.isCrossCurrency, true);
  assert.match(
    cross.disclosureText,
    /Authoritative charge and settlement occur in JPY/,
  );
});
