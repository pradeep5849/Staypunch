import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Pool, type PoolClient } from "pg";
import { createRoomCategory } from "../../lib/s1b/property-model";
import { setCalendarCapacity } from "../../lib/s1b/inventory-ledger";
import { createRatePlan } from "../../lib/s1b/rate-service";
import { createGuestProfile } from "../../lib/s2/guest-crm";
import { createReservation } from "../../lib/s2/reservation-service";
import {
  createPaymentIntent,
  openOrGetReservationFolio,
  postFolioLineItem,
  processVerifiedPaymentEvent,
  signWebhookPayload,
} from "../../lib/s2/payments-folio";
import {
  advanceSaasDunning,
  computeIndianGstinChecksum,
  createCorporateAccount,
  createPaymentLink,
  createVendorExpense,
  generateNightAuditJournalBatch,
  getArApAgingSummary,
  issueSaasSubscriptionInvoice,
  issueTaxInvoiceOrNote,
  openPaymentDispute,
  reconcileAgentCommissionPayout,
  recordAgentCommission,
  recordCashBankLedgerEntry,
  recordCityLedgerPayment,
  recordPaymentLinkReminderOrSettlement,
  recordVendorExpensePayment,
  splitFolioToPayer,
  updatePaymentDispute,
} from "../../lib/s3/accounting-gst-service";
import type { Actor } from "../../lib/security";

const dbUrl = process.env.TEST_DATABASE_URL;

async function withActor<T>(
  pool: Pool,
  actorId: string | null,
  fn: (db: PoolClient) => Promise<T>,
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

function makeGstin(state: string, panCore: string): string {
  const prefix = `${state}${panCore}1Z`;
  return `${prefix}${computeIndianGstinChecksum(prefix)}`;
}

async function seedPropertyWithSub(
  pool: Pool,
  tag: string,
  countryCode: string,
  currencyCode: string,
  minorUnits: number,
  sellerGstin: string | null,
  sellerState: string | null,
) {
  const userId = randomUUID();
  const orgId = randomUUID();
  const propId = randomUUID();
  const user: Actor = {
    id: userId,
    email: `s3-acc-${tag}-${userId.slice(0, 8)}@example.test`,
    name: `Finance Owner ${tag}`,
    platform_role: "customer",
    status: "active",
    email_verified_at: new Date(),
  };
  await withActor(pool, null, async (db) => {
    await db.query(
      "INSERT INTO users(id,email,name,password_hash) VALUES($1,$2,$3,$4)",
      [user.id, user.email, user.name, `hash-${randomUUID()}`],
    );
    await db.query("SELECT set_config('app.user_id',$1,true)", [user.id]);
    await db.query(
      "INSERT INTO organizations(id,name,owner_id) VALUES($1,$2,$3)",
      [orgId, `Finance Org ${tag}`, user.id],
    );
    await db.query(
      `INSERT INTO properties(
         id,organization_id,name,legal_entity_name,seller_gstin,seller_state_code,
         type,status,timezone,currency_code,currency_minor_units,
         locale,country_code,current_business_date
       )
       VALUES($1,$2,$3,$4,$5,$6,'hotel','active','Asia/Kolkata',$7,$8,'en-IN',$9,'2027-05-01')`,
      [
        propId,
        orgId,
        `Finance Hotel ${tag}`,
        `StayPunch Hospitality Pvt Ltd ${tag}`,
        sellerGstin,
        sellerState,
        currencyCode,
        minorUnits,
        countryCode,
      ],
    );
    await db.query(
      "INSERT INTO memberships(property_id,user_id,role) VALUES($1,$2,'owner')",
      [propId, user.id],
    );
    await db.query(
      "INSERT INTO subscriptions(property_id,plan_id,status) VALUES($1,'premium','active')",
      [propId],
    );
  });
  return { user, orgId, propId };
}

test(
  "Stage S3-2: unified folio, split/corporate city ledger, India GST & global invoices/credit notes, payment links/disputes, AR/AP/commissions, balanced double-entry journals, SaaS dunning & RLS",
  { skip: !dbUrl },
  async () => {
    const pool = new Pool({ connectionString: dbUrl });
    try {
      const sellerGstinKA = makeGstin("29", "AAACS1234A");
      const buyerGstinKA = makeGstin("29", "AABCT5678B");
      const buyerGstinMH = makeGstin("27", "AACCM9012C");
      const vendorGstinKA = makeGstin("29", "AADCV3456D");

      const tenantIN = await seedPropertyWithSub(
        pool,
        "india",
        "IN",
        "INR",
        2,
        sellerGstinKA,
        "29",
      );
      const tenantUS = await seedPropertyWithSub(
        pool,
        "usa",
        "US",
        "USD",
        2,
        null,
        null,
      );

      // 1. Setup room category, reservation, unified folio postings (room, F&B, activity, tax) & simulator capture.
      const resCtx = await withActor(pool, tenantIN.user.id, async (db) => {
        const rt = await createRoomCategory(
          db,
          tenantIN.user,
          "owner",
          tenantIN.propId,
          {
            name: "Club Room",
            categoryKind: "room",
            inventoryMode: "physical",
            capacity: 2,
            units: 3,
            baseOccupancy: 2,
            maxAdults: 2,
          },
        );
        await setCalendarCapacity(db, tenantIN.user, tenantIN.propId, {
          roomTypeId: rt.id,
          startDate: "2027-05-01",
          endDate: "2027-05-10",
          totalCapacity: 3,
        });
        const rp = await createRatePlan(db, tenantIN.user, tenantIN.propId, {
          code: "CORP-BAR",
          name: "Corporate Rate",
          roomTypeId: rt.id,
          pricingMode: "tax_exclusive",
          baseRateMinor: 600000, // INR 6000.00
          baseOccupancy: 2,
          currencyCode: "INR",
        });
        const guest = await createGuestProfile(
          db,
          tenantIN.user,
          tenantIN.propId,
          {
            firstName: "Rohan",
            lastName: "Kulkarni",
            email: `rohan-${randomUUID().slice(0, 6)}@example.test`,
          },
        );
        const created = await createReservation(
          db,
          tenantIN.user,
          tenantIN.propId,
          {
            primaryGuestId: guest.id,
            bookingSource: "corporate",
            idempotencyKey: `s32-res-${randomUUID()}`,
            confirmImmediately: false,
            rooms: [
              {
                roomTypeId: rt.id,
                ratePlanId: rp.id,
                checkInDate: "2027-05-01",
                checkOutDate: "2027-05-03",
                adults: 2,
              },
            ],
          },
          new Date("2027-05-01T10:00:00Z"),
        );

        const opened = await openOrGetReservationFolio(
          db,
          tenantIN.user,
          tenantIN.propId,
          created.reservation.id,
          new Date("2027-05-01T10:05:00Z"),
        );

        // Unified folio postings: F&B charge + activity charge (G-01).
        await postFolioLineItem(
          db,
          tenantIN.user,
          tenantIN.propId,
          {
            folioId: opened.folio.id,
            entryType: "fb_charge",
            direction: "debit",
            description: "Dinner Buffet - Coffee Shop",
            amountMinor: BigInt(150000),
            idempotencyKey: `fb-${randomUUID()}`,
          },
          new Date("2027-05-01T14:00:00Z"),
        );
        await postFolioLineItem(
          db,
          tenantIN.user,
          tenantIN.propId,
          {
            folioId: opened.folio.id,
            entryType: "activity_charge",
            direction: "debit",
            description: "Guided Coffee Estate Walk",
            amountMinor: BigInt(80000),
            idempotencyKey: `act-${randomUUID()}`,
          },
          new Date("2027-05-01T15:00:00Z"),
        );

        // Simulator payment intent & verified capture so dispute can be opened against captured funds.
        const intent = await createPaymentIntent(
          db,
          tenantIN.user,
          tenantIN.propId,
          {
            reservationId: created.reservation.id,
            folioId: opened.folio.id,
            provider: "simulator",
            paymentMethodType: "card",
            intentType: "deposit",
            amountMinor: BigInt(500000),
            idempotencyKey: `pi-${randomUUID()}`,
          },
          new Date("2027-05-01T10:10:00Z"),
        );
        const webhookSigningKey = `whsec-${randomUUID()}`;
        const rawPayload = JSON.stringify({
          provider: "simulator",
          providerEventId: `evt-${randomUUID()}`,
          paymentIntentId: intent.intent.id,
          eventType: "payment.captured",
          amountMinor: "500000",
        });
        const sig = signWebhookPayload(rawPayload, webhookSigningKey);
        await processVerifiedPaymentEvent(
          db,
          tenantIN.user,
          tenantIN.propId,
          {
            provider: "simulator",
            providerEventId: JSON.parse(rawPayload).providerEventId,
            paymentIntentId: intent.intent.id,
            eventType: "payment.captured",
            amountMinor: BigInt(500000),
            currencyCode: "INR",
            rawPayload,
            signatureHex: sig,
          },
          webhookSigningKey,
          new Date("2027-05-01T10:12:00Z"),
        );

        return {
          reservationId: created.reservation.id,
          folioId: opened.folio.id,
          paymentIntentId: intent.intent.id,
        };
      });

      // 2. Corporate account, split folio & city ledger credit-limit guard + settlement (G-02, G-10).
      await withActor(pool, tenantIN.user.id, async (db) => {
        const corp = await createCorporateAccount(
          db,
          tenantIN.user,
          tenantIN.propId,
          {
            accountCode: "CORP-INFY",
            accountType: "corporate",
            legalName: "Infosys Tech Park Pvt Ltd",
            gstin: buyerGstinKA,
            creditLimitMinor: BigInt(1000000), // INR 10,000 limit
            paymentTermsDays: 15,
          },
          new Date("2027-05-01T11:00:00Z"),
        );

        // Over-limit split must be rejected.
        await assert.rejects(
          () =>
            splitFolioToPayer(
              db,
              tenantIN.user,
              tenantIN.propId,
              {
                sourceFolioId: resCtx.folioId,
                amountMinor: BigInt(1500000),
                payerType: "corporate",
                payerName: corp.legal_name,
                corporateAccountId: corp.id,
                postToCityLedger: true,
                idempotencyKey: `split-over-${randomUUID()}`,
              },
              new Date("2027-05-01T11:05:00Z"),
            ),
          /credit limit/i,
        );

        const split = await splitFolioToPayer(
          db,
          tenantIN.user,
          tenantIN.propId,
          {
            sourceFolioId: resCtx.folioId,
            amountMinor: BigInt(600000),
            payerType: "corporate",
            payerName: corp.legal_name,
            corporateAccountId: corp.id,
            postToCityLedger: true,
            description: "Room charges billed to corporate account",
            idempotencyKey: `split-ok-${randomUUID()}`,
          },
          new Date("2027-05-01T11:10:00Z"),
        );
        assert.ok(split.childFolio.id);
        assert.ok(split.cityLedgerEntry);
        assert.equal(split.cityLedgerEntry.status, "open");

        const partial = await recordCityLedgerPayment(
          db,
          tenantIN.user,
          tenantIN.propId,
          {
            entryId: split.cityLedgerEntry.id,
            amountMinor: BigInt(250000),
            accountBucket: "bank_account",
            reference: "NEFT-20270501-01",
            idempotencyKey: `cl-part-${randomUUID()}`,
          },
          new Date("2027-05-01T12:00:00Z"),
        );
        assert.equal(partial.entry.status, "partially_paid");

        // 3. India GST B2B Intra-state invoice (CGST+SGST), Inter-state invoice (IGST), Credit Note & Over-Credit guard (G-06, G-07, G-08).
        const inv1Key = `inv-intra-${randomUUID()}`;
        const inv1 = await issueTaxInvoiceOrNote(
          db,
          tenantIN.user,
          tenantIN.propId,
          {
            folioId: split.childFolio.id,
            reservationId: resCtx.reservationId,
            corporateAccountId: corp.id,
            documentType: "tax_invoice",
            taxJurisdiction: "IN",
            buyerName: corp.legal_name,
            buyerGstin: buyerGstinKA,
            lines: [
              {
                description: "Room Stay - Club Room (2 nights)",
                hsnSacCode: "996311",
                quantity: 2,
                unitPriceMinor: BigInt(300000),
                taxRateBps: 1200,
              },
            ],
            idempotencyKey: inv1Key,
          },
          new Date("2027-05-01T12:15:00Z"),
        );
        assert.equal(inv1.invoice.invoice_number, "INV-FY2728-00001");
        assert.equal(inv1.invoice.supply_type, "b2b");
        assert.equal(inv1.invoice.cgst_minor, "36000");
        assert.equal(inv1.invoice.sgst_minor, "36000");
        assert.equal(inv1.invoice.igst_minor, "0");
        assert.equal(inv1.invoice.grand_total_minor, "672000");

        // Idempotent replay returns same invoice number.
        const inv1Replay = await issueTaxInvoiceOrNote(
          db,
          tenantIN.user,
          tenantIN.propId,
          {
            documentType: "tax_invoice",
            buyerName: corp.legal_name,
            lines: [
              {
                description: "Room Stay",
                unitPriceMinor: BigInt(300000),
              },
            ],
            idempotencyKey: inv1Key,
          },
        );
        assert.equal(inv1Replay.idempotentReplay, true);
        assert.equal(inv1Replay.invoice.id, inv1.invoice.id);

        // Inter-state B2B invoice (Maharashtra buyer -> Karnataka seller -> IGST).
        const inv2 = await issueTaxInvoiceOrNote(
          db,
          tenantIN.user,
          tenantIN.propId,
          {
            documentType: "tax_invoice",
            taxJurisdiction: "IN",
            buyerName: "Mumbai Ventures LLP",
            buyerGstin: buyerGstinMH,
            lines: [
              {
                description: "Executive Room Stay",
                hsnSacCode: "996311",
                quantity: 1,
                unitPriceMinor: BigInt(800000),
                taxRateBps: 1800,
              },
            ],
            idempotencyKey: `inv-inter-${randomUUID()}`,
          },
          new Date("2027-05-01T12:20:00Z"),
        );
        assert.equal(inv2.invoice.invoice_number, "INV-FY2728-00002");
        assert.equal(inv2.invoice.cgst_minor, "0");
        assert.equal(inv2.invoice.sgst_minor, "0");
        assert.equal(inv2.invoice.igst_minor, "144000");

        // Credit note referencing inv1 + over-credit rejection.
        const cn1 = await issueTaxInvoiceOrNote(
          db,
          tenantIN.user,
          tenantIN.propId,
          {
            originalInvoiceId: inv1.invoice.id,
            documentType: "credit_note",
            taxJurisdiction: "IN",
            buyerName: corp.legal_name,
            buyerGstin: buyerGstinKA,
            reason: "Billing rate correction",
            lines: [
              {
                description: "Room rate adjustment",
                hsnSacCode: "996311",
                quantity: 1,
                unitPriceMinor: BigInt(100000),
                taxRateBps: 1200,
              },
            ],
            idempotencyKey: `cn1-${randomUUID()}`,
          },
          new Date("2027-05-01T12:30:00Z"),
        );
        assert.equal(cn1.invoice.invoice_number, "CN-FY2728-00001");
        assert.equal(cn1.invoice.grand_total_minor, "112000");

        await assert.rejects(
          () =>
            issueTaxInvoiceOrNote(db, tenantIN.user, tenantIN.propId, {
              originalInvoiceId: inv1.invoice.id,
              documentType: "credit_note",
              taxJurisdiction: "IN",
              buyerName: corp.legal_name,
              buyerGstin: buyerGstinKA,
              lines: [
                {
                  description: "Excessive credit",
                  quantity: 1,
                  unitPriceMinor: BigInt(600000),
                  taxRateBps: 1200,
                },
              ],
              idempotencyKey: `cn-over-${randomUUID()}`,
            }),
          /exceed original invoice/i,
        );

        // 4. Payment link D-012 guard + simulator link reminder & settlement (G-04) + Dispute evidence lifecycle (G-05).
        await assert.rejects(
          () =>
            createPaymentLink(db, tenantIN.user, tenantIN.propId, {
              reservationId: resCtx.reservationId,
              folioId: resCtx.folioId,
              provider: "disabled",
              amountMinor: BigInt(100000),
              idempotencyKey: `pl-dis-${randomUUID()}`,
            }),
          /disabled/i,
        );
        const pl = await createPaymentLink(db, tenantIN.user, tenantIN.propId, {
          reservationId: resCtx.reservationId,
          folioId: resCtx.folioId,
          provider: "simulator",
          recipientEmail: "guest@example.test",
          amountMinor: BigInt(150000),
          idempotencyKey: `pl-sim-${randomUUID()}`,
        });
        const reminded = await recordPaymentLinkReminderOrSettlement(
          db,
          tenantIN.user,
          tenantIN.propId,
          pl.paymentLink.id,
          "remind",
        );
        assert.equal(reminded.reminder_count, 1);
        const settledLink = await recordPaymentLinkReminderOrSettlement(
          db,
          tenantIN.user,
          tenantIN.propId,
          pl.paymentLink.id,
          "settle",
          "SETL-2027-001",
        );
        assert.equal(settledLink.settlement_status, "settled");

        const dispute = await openPaymentDispute(
          db,
          tenantIN.user,
          tenantIN.propId,
          {
            paymentIntentId: resCtx.paymentIntentId,
            providerDisputeId: `dp_${randomUUID().slice(0, 8)}`,
            reasonCode: "services_not_received",
            amountMinor: BigInt(200000),
            evidenceItems: [
              {
                kind: "signed_reg_card",
                summary: "Guest signed registration card at check-in",
              },
            ],
          },
        );
        const updatedDispute = await updatePaymentDispute(
          db,
          tenantIN.user,
          tenantIN.propId,
          {
            disputeId: dispute.id,
            status: "won",
            appendEvidence: {
              kind: "gst_invoice",
              summary: "Issued GST invoice INV-FY2728-00001",
            },
            resolutionNotes: "Issuer resolved in property favor",
          },
        );
        assert.equal(updatedDispute.status, "won");
        assert.equal((updatedDispute.evidence_items as unknown[]).length, 2);

        // 5. Petty cash, vendor expense AP bill + payment, agent commission payout reconciliation & AR/AP aging (G-09, G-10).
        await recordCashBankLedgerEntry(db, tenantIN.user, tenantIN.propId, {
          accountBucket: "petty_cash",
          entryDirection: "outflow",
          category: "petty_cash_expense",
          amountMinor: BigInt(25000),
          description: "Fresh flowers for lobby",
          idempotencyKey: `pc-${randomUUID()}`,
        });
        const bill = await createVendorExpense(
          db,
          tenantIN.user,
          tenantIN.propId,
          {
            vendorName: "Karnataka Linen Suppliers",
            vendorGstin: vendorGstinKA,
            billNumber: "KLS-2027-99",
            expenseCategory: "housekeeping_supplies",
            billDate: "2027-04-01",
            dueDate: "2027-04-15",
            subtotalMinor: BigInt(100000),
            taxMinor: BigInt(18000),
          },
        );
        await recordVendorExpensePayment(db, tenantIN.user, tenantIN.propId, {
          expenseId: bill.id,
          amountMinor: BigInt(50000),
          accountBucket: "bank_account",
          idempotencyKey: `ap-part-${randomUUID()}`,
        });

        const aging = await getArApAgingSummary(
          db,
          tenantIN.propId,
          "2027-05-01",
        );
        assert.equal(aging.receivablesAgingMinor.current, "350000"); // 600k - 250k paid, due 2027-05-16
        assert.equal(aging.payablesAgingMinor["1_30"], "68000"); // 118k - 50k paid, 16 days overdue

        const comm = await recordAgentCommission(
          db,
          tenantIN.user,
          tenantIN.propId,
          {
            reservationId: resCtx.reservationId,
            corporateAccountId: corp.id,
            channelOrAgentName: "Global Travel Desk",
            grossBookingMinor: BigInt(1200000),
            commissionRateBps: 1500, // 15% = 180000
            taxOnCommissionRateBps: 1800, // 18% of 180000 = 32400 -> net expected = 987600
          },
        );
        assert.equal(comm.net_payout_expected_minor, "987600");
        const rec = await reconcileAgentCommissionPayout(
          db,
          tenantIN.user,
          tenantIN.propId,
          {
            commissionId: comm.id,
            payoutReceivedMinor: BigInt(987600),
            payoutReference: "PAYOUT-GTD-001",
          },
        );
        assert.equal(rec.commission.status, "reconciled");
        assert.equal(rec.varianceMinor, "0");

        // 6. Double-entry balanced Night-Audit Journal generation & CSV export (G-11).
        const jrnKey = `jrn-2027-05-01-${randomUUID()}`;
        const journal = await generateNightAuditJournalBatch(
          db,
          tenantIN.user,
          tenantIN.propId,
          "2027-05-01",
          jrnKey,
        );
        assert.equal(
          journal.batch.total_debit_minor,
          journal.batch.total_credit_minor,
        );
        assert.ok(BigInt(journal.batch.total_debit_minor) > BigInt(0));
        assert.ok(journal.csv.includes("account_code"));
        assert.ok(journal.csv.includes("4020")); // F&B Revenue
        assert.ok(journal.csv.includes("4030")); // Activities Revenue

        // 7. StayPunch SaaS subscription billing invoice & append-only dunning progression (G-12).
        const saas = await issueSaasSubscriptionInvoice(
          db,
          tenantIN.user,
          tenantIN.propId,
          {
            billingPeriodStart: "2027-05-01",
            billingPeriodEnd: "2027-05-31",
            subtotalMinor: BigInt(499900),
            taxRateBps: 1800,
            dueDate: "2027-05-10",
            idempotencyKey: `saas-may-${randomUUID()}`,
          },
        );
        assert.equal(saas.invoice.status, "open");
        const dun1 = await advanceSaasDunning(
          db,
          tenantIN.user,
          tenantIN.propId,
          {
            saasInvoiceId: saas.invoice.id,
            actionTaken: "reminder_1",
            notes: "First polite reminder logged",
          },
        );
        assert.equal(dun1.invoice.status, "past_due");
        assert.equal(dun1.invoice.dunning_stage, 1);
      });

      // 8. Global non-India property issues USD tax invoice cleanly (D-010 preservation).
      await withActor(pool, tenantUS.user.id, async (db) => {
        const usInv = await issueTaxInvoiceOrNote(
          db,
          tenantUS.user,
          tenantUS.propId,
          {
            documentType: "tax_invoice",
            taxJurisdiction: "US",
            buyerName: "Pacific Coast Guest",
            currencyCode: "USD",
            lines: [
              {
                description: "Oceanfront Room (1 night)",
                hsnSacCode: "LODGING",
                quantity: 1,
                unitPriceMinor: BigInt(25000),
                taxRateBps: 1000,
              },
            ],
            idempotencyKey: `us-inv-${randomUUID()}`,
          },
        );
        assert.equal(usInv.invoice.currency_code, "USD");
        assert.equal(usInv.invoice.cgst_minor, "0");
        assert.equal(usInv.invoice.igst_minor, "0");
        assert.equal(usInv.invoice.cess_or_other_tax_minor, "2500");
        assert.equal(usInv.invoice.grand_total_minor, "27500");

        // Strict cross-tenant RLS denial: US tenant sees zero Indian tenant accounting rows.
        const leakedInv = (
          await db.query("SELECT id FROM tax_invoices WHERE property_id=$1", [
            tenantIN.propId,
          ])
        ).rows;
        const leakedJrn = (
          await db.query(
            "SELECT id FROM accounting_journal_batches WHERE property_id=$1",
            [tenantIN.propId],
          )
        ).rows;
        const leakedCash = (
          await db.query(
            "SELECT id FROM cash_bank_ledger_entries WHERE property_id=$1",
            [tenantIN.propId],
          )
        ).rows;
        assert.equal(leakedInv.length, 0);
        assert.equal(leakedJrn.length, 0);
        assert.equal(leakedCash.length, 0);
      });

      // 9. Append-only immutability checks across all 5 new append-only S3-2 tables.
      for (const tbl of [
        "tax_invoice_lines",
        "cash_bank_ledger_entries",
        "accounting_journal_batches",
        "accounting_journal_lines",
        "saas_dunning_events",
      ]) {
        await assert.rejects(() =>
          withActor(pool, tenantIN.user.id, (db) =>
            db.query(`DELETE FROM ${tbl} WHERE property_id=$1`, [
              tenantIN.propId,
            ]),
          ),
        );
      }
    } finally {
      await pool.end();
    }
  },
);
