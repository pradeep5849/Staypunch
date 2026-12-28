-- Stage S3 Slice 3: Custom Saved Reports, Permission-Filtered Exports,
-- and Append-Only Data Lineage / Reconciled Business-Date Export Audit (L-01..L-08).
-- No unapproved automatic email schedules enabled (D-008); zero fabricated metrics.

CREATE TABLE report_definitions(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  property_id uuid NOT NULL,
  name text NOT NULL CHECK(length(trim(name)) BETWEEN 2 AND 140),
  report_kind text NOT NULL CHECK(report_kind IN (
    'manager_daily','owner_rollup','revenue_kpis','booking_sources',
    'commissions_taxes_payments','operations_sla','revenue_breakdown','custom_financial'
  )),
  required_permission text NOT NULL DEFAULT 'property.read'
    CHECK(required_permission IN ('property.read','property.write','staff.write')),
  filters jsonb NOT NULL DEFAULT '{}'::jsonb,
  columns jsonb NOT NULL DEFAULT '[]'::jsonb,
  schedule_cron text,
  schedule_enabled boolean NOT NULL DEFAULT false CHECK(schedule_enabled = false),
  recipient_emails jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(property_id, organization_id) REFERENCES properties(id, organization_id) ON DELETE CASCADE,
  UNIQUE(property_id, name),
  UNIQUE(id, property_id)
);
CREATE INDEX report_definitions_property_idx ON report_definitions(property_id, report_kind);
CREATE TRIGGER report_definitions_touch BEFORE UPDATE ON report_definitions FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- Append-only export audit & verifiable data lineage ledger (L-07, L-08).
CREATE TABLE report_export_runs(
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  report_definition_id uuid,
  report_kind text NOT NULL,
  export_format text NOT NULL CHECK(export_format IN ('json','csv','xlsx_xml')),
  business_date_start date NOT NULL,
  business_date_end date NOT NULL,
  currency_scope jsonb NOT NULL DEFAULT '[]'::jsonb,
  source_tables jsonb NOT NULL DEFAULT '[]'::jsonb,
  formula_version text NOT NULL DEFAULT 's3-kpi-v1',
  row_count int NOT NULL DEFAULT 0 CHECK(row_count >= 0),
  export_sha256 text NOT NULL CHECK(length(export_sha256) = 64),
  actor_id uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(report_definition_id, property_id) REFERENCES report_definitions(id, property_id) ON DELETE SET NULL,
  CHECK(business_date_end >= business_date_start)
);
CREATE INDEX report_export_runs_property_idx ON report_export_runs(property_id, id DESC);

CREATE FUNCTION public.prevent_report_export_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Report export lineage records are append-only';
END $$;
CREATE TRIGGER report_export_runs_append_only
  BEFORE UPDATE OR DELETE ON report_export_runs
  FOR EACH ROW EXECUTE FUNCTION public.prevent_report_export_mutation();
REVOKE EXECUTE ON FUNCTION public.prevent_report_export_mutation() FROM PUBLIC;

-- Enable strict tenant RLS on both S3-3 tables.
ALTER TABLE public.report_definitions ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_read ON public.report_definitions FOR SELECT USING(
  stay_private.is_platform_admin() OR stay_private.has_property_access(property_id)
);
CREATE POLICY tenant_write ON public.report_definitions FOR ALL USING(
  stay_private.is_platform_admin() OR stay_private.has_property_access(property_id)
) WITH CHECK(
  stay_private.is_platform_admin() OR stay_private.has_property_access(property_id)
);

ALTER TABLE public.report_export_runs ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_read ON public.report_export_runs FOR SELECT USING(
  stay_private.is_platform_admin() OR stay_private.has_property_access(property_id)
);
CREATE POLICY tenant_append ON public.report_export_runs FOR INSERT WITH CHECK(
  stay_private.is_platform_admin() OR stay_private.has_property_access(property_id)
);

-- Revoke PUBLIC and Supabase Data API role privileges on S3-3 tables, sequence, and trigger function.
DO $$ DECLARE t text; r text; BEGIN
  FOREACH t IN ARRAY ARRAY['report_definitions','report_export_runs'] LOOP
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC', t);
    FOR r IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role') LOOP
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM %I', t, r);
    END LOOP;
  END LOOP;
  REVOKE ALL ON SEQUENCE public.report_export_runs_id_seq FROM PUBLIC;
  FOR r IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role') LOOP
    EXECUTE format('REVOKE ALL ON SEQUENCE public.report_export_runs_id_seq FROM %I', r);
    EXECUTE format('REVOKE ALL ON FUNCTION public.prevent_report_export_mutation() FROM %I', r);
  END LOOP;
END $$;
