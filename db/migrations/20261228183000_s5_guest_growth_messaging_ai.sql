-- Stage S5 Slice S5-2: Guest Messaging Hub, Consent-Gated Journeys, Unified Inbox, Reviews,
-- Loyalty & Guardrailed AI Concierge (J-01..J-10).
-- Preserves D-001..D-013, fail-closed external partner locks (live_production_enabled=false),
-- strict tenant RLS, and append-only immutability on unified_inbox_messages & loyalty_points_ledger.

-- 1. Platform catalog of optional external messaging, AI, and hardware/smart-lock boundaries (J-01, J-10).
CREATE TABLE growth_provider_boundaries(
  id text PRIMARY KEY CHECK(id ~ '^[a-z0-9-]{2,48}$'),
  name text NOT NULL,
  boundary_kind text NOT NULL CHECK(boundary_kind IN ('whatsapp_bsp','sms_gateway','email_marketing','ai_llm','smart_lock','kiosk_hardware')),
  sandbox_enabled boolean NOT NULL DEFAULT false,
  live_production_enabled boolean NOT NULL DEFAULT false CHECK(live_production_enabled = false),
  certification_status text NOT NULL DEFAULT 'unverified' CHECK(certification_status IN ('unverified','sandbox_certified','suspended')),
  notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER growth_provider_boundaries_touch BEFORE UPDATE ON growth_provider_boundaries FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

INSERT INTO growth_provider_boundaries(id, name, boundary_kind, sandbox_enabled, certification_status, notes) VALUES
  ('mock-guest-messaging', 'StayPunch Sandbox Guest Messaging Simulator', 'whatsapp_bsp', true, 'sandbox_certified', 'Deterministic credential-free simulator for WhatsApp/SMS/email journey contract testing.'),
  ('whatsapp-bsp-boundary', 'Approved WhatsApp Business Solution Provider (Boundary)', 'whatsapp_bsp', false, 'unverified', 'Requires official Meta/BSP commercial approval and template certification (J-01).'),
  ('sms-gateway-boundary', 'Regional SMS Gateway (Boundary)', 'sms_gateway', false, 'unverified', 'Requires DLT/regional sender approval and credentials (J-02).'),
  ('ai-llm-boundary', 'Optional External LLM Provider (Boundary)', 'ai_llm', false, 'unverified', 'Grounded property knowledge base runs locally; external LLM remains disabled without approval (J-07/J-08).'),
  ('smart-lock-hardware-boundary', 'Smart-Lock & Digital Key Hardware Adapter (Boundary)', 'smart_lock', false, 'unverified', 'Optional hardware partner boundary; requires vendor certification and property opt-in (J-10).'),
  ('kiosk-hardware-boundary', 'Self-Check-In Kiosk Hardware Adapter (Boundary)', 'kiosk_hardware', false, 'unverified', 'Optional lobby kiosk hardware boundary (J-10).')
ON CONFLICT(id) DO NOTHING;

-- 2. Approved message templates for WhatsApp / Email / SMS (J-01, J-02).
CREATE TABLE guest_message_templates(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  template_code text NOT NULL CHECK(template_code ~ '^[a-z0-9_-]{2,64}$'),
  channel text NOT NULL CHECK(channel IN ('whatsapp','email','sms','in_app')),
  locale text NOT NULL DEFAULT 'en' CHECK(length(trim(locale)) BETWEEN 2 AND 16),
  subject text NOT NULL DEFAULT '',
  body_template text NOT NULL CHECK(length(trim(body_template)) BETWEEN 5 AND 4000),
  approval_status text NOT NULL DEFAULT 'draft' CHECK(approval_status IN ('draft','approved_sandbox','paused')),
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(property_id, template_code, channel, locale)
);
CREATE TRIGGER guest_message_templates_touch BEFORE UPDATE ON guest_message_templates FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- 3. Automated guest lifecycle journeys (booking, pre-arrival, during-stay, post-stay) (J-02).
CREATE TABLE guest_journeys(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  journey_name text NOT NULL CHECK(length(trim(journey_name)) BETWEEN 2 AND 120),
  trigger_stage text NOT NULL CHECK(trigger_stage IN ('booking_confirmed','pre_arrival','during_stay','post_stay','abandoned_cart')),
  offset_hours int NOT NULL DEFAULT 0 CHECK(offset_hours BETWEEN -720 AND 720),
  channel text NOT NULL CHECK(channel IN ('whatsapp','email','sms','in_app')),
  template_id uuid REFERENCES guest_message_templates(id) ON DELETE SET NULL,
  require_consent boolean NOT NULL DEFAULT true CHECK(require_consent = true),
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX guest_journeys_prop_stage_idx ON guest_journeys(property_id, trigger_stage, is_active);
CREATE TRIGGER guest_journeys_touch BEFORE UPDATE ON guest_journeys FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- 4. Unified inbox threads across permitted OTA, email, WhatsApp, and QR guest portal (J-03, J-07).
CREATE TABLE unified_inbox_threads(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  guest_id uuid REFERENCES guests(id) ON DELETE SET NULL,
  reservation_id uuid REFERENCES reservations(id) ON DELETE SET NULL,
  channel text NOT NULL CHECK(channel IN ('whatsapp','email','sms','ota','qr_portal','web_chat')),
  subject text NOT NULL DEFAULT '',
  handoff_status text NOT NULL DEFAULT 'ai_assisted' CHECK(handoff_status IN ('ai_assisted','human_required','human_active','resolved')),
  assigned_to uuid REFERENCES users(id),
  last_message_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX unified_inbox_threads_prop_idx ON unified_inbox_threads(property_id, handoff_status, last_message_at DESC);
CREATE TRIGGER unified_inbox_threads_touch BEFORE UPDATE ON unified_inbox_threads FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- 5. Append-only immutable unified inbox message ledger (J-01, J-03, J-07, J-08).
CREATE TABLE unified_inbox_messages(
  id bigserial PRIMARY KEY,
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  thread_id uuid NOT NULL REFERENCES unified_inbox_threads(id) ON DELETE CASCADE,
  direction text NOT NULL CHECK(direction IN ('inbound','outbound')),
  sender_kind text NOT NULL CHECK(sender_kind IN ('guest','staff','ai_draft','system_journey')),
  delivery_mode text NOT NULL DEFAULT 'sandbox_mock' CHECK(delivery_mode IN ('sandbox_mock','in_app_logged')),
  consent_verified boolean NOT NULL DEFAULT false,
  body text NOT NULL CHECK(length(trim(body)) BETWEEN 1 AND 4000),
  locale text NOT NULL DEFAULT 'en',
  grounding_citations jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX unified_inbox_messages_thread_idx ON unified_inbox_messages(property_id, thread_id, id DESC);

CREATE OR REPLACE FUNCTION public.prevent_inbox_message_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'unified_inbox_messages is append-only and cannot be modified or deleted';
END;
$$;
CREATE TRIGGER unified_inbox_messages_immutable
  BEFORE UPDATE OR DELETE ON unified_inbox_messages
  FOR EACH ROW EXECUTE FUNCTION public.prevent_inbox_message_mutation();

-- 6. Guest reviews, post-stay feedback surveys & issue resolution (J-05).
CREATE TABLE guest_reviews_surveys(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  guest_id uuid REFERENCES guests(id) ON DELETE SET NULL,
  reservation_id uuid REFERENCES reservations(id) ON DELETE SET NULL,
  source_channel text NOT NULL DEFAULT 'direct_survey' CHECK(length(trim(source_channel)) BETWEEN 2 AND 48),
  overall_rating int NOT NULL CHECK(overall_rating BETWEEN 1 AND 5),
  cleanliness_rating int CHECK(cleanliness_rating IS NULL OR cleanliness_rating BETWEEN 1 AND 5),
  service_rating int CHECK(service_rating IS NULL OR service_rating BETWEEN 1 AND 5),
  sentiment_band text NOT NULL CHECK(sentiment_band IN ('positive','neutral','negative')),
  comment text NOT NULL DEFAULT '',
  issue_status text NOT NULL DEFAULT 'open' CHECK(issue_status IN ('none','open','in_progress','resolved')),
  resolution_notes text NOT NULL DEFAULT '',
  resolved_by uuid REFERENCES users(id),
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX guest_reviews_surveys_prop_idx ON guest_reviews_surveys(property_id, issue_status, created_at DESC);
CREATE TRIGGER guest_reviews_surveys_touch BEFORE UPDATE ON guest_reviews_surveys FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- 7. Loyalty program configuration per property (J-06).
CREATE TABLE loyalty_programs(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL UNIQUE REFERENCES properties(id) ON DELETE CASCADE,
  program_name text NOT NULL CHECK(length(trim(program_name)) BETWEEN 2 AND 120),
  currency_code text NOT NULL CHECK(currency_code ~ '^[A-Z]{3}$'),
  points_per_unit_minor bigint NOT NULL DEFAULT 10000 CHECK(points_per_unit_minor > 0),
  silver_threshold int NOT NULL DEFAULT 1000 CHECK(silver_threshold >= 0),
  gold_threshold int NOT NULL DEFAULT 5000 CHECK(gold_threshold >= silver_threshold),
  platinum_threshold int NOT NULL DEFAULT 15000 CHECK(platinum_threshold >= gold_threshold),
  member_discount_bps int NOT NULL DEFAULT 500 CHECK(member_discount_bps BETWEEN 0 AND 5000),
  referral_bonus_points int NOT NULL DEFAULT 250 CHECK(referral_bonus_points >= 0),
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER loyalty_programs_touch BEFORE UPDATE ON loyalty_programs FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- 8. Guest loyalty member accounts (J-06).
CREATE TABLE loyalty_accounts(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  guest_id uuid NOT NULL REFERENCES guests(id) ON DELETE CASCADE,
  member_code text NOT NULL CHECK(length(trim(member_code)) BETWEEN 4 AND 48),
  referral_code text NOT NULL CHECK(length(trim(referral_code)) BETWEEN 4 AND 48),
  tier text NOT NULL DEFAULT 'member' CHECK(tier IN ('member','silver','gold','platinum')),
  points_balance int NOT NULL DEFAULT 0 CHECK(points_balance >= 0),
  lifetime_points int NOT NULL DEFAULT 0 CHECK(lifetime_points >= 0),
  status text NOT NULL DEFAULT 'active' CHECK(status IN ('active','suspended')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(property_id, guest_id),
  UNIQUE(property_id, member_code),
  UNIQUE(property_id, referral_code)
);
CREATE TRIGGER loyalty_accounts_touch BEFORE UPDATE ON loyalty_accounts FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- 9. Append-only immutable loyalty points ledger (J-06).
CREATE TABLE loyalty_points_ledger(
  id bigserial PRIMARY KEY,
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  account_id uuid NOT NULL REFERENCES loyalty_accounts(id) ON DELETE CASCADE,
  movement_kind text NOT NULL CHECK(movement_kind IN ('earn_stay','redeem_voucher','referral_bonus','manual_adjust','expire')),
  points_delta int NOT NULL CHECK(points_delta <> 0),
  balance_after int NOT NULL CHECK(balance_after >= 0),
  reference_code text NOT NULL DEFAULT '',
  notes text NOT NULL DEFAULT '',
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX loyalty_points_ledger_acct_idx ON loyalty_points_ledger(property_id, account_id, id DESC);

CREATE OR REPLACE FUNCTION public.prevent_loyalty_ledger_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'loyalty_points_ledger is append-only and cannot be modified or deleted';
END;
$$;
CREATE TRIGGER loyalty_points_ledger_immutable
  BEFORE UPDATE OR DELETE ON loyalty_points_ledger
  FOR EACH ROW EXECUTE FUNCTION public.prevent_loyalty_ledger_mutation();

-- 10. Grounded property knowledge base for AI chatbot & assisted replies (J-07, J-08).
CREATE TABLE property_knowledge_base(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  topic text NOT NULL CHECK(length(trim(topic)) BETWEEN 2 AND 120),
  locale text NOT NULL DEFAULT 'en' CHECK(length(trim(locale)) BETWEEN 2 AND 16),
  keywords text[] NOT NULL DEFAULT '{}'::text[],
  answer_text text NOT NULL CHECK(length(trim(answer_text)) BETWEEN 5 AND 4000),
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX property_knowledge_base_prop_idx ON property_knowledge_base(property_id, is_active, locale);
CREATE TRIGGER property_knowledge_base_touch BEFORE UPDATE ON property_knowledge_base FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- 11. Lawful guest self-service digital check-in & KYC submissions (J-09).
CREATE TABLE digital_checkin_submissions(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  reservation_id uuid REFERENCES reservations(id) ON DELETE SET NULL,
  guest_id uuid NOT NULL REFERENCES guests(id) ON DELETE CASCADE,
  jurisdiction_country text NOT NULL CHECK(jurisdiction_country ~ '^[A-Z]{2}$'),
  document_type text NOT NULL CHECK(document_type IN ('passport','national_id','drivers_license','visa','other')),
  masked_document_number text NOT NULL CHECK(length(trim(masked_document_number)) BETWEEN 4 AND 48),
  consent_recorded boolean NOT NULL CHECK(consent_recorded = true),
  estimated_arrival_time text NOT NULL DEFAULT '',
  special_requests text NOT NULL DEFAULT '',
  verification_status text NOT NULL DEFAULT 'submitted' CHECK(verification_status IN ('submitted','verified','rejected')),
  verified_by uuid REFERENCES users(id),
  verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX digital_checkin_submissions_prop_idx ON digital_checkin_submissions(property_id, verification_status, created_at DESC);
CREATE TRIGGER digital_checkin_submissions_touch BEFORE UPDATE ON digital_checkin_submissions FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- Strict RLS & Data API lockdown across all 11 new S5-2 tables.
DO $$
DECLARE
  t text;
  r text;
BEGIN
  ALTER TABLE public.growth_provider_boundaries ENABLE ROW LEVEL SECURITY;
  CREATE POLICY catalogue_read ON public.growth_provider_boundaries FOR SELECT USING(public.current_actor() IS NOT NULL);
  CREATE POLICY catalogue_admin_write ON public.growth_provider_boundaries FOR ALL USING(stay_private.is_platform_admin()) WITH CHECK(stay_private.is_platform_admin());
  REVOKE ALL ON public.growth_provider_boundaries FROM PUBLIC;
  FOR r IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role') LOOP
    EXECUTE format('REVOKE ALL ON public.growth_provider_boundaries FROM %I', r);
  END LOOP;

  FOREACH t IN ARRAY ARRAY[
    'guest_message_templates',
    'guest_journeys',
    'unified_inbox_threads',
    'unified_inbox_messages',
    'guest_reviews_surveys',
    'loyalty_programs',
    'loyalty_accounts',
    'loyalty_points_ledger',
    'property_knowledge_base',
    'digital_checkin_submissions'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_read ON public.%I FOR SELECT USING(stay_private.is_platform_admin() OR stay_private.has_property_access(property_id))', t);
    EXECUTE format('CREATE POLICY tenant_write ON public.%I FOR ALL USING(stay_private.is_platform_admin() OR stay_private.has_property_access(property_id)) WITH CHECK(stay_private.is_platform_admin() OR stay_private.has_property_access(property_id))', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC', t);
    FOR r IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role') LOOP
      EXECUTE format('REVOKE ALL ON public.%I FROM %I', t, r);
    END LOOP;
  END LOOP;

  REVOKE ALL ON SEQUENCE public.unified_inbox_messages_id_seq, public.loyalty_points_ledger_id_seq FROM PUBLIC;
  REVOKE ALL ON FUNCTION public.prevent_inbox_message_mutation(), public.prevent_loyalty_ledger_mutation() FROM PUBLIC;
  FOR r IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role') LOOP
    EXECUTE format('REVOKE ALL ON SEQUENCE public.unified_inbox_messages_id_seq, public.loyalty_points_ledger_id_seq FROM %I', r);
    EXECUTE format('REVOKE ALL ON FUNCTION public.prevent_inbox_message_mutation(), public.prevent_loyalty_ledger_mutation() FROM %I', r);
  END LOOP;
END $$;
