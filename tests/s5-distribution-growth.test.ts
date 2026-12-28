import test from "node:test";
import assert from "node:assert/strict";
import {
  buildPropertySeoJsonLd,
  computeCampaignRoasAndFunnel,
  computeGroupPipelineRollup,
  computeOtaContentHealthScore,
  evaluatePriceParity,
} from "../lib/s5/distribution-growth-service";

test("K-04 price parity evaluator detects exact match, minor drift, violation, and content ineligibility", () => {
  const exact = evaluatePriceParity({
    feedPriceMinor: BigInt(10000),
    landingPagePriceMinor: BigInt(10000),
    contentComplete: true,
  });
  assert.equal(exact.parityStatus, "match");
  assert.equal(exact.eligibilityStatus, "eligible");
  assert.equal(exact.varianceBps, 0);

  const minor = evaluatePriceParity({
    feedPriceMinor: BigInt(10000),
    landingPagePriceMinor: BigInt(10150),
    contentComplete: true,
  });
  assert.equal(minor.parityStatus, "minor_drift");
  assert.equal(minor.eligibilityStatus, "warning");
  assert.equal(minor.varianceBps, 150);

  const violation = evaluatePriceParity({
    feedPriceMinor: BigInt(10000),
    landingPagePriceMinor: BigInt(11200),
    contentComplete: true,
  });
  assert.equal(violation.parityStatus, "parity_violation");
  assert.equal(violation.eligibilityStatus, "ineligible");

  const incomplete = evaluatePriceParity({
    feedPriceMinor: BigInt(10000),
    landingPagePriceMinor: BigInt(10000),
    contentComplete: false,
  });
  assert.equal(incomplete.parityStatus, "match");
  assert.equal(incomplete.eligibilityStatus, "ineligible");
});

test("K-05/K-06 campaign ROAS and conversion funnel metrics compute deterministically", () => {
  const m = computeCampaignRoasAndFunnel({
    spendMinor: BigInt(50000),
    attributedRevenueMinor: BigInt(225000),
    impressions: 10000,
    clicks: 500,
    bookingStarts: 80,
    confirmedBookings: 20,
  });
  assert.equal(m.roas, 4.5);
  assert.equal(m.ctrPct, 5);
  assert.equal(m.startRatePct, 16);
  assert.equal(m.bookingConversionPct, 4);
  assert.equal(m.cartCompletionPct, 25);
  assert.equal(m.cpaMinor, "2500");

  const zeroSpend = computeCampaignRoasAndFunnel({
    spendMinor: BigInt(0),
    attributedRevenueMinor: BigInt(0),
    impressions: 0,
    clicks: 0,
    bookingStarts: 0,
    confirmedBookings: 0,
  });
  assert.equal(zeroSpend.roas, null);
  assert.equal(zeroSpend.cpaMinor, null);
});

test("K-07 SEO JSON-LD builder emits valid Schema.org LodgingBusiness metadata and AI-search summary", () => {
  const out = buildPropertySeoJsonLd({
    propertyName: "Wayanad Canopy Lodge",
    schemaType: "Resort",
    pageTitle: "Eco Treehouses & Valley Suites",
    metaDescription: "Book direct at Wayanad Canopy Lodge in Kerala.",
    city: "Wayanad",
    countryCode: "IN",
    currencyCode: "INR",
    locale: "en-IN",
    slug: "direct-stays",
    roomCategoryNames: ["Canopy Villa", "Forest Suite"],
  });
  assert.equal(out.jsonLd["@context"], "https://schema.org");
  assert.equal(out.jsonLd["@type"], "Resort");
  assert.equal(out.jsonLd.currenciesAccepted, "INR");
  assert.equal(out.jsonLd.makesOffer.length, 2);
  assert.match(out.aiSearchSummary, /Wayanad Canopy Lodge/);
  assert.match(out.aiSearchSummary, /Canopy Villa/);
});

test("K-08 OTA content localization health score rewards complete listings and flags gaps", () => {
  const strong = computeOtaContentHealthScore({
    localizedTitle: "Wayanad Canopy Lodge — Rainforest Retreat",
    localizedDescription:
      "Surrounded by misty spice plantations, our sustainably crafted treehouses and valley villas offer curated guided hikes, local cuisine, and serene mountain views.",
    amenityHighlights: [
      "Free Wi-Fi",
      "Infinity Pool",
      "Organic Breakfast",
      "EV Charging",
    ],
    photoCount: 12,
    locale: "en-US",
  });
  assert.equal(strong.healthScore, 100);
  assert.deepEqual(strong.findings, []);

  const weak = computeOtaContentHealthScore({
    localizedTitle: "Lodge",
    localizedDescription: "Short text.",
    amenityHighlights: [],
    photoCount: 1,
    locale: "english",
  });
  assert.ok(weak.healthScore < 30);
  assert.ok(weak.findings.length >= 4);
});

test("K-09 group sales pipeline rollup preserves multi-currency isolation (D-010)", () => {
  const rollup = computeGroupPipelineRollup([
    {
      currencyCode: "USD",
      projectedRevenueMinor: BigInt(1000000),
      winProbabilityPct: 50,
      pipelineStage: "proposal_sent",
      roomNightsRequested: 40,
      assignedSalesUserId: "user-a",
    },
    {
      currencyCode: "USD",
      projectedRevenueMinor: BigInt(600000),
      winProbabilityPct: 100,
      pipelineStage: "won",
      roomNightsRequested: 25,
      assignedSalesUserId: "user-a",
    },
    {
      currencyCode: "EUR",
      projectedRevenueMinor: BigInt(400000),
      winProbabilityPct: 80,
      pipelineStage: "lost",
      roomNightsRequested: 20,
      assignedSalesUserId: "user-b",
    },
  ]);
  assert.equal(rollup.byCurrency.length, 2);
  const usd = rollup.byCurrency.find((c) => c.currencyCode === "USD");
  const eur = rollup.byCurrency.find((c) => c.currencyCode === "EUR");
  assert.ok(usd && eur);
  assert.equal(usd.totalProjectedMinor, "1600000");
  assert.equal(usd.weightedProjectedMinor, "1100000");
  assert.equal(usd.wonMinor, "600000");
  assert.equal(eur.totalProjectedMinor, "0");
  assert.equal(eur.weightedProjectedMinor, "0");
  assert.equal(rollup.stageCounts.won, 1);
  assert.equal(rollup.stageCounts.lost, 1);
});
