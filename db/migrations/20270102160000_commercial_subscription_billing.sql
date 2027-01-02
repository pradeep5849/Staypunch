-- StayPunch360 Commercial Subscription, Add-on, Coupon & Billing System.
-- Forward-only migration. DO NOT apply to production without separate owner approval.
-- Preserves all existing tables, records, RLS, and finalized invoices.

-- 1. Extend existing plans table with configurable commercial attributes.
ALTER TABLE plans
  ADD COLUMN IF NOT EXISTS description text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS display_order int NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS is_public boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS is_recommended boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS is_enterprise boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS badge_label text,
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'published'
    CHECK (status IN ('draft','published','archived')),
  ADD COLUMN IF NOT EXISTS pricing_version int NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS effective_from timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS max_properties int,
  ADD COLUMN IF NOT EXISTS max_rooms int,
  ADD COLUMN IF NOT EXISTS gst_rate_bps int NOT NULL DEFAULT 1800 CHECK (gst_rate_bps BETWEEN 0 AND 5000),
  ADD COLUMN IF NOT EXISTS grace_period_days int NOT NULL DEFAULT 7 CHECK (grace_period_days BETWEEN 0 AND 90),
  ADD COLUMN IF NOT EXISTS quarterly_discount_bps int NOT NULL DEFAULT 0 CHECK (quarterly_discount_bps BETWEEN 0 AND 5000),
  ADD COLUMN IF NOT EXISTS half_yearly_discount_bps int NOT NULL DEFAULT 0 CHECK (half_yearly_discount_bps BETWEEN 0 AND 5000),
  ADD COLUMN IF NOT EXISTS annual_discount_bps int NOT NULL DEFAULT 0 CHECK (annual_discount_bps BETWEEN 0 AND 5000);

-- 2. Room-count slabs per plan (authoritative source of truth for pricing).
CREATE TABLE IF NOT EXISTS plan_room_slabs(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_id text NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
  slab_key text NOT NULL CHECK (slab_key ~ '^[a-z0-9_-]+$'),
  label text NOT NULL,
  min_rooms int NOT NULL CHECK (min_rooms >= 1),
  max_rooms int NOT NULL CHECK (max_rooms >= min_rooms AND max_rooms <= 100),
  monthly_price_minor bigint NOT NULL CHECK (monthly_price_minor >= 0),
  currency text NOT NULL DEFAULT 'INR' CHECK (length(currency) = 3),
  is_active boolean NOT NULL DEFAULT true,
  pricing_version int NOT NULL DEFAULT 1,
  effective_from timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(plan_id, slab_key)
);
CREATE INDEX IF NOT EXISTS plan_room_slabs_plan_idx ON plan_room_slabs(plan_id, min_rooms);
CREATE TRIGGER plan_room_slabs_touch
  BEFORE UPDATE ON plan_room_slabs
  FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- 3. Append-only plan price version history (price protection & audit).
CREATE TABLE IF NOT EXISTS plan_price_history(
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  plan_id text NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
  slab_key text,
  pricing_version int NOT NULL,
  previous_price_minor bigint,
  new_price_minor bigint,
  change_reason text NOT NULL DEFAULT '',
  changed_by uuid REFERENCES users(id),
  effective_from timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 4. Configurable Add-on Catalogue (unapproved prices stay NULL & unpublished).
CREATE TABLE IF NOT EXISTS billing_addons(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE CHECK (code ~ '^[a-z0-9_-]+$'),
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  module_id text,
  charge_type text NOT NULL DEFAULT 'recurring' CHECK (charge_type IN ('recurring','one_time','usage')),
  billing_frequency text NOT NULL DEFAULT 'monthly' CHECK (billing_frequency IN ('monthly','quarterly','half_yearly','annual','one_time','per_unit')),
  price_minor bigint CHECK (price_minor IS NULL OR price_minor >= 0),
  currency text NOT NULL DEFAULT 'INR' CHECK (length(currency) = 3),
  included_units int NOT NULL DEFAULT 0 CHECK (included_units >= 0),
  overage_price_minor bigint CHECK (overage_price_minor IS NULL OR overage_price_minor >= 0),
  room_based boolean NOT NULL DEFAULT false,
  eligible_plan_ids text[] NOT NULL DEFAULT '{starter,professional,premium,enterprise}',
  included_in_plan_ids text[] NOT NULL DEFAULT '{}',
  dependencies text[] NOT NULL DEFAULT '{}',
  requires_provider_activation boolean NOT NULL DEFAULT false,
  tax_rate_bps int NOT NULL DEFAULT 1800 CHECK (tax_rate_bps BETWEEN 0 AND 5000),
  discount_bps int NOT NULL DEFAULT 0 CHECK (discount_bps BETWEEN 0 AND 10000),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','coming_soon','unavailable','active')),
  display_order int NOT NULL DEFAULT 0,
  effective_from timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER billing_addons_touch
  BEFORE UPDATE ON billing_addons
  FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- 5. Active/cancelled add-ons per property (strict RLS + duplicate prevention).
CREATE TABLE IF NOT EXISTS property_addons(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  addon_id uuid NOT NULL REFERENCES billing_addons(id) ON DELETE RESTRICT,
  addon_code text NOT NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','pending_activation','cancelled','expired')),
  quantity int NOT NULL DEFAULT 1 CHECK (quantity >= 1),
  unit_price_minor bigint NOT NULL CHECK (unit_price_minor >= 0),
  usage_balance int NOT NULL DEFAULT 0 CHECK (usage_balance >= 0),
  aligned_renews_at timestamptz,
  activated_at timestamptz,
  cancelled_at timestamptz,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS property_addons_active_unique_idx
  ON property_addons(property_id, addon_code)
  WHERE status IN ('active','pending_activation');
CREATE TRIGGER property_addons_touch
  BEFORE UPDATE ON property_addons
  FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- 6. Super Admin Discount Coupons (zero hardcoded coupon codes).
CREATE TABLE IF NOT EXISTS billing_coupons(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE CHECK (code = upper(trim(code)) AND length(code) BETWEEN 3 AND 40),
  description text NOT NULL DEFAULT '',
  discount_type text NOT NULL CHECK (discount_type IN ('percentage','fixed_minor')),
  discount_value bigint NOT NULL CHECK (discount_value > 0),
  applicable_plan_ids text[] NOT NULL DEFAULT '{}',
  applicable_slab_keys text[] NOT NULL DEFAULT '{}',
  applicable_addon_codes text[] NOT NULL DEFAULT '{}',
  applicable_billing_cycles text[] NOT NULL DEFAULT '{}',
  first_purchase_only boolean NOT NULL DEFAULT false,
  renewal_only boolean NOT NULL DEFAULT false,
  target_property_id uuid REFERENCES properties(id) ON DELETE CASCADE,
  is_public boolean NOT NULL DEFAULT false,
  min_purchase_minor bigint NOT NULL DEFAULT 0 CHECK (min_purchase_minor >= 0),
  max_discount_minor bigint CHECK (max_discount_minor IS NULL OR max_discount_minor >= 0),
  valid_from timestamptz,
  valid_until timestamptz,
  total_redemption_limit int CHECK (total_redemption_limit IS NULL OR total_redemption_limit > 0),
  per_customer_limit int NOT NULL DEFAULT 1 CHECK (per_customer_limit > 0),
  redeemed_count int NOT NULL DEFAULT 0 CHECK (redeemed_count >= 0),
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (NOT (first_purchase_only AND renewal_only)),
  CHECK (valid_until IS NULL OR valid_from IS NULL OR valid_until >= valid_from)
);
CREATE TRIGGER billing_coupons_touch
  BEFORE UPDATE ON billing_coupons
  FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- 7. Append-only Coupon Redemptions Ledger.
CREATE TABLE IF NOT EXISTS coupon_redemptions(
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  coupon_id uuid NOT NULL REFERENCES billing_coupons(id) ON DELETE RESTRICT,
  coupon_code text NOT NULL,
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  order_id uuid,
  invoice_id uuid,
  discount_minor bigint NOT NULL CHECK (discount_minor >= 0),
  redeemed_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS coupon_redemptions_coupon_prop_idx
  ON coupon_redemptions(coupon_id, property_id);

-- 8. Extend existing subscriptions table with full SaaS lifecycle columns.
ALTER TABLE subscriptions
  DROP CONSTRAINT IF EXISTS subscriptions_status_check;
ALTER TABLE subscriptions
  ADD CONSTRAINT subscriptions_status_check
  CHECK (status IN ('trial','active','grace','suspended','expired','cancelled'));

ALTER TABLE subscriptions
  ADD COLUMN IF NOT EXISTS room_slab_key text DEFAULT '1-10',
  ADD COLUMN IF NOT EXISTS billing_cycle text NOT NULL DEFAULT 'monthly'
    CHECK (billing_cycle IN ('monthly','quarterly','half_yearly','annual')),
  ADD COLUMN IF NOT EXISTS room_limit int NOT NULL DEFAULT 10,
  ADD COLUMN IF NOT EXISTS auto_renew boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS current_period_start timestamptz,
  ADD COLUMN IF NOT EXISTS current_period_end timestamptz,
  ADD COLUMN IF NOT EXISTS trial_ends_at timestamptz,
  ADD COLUMN IF NOT EXISTS grace_ends_at timestamptz,
  ADD COLUMN IF NOT EXISTS suspended_at timestamptz,
  ADD COLUMN IF NOT EXISTS cancelled_at timestamptz,
  ADD COLUMN IF NOT EXISTS grandfathered_monthly_minor bigint,
  ADD COLUMN IF NOT EXISTS custom_price_override_minor bigint,
  ADD COLUMN IF NOT EXISTS pricing_version int NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS billing_company_name text,
  ADD COLUMN IF NOT EXISTS billing_gstin text,
  ADD COLUMN IF NOT EXISTS billing_address text,
  ADD COLUMN IF NOT EXISTS billing_email text,
  ADD COLUMN IF NOT EXISTS credit_balance_minor bigint NOT NULL DEFAULT 0 CHECK (credit_balance_minor >= 0),
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

-- 9. Unified Subscription Checkout Orders (idempotent, server-calculated).
CREATE TABLE IF NOT EXISTS subscription_orders(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  plan_id text NOT NULL REFERENCES plans(id),
  room_slab_key text NOT NULL,
  billing_cycle text NOT NULL CHECK (billing_cycle IN ('monthly','quarterly','half_yearly','annual')),
  order_type text NOT NULL DEFAULT 'new' CHECK (order_type IN ('new','renewal','upgrade','downgrade','addon','room_expansion')),
  addon_codes text[] NOT NULL DEFAULT '{}',
  coupon_code text,
  base_amount_minor bigint NOT NULL CHECK (base_amount_minor >= 0),
  recurring_addons_minor bigint NOT NULL DEFAULT 0 CHECK (recurring_addons_minor >= 0),
  one_time_minor bigint NOT NULL DEFAULT 0 CHECK (one_time_minor >= 0),
  usage_minor bigint NOT NULL DEFAULT 0 CHECK (usage_minor >= 0),
  proration_credit_minor bigint NOT NULL DEFAULT 0 CHECK (proration_credit_minor >= 0),
  discount_minor bigint NOT NULL DEFAULT 0 CHECK (discount_minor >= 0),
  taxable_minor bigint NOT NULL CHECK (taxable_minor >= 0),
  gst_rate_bps int NOT NULL DEFAULT 1800,
  tax_minor bigint NOT NULL CHECK (tax_minor >= 0),
  total_payable_minor bigint NOT NULL CHECK (total_payable_minor >= 0),
  currency text NOT NULL DEFAULT 'INR',
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','paid','failed','cancelled','refunded')),
  payment_method text NOT NULL DEFAULT 'manual_pending',
  payment_reference text,
  idempotency_key text NOT NULL,
  line_items jsonb NOT NULL DEFAULT '[]'::jsonb,
  billing_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(property_id, idempotency_key)
);
CREATE TRIGGER subscription_orders_touch
  BEFORE UPDATE ON subscription_orders
  FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- 10. Extend existing saas_subscription_invoices for itemized lines, GST, coupons & credit notes.
ALTER TABLE saas_subscription_invoices
  ADD COLUMN IF NOT EXISTS invoice_type text NOT NULL DEFAULT 'subscription'
    CHECK (invoice_type IN ('subscription','renewal','upgrade_proration','addon','credit_note')),
  ADD COLUMN IF NOT EXISTS billing_cycle text,
  ADD COLUMN IF NOT EXISTS room_slab_key text,
  ADD COLUMN IF NOT EXISTS discount_minor bigint NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS taxable_minor bigint NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS gst_rate_bps int NOT NULL DEFAULT 1800,
  ADD COLUMN IF NOT EXISTS coupon_code text,
  ADD COLUMN IF NOT EXISTS coupon_snapshot jsonb,
  ADD COLUMN IF NOT EXISTS line_items jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS original_invoice_id uuid REFERENCES saas_subscription_invoices(id),
  ADD COLUMN IF NOT EXISTS payment_reference text,
  ADD COLUMN IF NOT EXISTS refunded_minor bigint NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS gateway_provider text,
  ADD COLUMN IF NOT EXISTS gateway_subscription_id text,
  ADD COLUMN IF NOT EXISTS gateway_order_id text,
  ADD COLUMN IF NOT EXISTS gateway_payment_id text;

-- 11. Enterprise Quotations (tailored above 100 rooms / multi-property).
CREATE TABLE IF NOT EXISTS enterprise_quotes(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_name text NOT NULL,
  contact_name text NOT NULL,
  contact_email text NOT NULL,
  contact_phone text NOT NULL DEFAULT '',
  property_count int NOT NULL DEFAULT 1 CHECK (property_count >= 1),
  total_rooms int NOT NULL DEFAULT 1 CHECK (total_rooms >= 1),
  quoted_monthly_minor bigint CHECK (quoted_monthly_minor IS NULL OR quoted_monthly_minor >= 0),
  currency text NOT NULL DEFAULT 'INR',
  notes text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new','reviewing','quoted','accepted','declined')),
  valid_until date,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER enterprise_quotes_touch
  BEFORE UPDATE ON enterprise_quotes
  FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- 12. External Provider Cost Tracker (no hardcoded FX or unverified charges).
CREATE TABLE IF NOT EXISTS provider_cost_entries(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_name text NOT NULL,
  cost_type text NOT NULL CHECK (cost_type IN ('fixed_platform_monthly','per_property_monthly','per_transaction','one_time')),
  property_id uuid REFERENCES properties(id) ON DELETE SET NULL,
  currency text NOT NULL DEFAULT 'INR' CHECK (length(currency) = 3),
  amount_minor bigint NOT NULL CHECK (amount_minor >= 0),
  billing_month date NOT NULL,
  notes text NOT NULL DEFAULT '',
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 13. Append-only Billing Audit Events.
CREATE TABLE IF NOT EXISTS billing_audit_events(
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_id uuid REFERENCES users(id),
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id text NOT NULL,
  before_state jsonb,
  after_state jsonb,
  reason text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 14. Seed approved plans (Starter, Professional, Premium, Enterprise) & exact 12 approved monthly INR prices.
INSERT INTO plans(id, name, description, price_minor, currency, trial_days, display_order, is_public, is_active, is_recommended, is_enterprise, badge_label, status, max_properties, max_rooms, features)
VALUES
  ('starter', 'Starter', 'Essential hotel PMS, direct booking engine, GST invoicing, and daily operations.', 49900, 'INR', 14, 1, true, true, false, false, NULL, 'published', 1, 100,
   ARRAY['dashboard','property-setup','staff-roles','reports-analytics','booking-engine','pms-front-desk','guest-crm','inventory-management','rate-management','housekeeping','maintenance','payments-refunds','accounting-gst','security-audit','subscription-billing','settings']),
  ('professional', 'Professional', 'Everything in Starter plus Channel Manager, OTA mapping, sync, and reconciliation.', 119900, 'INR', 14, 2, true, true, true, false, 'Most Popular', 'published', 1, 100,
   ARRAY['dashboard','property-setup','staff-roles','reports-analytics','booking-engine','pms-front-desk','guest-crm','inventory-management','rate-management','housekeeping','maintenance','payments-refunds','accounting-gst','security-audit','subscription-billing','settings','channel-manager','ota-mapping','ota-reconciliation']),
  ('premium', 'Premium', 'Everything in Professional plus POS, resort activities, banquets, revenue & growth suite.', 199900, 'INR', 14, 3, true, true, false, false, NULL, 'published', 1, 100,
   ARRAY['dashboard','property-setup','staff-roles','reports-analytics','booking-engine','pms-front-desk','guest-crm','inventory-management','rate-management','housekeeping','maintenance','payments-refunds','accounting-gst','security-audit','subscription-billing','settings','channel-manager','ota-mapping','ota-reconciliation','restaurant-pos','resort-activities','events-banquets','qr-guest-services','group-bookings','corporate-ledger','revenue-management','dynamic-pricing','loyalty-promotions','marketing-reviews']),
  ('enterprise', 'Enterprise', 'Multi-property, central reservations, chain controls, and tailored commercial agreements.', NULL, 'INR', 14, 4, true, true, false, true, NULL, 'published', NULL, NULL,
   ARRAY['dashboard','property-setup','staff-roles','reports-analytics','booking-engine','pms-front-desk','guest-crm','inventory-management','rate-management','housekeeping','maintenance','payments-refunds','accounting-gst','security-audit','subscription-billing','settings','channel-manager','ota-mapping','ota-reconciliation','restaurant-pos','resort-activities','events-banquets','qr-guest-services','group-bookings','corporate-ledger','revenue-management','dynamic-pricing','loyalty-promotions','marketing-reviews','multi-property','central-reservations','integrations-api'])
ON CONFLICT (id) DO UPDATE SET
  name = EXCLUDED.name,
  description = EXCLUDED.description,
  price_minor = EXCLUDED.price_minor,
  display_order = EXCLUDED.display_order,
  is_public = EXCLUDED.is_public,
  is_active = EXCLUDED.is_active,
  is_recommended = EXCLUDED.is_recommended,
  is_enterprise = EXCLUDED.is_enterprise,
  badge_label = EXCLUDED.badge_label,
  status = EXCLUDED.status,
  max_properties = EXCLUDED.max_properties,
  max_rooms = EXCLUDED.max_rooms,
  features = EXCLUDED.features;

INSERT INTO plan_room_slabs(plan_id, slab_key, label, min_rooms, max_rooms, monthly_price_minor) VALUES
  ('starter',      '1-10',   '1–10 rooms',   1,  10,  49900),
  ('starter',      '11-20',  '11–20 rooms', 11,  20,  74900),
  ('starter',      '21-50',  '21–50 rooms', 21,  50,  99900),
  ('starter',      '51-100', '51–100 rooms',51, 100, 179900),
  ('professional', '1-10',   '1–10 rooms',   1,  10, 119900),
  ('professional', '11-20',  '11–20 rooms', 11,  20, 189900),
  ('professional', '21-50',  '21–50 rooms', 21,  50, 299900),
  ('professional', '51-100', '51–100 rooms',51, 100, 479900),
  ('premium',      '1-10',   '1–10 rooms',   1,  10, 199900),
  ('premium',      '11-20',  '11–20 rooms', 11,  20, 319900),
  ('premium',      '21-50',  '21–50 rooms', 21,  50, 499900),
  ('premium',      '51-100', '51–100 rooms',51, 100, 799900)
ON CONFLICT (plan_id, slab_key) DO UPDATE SET
  label = EXCLUDED.label,
  min_rooms = EXCLUDED.min_rooms,
  max_rooms = EXCLUDED.max_rooms,
  monthly_price_minor = EXCLUDED.monthly_price_minor;

-- 15. Seed configurable add-on catalogue (all prices NULL / draft until owner approves prices).
INSERT INTO billing_addons(code, name, description, module_id, charge_type, billing_frequency, price_minor, eligible_plan_ids, included_in_plan_ids, requires_provider_activation, status, display_order) VALUES
  ('restaurant-pos',       'Restaurant POS',             'Table ordering, KOT, kitchen display, and folio posting.',               'restaurant-pos',       'recurring', 'monthly', NULL, '{starter,professional}',         '{premium,enterprise}', false, 'draft', 1),
  ('resort-activities',    'Resort Activities',          'Slots, adventure packages, waivers, and guest charges.',                 'resort-activities',    'recurring', 'monthly', NULL, '{starter,professional}',         '{premium,enterprise}', false, 'draft', 2),
  ('events-banquets',      'Events & Banquets',          'Venues, event orders, catering billing, and deposits.',                  'events-banquets',      'recurring', 'monthly', NULL, '{starter,professional}',         '{premium,enterprise}', false, 'draft', 3),
  ('qr-guest-services',    'QR Guest Services',          'In-room QR requests, housekeeping, and dining menus.',                   'qr-guest-services',    'recurring', 'monthly', NULL, '{starter,professional}',         '{premium,enterprise}', false, 'draft', 4),
  ('revenue-management',   'Advanced Revenue Management','Forecasting, budgets, pickup pace, and revenue analytics.',              'revenue-management',   'recurring', 'monthly', NULL, '{starter,professional}',         '{premium,enterprise}', false, 'draft', 5),
  ('rate-shopping',        'Competitor Rate Shopping',   'Competitor rate tracking and parity monitoring.',                        'rate-shopping',        'recurring', 'monthly', NULL, '{starter,professional,premium}', '{}',                   true,  'coming_soon', 6),
  ('dynamic-pricing',      'Dynamic Pricing',            'Rule-based and occupancy-driven rate recommendations.',                  'dynamic-pricing',      'recurring', 'monthly', NULL, '{starter,professional}',         '{premium,enterprise}', false, 'draft', 7),
  ('whatsapp-messaging',   'WhatsApp Messaging',         'Unified WhatsApp guest inbox and template messaging.',                   'whatsapp-messaging',   'recurring', 'monthly', NULL, '{starter,professional,premium}', '{}',                   true,  'coming_soon', 8),
  ('whatsapp-automation',  'WhatsApp Automation',        'Automated pre-arrival, check-in, and feedback journeys.',                'whatsapp-automation',  'recurring', 'monthly', NULL, '{starter,professional,premium}', '{}',                   true,  'coming_soon', 9),
  ('ai-chatbot',           'AI Chatbot',                 'Property-grounded FAQ concierge with human handoff.',                    'ai-chatbot',           'recurring', 'monthly', NULL, '{starter,professional,premium}', '{}',                   true,  'coming_soon', 10),
  ('ai-automation',        'AI Automation',              'Drafting assistance and automated operational summaries.',               'ai-automation',        'recurring', 'monthly', NULL, '{starter,professional,premium}', '{}',                   true,  'coming_soon', 11),
  ('google-hotel-ads',     'Google Hotel Ads',           'Google Hotel Center feed management and direct parity.',                 'google-hotel-ads',     'recurring', 'monthly', NULL, '{professional,premium}',         '{}',                   true,  'coming_soon', 12),
  ('gds-wholesalers',      'GDS & Wholesalers',          'Corporate GDS and wholesaler distribution setup.',                       'gds-wholesalers',      'recurring', 'monthly', NULL, '{professional,premium}',         '{}',                   true,  'coming_soon', 13),
  ('loyalty-marketing',    'Loyalty & Marketing',        'Points ledger, guest campaigns, promos, and reviews.',                   'loyalty-promotions',   'recurring', 'monthly', NULL, '{starter,professional}',         '{premium,enterprise}', false, 'draft', 14),
  ('additional-property',  'Additional Property',        'Add another managed property under your organization.',                  'multi-property',       'recurring', 'monthly', NULL, '{starter,professional,premium}', '{enterprise}',         false, 'draft', 15),
  ('usage-credits',        'Additional Usage Credits',   'Prepaid usage pack for messaging or external services.',                 NULL,                   'usage',     'one_time',NULL, '{starter,professional,premium,enterprise}', '{}',        false, 'draft', 16),
  ('custom-integrations',  'Custom Integrations',        'Tailored API, ERP, or third-party connector engineering.',               'integrations-api',     'one_time',  'one_time',NULL, '{professional,premium,enterprise}', '{}',              false, 'draft', 17),
  ('migration-onboarding', 'Data Migration & Onboarding','Assisted data import, room mapping, and staff training.',              NULL,                   'one_time',  'one_time',NULL, '{starter,professional,premium,enterprise}', '{}',        false, 'draft', 18),
  ('ruth-ai-credits',      'Ruth AI Credit Pack',        'Additional text-only Ruth AI operational credits (in-app chat only).', 'ai-automation',        'usage',     'one_time',NULL, '{starter,professional,premium,enterprise}', '{}',        false, 'draft', 19)
ON CONFLICT (code) DO NOTHING;

-- 16. Ruth AI Commercial Credit & Spend-Protection Tables (zero hardcoded prices or allowances).
CREATE TABLE IF NOT EXISTS ruth_ai_plan_allowances(
  plan_id text PRIMARY KEY REFERENCES plans(id) ON DELETE CASCADE,
  monthly_complimentary_credits int NOT NULL DEFAULT 0 CHECK (monthly_complimentary_credits >= 0),
  credit_validity_days int NOT NULL DEFAULT 30 CHECK (credit_validity_days BETWEEN 1 AND 365),
  rollover_enabled boolean NOT NULL DEFAULT false,
  staff_rate_limit_per_min int NOT NULL DEFAULT 10 CHECK (staff_rate_limit_per_min >= 1),
  property_rate_limit_per_hour int NOT NULL DEFAULT 100 CHECK (property_rate_limit_per_hour >= 1),
  platform_rate_limit_per_hour int NOT NULL DEFAULT 2000 CHECK (platform_rate_limit_per_hour >= 1),
  is_enabled boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO ruth_ai_plan_allowances(plan_id) VALUES
  ('starter'),('professional'),('premium'),('enterprise')
ON CONFLICT (plan_id) DO NOTHING;

CREATE TABLE IF NOT EXISTS ruth_ai_credit_wallets(
  property_id uuid PRIMARY KEY REFERENCES properties(id) ON DELETE CASCADE,
  complimentary_credits int NOT NULL DEFAULT 0 CHECK (complimentary_credits >= 0),
  purchased_credits int NOT NULL DEFAULT 0 CHECK (purchased_credits >= 0),
  pilot_unlimited boolean NOT NULL DEFAULT false,
  emergency_spend_cap_minor bigint NOT NULL DEFAULT 0 CHECK (emergency_spend_cap_minor >= 0),
  monthly_provider_spend_minor bigint NOT NULL DEFAULT 0 CHECK (monthly_provider_spend_minor >= 0),
  cycle_resets_at timestamptz,
  is_ai_enabled boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER ruth_ai_credit_wallets_touch
  BEFORE UPDATE ON ruth_ai_credit_wallets
  FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE TABLE IF NOT EXISTS ruth_ai_credit_ledger(
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  actor_id uuid REFERENCES users(id),
  operation_source text NOT NULL DEFAULT 'ruth_ai' CHECK (operation_source IN ('manual','ruth_ai','system')),
  entry_type text NOT NULL CHECK (entry_type IN ('grant_monthly','purchase_pack','consume','refund_failed_op','expire','pilot_grant','admin_adjustment')),
  credits_delta int NOT NULL,
  bucket text NOT NULL CHECK (bucket IN ('complimentary','purchased','pilot')),
  request_id text,
  notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(property_id, request_id)
);
CREATE INDEX IF NOT EXISTS ruth_ai_credit_ledger_prop_idx
  ON ruth_ai_credit_ledger(property_id, created_at DESC);

CREATE TABLE IF NOT EXISTS ruth_ai_provider_usage(
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  property_id uuid REFERENCES properties(id) ON DELETE SET NULL,
  actor_id uuid REFERENCES users(id),
  operation_source text NOT NULL DEFAULT 'ruth_ai' CHECK (operation_source IN ('manual','ruth_ai')),
  provider_name text NOT NULL,
  model_name text NOT NULL,
  input_tokens int NOT NULL DEFAULT 0 CHECK (input_tokens >= 0),
  output_tokens int NOT NULL DEFAULT 0 CHECK (output_tokens >= 0),
  estimated_cost_minor bigint NOT NULL DEFAULT 0 CHECK (estimated_cost_minor >= 0),
  currency text NOT NULL DEFAULT 'INR' CHECK (length(currency) = 3),
  status text NOT NULL CHECK (status IN ('succeeded','failed','blocked_scope','blocked_limit')),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Per-staff activation status & Ruth AI access toggle (no duplicate staff table).
ALTER TABLE memberships
  ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS ruth_ai_enabled boolean NOT NULL DEFAULT true;

-- Append-only guard for ruth_ai_credit_ledger & billing_audit_events.
CREATE OR REPLACE FUNCTION public.prevent_ruth_ledger_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Ruth AI credit ledger is append-only';
END $$;
CREATE TRIGGER ruth_ai_credit_ledger_append_only
  BEFORE UPDATE OR DELETE ON ruth_ai_credit_ledger
  FOR EACH ROW EXECUTE FUNCTION public.prevent_ruth_ledger_mutation();

CREATE OR REPLACE FUNCTION public.prevent_billing_audit_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Billing audit events are append-only';
END $$;
CREATE TRIGGER billing_audit_events_append_only
  BEFORE UPDATE OR DELETE ON billing_audit_events
  FOR EACH ROW EXECUTE FUNCTION public.prevent_billing_audit_mutation();

-- 17. Strict RLS on ALL 14 new commercial billing & Ruth AI tables.
DO $$ DECLARE t text; BEGIN
  -- Property-scoped tenant tables (5)
  FOREACH t IN ARRAY ARRAY['property_addons','subscription_orders','coupon_redemptions','ruth_ai_credit_wallets','ruth_ai_credit_ledger'] LOOP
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

  -- Public catalogue read / Super Admin write tables (3)
  FOREACH t IN ARRAY ARRAY['plan_room_slabs','billing_addons','ruth_ai_plan_allowances'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY catalogue_read ON public.%I FOR SELECT USING (true)', t);
    EXECUTE format('CREATE POLICY admin_write ON public.%I FOR ALL USING (stay_private.is_platform_admin()) WITH CHECK (stay_private.is_platform_admin())', t);
  END LOOP;

  -- Coupon lookup (server checks eligibility inside tx) / Super Admin write (1)
  ALTER TABLE public.billing_coupons ENABLE ROW LEVEL SECURITY;
  CREATE POLICY coupon_read ON public.billing_coupons FOR SELECT USING (stay_private.is_platform_admin() OR is_active = true);
  CREATE POLICY coupon_write ON public.billing_coupons FOR ALL USING (stay_private.is_platform_admin()) WITH CHECK (stay_private.is_platform_admin());

  -- Enterprise quotes (authenticated submit, Super Admin manage) (1)
  ALTER TABLE public.enterprise_quotes ENABLE ROW LEVEL SECURITY;
  CREATE POLICY eq_admin_read ON public.enterprise_quotes FOR SELECT USING (stay_private.is_platform_admin());
  CREATE POLICY eq_insert ON public.enterprise_quotes FOR INSERT WITH CHECK (true);
  CREATE POLICY eq_admin_update ON public.enterprise_quotes FOR UPDATE USING (stay_private.is_platform_admin()) WITH CHECK (stay_private.is_platform_admin());

  -- Strictly Super Admin only internal tables (4)
  FOREACH t IN ARRAY ARRAY['plan_price_history','provider_cost_entries','billing_audit_events','ruth_ai_provider_usage'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY admin_only_read ON public.%I FOR SELECT USING (stay_private.is_platform_admin())', t);
    EXECUTE format('CREATE POLICY admin_only_write ON public.%I FOR ALL USING (stay_private.is_platform_admin()) WITH CHECK (stay_private.is_platform_admin())', t);
  END LOOP;
END $$;

-- 18. Least-privilege runtime grants for stay_app.
GRANT SELECT ON plan_room_slabs, plan_price_history, billing_addons, billing_coupons, enterprise_quotes, provider_cost_entries, billing_audit_events, ruth_ai_plan_allowances, ruth_ai_provider_usage TO stay_app;
GRANT SELECT, INSERT, UPDATE ON property_addons, subscription_orders, coupon_redemptions, ruth_ai_credit_wallets TO stay_app;
GRANT SELECT, INSERT ON ruth_ai_credit_ledger, ruth_ai_provider_usage TO stay_app;
GRANT INSERT, UPDATE ON plan_room_slabs, billing_addons, billing_coupons, enterprise_quotes, provider_cost_entries, ruth_ai_plan_allowances TO stay_app;
GRANT INSERT ON plan_price_history, billing_audit_events TO stay_app;
GRANT USAGE, SELECT ON SEQUENCE ruth_ai_credit_ledger_id_seq, ruth_ai_provider_usage_id_seq, billing_audit_events_id_seq, plan_price_history_id_seq, coupon_redemptions_id_seq TO stay_app;
