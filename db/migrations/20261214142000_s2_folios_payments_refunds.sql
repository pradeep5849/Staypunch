-- Stage S2 Slice 3: Folios, Append-Only Financial Ledger, Provider-Agnostic PSP Boundary,
-- Verified Payment Events & Reconciliation, Refunds, and Durable Booking Outbox (C-05, C-06, C-08, C-10, D-012).
-- Zero live PSP credentials or live charges enabled; provider defaults to 'disabled' in production.

CREATE TABLE folios(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  property_id uuid NOT NULL,
  reservation_id uuid,
  group_booking_id uuid,
  folio_number text NOT NULL CHECK(folio_number = upper(trim(folio_number)) AND length(folio_number) BETWEEN 4 AND 48),
  currency_code text NOT NULL CHECK(currency_code ~ '^[A-Z]{3}$'),
  currency_minor_units smallint NOT NULL DEFAULT 2 CHECK(currency_minor_units BETWEEN 0 AND 4),
  settlement_currency_code text NOT NULL CHECK(settlement_currency_code ~ '^[A-Z]{3}$'),
  status text NOT NULL DEFAULT 'open' CHECK(status IN ('open','settled','closed','void')),
  total_charges_minor bigint NOT NULL DEFAULT 0 CHECK(total_charges_minor >= 0),
  total_taxes_minor bigint NOT NULL DEFAULT 0 CHECK(total_taxes_minor >= 0),
  total_payments_minor bigint NOT NULL DEFAULT 0 CHECK(total_payments_minor >= 0),
  total_refunds_minor bigint NOT NULL DEFAULT 0 CHECK(total_refunds_minor >= 0),
  balance_minor bigint NOT NULL DEFAULT 0,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(property_id, organization_id) REFERENCES properties(id, organization_id) ON DELETE CASCADE,
  FOREIGN KEY(reservation_id, property_id) REFERENCES reservations(id, property_id) ON DELETE RESTRICT,
  FOREIGN KEY(group_booking_id, property_id) REFERENCES group_bookings(id, property_id) ON DELETE RESTRICT,
  UNIQUE(property_id, folio_number),
  UNIQUE(id, property_id)
);
CREATE INDEX folios_reservation_idx ON folios(property_id, reservation_id) WHERE reservation_id IS NOT NULL;
CREATE TRIGGER folios_touch BEFORE UPDATE ON folios FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE TABLE payment_intents(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  reservation_id uuid NOT NULL,
  folio_id uuid NOT NULL,
  provider text NOT NULL DEFAULT 'disabled' CHECK(provider IN ('disabled','simulator','manual_property')),
  payment_method_type text NOT NULL CHECK(payment_method_type IN (
    'card','upi','netbanking','bank_transfer','cash','pay_at_property'
  )),
  intent_type text NOT NULL CHECK(intent_type IN ('deposit','full_payment','balance','incidental')),
  amount_minor bigint NOT NULL CHECK(amount_minor > 0),
  currency_code text NOT NULL CHECK(currency_code ~ '^[A-Z]{3}$'),
  currency_minor_units smallint NOT NULL DEFAULT 2 CHECK(currency_minor_units BETWEEN 0 AND 4),
  display_currency_code text NOT NULL CHECK(display_currency_code ~ '^[A-Z]{3}$'),
  display_amount_minor bigint NOT NULL CHECK(display_amount_minor >= 0),
  fx_rate_snapshot text NOT NULL DEFAULT '1.000000',
  status text NOT NULL DEFAULT 'created' CHECK(status IN (
    'created','requires_action','pending','authorized','captured','failed','timed_out','pending_reconciliation','cancelled'
  )),
  provider_intent_id text,
  captured_minor bigint NOT NULL DEFAULT 0 CHECK(captured_minor >= 0),
  refunded_minor bigint NOT NULL DEFAULT 0 CHECK(refunded_minor >= 0 AND refunded_minor <= captured_minor),
  idempotency_key text NOT NULL,
  expires_at timestamptz,
  last_error_code text,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(reservation_id, property_id) REFERENCES reservations(id, property_id) ON DELETE RESTRICT,
  FOREIGN KEY(folio_id, property_id) REFERENCES folios(id, property_id) ON DELETE RESTRICT,
  UNIQUE(property_id, idempotency_key),
  UNIQUE(id, property_id)
);
CREATE INDEX payment_intents_res_idx ON payment_intents(property_id, reservation_id, status);
CREATE TRIGGER payment_intents_touch BEFORE UPDATE ON payment_intents FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE TABLE refunds(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  reservation_id uuid NOT NULL,
  folio_id uuid NOT NULL,
  payment_intent_id uuid NOT NULL,
  amount_minor bigint NOT NULL CHECK(amount_minor > 0),
  currency_code text NOT NULL CHECK(currency_code ~ '^[A-Z]{3}$'),
  reason text NOT NULL,
  policy_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'requested' CHECK(status IN (
    'requested','approved','pending_reconciliation','succeeded','failed','rejected'
  )),
  provider_refund_id text,
  idempotency_key text NOT NULL,
  requested_by uuid REFERENCES users(id),
  approved_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(reservation_id, property_id) REFERENCES reservations(id, property_id) ON DELETE RESTRICT,
  FOREIGN KEY(folio_id, property_id) REFERENCES folios(id, property_id) ON DELETE RESTRICT,
  FOREIGN KEY(payment_intent_id, property_id) REFERENCES payment_intents(id, property_id) ON DELETE RESTRICT,
  UNIQUE(property_id, idempotency_key),
  UNIQUE(id, property_id)
);
CREATE INDEX refunds_intent_idx ON refunds(property_id, payment_intent_id, status);
CREATE TRIGGER refunds_touch BEFORE UPDATE ON refunds FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- Strictly append-only immutable financial postings ledger (reversals create compensating entries).
CREATE TABLE folio_line_items(
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  folio_id uuid NOT NULL,
  entry_type text NOT NULL CHECK(entry_type IN (
    'room_charge','tax','package','extra_fee','early_checkin','late_checkout',
    'discount','payment','refund','adjustment','reversal'
  )),
  direction text NOT NULL CHECK(direction IN ('debit','credit')),
  description text NOT NULL,
  amount_minor bigint NOT NULL CHECK(amount_minor > 0),
  currency_code text NOT NULL CHECK(currency_code ~ '^[A-Z]{3}$'),
  business_date date NOT NULL,
  stay_date date,
  idempotency_key text NOT NULL,
  reverses_line_item_id bigint REFERENCES folio_line_items(id) ON DELETE RESTRICT,
  payment_intent_id uuid,
  refund_id uuid,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(folio_id, property_id) REFERENCES folios(id, property_id) ON DELETE RESTRICT,
  FOREIGN KEY(payment_intent_id, property_id) REFERENCES payment_intents(id, property_id) ON DELETE RESTRICT,
  FOREIGN KEY(refund_id, property_id) REFERENCES refunds(id, property_id) ON DELETE RESTRICT,
  UNIQUE(property_id, idempotency_key)
);
CREATE INDEX folio_line_items_folio_idx ON folio_line_items(property_id, folio_id, id ASC);

CREATE FUNCTION public.prevent_folio_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Folio line items ledger is append-only; use compensating reversal postings';
END $$;
CREATE TRIGGER folio_line_items_append_only
  BEFORE UPDATE OR DELETE ON folio_line_items
  FOR EACH ROW EXECUTE FUNCTION public.prevent_folio_mutation();
REVOKE EXECUTE ON FUNCTION public.prevent_folio_mutation() FROM PUBLIC;

-- Strictly append-only verified provider webhook / callback log (exact duplicate-callback idempotency).
CREATE TABLE payment_events(
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  payment_intent_id uuid NOT NULL,
  provider text NOT NULL,
  provider_event_id text NOT NULL,
  event_type text NOT NULL CHECK(event_type IN (
    'payment.authorized','payment.captured','payment.failed','payment.timed_out',
    'payment.uncertain','payment.reconciled','refund.succeeded','refund.failed'
  )),
  signature_verified boolean NOT NULL,
  payload_sha256 text NOT NULL,
  amount_minor bigint NOT NULL DEFAULT 0 CHECK(amount_minor >= 0),
  currency_code text NOT NULL CHECK(currency_code ~ '^[A-Z]{3}$'),
  processing_status text NOT NULL DEFAULT 'processed' CHECK(processing_status IN (
    'processed','duplicate','rejected_signature','pending_reconciliation'
  )),
  received_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(payment_intent_id, property_id) REFERENCES payment_intents(id, property_id) ON DELETE RESTRICT,
  UNIQUE(property_id, provider, provider_event_id)
);
CREATE INDEX payment_events_intent_idx ON payment_events(property_id, payment_intent_id, id DESC);

CREATE FUNCTION public.prevent_payment_event_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Payment events log is append-only';
END $$;
CREATE TRIGGER payment_events_append_only
  BEFORE UPDATE OR DELETE ON payment_events
  FOR EACH ROW EXECUTE FUNCTION public.prevent_payment_event_mutation();
REVOKE EXECUTE ON FUNCTION public.prevent_payment_event_mutation() FROM PUBLIC;

-- Durable transactional outbox for Stage S4 channel reconciliation & downstream notifications (no live OTA sync yet).
CREATE TABLE booking_outbox_events(
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  aggregate_type text NOT NULL CHECK(aggregate_type IN ('reservation','payment','refund','folio')),
  aggregate_id uuid NOT NULL,
  event_type text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','dispatched','dead_letter')),
  idempotency_key text NOT NULL,
  attempts int NOT NULL DEFAULT 0 CHECK(attempts >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  dispatched_at timestamptz,
  UNIQUE(property_id, idempotency_key)
);
CREATE INDEX booking_outbox_status_idx ON booking_outbox_events(property_id, status, created_at ASC);

-- Enable tenant RLS on all S2-3 tables.
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['folios','payment_intents','refunds','booking_outbox_events'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_read ON public.%I FOR SELECT USING(stay_private.is_platform_admin() OR stay_private.has_property_access(property_id))', t);
    EXECUTE format('CREATE POLICY tenant_write ON public.%I FOR ALL USING(stay_private.is_platform_admin() OR stay_private.has_property_access(property_id)) WITH CHECK(stay_private.is_platform_admin() OR stay_private.has_property_access(property_id))', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['folio_line_items','payment_events'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_read ON public.%I FOR SELECT USING(stay_private.is_platform_admin() OR stay_private.has_property_access(property_id))', t);
    EXECUTE format('CREATE POLICY tenant_append ON public.%I FOR INSERT WITH CHECK(stay_private.is_platform_admin() OR stay_private.has_property_access(property_id))', t);
  END LOOP;
END $$;

-- Revoke PUBLIC and Supabase Data API role privileges on all S2-3 tables, sequences, and trigger functions.
DO $$ DECLARE t text; r text; BEGIN
  FOREACH t IN ARRAY ARRAY['folios','payment_intents','refunds','folio_line_items','payment_events','booking_outbox_events'] LOOP
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC', t);
    FOR r IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role') LOOP
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM %I', t, r);
    END LOOP;
  END LOOP;
  REVOKE ALL ON SEQUENCE public.folio_line_items_id_seq, public.payment_events_id_seq, public.booking_outbox_events_id_seq FROM PUBLIC;
  FOR r IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role') LOOP
    EXECUTE format('REVOKE ALL ON SEQUENCE public.folio_line_items_id_seq FROM %I', r);
    EXECUTE format('REVOKE ALL ON SEQUENCE public.payment_events_id_seq FROM %I', r);
    EXECUTE format('REVOKE ALL ON SEQUENCE public.booking_outbox_events_id_seq FROM %I', r);
    EXECUTE format('REVOKE ALL ON FUNCTION public.prevent_folio_mutation(),public.prevent_payment_event_mutation() FROM %I', r);
  END LOOP;
END $$;
