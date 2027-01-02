import {
  buildCheckoutInvoiceEventKey,
  queueRoutedEvent,
} from "../email/events";
import { randomBytes } from "node:crypto";
import type { PoolClient } from "pg";
import { z } from "zod";
import { audit } from "../db";
import { currencyMinorUnits, isValidIso4217Currency } from "../global/currency";
import { assertIsoDate, computeBusinessDate } from "../global/time";
import {
  postFolioLineItem,
  resolvePaymentAdapter,
  type PaymentProviderName,
  PAYMENT_PROVIDERS,
} from "../s2/payments-folio";
import { type Actor, HttpError } from "../security";

// ─── Pure Deterministic Accounting & India/Global Tax Helpers ─────────────────

const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const GSTIN_ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";

export function computeIndianGstinChecksum(prefix14: string): string {
  const clean = prefix14.trim().toUpperCase();
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const val = GSTIN_ALPHABET.indexOf(clean[i]);
    if (val < 0) throw new Error("Invalid character in GSTIN prefix");
    const factor = i % 2 === 0 ? 1 : 2;
    const product = val * factor;
    sum += Math.floor(product / 36) + (product % 36);
  }
  const checkIdx = (36 - (sum % 36)) % 36;
  return GSTIN_ALPHABET[checkIdx];
}

export function validateIndianGstin(rawGstin: string): {
  valid: boolean;
  normalized: string;
  stateCode: string | null;
  reason?: string;
} {
  const normalized = rawGstin.trim().toUpperCase();
  if (!GSTIN_REGEX.test(normalized)) {
    return {
      valid: false,
      normalized,
      stateCode: null,
      reason: "GSTIN must match 15-character Indian GST format",
    };
  }
  const stateNum = Number(normalized.slice(0, 2));
  if (stateNum < 1 || stateNum > 38) {
    return {
      valid: false,
      normalized,
      stateCode: null,
      reason: "Invalid Indian GST state code",
    };
  }
  const expectedCheck = computeIndianGstinChecksum(normalized.slice(0, 14));
  if (normalized[14] !== expectedCheck) {
    return {
      valid: false,
      normalized,
      stateCode: null,
      reason: "GSTIN checksum mismatch",
    };
  }
  return {
    valid: true,
    normalized,
    stateCode: normalized.slice(0, 2),
  };
}

export function computeIndianFiscalYear(isoDate: string): string {
  assertIsoDate(isoDate);
  const [yStr, mStr] = isoDate.split("-");
  const y = Number(yStr);
  const m = Number(mStr);
  const startYear = m >= 4 ? y : y - 1;
  const endYear = startYear + 1;
  return `FY${String(startYear).slice(-2)}${String(endYear).slice(-2)}`;
}

export function mulBpsHalfUp(amountMinor: bigint, bps: number): bigint {
  if (amountMinor <= BigInt(0) || bps <= 0) return BigInt(0);
  return (amountMinor * BigInt(bps) + BigInt(5000)) / BigInt(10000);
}

export type TaxLineCalculationInput = {
  taxableMinor: bigint;
  taxRateBps: number;
  taxJurisdiction: string;
  sellerStateCode?: string | null;
  placeOfSupplyState?: string | null;
  isExempt?: boolean;
  compoundTaxRateBps?: number;
};

export type TaxLineCalculationResult = {
  taxableMinor: bigint;
  cgstMinor: bigint;
  sgstMinor: bigint;
  igstMinor: bigint;
  otherTaxMinor: bigint;
  totalTaxMinor: bigint;
  lineTotalMinor: bigint;
};

export function computeTaxLineSplit(
  input: TaxLineCalculationInput,
): TaxLineCalculationResult {
  if (input.isExempt || input.taxableMinor <= BigInt(0)) {
    return {
      taxableMinor: input.taxableMinor,
      cgstMinor: BigInt(0),
      sgstMinor: BigInt(0),
      igstMinor: BigInt(0),
      otherTaxMinor: BigInt(0),
      totalTaxMinor: BigInt(0),
      lineTotalMinor: input.taxableMinor,
    };
  }

  const baseTax = mulBpsHalfUp(input.taxableMinor, input.taxRateBps);
  const compoundTax =
    input.compoundTaxRateBps && input.compoundTaxRateBps > 0
      ? mulBpsHalfUp(input.taxableMinor + baseTax, input.compoundTaxRateBps)
      : BigInt(0);

  let cgstMinor = BigInt(0);
  let sgstMinor = BigInt(0);
  let igstMinor = BigInt(0);
  let otherTaxMinor = compoundTax;

  if (
    input.taxJurisdiction.toUpperCase() === "IN" &&
    input.sellerStateCode &&
    input.placeOfSupplyState
  ) {
    if (input.sellerStateCode === input.placeOfSupplyState) {
      cgstMinor = baseTax / BigInt(2);
      sgstMinor = baseTax - cgstMinor;
    } else {
      igstMinor = baseTax;
    }
  } else {
    otherTaxMinor += baseTax;
  }

  const totalTaxMinor = cgstMinor + sgstMinor + igstMinor + otherTaxMinor;
  return {
    taxableMinor: input.taxableMinor,
    cgstMinor,
    sgstMinor,
    igstMinor,
    otherTaxMinor,
    totalTaxMinor,
    lineTotalMinor: input.taxableMinor + totalTaxMinor,
  };
}

export type AgingBucket = "current" | "1_30" | "31_60" | "61_90" | "90_plus";

export function computeAgingBucket(
  dueDateIso: string,
  asOfDateIso: string,
): { bucket: AgingBucket; daysOverdue: number } {
  assertIsoDate(dueDateIso);
  assertIsoDate(asOfDateIso);
  const dueMs = Date.parse(`${dueDateIso}T00:00:00Z`);
  const asOfMs = Date.parse(`${asOfDateIso}T00:00:00Z`);
  const daysOverdue = Math.floor((asOfMs - dueMs) / 86_400_000);
  if (daysOverdue <= 0) return { bucket: "current", daysOverdue: 0 };
  if (daysOverdue <= 30) return { bucket: "1_30", daysOverdue };
  if (daysOverdue <= 60) return { bucket: "31_60", daysOverdue };
  if (daysOverdue <= 90) return { bucket: "61_90", daysOverdue };
  return { bucket: "90_plus", daysOverdue };
}

export type JournalLineDraft = {
  accountCode: string;
  accountName: string;
  debitMinor: bigint;
  creditMinor: bigint;
  referenceType?: string;
  referenceId?: string;
  memo?: string;
};

export function verifyBalancedJournal(lines: readonly JournalLineDraft[]): {
  balanced: boolean;
  totalDebitMinor: bigint;
  totalCreditMinor: bigint;
} {
  let totalDebitMinor = BigInt(0);
  let totalCreditMinor = BigInt(0);
  for (const line of lines) {
    if (line.debitMinor < BigInt(0) || line.creditMinor < BigInt(0)) {
      throw new HttpError(
        400,
        "Journal debit/credit amounts cannot be negative",
      );
    }
    if (
      (line.debitMinor > BigInt(0) && line.creditMinor > BigInt(0)) ||
      (line.debitMinor === BigInt(0) && line.creditMinor === BigInt(0))
    ) {
      throw new HttpError(
        400,
        "Each double-entry journal line must have strictly one positive debit or credit side",
      );
    }
    totalDebitMinor += line.debitMinor;
    totalCreditMinor += line.creditMinor;
  }
  return {
    balanced: totalDebitMinor === totalCreditMinor,
    totalDebitMinor,
    totalCreditMinor,
  };
}

export function sanitizeCsvCell(value: unknown): string {
  const raw = String(value ?? "");
  const neutralized = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/.test(neutralized)) {
    return `"${neutralized.replace(/"/g, '""')}"`;
  }
  return neutralized;
}

export function formatJournalBatchCsv(
  batch: { batch_number: string; business_date: string; currency_code: string },
  lines: readonly {
    line_number: number;
    account_code: string;
    account_name: string;
    debit_minor: string;
    credit_minor: string;
    reference_type: string;
    reference_id: string;
    memo: string;
  }[],
): string {
  const header = [
    "batch_number",
    "business_date",
    "currency_code",
    "line_number",
    "account_code",
    "account_name",
    "debit_minor",
    "credit_minor",
    "reference_type",
    "reference_id",
    "memo",
  ].join(",");
  const rows = lines.map((l) =>
    [
      batch.batch_number,
      batch.business_date,
      batch.currency_code,
      l.line_number,
      l.account_code,
      l.account_name,
      l.debit_minor,
      l.credit_minor,
      l.reference_type,
      l.reference_id,
      l.memo,
    ]
      .map(sanitizeCsvCell)
      .join(","),
  );
  return [header, ...rows].join("\n") + "\n";
}

// ─── Validation Schemas ───────────────────────────────────────────────────────

const isoDate = z
  .string()
  .trim()
  .refine((v) => {
    try {
      assertIsoDate(v);
      return true;
    } catch {
      return false;
    }
  }, "Invalid ISO date (YYYY-MM-DD)");

const currencySchema = z
  .string()
  .trim()
  .toUpperCase()
  .refine((c) => isValidIso4217Currency(c), "Invalid ISO 4217 currency");

const createCorporateAccountSchema = z.object({
  accountCode: z
    .string()
    .trim()
    .min(2)
    .max(40)
    .transform((s) => s.toUpperCase()),
  accountType: z
    .enum(["corporate", "travel_agent", "ota_partner", "government", "other"])
    .default("corporate"),
  legalName: z.string().trim().min(2).max(160),
  taxId: z.string().trim().max(60).nullable().optional(),
  gstin: z.string().trim().max(20).nullable().optional(),
  stateCode: z
    .string()
    .trim()
    .regex(/^[0-9]{2}$/)
    .nullable()
    .optional(),
  billingEmail: z.string().trim().max(160).default(""),
  billingAddress: z.string().trim().max(400).default(""),
  currencyCode: currencySchema.optional(),
  creditLimitMinor: z.coerce
    .bigint()
    .refine((v) => v >= BigInt(0), "Credit limit must be >= 0")
    .default(BigInt(0)),
  paymentTermsDays: z.coerce.number().int().min(0).max(365).default(30),
});

const splitFolioSchema = z.object({
  sourceFolioId: z.string().uuid(),
  amountMinor: z.coerce
    .bigint()
    .refine((v) => v > BigInt(0), "Split amount must be > 0"),
  payerType: z
    .enum(["guest", "corporate", "travel_agent", "group"])
    .default("corporate"),
  payerName: z.string().trim().min(2).max(160),
  corporateAccountId: z.string().uuid().nullable().optional(),
  postToCityLedger: z.boolean().default(false),
  description: z
    .string()
    .trim()
    .min(2)
    .max(200)
    .default("Split folio charge transfer"),
  idempotencyKey: z.string().trim().min(4).max(140),
});

const recordCityLedgerPaymentSchema = z.object({
  entryId: z.string().uuid(),
  amountMinor: z.coerce
    .bigint()
    .refine((v) => v > BigInt(0), "Payment amount must be > 0"),
  accountBucket: z
    .enum([
      "cash_drawer",
      "petty_cash",
      "bank_account",
      "upi_clearing",
      "card_clearing",
    ])
    .default("bank_account"),
  reference: z.string().trim().min(2).max(120),
  idempotencyKey: z.string().trim().min(4).max(140),
});

const invoiceLineInputSchema = z.object({
  description: z.string().trim().min(2).max(240),
  hsnSacCode: z.string().trim().min(2).max(20).default("996311"),
  quantity: z.coerce.number().int().min(1).max(10000).default(1),
  unitPriceMinor: z.coerce
    .bigint()
    .refine((v) => v >= BigInt(0), "Unit price must be >= 0"),
  discountMinor: z.coerce
    .bigint()
    .refine((v) => v >= BigInt(0), "Discount must be >= 0")
    .default(BigInt(0)),
  taxRateBps: z.coerce.number().int().min(0).max(100000).default(500),
  compoundTaxRateBps: z.coerce.number().int().min(0).max(50000).default(0),
});

const issueTaxInvoiceSchema = z.object({
  folioId: z.string().uuid().nullable().optional(),
  reservationId: z.string().uuid().nullable().optional(),
  corporateAccountId: z.string().uuid().nullable().optional(),
  originalInvoiceId: z.string().uuid().nullable().optional(),
  documentType: z
    .enum(["tax_invoice", "credit_note", "debit_note", "bill_of_supply"])
    .default("tax_invoice"),
  taxJurisdiction: z.string().trim().min(2).max(12).default("IN"),
  supplyType: z
    .enum(["b2b", "b2c", "export_with_tax", "export_exempt", "sez"])
    .optional(),
  placeOfSupplyState: z
    .string()
    .trim()
    .regex(/^[0-9]{2}$/)
    .nullable()
    .optional(),
  buyerName: z.string().trim().min(2).max(180),
  buyerGstin: z.string().trim().max(20).nullable().optional(),
  buyerStateCode: z
    .string()
    .trim()
    .regex(/^[0-9]{2}$/)
    .nullable()
    .optional(),
  buyerAddress: z.string().trim().max(400).default(""),
  exemptionCode: z.string().trim().max(40).nullable().optional(),
  exemptionReason: z.string().trim().max(240).default(""),
  currencyCode: currencySchema.optional(),
  issueBusinessDate: isoDate.optional(),
  reason: z.string().trim().max(240).default(""),
  lines: z.array(invoiceLineInputSchema).min(1).max(100),
  idempotencyKey: z.string().trim().min(4).max(140),
});

const createPaymentLinkSchema = z.object({
  reservationId: z.string().uuid(),
  folioId: z.string().uuid(),
  provider: z.enum(PAYMENT_PROVIDERS).default("disabled"),
  recipientEmail: z.string().trim().max(160).default(""),
  amountMinor: z.coerce
    .bigint()
    .refine((v) => v > BigInt(0), "Amount must be > 0"),
  ttlHours: z.coerce.number().int().min(1).max(720).default(48),
  idempotencyKey: z.string().trim().min(4).max(140),
});

const openDisputeSchema = z.object({
  paymentIntentId: z.string().uuid(),
  providerDisputeId: z.string().trim().min(3).max(120),
  reasonCode: z.string().trim().min(2).max(80),
  amountMinor: z.coerce
    .bigint()
    .refine((v) => v > BigInt(0), "Dispute amount must be > 0"),
  evidenceDueAt: z.string().datetime().nullable().optional(),
  evidenceItems: z
    .array(
      z.object({
        kind: z.string().trim().min(2).max(60),
        summary: z.string().trim().min(2).max(400),
        ref: z.string().trim().max(240).default(""),
      }),
    )
    .max(20)
    .default([]),
});

const updateDisputeSchema = z.object({
  disputeId: z.string().uuid(),
  status: z
    .enum([
      "open",
      "under_review",
      "evidence_submitted",
      "won",
      "lost",
      "withdrawn",
    ])
    .optional(),
  appendEvidence: z
    .object({
      kind: z.string().trim().min(2).max(60),
      summary: z.string().trim().min(2).max(400),
      ref: z.string().trim().max(240).default(""),
    })
    .optional(),
  resolutionNotes: z.string().trim().max(1000).optional(),
});

const cashBankEntrySchema = z.object({
  businessDate: isoDate.optional(),
  accountBucket: z.enum([
    "cash_drawer",
    "petty_cash",
    "bank_account",
    "upi_clearing",
    "card_clearing",
  ]),
  entryDirection: z.enum(["inflow", "outflow"]),
  category: z.enum([
    "guest_payment",
    "refund",
    "petty_cash_expense",
    "vendor_payout",
    "bank_deposit",
    "owner_draw",
    "commission_payout",
    "adjustment",
  ]),
  amountMinor: z.coerce
    .bigint()
    .refine((v) => v > BigInt(0), "Amount must be > 0"),
  currencyCode: currencySchema.optional(),
  referenceType: z.string().trim().max(60).default("manual"),
  referenceId: z.string().trim().max(120).default(""),
  description: z.string().trim().min(2).max(240),
  idempotencyKey: z.string().trim().min(4).max(140),
});

const createVendorExpenseSchema = z.object({
  vendorName: z.string().trim().min(2).max(160),
  vendorGstin: z.string().trim().max(20).nullable().optional(),
  billNumber: z.string().trim().min(2).max(60),
  expenseCategory: z.enum([
    "housekeeping_supplies",
    "maintenance",
    "utilities",
    "fb_procurement",
    "marketing",
    "staff",
    "software",
    "commission",
    "other",
  ]),
  billDate: isoDate,
  dueDate: isoDate,
  currencyCode: currencySchema.optional(),
  subtotalMinor: z.coerce
    .bigint()
    .refine((v) => v >= BigInt(0), "Subtotal must be >= 0"),
  taxMinor: z.coerce
    .bigint()
    .refine((v) => v >= BigInt(0), "Tax must be >= 0")
    .default(BigInt(0)),
  notes: z.string().trim().max(600).default(""),
});

const payVendorExpenseSchema = z.object({
  expenseId: z.string().uuid(),
  amountMinor: z.coerce
    .bigint()
    .refine((v) => v > BigInt(0), "Payment amount must be > 0"),
  accountBucket: z
    .enum([
      "cash_drawer",
      "petty_cash",
      "bank_account",
      "upi_clearing",
      "card_clearing",
    ])
    .default("bank_account"),
  idempotencyKey: z.string().trim().min(4).max(140),
});

const recordCommissionSchema = z.object({
  reservationId: z.string().uuid(),
  corporateAccountId: z.string().uuid().nullable().optional(),
  channelOrAgentName: z.string().trim().min(2).max(120),
  grossBookingMinor: z.coerce
    .bigint()
    .refine((v) => v >= BigInt(0), "Gross must be >= 0"),
  commissionRateBps: z.coerce.number().int().min(0).max(10000),
  taxOnCommissionRateBps: z.coerce
    .number()
    .int()
    .min(0)
    .max(5000)
    .default(1800),
});

const reconcileCommissionSchema = z.object({
  commissionId: z.string().uuid(),
  payoutReceivedMinor: z.coerce
    .bigint()
    .refine((v) => v >= BigInt(0), "Payout must be >= 0"),
  payoutReference: z.string().trim().min(2).max(120),
});

const issueSaasInvoiceSchema = z.object({
  billingPeriodStart: isoDate,
  billingPeriodEnd: isoDate,
  subtotalMinor: z.coerce
    .bigint()
    .refine((v) => v >= BigInt(0), "Subtotal must be >= 0"),
  taxRateBps: z.coerce.number().int().min(0).max(5000).default(1800),
  dueDate: isoDate,
  idempotencyKey: z.string().trim().min(4).max(140),
});

const advanceDunningSchema = z.object({
  saasInvoiceId: z.string().uuid(),
  actionTaken: z.enum([
    "reminder_1",
    "reminder_2",
    "grace_warning",
    "suspension_pending",
    "settled",
    "waived",
  ]),
  notes: z.string().trim().max(500).default(""),
});

// ─── Internal Helpers ─────────────────────────────────────────────────────────

async function propertyFinanceContext(
  db: PoolClient,
  propertyId: string,
  nowUtc: Date,
) {
  const row = (
    await db.query<{
      organization_id: string;
      name: string;
      legal_entity_name: string;
      seller_gstin: string | null;
      seller_state_code: string | null;
      country_code: string | null;
      timezone: string;
      currency_code: string;
      currency_minor_units: number;
      night_audit_cutoff_time: string | null;
      current_business_date: string | null;
    }>(
      `SELECT organization_id, name, legal_entity_name, seller_gstin, seller_state_code,
              country_code, timezone, currency_code, currency_minor_units,
              night_audit_cutoff_time::text,
              to_char(current_business_date,'YYYY-MM-DD') AS current_business_date
       FROM properties WHERE id=$1`,
      [propertyId],
    )
  ).rows[0];
  if (!row) throw new HttpError(404, "Property not found");
  const businessDate =
    row.current_business_date ??
    computeBusinessDate(
      nowUtc,
      row.timezone,
      row.night_audit_cutoff_time ?? "04:00:00",
    );
  return { ...row, businessDate };
}

// ─── Corporate Accounts, Split Bills & City Ledger (G-02, G-10) ───────────────

export async function createCorporateAccount(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  rawInput: unknown,
  nowUtc = new Date(),
) {
  const d = createCorporateAccountSchema.parse(rawInput);
  const ctx = await propertyFinanceContext(db, propertyId, nowUtc);
  let normalizedGstin: string | null = null;
  let stateCode = d.stateCode ?? null;
  if (d.gstin && d.gstin.trim().length > 0) {
    const check = validateIndianGstin(d.gstin);
    if (!check.valid) {
      throw new HttpError(400, check.reason ?? "Invalid GSTIN");
    }
    normalizedGstin = check.normalized;
    stateCode = stateCode ?? check.stateCode;
  }

  const account = (
    await db.query(
      `INSERT INTO corporate_accounts(
         organization_id,property_id,account_code,account_type,legal_name,
         tax_id,gstin,state_code,billing_email,billing_address,
         currency_code,credit_limit_minor,payment_terms_days,created_by
       )
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
       RETURNING *`,
      [
        ctx.organization_id,
        propertyId,
        d.accountCode,
        d.accountType,
        d.legalName,
        d.taxId ?? null,
        normalizedGstin,
        stateCode,
        d.billingEmail,
        d.billingAddress,
        d.currencyCode ?? ctx.currency_code,
        d.creditLimitMinor.toString(),
        d.paymentTermsDays,
        user.id,
      ],
    )
  ).rows[0];
  await audit(
    db,
    user.id,
    "accounting.corporate_account.create",
    "corporate_account",
    account.id,
  );
  return account;
}

export async function splitFolioToPayer(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  rawInput: unknown,
  nowUtc = new Date(),
) {
  const d = splitFolioSchema.parse(rawInput);
  const source = (
    await db.query(
      "SELECT * FROM folios WHERE id=$1 AND property_id=$2 FOR UPDATE",
      [d.sourceFolioId, propertyId],
    )
  ).rows[0];
  if (!source) throw new HttpError(404, "Source folio not found");

  let corpAccount: {
    id: string;
    legal_name: string;
    credit_limit_minor: string;
    payment_terms_days: number;
    status: string;
  } | null = null;
  if (d.corporateAccountId) {
    corpAccount = (
      await db.query(
        "SELECT id,legal_name,credit_limit_minor::text,payment_terms_days,status FROM corporate_accounts WHERE id=$1 AND property_id=$2 FOR UPDATE",
        [d.corporateAccountId, propertyId],
      )
    ).rows[0];
    if (!corpAccount) throw new HttpError(404, "Corporate account not found");
    if (corpAccount.status !== "active") {
      throw new HttpError(409, "Corporate account is not active");
    }
    if (
      d.postToCityLedger &&
      BigInt(corpAccount.credit_limit_minor) > BigInt(0)
    ) {
      const openAr = (
        await db.query<{ outstanding: string }>(
          `SELECT coalesce(sum(amount_minor - paid_minor),0)::text AS outstanding
           FROM city_ledger_entries
           WHERE property_id=$1 AND corporate_account_id=$2 AND status IN ('open','partially_paid','disputed')`,
          [propertyId, corpAccount.id],
        )
      ).rows[0];
      if (
        BigInt(openAr.outstanding) + d.amountMinor >
        BigInt(corpAccount.credit_limit_minor)
      ) {
        throw new HttpError(
          409,
          "City ledger transfer exceeds corporate account credit limit",
        );
      }
    }
  } else if (d.postToCityLedger) {
    throw new HttpError(
      400,
      "Posting to city ledger requires a corporateAccountId",
    );
  }

  // Create child split folio for secondary / corporate payer.
  const folioNumber = `SPL-${randomBytes(3).toString("hex").toUpperCase()}`;
  const childFolio = (
    await db.query(
      `INSERT INTO folios(
         organization_id,property_id,reservation_id,group_booking_id,folio_number,
         currency_code,currency_minor_units,settlement_currency_code,
         payer_type,payer_name,corporate_account_id,parent_folio_id,created_by
       )
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
       RETURNING *`,
      [
        source.organization_id,
        propertyId,
        source.reservation_id,
        source.group_booking_id,
        folioNumber,
        source.currency_code,
        source.currency_minor_units,
        source.settlement_currency_code,
        d.payerType,
        d.payerName,
        d.corporateAccountId ?? null,
        source.id,
        user.id,
      ],
    )
  ).rows[0];

  // Credit source folio & debit child folio via append-only folio_line_items.
  await postFolioLineItem(
    db,
    user,
    propertyId,
    {
      folioId: source.id,
      entryType: "adjustment",
      direction: "credit",
      description: `Split transfer to ${folioNumber} (${d.payerName})`,
      amountMinor: d.amountMinor,
      idempotencyKey: `split-src:${d.idempotencyKey}`,
      metadata: { splitTargetFolioId: childFolio.id },
    },
    nowUtc,
  );
  const targetPost = await postFolioLineItem(
    db,
    user,
    propertyId,
    {
      folioId: childFolio.id,
      entryType: "room_charge",
      direction: "debit",
      description: d.description,
      amountMinor: d.amountMinor,
      idempotencyKey: `split-dst:${d.idempotencyKey}`,
      metadata: { splitSourceFolioId: source.id },
    },
    nowUtc,
  );

  let cityLedgerEntry = null;
  if (d.postToCityLedger && corpAccount) {
    const ctx = await propertyFinanceContext(db, propertyId, nowUtc);
    const dueDate = new Date(
      Date.parse(`${ctx.businessDate}T00:00:00Z`) +
        corpAccount.payment_terms_days * 86_400_000,
    )
      .toISOString()
      .slice(0, 10);
    cityLedgerEntry = (
      await db.query(
        `INSERT INTO city_ledger_entries(
           property_id,corporate_account_id,folio_id,reservation_id,reference_number,
           currency_code,amount_minor,posted_date,due_date,notes,idempotency_key,created_by
         )
         VALUES($1,$2,$3,$4,$5,$6,$7,$8::date,$9::date,$10,$11,$12)
         ON CONFLICT(property_id, idempotency_key) DO UPDATE SET notes=city_ledger_entries.notes
         RETURNING *`,
        [
          propertyId,
          corpAccount.id,
          childFolio.id,
          source.reservation_id,
          folioNumber,
          source.currency_code,
          d.amountMinor.toString(),
          ctx.businessDate,
          dueDate,
          d.description,
          `cl:${d.idempotencyKey}`,
          user.id,
        ],
      )
    ).rows[0];
  }

  await audit(db, user.id, "accounting.folio.split", "folio", childFolio.id);
  return {
    childFolio: targetPost.folio,
    cityLedgerEntry,
  };
}

export async function recordCityLedgerPayment(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  rawInput: unknown,
  nowUtc = new Date(),
) {
  const d = recordCityLedgerPaymentSchema.parse(rawInput);
  const entry = (
    await db.query(
      "SELECT * FROM city_ledger_entries WHERE id=$1 AND property_id=$2 FOR UPDATE",
      [d.entryId, propertyId],
    )
  ).rows[0];
  if (!entry) throw new HttpError(404, "City ledger entry not found");
  const nextPaid = BigInt(entry.paid_minor) + d.amountMinor;
  if (nextPaid > BigInt(entry.amount_minor)) {
    throw new HttpError(409, "Payment exceeds outstanding city ledger balance");
  }
  const nextStatus =
    nextPaid === BigInt(entry.amount_minor) ? "settled" : "partially_paid";
  const updated = (
    await db.query(
      "UPDATE city_ledger_entries SET paid_minor=$1, status=$2 WHERE id=$3 AND property_id=$4 RETURNING *",
      [nextPaid.toString(), nextStatus, entry.id, propertyId],
    )
  ).rows[0];

  const ledger = await recordCashBankLedgerEntry(
    db,
    user,
    propertyId,
    {
      accountBucket: d.accountBucket,
      entryDirection: "inflow",
      category: "guest_payment",
      amountMinor: d.amountMinor,
      currencyCode: entry.currency_code,
      referenceType: "city_ledger",
      referenceId: entry.id,
      description: `City ledger settlement ${entry.reference_number} (${d.reference})`,
      idempotencyKey: `cl-pay:${d.idempotencyKey}`,
    },
    nowUtc,
  );
  await audit(
    db,
    user.id,
    "accounting.city_ledger.payment",
    "city_ledger_entry",
    entry.id,
  );
  return { entry: updated, ledgerEntry: ledger.entry };
}

// ─── India GST & Global Tax Invoices, Credit & Debit Notes (G-06, G-07, G-08) ─

export async function issueTaxInvoiceOrNote(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  rawInput: unknown,
  nowUtc = new Date(),
) {
  const d = issueTaxInvoiceSchema.parse(rawInput);

  const replay = (
    await db.query(
      "SELECT * FROM tax_invoices WHERE property_id=$1 AND idempotency_key=$2",
      [propertyId, d.idempotencyKey],
    )
  ).rows[0];
  if (replay) {
    const lines = (
      await db.query(
        "SELECT * FROM tax_invoice_lines WHERE invoice_id=$1 AND property_id=$2 ORDER BY line_number ASC",
        [replay.id, propertyId],
      )
    ).rows;
    return { invoice: replay, lines, idempotentReplay: true };
  }

  // Lock property row for gap-free sequential fiscal-year numbering.
  await db.query("SELECT id FROM properties WHERE id=$1 FOR UPDATE", [
    propertyId,
  ]);
  const ctx = await propertyFinanceContext(db, propertyId, nowUtc);
  const issueDate = d.issueBusinessDate ?? ctx.businessDate;
  const fiscalYear = computeIndianFiscalYear(issueDate);
  const currencyCode = d.currencyCode ?? ctx.currency_code;
  const minorUnits = currencyMinorUnits(currencyCode);

  let buyerGstin: string | null = null;
  let buyerStateCode = d.buyerStateCode ?? null;
  if (d.buyerGstin && d.buyerGstin.trim().length > 0) {
    const check = validateIndianGstin(d.buyerGstin);
    if (!check.valid) {
      throw new HttpError(400, check.reason ?? "Invalid buyer GSTIN");
    }
    buyerGstin = check.normalized;
    buyerStateCode = buyerStateCode ?? check.stateCode;
  }

  let sellerGstin = ctx.seller_gstin;
  let sellerStateCode = ctx.seller_state_code;
  if (sellerGstin) {
    const sCheck = validateIndianGstin(sellerGstin);
    if (sCheck.valid) {
      sellerGstin = sCheck.normalized;
      sellerStateCode = sellerStateCode ?? sCheck.stateCode;
    }
  }

  const placeOfSupplyState =
    d.placeOfSupplyState ?? buyerStateCode ?? sellerStateCode ?? null;
  const supplyType = d.supplyType ?? (buyerGstin ? "b2b" : "b2c");
  const isExempt =
    d.documentType === "bill_of_supply" ||
    supplyType === "export_exempt" ||
    Boolean(d.exemptionCode);

  if (
    (d.documentType === "credit_note" || d.documentType === "debit_note") &&
    !d.originalInvoiceId
  ) {
    throw new HttpError(
      400,
      "Credit and debit notes must reference originalInvoiceId",
    );
  }

  let originalInvoice: {
    id: string;
    grand_total_minor: string;
    currency_code: string;
  } | null = null;
  if (d.originalInvoiceId) {
    originalInvoice = (
      await db.query(
        "SELECT id, grand_total_minor::text, currency_code FROM tax_invoices WHERE id=$1 AND property_id=$2",
        [d.originalInvoiceId, propertyId],
      )
    ).rows[0];
    if (!originalInvoice) {
      throw new HttpError(404, "Original invoice not found");
    }
    if (originalInvoice.currency_code !== currencyCode) {
      throw new HttpError(
        409,
        "Credit/debit note currency must match original invoice currency",
      );
    }
  }

  const computedLines = d.lines.map((line, idx) => {
    const gross = line.unitPriceMinor * BigInt(line.quantity);
    const taxable =
      gross - line.discountMinor < BigInt(0)
        ? BigInt(0)
        : gross - line.discountMinor;
    const split = computeTaxLineSplit({
      taxableMinor: taxable,
      taxRateBps: line.taxRateBps,
      compoundTaxRateBps: line.compoundTaxRateBps,
      taxJurisdiction: d.taxJurisdiction,
      sellerStateCode,
      placeOfSupplyState,
      isExempt,
    });
    return {
      lineNumber: idx + 1,
      ...line,
      ...split,
    };
  });

  let taxableSubtotal = BigInt(0);
  let cgstTotal = BigInt(0);
  let sgstTotal = BigInt(0);
  let igstTotal = BigInt(0);
  let otherTaxTotal = BigInt(0);
  for (const l of computedLines) {
    taxableSubtotal += l.taxableMinor;
    cgstTotal += l.cgstMinor;
    sgstTotal += l.sgstMinor;
    igstTotal += l.igstMinor;
    otherTaxTotal += l.otherTaxMinor;
  }
  const totalTax = cgstTotal + sgstTotal + igstTotal + otherTaxTotal;
  const grandTotal = taxableSubtotal + totalTax;

  if (d.documentType === "credit_note" && originalInvoice) {
    const priorCredits = (
      await db.query<{ credited: string }>(
        `SELECT coalesce(sum(grand_total_minor),0)::text AS credited
         FROM tax_invoices
         WHERE property_id=$1 AND original_invoice_id=$2
           AND document_type='credit_note' AND status='issued'`,
        [propertyId, originalInvoice.id],
      )
    ).rows[0];
    if (
      BigInt(priorCredits.credited) + grandTotal >
      BigInt(originalInvoice.grand_total_minor)
    ) {
      throw new HttpError(
        409,
        "Cumulative credit notes cannot exceed original invoice grand total",
      );
    }
  }

  const seqRow = (
    await db.query<{ next_seq: number }>(
      `SELECT coalesce(max(sequence_number), 0)::int + 1 AS next_seq
       FROM tax_invoices
       WHERE property_id=$1 AND document_type=$2 AND fiscal_year=$3`,
      [propertyId, d.documentType, fiscalYear],
    )
  ).rows[0];
  const seq = seqRow.next_seq;
  const prefix =
    d.documentType === "credit_note"
      ? "CN"
      : d.documentType === "debit_note"
        ? "DN"
        : d.documentType === "bill_of_supply"
          ? "BOS"
          : "INV";
  const invoiceNumber = `${prefix}-${fiscalYear}-${String(seq).padStart(5, "0")}`;

  const invoice = (
    await db.query(
      `INSERT INTO tax_invoices(
         organization_id,property_id,folio_id,reservation_id,corporate_account_id,
         original_invoice_id,document_type,invoice_number,fiscal_year,sequence_number,
         tax_jurisdiction,supply_type,place_of_supply_state,
         seller_legal_name,seller_gstin,seller_state_code,
         buyer_name,buyer_gstin,buyer_state_code,buyer_address,
         exemption_code,exemption_reason,currency_code,currency_minor_units,
         taxable_subtotal_minor,cgst_minor,sgst_minor,igst_minor,
         cess_or_other_tax_minor,total_tax_minor,round_off_minor,grand_total_minor,
         issue_business_date,reason,idempotency_key,created_by
       )
       VALUES(
         $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,
         $17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,0,$31,$32::date,$33,$34,$35
       )
       RETURNING *`,
      [
        ctx.organization_id,
        propertyId,
        d.folioId ?? null,
        d.reservationId ?? null,
        d.corporateAccountId ?? null,
        d.originalInvoiceId ?? null,
        d.documentType,
        invoiceNumber,
        fiscalYear,
        seq,
        d.taxJurisdiction.toUpperCase(),
        supplyType,
        placeOfSupplyState,
        ctx.legal_entity_name || ctx.name,
        sellerGstin,
        sellerStateCode,
        d.buyerName,
        buyerGstin,
        buyerStateCode,
        d.buyerAddress,
        d.exemptionCode ?? null,
        d.exemptionReason,
        currencyCode,
        minorUnits,
        taxableSubtotal.toString(),
        cgstTotal.toString(),
        sgstTotal.toString(),
        igstTotal.toString(),
        otherTaxTotal.toString(),
        totalTax.toString(),
        grandTotal.toString(),
        issueDate,
        d.reason,
        d.idempotencyKey,
        user.id,
      ],
    )
  ).rows[0];

  const insertedLines = [];
  for (const l of computedLines) {
    const row = (
      await db.query(
        `INSERT INTO tax_invoice_lines(
           property_id,invoice_id,line_number,description,hsn_sac_code,quantity,
           unit_price_minor,discount_minor,taxable_value_minor,tax_rate_bps,
           cgst_minor,sgst_minor,igst_minor,other_tax_minor,line_total_minor,tax_rule_snapshot
         )
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16::jsonb)
         RETURNING *`,
        [
          propertyId,
          invoice.id,
          l.lineNumber,
          l.description,
          l.hsnSacCode,
          l.quantity,
          l.unitPriceMinor.toString(),
          l.discountMinor.toString(),
          l.taxableMinor.toString(),
          l.taxRateBps,
          l.cgstMinor.toString(),
          l.sgstMinor.toString(),
          l.igstMinor.toString(),
          l.otherTaxMinor.toString(),
          l.lineTotalMinor.toString(),
          JSON.stringify({
            taxJurisdiction: d.taxJurisdiction.toUpperCase(),
            sellerStateCode,
            placeOfSupplyState,
            compoundTaxRateBps: l.compoundTaxRateBps,
            isExempt,
          }),
        ],
      )
    ).rows[0];
    insertedLines.push(row);
  }

  if (
    process.env.EMAIL_EVENTS_ENABLED === "true" &&
    d.documentType === "tax_invoice" &&
    invoice.reservation_id
  ) {
    await queueRoutedEvent(db, {
      topic: "checkout_invoice",
      eventKey: buildCheckoutInvoiceEventKey(invoice.id),
      sourceId: invoice.id,
      propertyId,
      extra: {
        reference: String(invoice.invoice_number ?? invoice.id),
      },
    });
  }

  await audit(
    db,
    user.id,
    `accounting.${d.documentType}.issue`,
    "tax_invoice",
    invoice.id,
  );
  return { invoice, lines: insertedLines, idempotentReplay: false };
}

// ─── Payment Links & Chargeback/Disputes (G-04, G-05; D-012 safe) ─────────────

export async function createPaymentLink(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  rawInput: unknown,
  nowUtc = new Date(),
) {
  const d = createPaymentLinkSchema.parse(rawInput);
  const replay = (
    await db.query(
      "SELECT * FROM payment_links WHERE property_id=$1 AND idempotency_key=$2",
      [propertyId, d.idempotencyKey],
    )
  ).rows[0];
  if (replay) return { paymentLink: replay, idempotentReplay: true };

  // Enforce D-012 provider safety boundary (blocks 'disabled' and blocks 'simulator' in production).
  if (d.provider === "disabled") {
    throw new HttpError(
      503,
      "Live external PSP payment links are disabled until separate provider approval (D-012)",
    );
  }
  resolvePaymentAdapter(d.provider as PaymentProviderName);

  const folio = (
    await db.query<{ currency_code: string }>(
      "SELECT currency_code FROM folios WHERE id=$1 AND property_id=$2",
      [d.folioId, propertyId],
    )
  ).rows[0];
  if (!folio) throw new HttpError(404, "Folio not found");

  const linkCode = `PL-${randomBytes(5).toString("hex").toUpperCase()}`;
  const expiresAt = new Date(nowUtc.getTime() + d.ttlHours * 3600_000);
  const link = (
    await db.query(
      `INSERT INTO payment_links(
         property_id,reservation_id,folio_id,provider,link_code,recipient_email,
         amount_minor,currency_code,status,settlement_status,expires_at,idempotency_key,created_by
       )
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,'created','unsettled',$9,$10,$11)
       RETURNING *`,
      [
        propertyId,
        d.reservationId,
        d.folioId,
        d.provider,
        linkCode,
        d.recipientEmail,
        d.amountMinor.toString(),
        folio.currency_code,
        expiresAt,
        d.idempotencyKey,
        user.id,
      ],
    )
  ).rows[0];
  await audit(
    db,
    user.id,
    "accounting.payment_link.create",
    "payment_link",
    link.id,
  );
  return { paymentLink: link, idempotentReplay: false };
}

export async function recordPaymentLinkReminderOrSettlement(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  linkId: string,
  action: "remind" | "settle",
  settlementReference?: string,
  nowUtc = new Date(),
) {
  const existing = (
    await db.query(
      "SELECT * FROM payment_links WHERE id=$1 AND property_id=$2 FOR UPDATE",
      [linkId, propertyId],
    )
  ).rows[0];
  if (!existing) throw new HttpError(404, "Payment link not found");

  if (action === "remind") {
    const updated = (
      await db.query(
        `UPDATE payment_links
         SET status='reminded', reminder_count=reminder_count+1, last_reminded_at=$1
         WHERE id=$2 AND property_id=$3 RETURNING *`,
        [nowUtc, linkId, propertyId],
      )
    ).rows[0];
    return updated;
  }
  if (!settlementReference || settlementReference.trim().length < 2) {
    throw new HttpError(400, "Settlement reference is required");
  }
  const settled = (
    await db.query(
      `UPDATE payment_links
       SET status='settled', settlement_status='settled', settlement_reference=$1, settled_at=$2
       WHERE id=$3 AND property_id=$4 RETURNING *`,
      [settlementReference.trim(), nowUtc, linkId, propertyId],
    )
  ).rows[0];
  await audit(
    db,
    user.id,
    "accounting.payment_link.settle",
    "payment_link",
    settled.id,
  );
  return settled;
}

export async function openPaymentDispute(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  rawInput: unknown,
) {
  const d = openDisputeSchema.parse(rawInput);
  const intent = (
    await db.query<{
      folio_id: string;
      currency_code: string;
      captured_minor: string;
    }>(
      "SELECT folio_id, currency_code, captured_minor::text FROM payment_intents WHERE id=$1 AND property_id=$2",
      [d.paymentIntentId, propertyId],
    )
  ).rows[0];
  if (!intent) throw new HttpError(404, "Payment intent not found");
  if (d.amountMinor > BigInt(intent.captured_minor)) {
    throw new HttpError(409, "Dispute amount exceeds captured payment amount");
  }
  const dispute = (
    await db.query(
      `INSERT INTO payment_disputes(
         property_id,payment_intent_id,folio_id,provider_dispute_id,reason_code,
         amount_minor,currency_code,status,evidence_due_at,evidence_items,created_by
       )
       VALUES($1,$2,$3,$4,$5,$6,$7,'open',$8,$9::jsonb,$10)
       RETURNING *`,
      [
        propertyId,
        d.paymentIntentId,
        intent.folio_id,
        d.providerDisputeId,
        d.reasonCode,
        d.amountMinor.toString(),
        intent.currency_code,
        d.evidenceDueAt ? new Date(d.evidenceDueAt) : null,
        JSON.stringify(d.evidenceItems),
        user.id,
      ],
    )
  ).rows[0];
  await audit(
    db,
    user.id,
    "accounting.dispute.open",
    "payment_dispute",
    dispute.id,
  );
  return dispute;
}

export async function updatePaymentDispute(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  rawInput: unknown,
  nowUtc = new Date(),
) {
  const d = updateDisputeSchema.parse(rawInput);
  const existing = (
    await db.query(
      "SELECT * FROM payment_disputes WHERE id=$1 AND property_id=$2 FOR UPDATE",
      [d.disputeId, propertyId],
    )
  ).rows[0];
  if (!existing) throw new HttpError(404, "Payment dispute not found");
  const nextStatus = d.status ?? (existing.status as string);
  const evidenceItems = [
    ...((existing.evidence_items as unknown[]) ?? []),
    ...(d.appendEvidence
      ? [
          {
            ...d.appendEvidence,
            addedAt: nowUtc.toISOString(),
            addedBy: user.id,
          },
        ]
      : []),
  ];
  const resolvedAt =
    ["won", "lost", "withdrawn"].includes(nextStatus) && !existing.resolved_at
      ? nowUtc
      : existing.resolved_at;
  const updated = (
    await db.query(
      `UPDATE payment_disputes
       SET status=$1, evidence_items=$2::jsonb, resolution_notes=$3, resolved_at=$4
       WHERE id=$5 AND property_id=$6 RETURNING *`,
      [
        nextStatus,
        JSON.stringify(evidenceItems),
        d.resolutionNotes ?? existing.resolution_notes,
        resolvedAt,
        d.disputeId,
        propertyId,
      ],
    )
  ).rows[0];
  await audit(
    db,
    user.id,
    "accounting.dispute.update",
    "payment_dispute",
    updated.id,
  );
  return updated;
}

// ─── Cash/Bank Ledger, Vendor Expenses & Agent Commissions (G-09, G-10) ───────

export async function recordCashBankLedgerEntry(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  rawInput: unknown,
  nowUtc = new Date(),
) {
  const d = cashBankEntrySchema.parse(rawInput);
  const replay = (
    await db.query(
      "SELECT * FROM cash_bank_ledger_entries WHERE property_id=$1 AND idempotency_key=$2",
      [propertyId, d.idempotencyKey],
    )
  ).rows[0];
  if (replay) return { entry: replay, idempotentReplay: true };

  const ctx = await propertyFinanceContext(db, propertyId, nowUtc);
  const entry = (
    await db.query(
      `INSERT INTO cash_bank_ledger_entries(
         property_id,business_date,account_bucket,entry_direction,category,
         amount_minor,currency_code,reference_type,reference_id,description,
         idempotency_key,actor_id
       )
       VALUES($1,$2::date,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
       RETURNING *`,
      [
        propertyId,
        d.businessDate ?? ctx.businessDate,
        d.accountBucket,
        d.entryDirection,
        d.category,
        d.amountMinor.toString(),
        d.currencyCode ?? ctx.currency_code,
        d.referenceType,
        d.referenceId,
        d.description,
        d.idempotencyKey,
        user.id,
      ],
    )
  ).rows[0];
  await audit(
    db,
    user.id,
    `accounting.cash_bank.${d.entryDirection}`,
    "cash_bank_ledger",
    String(entry.id),
  );
  return { entry, idempotentReplay: false };
}

export async function createVendorExpense(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  rawInput: unknown,
  nowUtc = new Date(),
) {
  const d = createVendorExpenseSchema.parse(rawInput);
  const ctx = await propertyFinanceContext(db, propertyId, nowUtc);
  let vendorGstin: string | null = null;
  if (d.vendorGstin && d.vendorGstin.trim().length > 0) {
    const check = validateIndianGstin(d.vendorGstin);
    if (!check.valid)
      throw new HttpError(400, check.reason ?? "Invalid vendor GSTIN");
    vendorGstin = check.normalized;
  }
  const totalMinor = d.subtotalMinor + d.taxMinor;
  if (totalMinor <= BigInt(0)) {
    throw new HttpError(400, "Expense total must be > 0");
  }
  const expense = (
    await db.query(
      `INSERT INTO vendor_expenses(
         property_id,vendor_name,vendor_gstin,bill_number,expense_category,
         bill_date,due_date,currency_code,subtotal_minor,tax_minor,total_minor,notes,created_by
       )
       VALUES($1,$2,$3,$4,$5,$6::date,$7::date,$8,$9,$10,$11,$12,$13)
       RETURNING *`,
      [
        propertyId,
        d.vendorName,
        vendorGstin,
        d.billNumber,
        d.expenseCategory,
        d.billDate,
        d.dueDate,
        d.currencyCode ?? ctx.currency_code,
        d.subtotalMinor.toString(),
        d.taxMinor.toString(),
        totalMinor.toString(),
        d.notes,
        user.id,
      ],
    )
  ).rows[0];
  await audit(
    db,
    user.id,
    "accounting.expense.create",
    "vendor_expense",
    expense.id,
  );
  return expense;
}

export async function recordVendorExpensePayment(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  rawInput: unknown,
  nowUtc = new Date(),
) {
  const d = payVendorExpenseSchema.parse(rawInput);
  const expense = (
    await db.query(
      "SELECT * FROM vendor_expenses WHERE id=$1 AND property_id=$2 FOR UPDATE",
      [d.expenseId, propertyId],
    )
  ).rows[0];
  if (!expense) throw new HttpError(404, "Vendor expense not found");
  const nextPaid = BigInt(expense.paid_minor) + d.amountMinor;
  if (nextPaid > BigInt(expense.total_minor)) {
    throw new HttpError(409, "Payment exceeds remaining vendor bill balance");
  }
  const nextStatus =
    nextPaid === BigInt(expense.total_minor) ? "paid" : "partially_paid";
  const updated = (
    await db.query(
      "UPDATE vendor_expenses SET paid_minor=$1, status=$2 WHERE id=$3 AND property_id=$4 RETURNING *",
      [nextPaid.toString(), nextStatus, expense.id, propertyId],
    )
  ).rows[0];
  const ledger = await recordCashBankLedgerEntry(
    db,
    user,
    propertyId,
    {
      accountBucket: d.accountBucket,
      entryDirection: "outflow",
      category: "vendor_payout",
      amountMinor: d.amountMinor,
      currencyCode: expense.currency_code,
      referenceType: "vendor_expense",
      referenceId: expense.id,
      description: `Vendor bill payment: ${expense.vendor_name} #${expense.bill_number}`,
      idempotencyKey: `ap-pay:${d.idempotencyKey}`,
    },
    nowUtc,
  );
  return { expense: updated, ledgerEntry: ledger.entry };
}

export async function recordAgentCommission(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  rawInput: unknown,
) {
  const d = recordCommissionSchema.parse(rawInput);
  const res = (
    await db.query<{ currency_code: string }>(
      "SELECT currency_code FROM reservations WHERE id=$1 AND property_id=$2",
      [d.reservationId, propertyId],
    )
  ).rows[0];
  if (!res) throw new HttpError(404, "Reservation not found");

  const commissionMinor = mulBpsHalfUp(
    d.grossBookingMinor,
    d.commissionRateBps,
  );
  const taxOnCommissionMinor = mulBpsHalfUp(
    commissionMinor,
    d.taxOnCommissionRateBps,
  );
  const netPayoutExpectedMinor =
    d.grossBookingMinor - commissionMinor - taxOnCommissionMinor < BigInt(0)
      ? BigInt(0)
      : d.grossBookingMinor - commissionMinor - taxOnCommissionMinor;

  const row = (
    await db.query(
      `INSERT INTO agent_commissions(
         property_id,reservation_id,corporate_account_id,channel_or_agent_name,
         currency_code,gross_booking_minor,commission_rate_bps,commission_minor,
         tax_on_commission_minor,net_payout_expected_minor,created_by
       )
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
       RETURNING *`,
      [
        propertyId,
        d.reservationId,
        d.corporateAccountId ?? null,
        d.channelOrAgentName,
        res.currency_code,
        d.grossBookingMinor.toString(),
        d.commissionRateBps,
        commissionMinor.toString(),
        taxOnCommissionMinor.toString(),
        netPayoutExpectedMinor.toString(),
        user.id,
      ],
    )
  ).rows[0];
  await audit(
    db,
    user.id,
    "accounting.commission.record",
    "agent_commission",
    row.id,
  );
  return row;
}

export async function reconcileAgentCommissionPayout(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  rawInput: unknown,
  nowUtc = new Date(),
) {
  const d = reconcileCommissionSchema.parse(rawInput);
  const existing = (
    await db.query(
      "SELECT * FROM agent_commissions WHERE id=$1 AND property_id=$2 FOR UPDATE",
      [d.commissionId, propertyId],
    )
  ).rows[0];
  if (!existing) throw new HttpError(404, "Agent commission record not found");
  const expected = BigInt(existing.net_payout_expected_minor);
  const status = d.payoutReceivedMinor === expected ? "reconciled" : "disputed";
  const updated = (
    await db.query(
      `UPDATE agent_commissions
       SET payout_received_minor=$1, payout_reference=$2, status=$3, reconciled_at=$4
       WHERE id=$5 AND property_id=$6 RETURNING *`,
      [
        d.payoutReceivedMinor.toString(),
        d.payoutReference,
        status,
        nowUtc,
        existing.id,
        propertyId,
      ],
    )
  ).rows[0];
  return {
    commission: updated,
    varianceMinor: (d.payoutReceivedMinor - expected).toString(),
  };
}

export async function getArApAgingSummary(
  db: PoolClient,
  propertyId: string,
  asOfDateIso?: string,
  nowUtc = new Date(),
) {
  const ctx = await propertyFinanceContext(db, propertyId, nowUtc);
  const asOf = asOfDateIso ?? ctx.businessDate;

  const arRows = (
    await db.query<{
      amount_minor: string;
      paid_minor: string;
      due_date: string;
    }>(
      `SELECT amount_minor::text, paid_minor::text, to_char(due_date,'YYYY-MM-DD') AS due_date
       FROM city_ledger_entries
       WHERE property_id=$1 AND status IN ('open','partially_paid','disputed')`,
      [propertyId],
    )
  ).rows;
  const apRows = (
    await db.query<{
      total_minor: string;
      paid_minor: string;
      due_date: string;
    }>(
      `SELECT total_minor::text, paid_minor::text, to_char(due_date,'YYYY-MM-DD') AS due_date
       FROM vendor_expenses
       WHERE property_id=$1 AND status IN ('unpaid','partially_paid','disputed')`,
      [propertyId],
    )
  ).rows;

  const emptyBuckets = (): Record<AgingBucket, bigint> => ({
    current: BigInt(0),
    "1_30": BigInt(0),
    "31_60": BigInt(0),
    "61_90": BigInt(0),
    "90_plus": BigInt(0),
  });
  const ar = emptyBuckets();
  const ap = emptyBuckets();

  for (const r of arRows) {
    const outstanding = BigInt(r.amount_minor) - BigInt(r.paid_minor);
    const { bucket } = computeAgingBucket(r.due_date, asOf);
    ar[bucket] += outstanding;
  }
  for (const r of apRows) {
    const outstanding = BigInt(r.total_minor) - BigInt(r.paid_minor);
    const { bucket } = computeAgingBucket(r.due_date, asOf);
    ap[bucket] += outstanding;
  }

  return {
    asOfDate: asOf,
    currencyCode: ctx.currency_code,
    receivablesAgingMinor: Object.fromEntries(
      Object.entries(ar).map(([k, v]) => [k, v.toString()]),
    ),
    payablesAgingMinor: Object.fromEntries(
      Object.entries(ap).map(([k, v]) => [k, v.toString()]),
    ),
  };
}

// ─── Double-Entry Night-Audit Journal Generation & Export (G-11) ──────────────

export async function generateNightAuditJournalBatch(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  businessDate: string,
  idempotencyKey: string,
  nightAuditRunId: number | null = null,
  nowUtc = new Date(),
) {
  assertIsoDate(businessDate);
  const replay = (
    await db.query(
      "SELECT * FROM accounting_journal_batches WHERE property_id=$1 AND idempotency_key=$2",
      [propertyId, idempotencyKey],
    )
  ).rows[0];
  if (replay) {
    const lines = (
      await db.query(
        "SELECT * FROM accounting_journal_lines WHERE batch_id=$1 AND property_id=$2 ORDER BY line_number ASC",
        [replay.id, propertyId],
      )
    ).rows;
    return {
      batch: replay,
      lines,
      csv: formatJournalBatchCsv(replay, lines),
      idempotentReplay: true,
    };
  }

  const ctx = await propertyFinanceContext(db, propertyId, nowUtc);
  const folioAgg = (
    await db.query<{
      entry_type: string;
      direction: string;
      total: string;
    }>(
      `SELECT entry_type, direction, coalesce(sum(amount_minor),0)::text AS total
       FROM folio_line_items
       WHERE property_id=$1 AND business_date=$2::date
       GROUP BY entry_type, direction`,
      [propertyId, businessDate],
    )
  ).rows;

  const lines: JournalLineDraft[] = [];
  let guestLedgerDebit = BigInt(0);
  let guestLedgerCredit = BigInt(0);

  for (const row of folioAgg) {
    const amt = BigInt(row.total);
    if (amt <= BigInt(0)) continue;
    if (row.direction === "debit") {
      if (row.entry_type === "tax") {
        lines.push({
          accountCode: "2100",
          accountName: "Tax Payable",
          debitMinor: BigInt(0),
          creditMinor: amt,
          memo: `Folio ${row.entry_type} postings`,
        });
        guestLedgerDebit += amt;
      } else if (row.entry_type === "refund") {
        lines.push({
          accountCode: "1010",
          accountName: "Cash & Payment Clearing",
          debitMinor: BigInt(0),
          creditMinor: amt,
          memo: "Guest refund payouts",
        });
        guestLedgerDebit += amt;
      } else {
        const acct =
          row.entry_type === "fb_charge"
            ? { code: "4020", name: "F&B Revenue" }
            : row.entry_type === "activity_charge"
              ? { code: "4030", name: "Activities & Ancillary Revenue" }
              : { code: "4010", name: "Room & Package Revenue" };
        lines.push({
          accountCode: acct.code,
          accountName: acct.name,
          debitMinor: BigInt(0),
          creditMinor: amt,
          memo: `Folio ${row.entry_type} postings`,
        });
        guestLedgerDebit += amt;
      }
    } else {
      if (row.entry_type === "payment") {
        lines.push({
          accountCode: "1010",
          accountName: "Cash & Payment Clearing",
          debitMinor: amt,
          creditMinor: BigInt(0),
          memo: "Guest payments received",
        });
        guestLedgerCredit += amt;
      } else {
        lines.push({
          accountCode: "4090",
          accountName: "Discounts & Allowances",
          debitMinor: amt,
          creditMinor: BigInt(0),
          memo: `Folio ${row.entry_type} credits`,
        });
        guestLedgerCredit += amt;
      }
    }
  }

  if (guestLedgerDebit > BigInt(0)) {
    lines.push({
      accountCode: "1200",
      accountName: "Guest Ledger Receivable",
      debitMinor: guestLedgerDebit,
      creditMinor: BigInt(0),
      memo: `Guest ledger charges ${businessDate}`,
    });
  }
  if (guestLedgerCredit > BigInt(0)) {
    lines.push({
      accountCode: "1200",
      accountName: "Guest Ledger Receivable",
      debitMinor: BigInt(0),
      creditMinor: guestLedgerCredit,
      memo: `Guest ledger settlements & adjustments ${businessDate}`,
    });
  }

  const check = verifyBalancedJournal(lines);
  if (!check.balanced) {
    throw new HttpError(
      500,
      "Generated night-audit accounting journal is unbalanced",
    );
  }

  const batchNumber = `JRN-${businessDate.replace(/-/g, "")}-${randomBytes(2).toString("hex").toUpperCase()}`;
  const batch = (
    await db.query(
      `INSERT INTO accounting_journal_batches(
         property_id,night_audit_run_id,batch_number,business_date,currency_code,
         total_debit_minor,total_credit_minor,line_count,idempotency_key,created_by
       )
       VALUES($1,$2,$3,$4::date,$5,$6,$7,$8,$9,$10)
       RETURNING *`,
      [
        propertyId,
        nightAuditRunId,
        batchNumber,
        businessDate,
        ctx.currency_code,
        check.totalDebitMinor.toString(),
        check.totalCreditMinor.toString(),
        lines.length,
        idempotencyKey,
        user.id,
      ],
    )
  ).rows[0];

  const insertedLines = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const row = (
      await db.query(
        `INSERT INTO accounting_journal_lines(
           property_id,batch_id,line_number,account_code,account_name,
           debit_minor,credit_minor,reference_type,reference_id,memo
         )
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
         RETURNING *`,
        [
          propertyId,
          batch.id,
          i + 1,
          l.accountCode,
          l.accountName,
          l.debitMinor.toString(),
          l.creditMinor.toString(),
          l.referenceType ?? "night_audit",
          l.referenceId ?? businessDate,
          l.memo ?? "",
        ],
      )
    ).rows[0];
    insertedLines.push(row);
  }

  await audit(
    db,
    user.id,
    "accounting.journal.generate",
    "accounting_journal_batch",
    batch.id,
  );
  return {
    batch,
    lines: insertedLines,
    csv: formatJournalBatchCsv(batch, insertedLines),
    idempotentReplay: false,
  };
}

// ─── StayPunch SaaS Subscription Billing & Dunning Foundation (G-12) ──────────

export async function issueSaasSubscriptionInvoice(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  rawInput: unknown,
  nowUtc = new Date(),
) {
  const d = issueSaasInvoiceSchema.parse(rawInput);
  const replay = (
    await db.query(
      "SELECT * FROM saas_subscription_invoices WHERE property_id=$1 AND idempotency_key=$2",
      [propertyId, d.idempotencyKey],
    )
  ).rows[0];
  if (replay) return { invoice: replay, idempotentReplay: true };

  const sub = (
    await db.query<{ id: string; plan_id: string }>(
      "SELECT id, plan_id FROM subscriptions WHERE property_id=$1",
      [propertyId],
    )
  ).rows[0];
  if (!sub) throw new HttpError(404, "Property subscription not found");

  const ctx = await propertyFinanceContext(db, propertyId, nowUtc);
  const taxMinor = mulBpsHalfUp(d.subtotalMinor, d.taxRateBps);
  const totalMinor = d.subtotalMinor + taxMinor;
  const invoiceNumber = `SAAS-${computeIndianFiscalYear(d.billingPeriodStart)}-${randomBytes(3).toString("hex").toUpperCase()}`;

  const invoice = (
    await db.query(
      `INSERT INTO saas_subscription_invoices(
         property_id,subscription_id,plan_id,invoice_number,billing_period_start,
         billing_period_end,currency_code,subtotal_minor,tax_minor,total_minor,
         status,dunning_stage,due_date,idempotency_key,created_by
       )
       VALUES($1,$2,$3,$4,$5::date,$6::date,$7,$8,$9,$10,'open',0,$11::date,$12,$13)
       RETURNING *`,
      [
        propertyId,
        sub.id,
        sub.plan_id,
        invoiceNumber,
        d.billingPeriodStart,
        d.billingPeriodEnd,
        ctx.currency_code,
        d.subtotalMinor.toString(),
        taxMinor.toString(),
        totalMinor.toString(),
        d.dueDate,
        d.idempotencyKey,
        user.id,
      ],
    )
  ).rows[0];

  await db.query(
    `INSERT INTO saas_dunning_events(property_id,saas_invoice_id,dunning_stage,action_taken,notes,actor_id)
     VALUES($1,$2,0,'invoice_issued','SaaS subscription invoice issued (manual/offline boundary per D-012)',$3)`,
    [propertyId, invoice.id, user.id],
  );
  await audit(
    db,
    user.id,
    "saas.invoice.issue",
    "saas_subscription_invoice",
    invoice.id,
  );
  return { invoice, idempotentReplay: false };
}

export async function advanceSaasDunning(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  rawInput: unknown,
  nowUtc = new Date(),
) {
  const d = advanceDunningSchema.parse(rawInput);
  const existing = (
    await db.query(
      "SELECT * FROM saas_subscription_invoices WHERE id=$1 AND property_id=$2 FOR UPDATE",
      [d.saasInvoiceId, propertyId],
    )
  ).rows[0];
  if (!existing)
    throw new HttpError(404, "SaaS subscription invoice not found");

  const stageByAction: Record<string, { stage: number; status: string }> = {
    reminder_1: { stage: 1, status: "past_due" },
    reminder_2: { stage: 2, status: "past_due" },
    grace_warning: { stage: 3, status: "past_due" },
    suspension_pending: { stage: 4, status: "past_due" },
    settled: { stage: existing.dunning_stage as number, status: "paid" },
    waived: { stage: existing.dunning_stage as number, status: "void" },
  };
  const next = stageByAction[d.actionTaken];

  const updated = (
    await db.query(
      `UPDATE saas_subscription_invoices
       SET status=$1, dunning_stage=$2, paid_at=CASE WHEN $1='paid' THEN $3 ELSE paid_at END
       WHERE id=$4 AND property_id=$5 RETURNING *`,
      [next.status, next.stage, nowUtc, existing.id, propertyId],
    )
  ).rows[0];
  const evt = (
    await db.query(
      `INSERT INTO saas_dunning_events(property_id,saas_invoice_id,dunning_stage,action_taken,notes,actor_id)
       VALUES($1,$2,$3,$4,$5,$6) RETURNING *`,
      [propertyId, existing.id, next.stage, d.actionTaken, d.notes, user.id],
    )
  ).rows[0];
  await audit(
    db,
    user.id,
    `saas.dunning.${d.actionTaken}`,
    "saas_subscription_invoice",
    existing.id,
  );
  return { invoice: updated, event: evt };
}
