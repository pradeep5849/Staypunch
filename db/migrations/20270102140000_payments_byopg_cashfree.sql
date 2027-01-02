-- StayPunch360 Payments Phase 1 (BYOPG Cashfree) + Phase 2 (Embedded Partner ready)
-- + Separate SaaS Subscription Gateway Mapping Columns.
-- Forward-only migration. Zero live payment activation (gated by D-012).

-- 1. Widen payment_intents.provider to support real Cashfree adapters.
ALTER TABLE payment_intents
  DROP CONSTRAINT IF EXISTS payment_intents_provider_check;
ALTER TABLE payment_intents
  ADD CONSTRAINT payment_intents_provider_check
  CHECK (provider IN ('disabled','simulator','manual_property','cashfree','cashfree_embedded'));

-- 2. Per-property encrypted payment gateway connections (BYOPG + Phase 2 Embedded ready).
CREATE TABLE IF NOT EXISTS property_payment_gateways(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  provider text NOT NULL CHECK(provider IN ('cashfree','razorpay','stripe','adyen')),
  integration_mode text NOT NULL DEFAULT 'byopg' CHECK(integration_mode IN ('byopg','embedded_partner')),
  environment text NOT NULL DEFAULT 'sandbox' CHECK(environment IN ('sandbox','production')),
  status text NOT NULL DEFAULT 'pending_verification' CHECK(status IN (
    'pending_verification','connected','verification_failed','disconnected','kyc_pending','kyc_approved'
  )),
  app_id_masked text NOT NULL,
  encrypted_payload text,
  encryption_iv text,
  encryption_tag text,
  key_version text NOT NULL DEFAULT 'v1',
  secret_fingerprint text,
  webhook_secret_encrypted_payload text,
  webhook_secret_iv text,
  webhook_secret_tag text,
  partner_merchant_id text,
  partner_kyc_status text CHECK(partner_kyc_status IS NULL OR partner_kyc_status IN (
    'created','email_verified','min_kyc_pending','min_kyc_submitted','min_kyc_approved','active','rejected','suspended'
  )),
  last_verified_at timestamptz,
  last_verification_error text,
  rotated_at timestamptz,
  disconnected_at timestamptz,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(property_id, provider, environment),
  UNIQUE(id, property_id)
);
CREATE INDEX IF NOT EXISTS property_payment_gateways_prop_idx
  ON property_payment_gateways(property_id, status);
CREATE TRIGGER property_payment_gateways_touch
  BEFORE UPDATE ON property_payment_gateways
  FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- 3. Settlement tracking & accounting reconciliation table.
CREATE TABLE IF NOT EXISTS payment_settlements(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  payment_intent_id uuid,
  provider text NOT NULL CHECK(provider IN ('cashfree','cashfree_embedded','razorpay','stripe','adyen')),
  provider_settlement_id text NOT NULL,
  provider_order_id text,
  utr text,
  settlement_status text NOT NULL CHECK(settlement_status IN ('initiated','pending','settled','failed','reversed')),
  currency_code text NOT NULL DEFAULT 'INR' CHECK(currency_code ~ '^[A-Z]{3}$'),
  gross_amount_minor bigint NOT NULL DEFAULT 0 CHECK(gross_amount_minor >= 0),
  service_charge_minor bigint NOT NULL DEFAULT 0 CHECK(service_charge_minor >= 0),
  service_tax_minor bigint NOT NULL DEFAULT 0 CHECK(service_tax_minor >= 0),
  net_amount_minor bigint NOT NULL DEFAULT 0,
  settled_at timestamptz,
  raw_payload_sanitized jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(payment_intent_id, property_id) REFERENCES payment_intents(id, property_id) ON DELETE SET NULL,
  UNIQUE(property_id, provider, provider_settlement_id)
);
CREATE INDEX IF NOT EXISTS payment_settlements_prop_idx
  ON payment_settlements(property_id, settlement_status, created_at DESC);
CREATE TRIGGER payment_settlements_touch
  BEFORE UPDATE ON payment_settlements
  FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- 4. Optional gateway reference columns on payment_links.
ALTER TABLE payment_links
  ADD COLUMN IF NOT EXISTS provider text,
  ADD COLUMN IF NOT EXISTS provider_link_id text,
  ADD COLUMN IF NOT EXISTS provider_link_url text;

-- 5. Separate track: StayPunch360 SaaS subscription gateway mapping columns.
ALTER TABLE saas_subscription_invoices
  ADD COLUMN IF NOT EXISTS gateway_provider text,
  ADD COLUMN IF NOT EXISTS gateway_subscription_id text,
  ADD COLUMN IF NOT EXISTS gateway_order_id text,
  ADD COLUMN IF NOT EXISTS gateway_payment_id text;

-- 6. Strict tenant RLS policies on new tables.
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['property_payment_gateways','payment_settlements'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_read ON public.%I FOR SELECT USING(stay_private.is_platform_admin() OR stay_private.has_property_access(property_id))',
      t
    );
    EXECUTE format(
      'CREATE POLICY tenant_write ON public.%I FOR ALL USING(stay_private.is_platform_admin() OR stay_private.has_property_access(property_id)) WITH CHECK(stay_private.is_platform_admin() OR stay_private.has_property_access(property_id))',
      t
    );
  END LOOP;
END $$;

-- 7. Least-privilege runtime grants for stay_app.
GRANT SELECT, INSERT, UPDATE ON property_payment_gateways, payment_settlements TO stay_app;
