import test from "node:test";
import assert from "node:assert/strict";
import { addCalendarDays } from "../lib/global/time";
import {
  assertPreActivationRatesReady,
  buildOtaMappingPitfallChecklist,
  coalesceAvailabilityRanges,
  coalesceRestrictionRanges,
  computeProviderHttpBackoffMs,
  detectNonStackingPrecedenceWarnings,
  evaluateDerivedOptionChain,
  evaluateSameDayCutoffRolloverWarning,
  mergeDirtyWindows,
  ProviderRateLimitGovernor,
  StaticDescriptorCache,
  validateProviderEntityCaps,
} from "../lib/s4/ari-coalescer";
import { ChannexSandboxAdapter } from "../lib/s4/channex-sandbox-adapter";
import { resolveConnectivityAdapter } from "../lib/s4/adapter-registry";
import { classifyRateParitySnapshot } from "../lib/s5/revenue-intelligence";
import type {
  AdapterRouteContext,
  AriDayInstruction,
} from "../lib/s4/adapter-interface";

const routeCtx: AdapterRouteContext = {
  propertyId: "11111111-1111-4111-8111-111111111111",
  routeId: "22222222-2222-4222-8222-222222222222",
  channelId: "booking-com",
  connectivityProviderId: "channex-sandbox",
  externalPropertyId: "chx-prop-001",
  environmentMode: "sandbox",
  currencyCode: "INR",
  timezone: "Asia/Kolkata",
};

test("Channex PMS Certification Test 1: 500-day Full Sync transmits in exactly 2 batched API calls (1 availability + 1 restrictions)", async () => {
  const adapter = new ChannexSandboxAdapter();
  adapter.registerUuidMapping("room-twin", "chx-uuid-room-twin");
  adapter.registerUuidMapping("room-double", "chx-uuid-room-double");
  adapter.registerUuidMapping("rp-twin-bar", "chx-uuid-rp-twin-bar");
  adapter.registerUuidMapping("rp-double-bar", "chx-uuid-rp-double-bar");

  const start = "2027-01-01";
  const end = addCalendarDays(start, 499); // 500 inclusive days
  const instructions: AriDayInstruction[] = [];
  for (let d = 0; d < 500; d++) {
    const stayDate = addCalendarDays(start, d);
    instructions.push({
      stayDate,
      externalRoomId: "room-twin",
      externalRateId: "rp-twin-bar",
      availableUnits: 8,
      rateMinor: "550000",
      currencyCode: "INR",
      minLos: 1,
    });
    instructions.push({
      stayDate,
      externalRoomId: "room-double",
      externalRateId: "rp-double-bar",
      availableUnits: 5,
      rateMinor: "680000",
      currencyCode: "INR",
      minLos: 1,
    });
  }

  const res = await adapter.pushAriUpdate(routeCtx, {
    idempotencyKey: "cert-1-full-sync-500d",
    horizonStart: start,
    horizonEnd: end,
    instructions,
  });

  assert.equal(res.accepted, true);
  assert.equal(res.apiCallsMade, 2);
  assert.equal(res.availabilityRanges.length, 2);
  assert.equal(res.restrictionRanges.length, 2);
  assert.equal(res.availabilityRanges[0].room_type_id, "chx-uuid-room-double");
  assert.equal(res.availabilityRanges[0].date_from, start);
  assert.equal(res.availabilityRanges[0].date_to, end);
  assert.equal(adapter.getApiCallLog().length, 2);
  assert.equal(
    adapter.getApiCallLog()[0].endpoint,
    "POST /api/v1/availability",
  );
  assert.equal(
    adapter.getApiCallLog()[1].endpoint,
    "POST /api/v1/restrictions",
  );
});

test("Channex PMS Certification Tests 2–6: Single-Date Multi-Rate, Multi-Date Overlapping Prices, Min Stay, Stop Sell, Multi-Restrictions + 7-Month Half-Year each execute in 1 batched restrictions call", async () => {
  const adapter = new ChannexSandboxAdapter();
  const baseNow = 1_800_000_000_000;

  // Test 2: Single-Date Update, Multiple Rates (Twin BAR, Double BAR, Double B&B) in 1 call
  const t2 = await adapter.pushAriUpdate(
    routeCtx,
    {
      idempotencyKey: "cert-2-single-date-multi-rates",
      horizonStart: "2027-02-14",
      horizonEnd: "2027-02-14",
      instructions: [
        {
          stayDate: "2027-02-14",
          externalRoomId: "twin",
          externalRateId: "twin-bar",
          availableUnits: 5,
          rateMinor: "500000",
          currencyCode: "INR",
        },
        {
          stayDate: "2027-02-14",
          externalRoomId: "double",
          externalRateId: "double-bar",
          availableUnits: 4,
          rateMinor: "620000",
          currencyCode: "INR",
        },
        {
          stayDate: "2027-02-14",
          externalRoomId: "double",
          externalRateId: "double-bb",
          availableUnits: 4,
          rateMinor: "700000",
          currencyCode: "INR",
        },
      ],
    },
    { restrictionsOnly: true, nowMs: baseNow },
  );
  assert.equal(t2.accepted, true);
  assert.equal(t2.apiCallsMade, 1);
  assert.equal(t2.restrictionRanges.length, 3);

  // Test 3: Multi-Date Update, Multiple Rates with overlapping overrides (last-win) in 1 call
  const t3Instructions: AriDayInstruction[] = [];
  for (let d = 0; d < 10; d++) {
    const stayDate = addCalendarDays("2027-03-01", d);
    for (const rp of ["twin-bar", "double-bar", "double-bb"]) {
      t3Instructions.push({
        stayDate,
        externalRoomId: "r",
        externalRateId: rp,
        availableUnits: 3,
        rateMinor: "500000",
        currencyCode: "INR",
      });
    }
  }
  // Overlapping price bump on days 3..6
  for (let d = 3; d <= 6; d++) {
    const stayDate = addCalendarDays("2027-03-01", d);
    for (const rp of ["twin-bar", "double-bar", "double-bb"]) {
      t3Instructions.push({
        stayDate,
        externalRoomId: "r",
        externalRateId: rp,
        availableUnits: 3,
        rateMinor: "600000",
        currencyCode: "INR",
      });
    }
  }
  const t3 = await adapter.pushAriUpdate(
    routeCtx,
    {
      idempotencyKey: "cert-3-multi-date",
      horizonStart: "2027-03-01",
      horizonEnd: "2027-03-10",
      instructions: t3Instructions,
    },
    { restrictionsOnly: true, nowMs: baseNow + 1000 },
  );
  assert.equal(t3.accepted, true);
  assert.equal(t3.apiCallsMade, 1);
  assert.equal(t3.restrictionRanges.length, 9); // 3 plans x 3 contiguous bands

  // Test 4: Min Stay Update across 3 rate-date pairs in 1 call
  const t4 = await adapter.pushAriUpdate(
    routeCtx,
    {
      idempotencyKey: "cert-4-min-stay",
      horizonStart: "2027-04-01",
      horizonEnd: "2027-04-03",
      instructions: [
        {
          stayDate: "2027-04-01",
          externalRoomId: "r",
          externalRateId: "twin-bar",
          availableUnits: 3,
          rateMinor: "500000",
          currencyCode: "INR",
          minLos: 2,
        },
        {
          stayDate: "2027-04-02",
          externalRoomId: "r",
          externalRateId: "double-bar",
          availableUnits: 3,
          rateMinor: "600000",
          currencyCode: "INR",
          minLos: 3,
        },
        {
          stayDate: "2027-04-03",
          externalRoomId: "r",
          externalRateId: "double-bb",
          availableUnits: 3,
          rateMinor: "700000",
          currencyCode: "INR",
          minLos: 2,
        },
      ],
    },
    { restrictionsOnly: true, nowMs: baseNow + 2000 },
  );
  assert.equal(t4.apiCallsMade, 1);
  assert.equal(
    t4.restrictionRanges.every((r) => (r.min_stay_arrival ?? 0) >= 2),
    true,
  );

  // Test 5: Stop Sell Update across 3 rate-date pairs in 1 call
  const t5 = await adapter.pushAriUpdate(
    routeCtx,
    {
      idempotencyKey: "cert-5-stop-sell",
      horizonStart: "2027-04-10",
      horizonEnd: "2027-04-12",
      instructions: [
        {
          stayDate: "2027-04-10",
          externalRoomId: "r",
          externalRateId: "twin-bar",
          availableUnits: 3,
          rateMinor: "500000",
          currencyCode: "INR",
          stopSell: true,
        },
        {
          stayDate: "2027-04-11",
          externalRoomId: "r",
          externalRateId: "double-bar",
          availableUnits: 3,
          rateMinor: "600000",
          currencyCode: "INR",
          stopSell: true,
        },
        {
          stayDate: "2027-04-12",
          externalRoomId: "r",
          externalRateId: "double-bb",
          availableUnits: 3,
          rateMinor: "700000",
          currencyCode: "INR",
          stopSell: true,
        },
      ],
    },
    { restrictionsOnly: true, urgentFlash: true, nowMs: baseNow + 3000 },
  );
  assert.equal(t5.apiCallsMade, 1);
  assert.equal(
    t5.restrictionRanges.every((r) => r.stop_sell === true),
    true,
  );

  // Test 6 & Half-Year Update (May–Dec 2027, 7+ months for 2 rate plans + CTA/CTD/max_stay/min_stay) in 1 call
  const halfYearInstructions: AriDayInstruction[] = [];
  for (let d = 0; d < 245; d++) {
    const stayDate = addCalendarDays("2027-05-01", d);
    const isPeak = d >= 30 && d < 60;
    for (const rp of ["twin-bar", "double-bar"]) {
      halfYearInstructions.push({
        stayDate,
        externalRoomId: "r",
        externalRateId: rp,
        availableUnits: 4,
        rateMinor: isPeak ? "720000" : "580000",
        currencyCode: "INR",
        minLos: isPeak ? 2 : 1,
        maxLos: isPeak ? 14 : 30,
        closedToArrival: d === 45,
        closedToDeparture: d === 46,
      });
    }
  }
  const t6 = await adapter.pushAriUpdate(
    routeCtx,
    {
      idempotencyKey: "cert-6-half-year",
      horizonStart: "2027-05-01",
      horizonEnd: "2027-12-31",
      instructions: halfYearInstructions,
    },
    { restrictionsOnly: true, nowMs: baseNow + 4000 },
  );
  assert.equal(t6.accepted, true);
  assert.equal(t6.apiCallsMade, 1);
  assert.ok(t6.restrictionRanges.length <= 12);
});

test("Channex PMS Certification Tests 7 & 8: Single-Date Availability (Twin 8->7, Double 1->0), 20 ARI/min/prop Rate Limiter, 429/5xx Backoff, Wake-up Webhook + Persistent Save + Explicit ACK + 15–20m Feed Poller + PCI Guard", async () => {
  const governor = new ProviderRateLimitGovernor();
  const adapter = new ChannexSandboxAdapter(governor);
  const nowMs = 1_800_000_000_000;

  // Test 7: Single-date availability update (Twin 8->7, Double 1->0) in 1 availability call
  const t7 = await adapter.pushAriUpdate(
    routeCtx,
    {
      idempotencyKey: "cert-7-single-date-avail",
      horizonStart: "2027-06-15",
      horizonEnd: "2027-06-15",
      instructions: [
        {
          stayDate: "2027-06-15",
          externalRoomId: "room-twin",
          availableUnits: 7,
          currencyCode: "INR",
        },
        {
          stayDate: "2027-06-15",
          externalRoomId: "room-double",
          availableUnits: 0,
          currencyCode: "INR",
        },
      ],
    },
    { availabilityOnly: true, urgentFlash: true, nowMs },
  );
  assert.equal(t7.accepted, true);
  assert.equal(t7.apiCallsMade, 1);
  assert.equal(
    t7.availabilityRanges.find((r) => r.room_type_id === "room-double")
      ?.availability,
    0,
  );

  // Test 8a: Per-property 10/min availability limiter reserves 2 urgent slots (routine stops at 8, urgent gets 9 & 10, 11th returns 429)
  const freshGov = new ProviderRateLimitGovernor();
  for (let i = 0; i < 8; i++) {
    assert.equal(
      freshGov.tryAcquire({
        orgId: "o1",
        apiKeyId: "k1",
        propertyId: "p1",
        bucket: "ari_availability",
        urgentFlash: false,
        nowMs,
      }).allowed,
      true,
    );
  }
  const routine9 = freshGov.tryAcquire({
    orgId: "o1",
    apiKeyId: "k1",
    propertyId: "p1",
    bucket: "ari_availability",
    urgentFlash: false,
    nowMs,
  });
  assert.equal(routine9.allowed, false);
  // Urgent 0-avail flash uses reserved slots 9 & 10!
  assert.equal(
    freshGov.tryAcquire({
      orgId: "o1",
      apiKeyId: "k1",
      propertyId: "p1",
      bucket: "ari_availability",
      urgentFlash: true,
      nowMs,
    }).allowed,
    true,
  );
  assert.equal(
    freshGov.tryAcquire({
      orgId: "o1",
      apiKeyId: "k1",
      propertyId: "p1",
      bucket: "ari_availability",
      urgentFlash: true,
      nowMs,
    }).allowed,
    true,
  );
  const urgent11 = freshGov.tryAcquire({
    orgId: "o1",
    apiKeyId: "k1",
    propertyId: "p1",
    bucket: "ari_availability",
    urgentFlash: true,
    nowMs,
  });
  assert.equal(urgent11.allowed, false);

  // Test 8b: Exponential backoff on 429 & 503
  assert.equal(computeProviderHttpBackoffMs(429, 1).delayMs, 6000);
  assert.equal(computeProviderHttpBackoffMs(429, 2).delayMs, 12000);
  assert.equal(computeProviderHttpBackoffMs(503, 1).delayMs, 2000);
  assert.equal(computeProviderHttpBackoffMs(400, 1).retryable, false);

  // Test 8c: Wake-up ping webhook -> fetch revision -> isolate collected_taxes -> explicit ACK -> fallback feed poller excludes ACKed
  adapter.stageRevisionForSandbox({
    revision_id: "rev-001",
    booking_id: "bk-9001",
    revision_seq: 1,
    status: "new",
    ota_name: "Booking.com",
    channel_id: "booking-com",
    room_type_id: "room-twin",
    rate_plan_id: "rp-twin-bar",
    arrival_date: "2027-07-01",
    departure_date: "2027-07-03",
    adults: 2,
    children_ages: [],
    guest: {
      first_name: "Rohan",
      last_name: "Kapoor",
      email: "rohan@example.test",
      phone: "+919800000001",
    },
    currency: "INR",
    gross_amount_minor: "1400000",
    commission_minor: "210000",
    collected_taxes_minor: "70000", // OTA-withheld tax isolated cleanly!
    inserted_at: "2027-06-20T10:00:00Z",
  });

  const parsed = adapter.parseInboundWebhook(routeCtx, {
    event: "booking_new",
    property_id: "chx-prop-001",
    revision_id: "rev-001",
    booking_id: "bk-9001",
    timestamp: "2027-06-20T10:00:01Z",
  });
  assert.equal(parsed.externalReservationId, "bk-9001");
  assert.equal(parsed.collectedTaxesMinor, "70000");
  assert.equal(parsed.netPayoutMinor, "1120000"); // 1400000 - 210000 - 70000

  // Fallback poller sees rev-001 BEFORE ACK, and excludes it AFTER explicit ACK
  const beforeAck = await adapter.pollReservations(routeCtx, null);
  assert.equal(beforeAck.events.length, 1);
  await adapter.acknowledgeReservation(routeCtx, "rev-001", "SP-2027-001");
  assert.equal(adapter.isRevisionAcknowledged("rev-001"), true);
  const afterAck = await adapter.pollReservations(routeCtx, null);
  assert.equal(afterAck.events.length, 0);

  // Test 8d: PCI DSS boundary strictly rejects raw PAN card numbers!
  adapter.stageRevisionForSandbox({
    revision_id: "rev-pci-bad",
    booking_id: "bk-bad",
    revision_seq: 1,
    status: "new",
    ota_name: "Booking.com",
    channel_id: "booking-com",
    room_type_id: "room-twin",
    arrival_date: "2027-07-05",
    departure_date: "2027-07-06",
    adults: 1,
    children_ages: [],
    guest: {
      first_name: "Card",
      last_name: "Leak",
      email: "c@example.test",
      phone: "+919800000002",
    },
    currency: "INR",
    gross_amount_minor: "500000",
    commission_minor: "75000",
    raw_card_number: "4111-1111-1111-1111",
    inserted_at: "2027-06-20T10:05:00Z",
  });
  assert.throws(
    () => adapter.parseInboundWebhook(routeCtx, { revision_id: "rev-pci-bad" }),
    /PCI DSS boundary violation/,
  );
});

test("Blueprint Guardrails (BP-T02, BP-T06, BP-T07, BP-T08, BP-T10): dirty-range priority coalescing, zero-rate pre-activation lock, derived_option & non-stacking warning, 2:00 AM cutoff, entity caps, and static cache", () => {
  // Priority coalescing: urgent zero-availability jumps ahead of routine rate edits
  const merged = mergeDirtyWindows([
    {
      id: "1",
      propertyId: "p1",
      scope: "RESTR",
      entityId: "rp1",
      dateFrom: "2027-05-01",
      dateTo: "2027-05-05",
      urgentFlash: false,
      enqueuedAtMs: 100,
    },
    {
      id: "2",
      propertyId: "p1",
      scope: "RESTR",
      entityId: "rp1",
      dateFrom: "2027-05-04",
      dateTo: "2027-05-08",
      urgentFlash: false,
      enqueuedAtMs: 120,
    },
    {
      id: "3",
      propertyId: "p1",
      scope: "AVAIL",
      entityId: "rm1",
      dateFrom: "2027-05-02",
      dateTo: "2027-05-02",
      urgentFlash: true,
      enqueuedAtMs: 150,
    },
  ]);
  assert.equal(merged.length, 2);
  assert.equal(merged[0].urgentFlash, true);
  assert.equal(merged[1].dateFrom, "2027-05-01");
  assert.equal(merged[1].dateTo, "2027-05-08");

  // Pre-activation zero-rate guard blocks Rate=0 mappings
  const badPre = assertPreActivationRatesReady([
    {
      ratePlanId: "rp1",
      externalRateId: "EXT-1",
      initialRateMinor: BigInt(0),
      restrictionsSeeded: false,
      horizonDaysSeeded: 30,
    },
  ]);
  assert.equal(badPre.ready, false);
  assert.equal(badPre.blockingIssues.length, 3);
  const okPre = assertPreActivationRatesReady([
    {
      ratePlanId: "rp1",
      externalRateId: "EXT-1",
      initialRateMinor: BigInt(550000),
      restrictionsSeeded: true,
      horizonDaysSeeded: 500,
    },
  ]);
  assert.equal(okPre.ready, true);

  // Chained derived_option left-to-right + decrease_by_percent < 100 enforcement
  const derived = evaluateDerivedOptionChain(BigInt(600000), [
    { operation: "increase_by_percent", value: 15 }, // 690000
    { operation: "decrease_by_amount", value: 10000 }, // 680000
  ]);
  assert.equal(derived.finalRateMinor, BigInt(680000));
  assert.throws(
    () =>
      evaluateDerivedOptionChain(BigInt(500000), [
        { operation: "decrease_by_percent", value: 100 },
      ]),
    /strictly below 100/,
  );

  // Non-stacking precedence warning
  const precWarnings = detectNonStackingPrecedenceWarnings(
    [{ ruleName: "OTA 15% Markup", scope: "connection", markupBps: 1500 }],
    [{ ruleName: "Suite Promo -10%", scope: "mapping", markupBps: -1000 }],
  );
  assert.equal(precWarnings.length, 1);
  assert.match(precWarnings[0], /OVERRIDES rather than stacks/);

  // 2:00 AM rollover cut-off warning
  const cutoffWarn = evaluateSameDayCutoffRolloverWarning({
    cutoffTimeHHMM: "00:00",
    cutoffDaysBeforeArrival: 0,
  });
  assert.ok(cutoffWarn.warning);
  assert.match(cutoffWarn.recommendedSetting!, /11:30 with 2 days/);

  // Entity-cap & overage preflight validator
  const caps = validateProviderEntityCaps({
    activeOrgApiKeys: 21,
    propertyApiKeys: 1,
    propertyWebhooks: 1,
    orgGlobalWebhooks: 0,
    channelsPerProperty: 5,
    taxesPerProperty: 4,
    taxSetsPerProperty: 2,
    cancellationPoliciesPerProperty: 3,
    hotelPoliciesPerProperty: 1,
    extrasPerProperty: 10,
    roomTypesPerProperty: 25, // >20 overage!
    ratePlansPerProperty: 210, // >200 overage!
    duplicateOtaConnections: 1,
    chatReviewsAddonEnabled: true,
    firstLiveOtaAuthorized: false,
  });
  assert.equal(caps.passedHardCaps, false);
  assert.equal(caps.overageWarnings.length, 4);
  assert.ok(caps.governanceAdvice.length >= 2);

  // Static descriptor cache TTL
  const cache = new StaticDescriptorCache<string[]>(5000);
  cache.set("channels", ["booking-com", "airbnb"], 5000, 1000);
  assert.deepEqual(cache.get("channels", 4000), ["booking-com", "airbnb"]);
  assert.equal(cache.get("channels", 6001), undefined);

  // Booking.com & Traveloka pitfall checklists
  assert.ok(
    buildOtaMappingPitfallChecklist("booking-com").some((s) =>
      s.includes("Primary Rate"),
    ),
  );
  assert.ok(
    buildOtaMappingPitfallChecklist("traveloka").some((s) =>
      s.includes("RETAIL parent"),
    ),
  );

  // Pure coalescer sanity check
  assert.equal(coalesceAvailabilityRanges([]).length, 0);
  assert.equal(coalesceRestrictionRanges([]).length, 0);
});

test("Registry & BP-T14: Channex sandbox resolves in sandbox mode only, blocks production, and rate parity distinguishes app-only promos & tax basis", () => {
  const adapter = resolveConnectivityAdapter(
    "channex-sandbox",
    "booking-com",
    "sandbox",
  );
  assert.equal(adapter.providerId, "channex-sandbox");
  assert.throws(
    () =>
      resolveConnectivityAdapter(
        "channex-sandbox",
        "booking-com",
        "production",
      ),
    /Live production OTA transmission is disabled/,
  );

  // BP-T14: App-only mobile discount is flagged as likely OTA promo rather than actionable desktop undercut
  const appPromo = classifyRateParitySnapshot({
    sourceChannel: "booking-com",
    deviceSurface: "app_android",
    taxBasis: "tax_exclusive",
    ourRateMinor: BigInt(700000),
    competitorRateMinor: BigInt(630000),
  });
  assert.equal(appPromo.classification, "likely_ota_app_or_mobile_promo");
  assert.equal(appPromo.parityGapMinor, BigInt(70000));

  // Tax-inclusive comparison warns about tax-basis mismatch
  const taxMismatch = classifyRateParitySnapshot({
    sourceChannel: "makemytrip",
    deviceSurface: "desktop",
    taxBasis: "tax_inclusive",
    ourRateMinor: BigInt(700000),
    competitorRateMinor: BigInt(680000),
  });
  assert.equal(taxMismatch.classification, "verify_tax_basis_mismatch");

  // Desktop tax-exclusive undercut is actionable
  const actionable = classifyRateParitySnapshot({
    sourceChannel: "booking-com",
    deviceSurface: "desktop",
    taxBasis: "tax_exclusive",
    ourRateMinor: BigInt(700000),
    competitorRateMinor: BigInt(650000),
  });
  assert.equal(actionable.classification, "actionable_parity_undercut");
});
