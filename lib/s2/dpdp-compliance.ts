// ─── DPDP Act 2023 & DPDP Rules 2025 Readiness + High-Value NEFT/RTGS & SaaS Billing Rail Guidance (BP-T04, BP-T14) ───
//
// Readiness Target: 12 May 2027 (core Data Fiduciary obligations under DPDP Rules, 2025; no small-business exemption).
// Legal Notice: All DPDP privacy notices, grievance workflows, and DPAs require formal Indian legal counsel sign-off.

export const DPDP_COMMENCEMENT_DEADLINE_ISO = "2027-05-12";
export const DPDP_GRIEVANCE_MAX_RESPONSE_DAYS = 90;
export const DPDP_AUDIT_LOG_MIN_RETENTION_DAYS = 365;
export const UPI_STANDARD_CEILING_INR_MINOR = BigInt(10_000_000); // ₹1,00,000.00 in paise
export const UPI_AUTOPAY_STANDARD_CEILING_INR_MINOR = BigInt(1_500_000); // ₹15,000.00 in paise
export const ENACH_CEILING_INR_MINOR = BigInt(100_000_000); // ₹10,00,000.00 in paise

export interface MinorConsentCheckResult {
  isMinorUnder18: boolean;
  ageYears: number | null;
  marketingAndTrackingBlocked: boolean;
  verifiableGuardianConsentRequired: boolean;
  reason: string;
}

/**
 * Evaluates India DPDP Rules 2025 under-18 child protection rules:
 * Guests under age 18 require verifiable parental/guardian consent AND strictly prohibit
 * behavioral tracking, targeted advertising, and automated marketing outreach.
 */
export function evaluateDpdpMinorProtection(input: {
  dateOfBirthIso: string | null | undefined;
  verifiableGuardianConsentRecorded?: boolean;
  asOfDateIso?: string;
}): MinorConsentCheckResult {
  if (!input.dateOfBirthIso) {
    return {
      isMinorUnder18: false,
      ageYears: null,
      marketingAndTrackingBlocked: false,
      verifiableGuardianConsentRequired: false,
      reason: "Date of birth not supplied; adult consent rules apply.",
    };
  }
  const dob = new Date(`${input.dateOfBirthIso}T00:00:00Z`);
  const ref = input.asOfDateIso
    ? new Date(`${input.asOfDateIso}T00:00:00Z`)
    : new Date();
  let age = ref.getUTCFullYear() - dob.getUTCFullYear();
  const monthDiff = ref.getUTCMonth() - dob.getUTCMonth();
  if (
    monthDiff < 0 ||
    (monthDiff === 0 && ref.getUTCDate() < dob.getUTCDate())
  ) {
    age -= 1;
  }
  if (age < 18) {
    return {
      isMinorUnder18: true,
      ageYears: Math.max(0, age),
      marketingAndTrackingBlocked: true, // Always blocked under DPDP for <18 (zero behavioral tracking / targeted ads)
      verifiableGuardianConsentRequired:
        !input.verifiableGuardianConsentRecorded,
      reason: input.verifiableGuardianConsentRecorded
        ? `Minor guest (age ${Math.max(0, age)}): verifiable guardian consent recorded; marketing, targeted ads, and behavioral tracking remain permanently blocked under DPDP Rules 2025.`
        : `Minor guest (age ${Math.max(0, age)}): verifiable parental/guardian consent required before processing; all marketing, WhatsApp campaigns, and behavioral tracking are strictly blocked.`,
    };
  }
  return {
    isMinorUnder18: false,
    ageYears: age,
    marketingAndTrackingBlocked: false,
    verifiableGuardianConsentRequired: false,
    reason: `Adult guest (age ${age}).`,
  };
}

export interface GrievanceSlaEvaluation {
  submittedAtIso: string;
  dueByIso: string;
  daysRemaining: number;
  overdue: boolean;
  statutoryHoldsPreserved: string[];
}

/**
 * Evaluates DPDP <=90-day Data Principal rights/grievance response deadline while
 * documenting statutory retention holds (GST invoices & 1-year Form III records)
 * that must be preserved during anonymization/erasure requests.
 */
export function evaluateDpdpGrievanceSla(input: {
  submittedAtIso: string;
  hasGstInvoices: boolean;
  hasActiveFormIIIRecord: boolean;
  nowUtc?: Date;
}): GrievanceSlaEvaluation {
  const submittedMs = new Date(input.submittedAtIso).getTime();
  const dueMs = submittedMs + DPDP_GRIEVANCE_MAX_RESPONSE_DAYS * 86_400_000;
  const nowMs = (input.nowUtc ?? new Date()).getTime();
  const daysRemaining = Math.ceil((dueMs - nowMs) / 86_400_000);
  const statutoryHoldsPreserved: string[] = [];
  if (input.hasGstInvoices) {
    statutoryHoldsPreserved.push(
      "GST Tax Invoices & Accounting Journals (statutory tax retention preserved while CRM profile identifiers are anonymized)",
    );
  }
  if (input.hasActiveFormIIIRecord) {
    statutoryHoldsPreserved.push(
      "Form III Foreign/OCI Guest Record (mandatory 1-year retention under Immigration & Foreigners Rules, 2025 Rule 17)",
    );
  }
  return {
    submittedAtIso: input.submittedAtIso,
    dueByIso: new Date(dueMs).toISOString(),
    daysRemaining,
    overdue: daysRemaining < 0,
    statutoryHoldsPreserved,
  };
}

export interface HighValuePaymentRailRecommendation {
  recommendedRail: "neft_rtgs_bank_transfer" | "standard_upi_or_card";
  exceedsStandardUpiCeiling: boolean;
  estimatedGatewayFeeSavedMinor: bigint;
  advisory: string;
}

/**
 * Evaluates Indian high-value payment rail selection (BP-T14):
 * Standard bank-account UPI carries a ₹1,00,000 per-transaction ceiling and standard
 * online payment gateways charge ~2.36% incl. GST. For large wedding, group, or banquet
 * deposits >₹1,00,000 INR, recommend NEFT/RTGS bank transfer payment links.
 */
export function evaluateHighValuePaymentRail(input: {
  currencyCode: string;
  amountMinor: bigint;
}): HighValuePaymentRailRecommendation {
  const currency = input.currencyCode.toUpperCase();
  if (
    currency === "INR" &&
    input.amountMinor > UPI_STANDARD_CEILING_INR_MINOR
  ) {
    const estFeeSaved =
      (input.amountMinor * BigInt(236) + BigInt(5000)) / BigInt(10000);
    return {
      recommendedRail: "neft_rtgs_bank_transfer",
      exceedsStandardUpiCeiling: true,
      estimatedGatewayFeeSavedMinor: estFeeSaved,
      advisory: `Amount exceeds the standard ₹1,00,000 UPI per-transaction limit. Recommend NEFT/RTGS bank-transfer payment link to avoid UPI ceilings and save ~₹${(Number(estFeeSaved) / 100).toFixed(2)} in ~2.36% gateway fees.`,
    };
  }
  return {
    recommendedRail: "standard_upi_or_card",
    exceedsStandardUpiCeiling: false,
    estimatedGatewayFeeSavedMinor: BigInt(0),
    advisory:
      "Eligible for standard UPI/card/netbanking once live PSP is certified and approved.",
  };
}

/**
 * Recommends recurring SaaS billing rail for StayPunch subscriptions (G-12, BP-T14):
 * UPI AutoPay for standard monthly plans <=₹15,000 INR; e-NACH for annual/chain plans >₹15,000 up to ₹10,00,000 INR.
 */
export function recommendSaasRecurringBillingRail(input: {
  currencyCode: string;
  amountMinor: bigint;
}): {
  rail: "upi_autopay" | "e_nach" | "invoice_neft_rtgs";
  reason: string;
} {
  const currency = input.currencyCode.toUpperCase();
  if (currency !== "INR") {
    return {
      rail: "invoice_neft_rtgs",
      reason:
        "Non-INR subscription uses international invoice/wire until multi-currency PSP is approved.",
    };
  }
  if (input.amountMinor <= UPI_AUTOPAY_STANDARD_CEILING_INR_MINOR) {
    return {
      rail: "upi_autopay",
      reason:
        "Monthly plan <=₹15,000 INR fits standard UPI AutoPay mandate ceiling.",
    };
  }
  if (input.amountMinor <= ENACH_CEILING_INR_MINOR) {
    return {
      rail: "e_nach",
      reason:
        "Annual/multi-property plan >₹15,000 INR exceeds standard UPI AutoPay mandate; use e-NACH (up to ₹10L).",
    };
  }
  return {
    rail: "invoice_neft_rtgs",
    reason:
      "Enterprise plan >₹10,00,000 INR exceeds e-NACH ceiling; use corporate NEFT/RTGS invoice.",
  };
}
