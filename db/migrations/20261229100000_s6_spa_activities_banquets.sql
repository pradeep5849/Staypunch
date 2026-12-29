-- Stage S6 Slice S6-2: Spa & Resort Activities, Capacity/Conflict/Waiver Enforcement,
-- Banquet/Wedding/Event CRM & BEOs, Concierge Parking/Transfers & Owner/Timeshare Portal (I-05..I-08, N-01..N-03).
-- Strictly forward-only, tenant RLS-enforced, zero Data API privileges, +1 append-only ledger (23 -> 24).

-- 1. Activity, Spa, Equipment, Cabana & Transport Resources (I-05)
CREATE TABLE activity_resources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  resource_code text NOT NULL CHECK(resource_code ~ '^[A-Z0-9_-]{2,40}$'),
  name text NOT NULL CHECK(length(trim(name)) BETWEEN 2 AND 140),
  resource_kind text NOT NULL CHECK(resource_kind IN ('spa_room','therapist','instructor','equipment','cabana','transport_vehicle','activity_venue')),
  capacity_limit int NOT NULL DEFAULT 1 CHECK(capacity_limit BETWEEN 1 AND 500),
  requires_waiver boolean NOT NULL DEFAULT false,
  currency_code text NOT NULL CHECK(currency_code ~ '^[A-Z]{3}$'),
  price_minor bigint NOT NULL DEFAULT 0 CHECK(price_minor >= 0),
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(property_id, resource_code)
);
CREATE INDEX activity_resources_prop_idx ON activity_resources(property_id, resource_kind);
CREATE TRIGGER activity_resources_touch BEFORE UPDATE ON activity_resources FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- 2. Activity & Spa Capacity Slot Bookings with Waivers & Conflict Protection (I-06)
CREATE TABLE activity_bookings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  resource_id uuid NOT NULL REFERENCES activity_resources(id) ON DELETE RESTRICT,
  guest_id uuid REFERENCES guests(id) ON DELETE SET NULL,
  reservation_id uuid REFERENCES reservations(id) ON DELETE SET NULL,
  booking_code text NOT NULL CHECK(length(trim(booking_code)) BETWEEN 3 AND 64),
  slot_start timestamptz NOT NULL,
  slot_end timestamptz NOT NULL,
  party_size int NOT NULL DEFAULT 1 CHECK(party_size >= 1),
  waiver_signed boolean NOT NULL DEFAULT false,
  waiver_signed_at timestamptz,
  currency_code text NOT NULL CHECK(currency_code ~ '^[A-Z]{3}$'),
  total_minor bigint NOT NULL DEFAULT 0 CHECK(total_minor >= 0),
  folio_line_item_id bigint REFERENCES folio_line_items(id) ON DELETE SET NULL,
  booking_status text NOT NULL DEFAULT 'confirmed' CHECK(booking_status IN ('confirmed','completed','cancelled','no_show')),
  notes text NOT NULL DEFAULT '',
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(property_id, booking_code),
  CHECK(slot_end > slot_start)
);
CREATE INDEX activity_bookings_slot_idx ON activity_bookings(property_id, resource_id, slot_start, slot_end);
CREATE TRIGGER activity_bookings_touch BEFORE UPDATE ON activity_bookings FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- 3. Banquet & Event Venues (I-07)
CREATE TABLE banquet_venues (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  venue_code text NOT NULL CHECK(venue_code ~ '^[A-Z0-9_-]{2,40}$'),
  name text NOT NULL CHECK(length(trim(name)) BETWEEN 2 AND 140),
  venue_kind text NOT NULL DEFAULT 'ballroom' CHECK(venue_kind IN ('ballroom','lawn','conference_hall','boardroom','poolside','pavilion')),
  max_guests int NOT NULL CHECK(max_guests BETWEEN 1 AND 10000),
  currency_code text NOT NULL CHECK(currency_code ~ '^[A-Z]{3}$'),
  base_rental_minor bigint NOT NULL DEFAULT 0 CHECK(base_rental_minor >= 0),
  catering_per_head_minor bigint NOT NULL DEFAULT 0 CHECK(catering_per_head_minor >= 0),
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(property_id, venue_code)
);
CREATE INDEX banquet_venues_prop_idx ON banquet_venues(property_id, venue_kind);
CREATE TRIGGER banquet_venues_touch BEFORE UPDATE ON banquet_venues FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- 4. Banquet, Wedding & Event CRM, Quotations, Proposals, Contracts & Profitability (I-07, I-08)
CREATE TABLE banquet_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  venue_id uuid NOT NULL REFERENCES banquet_venues(id) ON DELETE RESTRICT,
  event_code text NOT NULL CHECK(event_code ~ '^[A-Z0-9_-]{2,48}$'),
  event_name text NOT NULL CHECK(length(trim(event_name)) BETWEEN 2 AND 160),
  event_kind text NOT NULL DEFAULT 'wedding' CHECK(event_kind IN ('wedding','conference','corporate_dinner','gala','retreat','private_party')),
  client_name text NOT NULL CHECK(length(trim(client_name)) BETWEEN 2 AND 160),
  start_at timestamptz NOT NULL,
  end_at timestamptz NOT NULL,
  estimated_guests int NOT NULL CHECK(estimated_guests > 0),
  linked_group_booking_id uuid REFERENCES group_bookings(id) ON DELETE SET NULL,
  currency_code text NOT NULL CHECK(currency_code ~ '^[A-Z]{3}$'),
  rental_minor bigint NOT NULL DEFAULT 0 CHECK(rental_minor >= 0),
  catering_minor bigint NOT NULL DEFAULT 0 CHECK(catering_minor >= 0),
  deposit_minor bigint NOT NULL DEFAULT 0 CHECK(deposit_minor >= 0),
  estimated_cost_minor bigint NOT NULL DEFAULT 0 CHECK(estimated_cost_minor >= 0),
  crm_stage text NOT NULL DEFAULT 'quotation' CHECK(crm_stage IN ('inquiry','quotation','proposal_sent','contracted','completed','cancelled')),
  notes text NOT NULL DEFAULT '',
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(property_id, event_code),
  CHECK(end_at > start_at)
);
CREATE INDEX banquet_events_venue_idx ON banquet_events(property_id, venue_id, start_at, end_at);
CREATE TRIGGER banquet_events_touch BEFORE UPDATE ON banquet_events FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- 5. Banquet Event Orders (BEO) (I-08)
CREATE TABLE banquet_event_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  event_id uuid NOT NULL REFERENCES banquet_events(id) ON DELETE CASCADE,
  beo_number text NOT NULL CHECK(length(trim(beo_number)) BETWEEN 3 AND 64),
  setup_style text NOT NULL DEFAULT 'banquet_rounds',
  av_requirements text NOT NULL DEFAULT '',
  catering_menu text NOT NULL DEFAULT '',
  timeline_notes text NOT NULL DEFAULT '',
  beo_status text NOT NULL DEFAULT 'draft' CHECK(beo_status IN ('draft','approved','executed')),
  approved_by uuid REFERENCES users(id),
  approved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(property_id, beo_number)
);
CREATE INDEX banquet_event_orders_event_idx ON banquet_event_orders(property_id, event_id);
CREATE TRIGGER banquet_event_orders_touch BEFORE UPDATE ON banquet_event_orders FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- 6. Parking, Vehicle Services, Airport Transfers & Concierge Itinerary (N-03)
CREATE TABLE concierge_itinerary_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  reservation_id uuid REFERENCES reservations(id) ON DELETE SET NULL,
  guest_id uuid REFERENCES guests(id) ON DELETE SET NULL,
  service_kind text NOT NULL CHECK(service_kind IN ('parking_valet','airport_transfer','vehicle_rental','tour_itinerary','concierge_reservation')),
  title text NOT NULL CHECK(length(trim(title)) BETWEEN 2 AND 160),
  scheduled_at timestamptz NOT NULL,
  vehicle_plate text NOT NULL DEFAULT '',
  flight_number text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'scheduled' CHECK(status IN ('scheduled','in_progress','completed','cancelled')),
  notes text NOT NULL DEFAULT '',
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX concierge_itinerary_prop_idx ON concierge_itinerary_items(property_id, scheduled_at DESC);
CREATE TRIGGER concierge_itinerary_touch BEFORE UPDATE ON concierge_itinerary_items FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- 7. Villa / Vacation Rental Owner & Timeshare Accounts (N-01, N-02)
CREATE TABLE owner_portal_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  owner_code text NOT NULL CHECK(owner_code ~ '^[A-Z0-9_-]{2,40}$'),
  owner_name text NOT NULL CHECK(length(trim(owner_name)) BETWEEN 2 AND 160),
  owner_email text NOT NULL DEFAULT '',
  ownership_model text NOT NULL DEFAULT 'villa_rental_pool' CHECK(ownership_model IN ('villa_rental_pool','vacation_rental','timeshare','fractional')),
  unit_id uuid REFERENCES inventory_units(id) ON DELETE SET NULL,
  currency_code text NOT NULL CHECK(currency_code ~ '^[A-Z]{3}$'),
  management_fee_bps int NOT NULL DEFAULT 2000 CHECK(management_fee_bps BETWEEN 0 AND 8000),
  owner_share_bps int NOT NULL DEFAULT 8000 CHECK(owner_share_bps BETWEEN 0 AND 10000),
  timeshare_points_balance int NOT NULL DEFAULT 0 CHECK(timeshare_points_balance >= 0),
  status text NOT NULL DEFAULT 'active' CHECK(status IN ('active','suspended')),
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(property_id, owner_code)
);
CREATE INDEX owner_portal_accounts_prop_idx ON owner_portal_accounts(property_id, ownership_model);
CREATE TRIGGER owner_portal_accounts_touch BEFORE UPDATE ON owner_portal_accounts FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- 8. Owner & Timeshare Statements — APPEND-ONLY IMMUTABLE LEDGER (Ledger #24) (N-01, N-02)
CREATE TABLE owner_statements_ledger (
  id bigserial PRIMARY KEY,
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  owner_account_id uuid NOT NULL REFERENCES owner_portal_accounts(id) ON DELETE RESTRICT,
  period_start date NOT NULL,
  period_end date NOT NULL,
  currency_code text NOT NULL CHECK(currency_code ~ '^[A-Z]{3}$'),
  gross_rental_minor bigint NOT NULL CHECK(gross_rental_minor >= 0),
  management_fee_minor bigint NOT NULL CHECK(management_fee_minor >= 0),
  maintenance_expense_minor bigint NOT NULL DEFAULT 0 CHECK(maintenance_expense_minor >= 0),
  net_owner_payout_minor bigint NOT NULL,
  timeshare_points_delta int NOT NULL DEFAULT 0,
  statement_reference text NOT NULL CHECK(length(trim(statement_reference)) BETWEEN 3 AND 80),
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK(period_end >= period_start),
  UNIQUE(property_id, statement_reference)
);
CREATE INDEX owner_statements_ledger_prop_idx ON owner_statements_ledger(property_id, owner_account_id, id DESC);

CREATE OR REPLACE FUNCTION public.prevent_owner_statement_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'owner_statements_ledger is an append-only immutable ledger';
END;
$$;
CREATE TRIGGER owner_statements_ledger_immutable
  BEFORE UPDATE OR DELETE ON public.owner_statements_ledger
  FOR EACH ROW EXECUTE FUNCTION public.prevent_owner_statement_mutation();

-- Strict RLS & Data API lockdown across all 8 new S6-2 tables.
DO $$
DECLARE
  t text;
  r text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'activity_resources',
    'activity_bookings',
    'banquet_venues',
    'banquet_events',
    'banquet_event_orders',
    'concierge_itinerary_items',
    'owner_portal_accounts',
    'owner_statements_ledger'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_read ON public.%I FOR SELECT USING(stay_private.is_platform_admin() OR stay_private.has_property_access(property_id))', t);
    EXECUTE format('CREATE POLICY tenant_write ON public.%I FOR ALL USING(stay_private.is_platform_admin() OR stay_private.has_property_access(property_id)) WITH CHECK(stay_private.is_platform_admin() OR stay_private.has_property_access(property_id))', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC', t);
    FOR r IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role') LOOP
      EXECUTE format('REVOKE ALL ON public.%I FROM %I', t, r);
    END LOOP;
  END LOOP;

  REVOKE ALL ON SEQUENCE public.owner_statements_ledger_id_seq FROM PUBLIC;
  REVOKE ALL ON FUNCTION public.prevent_owner_statement_mutation() FROM PUBLIC;
  FOR r IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role') LOOP
    EXECUTE format('REVOKE ALL ON SEQUENCE public.owner_statements_ledger_id_seq FROM %I', r);
    EXECUTE format('REVOKE ALL ON FUNCTION public.prevent_owner_statement_mutation() FROM %I', r);
  END LOOP;
END $$;
