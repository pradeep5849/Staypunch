import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { databaseConfig } from "../../lib/database-config";
import { transaction } from "../../lib/db";
import type { Actor } from "../../lib/security";
import { createGuestProfile, recordGuestConsent } from "../../lib/s2/guest-crm";
import {
  getDistributionGrowthOverview,
  recordAbandonedBookingCart,
  recordPriceParityCheck,
  triggerAbandonedCartRecovery,
  upsertContractedPartnerRate,
  upsertGroupSalesLead,
  upsertMarketingCampaign,
  upsertMetasearchFeedProfile,
  upsertOtaContentLocalization,
  upsertPropertyWebsitePage,
} from "../../lib/s5/distribution-growth-service";

const ownerPool = new Pool(databaseConfig("migration"));

test.after(async () => {
  await ownerPool.end();
});

async function seedTenant(
  label: string,
  city: string,
  countryCode: string,
  currency: string,
  timezone: string,
) {
  const suffix = randomUUID();
  const email = `s53-${label}-${suffix}@example.test`.toLowerCase();
  const client = await ownerPool.connect();
  try {
    const userId = (
      await client.query<{ id: string }>(
        "INSERT INTO users(email,name,password_hash,platform_role,email_verified_at) VALUES($1,$2,'hash','customer',now()) RETURNING id",
        [email, `S53 ${label}`],
      )
    ).rows[0].id;
    const orgId = (
      await client.query<{ id: string }>(
        "INSERT INTO organizations(name,owner_id) VALUES($1,$2) RETURNING id",
        [`S53 Org ${label} ${suffix}`, userId],
      )
    ).rows[0].id;
    const propId = (
      await client.query<{ id: string }>(
        "INSERT INTO properties(organization_id,name,type,email,city,country_code,currency_code,timezone,status) VALUES($1,$2,'resort',$3,$4,$5,$6,$7,'active') RETURNING id",
        [
          orgId,
          `S53 Property ${label}`,
          email,
          city,
          countryCode,
          currency,
          timezone,
        ],
      )
    ).rows[0].id;
    await client.query(
      "INSERT INTO memberships(user_id,property_id,role) VALUES($1,$2,'owner')",
      [userId, propId],
    );
    const actor: Actor = {
      id: userId,
      name: `S53 ${label}`,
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

test("Stage S5-3: K-01..K-09 flows, fail-closed metasearch/GDS lock, consent-gated cart recovery, and strict RLS tenant isolation", async () => {
  const tA = await seedTenant("alpha", "Zurich", "CH", "CHF", "Europe/Zurich");
  const tB = await seedTenant("beta", "Dubai", "AE", "AED", "Asia/Dubai");

  const created = await transaction(tA.userId, async (db) => {
    const rate = await upsertContractedPartnerRate(db, tA.actor, {
      propertyId: tA.propId,
      partnerKind: "corporate",
      partnerCode: "CORP-ZRH-01",
      partnerName: "Helvetia Tech AG",
      currencyCode: "CHF",
      contractedNetRateMinor: 24000,
      commissionBps: 800,
      allotmentCap: 10,
      validFrom: "2026-01-01",
      validTo: "2026-12-31",
    });

    const feed = await upsertMetasearchFeedProfile(db, tA.actor, {
      propertyId: tA.propId,
      channelKind: "google_hotel_ads",
      partnerMode: "sandbox_mock",
      partnerLabel: "Google Hotel Center Sandbox",
      feedCurrency: "CHF",
      landingPageUrl: "https://example.test/book/alpine",
      commercialAgreementStatus: "pending_approval",
      sandboxEnabled: true,
    });
    assert.equal(feed.live_production_enabled, false);

    const parity = await recordPriceParityCheck(db, tA.actor, {
      propertyId: tA.propId,
      feedProfileId: feed.id,
      checkDate: "2026-06-01",
      stayDate: "2026-06-15",
      currencyCode: "CHF",
      feedPriceMinor: 28000,
      landingPagePriceMinor: 31000,
      contentComplete: true,
      notes: "Landing page included resort fee not reflected in feed.",
    });
    assert.equal(parity.parity_status, "parity_violation");
    assert.equal(parity.eligibility_status, "ineligible");

    const campaign = await upsertMarketingCampaign(db, tA.actor, {
      propertyId: tA.propId,
      campaignCode: "summer-direct-ads",
      campaignName: "Summer Direct Search",
      channel: "google_ads",
      utmSource: "google",
      utmMedium: "cpc",
      utmCampaign: "summer26",
      currencyCode: "CHF",
      spendMinor: 100000,
      attributedRevenueMinor: 520000,
      impressions: 20000,
      clicks: 800,
      bookingStarts: 100,
      confirmedBookings: 25,
      status: "sandbox_active",
    });
    assert.equal(campaign.metrics.roas, 5.2);

    const guest = await createGuestProfile(db, tA.actor, tA.propId, {
      firstName: "Elena",
      lastName: "Meier",
      email: `elena-${randomUUID()}@example.test`,
      phone: "+41441234567",
    });
    const cart = await recordAbandonedBookingCart(db, tA.actor, {
      propertyId: tA.propId,
      guestId: guest.id,
      guestEmail: guest.email ?? "",
      checkIn: "2026-07-10",
      checkOut: "2026-07-13",
      currencyCode: "CHF",
      quotedTotalMinor: 84000,
      utmSource: "google",
    });

    // Consent gate: MUST reject recovery before active opt-in!
    await assert.rejects(
      () =>
        triggerAbandonedCartRecovery(db, tA.actor, {
          propertyId: tA.propId,
          cartId: cart.id,
          channel: "email",
        }),
      /consent/i,
    );

    // Grant marketing_email consent -> sandbox recovery succeeds!
    await recordGuestConsent(db, tA.actor, tA.propId, {
      guestId: guest.id,
      consentType: "marketing_email",
      granted: true,
      sourceChannel: "direct",
      policyVersion: "2026-v1",
    });
    const recoveredCart = await triggerAbandonedCartRecovery(db, tA.actor, {
      propertyId: tA.propId,
      cartId: cart.id,
      channel: "email",
    });
    assert.equal(recoveredCart.recovery_status, "recovery_queued_sandbox");

    const page = await upsertPropertyWebsitePage(db, tA.actor, {
      propertyId: tA.propId,
      slug: "alpine-retreat",
      locale: "en-CH",
      pageTitle: "Alpine Crest Hotel Zurich — Book Direct",
      metaDescription:
        "Direct lakefront stays in Zurich with best rate parity.",
      heroHeadline: "Wake up to the Swiss Alps",
      bodyMarkdown: "Enjoy complimentary breakfast when booking direct.",
      schemaType: "Hotel",
      publishState: "internal_preview_ready",
    });
    assert.equal(page.seo_json_ld["@type"], "Hotel");

    const loc = await upsertOtaContentLocalization(db, tA.actor, {
      propertyId: tA.propId,
      channelId: "booking-com",
      locale: "de-CH",
      localizedTitle: "Alpine Crest Hotel Zürich — Direkt am See",
      localizedDescription:
        "Modernes Boutique-Hotel in Zürich mit Panoramablick, nachhaltiger Küche, kostenfreiem WLAN und ruhigen Zimmern für Geschäfts- und Urlaubsreisende.",
      amenityHighlights: ["WLAN", "Frühstück", "Spa", "Parkplatz"],
      photoCount: 10,
      channelPromoLabel: "Frühbucher -10%",
      channelPromoDiscountBps: 1000,
    });
    assert.equal(loc.health_score, 100);

    const lead = await upsertGroupSalesLead(db, tA.actor, {
      propertyId: tA.propId,
      leadCode: "GRP-2026-01",
      accountName: "Zurich Biotech Summit",
      eventKind: "conference",
      checkIn: "2026-09-10",
      checkOut: "2026-09-14",
      roomNightsRequested: 120,
      currencyCode: "CHF",
      projectedRevenueMinor: 3600000,
      winProbabilityPct: 60,
      pipelineStage: "negotiation",
      notes: "Includes plenary room and catering quote.",
    });
    assert.equal(lead.pipeline_stage, "negotiation");

    const overview = await getDistributionGrowthOverview(db, tA.propId);
    assert.equal(overview.contractedRates.length, 1);
    assert.equal(overview.feedProfiles.length, 1);
    assert.equal(overview.parityChecks.length, 1);
    assert.equal(overview.campaigns.length, 1);
    assert.equal(overview.abandonedCarts.length, 1);
    assert.equal(overview.websitePages.length, 1);
    assert.equal(overview.otaLocalizations.length, 1);
    assert.equal(overview.groupSalesLeads.length, 1);
    assert.equal(overview.pipelineRollup.byCurrency[0]?.currencyCode, "CHF");
    assert.equal(
      overview.pipelineRollup.byCurrency[0]?.weightedProjectedMinor,
      "2160000",
    );
    return { rate, feed };
  });

  // DB-level fail-closed CHECK constraint forbids enabling live production metasearch/GDS feeds.
  await assert.rejects(
    () =>
      ownerPool.query(
        "UPDATE metasearch_feed_profiles SET live_production_enabled=true WHERE id=$1",
        [created.feed.id],
      ),
    /check constraint/i,
  );

  // Strict RLS tenant isolation: Tenant B sees ZERO records from Tenant A across all 8 S5-3 tables.
  await transaction(tB.userId, async (db) => {
    const cross = await getDistributionGrowthOverview(db, tA.propId);
    assert.equal(cross.contractedRates.length, 0);
    assert.equal(cross.feedProfiles.length, 0);
    assert.equal(cross.parityChecks.length, 0);
    assert.equal(cross.campaigns.length, 0);
    assert.equal(cross.abandonedCarts.length, 0);
    assert.equal(cross.websitePages.length, 0);
    assert.equal(cross.otaLocalizations.length, 0);
    assert.equal(cross.groupSalesLeads.length, 0);
  });
});
