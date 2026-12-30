import test from "node:test";
import assert from "node:assert/strict";
import {
  buildIndiaHotelGstTaxRules,
  evaluateIndiaAccommodationGstSlab,
  evaluateIndiaGstCliffGuardrail,
  evaluateIndiaPropertyGstAdvisory,
  evaluateIndiaSplitRateStayGst,
  INDIA_ACCOMMODATION_SAC_CODES,
} from "../lib/s1b/gst-guardrails";
import { evaluateFormIIIReadiness } from "../lib/s2/form-iii-readiness";
import {
  evaluateDpdpGrievanceSla,
  evaluateDpdpMinorProtection,
  evaluateHighValuePaymentRail,
  recommendSaasRecurringBillingRail,
} from "../lib/s2/dpdp-compliance";

test("BP-T03: India 2-slab GST never hardcodes 0% <=₹1,000, evaluates exact ₹23,680 split-rate stay, and flags ₹7,501–₹8,850 GST cliff (+₹976.18)", () => {
  // Low-value room ₹900/night is 5% GST (NOT 0% exempt; exemption ended 18 Jul 2022)
  const lowRoom = evaluateIndiaAccommodationGstSlab(
    BigInt(90_000),
    "2026-12-30",
  );
  assert.equal(lowRoom.gstRateBps, 500);
  assert.equal(lowRoom.gstAmountMinor, BigInt(4_500));

  // Discounted suite ₹9,000 -> ₹7,000 pays 5% = ₹350 GST
  const discounted = evaluateIndiaAccommodationGstSlab(
    BigInt(700_000),
    "2026-12-30",
  );
  assert.equal(discounted.gstRateBps, 500);
  assert.equal(discounted.gstAmountMinor, BigInt(35_000));

  // Exact Blueprint Page 10–11 3-night split stay: 2x₹6,500 @ 5% + 1x₹8,500 @ 18% = ₹21,500 + ₹2,180 = ₹23,680 gross
  const split = evaluateIndiaSplitRateStayGst([
    { stayDate: "2027-01-10", roomRateAfterDiscountMinor: BigInt(650_000) },
    { stayDate: "2027-01-11", roomRateAfterDiscountMinor: BigInt(650_000) },
    { stayDate: "2027-01-12", roomRateAfterDiscountMinor: BigInt(850_000) },
  ]);
  assert.equal(split.totalTaxableMinor, BigInt(2_150_000));
  assert.equal(split.totalGstMinor, BigInt(218_000));
  assert.equal(split.totalGrossMinor, BigInt(2_368_000));
  assert.equal(split.hasMixedTariffSlabs, true);
  assert.equal(split.exceedsSpecifiedPremisesThreshold, true);

  // Extra bed billed with room counts toward nightly Value of Supply (₹7,000 + ₹800 = ₹7,800 -> 18%)
  const withExtraBed = evaluateIndiaSplitRateStayGst([
    {
      stayDate: "2027-01-15",
      roomRateAfterDiscountMinor: BigInt(700_000),
      extraBedWithRoomMinor: BigInt(80_000),
    },
  ]);
  assert.equal(withExtraBed.nightlyBreakdown[0].gstRateBps, 1800);

  // ₹7,500.00 -> ₹7,501.00 cliff jump = +₹976.18 gross!
  const cliff7501 = evaluateIndiaGstCliffGuardrail({
    currencyCode: "INR",
    nightlyBaseMinor: BigInt(750_100),
    contextLabel: "Booking.com +15%",
  });
  assert.equal(cliff7501.inCliffZone, true);
  assert.equal(cliff7501.grossNightlyMinor, BigInt(885_118));
  assert.equal(cliff7501.cliffJumpDeltaMinor, BigInt(97_618));
  assert.match(cliff7501.warning!, /976\.18/);

  // Naive +15% OTA markup on ₹6,800 -> ₹7,820 base lands in cliff zone!
  const otaCliff = evaluateIndiaGstCliffGuardrail({
    currencyCode: "INR",
    nightlyBaseMinor: BigInt(782_000),
  });
  assert.equal(otaCliff.inCliffZone, true);
  assert.equal(otaCliff.grossNightlyMinor, BigInt(922_760));

  // Non-INR currencies are unaffected
  const usd = evaluateIndiaGstCliffGuardrail({
    currencyCode: "USD",
    nightlyBaseMinor: BigInt(782_000),
  });
  assert.equal(usd.inCliffZone, false);

  // Preset builds 2 tiers with 500 bps & 1800 bps (no 0% tier)
  const rules = buildIndiaHotelGstTaxRules();
  assert.equal(rules[0].tiers.length, 2);
  assert.equal(rules[0].tiers[0].rateBps, 500);
  assert.equal(rules[0].tiers[1].rateBps, 1800);
});

test("BP-T12: Specified Premises FY shifts restaurant GST 5%->18%, flags mixed-tariff ITC, keeps liquor outside GST, neutral B2B GSTIN, and ₹5Cr e-invoicing readiness", () => {
  assert.ok(INDIA_ACCOMMODATION_SAC_CODES.some((s) => s.code === "996311"));
  assert.ok(INDIA_ACCOMMODATION_SAC_CODES.some((s) => s.code === "996312"));

  const nonSpec = evaluateIndiaPropertyGstAdvisory({
    specifiedPremisesFy: false,
    hasMixedTariffRooms: false,
    aggregateAnnualTurnoverMinor: BigInt(3_000_000_000), // ₹3 Cr
    defaultAccommodationSac: "996311",
  });
  assert.equal(nonSpec.restaurantGstRateBps, 500);
  assert.equal(nonSpec.eInvoicingRequired, false);
  assert.equal(nonSpec.liquorOutsideGst, true);

  const spec = evaluateIndiaPropertyGstAdvisory({
    specifiedPremisesFy: true,
    hasMixedTariffRooms: true,
    aggregateAnnualTurnoverMinor: BigInt(6_000_000_000), // ₹6 Cr (> ₹5 Cr)
    defaultAccommodationSac: "996311",
  });
  assert.equal(spec.restaurantGstRateBps, 1800);
  assert.equal(spec.eInvoicingRequired, true);
  assert.ok(spec.commonItcReversalAdvisory);
  assert.match(spec.b2bGstinPolicyNote, /BOTH 5% and 18%/);
});

test("BP-T13: Form III (formerly Form C) auto-flags foreign passports & OCI cardholders, runs dual 24h arrival/departure SLA alerts (12h/18h/22h/overdue), checkout prompt & 1-year retention", () => {
  const arrival = "2027-01-10T10:00:00.000Z";
  const ociRecord = {
    guestId: "g-oci-1",
    fullName: "Meera Nair",
    nationalityCountryCode: "GB",
    isOciCardholder: true,
    passportNumber: "GB99887766",
    visaOrOciNumber: "OCI-A123456",
    indiaPhoneNumber: "+919876543210",
    photoCaptured: true,
    arrivedFromPlace: "London Heathrow",
    nextDestinationPlace: "Kochi",
    arrivalAtIso: arrival,
    departureAtIso: "2027-01-12T06:00:00.000Z",
  };

  // At T+13h -> warn_12h
  const at13h = evaluateFormIIIReadiness(
    ociRecord,
    new Date("2027-01-10T23:00:00.000Z"),
  );
  assert.equal(at13h.reportable, true);
  assert.equal(at13h.arrivalClock?.alertLevel, "warn_12h");
  assert.ok(at13h.checkoutSoftWarning);
  assert.equal(at13h.missingRequiredFields.length, 0);

  // At T+19h -> urgent_18h; at T+22.5h -> critical_22h; at T+25h -> overdue_24h
  assert.equal(
    evaluateFormIIIReadiness(ociRecord, new Date("2027-01-11T05:00:00.000Z"))
      .arrivalClock?.alertLevel,
    "urgent_18h",
  );
  assert.equal(
    evaluateFormIIIReadiness(ociRecord, new Date("2027-01-11T08:30:00.000Z"))
      .arrivalClock?.alertLevel,
    "critical_22h",
  );
  assert.equal(
    evaluateFormIIIReadiness(ociRecord, new Date("2027-01-11T11:00:00.000Z"))
      .arrivalClock?.alertLevel,
    "overdue_24h",
  );

  // Departure clock runs independently within 24h of checkout
  const depCheck = evaluateFormIIIReadiness(
    { ...ociRecord, arrivalFiledAtIso: "2027-01-10T12:00:00.000Z" },
    new Date("2027-01-13T04:30:00.000Z"), // 22.5h after checkout
  );
  assert.equal(depCheck.arrivalClock?.alertLevel, "completed");
  assert.equal(depCheck.departureClock?.alertLevel, "critical_22h");

  // Indian non-OCI citizen is NOT reportable
  const indianRes = evaluateFormIIIReadiness({
    ...ociRecord,
    nationalityCountryCode: "IN",
    isOciCardholder: false,
  });
  assert.equal(indianRes.reportable, false);

  // Nepal guest carries local FRRO written confirmation advisory
  const nepalRes = evaluateFormIIIReadiness({
    ...ociRecord,
    nationalityCountryCode: "NP",
    isOciCardholder: false,
  });
  assert.equal(nepalRes.reportable, true);
  assert.ok(nepalRes.nepalBhutanAdvisory);
});

test("BP-T04 & BP-T14: DPDP minor protection (<18 blocks marketing), <=90d grievance SLA preserving statutory GST/Form III holds, and high-value NEFT/RTGS >₹1L + AutoPay/e-NACH rails", () => {
  const minor = evaluateDpdpMinorProtection({
    dateOfBirthIso: "2012-06-01",
    verifiableGuardianConsentRecorded: false,
    asOfDateIso: "2026-12-30",
  });
  assert.equal(minor.isMinorUnder18, true);
  assert.equal(minor.marketingAndTrackingBlocked, true);
  assert.equal(minor.verifiableGuardianConsentRequired, true);

  const adult = evaluateDpdpMinorProtection({
    dateOfBirthIso: "1992-06-01",
    asOfDateIso: "2026-12-30",
  });
  assert.equal(adult.isMinorUnder18, false);
  assert.equal(adult.marketingAndTrackingBlocked, false);

  const sla = evaluateDpdpGrievanceSla({
    submittedAtIso: "2026-12-01T00:00:00.000Z",
    hasGstInvoices: true,
    hasActiveFormIIIRecord: true,
    nowUtc: new Date("2026-12-30T00:00:00.000Z"),
  });
  assert.equal(sla.overdue, false);
  assert.equal(sla.daysRemaining, 61);
  assert.equal(sla.statutoryHoldsPreserved.length, 2);

  // High-value wedding deposit ₹2,50,000 -> recommend NEFT/RTGS to avoid UPI ₹1L ceiling & ~2.36% fees
  const weddingRail = evaluateHighValuePaymentRail({
    currencyCode: "INR",
    amountMinor: BigInt(25_000_000),
  });
  assert.equal(weddingRail.recommendedRail, "neft_rtgs_bank_transfer");
  assert.equal(weddingRail.exceedsStandardUpiCeiling, true);
  assert.equal(weddingRail.estimatedGatewayFeeSavedMinor, BigInt(590_000)); // ₹5,900 saved

  // SaaS recurring billing rail selector
  assert.equal(
    recommendSaasRecurringBillingRail({
      currencyCode: "INR",
      amountMinor: BigInt(450_000),
    }).rail,
    "upi_autopay",
  );
  assert.equal(
    recommendSaasRecurringBillingRail({
      currencyCode: "INR",
      amountMinor: BigInt(4_800_000),
    }).rail,
    "e_nach",
  );
});
