-- Stage S2 Slice 1: Guest CRM, Append-Only Privacy/Consent Ledger, Duplicate Merge Lineage,
-- Configurable Guest Registration Cards, and Promo/Voucher/Gift-Card/Referral Codes (D-07, D-12, C-04, C-12 foundation).
-- Preserves D-010 global multi-country architecture, D-011 domain rules, D-012 safety boundaries, and all-table tenant RLS.

ALTER TABLE properties ADD CONSTRAINT properties_id_org_unique UNIQUE(id, organization_id);

CREATE TABLE guests(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  primary_property_id uuid,
  first_name text NOT NULL,
  last_name text NOT NULL DEFAULT '',
  full_name text NOT NULL,
  email text,
  email_normalized text,
  phone text,
  phone_normalized text,
  country_code text CHECK(country_code IS NULL OR country_code ~ '^[A-Z]{2}$'),
  preferred_language text NOT NULL DEFAULT 'en',
  date_of_birth date,
  vip_tier text NOT NULL DEFAULT 'standard'
    CHECK(vip_tier IN ('standard','silver','gold','platinum','vip','blacklisted')),
  preferences jsonb NOT NULL DEFAULT '{}'::jsonb,
  document_metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  retention_until date,
  anonymized_at timestamptz,
  merged_into_guest_id uuid,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(primary_property_id, organization_id) REFERENCES properties(id, organization_id) ON DELETE SET NULL,
  UNIQUE(id, organization_id),
  FOREIGN KEY(merged_into_guest_id, organization_id) REFERENCES guests(id, organization_id) ON DELETE RESTRICT,
  CHECK(merged_into_guest_id IS NULL OR merged_into_guest_id <> id)
);
CREATE INDEX guests_org_email_idx ON guests(organization_id, email_normalized) WHERE email_normalized IS NOT NULL AND merged_into_guest_id IS NULL;
CREATE INDEX guests_org_phone_idx ON guests(organization_id, phone_normalized) WHERE phone_normalized IS NOT NULL AND merged_into_guest_id IS NULL;
CREATE INDEX guests_org_name_idx ON guests(organization_id, lower(full_name)) WHERE merged_into_guest_id IS NULL;
CREATE TRIGGER guests_touch BEFORE UPDATE ON guests FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- Immutable append-only privacy and communication consent log.
CREATE TABLE guest_consents(
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  property_id uuid,
  guest_id uuid NOT NULL,
  consent_type text NOT NULL CHECK(consent_type IN (
    'booking_terms','privacy_policy','marketing_email','marketing_sms','whatsapp','analytics','data_processing'
  )),
  granted boolean NOT NULL,
  source_channel text NOT NULL DEFAULT 'direct',
  policy_version text NOT NULL DEFAULT '1.0',
  ip_hash text,
  notes text NOT NULL DEFAULT '',
  actor_id uuid REFERENCES users(id),
  captured_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(guest_id, organization_id) REFERENCES guests(id, organization_id) ON DELETE CASCADE,
  FOREIGN KEY(property_id, organization_id) REFERENCES properties(id, organization_id) ON DELETE SET NULL
);
CREATE INDEX guest_consents_guest_idx ON guest_consents(organization_id, guest_id, consent_type, captured_at DESC);

CREATE FUNCTION public.prevent_consent_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Guest consent ledger is append-only';
END $$;
CREATE TRIGGER guest_consents_append_only
  BEFORE UPDATE OR DELETE ON guest_consents
  FOR EACH ROW EXECUTE FUNCTION public.prevent_consent_mutation();
REVOKE EXECUTE ON FUNCTION public.prevent_consent_mutation() FROM PUBLIC;

CREATE TABLE guest_notes(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  property_id uuid NOT NULL,
  guest_id uuid NOT NULL,
  category text NOT NULL CHECK(category IN ('preference','allergy','vip','incident','billing','general')),
  body text NOT NULL,
  is_alert boolean NOT NULL DEFAULT false,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(property_id, organization_id) REFERENCES properties(id, organization_id) ON DELETE CASCADE,
  FOREIGN KEY(guest_id, organization_id) REFERENCES guests(id, organization_id) ON DELETE CASCADE
);
CREATE INDEX guest_notes_guest_idx ON guest_notes(organization_id, guest_id, created_at DESC);

CREATE TABLE registration_card_templates(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  name text NOT NULL,
  locale text NOT NULL DEFAULT 'en',
  is_default boolean NOT NULL DEFAULT false,
  fields jsonb NOT NULL DEFAULT '[]'::jsonb,
  terms_text text NOT NULL DEFAULT '',
  footer_text text NOT NULL DEFAULT '',
  version int NOT NULL DEFAULT 1 CHECK(version >= 1),
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(property_id, name),
  UNIQUE(id, property_id)
);
CREATE INDEX reg_templates_property_idx ON registration_card_templates(property_id, is_default DESC);
CREATE TRIGGER registration_card_templates_touch BEFORE UPDATE ON registration_card_templates FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE TABLE guest_registration_cards(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  property_id uuid NOT NULL,
  guest_id uuid NOT NULL,
  template_id uuid,
  reservation_ref text,
  business_date date NOT NULL,
  form_values jsonb NOT NULL DEFAULT '{}'::jsonb,
  signed_at timestamptz,
  signed_by_name text,
  printable_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(property_id, organization_id) REFERENCES properties(id, organization_id) ON DELETE CASCADE,
  FOREIGN KEY(guest_id, organization_id) REFERENCES guests(id, organization_id) ON DELETE RESTRICT,
  FOREIGN KEY(template_id, property_id) REFERENCES registration_card_templates(id, property_id) ON DELETE SET NULL,
  UNIQUE(id, property_id)
);
CREATE INDEX guest_reg_cards_property_idx ON guest_registration_cards(property_id, business_date DESC, created_at DESC);

CREATE TABLE promo_codes(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  code text NOT NULL CHECK(code = upper(trim(code)) AND length(code) BETWEEN 3 AND 40),
  kind text NOT NULL CHECK(kind IN ('promo','voucher','gift_card','referral','member_rate')),
  name text NOT NULL,
  discount_type text NOT NULL CHECK(discount_type IN ('percent_bps','fixed_minor')),
  discount_value bigint NOT NULL CHECK(discount_value > 0),
  currency_code text NOT NULL CHECK(currency_code ~ '^[A-Z]{3}$'),
  initial_balance_minor bigint CHECK(initial_balance_minor IS NULL OR initial_balance_minor >= 0),
  remaining_balance_minor bigint CHECK(remaining_balance_minor IS NULL OR remaining_balance_minor >= 0),
  min_nights int NOT NULL DEFAULT 1 CHECK(min_nights >= 1),
  min_spend_minor bigint NOT NULL DEFAULT 0 CHECK(min_spend_minor >= 0),
  max_uses int CHECK(max_uses IS NULL OR max_uses >= 1),
  used_count int NOT NULL DEFAULT 0 CHECK(used_count >= 0),
  valid_from date NOT NULL,
  valid_to date,
  active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(property_id, code),
  UNIQUE(id, property_id),
  CHECK(valid_to IS NULL OR valid_to >= valid_from),
  CHECK(max_uses IS NULL OR used_count <= max_uses),
  CHECK(discount_type <> 'percent_bps' OR discount_value <= 10000)
);
CREATE INDEX promo_codes_property_idx ON promo_codes(property_id, active, code);
CREATE TRIGGER promo_codes_touch BEFORE UPDATE ON promo_codes FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- Enable tenant RLS on all S2-1 tables.
ALTER TABLE guests ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_read ON guests FOR SELECT USING(
  stay_private.is_platform_admin() OR stay_private.has_organization_access(organization_id)
);
CREATE POLICY tenant_write ON guests FOR ALL USING(
  stay_private.is_platform_admin() OR stay_private.has_organization_access(organization_id)
) WITH CHECK(
  stay_private.is_platform_admin() OR stay_private.has_organization_access(organization_id)
);

ALTER TABLE guest_consents ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_read ON guest_consents FOR SELECT USING(
  stay_private.is_platform_admin() OR stay_private.has_organization_access(organization_id)
);
CREATE POLICY tenant_append ON guest_consents FOR INSERT WITH CHECK(
  stay_private.is_platform_admin() OR stay_private.has_organization_access(organization_id)
);

ALTER TABLE guest_notes ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_read ON guest_notes FOR SELECT USING(
  stay_private.is_platform_admin() OR stay_private.has_property_access(property_id) OR stay_private.has_organization_access(organization_id)
);
CREATE POLICY tenant_write ON guest_notes FOR ALL USING(
  stay_private.is_platform_admin() OR stay_private.has_property_access(property_id)
) WITH CHECK(
  stay_private.is_platform_admin() OR stay_private.has_property_access(property_id)
);

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['registration_card_templates','guest_registration_cards','promo_codes'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_read ON public.%I FOR SELECT USING(stay_private.is_platform_admin() OR stay_private.has_property_access(property_id))', t);
    EXECUTE format('CREATE POLICY tenant_write ON public.%I FOR ALL USING(stay_private.is_platform_admin() OR stay_private.has_property_access(property_id)) WITH CHECK(stay_private.is_platform_admin() OR stay_private.has_property_access(property_id))', t);
  END LOOP;
END $$;

-- Revoke PUBLIC and Supabase Data API role privileges on all S2-1 tables, sequences, and trigger functions.
DO $$ DECLARE t text; r text; BEGIN
  FOREACH t IN ARRAY ARRAY['guests','guest_consents','guest_notes','registration_card_templates','guest_registration_cards','promo_codes'] LOOP
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC', t);
    FOR r IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role') LOOP
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM %I', t, r);
    END LOOP;
  END LOOP;
  REVOKE ALL ON SEQUENCE public.guest_consents_id_seq FROM PUBLIC;
  FOR r IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role') LOOP
    EXECUTE format('REVOKE ALL ON SEQUENCE public.guest_consents_id_seq FROM %I', r);
    EXECUTE format('REVOKE ALL ON FUNCTION public.prevent_consent_mutation() FROM %I', r);
  END LOOP;
END $$;
