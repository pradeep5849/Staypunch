import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { databaseConfig } from "../../lib/database-config";
import { transaction } from "../../lib/db";
import type { Actor } from "../../lib/security";
import { createGuestProfile, recordGuestConsent } from "../../lib/s2/guest-crm";
import {
  askGroundedPropertyAssistant,
  createGuestJourney,
  createGuestMessageTemplate,
  dispatchConsentGatedGuestMessage,
  enrollGuestLoyaltyAccount,
  getGuestGrowthOverview,
  recordGuestReviewSurvey,
  recordLoyaltyPointsMovement,
  resolveGuestReviewIssue,
  submitDigitalCheckinKyc,
  upsertKnowledgeBaseEntry,
  upsertLoyaltyProgram,
} from "../../lib/s5/guest-growth-service";

const ownerPool = new Pool(databaseConfig("migration"));

test.after(async () => {
  await ownerPool.end();
});

async function seedTenant(label: string) {
  const suffix = randomUUID();
  const email = `s52-${label}-${suffix}@example.test`.toLowerCase();
  const client = await ownerPool.connect();
  try {
    const userId = (
      await client.query<{ id: string }>(
        "INSERT INTO users(email,name,password_hash,platform_role,email_verified_at) VALUES($1,$2,'hash','customer',now()) RETURNING id",
        [email, `S52 ${label}`],
      )
    ).rows[0].id;
    const orgId = (
      await client.query<{ id: string }>(
        "INSERT INTO organizations(name,owner_id) VALUES($1,$2) RETURNING id",
        [`S52 Org ${label} ${suffix}`, userId],
      )
    ).rows[0].id;
    const propId = (
      await client.query<{ id: string }>(
        "INSERT INTO properties(organization_id,name,type,email,status) VALUES($1,$2,'resort',$3,'active') RETURNING id",
        [orgId, `S52 Resort ${label}`, email],
      )
    ).rows[0].id;
    await client.query(
      "INSERT INTO memberships(user_id,property_id,role) VALUES($1,$2,'owner')",
      [userId, propId],
    );
    const actor: Actor = {
      id: userId,
      name: `S52 ${label}`,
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

test("Stage S5-2: consent-gated messaging, live_production_enabled lock, reviews, loyalty ledger & tier upgrade, grounded AI handoff, masked digital KYC, append-only immutability, and strict tenant RLS", async () => {
  const tA = await seedTenant("alpha");
  const tB = await seedTenant("beta");

  const ids = await transaction(tA.userId, async (db) => {
    const guest = await createGuestProfile(db, tA.actor, tA.propId, {
      firstName: "Ananya",
      lastName: "Nair",
      email: `ananya-${randomUUID()}@example.test`,
      phone: "+919800001234",
    });

    const tpl = await createGuestMessageTemplate(db, tA.actor, {
      propertyId: tA.propId,
      templateCode: "pre_arrival_welcome",
      channel: "whatsapp",
      locale: "en",
      bodyTemplate: "Welcome to S52 Resort! Check-in opens at 14:00.",
    });
    await createGuestJourney(db, tA.actor, {
      propertyId: tA.propId,
      journeyName: "Pre-arrival WhatsApp",
      triggerStage: "pre_arrival",
      offsetHours: -24,
      channel: "whatsapp",
      templateId: tpl.id,
    });

    // Without active WhatsApp opt-in consent, dispatch MUST fail with 403!
    await assert.rejects(
      dispatchConsentGatedGuestMessage(db, tA.actor, {
        propertyId: tA.propId,
        guestId: guest.id,
        channel: "whatsapp",
        consentChannel: "marketing_whatsapp",
        body: "Welcome!",
      }),
      /active opt-in consent/,
    );

    // Grant WhatsApp consent -> sandbox dispatch succeeds & logs immutable message!
    await recordGuestConsent(db, tA.actor, tA.propId, {
      guestId: guest.id,
      consentType: "whatsapp",
      granted: true,
      sourceChannel: "direct",
      policyVersion: "2026-v1",
    });
    const sent = await dispatchConsentGatedGuestMessage(db, tA.actor, {
      propertyId: tA.propId,
      guestId: guest.id,
      channel: "whatsapp",
      consentChannel: "marketing_whatsapp",
      body: "Welcome to S52 Resort! Check-in opens at 14:00.",
    });
    assert.equal(sent.message.delivery_mode, "sandbox_mock");
    assert.equal(sent.message.consent_verified, true);

    // Revoke WhatsApp consent -> dispatch is blocked again!
    await recordGuestConsent(db, tA.actor, tA.propId, {
      guestId: guest.id,
      consentType: "whatsapp",
      granted: false,
      sourceChannel: "direct",
      policyVersion: "2026-v1",
    });
    await assert.rejects(
      dispatchConsentGatedGuestMessage(db, tA.actor, {
        propertyId: tA.propId,
        guestId: guest.id,
        channel: "whatsapp",
        consentChannel: "marketing_whatsapp",
        body: "Promo after opt-out",
      }),
      /active opt-in consent/,
    );

    // Reviews & issue resolution.
    const rev = await recordGuestReviewSurvey(db, tA.actor, {
      propertyId: tA.propId,
      guestId: guest.id,
      overallRating: 2,
      cleanlinessRating: 4,
      serviceRating: 2,
      comment: "Slow room service",
    });
    assert.equal(rev.sentiment_band, "negative");
    assert.equal(rev.issue_status, "open");
    const resolved = await resolveGuestReviewIssue(db, tA.actor, {
      propertyId: tA.propId,
      reviewId: rev.id,
      issueStatus: "resolved",
      resolutionNotes: "Apologized and issued dining voucher",
    });
    assert.equal(resolved.issue_status, "resolved");

    // Loyalty program, enrollment, earn -> silver tier upgrade, redeem -> immutable ledger!
    await upsertLoyaltyProgram(db, tA.actor, {
      propertyId: tA.propId,
      programName: "StayPunch Circle",
      currencyCode: "INR",
      silverThreshold: 1000,
      goldThreshold: 5000,
      platinumThreshold: 15000,
    });
    const acct = await enrollGuestLoyaltyAccount(db, tA.actor, {
      propertyId: tA.propId,
      guestId: guest.id,
    });
    const earn = await recordLoyaltyPointsMovement(db, tA.actor, {
      propertyId: tA.propId,
      accountId: acct.id,
      movementKind: "earn_stay",
      pointsDelta: 1500,
      referenceCode: "STAY-1001",
    });
    assert.equal(earn.account.tier, "silver");
    assert.equal(earn.account.points_balance, 1500);
    const redeem = await recordLoyaltyPointsMovement(db, tA.actor, {
      propertyId: tA.propId,
      accountId: acct.id,
      movementKind: "redeem_voucher",
      pointsDelta: -400,
      referenceCode: "VOUCH-1",
    });
    assert.equal(redeem.account.points_balance, 1100);
    assert.equal(redeem.account.lifetime_points, 1500);

    // Grounded AI Concierge: FAQ answered with citation; refund request escalated to human!
    const kb = await upsertKnowledgeBaseEntry(db, tA.actor, {
      propertyId: tA.propId,
      topic: "Check-in & Pool Hours",
      locale: "en",
      keywords: ["pool", "swimming", "check-in"],
      answerText: "Our infinity pool is open daily from 06:30 to 21:00.",
    });
    const grounded = await askGroundedPropertyAssistant(db, tA.actor, {
      propertyId: tA.propId,
      guestId: guest.id,
      question: "What time does the swimming pool open?",
    });
    assert.equal(grounded.grounded, true);
    assert.equal(grounded.requiresHumanHandoff, false);
    assert.deepEqual(grounded.citedEntryIds, [kb.id]);

    const escalated = await askGroundedPropertyAssistant(db, tA.actor, {
      propertyId: tA.propId,
      guestId: guest.id,
      question: "I need an urgent refund for my room.",
    });
    assert.equal(escalated.requiresHumanHandoff, true);
    assert.equal(escalated.thread.handoff_status, "human_required");

    // Lawful digital check-in KYC masks document number before storing!
    const rawDoc = "Z99887766";
    const kyc = await submitDigitalCheckinKyc(db, tA.actor, {
      propertyId: tA.propId,
      guestId: guest.id,
      jurisdictionCountry: "IN",
      documentType: "passport",
      rawDocumentNumber: rawDoc,
      consentRecorded: true,
      estimatedArrivalTime: "15:00",
    });
    assert.ok(!kyc.masked_document_number.includes("Z9988"));
    assert.ok(kyc.masked_document_number.endsWith("7766"));

    const overview = await getGuestGrowthOverview(db, tA.propId);
    assert.ok(overview.boundaries.length >= 6);
    assert.ok(
      overview.boundaries.every((b) => b.live_production_enabled === false),
    );

    return {
      inboxMsgId: sent.message.id,
      loyaltyLedgerId: earn.ledgerEntry.id,
    };
  });

  // Verify append-only immutability on BOTH unified_inbox_messages AND loyalty_points_ledger!
  await assert.rejects(
    transaction(tA.userId, async (db) => {
      await db.query(
        "UPDATE unified_inbox_messages SET body='tampered' WHERE id=$1",
        [ids.inboxMsgId],
      );
    }),
  );
  await assert.rejects(
    transaction(tA.userId, async (db) => {
      await db.query("DELETE FROM loyalty_points_ledger WHERE id=$1", [
        ids.loyaltyLedgerId,
      ]);
    }),
  );

  // Verify DB CHECK lock prevents enabling live_production_enabled on growth_provider_boundaries!
  await assert.rejects(
    ownerPool.query(
      "UPDATE growth_provider_boundaries SET live_production_enabled=true WHERE id='whatsapp-bsp-boundary'",
    ),
  );

  // Verify strict cross-tenant RLS isolation: Tenant B sees 0 rows from Tenant A!
  await transaction(tB.userId, async (db) => {
    const leakedMsgs = await db.query(
      "SELECT id FROM unified_inbox_messages WHERE property_id=$1",
      [tA.propId],
    );
    const leakedLoyalty = await db.query(
      "SELECT id FROM loyalty_accounts WHERE property_id=$1",
      [tA.propId],
    );
    const leakedKyc = await db.query(
      "SELECT id FROM digital_checkin_submissions WHERE property_id=$1",
      [tA.propId],
    );
    assert.equal(leakedMsgs.rowCount, 0);
    assert.equal(leakedLoyalty.rowCount, 0);
    assert.equal(leakedKyc.rowCount, 0);
  });
});
