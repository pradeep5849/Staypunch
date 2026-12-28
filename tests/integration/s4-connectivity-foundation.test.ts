import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { databaseConfig } from "../../lib/database-config";
import { transaction } from "../../lib/db";
import type { Actor } from "../../lib/security";
import {
  createChannelCommercialRule,
  createOrUpdatePropertyChannelRoute,
  getRouteMappingWarnings,
  listConnectivityCatalogue,
  storeProviderCredential,
  upsertChannelRateMapping,
  upsertChannelRoomMapping,
  upsertConnectivityProviderAdmin,
} from "../../lib/s4/connectivity-foundation";
import {
  createRoomCategory,
  updatePropertyGlobalProfile,
} from "../../lib/s1b/property-model";
import { createRatePlan } from "../../lib/s1b/rate-service";

const ownerPool = new Pool(databaseConfig("migration"));

test.after(async () => {
  await ownerPool.end();
});

async function seedTenant(label: string) {
  const email = `s41-${label.toLowerCase()}-${randomUUID()}@example.test`;
  const userId = (
    await ownerPool.query<{ id: string }>(
      "INSERT INTO users(email,name,password_hash,email_verified_at) VALUES($1,$2,'hash',now()) RETURNING id",
      [email, `S41 ${label}`],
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
      "INSERT INTO properties(organization_id,name,type,status) VALUES($1,$2,'hotel','active') RETURNING id",
      [orgId, `Property ${label}`],
    )
  ).rows[0].id;
  await ownerPool.query(
    "INSERT INTO memberships(property_id,user_id,role) VALUES($1,$2,'owner')",
    [propId, userId],
  );
  const actor: Actor = {
    id: userId,
    email,
    name: `S41 ${label}`,
    platform_role: "customer",
    status: "active",
    email_verified_at: new Date(),
  };
  return { userId, orgId, propId, actor };
}

test("Stage S4-1: provider-independent catalogue, single-active-route enforcement, live_production_enabled lock, encrypted credentials, mappings, append-only triggers & strict tenant RLS", async () => {
  const tA = await seedTenant("A");
  const tB = await seedTenant("B");
  const adminEmail = `s41-admin-${randomUUID()}@example.test`;
  const adminId = (
    await ownerPool.query<{ id: string }>(
      "INSERT INTO users(email,name,password_hash,platform_role,email_verified_at) VALUES($1,'S4 Admin','hash','super_admin',now()) RETURNING id",
      [adminEmail],
    )
  ).rows[0].id;
  const adminActor: Actor = {
    id: adminId,
    email: adminEmail,
    name: "S4 Admin",
    platform_role: "super_admin",
    status: "active",
    email_verified_at: new Date(),
  };

  // 1. Verify DB-level hard lock: live_production_enabled CANNOT be flipped to true.
  await assert.rejects(
    ownerPool.query(
      "UPDATE connectivity_providers SET live_production_enabled=true WHERE id='mock-ota-provider'",
    ),
    /check constraint/i,
  );

  // 2. Seed global config, 2 room categories, and 1 rate plan on Property A.
  const { roomAId, roomBId, ratePlanId } = await transaction(
    tA.userId,
    async (db) => {
      await updatePropertyGlobalProfile(db, tA.actor, "owner", tA.propId, {
        name: "Property A",
        type: "hotel",
        email: "",
        countryCode: "IN",
        timezone: "Asia/Kolkata",
        currencyCode: "INR",
        locale: "en-IN",
        confirmLocationSettings: true,
      });
      const r1 = await createRoomCategory(db, tA.actor, "owner", tA.propId, {
        name: "Deluxe Suite",
        categoryKind: "room",
        inventoryMode: "pooled",
        capacity: 2,
        units: 5,
      });
      const r2 = await createRoomCategory(db, tA.actor, "owner", tA.propId, {
        name: "Pool Villa",
        categoryKind: "villa",
        inventoryMode: "physical",
        capacity: 4,
        units: 2,
      });
      const rp = await createRatePlan(db, tA.actor, tA.propId, {
        roomTypeId: r1.id,
        code: "BAR-OTA",
        name: "Best Available OTA",
        channelScope: "ota",
        mealPlan: "bed_and_breakfast",
        baseRateMinor: 850000,
      });
      return { roomAId: r1.id, roomBId: r2.id, ratePlanId: rp.id };
    },
  );

  // 3. Super Admin catalogue read & sandbox governance (unverified external provider blocked from sandbox until certified).
  await transaction(adminId, async (db) => {
    const cat = await listConnectivityCatalogue(db);
    assert.ok(cat.channels.some((c) => c.id === "booking-com"));
    assert.ok(cat.channels.some((c) => c.id === "travelpunch360"));
    assert.ok(cat.providers.some((p) => p.id === "su-api"));
    assert.ok(cat.providers.some((p) => p.id === "axisrooms"));
    assert.ok(cat.providers.some((p) => p.id === "direct-booking-com"));
    assert.ok(cat.providers.some((p) => p.id === "mock-ota-provider"));

    // Enabling sandbox on unverified provider fails cleanly.
    await assert.rejects(
      upsertConnectivityProviderAdmin(db, adminActor, {
        id: "su-api",
        name: "SU API Connectivity Aggregator",
        providerKind: "third_party_aggregator",
        supportedChannels: ["booking-com", "agoda"],
        certificationStatus: "unverified",
        sandboxEnabled: true,
      }),
      /Cannot enable sandbox mode for an unverified provider/,
    );

    // Register a sandbox-certified custom test partner so we can test single-active-route contention across two providers.
    const customProv = await upsertConnectivityProviderAdmin(db, adminActor, {
      id: "sandbox-direct-test",
      name: "Sandbox Direct Booking Test Adapter",
      providerKind: "direct_ota",
      supportedChannels: ["booking-com"],
      certificationStatus: "sandbox_certified",
      certificationEvidence: { suite: "contract-v1" },
      sandboxEnabled: true,
      notes: "Test-only sandbox certified adapter",
    });
    assert.equal(customProv.live_production_enabled, false);
  });

  // 4. Property A activates mock-ota-provider for booking-com; attempting to activate a second provider for booking-com FAILS (409).
  const route1 = await transaction(tA.userId, async (db) => {
    // Unverified su-api cannot be activated directly.
    await assert.rejects(
      createOrUpdatePropertyChannelRoute(db, tA.actor, {
        propertyId: tA.propId,
        channelId: "booking-com",
        connectivityProviderId: "su-api",
        environmentMode: "sandbox",
        routeStatus: "active_sandbox",
        externalPropertyId: "SU-999",
      }),
      /not sandbox-enabled|cannot enter sandbox mode/i,
    );

    const active = await createOrUpdatePropertyChannelRoute(db, tA.actor, {
      propertyId: tA.propId,
      channelId: "booking-com",
      connectivityProviderId: "mock-ota-provider",
      environmentMode: "mock",
      routeStatus: "active_sandbox",
      externalPropertyId: "MOCK-BKG-01",
    });

    // Attempting to simultaneously activate sandbox-direct-test on the SAME (property, booking-com) MUST fail!
    await assert.rejects(
      createOrUpdatePropertyChannelRoute(db, tA.actor, {
        propertyId: tA.propId,
        channelId: "booking-com",
        connectivityProviderId: "sandbox-direct-test",
        environmentMode: "sandbox",
        routeStatus: "active_sandbox",
        externalPropertyId: "DIR-BKG-01",
      }),
      /already has active provider route/i,
    );

    // However, configuring sandbox-direct-test as 'draft' (ready for controlled migration) SUCCEEDS!
    const draftRoute = await createOrUpdatePropertyChannelRoute(db, tA.actor, {
      propertyId: tA.propId,
      channelId: "booking-com",
      connectivityProviderId: "sandbox-direct-test",
      environmentMode: "sandbox",
      routeStatus: "draft",
      externalPropertyId: "DIR-BKG-01",
    });
    assert.equal(draftRoute.route_status, "draft");

    // Store encrypted credential and confirm zero plaintext or ciphertext returned in API record.
    const secretVal = `sandbox-${randomUUID()}`;
    const cred = await storeProviderCredential(db, tA.actor, {
      propertyId: tA.propId,
      routeId: active.id,
      storageMode: "encrypted_envelope",
      credentialLabel: "primary",
      credentialFields: { hotelCode: "MOCK-BKG-01", authToken: secretVal },
    });
    assert.equal(cred.secret_fingerprint.length, 64);
    assert.equal("encrypted_payload" in cred, false);
    assert.ok(!JSON.stringify(cred).includes(secretVal));

    // Map 1 of 2 room categories + 1 rate plan -> confirm unmapped-room warning catches Pool Villa.
    await upsertChannelRoomMapping(db, tA.actor, {
      propertyId: tA.propId,
      routeId: active.id,
      roomTypeId: roomAId,
      externalRoomId: "EXT-DLX-1",
      externalRoomName: "Deluxe Suite",
    });
    await upsertChannelRateMapping(db, tA.actor, {
      propertyId: tA.propId,
      routeId: active.id,
      ratePlanId,
      externalRateId: "EXT-BAR-1",
      currencyCode: "INR",
      taxBasis: "exclusive",
      occupancyBasis: "per_room",
    });
    await createChannelCommercialRule(db, tA.actor, {
      propertyId: tA.propId,
      routeId: active.id,
      roomTypeId: roomAId,
      ratePlanId,
      ruleName: "Booking.com +12% Markup",
      markupBps: 1200,
      commissionDeductionBps: 0,
      startDate: "2026-12-28",
      endDate: "2027-01-31",
    });

    const warnings = await getRouteMappingWarnings(db, tA.propId, active.id);
    assert.equal(warnings.unmappedRoomCount, 1);
    assert.equal(warnings.unmappedRooms[0].id, roomBId);
    assert.equal(warnings.unmappedRatePlanCount, 0);

    return active;
  });

  // 5. Verify append-only immutability triggers on channel_inbound_webhooks and channel_reconciliation_runs.
  const whId = await transaction(tA.userId, async (db) => {
    const wh = (
      await db.query<{ id: number }>(
        `INSERT INTO channel_inbound_webhooks(
           property_id, route_id, channel_id, connectivity_provider_id,
           external_event_id, event_type, processing_outcome, payload_sha256
         ) VALUES($1,$2,'booking-com','mock-ota-provider',$3,'ari_ack','applied',repeat('a',64))
         RETURNING id`,
        [tA.propId, route1.id, `evt-${randomUUID()}`],
      )
    ).rows[0];
    return wh.id;
  });
  await assert.rejects(
    transaction(tA.userId, (db) =>
      db.query(
        "UPDATE channel_inbound_webhooks SET processing_outcome='rejected' WHERE id=$1",
        [whId],
      ),
    ),
    /permission denied|append-only/i,
  );

  const recId = await transaction(tA.userId, async (db) => {
    const rec = (
      await db.query<{ id: number }>(
        `INSERT INTO channel_reconciliation_runs(
           property_id, route_id, channel_id, connectivity_provider_id,
           reconciliation_type, horizon_start, horizon_end, status
         ) VALUES($1,$2,'booking-com','mock-ota-provider','ari_extranet_compare','2026-12-28','2026-12-30','matched')
         RETURNING id`,
        [tA.propId, route1.id],
      )
    ).rows[0];
    return rec.id;
  });
  await assert.rejects(
    transaction(tA.userId, (db) =>
      db.query("DELETE FROM channel_reconciliation_runs WHERE id=$1", [recId]),
    ),
    /permission denied|append-only/i,
  );

  // 6. Strict cross-tenant RLS isolation: Tenant B sees ZERO of Tenant A's routes, credentials, mappings, or webhooks.
  await transaction(tB.userId, async (db) => {
    const r = await db.query(
      "SELECT count(*)::int AS c FROM property_channel_routes WHERE property_id=$1",
      [tA.propId],
    );
    const c = await db.query(
      "SELECT count(*)::int AS c FROM provider_credentials WHERE property_id=$1",
      [tA.propId],
    );
    const m = await db.query(
      "SELECT count(*)::int AS c FROM channel_room_mappings WHERE property_id=$1",
      [tA.propId],
    );
    assert.equal(r.rows[0].c, 0);
    assert.equal(c.rows[0].c, 0);
    assert.equal(m.rows[0].c, 0);
  });
});
