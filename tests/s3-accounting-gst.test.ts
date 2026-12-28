import { test } from "node:test";
import assert from "node:assert/strict";
import {
  computeAgingBucket,
  computeIndianFiscalYear,
  computeIndianGstinChecksum,
  computeTaxLineSplit,
  formatJournalBatchCsv,
  sanitizeCsvCell,
  validateIndianGstin,
  verifyBalancedJournal,
} from "../lib/s3/accounting-gst-service";

test("Indian GSTIN checksum validation extracts state code and rejects malformed or bad-checksum GSTINs", () => {
  const prefix = "29ABCDE1234F1Z";
  const validGstin = `${prefix}${computeIndianGstinChecksum(prefix)}`;
  const res = validateIndianGstin(validGstin.toLowerCase());
  assert.equal(res.valid, true);
  assert.equal(res.stateCode, "29");
  assert.equal(res.normalized, validGstin);

  // Tampered checksum must fail.
  const badCheck = `${prefix}${validGstin[14] === "A" ? "B" : "A"}`;
  assert.equal(validateIndianGstin(badCheck).valid, false);
  // Invalid state code 99 must fail.
  const badStatePrefix = "99ABCDE1234F1Z";
  assert.equal(
    validateIndianGstin(
      `${badStatePrefix}${computeIndianGstinChecksum(badStatePrefix)}`,
    ).valid,
    false,
  );
});

test("Indian fiscal year and deterministic GST / global tax split preserve integer precision without penny drift", () => {
  assert.equal(computeIndianFiscalYear("2027-03-31"), "FY2627");
  assert.equal(computeIndianFiscalYear("2027-04-01"), "FY2728");

  // Intra-state India GST (12% on odd minor amount 10001 -> tax = 1200, CGST 600 + SGST 600).
  const intra = computeTaxLineSplit({
    taxableMinor: BigInt(10001),
    taxRateBps: 1200,
    taxJurisdiction: "IN",
    sellerStateCode: "29",
    placeOfSupplyState: "29",
  });
  assert.equal(intra.cgstMinor + intra.sgstMinor, intra.totalTaxMinor);
  assert.equal(intra.igstMinor, BigInt(0));
  assert.equal(intra.totalTaxMinor, BigInt(1200));

  // Odd total tax (e.g. 5% on 10010 -> 501 paise -> CGST 250 + SGST 251 = 501 exact, zero drift).
  const oddIntra = computeTaxLineSplit({
    taxableMinor: BigInt(10010),
    taxRateBps: 500,
    taxJurisdiction: "IN",
    sellerStateCode: "29",
    placeOfSupplyState: "29",
  });
  assert.equal(oddIntra.totalTaxMinor, BigInt(501));
  assert.equal(oddIntra.cgstMinor + oddIntra.sgstMinor, BigInt(501));

  // Inter-state India GST (18% IGST + 1% compound cess on taxable+IGST).
  const inter = computeTaxLineSplit({
    taxableMinor: BigInt(100000),
    taxRateBps: 1800,
    compoundTaxRateBps: 100,
    taxJurisdiction: "IN",
    sellerStateCode: "29",
    placeOfSupplyState: "27",
  });
  assert.equal(inter.cgstMinor, BigInt(0));
  assert.equal(inter.sgstMinor, BigInt(0));
  assert.equal(inter.igstMinor, BigInt(18000));
  assert.equal(inter.otherTaxMinor, BigInt(1180)); // 1% of 118000
  assert.equal(inter.lineTotalMinor, BigInt(119180));

  // Non-India global tax jurisdiction (e.g. UK VAT 20%) routes to otherTaxMinor with zero CGST/SGST/IGST.
  const ukVat = computeTaxLineSplit({
    taxableMinor: BigInt(20000),
    taxRateBps: 2000,
    taxJurisdiction: "GB",
  });
  assert.equal(ukVat.cgstMinor, BigInt(0));
  assert.equal(ukVat.sgstMinor, BigInt(0));
  assert.equal(ukVat.igstMinor, BigInt(0));
  assert.equal(ukVat.otherTaxMinor, BigInt(4000));
  assert.equal(ukVat.lineTotalMinor, BigInt(24000));

  // Tax-exempt supply yields zero tax.
  const exempt = computeTaxLineSplit({
    taxableMinor: BigInt(50000),
    taxRateBps: 1800,
    taxJurisdiction: "IN",
    sellerStateCode: "29",
    placeOfSupplyState: "29",
    isExempt: true,
  });
  assert.equal(exempt.totalTaxMinor, BigInt(0));
  assert.equal(exempt.lineTotalMinor, BigInt(50000));
});

test("aging buckets, double-entry balance validation, and CSV formula-injection defense work deterministically", () => {
  assert.deepEqual(computeAgingBucket("2027-05-10", "2027-05-01"), {
    bucket: "current",
    daysOverdue: 0,
  });
  assert.deepEqual(computeAgingBucket("2027-04-20", "2027-05-01"), {
    bucket: "1_30",
    daysOverdue: 11,
  });
  assert.deepEqual(computeAgingBucket("2027-03-15", "2027-05-01"), {
    bucket: "31_60",
    daysOverdue: 47,
  });
  assert.deepEqual(computeAgingBucket("2027-02-15", "2027-05-01"), {
    bucket: "61_90",
    daysOverdue: 75,
  });
  assert.deepEqual(computeAgingBucket("2027-01-01", "2027-05-01"), {
    bucket: "90_plus",
    daysOverdue: 120,
  });

  const balanced = verifyBalancedJournal([
    {
      accountCode: "1200",
      accountName: "Guest Ledger",
      debitMinor: BigInt(112000),
      creditMinor: BigInt(0),
    },
    {
      accountCode: "4010",
      accountName: "Room Revenue",
      debitMinor: BigInt(0),
      creditMinor: BigInt(100000),
    },
    {
      accountCode: "2100",
      accountName: "Tax Payable",
      debitMinor: BigInt(0),
      creditMinor: BigInt(12000),
    },
  ]);
  assert.equal(balanced.balanced, true);
  assert.equal(balanced.totalDebitMinor, BigInt(112000));

  const unbalanced = verifyBalancedJournal([
    {
      accountCode: "1200",
      accountName: "Guest Ledger",
      debitMinor: BigInt(100000),
      creditMinor: BigInt(0),
    },
    {
      accountCode: "4010",
      accountName: "Room Revenue",
      debitMinor: BigInt(0),
      creditMinor: BigInt(99999),
    },
  ]);
  assert.equal(unbalanced.balanced, false);

  assert.equal(sanitizeCsvCell("=SUM(A1:A2)"), "'=SUM(A1:A2)");
  assert.equal(sanitizeCsvCell("+cmd|' /C calc'!A0"), "'+cmd|' /C calc'!A0");
  const csv = formatJournalBatchCsv(
    {
      batch_number: "JRN-20270501-ABCD",
      business_date: "2027-05-01",
      currency_code: "INR",
    },
    [
      {
        line_number: 1,
        account_code: "1200",
        account_name: "Guest Ledger",
        debit_minor: "10000",
        credit_minor: "0",
        reference_type: "night_audit",
        reference_id: "2027-05-01",
        memo: "=EVIL()",
      },
    ],
  );
  assert.ok(csv.includes("'=EVIL()"));
});
