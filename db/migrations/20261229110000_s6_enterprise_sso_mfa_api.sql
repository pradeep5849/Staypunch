-- Stage S6 Slice S6-3: Enterprise SSO, RFC 6238 TOTP MFA RLS, Custom RBAC,
-- Public API/Webhooks, Franchise Standards (N-05), Regional Fiscalization (N-06),
-- IoT/Smart-Lock Boundaries (N-04), Immutable Fraud/Risk Ledger (N-07), and
-- Certified Integration Marketplace (N-08).
-- Forward-only migration; preserves all 155 existing tables and all fail-closed locks.

-- 1. Self-only RLS policies on reserved MFA tables from 003_security_architecture.sql
DROP POLICY IF EXISTS auth_factors_self ON public.auth_factors;
CREATE POLICY auth_factors_self ON public.auth_factors
  FOR ALL
  USING (user_id = public.current_actor())
  WITH CHECK (user_id = public.current_actor());

DROP POLICY IF EXISTS auth_challenges_self ON public.auth_challenges;
CREATE POLICY auth_challenges_self ON public.auth_challenges
  FOR ALL
  USING (user_id = public.current_actor())
  WITH CHECK (user_id = public.current_actor());

DROP POLICY IF EXISTS recovery_codes_self ON public.recovery_codes;
CREATE POLICY recovery_codes_self ON public.recovery_codes
  FOR ALL
  USING (user_id = public.current_actor())
  WITH CHECK (user_id = public.current_actor());

-- 2. Enterprise SSO Identity Providers (fail-closed live_production_enabled = false)
CREATE TABLE public.enterprise_sso_providers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  protocol text NOT NULL CHECK (protocol IN ('saml2', 'oidc')),
  provider_name text NOT NULL CHECK (char_length(trim(provider_name)) BETWEEN 2 AND 120),
  domain text NOT NULL CHECK (domain ~ '^[a-z0-9.-]+\.[a-z]{2,}$'),
  issuer_url text NOT NULL CHECK (issuer_url ~ '^https://'),
  sso_entrypoint text NOT NULL CHECK (sso_entrypoint ~ '^https://'),
  enforce_sso boolean NOT NULL DEFAULT false,
  scim_enabled boolean NOT NULL DEFAULT false,
  live_production_enabled boolean NOT NULL DEFAULT false CHECK (live_production_enabled = false),
  created_by uuid REFERENCES public.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (property_id, domain)
);
CREATE INDEX enterprise_sso_providers_prop_idx
  ON public.enterprise_sso_providers (property_id, protocol);

-- 3. Custom Granular RBAC Roles per property
CREATE TABLE public.custom_rbac_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
  role_code text NOT NULL CHECK (role_code ~ '^[a-z0-9_-]{2,48}$'),
  role_name text NOT NULL CHECK (char_length(trim(role_name)) BETWEEN 2 AND 100),
  base_role text NOT NULL CHECK (base_role IN ('owner', 'manager', 'staff')),
  permissions jsonb NOT NULL DEFAULT '[]'::jsonb,
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES public.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (property_id, role_code)
);
CREATE INDEX custom_rbac_roles_prop_idx
  ON public.custom_rbac_roles (property_id, is_active);

-- 4. Public API Scoped Clients (SHA-256 hashed API keys; never stores plaintext)
CREATE TABLE public.public_api_clients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
  client_name text NOT NULL CHECK (char_length(trim(client_name)) BETWEEN 2 AND 120),
  key_prefix text NOT NULL CHECK (char_length(trim(key_prefix)) BETWEEN 6 AND 24),
  key_hash text NOT NULL UNIQUE CHECK (char_length(key_hash) = 64),
  scopes jsonb NOT NULL DEFAULT '[]'::jsonb,
  rate_limit_rpm int NOT NULL DEFAULT 60 CHECK (rate_limit_rpm BETWEEN 1 AND 10000),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked')),
  last_used_at timestamptz,
  created_by uuid REFERENCES public.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX public_api_clients_prop_idx
  ON public.public_api_clients (property_id, status);

-- 5. Outbound Webhook Endpoints (AES-256-GCM encrypted signing secret; fail-closed live lock)
CREATE TABLE public.outbound_webhook_endpoints (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
  endpoint_name text NOT NULL CHECK (char_length(trim(endpoint_name)) BETWEEN 2 AND 120),
  target_url text NOT NULL CHECK (target_url ~ '^https://'),
  subscribed_events jsonb NOT NULL DEFAULT '[]'::jsonb,
  encrypted_secret text NOT NULL,
  encryption_iv text NOT NULL,
  encryption_tag text NOT NULL,
  secret_fingerprint text NOT NULL CHECK (char_length(secret_fingerprint) = 64),
  is_active boolean NOT NULL DEFAULT true,
  live_production_enabled boolean NOT NULL DEFAULT false CHECK (live_production_enabled = false),
  created_by uuid REFERENCES public.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (property_id, endpoint_name)
);
CREATE INDEX outbound_webhook_endpoints_prop_idx
  ON public.outbound_webhook_endpoints (property_id, is_active);

-- 6. Franchise Hierarchy & Brand Standards (N-05)
CREATE TABLE public.franchise_brand_standards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  standard_code text NOT NULL CHECK (standard_code ~ '^[A-Z0-9_-]{2,40}$'),
  brand_name text NOT NULL CHECK (char_length(trim(brand_name)) BETWEEN 2 AND 120),
  category text NOT NULL CHECK (
    category IN ('operations', 'pricing', 'branding', 'sustainability', 'security', 'guest_experience')
  ),
  policy_rules jsonb NOT NULL DEFAULT '{}'::jsonb,
  compliance_status text NOT NULL DEFAULT 'draft' CHECK (
    compliance_status IN ('draft', 'compliant', 'review_required', 'non_compliant')
  ),
  created_by uuid REFERENCES public.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (property_id, standard_code)
);
CREATE INDEX franchise_brand_standards_prop_idx
  ON public.franchise_brand_standards (property_id, compliance_status);

-- 7. Regional Fiscalization & E-Invoicing Connectors (N-06, fail-closed live lock)
CREATE TABLE public.regional_fiscalization_connectors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
  country_code char(2) NOT NULL CHECK (country_code ~ '^[A-Z]{2}$'),
  connector_code text NOT NULL CHECK (connector_code ~ '^[a-z0-9_-]{2,48}$'),
  regime_name text NOT NULL CHECK (char_length(trim(regime_name)) BETWEEN 2 AND 140),
  sandbox_enabled boolean NOT NULL DEFAULT true,
  live_production_enabled boolean NOT NULL DEFAULT false CHECK (live_production_enabled = false),
  configuration_notes text NOT NULL DEFAULT '',
  created_by uuid REFERENCES public.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (property_id, connector_code)
);
CREATE INDEX regional_fiscalization_connectors_prop_idx
  ON public.regional_fiscalization_connectors (property_id, country_code);

-- 8. Self-Service Kiosks & IoT / Smart-Lock Boundaries (N-04, fail-closed live lock)
CREATE TABLE public.iot_smart_lock_boundaries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
  vendor_code text NOT NULL CHECK (vendor_code ~ '^[a-z0-9_-]{2,48}$'),
  vendor_name text NOT NULL CHECK (char_length(trim(vendor_name)) BETWEEN 2 AND 120),
  device_kind text NOT NULL CHECK (device_kind IN ('kiosk', 'ble_lock', 'rfid_encoder', 'energy_iot')),
  sandbox_enabled boolean NOT NULL DEFAULT true,
  live_production_enabled boolean NOT NULL DEFAULT false CHECK (live_production_enabled = false),
  status text NOT NULL DEFAULT 'sandbox_ready' CHECK (status IN ('sandbox_ready', 'paused', 'disabled')),
  created_by uuid REFERENCES public.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (property_id, vendor_code)
);
CREATE INDEX iot_smart_lock_boundaries_prop_idx
  ON public.iot_smart_lock_boundaries (property_id, device_kind);

-- 9. Fraud Scoring & Consented Identity Risk Assessments (N-07 — APPEND-ONLY IMMUTABLE LEDGER #25)
CREATE TABLE public.risk_fraud_assessments (
  id bigserial PRIMARY KEY,
  property_id uuid NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
  subject_kind text NOT NULL CHECK (subject_kind IN ('reservation', 'guest', 'payment_link', 'api_client')),
  subject_ref text NOT NULL CHECK (char_length(trim(subject_ref)) BETWEEN 2 AND 120),
  risk_score int NOT NULL CHECK (risk_score BETWEEN 0 AND 100),
  risk_level text NOT NULL CHECK (risk_level IN ('low', 'medium', 'high', 'blocked')),
  identity_consent_verified boolean NOT NULL DEFAULT false,
  signals jsonb NOT NULL DEFAULT '[]'::jsonb,
  recommended_action text NOT NULL CHECK (char_length(trim(recommended_action)) BETWEEN 2 AND 240),
  created_by uuid REFERENCES public.users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX risk_fraud_assessments_prop_idx
  ON public.risk_fraud_assessments (property_id, created_at DESC);

CREATE OR REPLACE FUNCTION public.prevent_risk_fraud_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'risk_fraud_assessments is append-only and immutable';
END;
$$;

DROP TRIGGER IF EXISTS risk_fraud_assessments_no_mutation ON public.risk_fraud_assessments;
CREATE TRIGGER risk_fraud_assessments_no_mutation
  BEFORE UPDATE OR DELETE ON public.risk_fraud_assessments
  FOR EACH ROW EXECUTE FUNCTION public.prevent_risk_fraud_mutation();

-- 10. Certified Integration Marketplace & Partner Revenue Share (N-08, fail-closed live lock)
CREATE TABLE public.marketplace_partner_apps (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
  app_code text NOT NULL CHECK (app_code ~ '^[a-z0-9_-]{2,48}$'),
  partner_name text NOT NULL CHECK (char_length(trim(partner_name)) BETWEEN 2 AND 120),
  category text NOT NULL CHECK (
    category IN ('pos', 'accounting', 'crm', 'iot', 'analytics', 'concierge', 'payments')
  ),
  revenue_share_bps int NOT NULL DEFAULT 0 CHECK (revenue_share_bps BETWEEN 0 AND 5000),
  certification_status text NOT NULL DEFAULT 'sandbox_review' CHECK (
    certification_status IN ('sandbox_review', 'security_reviewed', 'certified_sandbox', 'suspended')
  ),
  live_production_enabled boolean NOT NULL DEFAULT false CHECK (live_production_enabled = false),
  created_by uuid REFERENCES public.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (property_id, app_code)
);
CREATE INDEX marketplace_partner_apps_prop_idx
  ON public.marketplace_partner_apps (property_id, certification_status);

-- updated_at triggers on mutable S6-3 tables
DO $$
DECLARE tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'enterprise_sso_providers',
    'custom_rbac_roles',
    'public_api_clients',
    'outbound_webhook_endpoints',
    'franchise_brand_standards',
    'regional_fiscalization_connectors',
    'iot_smart_lock_boundaries',
    'marketplace_partner_apps'
  ] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I_touch ON public.%I', tbl, tbl);
    EXECUTE format(
      'CREATE TRIGGER %I_touch BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at()',
      tbl, tbl
    );
  END LOOP;
END $$;

-- Row-Level Security & least-privilege default revocation across all 9 new S6-3 tables
DO $$
DECLARE tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'enterprise_sso_providers',
    'custom_rbac_roles',
    'public_api_clients',
    'outbound_webhook_endpoints',
    'franchise_brand_standards',
    'regional_fiscalization_connectors',
    'iot_smart_lock_boundaries',
    'risk_fraud_assessments',
    'marketplace_partner_apps'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC', tbl);
    EXECUTE format('DROP POLICY IF EXISTS tenant_read ON public.%I', tbl);
    EXECUTE format(
      'CREATE POLICY tenant_read ON public.%I FOR SELECT USING (stay_private.has_property_access(property_id) OR stay_private.is_platform_admin())',
      tbl
    );
    EXECUTE format('DROP POLICY IF EXISTS tenant_write ON public.%I', tbl);
    EXECUTE format(
      'CREATE POLICY tenant_write ON public.%I FOR ALL USING (stay_private.has_property_access(property_id)) WITH CHECK (stay_private.has_property_access(property_id))',
      tbl
    );
  END LOOP;
END $$;

REVOKE ALL ON SEQUENCE public.risk_fraud_assessments_id_seq FROM PUBLIC;
REVOKE ALL ON FUNCTION public.prevent_risk_fraud_mutation() FROM PUBLIC;
