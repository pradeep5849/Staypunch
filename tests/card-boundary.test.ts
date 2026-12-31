import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import type { Actor } from "../lib/security";
import { containsCardData } from "../lib/card-boundary";
import { StagingClient } from "../lib/s4/channex-staging";
import {
  postFolioLineItem,
  processVerifiedPaymentEvent,
  signWebhookPayload,
  postLineItemSchema,
} from "../lib/s2/payments-folio";

test("no-card policy blocks payment credentials, virtual cards and free-text PANs without blocking revision clocks", () => {
  for (const item of [
    { card_number: "masked" },
    { CVV2: "placeholder" },
    { payment: { cvc: "placeholder" } },
    { is_virtual: true },
    { pciCardTokenRef: "disabled" },
    { notes: "VCC" },
    { notes: "CVV: 123" },
    { message: ["4111-1111-1111-1111"] },
    { account: 4111111111111111 },
  ])
    assert.equal(containsCardData(item), true);
  assert.equal(
    containsCardData({
      externalRevisionSeq: 1798700000123456,
      externalEventId: randomUUID(),
      phone: "+12025550123",
      paymentMethodType: "card",
      guarantee: null,
    }),
    false,
  );
});
test("restricted staging client blocks card resources before fetch and refuses unexpected booking credentials", async (t) => {
  const client = new StagingClient(() => randomUUID());
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => {
    calls++;
    return Response.json({
      data: [{ attributes: { guarantee: { cvv: "private-marker" } } }],
    });
  });
  for (const path of [
    "pci/cards",
    "bookings/" + randomUUID() + "/card",
    "booking_revisions/feed?include=card",
    "booking_revisions/feed?include=%63ard",
  ])
    await assert.rejects(client.request(path), { status: 403 });
  assert.equal(calls, 0);
  await assert.rejects(client.request("booking_revisions/feed"), {
    status: 422,
    message: "Channex staging request failed",
  });
  assert.equal(calls, 1);
});
test("signed payment events and folio entries reject sensitive fields before database access", async () => {
  const db = {
    query() {
      throw Error("unexpected DB access");
    },
  } as unknown as PoolClient;
  const actor = {} as Actor;
  const secret = randomUUID(),
    paymentIntentId = randomUUID();
  const rawPayload = JSON.stringify({
    event: "payment.captured",
    additional: { security_code: "private-marker" },
  });
  await assert.rejects(
    processVerifiedPaymentEvent(
      db,
      actor,
      randomUUID(),
      {
        paymentIntentId,
        provider: "simulator",
        providerEventId: "evt-test",
        eventType: "payment.captured",
        amountMinor: 100,
        currencyCode: "INR",
        rawPayload,
        signatureHex: signWebhookPayload(rawPayload, secret),
      },
      secret,
    ),
    { message: "Card data is not accepted" },
  );
  const entry = {
    folioId: randomUUID(),
    entryType: "payment",
    direction: "credit",
    description: "Payment",
    amountMinor: 100,
    idempotencyKey: randomUUID(),
  };
  await assert.rejects(
    postFolioLineItem(db, actor, randomUUID(), {
      ...entry,
      metadata: { credentials: { cardNumber: "private-marker" } },
    }),
    { message: "Card data is not accepted" },
  );
  assert.equal(
    postLineItemSchema.safeParse({
      ...entry,
      metadata: { arbitrary: "unapproved" },
    }).success,
    false,
  );
  assert.equal(
    postLineItemSchema.safeParse({
      ...entry,
      metadata: { providerReference: "order-ref" },
    }).success,
    true,
  );
});
