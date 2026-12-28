-- Stage S3 Slice 1: Housekeeping Operations, Room State Audit, Maintenance Assets & Downtime Sellability Propagation,
-- Linen/Laundry & Minibar Stock Ledger, Scoped QR Guest Services, Staff Task Chat & Mobile Offline Idempotency (H-01..H-07).

-- Additively widen inventory_units.housekeeping_status to support out_of_service (H-02).
ALTER TABLE inventory_units DROP CONSTRAINT IF EXISTS inventory_units_housekeeping_status_check;
ALTER TABLE inventory_units ADD CONSTRAINT inventory_units_housekeeping_status_check
  CHECK(housekeeping_status IN ('clean','dirty','inspected','out_of_service'));

CREATE TABLE housekeeping_tasks(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  unit_id uuid NOT NULL,
  reservation_id uuid,
  business_date date NOT NULL,
  task_type text NOT NULL CHECK(task_type IN ('stayover','checkout_clean','deep_clean','turndown','inspection','oos_prep')),
  shift_label text NOT NULL DEFAULT 'morning' CHECK(shift_label IN ('morning','afternoon','evening','night')),
  priority text NOT NULL DEFAULT 'normal' CHECK(priority IN ('low','normal','high','urgent')),
  status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','in_progress','completed','inspected','rejected','cancelled')),
  assigned_to uuid REFERENCES users(id),
  inspected_by uuid REFERENCES users(id),
  checklist jsonb NOT NULL DEFAULT '[]'::jsonb,
  photo_evidence jsonb NOT NULL DEFAULT '[]'::jsonb,
  notes text NOT NULL DEFAULT '',
  client_operation_id text,
  started_at timestamptz,
  completed_at timestamptz,
  inspected_at timestamptz,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(unit_id, property_id) REFERENCES inventory_units(id, property_id) ON DELETE CASCADE,
  FOREIGN KEY(reservation_id, property_id) REFERENCES reservations(id, property_id) ON DELETE SET NULL,
  UNIQUE(id, property_id),
  UNIQUE(property_id, client_operation_id)
);
CREATE INDEX housekeeping_tasks_board_idx ON housekeeping_tasks(property_id, business_date, status, priority);
CREATE INDEX housekeeping_tasks_unit_idx ON housekeeping_tasks(property_id, unit_id, created_at DESC);
CREATE TRIGGER housekeeping_tasks_touch BEFORE UPDATE ON housekeeping_tasks FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- Append-only audit trail of every room housekeeping state transition (H-02).
CREATE TABLE housekeeping_state_history(
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  unit_id uuid NOT NULL,
  task_id uuid,
  from_status text NOT NULL CHECK(from_status IN ('clean','dirty','inspected','out_of_service')),
  to_status text NOT NULL CHECK(to_status IN ('clean','dirty','inspected','out_of_service')),
  reason text NOT NULL DEFAULT '',
  actor_id uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(unit_id, property_id) REFERENCES inventory_units(id, property_id) ON DELETE CASCADE,
  FOREIGN KEY(task_id, property_id) REFERENCES housekeeping_tasks(id, property_id) ON DELETE SET NULL
);
CREATE INDEX housekeeping_state_history_unit_idx ON housekeeping_state_history(property_id, unit_id, id DESC);

CREATE FUNCTION public.prevent_hk_history_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Housekeeping state history is append-only';
END $$;
CREATE TRIGGER housekeeping_state_history_append_only
  BEFORE UPDATE OR DELETE ON housekeeping_state_history
  FOR EACH ROW EXECUTE FUNCTION public.prevent_hk_history_mutation();
REVOKE EXECUTE ON FUNCTION public.prevent_hk_history_mutation() FROM PUBLIC;

-- Property maintenance asset register & preventive schedule metadata (H-04).
CREATE TABLE maintenance_assets(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  unit_id uuid,
  asset_code text NOT NULL CHECK(asset_code = upper(trim(asset_code)) AND length(asset_code) BETWEEN 2 AND 40),
  name text NOT NULL,
  category text NOT NULL CHECK(category IN ('hvac','plumbing','electrical','furniture','appliance','elevator','pool','safety','it','other')),
  serial_number text NOT NULL DEFAULT '',
  location_label text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'operational' CHECK(status IN ('operational','degraded','down','retired')),
  warranty_expires_on date,
  preventive_interval_days int CHECK(preventive_interval_days IS NULL OR preventive_interval_days BETWEEN 1 AND 3650),
  last_serviced_on date,
  next_service_due_on date,
  notes text NOT NULL DEFAULT '',
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(unit_id, property_id) REFERENCES inventory_units(id, property_id) ON DELETE SET NULL,
  UNIQUE(property_id, asset_code),
  UNIQUE(id, property_id)
);
CREATE INDEX maintenance_assets_property_idx ON maintenance_assets(property_id, status, next_service_due_on);
CREATE TRIGGER maintenance_assets_touch BEFORE UPDATE ON maintenance_assets FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- Maintenance tickets, preventive runs, SLA/escalation, and S1B sellability block linkage (H-04, H-07).
CREATE TABLE maintenance_tickets(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  asset_id uuid,
  unit_id uuid,
  inventory_block_id uuid,
  ticket_number text NOT NULL CHECK(ticket_number = upper(trim(ticket_number)) AND length(ticket_number) BETWEEN 3 AND 40),
  ticket_type text NOT NULL DEFAULT 'reactive' CHECK(ticket_type IN ('reactive','preventive','inspection','safety')),
  priority text NOT NULL DEFAULT 'normal' CHECK(priority IN ('low','normal','high','critical')),
  status text NOT NULL DEFAULT 'open' CHECK(status IN ('open','assigned','in_progress','waiting_parts','resolved','closed','cancelled')),
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  assigned_to uuid REFERENCES users(id),
  blocks_sellability boolean NOT NULL DEFAULT false,
  downtime_start_date date,
  downtime_end_date date,
  sla_due_at timestamptz NOT NULL,
  escalated_at timestamptz,
  escalation_level int NOT NULL DEFAULT 0 CHECK(escalation_level BETWEEN 0 AND 5),
  photo_evidence jsonb NOT NULL DEFAULT '[]'::jsonb,
  client_operation_id text,
  resolved_at timestamptz,
  closed_at timestamptz,
  resolution_notes text NOT NULL DEFAULT '',
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(asset_id, property_id) REFERENCES maintenance_assets(id, property_id) ON DELETE SET NULL,
  FOREIGN KEY(unit_id, property_id) REFERENCES inventory_units(id, property_id) ON DELETE SET NULL,
  FOREIGN KEY(inventory_block_id, property_id) REFERENCES inventory_blocks(id, property_id) ON DELETE SET NULL,
  CHECK(downtime_end_date IS NULL OR downtime_start_date IS NULL OR downtime_end_date >= downtime_start_date),
  UNIQUE(property_id, ticket_number),
  UNIQUE(id, property_id),
  UNIQUE(property_id, client_operation_id)
);
CREATE INDEX maintenance_tickets_property_idx ON maintenance_tickets(property_id, status, priority, sla_due_at);
CREATE TRIGGER maintenance_tickets_touch BEFORE UPDATE ON maintenance_tickets FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- Linen, laundry, minibar & amenity inventory catalog (H-05).
CREATE TABLE linen_minibar_items(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  sku text NOT NULL CHECK(sku = upper(trim(sku)) AND length(sku) BETWEEN 2 AND 40),
  name text NOT NULL,
  item_kind text NOT NULL CHECK(item_kind IN ('linen','laundry','minibar','amenity')),
  unit_of_measure text NOT NULL DEFAULT 'piece',
  par_level int NOT NULL DEFAULT 0 CHECK(par_level >= 0),
  on_hand_qty int NOT NULL DEFAULT 0 CHECK(on_hand_qty >= 0),
  in_laundry_qty int NOT NULL DEFAULT 0 CHECK(in_laundry_qty >= 0),
  unit_price_minor bigint NOT NULL DEFAULT 0 CHECK(unit_price_minor >= 0),
  currency_code text NOT NULL CHECK(currency_code ~ '^[A-Z]{3}$'),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(property_id, sku),
  UNIQUE(id, property_id)
);
CREATE INDEX linen_minibar_items_property_idx ON linen_minibar_items(property_id, item_kind, is_active);
CREATE TRIGGER linen_minibar_items_touch BEFORE UPDATE ON linen_minibar_items FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- Append-only ledger of linen/laundry/minibar movements & optional folio posting link (H-05).
CREATE TABLE linen_minibar_movements(
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  item_id uuid NOT NULL,
  unit_id uuid,
  reservation_id uuid,
  movement_type text NOT NULL CHECK(movement_type IN ('restock','issue','minibar_consume','laundry_send','laundry_return','damage_writeoff','adjustment')),
  quantity_delta int NOT NULL,
  laundry_delta int NOT NULL DEFAULT 0,
  folio_line_item_id bigint,
  notes text NOT NULL DEFAULT '',
  idempotency_key text NOT NULL,
  actor_id uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(item_id, property_id) REFERENCES linen_minibar_items(id, property_id) ON DELETE CASCADE,
  FOREIGN KEY(unit_id, property_id) REFERENCES inventory_units(id, property_id) ON DELETE SET NULL,
  FOREIGN KEY(reservation_id, property_id) REFERENCES reservations(id, property_id) ON DELETE SET NULL,
  CHECK(quantity_delta <> 0 OR laundry_delta <> 0),
  UNIQUE(property_id, idempotency_key)
);
CREATE INDEX linen_minibar_movements_item_idx ON linen_minibar_movements(property_id, item_id, id DESC);

CREATE FUNCTION public.prevent_linen_movement_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Linen and minibar movement ledger is append-only';
END $$;
CREATE TRIGGER linen_minibar_movements_append_only
  BEFORE UPDATE OR DELETE ON linen_minibar_movements
  FOR EACH ROW EXECUTE FUNCTION public.prevent_linen_movement_mutation();
REVOKE EXECUTE ON FUNCTION public.prevent_linen_movement_mutation() FROM PUBLIC;

-- Cryptographically hashed, room-and-stay-scoped QR guest service tokens (H-03, qr-guest-services #24).
CREATE TABLE guest_service_tokens(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  reservation_id uuid NOT NULL,
  unit_id uuid NOT NULL,
  token_hash text NOT NULL UNIQUE CHECK(length(token_hash) = 64),
  status text NOT NULL DEFAULT 'active' CHECK(status IN ('active','revoked','expired')),
  expires_at timestamptz NOT NULL,
  last_used_at timestamptz,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(reservation_id, property_id) REFERENCES reservations(id, property_id) ON DELETE CASCADE,
  FOREIGN KEY(unit_id, property_id) REFERENCES inventory_units(id, property_id) ON DELETE CASCADE
);
CREATE INDEX guest_service_tokens_res_idx ON guest_service_tokens(property_id, reservation_id, status);

-- Guest service requests with SLA, priority, escalation, internal staff comments, and guest-visible updates (H-03, H-07).
CREATE TABLE guest_service_requests(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  reservation_id uuid,
  unit_id uuid,
  guest_id uuid,
  request_source text NOT NULL DEFAULT 'staff' CHECK(request_source IN ('qr_guest','front_desk','phone','staff')),
  category text NOT NULL CHECK(category IN ('housekeeping','maintenance','amenities','room_service','concierge','laundry','wake_up','other')),
  priority text NOT NULL DEFAULT 'normal' CHECK(priority IN ('low','normal','high','urgent')),
  status text NOT NULL DEFAULT 'open' CHECK(status IN ('open','acknowledged','in_progress','completed','cancelled')),
  title text NOT NULL,
  details text NOT NULL DEFAULT '',
  assigned_to uuid REFERENCES users(id),
  sla_due_at timestamptz NOT NULL,
  escalated_at timestamptz,
  escalation_level int NOT NULL DEFAULT 0 CHECK(escalation_level BETWEEN 0 AND 5),
  internal_comments jsonb NOT NULL DEFAULT '[]'::jsonb,
  guest_messages jsonb NOT NULL DEFAULT '[]'::jsonb,
  photo_evidence jsonb NOT NULL DEFAULT '[]'::jsonb,
  client_operation_id text,
  resolved_at timestamptz,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(reservation_id, property_id) REFERENCES reservations(id, property_id) ON DELETE SET NULL,
  FOREIGN KEY(unit_id, property_id) REFERENCES inventory_units(id, property_id) ON DELETE SET NULL,
  UNIQUE(id, property_id),
  UNIQUE(property_id, client_operation_id)
);
CREATE INDEX guest_service_requests_property_idx ON guest_service_requests(property_id, status, priority, sla_due_at);
CREATE INDEX guest_service_requests_room_idx ON guest_service_requests(property_id, reservation_id, unit_id);
CREATE TRIGGER guest_service_requests_touch BEFORE UPDATE ON guest_service_requests FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- Append-only staff task chat & shift handover log across operational entities (H-06).
CREATE TABLE staff_task_comments(
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  entity_type text NOT NULL CHECK(entity_type IN ('housekeeping_task','maintenance_ticket','guest_request','incident','lost_and_found','shift_handover')),
  entity_id uuid NOT NULL,
  is_internal boolean NOT NULL DEFAULT true,
  body text NOT NULL CHECK(length(trim(body)) BETWEEN 1 AND 2000),
  attachments jsonb NOT NULL DEFAULT '[]'::jsonb,
  author_id uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX staff_task_comments_entity_idx ON staff_task_comments(property_id, entity_type, entity_id, id ASC);

CREATE FUNCTION public.prevent_staff_comment_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Staff task comments and handover messages are append-only';
END $$;
CREATE TRIGGER staff_task_comments_append_only
  BEFORE UPDATE OR DELETE ON staff_task_comments
  FOR EACH ROW EXECUTE FUNCTION public.prevent_staff_comment_mutation();
REVOKE EXECUTE ON FUNCTION public.prevent_staff_comment_mutation() FROM PUBLIC;

-- Scoped SECURITY DEFINER helpers for QR guest portal verification & request submission.
-- Enforces active in-house stay + exact room match and never exposes internal_comments or cross-room data.
CREATE FUNCTION stay_private.verify_guest_service_token(p_token_hash text)
RETURNS TABLE(
  token_id uuid,
  property_id uuid,
  property_name text,
  reservation_id uuid,
  confirmation_code text,
  unit_id uuid,
  unit_label text,
  guest_id uuid,
  guest_first_name text,
  check_out_date date
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN QUERY
  SELECT
    t.id,
    t.property_id,
    p.name,
    t.reservation_id,
    r.confirmation_code,
    t.unit_id,
    u.unit_code,
    r.primary_guest_id,
    g.first_name,
    r.check_out_date
  FROM public.guest_service_tokens t
  JOIN public.properties p ON p.id = t.property_id
  JOIN public.reservations r ON r.id = t.reservation_id AND r.property_id = t.property_id
  JOIN public.reservation_rooms rr ON rr.reservation_id = r.id AND rr.property_id = t.property_id AND rr.assigned_unit_id = t.unit_id
  JOIN public.inventory_units u ON u.id = t.unit_id AND u.property_id = t.property_id
  JOIN public.guests g ON g.id = r.primary_guest_id
  WHERE t.token_hash = p_token_hash
    AND t.status = 'active'
    AND t.expires_at > now()
    AND r.status = 'in_house'
    AND rr.status = 'checked_in'
  LIMIT 1;
END $$;

CREATE FUNCTION stay_private.list_guest_portal_requests(p_token_hash text)
RETURNS TABLE(
  id uuid,
  category text,
  priority text,
  status text,
  title text,
  details text,
  guest_messages jsonb,
  sla_due_at timestamptz,
  created_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ctx record;
BEGIN
  SELECT * INTO v_ctx FROM stay_private.verify_guest_service_token(p_token_hash) LIMIT 1;
  IF v_ctx IS NULL THEN
    RETURN;
  END IF;
  UPDATE public.guest_service_tokens SET last_used_at = now() WHERE public.guest_service_tokens.id = v_ctx.token_id;
  RETURN QUERY
  SELECT
    gsr.id,
    gsr.category,
    gsr.priority,
    gsr.status,
    gsr.title,
    gsr.details,
    gsr.guest_messages,
    gsr.sla_due_at,
    gsr.created_at
  FROM public.guest_service_requests gsr
  WHERE gsr.property_id = v_ctx.property_id
    AND gsr.reservation_id = v_ctx.reservation_id
    AND gsr.unit_id = v_ctx.unit_id
  ORDER BY gsr.created_at DESC
  LIMIT 50;
END $$;

CREATE FUNCTION stay_private.submit_guest_portal_request(
  p_token_hash text,
  p_category text,
  p_priority text,
  p_title text,
  p_details text,
  p_client_operation_id text
)
RETURNS TABLE(
  id uuid,
  category text,
  priority text,
  status text,
  title text,
  details text,
  sla_due_at timestamptz,
  created_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ctx record;
  v_sla_minutes int;
  v_existing uuid;
BEGIN
  SELECT * INTO v_ctx FROM stay_private.verify_guest_service_token(p_token_hash) LIMIT 1;
  IF v_ctx IS NULL THEN
    RAISE EXCEPTION 'Invalid or expired guest service token';
  END IF;
  UPDATE public.guest_service_tokens SET last_used_at = now() WHERE public.guest_service_tokens.id = v_ctx.token_id;
  IF p_client_operation_id IS NOT NULL AND length(trim(p_client_operation_id)) > 0 THEN
    SELECT gsr.id INTO v_existing
    FROM public.guest_service_requests gsr
    WHERE gsr.property_id = v_ctx.property_id AND gsr.client_operation_id = p_client_operation_id;
    IF v_existing IS NOT NULL THEN
      RETURN QUERY
      SELECT gsr.id, gsr.category, gsr.priority, gsr.status, gsr.title, gsr.details, gsr.sla_due_at, gsr.created_at
      FROM public.guest_service_requests gsr
      WHERE gsr.id = v_existing;
      RETURN;
    END IF;
  END IF;
  v_sla_minutes := CASE p_priority
    WHEN 'urgent' THEN 15
    WHEN 'high' THEN 30
    WHEN 'normal' THEN 60
    ELSE 120
  END;
  RETURN QUERY
  INSERT INTO public.guest_service_requests(
    property_id, reservation_id, unit_id, guest_id, request_source,
    category, priority, status, title, details, sla_due_at, client_operation_id
  )
  VALUES (
    v_ctx.property_id, v_ctx.reservation_id, v_ctx.unit_id, v_ctx.guest_id, 'qr_guest',
    p_category, p_priority, 'open', trim(p_title), coalesce(trim(p_details), ''),
    now() + make_interval(mins => v_sla_minutes),
    nullif(trim(coalesce(p_client_operation_id, '')), '')
  )
  RETURNING
    public.guest_service_requests.id,
    public.guest_service_requests.category,
    public.guest_service_requests.priority,
    public.guest_service_requests.status,
    public.guest_service_requests.title,
    public.guest_service_requests.details,
    public.guest_service_requests.sla_due_at,
    public.guest_service_requests.created_at;
END $$;

REVOKE ALL ON FUNCTION
  stay_private.verify_guest_service_token(text),
  stay_private.list_guest_portal_requests(text),
  stay_private.submit_guest_portal_request(text,text,text,text,text,text)
FROM PUBLIC;

-- Enable strict tenant RLS on all 9 S3-1 tables.
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['housekeeping_tasks','maintenance_assets','maintenance_tickets','linen_minibar_items','guest_service_tokens','guest_service_requests'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_read ON public.%I FOR SELECT USING(stay_private.is_platform_admin() OR stay_private.has_property_access(property_id))', t);
    EXECUTE format('CREATE POLICY tenant_write ON public.%I FOR ALL USING(stay_private.is_platform_admin() OR stay_private.has_property_access(property_id)) WITH CHECK(stay_private.is_platform_admin() OR stay_private.has_property_access(property_id))', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['housekeeping_state_history','linen_minibar_movements','staff_task_comments'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_read ON public.%I FOR SELECT USING(stay_private.is_platform_admin() OR stay_private.has_property_access(property_id))', t);
    EXECUTE format('CREATE POLICY tenant_append ON public.%I FOR INSERT WITH CHECK(stay_private.is_platform_admin() OR stay_private.has_property_access(property_id))', t);
  END LOOP;
END $$;

-- Revoke PUBLIC and Supabase Data API role privileges on all S3-1 tables, sequences, and functions.
DO $$ DECLARE t text; r text; BEGIN
  FOREACH t IN ARRAY ARRAY['housekeeping_tasks','housekeeping_state_history','maintenance_assets','maintenance_tickets','linen_minibar_items','linen_minibar_movements','guest_service_tokens','guest_service_requests','staff_task_comments'] LOOP
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC', t);
    FOR r IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role') LOOP
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM %I', t, r);
    END LOOP;
  END LOOP;
  REVOKE ALL ON SEQUENCE
    public.housekeeping_state_history_id_seq,
    public.linen_minibar_movements_id_seq,
    public.staff_task_comments_id_seq
  FROM PUBLIC;
  FOR r IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role') LOOP
    EXECUTE format('REVOKE ALL ON SEQUENCE public.housekeeping_state_history_id_seq FROM %I', r);
    EXECUTE format('REVOKE ALL ON SEQUENCE public.linen_minibar_movements_id_seq FROM %I', r);
    EXECUTE format('REVOKE ALL ON SEQUENCE public.staff_task_comments_id_seq FROM %I', r);
    EXECUTE format('REVOKE ALL ON FUNCTION public.prevent_hk_history_mutation(),public.prevent_linen_movement_mutation(),public.prevent_staff_comment_mutation() FROM %I', r);
    EXECUTE format('REVOKE ALL ON FUNCTION stay_private.verify_guest_service_token(text),stay_private.list_guest_portal_requests(text),stay_private.submit_guest_portal_request(text,text,text,text,text,text) FROM %I', r);
  END LOOP;
END $$;
