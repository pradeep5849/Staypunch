// ─── India Two-Slab Hotel GST Guardrails, ₹7,500 Cliff Detector, Specified Premises FY & SAC/E-Invoicing Readiness (BP-T03, BP-T12) ───
//
// IMPORTANT REGULATORY NOTICE:
// Rules reflect published Indian GST guidance as of December 2026 citing:
// - Notification No. 04/2022-CT(R) (effective 18 Jul 2022: abolished <=₹1,000 exemption)
// - Notification No. 15/2025-CT(R) (effective 22 Sep 2025: 5% <=₹7,500/night without ITC; 18% >₹7,500/night with ITC)
// - Notification No. 06/2026-CT(R) (effective 1 Nov 2026: narrow same-line ITC exception on rooms bought from another hotel)
// All tax configurations remain effective-dated and configurable per property (G-08) and require formal
// Chartered Accountant sign-off prior to commercial tax filing.

import type { TaxRuleInput } from "./pricing-engine";

export const INDIA_GST_CLIFF_BASE_THRESHOLD_MINOR = BigInt(750_000); // ₹7,500.00 in paise
export const INDIA_GST_CLIFF_UPPER_BAND_MINOR = BigInt(885_000); // ₹8,850.00 in paise
export const INDIA_EINVOICE_TURNOVER_THRESHOLD_MINOR = BigInt(5_000_000_000); // ₹5,00,00,000.00 (₹5 crore) in paise

export const INDIA_ACCOMMODATION_SAC_CODES = [
  {
    code: "996311",
    label:
      "Room or unit accommodation services (hotels, inns, guesthouses, clubs)",
  },
  { code: "996312", label: "Camp site services" },
  { code: "996313", label: "Recreational and vacation camp services" },
  { code: "996329", label: "Other accommodation services" },
] as const;

export const INDIA_RESTAURANT_SAC_CODE = "996331";

export type IndiaGstSlabEvaluation = {
  effectiveDate: string;
  nightlyValueOfSupplyMinor: bigint;
  gstRateBps: number; // 500 (5%) or 1800 (18%) (or 1200 for historical pre-22 Sep 2025)
  cgstBps: number;
  sgstBps: number;
  gstAmountMinor: bigint;
  grossAmountMinor: bigint;
  hotelItcTreatment:
    | "not_available"
    | "narrow_same_line_itc_only"
    | "available_subject_to_sec_16_17";
  basisReference: string;
};

function mulBpsHalfUp(amountMinor: bigint, bps: number): bigint {
  if (amountMinor <= BigInt(0) || bps <= 0) return BigInt(0);
  return (amountMinor * BigInt(bps) + BigInt(5000)) / BigInt(10000);
}

/**
 * Evaluates India per-unit per-night hotel accommodation GST slab strictly on actual
 * Value of Supply (after eligible discounts + extra beds billed with the room).
 * Never hardcodes a 0% slab for <=₹1,000 (exemption ended 18 Jul 2022).
 */
export function evaluateIndiaAccommodationGstSlab(
  nightlyValueOfSupplyMinor: bigint,
  stayDateIso: string,
): IndiaGstSlabEvaluation {
  const safeVal =
    nightlyValueOfSupplyMinor > BigInt(0)
      ? nightlyValueOfSupplyMinor
      : BigInt(0);
  let gstRateBps: number;
  let hotelItcTreatment: IndiaGstSlabEvaluation["hotelItcTreatment"];
  let basisReference: string;

  if (safeVal > INDIA_GST_CLIFF_BASE_THRESHOLD_MINOR) {
    gstRateBps = 1800;
    hotelItcTreatment = "available_subject_to_sec_16_17";
    basisReference =
      "Above ₹7,500/night Value of Supply (18% GST = 9% CGST + 9% SGST; CA verification advised)";
  } else if (stayDateIso < "2025-09-22") {
    gstRateBps = 1200;
    hotelItcTreatment = "available_subject_to_sec_16_17";
    basisReference =
      "Historical period 18 Jul 2022 – 21 Sep 2025 (Notif. 03/2022 & 04/2022-CT(R), superseded)";
  } else if (stayDateIso < "2026-11-01") {
    gstRateBps = 500;
    hotelItcTreatment = "not_available";
    basisReference =
      "Effective 22 Sep 2025 – 31 Oct 2026 (Notif. 15/2025-CT(R): 5% without hotel ITC)";
  } else {
    gstRateBps = 500;
    hotelItcTreatment = "narrow_same_line_itc_only";
    basisReference =
      "Effective 1 Nov 2026 onwards (Notif. 06/2026-CT(R): 5% with narrow same-line ITC exception — confirm exact Gazette text with CA)";
  }

  const gstAmountMinor = mulBpsHalfUp(safeVal, gstRateBps);
  const cgstBps = Math.floor(gstRateBps / 2);
  const sgstBps = gstRateBps - cgstBps;
  return {
    effectiveDate: stayDateIso,
    nightlyValueOfSupplyMinor: safeVal,
    gstRateBps,
    cgstBps,
    sgstBps,
    gstAmountMinor,
    grossAmountMinor: safeVal + gstAmountMinor,
    hotelItcTreatment,
    basisReference,
  };
}

/**
 * Builds an effective-dated TaxRuleInput array matching the India 2-slab hotel GST model
 * (no 0% <=₹1,000 slab; 5% <=₹7,500; 18% >₹7,500) for deterministic pricing engine evaluation.
 */
export function buildIndiaHotelGstTaxRules(
  effectiveFrom = "2025-09-22",
): TaxRuleInput[] {
  return [
    {
      id: "india-hotel-gst-2slab",
      code: "IN_GST_ACCOM",
      name: "India Hotel Accommodation GST (5% <=₹7,500 / 18% >₹7,500)",
      taxType: "tiered_percentage_bps",
      rateValue: BigInt(0),
      tiers: [
        {
          minNightlyMinor: BigInt(0),
          maxNightlyMinor: INDIA_GST_CLIFF_BASE_THRESHOLD_MINOR,
          rateBps: 500,
        },
        {
          minNightlyMinor: INDIA_GST_CLIFF_BASE_THRESHOLD_MINOR + BigInt(1),
          maxNightlyMinor: null,
          rateBps: 1800,
        },
      ],
      inclusionMode: "exclusive",
      isCompound: false,
      calculationOrder: 10,
      roundingMode: "half_up",
      effectiveFrom,
      effectiveTo: null,
      version: 1,
    },
  ];
}

export type GstCliffCheckResult = {
  inCliffZone: boolean;
  currencyCode: string;
  baseNightlyMinor: bigint;
  gstRateBps: number;
  grossNightlyMinor: bigint;
  cliffJumpDeltaMinor: bigint; // difference vs ₹7,500.00 @ 5% = ₹7,875.00 gross
  warning: string | null;
  suggestedSafeCapMinor: bigint | null;
};

/**
 * ₹7,500 India GST-Cliff Guardrail (BP-T03):
 * Moving base rate by ₹1 from ₹7,500.00 (₹7,875.00 gross @ 5%) to ₹7,501.00 (₹8,851.18 gross @ 18%)
 * jumps the guest bill by ₹976.18. Flags ANY post-markup or AI-suggested INR nightly rate whose
 * base OR gross lands in ₹7,501.00–₹8,850.00 (or crosses ₹7,500.01 base into the 18% cliff).
 */
export function evaluateIndiaGstCliffGuardrail(input: {
  currencyCode: string;
  nightlyBaseMinor: bigint;
  stayDateIso?: string;
  contextLabel?: string;
}): GstCliffCheckResult {
  const currency = input.currencyCode.toUpperCase();
  const stayDate = input.stayDateIso ?? "2026-12-30";
  if (currency !== "INR") {
    return {
      inCliffZone: false,
      currencyCode: currency,
      baseNightlyMinor: input.nightlyBaseMinor,
      gstRateBps: 0,
      grossNightlyMinor: input.nightlyBaseMinor,
      cliffJumpDeltaMinor: BigInt(0),
      warning: null,
      suggestedSafeCapMinor: null,
    };
  }

  const slab = evaluateIndiaAccommodationGstSlab(
    input.nightlyBaseMinor,
    stayDate,
  );
  const thresholdGross = BigInt(787_500); // ₹7,500 * 1.05 = ₹7,875.00
  const baseInCliff =
    input.nightlyBaseMinor > INDIA_GST_CLIFF_BASE_THRESHOLD_MINOR &&
    input.nightlyBaseMinor <= INDIA_GST_CLIFF_UPPER_BAND_MINOR;
  const grossInCliff =
    slab.grossAmountMinor > INDIA_GST_CLIFF_BASE_THRESHOLD_MINOR &&
    slab.grossAmountMinor <= INDIA_GST_CLIFF_UPPER_BAND_MINOR;

  const cliffJumpDeltaMinor =
    slab.grossAmountMinor > thresholdGross
      ? slab.grossAmountMinor - thresholdGross
      : BigInt(0);

  if (baseInCliff) {
    const baseRupees = (Number(input.nightlyBaseMinor) / 100).toFixed(2);
    const grossRupees = (Number(slab.grossAmountMinor) / 100).toFixed(2);
    const jumpRupees = (Number(cliffJumpDeltaMinor) / 100).toFixed(2);
    const label = input.contextLabel ? `[${input.contextLabel}] ` : "";
    return {
      inCliffZone: true,
      currencyCode: currency,
      baseNightlyMinor: input.nightlyBaseMinor,
      gstRateBps: slab.gstRateBps,
      grossNightlyMinor: slab.grossAmountMinor,
      cliffJumpDeltaMinor,
      warning: `${label}India ₹7,500 GST-cliff warning: nightly base ₹${baseRupees} crosses ₹7,500.00 into the 18% GST slab (gross ₹${grossRupees}, +₹${jumpRupees} above ₹7,875.00 gross at ₹7,500 base). Consider capping base at ₹7,500.00 or pricing above ₹8,850.00.`,
      suggestedSafeCapMinor: INDIA_GST_CLIFF_BASE_THRESHOLD_MINOR,
    };
  }

  if (
    grossInCliff &&
    input.nightlyBaseMinor <= INDIA_GST_CLIFF_BASE_THRESHOLD_MINOR
  ) {
    const baseRupees = (Number(input.nightlyBaseMinor) / 100).toFixed(2);
    const grossRupees = (Number(slab.grossAmountMinor) / 100).toFixed(2);
    const label = input.contextLabel ? `[${input.contextLabel}] ` : "";
    return {
      inCliffZone: true,
      currencyCode: currency,
      baseNightlyMinor: input.nightlyBaseMinor,
      gstRateBps: slab.gstRateBps,
      grossNightlyMinor: slab.grossAmountMinor,
      cliffJumpDeltaMinor,
      warning: `${label}India ₹7,500 GST-cliff proximity alert: nightly base ₹${baseRupees} (gross ₹${grossRupees} @ 5%) is close to the ₹7,500.00 threshold — adding an OTA markup or extra bed billed with the room will trigger the 18% slab (+₹976.18 gross cliff).`,
      suggestedSafeCapMinor: INDIA_GST_CLIFF_BASE_THRESHOLD_MINOR,
    };
  }

  return {
    inCliffZone: false,
    currencyCode: currency,
    baseNightlyMinor: input.nightlyBaseMinor,
    gstRateBps: slab.gstRateBps,
    grossNightlyMinor: slab.grossAmountMinor,
    cliffJumpDeltaMinor: BigInt(0),
    warning: null,
    suggestedSafeCapMinor: null,
  };
}

/**
 * Evaluates a multi-night split-rate stay under India per-night Value of Supply rules
 * (discounts deducted per night; extra beds billed with room included in that night's value).
 */
export function evaluateIndiaSplitRateStayGst(
  nights: Array<{
    stayDate: string;
    roomRateAfterDiscountMinor: bigint;
    extraBedWithRoomMinor?: bigint;
  }>,
): {
  totalTaxableMinor: bigint;
  totalGstMinor: bigint;
  totalGrossMinor: bigint;
  hasMixedTariffSlabs: boolean;
  exceedsSpecifiedPremisesThreshold: boolean;
  nightlyBreakdown: Array<IndiaGstSlabEvaluation & { stayDate: string }>;
} {
  let totalTaxableMinor = BigInt(0);
  let totalGstMinor = BigInt(0);
  let totalGrossMinor = BigInt(0);
  const slabsSeen = new Set<number>();
  let exceedsSpecifiedPremisesThreshold = false;
  const nightlyBreakdown: Array<IndiaGstSlabEvaluation & { stayDate: string }> =
    [];

  for (const n of nights) {
    const valueOfSupply =
      n.roomRateAfterDiscountMinor + (n.extraBedWithRoomMinor ?? BigInt(0));
    const evalRes = evaluateIndiaAccommodationGstSlab(
      valueOfSupply,
      n.stayDate,
    );
    totalTaxableMinor += evalRes.nightlyValueOfSupplyMinor;
    totalGstMinor += evalRes.gstAmountMinor;
    totalGrossMinor += evalRes.grossAmountMinor;
    slabsSeen.add(evalRes.gstRateBps);
    if (valueOfSupply > INDIA_GST_CLIFF_BASE_THRESHOLD_MINOR) {
      exceedsSpecifiedPremisesThreshold = true;
    }
    nightlyBreakdown.push({ ...evalRes, stayDate: n.stayDate });
  }

  return {
    totalTaxableMinor,
    totalGstMinor,
    totalGrossMinor,
    hasMixedTariffSlabs: slabsSeen.size > 1,
    exceedsSpecifiedPremisesThreshold,
    nightlyBreakdown,
  };
}

// ─── Specified Premises FY, B2B ITC Neutrality, Liquor Non-GST & E-Invoicing (BP-T12) ───

export interface IndiaPropertyGstProfile {
  specifiedPremisesFy: boolean; // true if >=1 room sold >₹7,500/night in prior FY
  hasMixedTariffRooms: boolean; // true if property sells both <=₹7,500 and >₹7,500 rooms
  aggregateAnnualTurnoverMinor: bigint;
  defaultAccommodationSac: string;
}

export interface IndiaGstComplianceAdvisory {
  restaurantGstRateBps: number; // 1800 if specifiedPremisesFy else 500
  restaurantItcEligible: boolean;
  liquorOutsideGst: true;
  eInvoicingRequired: boolean; // turnover > ₹5 crore
  commonItcReversalAdvisory: string | null;
  b2bGstinPolicyNote: string;
  placeOfSupplyRuleNote: string;
  caVerificationNotice: string;
}

export function evaluateIndiaPropertyGstAdvisory(
  profile: IndiaPropertyGstProfile,
): IndiaGstComplianceAdvisory {
  const restaurantGstRateBps = profile.specifiedPremisesFy ? 1800 : 500;
  const eInvoicingRequired =
    profile.aggregateAnnualTurnoverMinor >
    INDIA_EINVOICE_TURNOVER_THRESHOLD_MINOR;

  return {
    restaurantGstRateBps,
    restaurantItcEligible: profile.specifiedPremisesFy,
    liquorOutsideGst: true,
    eInvoicingRequired,
    commonItcReversalAdvisory: profile.hasMixedTariffRooms
      ? "Mixed-tariff property sells both <=₹7,500 (5% no/narrow ITC) and >₹7,500 (18% with ITC) rooms: track proportionate common-ITC reversal under CGST Rules 42/43 with your CA."
      : null,
    b2bGstinPolicyNote:
      "Capture recipient B2B GSTIN cleanly on BOTH 5% and 18% tax invoices without presuming recipient ITC eligibility (secondary tax guides disagree on corporate 5% ITC).",
    placeOfSupplyRuleNote:
      "Hotel accommodation defaults to property-location place of supply (CGST + SGST even for out-of-state corporates; verify IGST Section 12(3) edge cases with your CA).",
    caVerificationNotice:
      "Verify Notification No. 06/2026-CT(R), Specified Premises declarations, and e-invoicing (IRN + QR) applicability with your Chartered Accountant before statutory filing.",
  };
}
