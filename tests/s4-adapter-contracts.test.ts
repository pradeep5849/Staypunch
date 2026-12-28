import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import type { AdapterRouteContext } from "../lib/s4/adapter-interface";
import {
  MockOtaConnectivityAdapter,
  signMockWebhookPayload,
} from "../lib/s4/mock-adapter";
import {
  getDefaultMockOtaAdapter,
  listRegisteredAdapterCapabilities,
  registerConnectivityAdapter,
  resetConnectivityAdapterRegistry,
  resolveConnectivityAdapter,
} from "../lib/s4/adapter-registry";

function sampleContext(
  overrides?: Partial<AdapterRouteContext>,
): AdapterRouteContext {
  return {
    propertyId: randomUUID(),
    routeId: randomUUID(),
    channelId: "booking-com",
    connectivityProviderId: "mock-ota-provider",
    externalPropertyId: "EXT-PROP-100",
    environmentMode: "mock",
    currencyCode: "INR",
    timezone: "Asia/Kolkata",
    ...overrides,
  };
}

test("adapter registry covers mock, optional SU API, AxisRooms, all 6 direct OTAs, GDS/wholesaler, and future TravelPunch360 slot while rejecting production mode", () => {
  resetConnectivityAdapterRegistry();
  const caps = listRegisteredAdapterCapabilities();
  const ids = new Set(caps.map((c) => c.providerId));

  for (const required of [
    "mock-ota-provider",
    "su-api",
    "axisrooms",
    "direct-booking-com",
    "direct-agoda",
    "direct-expedia",
    "direct-airbnb",
    "direct-makemytrip",
    "direct-goibibo",
    "gds-wholesaler-direct",
    "direct-travelpunch360",
  ]) {
    assert.ok(ids.has(required), `Missing registered adapter ${required}`);
  }

  // Production mode is strictly blocked by registry (E-14).
  assert.throws(
    () =>
      resolveConnectivityAdapter(
        "mock-ota-provider",
        "booking-com",
        "production",
      ),
    /Live production OTA transmission is disabled/,
  );

  // Channel mismatch rejected cleanly.
  assert.throws(
    () => resolveConnectivityAdapter("direct-airbnb", "booking-com", "sandbox"),
    /does not support channel/,
  );
});

test("MockOtaConnectivityAdapter satisfies full provider contract (ARI idempotency, capability-gated content, fault injection, HMAC webhook verification, polling cursors, extranet snapshots)", async () => {
  const adapter = getDefaultMockOtaAdapter();
  adapter.reset();
  const ctx = sampleContext();

  // 1. Credential validation contract.
  const badCred = await adapter.validateCredentials(ctx, {});
  assert.equal(badCred.valid, false);
  assert.deepEqual(badCred.missingFields, ["hotelCode"]);
  const goodCred = await adapter.validateCredentials(ctx, {
    hotelCode: "MOCK-100",
  });
  assert.equal(goodCred.valid, true);

  // 2. Idempotent ARI push + extranet snapshot parity.
  const ariKey = `ari-${randomUUID()}`;
  const push1 = await adapter.pushAriUpdate(ctx, {
    idempotencyKey: ariKey,
    horizonStart: "2026-12-28",
    horizonEnd: "2026-12-29",
    instructions: [
      {
        stayDate: "2026-12-28",
        externalRoomId: "EXT-DLX",
        externalRateId: "EXT-BAR",
        availableUnits: 4,
        rateMinor: "850000",
        currencyCode: "INR",
        stopSell: false,
      },
    ],
  });
  const push2 = await adapter.pushAriUpdate(ctx, {
    idempotencyKey: ariKey,
    horizonStart: "2026-12-28",
    horizonEnd: "2026-12-29",
    instructions: [],
  });
  assert.equal(push1.accepted, true);
  assert.equal(push1.providerMessageId, push2.providerMessageId);

  const snap = await adapter.fetchExtranetSnapshot(
    ctx,
    "2026-12-28",
    "2026-12-29",
  );
  assert.equal(snap.records.length, 1);
  assert.equal(snap.records[0].availableUnits, 4);
  assert.equal(snap.records[0].rateMinor, "850000");

  // 3. Transient (503 retryable) and permanent (422 non-retryable) fault profiles.
  adapter.setFaultProfile(ctx.routeId, { failAriMode: "transient_503" });
  const transient = await adapter.pushAriUpdate(ctx, {
    idempotencyKey: `ari-t-${randomUUID()}`,
    horizonStart: "2026-12-28",
    horizonEnd: "2026-12-28",
    instructions: [],
  });
  assert.equal(transient.accepted, false);
  assert.equal(transient.retryable, true);
  assert.equal(transient.httpStatus, 503);

  adapter.setFaultProfile(ctx.routeId, { failAriMode: "permanent_422" });
  const permanent = await adapter.pushAriUpdate(ctx, {
    idempotencyKey: `ari-p-${randomUUID()}`,
    horizonStart: "2026-12-28",
    horizonEnd: "2026-12-28",
    instructions: [],
  });
  assert.equal(permanent.accepted, false);
  assert.equal(permanent.retryable, false);
  assert.equal(permanent.httpStatus, 422);
  adapter.setFaultProfile(ctx.routeId, { failAriMode: "none" });

  // 4. Capability-gated content sync (E-10).
  const contentOk = await adapter.pushContentUpdate(ctx, {
    idempotencyKey: `cnt-${randomUUID()}`,
    propertyName: "Malabar Grove",
    description: "Boutique resort",
    amenities: ["WiFi", "Pool"],
    photoUrls: ["https://example.invalid/photo1.jpg"],
  });
  assert.equal(contentOk.accepted, true);

  const noContentMock = new MockOtaConnectivityAdapter({
    providerId: "mock-no-content",
    capabilitiesOverride: { supportsContentSync: false },
  });
  registerConnectivityAdapter(noContentMock);
  const contentDenied = await noContentMock.pushContentUpdate(ctx, {
    idempotencyKey: `cnt-no-${randomUUID()}`,
    propertyName: "Malabar Grove",
    description: "Boutique resort",
    amenities: [],
    photoUrls: [],
  });
  assert.equal(contentDenied.accepted, false);
  assert.equal(contentDenied.errorCode, "UNSUPPORTED_CAPABILITY");
  resetConnectivityAdapterRegistry();

  // 5. HMAC-SHA256 webhook verification + tamper rejection + normalization.
  const signingSecret = `wh-sec-${randomUUID()}`;
  const rawPayload = {
    externalEventId: `evt-${randomUUID()}`,
    externalReservationId: "BKG-2026-001",
    externalRevisionSeq: 1,
    eventType: "reservation_create" as const,
    externalRoomId: "EXT-DLX",
    externalRateId: "EXT-BAR",
    checkInDate: "2026-12-29",
    checkOutDate: "2026-12-31",
    adults: 2,
    guest: {
      firstName: "Nadia",
      lastName: "Patel",
      email: "nadia@example.test",
      phone: "+919800000000",
    },
    currencyCode: "INR",
    grossAmountMinor: "1700000",
    commissionMinor: "255000",
  };
  const body = JSON.stringify(rawPayload);
  const sig = signMockWebhookPayload(body, signingSecret);
  assert.equal(adapter.verifyWebhookSignature(body, sig, signingSecret), true);
  assert.equal(
    adapter.verifyWebhookSignature(body + " ", sig, signingSecret),
    false,
  );

  const normalized = adapter.parseInboundWebhook(ctx, rawPayload);
  assert.equal(normalized.netPayoutMinor, "1445000");

  // 6. Polling cursor pagination & ACK contract.
  adapter.enqueuePollEvents(ctx.routeId, [normalized]);
  const polled1 = await adapter.pollReservations(ctx, null);
  assert.equal(polled1.events.length, 1);
  assert.equal(polled1.nextCursor, "1");
  const polled2 = await adapter.pollReservations(ctx, polled1.nextCursor);
  assert.equal(polled2.events.length, 0);

  const ack = await adapter.acknowledgeReservation(
    ctx,
    "BKG-2026-001",
    "SP-CONF-1",
  );
  assert.equal(ack.accepted, true);
});

test("SU API and all external partner boundaries fail closed with UNVERIFIED_EXTERNAL_SPEC and hardcode zero unverified external URLs", async () => {
  resetConnectivityAdapterRegistry();

  // Verify lib/s4/provider-boundaries.ts contains ZERO hardcoded external http/https endpoints!
  const boundarySource = readFileSync("lib/s4/provider-boundaries.ts", "utf8");
  assert.equal(/https?:\/\//i.test(boundarySource), false);

  const externalIds = [
    "su-api",
    "axisrooms",
    "direct-booking-com",
    "direct-agoda",
    "direct-expedia",
    "direct-airbnb",
    "direct-makemytrip",
    "direct-goibibo",
    "gds-wholesaler-direct",
    "direct-travelpunch360",
  ];

  for (const id of externalIds) {
    const adapter = resolveConnectivityAdapter(id, undefined, "sandbox");
    const caps = adapter.discoverCapabilities();
    assert.equal(
      caps.specVerified,
      false,
      `${id} must remain specVerified=false until official spec & credentials are verified`,
    );

    const ctx = sampleContext({
      connectivityProviderId: id,
      channelId: adapter.supportedChannels[0],
      environmentMode: "sandbox",
    });

    const push = await adapter.pushAriUpdate(ctx, {
      idempotencyKey: `ari-ext-${randomUUID()}`,
      horizonStart: "2026-12-28",
      horizonEnd: "2026-12-28",
      instructions: [],
    });
    assert.equal(push.accepted, false);
    assert.equal(push.retryable, false);
    assert.equal(push.httpStatus, 503);
    assert.equal(push.errorCode, "UNVERIFIED_EXTERNAL_SPEC");

    assert.equal(adapter.verifyWebhookSignature("{}", "sig", "sec"), false);
    await assert.rejects(
      adapter.pollReservations(ctx, null),
      /await|reserved/i,
    );
  }
});
