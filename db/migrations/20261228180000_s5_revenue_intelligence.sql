-- Stage S5 Slice S5-1: Revenue Intelligence, Demand Forecasting, Rate Shopping Boundary & Dynamic Pricing (F-01..F-10).
-- Preserves D-001..D-013, integer minor-unit ISO 4217 currency precision, strict tenant RLS,
-- and append-only immutability on forecast_backtest_runs.

-- 1. Property revenue budgets & financial inputs for TRevPAR / GOPPAR / budget-vs-actual (F-01, F-07).
CREATE TABLE revenue_budgets(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  budget_month date NOT NULL CHECK(extract(day FROM budget_month) = 1),
  currency_code text NOT NULL CHECK(currency_code ~ '^[A-Z]{3}$'),
  target_occupancy_bps int NOT NULL DEFAULT 7000 CHECK(target_occupancy_bps BETWEEN 0 AND 10000),
  target_adr_minor bigint NOT NULL DEFAULT 0 CHECK(target_adr_minor >= 0),
  target_room_revenue_minor bigint NOT NULL DEFAULT 0 CHECK(target_room_revenue_minor >= 0),
  target_non_room_revenue_minor bigint NOT NULL DEFAULT 0 CHECK(target_non_room_revenue_minor >= 0),
  operating_expense_minor bigint NOT NULL DEFAULT 0 CHECK(operating_expense_minor >= 0),
  notes text NOT NULL DEFAULT '',
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(property_id, budget_month)
);
CREATE TRIGGER revenue_budgets_touch BEFORE UPDATE ON revenue_budgets FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- 2. Holiday & local event overlays for revenue heatmaps and demand forecasting (F-03, F-07).
CREATE TABLE local_demand_events(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  event_name text NOT NULL CHECK(length(trim(event_name)) BETWEEN 2 AND 140),
  event_kind text NOT NULL DEFAULT 'local_event' CHECK(event_kind IN ('holiday','festival','conference','wedding_season','sports','local_event','low_season')),
  start_date date NOT NULL,
  end_date date NOT NULL,
  demand_multiplier_bps int NOT NULL DEFAULT 11500 CHECK(demand_multiplier_bps BETWEEN 5000 AND 30000),
  notes text NOT NULL DEFAULT '',
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK(end_date >= start_date)
);
CREATE INDEX local_demand_events_prop_dates_idx ON local_demand_events(property_id, start_date, end_date);
CREATE TRIGGER local_demand_events_touch BEFORE UPDATE ON local_demand_events FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- 3. Competitor rate shopping & parity snapshots (licensed feed or verified manual entry only; unapproved scraping prohibited) (F-04).
CREATE TABLE competitor_rate_snapshots(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  room_type_id uuid REFERENCES room_types(id) ON DELETE SET NULL,
  competitor_name text NOT NULL CHECK(length(trim(competitor_name)) BETWEEN 2 AND 120),
  source_kind text NOT NULL DEFAULT 'manual_verified' CHECK(source_kind IN ('manual_verified','licensed_partner_sandbox')),
  source_channel text NOT NULL DEFAULT 'direct' CHECK(length(trim(source_channel)) BETWEEN 2 AND 48),
  stay_date date NOT NULL,
  currency_code text NOT NULL CHECK(currency_code ~ '^[A-Z]{3}$'),
  competitor_rate_minor bigint NOT NULL CHECK(competitor_rate_minor >= 0),
  our_rate_minor bigint NOT NULL DEFAULT 0 CHECK(our_rate_minor >= 0),
  parity_gap_minor bigint NOT NULL DEFAULT 0,
  captured_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX competitor_rate_snapshots_prop_date_idx ON competitor_rate_snapshots(property_id, stay_date, captured_at DESC);

-- 4. Guardrailed dynamic pricing rules, min/max caps & rate fences (F-06, F-10).
CREATE TABLE dynamic_pricing_rules(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  room_type_id uuid REFERENCES room_types(id) ON DELETE CASCADE,
  rate_plan_id uuid REFERENCES rate_plans(id) ON DELETE CASCADE,
  rule_name text NOT NULL CHECK(length(trim(rule_name)) BETWEEN 2 AND 120),
  fence_kind text NOT NULL DEFAULT 'standard' CHECK(fence_kind IN ('standard','advance_purchase','last_minute','corporate','promo','package','member')),
  min_occupancy_bps int NOT NULL DEFAULT 0 CHECK(min_occupancy_bps BETWEEN 0 AND 10000),
  max_occupancy_bps int NOT NULL DEFAULT 10000 CHECK(max_occupancy_bps BETWEEN 0 AND 10000),
  min_lead_days int NOT NULL DEFAULT 0 CHECK(min_lead_days >= 0),
  max_lead_days int NOT NULL DEFAULT 365 CHECK(max_lead_days >= 0),
  adjustment_bps int NOT NULL DEFAULT 0 CHECK(adjustment_bps BETWEEN -8000 AND 20000),
  adjustment_minor bigint NOT NULL DEFAULT 0,
  currency_code text NOT NULL CHECK(currency_code ~ '^[A-Z]{3}$'),
  min_rate_minor bigint NOT NULL CHECK(min_rate_minor >= 0),
  max_rate_minor bigint NOT NULL CHECK(max_rate_minor >= min_rate_minor),
  priority int NOT NULL DEFAULT 100 CHECK(priority BETWEEN 1 AND 1000),
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK(max_occupancy_bps >= min_occupancy_bps),
  CHECK(max_lead_days >= min_lead_days)
);
CREATE INDEX dynamic_pricing_rules_prop_prio_idx ON dynamic_pricing_rules(property_id, is_active, priority);
CREATE TRIGGER dynamic_pricing_rules_touch BEFORE UPDATE ON dynamic_pricing_rules FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- 5. Explainable rate recommendations with confidence, guardrails & approval/override history (F-05, F-06, F-09).
CREATE TABLE rate_recommendations(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  room_type_id uuid NOT NULL REFERENCES room_types(id) ON DELETE CASCADE,
  rate_plan_id uuid REFERENCES rate_plans(id) ON DELETE SET NULL,
  rule_id uuid REFERENCES dynamic_pricing_rules(id) ON DELETE SET NULL,
  stay_date date NOT NULL,
  currency_code text NOT NULL CHECK(currency_code ~ '^[A-Z]{3}$'),
  current_rate_minor bigint NOT NULL CHECK(current_rate_minor >= 0),
  recommended_rate_minor bigint NOT NULL CHECK(recommended_rate_minor >= 0),
  min_cap_minor bigint NOT NULL CHECK(min_cap_minor >= 0),
  max_cap_minor bigint NOT NULL CHECK(max_cap_minor >= min_cap_minor),
  confidence_bps int NOT NULL CHECK(confidence_bps BETWEEN 0 AND 10000),
  rationale jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected','overridden','expired')),
  override_rate_minor bigint CHECK(override_rate_minor IS NULL OR (override_rate_minor >= min_cap_minor AND override_rate_minor <= max_cap_minor)),
  reviewed_by uuid REFERENCES users(id),
  reviewed_at timestamptz,
  review_notes text NOT NULL DEFAULT '',
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK(recommended_rate_minor >= min_cap_minor AND recommended_rate_minor <= max_cap_minor)
);
CREATE INDEX rate_recommendations_prop_date_idx ON rate_recommendations(property_id, stay_date, status);
CREATE TRIGGER rate_recommendations_touch BEFORE UPDATE ON rate_recommendations FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- 6. Append-only immutable forecast backtesting & pricing explainability ledger (F-09).
CREATE TABLE forecast_backtest_runs(
  id bigserial PRIMARY KEY,
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  horizon_start date NOT NULL,
  horizon_end date NOT NULL,
  currency_code text NOT NULL CHECK(currency_code ~ '^[A-Z]{3}$'),
  predicted_occupancy_bps int NOT NULL CHECK(predicted_occupancy_bps BETWEEN 0 AND 10000),
  actual_occupancy_bps int NOT NULL CHECK(actual_occupancy_bps BETWEEN 0 AND 10000),
  predicted_revpar_minor bigint NOT NULL CHECK(predicted_revpar_minor >= 0),
  actual_revpar_minor bigint NOT NULL CHECK(actual_revpar_minor >= 0),
  mae_minor bigint NOT NULL CHECK(mae_minor >= 0),
  mape_bps int NOT NULL CHECK(mape_bps >= 0),
  alert_severity text NOT NULL CHECK(alert_severity IN ('ok','warning','critical')),
  model_version text NOT NULL DEFAULT 'deterministic-v1',
  explainability_summary jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK(horizon_end >= horizon_start)
);
CREATE INDEX forecast_backtest_runs_prop_idx ON forecast_backtest_runs(property_id, id DESC);

CREATE OR REPLACE FUNCTION public.prevent_forecast_backtest_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'forecast_backtest_runs is append-only and cannot be modified or deleted';
END;
$$;
CREATE TRIGGER forecast_backtest_runs_immutable
  BEFORE UPDATE OR DELETE ON forecast_backtest_runs
  FOR EACH ROW EXECUTE FUNCTION public.prevent_forecast_backtest_mutation();

-- Strict tenant RLS and Data API lockdown for all 6 new S5-1 tables.
DO $$
DECLARE
  t text;
  r text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'revenue_budgets',
    'local_demand_events',
    'competitor_rate_snapshots',
    'dynamic_pricing_rules',
    'rate_recommendations',
    'forecast_backtest_runs'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_read ON public.%I FOR SELECT USING(stay_private.is_platform_admin() OR stay_private.has_property_access(property_id))', t);
    EXECUTE format('CREATE POLICY tenant_write ON public.%I FOR ALL USING(stay_private.is_platform_admin() OR stay_private.has_property_access(property_id)) WITH CHECK(stay_private.is_platform_admin() OR stay_private.has_property_access(property_id))', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC', t);
    FOR r IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role') LOOP
      EXECUTE format('REVOKE ALL ON public.%I FROM %I', t, r);
    END LOOP;
  END LOOP;

  REVOKE ALL ON SEQUENCE public.forecast_backtest_runs_id_seq FROM PUBLIC;
  REVOKE ALL ON FUNCTION public.prevent_forecast_backtest_mutation() FROM PUBLIC;
  FOR r IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role') LOOP
    EXECUTE format('REVOKE ALL ON SEQUENCE public.forecast_backtest_runs_id_seq FROM %I', r);
    EXECUTE format('REVOKE ALL ON FUNCTION public.prevent_forecast_backtest_mutation() FROM %I', r);
  END LOOP;
END $$;
