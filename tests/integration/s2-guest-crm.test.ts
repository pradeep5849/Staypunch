import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import {
  addGuestNote,
  anonymizeGuestProfile,
  captureRegistrationCard,
  consumePromoCodeInTransaction,
  createGuestProfile,
  createPromoCode,
  createRegistrationCardTemplate,
  findGuestDuplicates,
  getEffectiveGuestConsents,
  mergeGuestProfiles,
  recordGuestConsent,
  validatePromoCode,
} from "../../lib/s2/guest-crm";
import type { Actor } from "../../lib/security";

const dbUrl = process.env.TEST_DATABASE_URL;

async function withActor<T>(
  pool: Pool,
  actorId: string | null,
  fn: (db: import("pg").PoolClient) => Promise<T>,
): Promise<T> {
  const db = await pool.connect();
  try {
    await db.query("BEGIN");
    if (actorId) {
      await db.query("SELECT set_config('app.user_id',$1,true)", [actorId]);
    }
    const res = await fn(db);
    await db.query("COMMIT");
    return res;
  } catch (err) {
    await db.query("ROLLBACK");
    throw err;
  } finally {
    db.release();
  }
}

async function seedTenant(
  pool: Pool,
  currency: string,
  minorUnits: number,
  timezone: string,
  countryCode: string,
) {
  const uid = randomUUID();
  const orgId = randomUUID();
  const propId = randomUUID();
  const emailAddr = `s2crm-${uid.slice(0, 8)}@example.test`;
  const syntheticHash = `hash-${randomUUID()}`;
  const actor: Actor = {
    id: uid,
    name: "CRM Owner",
    email: emailAddr,
    platform_role: "customer",
    status: "active",
    email_verified_at: new Date(),
  };

  await withActor(pool, null, async (db) => {
    await db.query(
      "INSERT INTO users(id,email,name,password_hash) VALUES($1,$2,$3,$4)",
      [uid, emailAddr, actor.name, syntheticHash],
    );
    await db.query("UPDATE users SET email_verified_at=now() WHERE id=$1", [
      uid,
    ]);
  });

  await withActor(pool, uid, async (db) => {
    await db.query(
      "INSERT INTO organizations(id,name,owner_id) VALUES($1,$2,$3)",
      [orgId, `CRM Org ${uid.slice(0, 6)}`, uid],
    );
    await db.query(
      `INSERT INTO properties(
         id,organization_id,name,address,country_code,timezone,currency_code,currency_minor_units,locale
       ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [
        propId,
        orgId,
        `CRM Hotel ${uid.slice(0, 6)}`,
        "100 Global Ave",
        countryCode,
        timezone,
        currency,
        minorUnits,
        "en-US",
      ],
    );
    await db.query(
      "INSERT INTO memberships(property_id,user_id,role) VALUES($1,$2,'owner')",
      [propId, uid],
    );
  });

  return { actor, orgId, propId };
}

test(
  "Stage S2-1: guest CRM dedupe/merge, append-only consent immutability, registration cards, promos, and strict cross-tenant RLS",
  { skip: !dbUrl },
  async () => {
    const pool = new Pool({ connectionString: dbUrl });
    try {
      const tenantA = await seedTenant(
        pool,
        "USD",
        2,
        "America/New_York",
        "US",
      );
      const tenantB = await seedTenant(pool, "JPY", 0, "Asia/Tokyo", "JP");

      // 1. Create two duplicate guest profiles in Tenant A with initial consents.
      const g1 = await withActor(pool, tenantA.actor.id, (db) =>
        createGuestProfile(db, tenantA.actor, tenantA.propId, {
          firstName: "Elena",
          lastName: "Rostova",
          email: "Elena.Rostova@Example.com",
          phone: "+1 (212) 555-0144",
          countryCode: "US",
          preferredLanguage: "en-US",
          vipTier: "gold",
          preferences: { pillow: "feather" },
          consents: [
            {
              consentType: "privacy_policy",
              granted: true,
              sourceChannel: "direct_web",
              policyVersion: "2026.1",
            },
          ],
        }),
      );

      const g2 = await withActor(pool, tenantA.actor.id, (db) =>
        createGuestProfile(db, tenantA.actor, tenantA.propId, {
          firstName: "Elena",
          lastName: "Rostova",
          email: "elena.rostova@example.com",
          phone: null,
          countryCode: "US",
          preferences: { floor: "high" },
          consents: [
            {
              consentType: "marketing_email",
              granted: true,
              sourceChannel: "front_desk",
              policyVersion: "2026.1",
            },
          ],
        }),
      );

      await withActor(pool, tenantA.actor.id, (db) =>
        addGuestNote(db, tenantA.actor, tenantA.propId, {
          guestId: g2.id,
          category: "allergy",
          body: "Peanut allergy",
          isAlert: true,
        }),
      );

      // 2. Detect duplicate candidates cleanly.
      const dupes = await withActor(pool, tenantA.actor.id, (db) =>
        findGuestDuplicates(db, tenantA.propId, { guestId: g1.id }),
      );
      assert.equal(dupes.length, 1);
      assert.equal(dupes[0].guestId, g2.id);
      assert.ok(dupes[0].score >= 90);

      // 3. Non-destructive merge preserves notes, preferences, and carries over missing consent via append-only log.
      const mergeRes = await withActor(pool, tenantA.actor.id, (db) =>
        mergeGuestProfiles(db, tenantA.actor, tenantA.propId, {
          primaryGuestId: g1.id,
          duplicateGuestId: g2.id,
        }),
      );
      assert.equal(mergeRes.alreadyMerged, false);
      assert.equal(mergeRes.primary.preferences.pillow, "feather");
      assert.equal(mergeRes.primary.preferences.floor, "high");

      const effectiveConsents = await withActor(pool, tenantA.actor.id, (db) =>
        getEffectiveGuestConsents(db, tenantA.propId, g1.id),
      );
      assert.equal(effectiveConsents.privacy_policy?.granted, true);
      assert.equal(effectiveConsents.marketing_email?.granted, true);

      // Revoke marketing_email via append-only consent entry and confirm effective state flips to false.
      await withActor(pool, tenantA.actor.id, (db) =>
        recordGuestConsent(db, tenantA.actor, tenantA.propId, {
          guestId: g1.id,
          consentType: "marketing_email",
          granted: false,
          sourceChannel: "guest_portal",
          policyVersion: "2026.1",
          notes: "Guest opted out",
        }),
      );
      const afterOptOut = await withActor(pool, tenantA.actor.id, (db) =>
        getEffectiveGuestConsents(db, tenantA.propId, g1.id),
      );
      assert.equal(afterOptOut.marketing_email?.granted, false);

      // 4. Verify guest_consents is strictly append-only (UPDATE & DELETE denied by stay_app grants / trigger).
      await assert.rejects(
        withActor(pool, tenantA.actor.id, (db) =>
          db.query("UPDATE guest_consents SET granted=true WHERE guest_id=$1", [
            g1.id,
          ]),
        ),
        /permission denied|append-only/i,
      );
      await assert.rejects(
        withActor(pool, tenantA.actor.id, (db) =>
          db.query("DELETE FROM guest_consents WHERE guest_id=$1", [g1.id]),
        ),
        /permission denied|append-only/i,
      );

      // 5. Configurable registration card template + capture with required-field enforcement (D-12).
      const tpl = await withActor(pool, tenantA.actor.id, (db) =>
        createRegistrationCardTemplate(db, tenantA.actor, tenantA.propId, {
          name: "US Standard Registration",
          locale: "en-US",
          isDefault: true,
          fields: [
            {
              key: "id_last4",
              label: "Government ID Last 4",
              type: "text",
              required: true,
            },
            {
              key: "vehicle_plate",
              label: "Vehicle Plate",
              type: "text",
              required: false,
            },
          ],
          termsText: "No smoking indoors.",
        }),
      );

      await assert.rejects(
        withActor(pool, tenantA.actor.id, (db) =>
          captureRegistrationCard(db, tenantA.actor, tenantA.propId, {
            guestId: g1.id,
            templateId: tpl.id,
            formValues: {},
          }),
        ),
        /Required registration card field missing/,
      );

      const card = await withActor(pool, tenantA.actor.id, (db) =>
        captureRegistrationCard(db, tenantA.actor, tenantA.propId, {
          guestId: g1.id,
          templateId: tpl.id,
          reservationRef: "RES-S2-100",
          formValues: { id_last4: "9012", vehicle_plate: "NY-8821" },
          signedByName: "Elena Rostova",
        }),
      );
      assert.equal(card.printable_snapshot.guest.fullName, "Elena Rostova");
      assert.equal(card.printable_snapshot.entries[0].value, "9012");

      // 6. Promo code & gift card validation + transactional consumption (C-04, C-12).
      await withActor(pool, tenantA.actor.id, (db) =>
        createPromoCode(db, tenantA.actor, tenantA.propId, {
          code: "GIFT100",
          kind: "gift_card",
          name: "$100 Holiday Gift Card",
          discountType: "fixed_minor",
          discountValue: 10000,
          currencyCode: "USD",
          initialBalanceMinor: 10000,
          validFrom: "2026-12-01",
          validTo: "2027-01-31",
        }),
      );

      const badCurrency = await withActor(pool, tenantA.actor.id, (db) =>
        validatePromoCode(db, tenantA.propId, {
          code: "GIFT100",
          stayDate: "2026-12-20",
          nights: 2,
          subtotalMinor: 6000,
          currencyCode: "EUR",
        }),
      );
      assert.equal(badCurrency.valid, false);

      const consumed1 = await withActor(pool, tenantA.actor.id, (db) =>
        consumePromoCodeInTransaction(
          db,
          tenantA.propId,
          "GIFT100",
          "2026-12-20",
          2,
          BigInt(6000),
          "USD",
        ),
      );
      assert.equal(consumed1.discountMinor, BigInt(6000));

      // Second redemption only gets remaining $40.00 (4000 minor).
      const consumed2 = await withActor(pool, tenantA.actor.id, (db) =>
        consumePromoCodeInTransaction(
          db,
          tenantA.propId,
          "GIFT100",
          "2026-12-21",
          2,
          BigInt(9000),
          "USD",
        ),
      );
      assert.equal(consumed2.discountMinor, BigInt(4000));

      // Third redemption fails because gift card balance is 0.
      await assert.rejects(
        withActor(pool, tenantA.actor.id, (db) =>
          consumePromoCodeInTransaction(
            db,
            tenantA.propId,
            "GIFT100",
            "2026-12-22",
            1,
            BigInt(5000),
            "USD",
          ),
        ),
        /exhausted/i,
      );

      // 7. Cross-tenant RLS isolation: Tenant B sees zero Tenant A guests, consents, notes, reg cards, or promo codes.
      await withActor(pool, tenantB.actor.id, async (db) => {
        for (const tbl of [
          "guests",
          "guest_consents",
          "guest_notes",
          "registration_card_templates",
          "guest_registration_cards",
          "promo_codes",
        ]) {
          const cnt = Number(
            (await db.query(`SELECT count(*)::int AS c FROM ${tbl}`)).rows[0].c,
          );
          assert.equal(cnt, 0, `Tenant B must not see Tenant A rows in ${tbl}`);
        }
      });

      // 8. Privacy anonymization preserves record linkage while scrubbing PII.
      const anon = await withActor(pool, tenantA.actor.id, (db) =>
        anonymizeGuestProfile(db, tenantA.actor, tenantA.propId, g1.id),
      );
      assert.equal(anon.email, null);
      assert.equal(anon.phone, null);
      assert.ok(anon.anonymized_at);
    } finally {
      await pool.end();
    }
  },
);
