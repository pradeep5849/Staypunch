-- Stage S1B Slice 2: Canonical date-level inventory calendar, physical/exclusive unit-night locks,
-- atomic availability holds, OOO/OOS/maintenance/owner blocks, allotments, overbooking authorizations,
-- and immutable append-only inventory movements ledger (B-01..B-04, B-10, A-05 exclusivity, B-12 versioning).

CREATE TABLE inventory_calendar(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  room_type_id uuid NOT NULL,
  stay_date date NOT NULL,
  total_capacity int NOT NULL CHECK(total_capacity BETWEEN 0 AND 10000),
  blocked_count int NOT NULL DEFAULT 0 CHECK(blocked_count >= 0),
  allotted_count int NOT NULL DEFAULT 0 CHECK(allotted_count >= 0),
  held_count int NOT NULL DEFAULT 0 CHECK(held_count >= 0),
  committed_count int NOT NULL DEFAULT 0 CHECK(committed_count >= 0),
  authorized_overbooking int NOT NULL DEFAULT 0 CHECK(authorized_overbooking >= 0),
  version bigint NOT NULL DEFAULT 1 CHECK(version >= 1),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(room_type_id, property_id) REFERENCES room_types(id, property_id) ON DELETE CASCADE,
  UNIQUE(property_id, room_type_id, stay_date),
  CHECK(held_count + committed_count + blocked_count + allotted_count <= total_capacity + authorized_overbooking)
);
CREATE INDEX inventory_calendar_lookup_idx ON inventory_calendar(property_id, room_type_id, stay_date);
CREATE TRIGGER inventory_calendar_touch BEFORE UPDATE ON inventory_calendar FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE TABLE inventory_allotments(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  room_type_id uuid NOT NULL,
  partner_name text NOT NULL,
  partner_type text NOT NULL CHECK(partner_type IN ('corporate','wholesaler','ota','group','travel_agent')),
  start_date date NOT NULL,
  end_date date NOT NULL,
  allocated_quantity int NOT NULL CHECK(allocated_quantity BETWEEN 1 AND 1000),
  consumed_quantity int NOT NULL DEFAULT 0 CHECK(consumed_quantity >= 0 AND consumed_quantity <= allocated_quantity),
  release_cutoff_days int NOT NULL DEFAULT 7 CHECK(release_cutoff_days BETWEEN 0 AND 365),
  release_date date NOT NULL,
  status text NOT NULL DEFAULT 'active' CHECK(status IN ('active','released','exhausted')),
  created_by uuid REFERENCES users(id),
  released_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(room_type_id, property_id) REFERENCES room_types(id, property_id) ON DELETE CASCADE,
  CHECK(end_date >= start_date),
  UNIQUE(id, property_id)
);
CREATE INDEX inventory_allotments_property_idx ON inventory_allotments(property_id, status, release_date);
CREATE TRIGGER inventory_allotments_touch BEFORE UPDATE ON inventory_allotments FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE TABLE inventory_blocks(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  room_type_id uuid NOT NULL,
  unit_id uuid,
  block_type text NOT NULL CHECK(block_type IN ('ooo','oos','maintenance','owner')),
  start_date date NOT NULL,
  end_date date NOT NULL,
  quantity int NOT NULL CHECK(quantity BETWEEN 1 AND 1000),
  reason text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'active' CHECK(status IN ('active','released')),
  created_by uuid REFERENCES users(id),
  released_by uuid REFERENCES users(id),
  released_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(room_type_id, property_id) REFERENCES room_types(id, property_id) ON DELETE CASCADE,
  FOREIGN KEY(unit_id, property_id) REFERENCES inventory_units(id, property_id) ON DELETE RESTRICT,
  CHECK(end_date >= start_date),
  UNIQUE(id, property_id)
);
CREATE INDEX inventory_blocks_property_idx ON inventory_blocks(property_id, status, start_date);
CREATE TRIGGER inventory_blocks_touch BEFORE UPDATE ON inventory_blocks FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE TABLE inventory_holds(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  room_type_id uuid NOT NULL,
  unit_id uuid,
  allotment_id uuid,
  idempotency_key text NOT NULL,
  check_in_date date NOT NULL,
  check_out_date date NOT NULL,
  quantity int NOT NULL CHECK(quantity BETWEEN 1 AND 500),
  source_channel text NOT NULL DEFAULT 'direct',
  status text NOT NULL DEFAULT 'held' CHECK(status IN ('held','committed','released','expired','cancelled')),
  expires_at timestamptz NOT NULL,
  business_date date NOT NULL,
  calendar_version_snapshot bigint NOT NULL DEFAULT 1,
  created_by uuid REFERENCES users(id),
  resolved_at timestamptz,
  resolution_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(room_type_id, property_id) REFERENCES room_types(id, property_id) ON DELETE CASCADE,
  FOREIGN KEY(unit_id, property_id) REFERENCES inventory_units(id, property_id) ON DELETE RESTRICT,
  FOREIGN KEY(allotment_id, property_id) REFERENCES inventory_allotments(id, property_id) ON DELETE RESTRICT,
  CHECK(check_out_date > check_in_date),
  UNIQUE(property_id, idempotency_key),
  UNIQUE(id, property_id)
);
CREATE INDEX inventory_holds_expiry_idx ON inventory_holds(property_id, expires_at) WHERE status='held';
CREATE TRIGGER inventory_holds_touch BEFORE UPDATE ON inventory_holds FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE TABLE inventory_unit_nights(
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  unit_id uuid NOT NULL,
  stay_date date NOT NULL,
  state text NOT NULL DEFAULT 'available'
    CHECK(state IN ('available','held','committed','blocked_ooo','blocked_oos','blocked_maintenance','blocked_owner')),
  hold_id uuid,
  block_id uuid,
  version bigint NOT NULL DEFAULT 1 CHECK(version >= 1),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(property_id, unit_id, stay_date),
  FOREIGN KEY(unit_id, property_id) REFERENCES inventory_units(id, property_id) ON DELETE CASCADE,
  FOREIGN KEY(hold_id, property_id) REFERENCES inventory_holds(id, property_id) ON DELETE SET NULL,
  FOREIGN KEY(block_id, property_id) REFERENCES inventory_blocks(id, property_id) ON DELETE SET NULL
);
CREATE TRIGGER inventory_unit_nights_touch BEFORE UPDATE ON inventory_unit_nights FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE TABLE overbooking_authorizations(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  room_type_id uuid NOT NULL,
  stay_date date NOT NULL,
  extra_units int NOT NULL CHECK(extra_units BETWEEN 0 AND 500),
  reason text NOT NULL,
  authorized_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(room_type_id, property_id) REFERENCES room_types(id, property_id) ON DELETE CASCADE,
  UNIQUE(property_id, room_type_id, stay_date)
);
CREATE INDEX overbooking_authorizations_idx ON overbooking_authorizations(property_id, room_type_id, stay_date);

-- Canonical immutable append-only inventory movements ledger.
CREATE TABLE inventory_movements(
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  room_type_id uuid NOT NULL,
  unit_id uuid,
  stay_date date NOT NULL,
  business_date date NOT NULL,
  movement_type text NOT NULL CHECK(movement_type IN (
    'capacity_set','hold_create','hold_commit','hold_release','hold_expire','hold_cancel',
    'block_create','block_release','allotment_create','allotment_consume','allotment_release',
    'overbooking_authorize'
  )),
  quantity_delta int NOT NULL,
  reference_type text NOT NULL CHECK(reference_type IN ('calendar','hold','block','allotment','overbooking')),
  reference_id text NOT NULL,
  calendar_version bigint NOT NULL,
  actor_id uuid REFERENCES users(id),
  notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(room_type_id, property_id) REFERENCES room_types(id, property_id) ON DELETE CASCADE,
  FOREIGN KEY(unit_id, property_id) REFERENCES inventory_units(id, property_id) ON DELETE RESTRICT
);
CREATE INDEX inventory_movements_property_date_idx ON inventory_movements(property_id, room_type_id, stay_date, created_at DESC);
CREATE INDEX inventory_movements_ref_idx ON inventory_movements(property_id, reference_type, reference_id);

CREATE FUNCTION public.prevent_ledger_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Inventory movements ledger is append-only';
END $$;
CREATE TRIGGER inventory_movements_append_only
  BEFORE UPDATE OR DELETE ON inventory_movements
  FOR EACH ROW EXECUTE FUNCTION public.prevent_ledger_mutation();
REVOKE EXECUTE ON FUNCTION public.prevent_ledger_mutation() FROM PUBLIC;

-- Enable tenant RLS on all S1B-2 tables.
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['inventory_calendar','inventory_allotments','inventory_blocks','inventory_holds','inventory_unit_nights','overbooking_authorizations'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_read ON public.%I FOR SELECT USING(stay_private.is_platform_admin() OR stay_private.has_property_access(property_id))', t);
    EXECUTE format('CREATE POLICY tenant_write ON public.%I FOR ALL USING(stay_private.is_platform_admin() OR stay_private.has_property_access(property_id)) WITH CHECK(stay_private.is_platform_admin() OR stay_private.has_property_access(property_id))', t);
  END LOOP;
END $$;

ALTER TABLE inventory_movements ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_read ON inventory_movements FOR SELECT USING(
  stay_private.is_platform_admin() OR stay_private.has_property_access(property_id)
);
CREATE POLICY tenant_append ON inventory_movements FOR INSERT WITH CHECK(
  stay_private.is_platform_admin() OR stay_private.has_property_access(property_id)
);

-- Revoke PUBLIC and Supabase Data API role privileges on all S1B-2 tables, sequences, and trigger functions.
DO $$ DECLARE t text; r text; BEGIN
  FOREACH t IN ARRAY ARRAY['inventory_calendar','inventory_allotments','inventory_blocks','inventory_holds','inventory_unit_nights','overbooking_authorizations','inventory_movements'] LOOP
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC', t);
    FOR r IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role') LOOP
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM %I', t, r);
    END LOOP;
  END LOOP;
  REVOKE ALL ON SEQUENCE public.inventory_movements_id_seq FROM PUBLIC;
  FOR r IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role') LOOP
    EXECUTE format('REVOKE ALL ON SEQUENCE public.inventory_movements_id_seq FROM %I', r);
    EXECUTE format('REVOKE ALL ON FUNCTION public.prevent_ledger_mutation() FROM %I', r);
  END LOOP;
END $$;
