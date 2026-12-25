-- Stage S2 Slice 2: Canonical Reservations, Multi-Room/Split/Day-Use Stays, Group Bookings & Rooming Lists,
-- Waitlist, Immutable Status History, Front-Desk Shifts/Incidents/Lost-and-Found, Immutable Night Audit Day-Close,
-- Housekeeping Readiness, and Cross-Property CRS Transfer Support (D-01..D-06, D-08..D-11, D-13..D-14, C-03, C-07, C-08).

ALTER TABLE inventory_units
  ADD COLUMN housekeeping_status text NOT NULL DEFAULT 'inspected'
  CHECK(housekeeping_status IN ('clean','dirty','inspected'));

-- Additively extend canonical inventory_movements check constraints for reservation lifecycle movements.
ALTER TABLE inventory_movements DROP CONSTRAINT IF EXISTS inventory_movements_movement_type_check;
ALTER TABLE inventory_movements ADD CONSTRAINT inventory_movements_movement_type_check
  CHECK(movement_type IN (
    'capacity_set','hold_create','hold_commit','hold_release','hold_expire','hold_cancel',
    'block_create','block_release','allotment_create','allotment_consume','allotment_release',
    'overbooking_authorize','reservation_commit','reservation_cancel','reservation_no_show',
    'reservation_modify','room_move'
  ));

ALTER TABLE inventory_movements DROP CONSTRAINT IF EXISTS inventory_movements_reference_type_check;
ALTER TABLE inventory_movements ADD CONSTRAINT inventory_movements_reference_type_check
  CHECK(reference_type IN ('calendar','hold','block','allotment','overbooking','reservation'));

CREATE TABLE group_bookings(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  property_id uuid NOT NULL,
  group_code text NOT NULL CHECK(group_code = upper(trim(group_code)) AND length(group_code) BETWEEN 3 AND 40),
  name text NOT NULL,
  organizer_name text NOT NULL DEFAULT '',
  contact_guest_id uuid,
  allotment_id uuid,
  status text NOT NULL DEFAULT 'tentative'
    CHECK(status IN ('inquiry','tentative','definite','in_house','completed','cancelled')),
  arrival_date date NOT NULL,
  departure_date date NOT NULL,
  contracted_rooms int NOT NULL CHECK(contracted_rooms BETWEEN 1 AND 5000),
  picked_up_rooms int NOT NULL DEFAULT 0 CHECK(picked_up_rooms >= 0),
  attrition_cutoff_date date,
  attrition_percent_bps int NOT NULL DEFAULT 8000 CHECK(attrition_percent_bps BETWEEN 0 AND 10000),
  currency_code text NOT NULL CHECK(currency_code ~ '^[A-Z]{3}$'),
  notes text NOT NULL DEFAULT '',
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(property_id, organization_id) REFERENCES properties(id, organization_id) ON DELETE CASCADE,
  FOREIGN KEY(contact_guest_id, organization_id) REFERENCES guests(id, organization_id) ON DELETE SET NULL,
  FOREIGN KEY(allotment_id, property_id) REFERENCES inventory_allotments(id, property_id) ON DELETE SET NULL,
  CHECK(departure_date > arrival_date),
  UNIQUE(property_id, group_code),
  UNIQUE(id, property_id)
);
CREATE INDEX group_bookings_property_idx ON group_bookings(property_id, arrival_date, status);
CREATE TRIGGER group_bookings_touch BEFORE UPDATE ON group_bookings FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE TABLE reservations(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  property_id uuid NOT NULL,
  confirmation_code text NOT NULL CHECK(confirmation_code = upper(trim(confirmation_code)) AND length(confirmation_code) BETWEEN 4 AND 40),
  primary_guest_id uuid NOT NULL,
  group_booking_id uuid,
  parent_reservation_id uuid,
  transferred_from_reservation_id uuid,
  booking_source text NOT NULL CHECK(booking_source IN (
    'direct_web','direct_widget','walk_in','phone','travel_agent','group','corporate','ota','crs_transfer'
  )),
  source_channel text NOT NULL DEFAULT 'direct',
  stay_type text NOT NULL DEFAULT 'overnight' CHECK(stay_type IN (
    'overnight','day_use','hourly','long_stay','complimentary','house_use'
  )),
  status text NOT NULL DEFAULT 'held' CHECK(status IN (
    'tentative','held','confirmed','in_house','checked_out','cancelled','no_show'
  )),
  payment_status text NOT NULL DEFAULT 'unpaid' CHECK(payment_status IN (
    'unpaid','pending','authorized','partially_paid','paid','pending_reconciliation','refunded','failed'
  )),
  channel_sync_status text NOT NULL DEFAULT 'not_applicable' CHECK(channel_sync_status IN (
    'not_applicable','pending','synced','failed','pending_reconciliation'
  )),
  check_in_date date NOT NULL,
  check_out_date date NOT NULL,
  day_use_start_time time,
  day_use_end_time time,
  currency_code text NOT NULL CHECK(currency_code ~ '^[A-Z]{3}$'),
  currency_minor_units smallint NOT NULL DEFAULT 2 CHECK(currency_minor_units BETWEEN 0 AND 4),
  quoted_subtotal_minor bigint NOT NULL DEFAULT 0 CHECK(quoted_subtotal_minor >= 0),
  quoted_tax_minor bigint NOT NULL DEFAULT 0 CHECK(quoted_tax_minor >= 0),
  quoted_discount_minor bigint NOT NULL DEFAULT 0 CHECK(quoted_discount_minor >= 0),
  quoted_total_minor bigint NOT NULL DEFAULT 0 CHECK(quoted_total_minor >= 0),
  early_checkin_fee_minor bigint NOT NULL DEFAULT 0 CHECK(early_checkin_fee_minor >= 0),
  late_checkout_fee_minor bigint NOT NULL DEFAULT 0 CHECK(late_checkout_fee_minor >= 0),
  quote_fingerprint text NOT NULL DEFAULT '',
  promo_code_applied text,
  cancellation_policy_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  attribution jsonb NOT NULL DEFAULT '{}'::jsonb,
  deposit_due_at timestamptz,
  idempotency_key text NOT NULL,
  checked_in_at timestamptz,
  checked_out_at timestamptz,
  cancelled_at timestamptz,
  cancellation_reason text,
  refund_eligible_minor bigint NOT NULL DEFAULT 0 CHECK(refund_eligible_minor >= 0),
  business_date_created date NOT NULL,
  notes text NOT NULL DEFAULT '',
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(property_id, organization_id) REFERENCES properties(id, organization_id) ON DELETE CASCADE,
  FOREIGN KEY(primary_guest_id, organization_id) REFERENCES guests(id, organization_id) ON DELETE RESTRICT,
  FOREIGN KEY(group_booking_id, property_id) REFERENCES group_bookings(id, property_id) ON DELETE SET NULL,
  FOREIGN KEY(parent_reservation_id, property_id) REFERENCES reservations(id, property_id) ON DELETE SET NULL,
  CHECK(check_out_date > check_in_date OR stay_type IN ('day_use','hourly')),
  UNIQUE(property_id, confirmation_code),
  UNIQUE(property_id, idempotency_key),
  UNIQUE(id, property_id)
);
CREATE INDEX reservations_property_dates_idx ON reservations(property_id, check_in_date, check_out_date, status);
CREATE INDEX reservations_guest_idx ON reservations(organization_id, primary_guest_id, created_at DESC);
CREATE INDEX reservations_deposit_due_idx ON reservations(property_id, deposit_due_at) WHERE status IN ('tentative','held') AND deposit_due_at IS NOT NULL;
CREATE TRIGGER reservations_touch BEFORE UPDATE ON reservations FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- Enforce immutable booking_source after creation (roadmap.md invariant).
CREATE FUNCTION public.prevent_booking_source_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.booking_source <> OLD.booking_source THEN
    RAISE EXCEPTION 'Reservation booking_source is immutable';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER reservations_immutable_source
  BEFORE UPDATE ON reservations
  FOR EACH ROW EXECUTE FUNCTION public.prevent_booking_source_mutation();
REVOKE EXECUTE ON FUNCTION public.prevent_booking_source_mutation() FROM PUBLIC;

CREATE TABLE reservation_rooms(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  reservation_id uuid NOT NULL,
  room_type_id uuid NOT NULL,
  rate_plan_id uuid,
  package_id uuid,
  assigned_unit_id uuid,
  hold_id uuid,
  check_in_date date NOT NULL,
  check_out_date date NOT NULL,
  adults int NOT NULL DEFAULT 2 CHECK(adults BETWEEN 1 AND 50),
  children_ages jsonb NOT NULL DEFAULT '[]'::jsonb,
  infants int NOT NULL DEFAULT 0 CHECK(infants BETWEEN 0 AND 20),
  extra_beds int NOT NULL DEFAULT 0 CHECK(extra_beds BETWEEN 0 AND 20),
  nightly_breakdown jsonb NOT NULL DEFAULT '[]'::jsonb,
  room_total_minor bigint NOT NULL DEFAULT 0 CHECK(room_total_minor >= 0),
  tax_total_minor bigint NOT NULL DEFAULT 0 CHECK(tax_total_minor >= 0),
  status text NOT NULL DEFAULT 'reserved' CHECK(status IN ('reserved','checked_in','moved','checked_out','cancelled')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(reservation_id, property_id) REFERENCES reservations(id, property_id) ON DELETE CASCADE,
  FOREIGN KEY(room_type_id, property_id) REFERENCES room_types(id, property_id) ON DELETE RESTRICT,
  FOREIGN KEY(rate_plan_id, property_id) REFERENCES rate_plans(id, property_id) ON DELETE SET NULL,
  FOREIGN KEY(package_id, property_id) REFERENCES packages(id, property_id) ON DELETE SET NULL,
  FOREIGN KEY(assigned_unit_id, property_id) REFERENCES inventory_units(id, property_id) ON DELETE SET NULL,
  FOREIGN KEY(hold_id, property_id) REFERENCES inventory_holds(id, property_id) ON DELETE SET NULL,
  CHECK(check_out_date > check_in_date),
  UNIQUE(id, property_id)
);
CREATE INDEX reservation_rooms_res_idx ON reservation_rooms(property_id, reservation_id);
CREATE INDEX reservation_rooms_unit_idx ON reservation_rooms(property_id, assigned_unit_id, check_in_date) WHERE assigned_unit_id IS NOT NULL;
CREATE TRIGGER reservation_rooms_touch BEFORE UPDATE ON reservation_rooms FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE TABLE reservation_guests(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  property_id uuid NOT NULL,
  reservation_id uuid NOT NULL,
  reservation_room_id uuid,
  guest_id uuid NOT NULL,
  is_primary boolean NOT NULL DEFAULT false,
  guest_role text NOT NULL DEFAULT 'primary' CHECK(guest_role IN ('primary','sharer','child','group_member')),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(property_id, organization_id) REFERENCES properties(id, organization_id) ON DELETE CASCADE,
  FOREIGN KEY(reservation_id, property_id) REFERENCES reservations(id, property_id) ON DELETE CASCADE,
  FOREIGN KEY(reservation_room_id, property_id) REFERENCES reservation_rooms(id, property_id) ON DELETE SET NULL,
  FOREIGN KEY(guest_id, organization_id) REFERENCES guests(id, organization_id) ON DELETE RESTRICT
);
CREATE INDEX reservation_guests_res_idx ON reservation_guests(property_id, reservation_id);

-- Strictly append-only audit log of every reservation lifecycle transition, room move, upgrade, modification, and transfer.
CREATE TABLE reservation_status_history(
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  reservation_id uuid NOT NULL,
  event_type text NOT NULL CHECK(event_type IN (
    'created','status_change','room_assign','room_move','upgrade','modify','reinstate','crs_transfer','deposit_expired'
  )),
  from_status text,
  to_status text,
  from_unit_id uuid,
  to_unit_id uuid,
  reason text NOT NULL DEFAULT '',
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  actor_id uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(reservation_id, property_id) REFERENCES reservations(id, property_id) ON DELETE CASCADE
);
CREATE INDEX reservation_status_history_res_idx ON reservation_status_history(property_id, reservation_id, id DESC);

CREATE FUNCTION public.prevent_reservation_history_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Reservation status history is append-only';
END $$;
CREATE TRIGGER reservation_status_history_append_only
  BEFORE UPDATE OR DELETE ON reservation_status_history
  FOR EACH ROW EXECUTE FUNCTION public.prevent_reservation_history_mutation();
REVOKE EXECUTE ON FUNCTION public.prevent_reservation_history_mutation() FROM PUBLIC;

CREATE TABLE waitlist_entries(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  property_id uuid NOT NULL,
  guest_id uuid NOT NULL,
  room_type_id uuid NOT NULL,
  check_in_date date NOT NULL,
  check_out_date date NOT NULL,
  rooms_requested int NOT NULL DEFAULT 1 CHECK(rooms_requested BETWEEN 1 AND 100),
  priority int NOT NULL DEFAULT 100 CHECK(priority BETWEEN 1 AND 1000),
  status text NOT NULL DEFAULT 'waiting' CHECK(status IN ('waiting','offered','converted','expired','cancelled')),
  converted_reservation_id uuid,
  notes text NOT NULL DEFAULT '',
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(property_id, organization_id) REFERENCES properties(id, organization_id) ON DELETE CASCADE,
  FOREIGN KEY(guest_id, organization_id) REFERENCES guests(id, organization_id) ON DELETE RESTRICT,
  FOREIGN KEY(room_type_id, property_id) REFERENCES room_types(id, property_id) ON DELETE CASCADE,
  FOREIGN KEY(converted_reservation_id, property_id) REFERENCES reservations(id, property_id) ON DELETE SET NULL,
  CHECK(check_out_date > check_in_date)
);
CREATE INDEX waitlist_entries_property_idx ON waitlist_entries(property_id, status, check_in_date, priority);
CREATE TRIGGER waitlist_entries_touch BEFORE UPDATE ON waitlist_entries FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE TABLE front_desk_shifts(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  business_date date NOT NULL,
  staff_user_id uuid NOT NULL REFERENCES users(id),
  shift_label text NOT NULL DEFAULT 'day' CHECK(shift_label IN ('morning','day','evening','night')),
  status text NOT NULL DEFAULT 'open' CHECK(status IN ('open','closed')),
  currency_code text NOT NULL CHECK(currency_code ~ '^[A-Z]{3}$'),
  opening_cash_minor bigint NOT NULL DEFAULT 0 CHECK(opening_cash_minor >= 0),
  expected_cash_minor bigint NOT NULL DEFAULT 0,
  actual_cash_minor bigint,
  variance_minor bigint NOT NULL DEFAULT 0,
  handover_notes text NOT NULL DEFAULT '',
  opened_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz,
  closed_by uuid REFERENCES users(id)
);
CREATE INDEX front_desk_shifts_property_idx ON front_desk_shifts(property_id, business_date DESC, status);

CREATE TABLE front_desk_incidents(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  reservation_id uuid,
  guest_id uuid,
  category text NOT NULL DEFAULT 'service',
  severity text NOT NULL DEFAULT 'medium' CHECK(severity IN ('low','medium','high','critical')),
  summary text NOT NULL,
  resolution text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'open' CHECK(status IN ('open','resolved')),
  reported_by uuid REFERENCES users(id),
  resolved_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(reservation_id, property_id) REFERENCES reservations(id, property_id) ON DELETE SET NULL
);
CREATE INDEX front_desk_incidents_property_idx ON front_desk_incidents(property_id, status, created_at DESC);
CREATE TRIGGER front_desk_incidents_touch BEFORE UPDATE ON front_desk_incidents FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE TABLE lost_and_found_items(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  unit_id uuid,
  reservation_id uuid,
  item_description text NOT NULL,
  found_location text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'stored' CHECK(status IN ('stored','claimed','disposed')),
  claimed_by_name text,
  found_at timestamptz NOT NULL DEFAULT now(),
  claimed_at timestamptz,
  recorded_by uuid REFERENCES users(id),
  FOREIGN KEY(unit_id, property_id) REFERENCES inventory_units(id, property_id) ON DELETE SET NULL,
  FOREIGN KEY(reservation_id, property_id) REFERENCES reservations(id, property_id) ON DELETE SET NULL
);
CREATE INDEX lost_and_found_property_idx ON lost_and_found_items(property_id, status, found_at DESC);

-- Strictly append-only immutable night audit & business-date day-close ledger (D-13, D-010).
CREATE TABLE night_audit_runs(
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  closed_business_date date NOT NULL,
  next_business_date date NOT NULL,
  arrivals_checked_in int NOT NULL DEFAULT 0 CHECK(arrivals_checked_in >= 0),
  departures_checked_out int NOT NULL DEFAULT 0 CHECK(departures_checked_out >= 0),
  no_shows_marked int NOT NULL DEFAULT 0 CHECK(no_shows_marked >= 0),
  in_house_count int NOT NULL DEFAULT 0 CHECK(in_house_count >= 0),
  room_revenue_minor bigint NOT NULL DEFAULT 0,
  tax_revenue_minor bigint NOT NULL DEFAULT 0,
  cashier_variance_minor bigint NOT NULL DEFAULT 0,
  currency_code text NOT NULL CHECK(currency_code ~ '^[A-Z]{3}$'),
  summary_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  closed_by uuid REFERENCES users(id),
  closed_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(property_id, closed_business_date),
  CHECK(next_business_date > closed_business_date)
);
CREATE INDEX night_audit_runs_property_idx ON night_audit_runs(property_id, closed_business_date DESC);

CREATE FUNCTION public.prevent_night_audit_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Night audit day-close ledger is append-only';
END $$;
CREATE TRIGGER night_audit_runs_append_only
  BEFORE UPDATE OR DELETE ON night_audit_runs
  FOR EACH ROW EXECUTE FUNCTION public.prevent_night_audit_mutation();
REVOKE EXECUTE ON FUNCTION public.prevent_night_audit_mutation() FROM PUBLIC;

-- Enable tenant RLS on all S2-2 tables.
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY[
    'group_bookings','reservations','reservation_rooms','reservation_guests',
    'waitlist_entries','front_desk_shifts','front_desk_incidents','lost_and_found_items'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_read ON public.%I FOR SELECT USING(stay_private.is_platform_admin() OR stay_private.has_property_access(property_id))', t);
    EXECUTE format('CREATE POLICY tenant_write ON public.%I FOR ALL USING(stay_private.is_platform_admin() OR stay_private.has_property_access(property_id)) WITH CHECK(stay_private.is_platform_admin() OR stay_private.has_property_access(property_id))', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['reservation_status_history','night_audit_runs'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_read ON public.%I FOR SELECT USING(stay_private.is_platform_admin() OR stay_private.has_property_access(property_id))', t);
    EXECUTE format('CREATE POLICY tenant_append ON public.%I FOR INSERT WITH CHECK(stay_private.is_platform_admin() OR stay_private.has_property_access(property_id))', t);
  END LOOP;
END $$;

-- Revoke PUBLIC and Supabase Data API role privileges on all S2-2 tables, sequences, and trigger functions.
DO $$ DECLARE t text; r text; BEGIN
  FOREACH t IN ARRAY ARRAY[
    'group_bookings','reservations','reservation_rooms','reservation_guests',
    'reservation_status_history','waitlist_entries','front_desk_shifts',
    'front_desk_incidents','lost_and_found_items','night_audit_runs'
  ] LOOP
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC', t);
    FOR r IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role') LOOP
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM %I', t, r);
    END LOOP;
  END LOOP;
  REVOKE ALL ON SEQUENCE public.reservation_status_history_id_seq, public.night_audit_runs_id_seq FROM PUBLIC;
  FOR r IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role') LOOP
    EXECUTE format('REVOKE ALL ON SEQUENCE public.reservation_status_history_id_seq FROM %I', r);
    EXECUTE format('REVOKE ALL ON SEQUENCE public.night_audit_runs_id_seq FROM %I', r);
    EXECUTE format('REVOKE ALL ON FUNCTION public.prevent_booking_source_mutation(),public.prevent_reservation_history_mutation(),public.prevent_night_audit_mutation() FROM %I', r);
  END LOOP;
END $$;
