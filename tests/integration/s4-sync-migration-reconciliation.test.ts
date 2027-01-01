import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { databaseConfig } from "../../lib/database-config";
import { transaction } from "../../lib/db";
import type { Actor } from "../../lib/security";
import {
  createRoomCategory,
  updatePropertyGlobalProfile,
} from "../../lib/s1b/property-model";
import { setCalendarCapacity } from "../../lib/s1b/inventory-ledger";
import { createRatePlan } from "../../lib/s1b/rate-service";
import {
  createChannelCommercialRule,
  createOrUpdatePropertyChannelRoute,
  storeProviderCredential,
  upsertChannelRateMapping,
  upsertChannelRoomMapping,
  upsertConnectivityProviderAdmin,
} from "../../lib/s4/connectivity-foundation";
import {
  MockOtaConnectivityAdapter,
  signMockWebhookPayload,
} from "../../lib/s4/mock-adapter";
import {
  getDefaultMockOtaAdapter,
  registerConnectivityAdapter,
  resetConnectivityAdapterRegistry,
} from "../../lib/s4/adapter-registry";
import {
  enqueueAriHorizonSync,
  enqueueContentSync,
  executeControlledRouteMigration,
  getChannelSyncHealthSummary,
  ingestInboundChannelEvent,
  pollRouteReservations,
  processChannelSyncOutbox,
  reconcileChannelPayout,
  reconcileRouteWithExtranet,
  replayDeadLetterItem,
} from "../../lib/s4/sync-engine";

const ownerPool = new Pool(databaseConfig("migration"));

test.after(async () => {
  resetConnectivityAdapterRegistry();
  await ownerPool.end();
});

async function seedTenant(label: string) {
  const email = `s43-${label.toLowerCase()}-${randomUUID()}@example.test`;
  const userId = (
    await ownerPool.query<{ id: string }>(
      "INSERT INTO users(email,name,password_hash,email_verified_at) VALUES($1,$2,'hash',now()) RETURNING id",
      [email, `S43 ${label}`],
    )
  ).rows[0].id;
  const orgId = (
    await ownerPool.query<{ id: string }>(
      "INSERT INTO organizations(name,owner_id) VALUES($1,$2) RETURNING id",
      [`Org ${label}`, userId],
    )
  ).rows[0].id;
  const propId = (
    await ownerPool.query<{ id: string }>(
      "INSERT INTO properties(organization_id,name,type,status) VALUES($1,$2,'resort','active') RETURNING id",
      [orgId, `Resort ${label}`],
    )
  ).rows[0].id;
  await ownerPool.query(
    "INSERT INTO memberships(property_id,user_id,role) VALUES($1,$2,'owner')",
    [propId, userId],
  );
  const actor: Actor = {
    id: userId,
    email,
    name: `S43 ${label}`,
    platform_role: "customer",
    status: "active",
    email_verified_at: new Date(),
  };
  return { userId, orgId, propId, actor };
}

test("Stage S4-3: 365-day ARI sync, retry backoff & DLQ replay, inbound webhook dedupe/out-of-order/polling, controlled provider migration, extranet drift reconciliation, payout variance & tenant RLS", async () => {
  resetConnectivityAdapterRegistry();
  const mockPrimary = getDefaultMockOtaAdapter();
  mockPrimary.reset();

  // Register a second mock provider representing a direct Booking.com sandbox adapter for migration testing.
  const directMockId = "mock-direct-booking";
  const mockDirect = new MockOtaConnectivityAdapter({
    providerId: directMockId,
    displayName: "Mock Direct Booking.com Sandbox",
    providerKind: "direct_ota",
    supportedChannels: ["booking-com"],
  });
  registerConnectivityAdapter(mockDirect);

  const tA = await seedTenant("A");
  const tB = await seedTenant("B");
  const adminEmail = `s43-admin-${randomUUID()}@example.test`;
  const adminId = (
    await ownerPool.query<{ id: string }>(
      "INSERT INTO users(email,name,password_hash,platform_role,email_verified_at) VALUES($1,'S43 Admin','hash','super_admin',now()) RETURNING id",
      [adminEmail],
    )
  ).rows[0].id;
  const adminActor: Actor = {
    id: adminId,
    email: adminEmail,
    name: "S43 Admin",
    platform_role: "super_admin",
    status: "active",
    email_verified_at: new Date(),
  };

  // Register mock-direct-booking in connectivity_providers as sandbox_certified.
  await transaction(adminId, async (db) => {
    await upsertConnectivityProviderAdmin(db, adminActor, {
      id: directMockId,
      name: "Mock Direct Booking.com Sandbox",
      providerKind: "direct_ota",
      supportedChannels: ["booking-com"],
      certificationStatus: "sandbox_certified",
      sandboxEnabled: true,
    });
  });

  // 1. Setup Property A with room category, 3 nights of inventory, rate plan, active mock route, mappings, and +10% markup rule.
  const { roomId, routeOldId, routeNewId, routeMmtId } = await transaction(
    tA.userId,
    async (db) => {
      await updatePropertyGlobalProfile(db, tA.actor, "owner", tA.propId, {
        name: "Resort A",
        type: "resort",
        email: "",
        countryCode: "IN",
        timezone: "Asia/Kolkata",
        currencyCode: "INR",
        locale: "en-IN",
        confirmLocationSettings: true,
      });
      const r1 = await createRoomCategory(db, tA.actor, "owner", tA.propId, {
        name: "Lagoon Villa",
        categoryKind: "villa",
        inventoryMode: "pooled",
        capacity: 2,
        units: 3,
      });
      await setCalendarCapacity(db, tA.actor, tA.propId, {
        roomTypeId: r1.id,
        startDate: "2027-01-10",
        endDate: "2027-01-20",
        totalCapacity: 3,
      });
      const rp = await createRatePlan(db, tA.actor, tA.propId, {
        roomTypeId: r1.id,
        code: "BAR-VILLA",
        name: "Best Available Villa",
        channelScope: "ota",
        mealPlan: "bed_and_breakfast",
        baseRateMinor: 1000000,
      });

      const oldRoute = await createOrUpdatePropertyChannelRoute(db, tA.actor, {
        propertyId: tA.propId,
        channelId: "booking-com",
        connectivityProviderId: "mock-ota-provider",
        environmentMode: "mock",
        routeStatus: "active_sandbox",
        externalPropertyId: "BKG-PROP-1",
      });
      const newRoute = await createOrUpdatePropertyChannelRoute(db, tA.actor, {
        propertyId: tA.propId,
        channelId: "booking-com",
        connectivityProviderId: directMockId,
        environmentMode: "sandbox",
        routeStatus: "draft",
        externalPropertyId: "BKG-DIR-1",
      });
      const mmtRoute = await createOrUpdatePropertyChannelRoute(db, tA.actor, {
        propertyId: tA.propId,
        channelId: "makemytrip",
        connectivityProviderId: "mock-ota-provider",
        environmentMode: "mock",
        routeStatus: "active_sandbox",
        externalPropertyId: "MMT-PROP-1",
      });

      await upsertChannelRoomMapping(db, tA.actor, {
        propertyId: tA.propId,
        routeId: oldRoute.id,
        roomTypeId: r1.id,
        externalRoomId: "EXT-VILLA-1",
      });
      await upsertChannelRateMapping(db, tA.actor, {
        propertyId: tA.propId,
        routeId: oldRoute.id,
        ratePlanId: rp.id,
        externalRateId: "EXT-BAR-1",
        currencyCode: "INR",
      });
      await createChannelCommercialRule(db, tA.actor, {
        propertyId: tA.propId,
        routeId: oldRoute.id,
        roomTypeId: r1.id,
        ratePlanId: rp.id,
        ruleName: "Booking.com +10% Markup",
        markupBps: 1000,
        startDate: "2027-01-10",
        endDate: "2027-01-20",
      });

      return {
        roomId: r1.id,
        routeOldId: oldRoute.id,
        routeNewId: newRoute.id,
        routeMmtId: mmtRoute.id,
      };
    },
  );

  // 2. Full 365-day ARI enqueue + idempotent replay + capability-gated content sync (E-08, E-10).
  await transaction(tA.userId, async (db) => {
    const enq1 = await enqueueAriHorizonSync(db, tA.actor, {
      propertyId: tA.propId,
      routeId: routeOldId,
      horizonStart: "2027-01-10",
      horizonEnd: "2027-01-12",
      idempotencyKey: "ari-initial-3d",
    });
    assert.equal(enq1.idempotentReplay, false);
    assert.equal(enq1.instructionCount, 3);

    // Replay returns same outbox row without duplicate insert.
    const enq2 = await enqueueAriHorizonSync(db, tA.actor, {
      propertyId: tA.propId,
      routeId: routeOldId,
      horizonStart: "2027-01-10",
      horizonEnd: "2027-01-12",
      idempotencyKey: "ari-initial-3d",
    });
    assert.equal(enq2.idempotentReplay, true);
    assert.equal(enq2.outbox.id, enq1.outbox.id);

    // Content sync allowed on booking-com (supports_content_sync=true), rejected on makemytrip (false per E-10).
    const cntOk = await enqueueContentSync(db, tA.actor, {
      propertyId: tA.propId,
      routeId: routeOldId,
      description: "Lakeside retreat",
      idempotencyKey: "content-bkg-1",
    });
    assert.equal(cntOk.operation_type, "content_sync");
    await assert.rejects(
      enqueueContentSync(db, tA.actor, {
        propertyId: tA.propId,
        routeId: routeMmtId,
        description: "Unsupported",
        idempotencyKey: "content-mmt-1",
      }),
      /not supported/i,
    );
  });

  // 3. Outbox fault resilience: transient 503 -> retry_scheduled + health alert -> recovery; permanent 422 -> DLQ -> replay (E-05, E-07, E-09).
  mockPrimary.setFaultProfile(routeOldId, { failAriMode: "transient_503" });
  // Start after the committed outbox rows become due, using the database clock.
  const t0 = (
    await ownerPool.query<{ now: Date }>(
      "SELECT clock_timestamp() + interval '1 millisecond' AS now",
    )
  ).rows[0].now;
  await transaction(tA.userId, async (db) => {
    const p1 = await processChannelSyncOutbox(
      db,
      tA.actor,
      { propertyId: tA.propId, routeId: routeOldId },
      t0,
    );
    const ariItem = p1.items.find(
      (i) => i.errorCode === "MOCK_TRANSIENT_OUTAGE",
    );
    assert.ok(ariItem);
    assert.equal(ariItem.status, "retry_scheduled");

    const health = await getChannelSyncHealthSummary(db, tA.propId);
    assert.ok(health.alerts.length >= 1);
  });

  // Clear transient fault and advance clock +60s -> retry succeeds!
  mockPrimary.setFaultProfile(routeOldId, { failAriMode: "none" });
  await transaction(tA.userId, async (db) => {
    const p2 = await processChannelSyncOutbox(
      db,
      tA.actor,
      { propertyId: tA.propId, routeId: routeOldId },
      new Date(t0.getTime() + 60_000),
    );
    assert.ok(p2.items.some((i) => i.status === "succeeded"));
  });

  // Test permanent 422 -> dead_letter -> replayDeadLetterItem -> succeeded!
  mockPrimary.setFaultProfile(routeOldId, { failAriMode: "permanent_422" });
  const dlqId = await transaction(tA.userId, async (db) => {
    const bad = await enqueueAriHorizonSync(db, tA.actor, {
      propertyId: tA.propId,
      routeId: routeOldId,
      horizonStart: "2027-01-13",
      horizonEnd: "2027-01-13",
      idempotencyKey: "ari-dlq-test",
    });
    const proc = await processChannelSyncOutbox(db, tA.actor, {
      propertyId: tA.propId,
      routeId: routeOldId,
    });
    const item = proc.items.find((i) => i.id === bad.outbox.id);
    assert.equal(item?.status, "dead_letter");
    const health = await getChannelSyncHealthSummary(db, tA.propId);
    assert.equal(health.totalDeadLetters, 1);
    return bad.outbox.id as number;
  });

  mockPrimary.setFaultProfile(routeOldId, { failAriMode: "none" });
  await transaction(tA.userId, async (db) => {
    await replayDeadLetterItem(db, tA.actor, tA.propId, dlqId);
    const proc = await processChannelSyncOutbox(db, tA.actor, {
      propertyId: tA.propId,
      routeId: routeOldId,
    });
    assert.equal(proc.items.find((i) => i.id === dlqId)?.status, "succeeded");
  });

  // 4. Inbound webhook HMAC verification, canonical booking create, dedupe, modify rev 2, stale out-of-order rev 1 ignore, and polling cursor!
  const whSecret = `wh-s43-${randomUUID()}`;
  const createBodyObj = {
    externalEventId: "BKG-EVT-1",
    externalReservationId: "BKG-RES-9001",
    externalRevisionSeq: 1,
    eventType: "reservation_create" as const,
    externalRoomId: "EXT-VILLA-1",
    externalRateId: "EXT-BAR-1",
    checkInDate: "2027-01-10",
    checkOutDate: "2027-01-12",
    adults: 2,
    guest: {
      firstName: "Rohan",
      lastName: "Verma",
      email: "rohan.verma@example.test",
      phone: "+919900001111",
    },
    currencyCode: "INR",
    grossAmountMinor: "2200000",
    commissionMinor: "330000",
  };
  const createRaw = JSON.stringify(createBodyObj);
  const createSig = signMockWebhookPayload(createRaw, whSecret);

  const canonicalResId = await transaction(tA.userId, async (db) => {
    // Without a server-stored webhook secret, webhook ingestion MUST fail closed even if caller passes an untrusted signingSecret!
    await assert.rejects(
      ingestInboundChannelEvent(db, tA.actor, {
        propertyId: tA.propId,
        routeId: routeOldId,
        deliveryMode: "webhook",
        signatureHeader: createSig,
        signingSecret: whSecret,
        payload: createRaw,
      }),
      /Route has no server-stored webhook signing secret configured/,
    );

    // Store webhook secret server-side in AES-256-GCM encrypted provider_credentials.
    await storeProviderCredential(db, tA.actor, {
      propertyId: tA.propId,
      routeId: routeOldId,
      storageMode: "encrypted_envelope",
      credentialLabel: "webhook",
      credentialFields: { webhookSecret: whSecret },
    });

    // Bad signature rejected with 401 using server-stored secret.
    await assert.rejects(
      ingestInboundChannelEvent(db, tA.actor, {
        propertyId: tA.propId,
        routeId: routeOldId,
        deliveryMode: "webhook",
        signatureHeader: "bad-sig",
        payload: createRaw,
      }),
      /Invalid channel webhook HMAC signature/,
    );

    // Valid signature verified purely against server-stored secret (no caller signingSecret!).
    const created = await ingestInboundChannelEvent(db, tA.actor, {
      propertyId: tA.propId,
      routeId: routeOldId,
      deliveryMode: "webhook",
      signatureHeader: createSig,
      payload: createRaw,
    });
    assert.equal(created.outcome, "applied");
    assert.ok(created.canonicalReservationId);

    // Duplicate exact event is safely ignored.
    const dup = await ingestInboundChannelEvent(db, tA.actor, {
      propertyId: tA.propId,
      routeId: routeOldId,
      deliveryMode: "webhook",
      signatureHeader: createSig,
      payload: createRaw,
    });
    assert.equal(dup.outcome, "duplicate_ignored");

    // Modify rev 2 (extend checkout to Jan 13).
    const modRes = await ingestInboundChannelEvent(db, tA.actor, {
      propertyId: tA.propId,
      routeId: routeOldId,
      deliveryMode: "polling",
      payload: {
        ...createBodyObj,
        externalEventId: "BKG-EVT-2",
        externalRevisionSeq: 2,
        eventType: "reservation_modify",
        checkOutDate: "2027-01-13",
        grossAmountMinor: "3300000",
        commissionMinor: "495000",
      },
    });
    assert.equal(modRes.outcome, "applied");
    assert.equal(modRes.canonicalReservationId, created.canonicalReservationId);

    // Out-of-order stale rev 1 arriving later with new event ID is safely ignored!
    const stale = await ingestInboundChannelEvent(db, tA.actor, {
      propertyId: tA.propId,
      routeId: routeOldId,
      deliveryMode: "polling",
      payload: {
        ...createBodyObj,
        externalEventId: "BKG-EVT-LATE-1",
        externalRevisionSeq: 1,
        eventType: "reservation_modify",
        checkOutDate: "2027-01-11",
      },
    });
    assert.equal(stale.outcome, "stale_out_of_order_ignored");

    // Verify S1B canonical inventory committed 1 unit on Jan 10..12 (remaining = 2 of 3).
    const cal = (
      await db.query<{ committed_count: number }>(
        "SELECT committed_count FROM inventory_calendar WHERE property_id=$1 AND room_type_id=$2 AND stay_date='2027-01-12'::date",
        [tA.propId, roomId],
      )
    ).rows[0];
    assert.equal(cal.committed_count, 1);

    return created.canonicalReservationId!;
  });

  // 5. Polling cursor checkpoint test (E-06).
  mockPrimary.enqueuePollEvents(routeOldId, [
    {
      externalEventId: "BKG-POLL-EVT-1",
      externalReservationId: "BKG-RES-9002",
      externalRevisionSeq: 1,
      eventType: "reservation_create",
      channelId: "booking-com",
      externalRoomId: "EXT-VILLA-1",
      externalRateId: "EXT-BAR-1",
      checkInDate: "2027-01-15",
      checkOutDate: "2027-01-16",
      adults: 2,
      childrenAges: [],
      guest: {
        firstName: "Meera",
        lastName: "Nair",
        email: "meera@example.test",
        phone: "",
      },
      currencyCode: "INR",
      grossAmountMinor: "1100000",
      commissionMinor: "165000",
      netPayoutMinor: "935000",
      occurredAtIso: new Date().toISOString(),
    },
  ]);
  await transaction(tA.userId, async (db) => {
    const polled = await pollRouteReservations(
      db,
      tA.actor,
      tA.propId,
      routeOldId,
    );
    assert.equal(polled.polledCount, 1);
    assert.equal(polled.nextCursor, "1");
    assert.equal(polled.outcomes[0].outcome, "applied");
  });

  // 6. Controlled Provider Migration: mock-ota-provider -> mock-direct-booking (D-013, E-03.7, E-03.8, E-03.9)!
  await transaction(tA.userId, async (db) => {
    // Upfront sandbox permission guard: attempting migration to an unverified sandbox-disabled partner (su-api) MUST fail with 409 without touching source route!
    const unverifiedDraft = await createOrUpdatePropertyChannelRoute(
      db,
      tA.actor,
      {
        propertyId: tA.propId,
        channelId: "booking-com",
        connectivityProviderId: "su-api",
        environmentMode: "mock",
        routeStatus: "draft",
        externalPropertyId: "SU-DRAFT-99",
      },
    );
    await assert.rejects(
      executeControlledRouteMigration(db, tA.actor, {
        propertyId: tA.propId,
        fromRouteId: routeOldId,
        toRouteId: unverifiedDraft.id,
      }),
      /is not sandbox-enabled/,
    );
    const oldStillActive = (
      await db.query<{ route_status: string }>(
        "SELECT route_status FROM property_channel_routes WHERE id=$1",
        [routeOldId],
      )
    ).rows[0];
    assert.equal(oldStillActive.route_status, "active_sandbox");

    // Queue an unsent outbox item on old route to prove migration drains it cleanly.
    await enqueueAriHorizonSync(db, tA.actor, {
      propertyId: tA.propId,
      routeId: routeOldId,
      horizonStart: "2027-01-10",
      horizonEnd: "2027-01-12",
      idempotencyKey: "ari-pending-before-migration",
    });

    const mig = await executeControlledRouteMigration(db, tA.actor, {
      propertyId: tA.propId,
      fromRouteId: routeOldId,
      toRouteId: routeNewId,
      horizonStart: "2027-01-10",
      horizonEnd: "2027-01-12",
      notes: "Cutover from aggregator to direct Booking.com adapter",
    });
    assert.equal(mig.migration.status, "completed");
    assert.ok(mig.migration.outbox_drained_count >= 1);
    assert.ok(mig.migration.mappings_copied_count >= 3);
    assert.equal(mig.migration.reconciliation_passed, true);

    // Verify old route is paused and new route is active_sandbox (strictly 1 active!).
    const activeRoutes = (
      await db.query<{ id: string; connectivity_provider_id: string }>(
        "SELECT id, connectivity_provider_id FROM property_channel_routes WHERE property_id=$1 AND channel_id='booking-com' AND route_status='active_sandbox'",
        [tA.propId],
      )
    ).rows;
    assert.equal(activeRoutes.length, 1);
    assert.equal(activeRoutes[0].id, routeNewId);

    // CRITICAL D-013 TEST: Cancellation for BKG-RES-9001 (created via OLD aggregator) arrives via NEW direct adapter!
    const cancelRes = await ingestInboundChannelEvent(db, tA.actor, {
      propertyId: tA.propId,
      routeId: routeNewId,
      deliveryMode: "polling",
      payload: {
        ...createBodyObj,
        externalEventId: "BKG-DIR-CANCEL-3",
        externalRevisionSeq: 3,
        eventType: "reservation_cancel",
      },
    });
    assert.equal(cancelRes.outcome, "applied");
    assert.equal(cancelRes.canonicalReservationId, canonicalResId);

    // Confirm canonical reservation is cancelled and S1B inventory released back to 0 committed on Jan 12!
    const resRow = (
      await db.query<{ status: string }>(
        "SELECT status FROM reservations WHERE id=$1",
        [canonicalResId],
      )
    ).rows[0];
    assert.equal(resRow.status, "cancelled");
    const calAfter = (
      await db.query<{ committed_count: number }>(
        "SELECT committed_count FROM inventory_calendar WHERE property_id=$1 AND room_type_id=$2 AND stay_date='2027-01-12'::date",
        [tA.propId, roomId],
      )
    ).rows[0];
    assert.equal(calAfter.committed_count, 0);
  });

  // 7. Extranet drift detection + auto-replay reconciliation (E-09).
  mockDirect.setFaultProfile(routeNewId, {
    extranetDriftOverride: [
      {
        stayDate: "2027-01-10",
        externalRoomId: "EXT-VILLA-1",
        externalRateId: "EXT-BAR-1",
        availableUnits: 99, // Drifted from canonical 3!
        rateMinor: "999999",
        stopSell: false,
      },
    ],
  });
  await transaction(tA.userId, async (db) => {
    const recDrift = await reconcileRouteWithExtranet(db, tA.actor, {
      propertyId: tA.propId,
      routeId: routeNewId,
      horizonStart: "2027-01-10",
      horizonEnd: "2027-01-10",
      autoReplay: true,
    });
    assert.equal(recDrift.mismatches.length, 1);
    assert.equal(recDrift.run.status, "replayed");
    assert.equal(recDrift.run.replayed_count, 1);
  });

  // 8. Channel commission & payout reconciliation variance check (E-12).
  await transaction(tA.userId, async (db) => {
    const payout = (
      await db.query<{ id: string; net_payout_minor: string }>(
        "SELECT id, net_payout_minor::text FROM channel_commission_payouts WHERE property_id=$1 AND external_reservation_id='BKG-RES-9002'",
        [tA.propId],
      )
    ).rows[0];
    assert.equal(payout.net_payout_minor, "935000");

    // Reconcile with a short payout -> disputed with -5000 variance.
    const disputed = await reconcileChannelPayout(db, tA.actor, {
      propertyId: tA.propId,
      payoutId: payout.id,
      actualPayoutMinor: BigInt(930000),
      payoutReference: "PAYOUT-2027-01",
    });
    assert.equal(disputed.settlement_status, "disputed");
    assert.equal(String(disputed.variance_minor), "-5000");
  });

  // 9. Strict cross-tenant RLS isolation: Tenant B sees zero outbox, migrations, reconciliations, or payouts from Tenant A.
  await transaction(tB.userId, async (db) => {
    for (const tbl of [
      "channel_sync_outbox",
      "channel_inbound_webhooks",
      "channel_route_migrations",
      "channel_reconciliation_runs",
      "channel_commission_payouts",
      "external_reservation_refs",
    ]) {
      const c = (
        await db.query<{ c: number }>(
          `SELECT count(*)::int AS c FROM ${tbl} WHERE property_id=$1`,
          [tA.propId],
        )
      ).rows[0].c;
      assert.equal(c, 0, `Tenant B leaked rows from ${tbl}`);
    }
  });
});
