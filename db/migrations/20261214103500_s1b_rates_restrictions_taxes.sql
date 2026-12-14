-- Stage S1B Slice 3: Rate plans (base/derived/channel-specific), rate rules, restrictions (min/max stay, CTA/CTD, stop sell,
-- advance booking windows, closed dates), packages, worldwide effective-dated/compound/tiered tax rules,
-- role-based rate override approvals, and OTA rate mapping foundation (B-05..B-09, B-11..B-12, D-010, D-011).

CREATE TABLE rate_plans(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  room_type_id uuid NOT NULL,
  code text NOT NULL,
  name text NOT NULL,
  currency_code text NOT NULL CHECK(currency_code ~ '^[A-Z]{3}$'),
  meal_plan text NOT NULL DEFAULT 'room_only'
    CHECK(meal_plan IN ('room_only','bed_and_breakfast','half_board','full_board','all_inclusive','custom')),
  channel_scope text NOT NULL DEFAULT 'all'
    CHECK(channel_scope IN ('all','direct','ota','corporate','wholesaler','member')),
  pricing_mode text NOT NULL DEFAULT 'tax_exclusive'
    CHECK(pricing_mode IN ('tax_exclusive','tax_inclusive')),
  parent_rate_plan_id uuid,
  derived_adjustment_type text CHECK(derived_adjustment_type IS NULL OR derived_adjustment_type IN ('fixed_minor','percent_bps')),
  derived_adjustment_value bigint NOT NULL DEFAULT 0,
  base_rate_minor bigint NOT NULL CHECK(base_rate_minor >= 0),
  extra_adult_fee_minor bigint NOT NULL DEFAULT 0 CHECK(extra_adult_fee_minor >= 0),
  child_fee_minor bigint NOT NULL DEFAULT 0 CHECK(child_fee_minor >= 0),
  infant_fee_minor bigint NOT NULL DEFAULT 0 CHECK(infant_fee_minor >= 0),
  extra_bed_fee_minor bigint NOT NULL DEFAULT 0 CHECK(extra_bed_fee_minor >= 0),
  age_band_fees jsonb NOT NULL DEFAULT '[]',
  occupancy_pricing jsonb NOT NULL DEFAULT '{}',
  cancellation_policy jsonb NOT NULL DEFAULT '{}',
  is_active boolean NOT NULL DEFAULT true,
  version bigint NOT NULL DEFAULT 1 CHECK(version >= 1),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(room_type_id, property_id) REFERENCES room_types(id, property_id) ON DELETE CASCADE,
  FOREIGN KEY(parent_rate_plan_id, property_id) REFERENCES rate_plans(id, property_id) ON DELETE RESTRICT,
  CHECK(parent_rate_plan_id IS NULL OR parent_rate_plan_id <> id),
  UNIQUE(property_id, code),
  UNIQUE(id, property_id)
);
CREATE INDEX rate_plans_property_room_idx ON rate_plans(property_id, room_type_id, is_active);
CREATE TRIGGER rate_plans_touch BEFORE UPDATE ON rate_plans FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE TABLE rate_rules(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  rate_plan_id uuid NOT NULL,
  rule_type text NOT NULL CHECK(rule_type IN ('seasonal','weekend','holiday','event','date_override')),
  name text NOT NULL,
  start_date date NOT NULL,
  end_date date NOT NULL,
  days_of_week smallint[] NOT NULL DEFAULT '{0,1,2,3,4,5,6}',
  adjustment_mode text NOT NULL CHECK(adjustment_mode IN ('absolute_minor','delta_minor','percent_bps')),
  adjustment_value bigint NOT NULL,
  priority int NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  version bigint NOT NULL DEFAULT 1 CHECK(version >= 1),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(rate_plan_id, property_id) REFERENCES rate_plans(id, property_id) ON DELETE CASCADE,
  CHECK(end_date >= start_date)
);
CREATE INDEX rate_rules_plan_date_idx ON rate_rules(property_id, rate_plan_id, start_date, end_date) WHERE is_active;
CREATE TRIGGER rate_rules_touch BEFORE UPDATE ON rate_rules FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE TABLE rate_restrictions(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  room_type_id uuid NOT NULL,
  rate_plan_id uuid,
  start_date date NOT NULL,
  end_date date NOT NULL,
  min_stay int CHECK(min_stay IS NULL OR min_stay BETWEEN 1 AND 365),
  max_stay int CHECK(max_stay IS NULL OR max_stay BETWEEN 1 AND 365),
  closed_to_arrival boolean NOT NULL DEFAULT false,
  closed_to_departure boolean NOT NULL DEFAULT false,
  stop_sell boolean NOT NULL DEFAULT false,
  closed_date boolean NOT NULL DEFAULT false,
  min_advance_days int CHECK(min_advance_days IS NULL OR min_advance_days BETWEEN 0 AND 1095),
  max_advance_days int CHECK(max_advance_days IS NULL OR max_advance_days BETWEEN 0 AND 1095),
  version bigint NOT NULL DEFAULT 1 CHECK(version >= 1),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(room_type_id, property_id) REFERENCES room_types(id, property_id) ON DELETE CASCADE,
  FOREIGN KEY(rate_plan_id, property_id) REFERENCES rate_plans(id, property_id) ON DELETE CASCADE,
  CHECK(end_date >= start_date),
  CHECK(min_stay IS NULL OR max_stay IS NULL OR min_stay <= max_stay),
  CHECK(min_advance_days IS NULL OR max_advance_days IS NULL OR min_advance_days <= max_advance_days)
);
CREATE INDEX rate_restrictions_lookup_idx ON rate_restrictions(property_id, room_type_id, start_date, end_date);
CREATE TRIGGER rate_restrictions_touch BEFORE UPDATE ON rate_restrictions FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE TABLE tax_rules(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  code text NOT NULL,
  name text NOT NULL,
  jurisdiction text NOT NULL DEFAULT '',
  tax_type text NOT NULL
    CHECK(tax_type IN ('percentage_bps','fixed_per_night','fixed_per_person_per_night','fixed_per_stay','tiered_percentage_bps')),
  rate_value bigint NOT NULL DEFAULT 0 CHECK(rate_value >= 0),
  tiers jsonb NOT NULL DEFAULT '[]',
  inclusion_mode text NOT NULL DEFAULT 'exclusive' CHECK(inclusion_mode IN ('exclusive','inclusive')),
  is_compound boolean NOT NULL DEFAULT false,
  calculation_order int NOT NULL DEFAULT 100,
  rounding_mode text NOT NULL DEFAULT 'half_up' CHECK(rounding_mode IN ('half_up','half_even','floor','ceil')),
  effective_from date NOT NULL,
  effective_to date,
  is_active boolean NOT NULL DEFAULT true,
  version bigint NOT NULL DEFAULT 1 CHECK(version >= 1),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK(effective_to IS NULL OR effective_to >= effective_from),
  UNIQUE(property_id, code, effective_from)
);
CREATE INDEX tax_rules_property_eff_idx ON tax_rules(property_id, effective_from, effective_to) WHERE is_active;
CREATE TRIGGER tax_rules_touch BEFORE UPDATE ON tax_rules FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE TABLE packages(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  rate_plan_id uuid NOT NULL,
  code text NOT NULL,
  name text NOT NULL,
  currency_code text NOT NULL CHECK(currency_code ~ '^[A-Z]{3}$'),
  start_date date NOT NULL,
  end_date date NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  version bigint NOT NULL DEFAULT 1 CHECK(version >= 1),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(rate_plan_id, property_id) REFERENCES rate_plans(id, property_id) ON DELETE CASCADE,
  CHECK(end_date >= start_date),
  UNIQUE(property_id, code),
  UNIQUE(id, property_id)
);
CREATE INDEX packages_property_idx ON packages(property_id, rate_plan_id, is_active);
CREATE TRIGGER packages_touch BEFORE UPDATE ON packages FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE TABLE package_components(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  package_id uuid NOT NULL,
  component_type text NOT NULL CHECK(component_type IN ('meal','experience','transport','activity','spa','addon')),
  name text NOT NULL,
  pricing_basis text NOT NULL CHECK(pricing_basis IN ('per_stay','per_night','per_person_per_night','per_person_per_stay')),
  amount_minor bigint NOT NULL CHECK(amount_minor >= 0),
  is_taxable boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(package_id, property_id) REFERENCES packages(id, property_id) ON DELETE CASCADE
);
CREATE INDEX package_components_pkg_idx ON package_components(property_id, package_id);

CREATE TABLE rate_override_requests(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  rate_plan_id uuid NOT NULL,
  stay_date date NOT NULL,
  override_rate_minor bigint NOT NULL CHECK(override_rate_minor >= 0),
  reason text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected','revoked')),
  requested_by uuid NOT NULL REFERENCES users(id),
  reviewed_by uuid REFERENCES users(id),
  reviewed_at timestamptz,
  review_notes text NOT NULL DEFAULT '',
  version bigint NOT NULL DEFAULT 1 CHECK(version >= 1),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(rate_plan_id, property_id) REFERENCES rate_plans(id, property_id) ON DELETE CASCADE
);
CREATE INDEX rate_override_requests_lookup_idx ON rate_override_requests(property_id, rate_plan_id, stay_date, status);
CREATE TRIGGER rate_override_requests_touch BEFORE UPDATE ON rate_override_requests FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- OTA rate-plan mapping foundation (inert while ota_providers.enabled remains false until Stage S4).
CREATE TABLE ota_rate_mappings(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  provider_id text NOT NULL REFERENCES ota_providers(id) ON DELETE RESTRICT,
  rate_plan_id uuid NOT NULL,
  external_rate_id text NOT NULL,
  external_rate_name text NOT NULL DEFAULT '',
  mapping_status text NOT NULL DEFAULT 'draft' CHECK(mapping_status IN ('draft','mapped','paused')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(rate_plan_id, property_id) REFERENCES rate_plans(id, property_id) ON DELETE CASCADE,
  UNIQUE(property_id, provider_id, external_rate_id)
);
CREATE INDEX ota_rate_mappings_property_idx ON ota_rate_mappings(property_id, provider_id);
CREATE TRIGGER ota_rate_mappings_touch BEFORE UPDATE ON ota_rate_mappings FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- Enable tenant RLS on all 8 S1B-3 tables.
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['rate_plans','rate_rules','rate_restrictions','tax_rules','packages','package_components','rate_override_requests','ota_rate_mappings'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_read ON public.%I FOR SELECT USING(stay_private.is_platform_admin() OR stay_private.has_property_access(property_id))', t);
    EXECUTE format('CREATE POLICY tenant_write ON public.%I FOR ALL USING(stay_private.is_platform_admin() OR stay_private.has_property_access(property_id)) WITH CHECK(stay_private.is_platform_admin() OR stay_private.has_property_access(property_id))', t);
  END LOOP;
END $$;

-- Revoke PUBLIC and Supabase Data API roles on all 8 S1B-3 tables.
DO $$ DECLARE t text; r text; BEGIN
  FOREACH t IN ARRAY ARRAY['rate_plans','rate_rules','rate_restrictions','tax_rules','packages','package_components','rate_override_requests','ota_rate_mappings'] LOOP
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC', t);
    FOR r IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role') LOOP
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM %I', t, r);
    END LOOP;
  END LOOP;
END $$;
