-- Stage S5 Slice S5-3: Corporate/Agent Contracts, Metasearch/GDS Boundaries, Parity, Campaigns/ROAS,
-- Abandoned Cart Recovery, Website/SEO JSON-LD Builder, OTA Content Localization & Group Sales Pipeline (K-01..K-09).
-- Strictly forward-only, tenant RLS-enforced, zero Data API privileges, and fail-closed external distribution locks.

-- 1. Corporate & travel-agent contracted net rates & commission schedules (K-01)
CREATE TABLE contracted_partner_rates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  corporate_account_id uuid REFERENCES corporate_accounts(id) ON DELETE SET NULL,
  partner_kind text NOT NULL CHECK(partner_kind IN ('corporate','travel_agent','wholesaler')),
  partner_code text NOT NULL CHECK(partner_code ~ '^[A-Z0-9_-]{2,40}$'),
  partner_name text NOT NULL CHECK(length(trim(partner_name)) BETWEEN 2 AND 160),
  room_type_id uuid REFERENCES room_types(id) ON DELETE SET NULL,
  currency_code text NOT NULL CHECK(currency_code ~ '^[A-Z]{3}$'),
  contracted_net_rate_minor bigint NOT NULL CHECK(contracted_net_rate_minor > 0),
  commission_bps int NOT NULL DEFAULT 0 CHECK(commission_bps BETWEEN 0 AND 5000),
  allotment_cap int NOT NULL DEFAULT 0 CHECK(allotment_cap >= 0),
  valid_from date NOT NULL,
  valid_to date NOT NULL,
  status text NOT NULL DEFAULT 'active' CHECK(status IN ('draft','active','suspended','expired')),
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(property_id, partner_code),
  CHECK(valid_to >= valid_from)
);
CREATE INDEX contracted_partner_rates_prop_idx ON contracted_partner_rates(property_id, status, valid_from);
CREATE TRIGGER contracted_partner_rates_touch BEFORE UPDATE ON contracted_partner_rates FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- 2. Metasearch (Google Hotel Ads / Free Booking Links) & GDS/Wholesale feed boundaries (K-02, K-03)
CREATE TABLE metasearch_feed_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  channel_kind text NOT NULL CHECK(channel_kind IN ('google_hotel_ads','google_free_booking_links','gds_amadeus','gds_sabre','gds_travelport','wholesale_bedbank')),
  partner_mode text NOT NULL DEFAULT 'sandbox_mock' CHECK(partner_mode IN ('sandbox_mock','approved_connectivity_partner','direct_certified')),
  partner_label text NOT NULL CHECK(length(trim(partner_label)) BETWEEN 2 AND 120),
  feed_currency text NOT NULL CHECK(feed_currency ~ '^[A-Z]{3}$'),
  landing_page_url text NOT NULL DEFAULT '',
  commercial_agreement_status text NOT NULL DEFAULT 'pending_approval' CHECK(commercial_agreement_status IN ('pending_approval','sandbox_certified','suspended')),
  sandbox_enabled boolean NOT NULL DEFAULT true,
  live_production_enabled boolean NOT NULL DEFAULT false CHECK(live_production_enabled = false),
  last_feed_checked_at timestamptz,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(property_id, channel_kind)
);
CREATE INDEX metasearch_feed_profiles_prop_idx ON metasearch_feed_profiles(property_id, channel_kind);
CREATE TRIGGER metasearch_feed_profiles_touch BEFORE UPDATE ON metasearch_feed_profiles FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- 3. Price feed accuracy, landing-page parity & eligibility monitoring (K-04)
CREATE TABLE price_parity_checks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  feed_profile_id uuid REFERENCES metasearch_feed_profiles(id) ON DELETE SET NULL,
  check_date date NOT NULL,
  stay_date date NOT NULL,
  currency_code text NOT NULL CHECK(currency_code ~ '^[A-Z]{3}$'),
  feed_price_minor bigint NOT NULL CHECK(feed_price_minor > 0),
  landing_page_price_minor bigint NOT NULL CHECK(landing_page_price_minor > 0),
  variance_minor bigint NOT NULL,
  variance_bps int NOT NULL,
  parity_status text NOT NULL CHECK(parity_status IN ('match','minor_drift','parity_violation')),
  eligibility_status text NOT NULL CHECK(eligibility_status IN ('eligible','warning','ineligible')),
  content_complete boolean NOT NULL DEFAULT true,
  notes text NOT NULL DEFAULT '',
  checked_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX price_parity_checks_prop_idx ON price_parity_checks(property_id, check_date DESC, created_at DESC);

-- 4. Marketing campaigns, Google Ads attribution, direct-booking ROAS & conversion funnel (K-05, K-06)
CREATE TABLE marketing_campaigns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  campaign_code text NOT NULL CHECK(campaign_code ~ '^[a-z0-9_-]{2,64}$'),
  campaign_name text NOT NULL CHECK(length(trim(campaign_name)) BETWEEN 2 AND 160),
  channel text NOT NULL CHECK(channel IN ('google_ads','google_hotel_ads','email','whatsapp','social','promo_code','metasearch')),
  utm_source text NOT NULL DEFAULT '',
  utm_medium text NOT NULL DEFAULT '',
  utm_campaign text NOT NULL DEFAULT '',
  promo_code_id uuid REFERENCES promo_codes(id) ON DELETE SET NULL,
  currency_code text NOT NULL CHECK(currency_code ~ '^[A-Z]{3}$'),
  spend_minor bigint NOT NULL DEFAULT 0 CHECK(spend_minor >= 0),
  attributed_revenue_minor bigint NOT NULL DEFAULT 0 CHECK(attributed_revenue_minor >= 0),
  impressions int NOT NULL DEFAULT 0 CHECK(impressions >= 0),
  clicks int NOT NULL DEFAULT 0 CHECK(clicks >= 0),
  booking_starts int NOT NULL DEFAULT 0 CHECK(booking_starts >= 0),
  confirmed_bookings int NOT NULL DEFAULT 0 CHECK(confirmed_bookings >= 0),
  status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','sandbox_active','paused','completed')),
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(property_id, campaign_code)
);
CREATE INDEX marketing_campaigns_prop_idx ON marketing_campaigns(property_id, status, updated_at DESC);
CREATE TRIGGER marketing_campaigns_touch BEFORE UPDATE ON marketing_campaigns FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- 5. Abandoned booking carts & consent-gated recovery queue (K-06)
CREATE TABLE abandoned_booking_carts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  guest_id uuid REFERENCES guests(id) ON DELETE SET NULL,
  guest_email text NOT NULL DEFAULT '',
  room_type_id uuid REFERENCES room_types(id) ON DELETE SET NULL,
  check_in date NOT NULL,
  check_out date NOT NULL,
  currency_code text NOT NULL CHECK(currency_code ~ '^[A-Z]{3}$'),
  quoted_total_minor bigint NOT NULL CHECK(quoted_total_minor > 0),
  utm_source text NOT NULL DEFAULT '',
  recovery_status text NOT NULL DEFAULT 'abandoned' CHECK(recovery_status IN ('abandoned','recovery_queued_sandbox','blocked_no_consent','recovered','expired')),
  recovery_channel text CHECK(recovery_channel IS NULL OR recovery_channel IN ('email','whatsapp')),
  recovery_attempted_at timestamptz,
  recovered_reservation_id uuid REFERENCES reservations(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK(check_out > check_in)
);
CREATE INDEX abandoned_booking_carts_prop_idx ON abandoned_booking_carts(property_id, recovery_status, created_at DESC);
CREATE TRIGGER abandoned_booking_carts_touch BEFORE UPDATE ON abandoned_booking_carts FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- 6. Hotel website builder, landing pages, SEO JSON-LD & AI-search discoverability (K-07)
CREATE TABLE property_website_pages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  slug text NOT NULL CHECK(slug ~ '^[a-z0-9-]{1,80}$'),
  locale text NOT NULL DEFAULT 'en' CHECK(length(trim(locale)) BETWEEN 2 AND 16),
  page_title text NOT NULL CHECK(length(trim(page_title)) BETWEEN 2 AND 160),
  meta_description text NOT NULL DEFAULT '',
  hero_headline text NOT NULL DEFAULT '',
  body_markdown text NOT NULL DEFAULT '',
  schema_type text NOT NULL DEFAULT 'Hotel' CHECK(schema_type IN ('Hotel','Resort','LodgingBusiness','BedAndBreakfast','Hostel')),
  seo_json_ld jsonb NOT NULL DEFAULT '{}'::jsonb,
  ai_search_summary text NOT NULL DEFAULT '',
  publish_state text NOT NULL DEFAULT 'draft_preview' CHECK(publish_state IN ('draft_preview','internal_preview_ready')),
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(property_id, slug, locale)
);
CREATE INDEX property_website_pages_prop_idx ON property_website_pages(property_id, locale, slug);
CREATE TRIGGER property_website_pages_touch BEFORE UPDATE ON property_website_pages FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- 7. OTA content localization, channel promotions & content health score (K-08)
CREATE TABLE ota_content_localizations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  channel_id text NOT NULL REFERENCES ota_channels(id),
  locale text NOT NULL CHECK(length(trim(locale)) BETWEEN 2 AND 16),
  localized_title text NOT NULL CHECK(length(trim(localized_title)) BETWEEN 2 AND 180),
  localized_description text NOT NULL DEFAULT '',
  amenity_highlights jsonb NOT NULL DEFAULT '[]'::jsonb,
  photo_count int NOT NULL DEFAULT 0 CHECK(photo_count >= 0),
  channel_promo_label text NOT NULL DEFAULT '',
  channel_promo_discount_bps int NOT NULL DEFAULT 0 CHECK(channel_promo_discount_bps BETWEEN 0 AND 5000),
  health_score int NOT NULL CHECK(health_score BETWEEN 0 AND 100),
  health_findings jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(property_id, channel_id, locale)
);
CREATE INDEX ota_content_localizations_prop_idx ON ota_content_localizations(property_id, channel_id, locale);
CREATE TRIGGER ota_content_localizations_touch BEFORE UPDATE ON ota_content_localizations FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- 8. Group & event sales pipeline & sales-team performance (K-09)
CREATE TABLE group_sales_leads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  lead_code text NOT NULL CHECK(lead_code ~ '^[A-Z0-9_-]{2,40}$'),
  account_name text NOT NULL CHECK(length(trim(account_name)) BETWEEN 2 AND 160),
  event_kind text NOT NULL DEFAULT 'corporate_group' CHECK(event_kind IN ('corporate_group','wedding','conference','tour_series','retreat','banquet')),
  check_in date NOT NULL,
  check_out date NOT NULL,
  room_nights_requested int NOT NULL CHECK(room_nights_requested > 0),
  currency_code text NOT NULL CHECK(currency_code ~ '^[A-Z]{3}$'),
  projected_revenue_minor bigint NOT NULL CHECK(projected_revenue_minor >= 0),
  win_probability_pct int NOT NULL DEFAULT 25 CHECK(win_probability_pct BETWEEN 0 AND 100),
  pipeline_stage text NOT NULL DEFAULT 'inquiry' CHECK(pipeline_stage IN ('inquiry','qualified','proposal_sent','negotiation','won','lost')),
  assigned_sales_user_id uuid REFERENCES users(id),
  linked_group_booking_id uuid REFERENCES group_bookings(id) ON DELETE SET NULL,
  notes text NOT NULL DEFAULT '',
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(property_id, lead_code),
  CHECK(check_out > check_in)
);
CREATE INDEX group_sales_leads_prop_idx ON group_sales_leads(property_id, pipeline_stage, check_in);
CREATE TRIGGER group_sales_leads_touch BEFORE UPDATE ON group_sales_leads FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- Strict RLS & Data API lockdown across all 8 new S5-3 tables.
DO $$
DECLARE
  t text;
  r text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'contracted_partner_rates',
    'metasearch_feed_profiles',
    'price_parity_checks',
    'marketing_campaigns',
    'abandoned_booking_carts',
    'property_website_pages',
    'ota_content_localizations',
    'group_sales_leads'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_read ON public.%I FOR SELECT USING(stay_private.is_platform_admin() OR stay_private.has_property_access(property_id))', t);
    EXECUTE format('CREATE POLICY tenant_write ON public.%I FOR ALL USING(stay_private.is_platform_admin() OR stay_private.has_property_access(property_id)) WITH CHECK(stay_private.is_platform_admin() OR stay_private.has_property_access(property_id))', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC', t);
    FOR r IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role') LOOP
      EXECUTE format('REVOKE ALL ON public.%I FROM %I', t, r);
    END LOOP;
  END LOOP;
END $$;
