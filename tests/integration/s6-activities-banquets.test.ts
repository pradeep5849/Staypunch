import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { databaseConfig } from "../../lib/database-config";
import { transaction } from "../../lib/db";
import type { Actor } from "../../lib/security";
import {
  bookActivitySlot,
  createConciergeItineraryItem,
  getActivitiesBanquetsOverview,
  issueOwnerStatement,
  upsertActivityResource,
  upsertBanquetEvent,
  upsertBanquetEventOrder,
  upsertBanquetVenue,
  upsertOwnerPortalAccount,
} from "../../lib/s6/activities-banquets-service";

const ownerPool = new Pool(databaseConfig("migration"));

test.after(async () => {
  await ownerPool.end();
});

async function seedTenant(label: string) {
  const suffix = randomUUID();
  const email = `s62-${label}-${suffix}@example.test`.toLowerCase();
  const client = await ownerPool.connect();
  try {
    const userId = (
      await client.query<{ id: string }>(
        "INSERT INTO users(email,name,password_hash,platform_role,email_verified_at) VALUES($1,$2,'hash','customer',now()) RETURNING id",
        [email, `S62 ${label}`],
      )
    ).rows[0].id;
    const orgId = (
      await client.query<{ id: string }>(
        "INSERT INTO organizations(name,owner_id) VALUES($1,$2) RETURNING id",
        [`S62 Org ${label} ${suffix}`, userId],
      )
    ).rows[0].id;
    const propId = (
      await client.query<{ id: string }>(
        "INSERT INTO properties(organization_id,name,type,email,city,country_code,currency_code,timezone,status) VALUES($1,$2,'resort',$3,'Ubud','ID','IDR','Asia/Makassar','active') RETURNING id",
        [orgId, `S62 Sanctuary ${label}`, email],
      )
    ).rows[0].id;
    await client.query(
      "INSERT INTO memberships(user_id,property_id,role) VALUES($1,$2,'owner')",
      [userId, propId],
    );
    const actor: Actor = {
      id: userId,
      name: `S62 ${label}`,
      email,
      platform_role: "customer",
      status: "active",
      email_verified_at: new Date(),
    };
    return { userId, orgId, propId, actor };
  } finally {
    client.release();
  }
}

test("Stage S6-2: Spa/activity capacity & waiver enforcement, banquet venue conflict & BEOs, concierge transfers, immutable owner statements, and strict RLS", async () => {
  const tA = await seedTenant("alpha");
  const tB = await seedTenant("beta");

  const stmtId = await transaction(tA.userId, async (db) => {
    // 1. Spa/activity resource with waiver & capacity limit = 2 (I-05, I-06).
    const spa = await upsertActivityResource(db, tA.actor, {
      propertyId: tA.propId,
      resourceCode: "SPA-SUITE-1",
      name: "Ayurveda Suite 1",
      resourceKind: "spa_room",
      capacityLimit: 2,
      requiresWaiver: true,
      currencyCode: "IDR",
      priceMinor: 1500000,
    });
    // Missing waiver MUST be rejected.
    await assert.rejects(
      () =>
        bookActivitySlot(db, tA.actor, {
          propertyId: tA.propId,
          resourceId: spa.id,
          slotStart: "2026-09-10T10:00:00Z",
          slotEnd: "2026-09-10T11:30:00Z",
          partySize: 2,
          waiverSigned: false,
        }),
      /waiver/i,
    );
    // Book full capacity (2) with signed waiver -> succeeds.
    const booking = await bookActivitySlot(db, tA.actor, {
      propertyId: tA.propId,
      resourceId: spa.id,
      slotStart: "2026-09-10T10:00:00Z",
      slotEnd: "2026-09-10T11:30:00Z",
      partySize: 2,
      waiverSigned: true,
    });
    assert.equal(booking.waiver_signed, true);
    // Overlapping slot exceeding capacity MUST be rejected with 409 conflict!
    await assert.rejects(
      () =>
        bookActivitySlot(db, tA.actor, {
          propertyId: tA.propId,
          resourceId: spa.id,
          slotStart: "2026-09-10T10:30:00Z",
          slotEnd: "2026-09-10T12:00:00Z",
          partySize: 1,
          waiverSigned: true,
        }),
      /Resource conflict/,
    );

    // 2. Banquet venue, wedding contract, venue clash protection & BEO (I-07, I-08).
    const venue = await upsertBanquetVenue(db, tA.actor, {
      propertyId: tA.propId,
      venueCode: "GRAND-LAWN",
      name: "Lotus Sunset Lawn",
      venueKind: "lawn",
      maxGuests: 300,
      currencyCode: "IDR",
      baseRentalMinor: 25000000,
      cateringPerHeadMinor: 750000,
    });
    const ev = await upsertBanquetEvent(db, tA.actor, {
      propertyId: tA.propId,
      venueId: venue.id,
      eventCode: "WED-2026-01",
      eventName: "Rao-Kapoor Wedding Reception",
      eventKind: "wedding",
      clientName: "Ananya Rao",
      startAt: "2026-10-05T14:00:00Z",
      endAt: "2026-10-05T22:00:00Z",
      estimatedGuests: 200,
      currencyCode: "IDR",
      rentalMinor: 25000000,
      cateringMinor: 150000000,
      depositMinor: 50000000,
      estimatedCostMinor: 70000000,
      crmStage: "contracted",
    });
    assert.equal(ev.profitability.netProfitMinor, "105000000");

    // Overlapping event on same venue MUST fail with 409 conflict!
    await assert.rejects(
      () =>
        upsertBanquetEvent(db, tA.actor, {
          propertyId: tA.propId,
          venueId: venue.id,
          eventCode: "GALA-2026-99",
          eventName: "Overlapping Gala",
          eventKind: "gala",
          clientName: "Overlap Corp",
          startAt: "2026-10-05T18:00:00Z",
          endAt: "2026-10-05T23:00:00Z",
          estimatedGuests: 100,
          currencyCode: "IDR",
          crmStage: "proposal_sent",
        }),
      /Venue conflict/,
    );

    const beo = await upsertBanquetEventOrder(db, tA.actor, {
      propertyId: tA.propId,
      eventId: ev.id,
      beoNumber: "BEO-2026-01",
      setupStyle: "banquet_rounds",
      avRequirements: "Stage lighting + wireless mics",
      cateringMenu: "5-course banquet + live stations",
      beoStatus: "approved",
    });
    assert.equal(beo.beo_status, "approved");

    // 3. Concierge airport transfer & valet parking (N-03).
    await createConciergeItineraryItem(db, tA.actor, {
      propertyId: tA.propId,
      serviceKind: "airport_transfer",
      title: "DPS Airport VIP Pickup",
      scheduledAt: "2026-10-04T09:00:00Z",
      vehiclePlate: "DK-8899-SP",
      flightNumber: "SQ938",
    });

    // 4. Villa/Timeshare Owner Account & immutable statement ledger (N-01, N-02).
    const ownerAcct = await upsertOwnerPortalAccount(db, tA.actor, {
      propertyId: tA.propId,
      ownerCode: "OWN-VILLA-07",
      ownerName: "Villa 07 Holdings Ltd",
      ownerEmail: "owner07@example.test",
      ownershipModel: "timeshare",
      currencyCode: "IDR",
      managementFeeBps: 2000,
      ownerShareBps: 8000,
      timesharePointsBalance: 1000,
    });
    const stmt = await issueOwnerStatement(db, tA.actor, {
      propertyId: tA.propId,
      ownerAccountId: ownerAcct.id,
      periodStart: "2026-09-01",
      periodEnd: "2026-09-30",
      grossRentalMinor: 100000000,
      maintenanceExpenseMinor: 5000000,
      timesharePointsDelta: 250,
      statementReference: "STMT-2026-09-V07",
    });
    assert.equal(stmt.management_fee_minor, "20000000");
    assert.equal(stmt.net_owner_payout_minor, "75000000");

    const overview = await getActivitiesBanquetsOverview(db, tA.propId);
    assert.equal(overview.resources.length, 1);
    assert.equal(overview.activityBookings.length, 1);
    assert.equal(overview.venues.length, 1);
    assert.equal(overview.events.length, 1);
    assert.equal(overview.beos.length, 1);
    assert.equal(overview.conciergeItems.length, 1);
    assert.equal(overview.ownerAccounts[0]?.timeshare_points_balance, 1250);
    assert.equal(overview.ownerStatements.length, 1);
    return stmt.id;
  });

  // 5. Append-only immutability on owner_statements_ledger.
  await assert.rejects(
    () =>
      ownerPool.query(
        "UPDATE owner_statements_ledger SET net_owner_payout_minor=0 WHERE id=$1",
        [stmtId],
      ),
    /append-only immutable ledger/,
  );

  // 6. Strict RLS tenant isolation: Tenant B sees ZERO records from Tenant A.
  await transaction(tB.userId, async (db) => {
    const cross = await getActivitiesBanquetsOverview(db, tA.propId);
    assert.equal(cross.resources.length, 0);
    assert.equal(cross.activityBookings.length, 0);
    assert.equal(cross.venues.length, 0);
    assert.equal(cross.events.length, 0);
    assert.equal(cross.beos.length, 0);
    assert.equal(cross.conciergeItems.length, 0);
    assert.equal(cross.ownerAccounts.length, 0);
    assert.equal(cross.ownerStatements.length, 0);
  });
});
