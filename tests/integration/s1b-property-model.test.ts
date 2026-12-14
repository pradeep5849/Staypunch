import { test, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import {
  createBrand,
  createBuilding,
  createFloor,
  createInventoryUnit,
  createPropertyImage,
  createRoomCategory,
  linkInventoryUnits,
  updatePropertyGlobalProfile,
  upsertOtaRoomMapping,
} from "../../lib/s1b/property-model";
import type { Actor } from "../../lib/security";

const owner = new Pool({
  connectionString: process.env.TEST_DATABASE_OWNER_URL,
});
const app = new Pool({ connectionString: process.env.TEST_DATABASE_URL });

after(async () => {
  await owner.end();
  await app.end();
});

function makeActor(id: string, email: string): Actor {
  return {
    id,
    name: "Test Owner",
    email,
    platform_role: "customer",
    status: "active",
    email_verified_at: new Date(),
  };
}

test("multi-country organization manages heterogeneous timezones, currencies, minor units, hierarchy, accommodation types, exclusivity links, and strict tenant RLS", async () => {
  assert.ok(
    process.env.TEST_DATABASE_URL && process.env.TEST_DATABASE_OWNER_URL,
    "Test database URLs required",
  );
  const suffix = randomUUID();
  const [ownerAId, managerAId, ownerBId, orgA, orgB, pUS, pJP, pKW, pOtherOrg] =
    Array.from({ length: 9 }, () => randomUUID());

  await owner.query(
    "INSERT INTO users(id,email,name,password_hash,email_verified_at) VALUES($1,$2,'Owner A','h',now()),($3,$4,'Manager A','h',now()),($5,$6,'Owner B','h',now())",
    [
      ownerAId,
      `s1b-owner-a-${suffix}@test.invalid`,
      managerAId,
      `s1b-mgr-a-${suffix}@test.invalid`,
      ownerBId,
      `s1b-owner-b-${suffix}@test.invalid`,
    ],
  );
  await owner.query(
    "INSERT INTO organizations(id,name,owner_id) VALUES($1,'Global Hospitality Group',$2),($3,'Rival Group',$4)",
    [orgA, ownerAId, orgB, ownerBId],
  );
  await owner.query(
    "INSERT INTO properties(id,organization_id,name,status) VALUES($1,$2,'Manhattan Suites','active'),($3,$2,'Kyoto Ryokan','active'),($4,$2,'Kuwait Bay Villas','active'),($5,$6,'Rival Property','active')",
    [pUS, orgA, pJP, pKW, pOtherOrg, orgB],
  );
  await owner.query(
    "INSERT INTO memberships(property_id,user_id,role) VALUES($1,$2,'owner'),($3,$2,'owner'),($4,$2,'owner'),($1,$5,'manager'),($6,$7,'owner')",
    [pUS, ownerAId, pJP, pKW, managerAId, pOtherOrg, ownerBId],
  );

  const actorA = makeActor(ownerAId, `s1b-owner-a-${suffix}@test.invalid`);
  const managerA = makeActor(managerAId, `s1b-mgr-a-${suffix}@test.invalid`);
  const db = await app.connect();
  try {
    await db.query("BEGIN");
    await db.query("SELECT set_config('app.user_id',$1,true)", [ownerAId]);

    // 1. Create organization brand and configure 3 heterogeneous properties in one org (US/USD-2, JP/JPY-0, KW/KWD-3).
    const brand = await createBrand(db, actorA, {
      organizationId: orgA,
      name: `Signature Collection ${suffix.slice(0, 6)}`,
      code: "SIG",
      defaultLocale: "en-US",
    });

    const usRes = await updatePropertyGlobalProfile(db, actorA, "owner", pUS, {
      name: "Manhattan Suites",
      type: "hotel",
      email: "nyc@test.invalid",
      phone: "+1-212-555-0100",
      address: "5th Ave, New York",
      brandId: brand.id,
      countryCode: "US",
      region: "NY",
      city: "New York",
      timezone: "America/New_York",
      currencyCode: "USD",
      locale: "en-US",
      dateFormat: "MM/DD/YYYY",
      timeFormat: "12h",
      measurementUnit: "imperial",
      taxJurisdiction: "US-NY-NYC",
      nightAuditCutoffTime: "03:00:00",
      defaultHoldTtlMinutes: 15,
      confirmLocation: true,
      ageBandConfig: { infantMaxAge: 2, childMaxAge: 12 },
      localizedLabels: { "es-US": { tagline: "Estancia en Nueva York" } },
      customFields: { checkInDeskFloor: "Lobby" },
    });
    assert.equal(usRes.currencyMinorUnits, 2);
    assert.ok(usRes.currentBusinessDate);

    const jpRes = await updatePropertyGlobalProfile(db, actorA, "owner", pJP, {
      name: "Kyoto Ryokan",
      type: "resort",
      email: "kyoto@test.invalid",
      phone: "+81-75-555-0100",
      address: "Gion, Kyoto",
      brandId: brand.id,
      countryCode: "JP",
      timezone: "Asia/Tokyo",
      currencyCode: "JPY",
      locale: "ja-JP",
      dateFormat: "YYYY-MM-DD",
      timeFormat: "24h",
      measurementUnit: "metric",
      taxJurisdiction: "JP-KYOTO",
      confirmLocation: true,
      ageBandConfig: { infantMaxAge: 3, childMaxAge: 11 },
    });
    assert.equal(jpRes.currencyMinorUnits, 0);

    const kwRes = await updatePropertyGlobalProfile(db, actorA, "owner", pKW, {
      name: "Kuwait Bay Villas",
      type: "villa",
      email: "kuwait@test.invalid",
      phone: "+965-555-0100",
      address: "Salmiya, Kuwait",
      countryCode: "KW",
      timezone: "Asia/Kuwait",
      currencyCode: "KWD",
      locale: "ar-KW",
      confirmLocation: true,
    });
    assert.equal(kwRes.currencyMinorUnits, 3);

    // 2. Overbooking guardrail: manager cannot enable overbooking; category overbooking > 0 fails while disabled.
    await assert.rejects(
      updatePropertyGlobalProfile(db, managerA, "manager", pUS, {
        name: "Manhattan Suites",
        type: "hotel",
        email: "nyc@test.invalid",
        phone: "",
        address: "",
        overbookingEnabled: true,
      }),
      /authorized property owner/,
    );
    await assert.rejects(
      createRoomCategory(db, actorA, "owner", pUS, {
        name: "Overbooked Test",
        capacity: 2,
        units: 5,
        overbookingLimit: 1,
      }),
      /Overbooking limit cannot exceed zero/,
    );

    // 3. Hierarchy: buildings -> floors -> all accommodation categories -> units -> exclusivity links + cycle detection.
    const building = await createBuilding(db, actorA, pKW, {
      name: "Oceanfront Wing",
      code: "OCN",
    });
    const floor = await createFloor(db, actorA, pKW, {
      buildingId: building.id,
      label: "Ground Floor",
      levelNumber: 0,
    });

    const catEntire = await createRoomCategory(db, actorA, "owner", pKW, {
      name: "Entire Beachfront Villa",
      code: "VILLA-ENTIRE",
      capacity: 8,
      units: 1,
      categoryKind: "entire_property",
      inventoryMode: "entire_property",
      baseOccupancy: 6,
      maxAdults: 8,
      maxChildren: 4,
      maxInfants: 2,
      maxExtraBeds: 2,
      ageBandOverride: { infantMaxAge: 2, childMaxAge: 14 },
    });
    const catSuite = await createRoomCategory(db, actorA, "owner", pKW, {
      name: "Villa Master Suite",
      code: "VILLA-SUITE",
      capacity: 3,
      units: 2,
      categoryKind: "villa",
      inventoryMode: "physical",
      isAccessible: true,
    });
    const catTent = await createRoomCategory(db, actorA, "owner", pKW, {
      name: "Desert Glamping Tent",
      code: "TENT-LUX",
      capacity: 2,
      units: 4,
      categoryKind: "tent",
      inventoryMode: "physical",
    });
    const catDorm = await createRoomCategory(db, actorA, "owner", pKW, {
      name: "Surf Dormitory",
      code: "DORM-4",
      capacity: 1,
      units: 4,
      categoryKind: "dormitory",
      inventoryMode: "bed",
    });
    const catSpace = await createRoomCategory(db, actorA, "owner", pKW, {
      name: "Sunset Event Terrace",
      code: "SPACE-TERRACE",
      capacity: 120,
      units: 1,
      categoryKind: "non_room_space",
      inventoryMode: "space",
    });
    assert.ok(catTent.id && catDorm.id && catSpace.id);

    const entireUnit = await createInventoryUnit(db, actorA, pKW, {
      roomTypeId: catEntire.id,
      buildingId: building.id,
      floorId: floor.id,
      unitCode: "VILLA-1",
      name: "Whole Villa 1",
      unitKind: "entire_property",
    });
    const suiteUnit = await createInventoryUnit(db, actorA, pKW, {
      roomTypeId: catSuite.id,
      buildingId: building.id,
      floorId: floor.id,
      unitCode: "VILLA-1A",
      name: "Suite 1A",
      unitKind: "villa",
      isAccessible: true,
    });
    await linkInventoryUnits(db, actorA, pKW, {
      parentUnitId: entireUnit.id,
      childUnitId: suiteUnit.id,
      linkType: "exclusive_parent",
    });
    // Cycle rejection: suiteUnit cannot be exclusive_parent of entireUnit.
    await assert.rejects(
      linkInventoryUnits(db, actorA, pKW, {
        parentUnitId: suiteUnit.id,
        childUnitId: entireUnit.id,
        linkType: "exclusive_parent",
      }),
      /circular unit hierarchy/,
    );

    // Property image + OTA room mapping foundation (ota_providers stays disabled).
    const img = await createPropertyImage(db, actorA, pKW, {
      roomTypeId: catEntire.id,
      url: "https://cdn.example.invalid/villa-1.jpg",
      altText: "Beachfront villa exterior",
      isPrimary: true,
    });
    assert.equal(img.is_primary, true);
    const mapping = await upsertOtaRoomMapping(db, actorA, pKW, {
      providerId: "booking-com",
      roomTypeId: catEntire.id,
      externalRoomId: "BCOM-VILLA-01",
      externalRoomName: "Beachfront Villa",
      mappingStatus: "mapped",
    });
    assert.equal(mapping.mapping_status, "mapped");
    const enabledOtas = (
      await db.query(
        "SELECT count(*) total FROM ota_providers WHERE enabled=true",
      )
    ).rows[0].total;
    assert.equal(enabledOtas, "0");

    // 4. Composite FK rejection: cannot attach pKW's building to a floor in pUS.
    await db.query("SAVEPOINT fk_check");
    await assert.rejects(
      db.query(
        "INSERT INTO floors(property_id,building_id,label) VALUES($1,$2,'Cross-Property Floor')",
        [pUS, building.id],
      ),
      /foreign key constraint/,
    );
    await db.query("ROLLBACK TO SAVEPOINT fk_check");

    // 5. Cross-tenant RLS denial on ALL new S1B-1 tables when acting as Rival Owner B.
    await db.query("SELECT set_config('app.user_id',$1,true)", [ownerBId]);
    for (const table of [
      "brands",
      "buildings",
      "floors",
      "property_images",
      "inventory_units",
      "inventory_unit_links",
      "ota_room_mappings",
    ]) {
      const visible = (await db.query(`SELECT id FROM ${table}`)).rows;
      assert.equal(visible.length, 0, `Rival tenant must not read ${table}`);
    }
    await db.query("SAVEPOINT rls_write");
    await assert.rejects(
      db.query(
        "INSERT INTO buildings(property_id,name) VALUES($1,'Injected')",
        [pKW],
      ),
      /row-level security/,
    );
    await db.query("ROLLBACK TO SAVEPOINT rls_write");

    await db.query("ROLLBACK");
  } finally {
    db.release();
  }
});
