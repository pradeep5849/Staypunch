-- Stage S3 Slice 2: Unified Folio Extensions, Split Billing, Corporate/City Ledger,
-- India GST & Global Tax Invoicing, Credit/Debit Notes, Payment Links & Disputes,
-- Cash/Bank/Expense/AR-AP/Commission Ledgers, Double-Entry Night-Audit Journals,
-- and StayPunch SaaS Subscription Billing Foundation (G-01..G-12; D-010..D-013).
-- Zero live PSP charges enabled; payment links/billing respect D-012 provider boundary.

-- Additively add seller legal & India GST registration fields to properties (optional for non-India properties per D-010).
ALTER TABLE properties
  ADD COLUMN legal_entity_name text NOT NULL DEFAULT '',
  ADD COLUMN seller_gstin text,
  ADD COLUMN seller_state_code text CHECK(seller_state_code IS NULL OR seller_state_code ~ '^[0-9]{2}$');

-- Additively widen folio_line_items.entry_type for unified F&B and activity postings (G-01).
ALTER TABLE folio_line_items DROP CONSTRAINT IF EXISTS folio_line_items_entry_type_check;
ALTER TABLE folio_line_items ADD CONSTRAINT folio_line_items_entry_type_check
  CHECK(entry_type IN (
    'room_charge','fb_charge','activity_charge','tax','package','extra_fee',
    'early_checkin','late_checkout','discount','adjustment','payment','refund','reversal'
  ));

-- Additively widen payment_intents.intent_type to support pre_authorization (G-03).
ALTER TABLE payment_intents DROP CONSTRAINT IF EXISTS payment_intents_intent_type_check;
ALTER TABLE payment_intents ADD CONSTRAINT payment_intents_intent_type_check
  CHECK(intent_type IN ('deposit','pre_authorization','full_payment','balance','incidental'));

-- Corporate / B2B & Travel Agent Accounts for corporate billing and city ledger (G-02, G-07, G-10).
CREATE TABLE corporate_accounts(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  property_id uuid NOT NULL,
  account_code text NOT NULL CHECK(account_code = upper(trim(account_code)) AND length(account_code) BETWEEN 2 AND 40),
  account_type text NOT NULL DEFAULT 'corporate' CHECK(account_type IN ('corporate','travel_agent','ota_partner','government','other')),
  legal_name text NOT NULL,
  tax_id text,
  gstin text,
  state_code text CHECK(state_code IS NULL OR state_code ~ '^[0-9]{2}$'),
  billing_email text NOT NULL DEFAULT '',
  billing_address text NOT NULL DEFAULT '',
  currency_code text NOT NULL CHECK(currency_code ~ '^[A-Z]{3}$'),
  credit_limit_minor bigint NOT NULL DEFAULT 0 CHECK(credit_limit_minor >= 0),
  payment_terms_days int NOT NULL DEFAULT 30 CHECK(payment_terms_days BETWEEN 0 AND 365),
  status text NOT NULL DEFAULT 'active' CHECK(status IN ('active','on_hold','closed')),
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(property_id, organization_id) REFERENCES properties(id, organization_id) ON DELETE CASCADE,
  UNIQUE(property_id, account_code),
  UNIQUE(id, property_id)
);
CREATE INDEX corporate_accounts_property_idx ON corporate_accounts(property_id, account_type, status);
CREATE TRIGGER corporate_accounts_touch BEFORE UPDATE ON corporate_accounts FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- Additively extend folios for split bills, multiple payers, and corporate billing (G-02).
ALTER TABLE folios
  ADD COLUMN payer_type text NOT NULL DEFAULT 'guest' CHECK(payer_type IN ('guest','corporate','travel_agent','group')),
  ADD COLUMN payer_name text NOT NULL DEFAULT '',
  ADD COLUMN corporate_account_id uuid,
  ADD COLUMN parent_folio_id uuid;
ALTER TABLE folios
  ADD CONSTRAINT folios_corporate_fk FOREIGN KEY(corporate_account_id, property_id)
    REFERENCES corporate_accounts(id, property_id) ON DELETE SET NULL,
  ADD CONSTRAINT folios_parent_fk FOREIGN KEY(parent_folio_id, property_id)
    REFERENCES folios(id, property_id) ON DELETE SET NULL;

-- City ledger / Accounts Receivable invoices & aging tracker (G-02, G-10).
CREATE TABLE city_ledger_entries(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  corporate_account_id uuid NOT NULL,
  folio_id uuid,
  reservation_id uuid,
  reference_number text NOT NULL,
  currency_code text NOT NULL CHECK(currency_code ~ '^[A-Z]{3}$'),
  amount_minor bigint NOT NULL CHECK(amount_minor > 0),
  paid_minor bigint NOT NULL DEFAULT 0 CHECK(paid_minor >= 0 AND paid_minor <= amount_minor),
  posted_date date NOT NULL,
  due_date date NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK(status IN ('open','partially_paid','settled','disputed','written_off')),
  notes text NOT NULL DEFAULT '',
  idempotency_key text NOT NULL,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(corporate_account_id, property_id) REFERENCES corporate_accounts(id, property_id) ON DELETE RESTRICT,
  FOREIGN KEY(folio_id, property_id) REFERENCES folios(id, property_id) ON DELETE SET NULL,
  FOREIGN KEY(reservation_id, property_id) REFERENCES reservations(id, property_id) ON DELETE SET NULL,
  CHECK(due_date >= posted_date),
  UNIQUE(property_id, idempotency_key),
  UNIQUE(id, property_id)
);
CREATE INDEX city_ledger_aging_idx ON city_ledger_entries(property_id, status, due_date);
CREATE TRIGGER city_ledger_entries_touch BEFORE UPDATE ON city_ledger_entries FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- Sequential India GST & Global Tax Invoices, Credit Notes, and Debit Notes (G-06, G-07, G-08).
CREATE TABLE tax_invoices(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  property_id uuid NOT NULL,
  folio_id uuid,
  reservation_id uuid,
  corporate_account_id uuid,
  original_invoice_id uuid,
  document_type text NOT NULL CHECK(document_type IN ('tax_invoice','credit_note','debit_note','bill_of_supply')),
  invoice_number text NOT NULL CHECK(invoice_number = upper(trim(invoice_number)) AND length(invoice_number) BETWEEN 4 AND 48),
  fiscal_year text NOT NULL CHECK(length(fiscal_year) BETWEEN 4 AND 12),
  sequence_number int NOT NULL CHECK(sequence_number >= 1),
  tax_jurisdiction text NOT NULL DEFAULT 'IN',
  supply_type text NOT NULL DEFAULT 'b2c' CHECK(supply_type IN ('b2b','b2c','export_with_tax','export_exempt','sez')),
  place_of_supply_state text,
  seller_legal_name text NOT NULL DEFAULT '',
  seller_gstin text,
  seller_state_code text,
  buyer_name text NOT NULL,
  buyer_gstin text,
  buyer_state_code text,
  buyer_address text NOT NULL DEFAULT '',
  exemption_code text,
  exemption_reason text NOT NULL DEFAULT '',
  currency_code text NOT NULL CHECK(currency_code ~ '^[A-Z]{3}$'),
  currency_minor_units smallint NOT NULL DEFAULT 2 CHECK(currency_minor_units BETWEEN 0 AND 4),
  taxable_subtotal_minor bigint NOT NULL DEFAULT 0 CHECK(taxable_subtotal_minor >= 0),
  cgst_minor bigint NOT NULL DEFAULT 0 CHECK(cgst_minor >= 0),
  sgst_minor bigint NOT NULL DEFAULT 0 CHECK(sgst_minor >= 0),
  igst_minor bigint NOT NULL DEFAULT 0 CHECK(igst_minor >= 0),
  cess_or_other_tax_minor bigint NOT NULL DEFAULT 0 CHECK(cess_or_other_tax_minor >= 0),
  total_tax_minor bigint NOT NULL DEFAULT 0 CHECK(total_tax_minor >= 0),
  round_off_minor bigint NOT NULL DEFAULT 0,
  grand_total_minor bigint NOT NULL DEFAULT 0 CHECK(grand_total_minor >= 0),
  issue_business_date date NOT NULL,
  status text NOT NULL DEFAULT 'issued' CHECK(status IN ('issued','cancelled')),
  reason text NOT NULL DEFAULT '',
  idempotency_key text NOT NULL,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(property_id, organization_id) REFERENCES properties(id, organization_id) ON DELETE CASCADE,
  FOREIGN KEY(folio_id, property_id) REFERENCES folios(id, property_id) ON DELETE SET NULL,
  FOREIGN KEY(reservation_id, property_id) REFERENCES reservations(id, property_id) ON DELETE SET NULL,
  FOREIGN KEY(corporate_account_id, property_id) REFERENCES corporate_accounts(id, property_id) ON DELETE SET NULL,
  FOREIGN KEY(original_invoice_id, property_id) REFERENCES tax_invoices(id, property_id) ON DELETE RESTRICT,
  UNIQUE(property_id, invoice_number),
  UNIQUE(property_id, document_type, fiscal_year, sequence_number),
  UNIQUE(property_id, idempotency_key),
  UNIQUE(id, property_id)
);
CREATE INDEX tax_invoices_property_date_idx ON tax_invoices(property_id, issue_business_date DESC, document_type);
CREATE TRIGGER tax_invoices_touch BEFORE UPDATE ON tax_invoices FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- Append-only line items for every issued tax invoice, credit note, or debit note (G-06, G-07, G-08).
CREATE TABLE tax_invoice_lines(
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  invoice_id uuid NOT NULL,
  line_number int NOT NULL CHECK(line_number >= 1),
  description text NOT NULL,
  hsn_sac_code text NOT NULL DEFAULT '996311',
  quantity int NOT NULL DEFAULT 1 CHECK(quantity >= 1),
  unit_price_minor bigint NOT NULL CHECK(unit_price_minor >= 0),
  discount_minor bigint NOT NULL DEFAULT 0 CHECK(discount_minor >= 0),
  taxable_value_minor bigint NOT NULL CHECK(taxable_value_minor >= 0),
  tax_rate_bps int NOT NULL DEFAULT 0 CHECK(tax_rate_bps BETWEEN 0 AND 100000),
  cgst_minor bigint NOT NULL DEFAULT 0 CHECK(cgst_minor >= 0),
  sgst_minor bigint NOT NULL DEFAULT 0 CHECK(sgst_minor >= 0),
  igst_minor bigint NOT NULL DEFAULT 0 CHECK(igst_minor >= 0),
  other_tax_minor bigint NOT NULL DEFAULT 0 CHECK(other_tax_minor >= 0),
  line_total_minor bigint NOT NULL CHECK(line_total_minor >= 0),
  tax_rule_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(invoice_id, property_id) REFERENCES tax_invoices(id, property_id) ON DELETE CASCADE
);
CREATE INDEX tax_invoice_lines_inv_idx ON tax_invoice_lines(property_id, invoice_id, line_number);

CREATE FUNCTION public.prevent_tax_invoice_line_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Tax invoice lines are append-only; issue a credit or debit note for adjustments';
END $$;
CREATE TRIGGER tax_invoice_lines_append_only
  BEFORE UPDATE OR DELETE ON tax_invoice_lines
  FOR EACH ROW EXECUTE FUNCTION public.prevent_tax_invoice_line_mutation();
REVOKE EXECUTE ON FUNCTION public.prevent_tax_invoice_line_mutation() FROM PUBLIC;

-- Payment links, reminders, and settlement status tracking behind D-012 provider boundary (G-04).
CREATE TABLE payment_links(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  reservation_id uuid NOT NULL,
  folio_id uuid NOT NULL,
  payment_intent_id uuid,
  provider text NOT NULL DEFAULT 'disabled' CHECK(provider IN ('disabled','simulator','manual_property')),
  link_code text NOT NULL CHECK(length(link_code) BETWEEN 8 AND 64),
  recipient_email text NOT NULL DEFAULT '',
  amount_minor bigint NOT NULL CHECK(amount_minor > 0),
  currency_code text NOT NULL CHECK(currency_code ~ '^[A-Z]{3}$'),
  status text NOT NULL DEFAULT 'created' CHECK(status IN ('created','sent','reminded','paid','settled','expired','cancelled')),
  settlement_status text NOT NULL DEFAULT 'unsettled' CHECK(settlement_status IN ('unsettled','pending_settlement','settled','disputed')),
  settlement_reference text,
  settled_at timestamptz,
  reminder_count int NOT NULL DEFAULT 0 CHECK(reminder_count >= 0),
  last_reminded_at timestamptz,
  expires_at timestamptz NOT NULL,
  idempotency_key text NOT NULL,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(reservation_id, property_id) REFERENCES reservations(id, property_id) ON DELETE RESTRICT,
  FOREIGN KEY(folio_id, property_id) REFERENCES folios(id, property_id) ON DELETE RESTRICT,
  FOREIGN KEY(payment_intent_id, property_id) REFERENCES payment_intents(id, property_id) ON DELETE SET NULL,
  UNIQUE(property_id, link_code),
  UNIQUE(property_id, idempotency_key),
  UNIQUE(id, property_id)
);
CREATE INDEX payment_links_property_idx ON payment_links(property_id, status, settlement_status);
CREATE TRIGGER payment_links_touch BEFORE UPDATE ON payment_links FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- Chargebacks & payment disputes with evidence packages and audit history (G-05).
CREATE TABLE payment_disputes(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  payment_intent_id uuid NOT NULL,
  folio_id uuid NOT NULL,
  provider_dispute_id text NOT NULL,
  reason_code text NOT NULL,
  amount_minor bigint NOT NULL CHECK(amount_minor > 0),
  currency_code text NOT NULL CHECK(currency_code ~ '^[A-Z]{3}$'),
  status text NOT NULL DEFAULT 'open' CHECK(status IN ('open','under_review','evidence_submitted','won','lost','withdrawn')),
  evidence_due_at timestamptz,
  evidence_items jsonb NOT NULL DEFAULT '[]'::jsonb,
  resolution_notes text NOT NULL DEFAULT '',
  resolved_at timestamptz,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(payment_intent_id, property_id) REFERENCES payment_intents(id, property_id) ON DELETE RESTRICT,
  FOREIGN KEY(folio_id, property_id) REFERENCES folios(id, property_id) ON DELETE RESTRICT,
  UNIQUE(property_id, provider_dispute_id),
  UNIQUE(id, property_id)
);
CREATE INDEX payment_disputes_property_idx ON payment_disputes(property_id, status, evidence_due_at);
CREATE TRIGGER payment_disputes_touch BEFORE UPDATE ON payment_disputes FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- Append-only Cash, Bank, UPI, Card & Petty Cash Ledger (G-09).
CREATE TABLE cash_bank_ledger_entries(
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  business_date date NOT NULL,
  account_bucket text NOT NULL CHECK(account_bucket IN ('cash_drawer','petty_cash','bank_account','upi_clearing','card_clearing')),
  entry_direction text NOT NULL CHECK(entry_direction IN ('inflow','outflow')),
  category text NOT NULL CHECK(category IN ('guest_payment','refund','petty_cash_expense','vendor_payout','bank_deposit','owner_draw','commission_payout','adjustment')),
  amount_minor bigint NOT NULL CHECK(amount_minor > 0),
  currency_code text NOT NULL CHECK(currency_code ~ '^[A-Z]{3}$'),
  reference_type text NOT NULL DEFAULT 'manual',
  reference_id text NOT NULL DEFAULT '',
  description text NOT NULL,
  idempotency_key text NOT NULL,
  actor_id uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(property_id, idempotency_key)
);
CREATE INDEX cash_bank_ledger_date_idx ON cash_bank_ledger_entries(property_id, business_date DESC, account_bucket);

CREATE FUNCTION public.prevent_cash_bank_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Cash and bank ledger entries are append-only';
END $$;
CREATE TRIGGER cash_bank_ledger_append_only
  BEFORE UPDATE OR DELETE ON cash_bank_ledger_entries
  FOR EACH ROW EXECUTE FUNCTION public.prevent_cash_bank_mutation();
REVOKE EXECUTE ON FUNCTION public.prevent_cash_bank_mutation() FROM PUBLIC;

-- Vendor bills & property expenses / Accounts Payable (G-09, G-10).
CREATE TABLE vendor_expenses(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  vendor_name text NOT NULL,
  vendor_gstin text,
  bill_number text NOT NULL,
  expense_category text NOT NULL CHECK(expense_category IN ('housekeeping_supplies','maintenance','utilities','fb_procurement','marketing','staff','software','commission','other')),
  bill_date date NOT NULL,
  due_date date NOT NULL,
  currency_code text NOT NULL CHECK(currency_code ~ '^[A-Z]{3}$'),
  subtotal_minor bigint NOT NULL CHECK(subtotal_minor >= 0),
  tax_minor bigint NOT NULL DEFAULT 0 CHECK(tax_minor >= 0),
  total_minor bigint NOT NULL CHECK(total_minor > 0),
  paid_minor bigint NOT NULL DEFAULT 0 CHECK(paid_minor >= 0 AND paid_minor <= total_minor),
  status text NOT NULL DEFAULT 'unpaid' CHECK(status IN ('unpaid','partially_paid','paid','disputed','void')),
  notes text NOT NULL DEFAULT '',
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK(due_date >= bill_date),
  UNIQUE(property_id, vendor_name, bill_number),
  UNIQUE(id, property_id)
);
CREATE INDEX vendor_expenses_ap_idx ON vendor_expenses(property_id, status, due_date);
CREATE TRIGGER vendor_expenses_touch BEFORE UPDATE ON vendor_expenses FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- Agent / Channel commissions & payout reconciliation (G-10).
CREATE TABLE agent_commissions(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  reservation_id uuid NOT NULL,
  corporate_account_id uuid,
  channel_or_agent_name text NOT NULL,
  currency_code text NOT NULL CHECK(currency_code ~ '^[A-Z]{3}$'),
  gross_booking_minor bigint NOT NULL CHECK(gross_booking_minor >= 0),
  commission_rate_bps int NOT NULL CHECK(commission_rate_bps BETWEEN 0 AND 10000),
  commission_minor bigint NOT NULL CHECK(commission_minor >= 0),
  tax_on_commission_minor bigint NOT NULL DEFAULT 0 CHECK(tax_on_commission_minor >= 0),
  net_payout_expected_minor bigint NOT NULL CHECK(net_payout_expected_minor >= 0),
  payout_received_minor bigint NOT NULL DEFAULT 0 CHECK(payout_received_minor >= 0),
  status text NOT NULL DEFAULT 'accrued' CHECK(status IN ('accrued','invoiced','reconciled','paid','disputed')),
  payout_reference text,
  reconciled_at timestamptz,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(reservation_id, property_id) REFERENCES reservations(id, property_id) ON DELETE RESTRICT,
  FOREIGN KEY(corporate_account_id, property_id) REFERENCES corporate_accounts(id, property_id) ON DELETE SET NULL,
  UNIQUE(property_id, reservation_id, channel_or_agent_name),
  UNIQUE(id, property_id)
);
CREATE INDEX agent_commissions_property_idx ON agent_commissions(property_id, status);
CREATE TRIGGER agent_commissions_touch BEFORE UPDATE ON agent_commissions FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- Append-only Double-Entry Accounting Journal Batches & Lines linked to Night Audit (G-11).
CREATE TABLE accounting_journal_batches(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  night_audit_run_id bigint REFERENCES night_audit_runs(id) ON DELETE RESTRICT,
  batch_number text NOT NULL CHECK(batch_number = upper(trim(batch_number)) AND length(batch_number) BETWEEN 4 AND 48),
  business_date date NOT NULL,
  currency_code text NOT NULL CHECK(currency_code ~ '^[A-Z]{3}$'),
  total_debit_minor bigint NOT NULL CHECK(total_debit_minor >= 0),
  total_credit_minor bigint NOT NULL CHECK(total_credit_minor >= 0),
  line_count int NOT NULL CHECK(line_count >= 0),
  idempotency_key text NOT NULL,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK(total_debit_minor = total_credit_minor),
  UNIQUE(property_id, batch_number),
  UNIQUE(property_id, idempotency_key),
  UNIQUE(id, property_id)
);
CREATE INDEX accounting_journal_batches_date_idx ON accounting_journal_batches(property_id, business_date DESC);

CREATE TABLE accounting_journal_lines(
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  batch_id uuid NOT NULL,
  line_number int NOT NULL CHECK(line_number >= 1),
  account_code text NOT NULL,
  account_name text NOT NULL,
  debit_minor bigint NOT NULL DEFAULT 0 CHECK(debit_minor >= 0),
  credit_minor bigint NOT NULL DEFAULT 0 CHECK(credit_minor >= 0),
  reference_type text NOT NULL DEFAULT 'night_audit',
  reference_id text NOT NULL DEFAULT '',
  memo text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(batch_id, property_id) REFERENCES accounting_journal_batches(id, property_id) ON DELETE CASCADE,
  CHECK((debit_minor > 0 AND credit_minor = 0) OR (credit_minor > 0 AND debit_minor = 0))
);
CREATE INDEX accounting_journal_lines_batch_idx ON accounting_journal_lines(property_id, batch_id, line_number);

CREATE FUNCTION public.prevent_journal_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Accounting journal batches and lines are append-only';
END $$;
CREATE TRIGGER accounting_journal_batches_append_only
  BEFORE UPDATE OR DELETE ON accounting_journal_batches
  FOR EACH ROW EXECUTE FUNCTION public.prevent_journal_mutation();
CREATE TRIGGER accounting_journal_lines_append_only
  BEFORE UPDATE OR DELETE ON accounting_journal_lines
  FOR EACH ROW EXECUTE FUNCTION public.prevent_journal_mutation();
REVOKE EXECUTE ON FUNCTION public.prevent_journal_mutation() FROM PUBLIC;

-- StayPunch SaaS Subscription Billing Invoices & Append-Only Dunning State Machine Foundation (G-12; no live payment charges).
CREATE TABLE saas_subscription_invoices(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  subscription_id uuid NOT NULL REFERENCES subscriptions(id) ON DELETE RESTRICT,
  plan_id text NOT NULL REFERENCES plans(id) ON DELETE RESTRICT,
  invoice_number text NOT NULL CHECK(invoice_number = upper(trim(invoice_number)) AND length(invoice_number) BETWEEN 4 AND 48),
  billing_period_start date NOT NULL,
  billing_period_end date NOT NULL,
  currency_code text NOT NULL CHECK(currency_code ~ '^[A-Z]{3}$'),
  subtotal_minor bigint NOT NULL CHECK(subtotal_minor >= 0),
  tax_minor bigint NOT NULL DEFAULT 0 CHECK(tax_minor >= 0),
  total_minor bigint NOT NULL CHECK(total_minor >= 0),
  status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','open','paid','past_due','void','uncollectible')),
  dunning_stage int NOT NULL DEFAULT 0 CHECK(dunning_stage BETWEEN 0 AND 4),
  due_date date NOT NULL,
  paid_at timestamptz,
  idempotency_key text NOT NULL,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK(billing_period_end >= billing_period_start),
  UNIQUE(property_id, invoice_number),
  UNIQUE(property_id, idempotency_key),
  UNIQUE(id, property_id)
);
CREATE INDEX saas_sub_invoices_property_idx ON saas_subscription_invoices(property_id, status, due_date);
CREATE TRIGGER saas_subscription_invoices_touch BEFORE UPDATE ON saas_subscription_invoices FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE TABLE saas_dunning_events(
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  saas_invoice_id uuid NOT NULL,
  dunning_stage int NOT NULL CHECK(dunning_stage BETWEEN 0 AND 4),
  action_taken text NOT NULL CHECK(action_taken IN ('invoice_issued','reminder_1','reminder_2','grace_warning','suspension_pending','settled','waived')),
  notes text NOT NULL DEFAULT '',
  actor_id uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(saas_invoice_id, property_id) REFERENCES saas_subscription_invoices(id, property_id) ON DELETE CASCADE
);
CREATE INDEX saas_dunning_events_inv_idx ON saas_dunning_events(property_id, saas_invoice_id, id DESC);

CREATE FUNCTION public.prevent_saas_dunning_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'SaaS dunning audit events are append-only';
END $$;
CREATE TRIGGER saas_dunning_events_append_only
  BEFORE UPDATE OR DELETE ON saas_dunning_events
  FOR EACH ROW EXECUTE FUNCTION public.prevent_saas_dunning_mutation();
REVOKE EXECUTE ON FUNCTION public.prevent_saas_dunning_mutation() FROM PUBLIC;

-- Enable strict tenant RLS on all 13 S3-2 tables.
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY[
    'corporate_accounts','city_ledger_entries','tax_invoices','payment_links',
    'payment_disputes','vendor_expenses','agent_commissions','saas_subscription_invoices'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_read ON public.%I FOR SELECT USING(stay_private.is_platform_admin() OR stay_private.has_property_access(property_id))', t);
    EXECUTE format('CREATE POLICY tenant_write ON public.%I FOR ALL USING(stay_private.is_platform_admin() OR stay_private.has_property_access(property_id)) WITH CHECK(stay_private.is_platform_admin() OR stay_private.has_property_access(property_id))', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY[
    'tax_invoice_lines','cash_bank_ledger_entries','accounting_journal_batches',
    'accounting_journal_lines','saas_dunning_events'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_read ON public.%I FOR SELECT USING(stay_private.is_platform_admin() OR stay_private.has_property_access(property_id))', t);
    EXECUTE format('CREATE POLICY tenant_append ON public.%I FOR INSERT WITH CHECK(stay_private.is_platform_admin() OR stay_private.has_property_access(property_id))', t);
  END LOOP;
END $$;

-- Revoke PUBLIC and Supabase Data API role privileges on all 13 S3-2 tables, sequences, and trigger functions.
DO $$ DECLARE t text; r text; BEGIN
  FOREACH t IN ARRAY ARRAY[
    'corporate_accounts','city_ledger_entries','tax_invoices','tax_invoice_lines',
    'payment_links','payment_disputes','cash_bank_ledger_entries','vendor_expenses',
    'agent_commissions','accounting_journal_batches','accounting_journal_lines',
    'saas_subscription_invoices','saas_dunning_events'
  ] LOOP
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC', t);
    FOR r IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role') LOOP
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM %I', t, r);
    END LOOP;
  END LOOP;
  REVOKE ALL ON SEQUENCE
    public.tax_invoice_lines_id_seq,
    public.cash_bank_ledger_entries_id_seq,
    public.accounting_journal_lines_id_seq,
    public.saas_dunning_events_id_seq
  FROM PUBLIC;
  FOR r IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role') LOOP
    EXECUTE format('REVOKE ALL ON SEQUENCE public.tax_invoice_lines_id_seq FROM %I', r);
    EXECUTE format('REVOKE ALL ON SEQUENCE public.cash_bank_ledger_entries_id_seq FROM %I', r);
    EXECUTE format('REVOKE ALL ON SEQUENCE public.accounting_journal_lines_id_seq FROM %I', r);
    EXECUTE format('REVOKE ALL ON SEQUENCE public.saas_dunning_events_id_seq FROM %I', r);
    EXECUTE format('REVOKE ALL ON FUNCTION public.prevent_tax_invoice_line_mutation(),public.prevent_cash_bank_mutation(),public.prevent_journal_mutation(),public.prevent_saas_dunning_mutation() FROM %I', r);
  END LOOP;
END $$;
