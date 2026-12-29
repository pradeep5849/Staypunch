-- Stage S6 Slice S6-1: Restaurant F&B POS, Tables, Menu Taxes, Kitchen Order Tickets (KOT),
-- Room-Charge Folio Posting & Reversal, QR In-Room Ordering, Meal Plan Entitlements & Retail POS Stock (I-01..I-04, I-09).
-- Strictly forward-only, tenant RLS-enforced, zero Data API privileges, and 2 new append-only ledgers (21 -> 23).

-- 1. POS Outlets (restaurant, bar, in-room dining, cafe, retail shop, spa retail)
CREATE TABLE pos_outlets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  outlet_code text NOT NULL CHECK(outlet_code ~ '^[A-Z0-9_-]{2,40}$'),
  name text NOT NULL CHECK(length(trim(name)) BETWEEN 2 AND 120),
  outlet_kind text NOT NULL CHECK(outlet_kind IN ('restaurant','bar','in_room_dining','cafe','retail_shop','spa_retail')),
  currency_code text NOT NULL CHECK(currency_code ~ '^[A-Z]{3}$'),
  tax_inclusive boolean NOT NULL DEFAULT false,
  default_tax_bps int NOT NULL DEFAULT 0 CHECK(default_tax_bps BETWEEN 0 AND 5000),
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(property_id, outlet_code)
);
CREATE INDEX pos_outlets_prop_idx ON pos_outlets(property_id, outlet_kind);
CREATE TRIGGER pos_outlets_touch BEFORE UPDATE ON pos_outlets FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- 2. POS Dining Tables & Zones
CREATE TABLE pos_tables (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  outlet_id uuid NOT NULL REFERENCES pos_outlets(id) ON DELETE CASCADE,
  table_code text NOT NULL CHECK(length(trim(table_code)) BETWEEN 1 AND 32),
  zone text NOT NULL DEFAULT 'Main Dining',
  seat_capacity int NOT NULL DEFAULT 4 CHECK(seat_capacity BETWEEN 1 AND 100),
  status text NOT NULL DEFAULT 'available' CHECK(status IN ('available','occupied','reserved','out_of_service')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(property_id, outlet_id, table_code)
);
CREATE INDEX pos_tables_outlet_idx ON pos_tables(property_id, outlet_id);
CREATE TRIGGER pos_tables_touch BEFORE UPDATE ON pos_tables FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- 3. POS Menu Items & Retail SKUs
CREATE TABLE pos_menu_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  outlet_id uuid NOT NULL REFERENCES pos_outlets(id) ON DELETE CASCADE,
  sku text NOT NULL CHECK(sku ~ '^[A-Z0-9_-]{2,48}$'),
  name text NOT NULL CHECK(length(trim(name)) BETWEEN 2 AND 160),
  category text NOT NULL DEFAULT 'Mains',
  station text NOT NULL DEFAULT 'kitchen' CHECK(station IN ('kitchen','bar','bakery','pantry','retail')),
  currency_code text NOT NULL CHECK(currency_code ~ '^[A-Z]{3}$'),
  price_minor bigint NOT NULL CHECK(price_minor > 0),
  tax_bps int NOT NULL DEFAULT 0 CHECK(tax_bps BETWEEN 0 AND 5000),
  dietary_tags jsonb NOT NULL DEFAULT '[]'::jsonb,
  is_retail_tracked boolean NOT NULL DEFAULT false,
  stock_on_hand int NOT NULL DEFAULT 0 CHECK(stock_on_hand >= 0),
  reorder_level int NOT NULL DEFAULT 0 CHECK(reorder_level >= 0),
  is_available boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(property_id, outlet_id, sku)
);
CREATE INDEX pos_menu_items_outlet_idx ON pos_menu_items(property_id, outlet_id, category);
CREATE TRIGGER pos_menu_items_touch BEFORE UPDATE ON pos_menu_items FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- 4. Buffet, Meal Plan & Package Entitlements (I-04)
CREATE TABLE meal_plan_entitlements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  reservation_id uuid NOT NULL REFERENCES reservations(id) ON DELETE CASCADE,
  plan_code text NOT NULL CHECK(plan_code IN ('EP','CP','MAP','AP','AI','BUFFET_PASS')),
  included_meals jsonb NOT NULL DEFAULT '["breakfast"]'::jsonb,
  total_allowance int NOT NULL CHECK(total_allowance >= 0),
  consumed_count int NOT NULL DEFAULT 0 CHECK(consumed_count >= 0 AND consumed_count <= total_allowance),
  valid_from date NOT NULL,
  valid_to date NOT NULL,
  status text NOT NULL DEFAULT 'active' CHECK(status IN ('active','exhausted','expired')),
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK(valid_to >= valid_from)
);
CREATE INDEX meal_plan_entitlements_prop_idx ON meal_plan_entitlements(property_id, reservation_id);
CREATE TRIGGER meal_plan_entitlements_touch BEFORE UPDATE ON meal_plan_entitlements FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- 5. POS Orders (Dine-in, QR In-Room Dining, Takeaway, Retail, Buffet Entitlement)
CREATE TABLE pos_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  outlet_id uuid NOT NULL REFERENCES pos_outlets(id) ON DELETE RESTRICT,
  order_number text NOT NULL CHECK(length(trim(order_number)) BETWEEN 3 AND 64),
  order_kind text NOT NULL CHECK(order_kind IN ('dine_in','room_service_qr','takeaway','retail','buffet_entitlement')),
  table_id uuid REFERENCES pos_tables(id) ON DELETE SET NULL,
  reservation_id uuid REFERENCES reservations(id) ON DELETE SET NULL,
  guest_id uuid REFERENCES guests(id) ON DELETE SET NULL,
  room_number text NOT NULL DEFAULT '',
  qr_verified boolean NOT NULL DEFAULT false,
  meal_plan_entitlement_id uuid REFERENCES meal_plan_entitlements(id) ON DELETE SET NULL,
  currency_code text NOT NULL CHECK(currency_code ~ '^[A-Z]{3}$'),
  subtotal_minor bigint NOT NULL DEFAULT 0 CHECK(subtotal_minor >= 0),
  tax_minor bigint NOT NULL DEFAULT 0 CHECK(tax_minor >= 0),
  discount_minor bigint NOT NULL DEFAULT 0 CHECK(discount_minor >= 0),
  total_minor bigint NOT NULL DEFAULT 0 CHECK(total_minor >= 0),
  order_status text NOT NULL DEFAULT 'open' CHECK(order_status IN ('open','in_kitchen','served','settled','voided')),
  settlement_method text NOT NULL DEFAULT 'unsettled' CHECK(settlement_method IN ('unsettled','room_charge','meal_plan','cash_sandbox','card_sandbox')),
  folio_id uuid REFERENCES folios(id) ON DELETE SET NULL,
  folio_line_item_id bigint REFERENCES folio_line_items(id) ON DELETE SET NULL,
  reversal_line_item_id bigint REFERENCES folio_line_items(id) ON DELETE SET NULL,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(property_id, order_number)
);
CREATE INDEX pos_orders_prop_idx ON pos_orders(property_id, outlet_id, created_at DESC);
CREATE TRIGGER pos_orders_touch BEFORE UPDATE ON pos_orders FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- 6. POS Order Items
CREATE TABLE pos_order_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  order_id uuid NOT NULL REFERENCES pos_orders(id) ON DELETE CASCADE,
  menu_item_id uuid NOT NULL REFERENCES pos_menu_items(id) ON DELETE RESTRICT,
  item_name text NOT NULL,
  station text NOT NULL CHECK(station IN ('kitchen','bar','bakery','pantry','retail')),
  quantity int NOT NULL CHECK(quantity > 0),
  unit_price_minor bigint NOT NULL CHECK(unit_price_minor > 0),
  tax_bps int NOT NULL DEFAULT 0 CHECK(tax_bps BETWEEN 0 AND 5000),
  tax_minor bigint NOT NULL DEFAULT 0 CHECK(tax_minor >= 0),
  line_total_minor bigint NOT NULL CHECK(line_total_minor >= 0),
  modifiers text NOT NULL DEFAULT '',
  item_status text NOT NULL DEFAULT 'fired' CHECK(item_status IN ('pending','fired','ready','served','voided')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX pos_order_items_order_idx ON pos_order_items(property_id, order_id);

-- 7. Kitchen Order Tickets (KOT)
CREATE TABLE kitchen_order_tickets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  outlet_id uuid NOT NULL REFERENCES pos_outlets(id) ON DELETE CASCADE,
  order_id uuid NOT NULL REFERENCES pos_orders(id) ON DELETE CASCADE,
  ticket_number text NOT NULL CHECK(length(trim(ticket_number)) BETWEEN 3 AND 64),
  station text NOT NULL CHECK(station IN ('kitchen','bar','bakery','pantry','retail')),
  kot_status text NOT NULL DEFAULT 'queued' CHECK(kot_status IN ('queued','preparing','ready','served','cancelled')),
  items_snapshot jsonb NOT NULL DEFAULT '[]'::jsonb,
  fired_by uuid REFERENCES users(id),
  fired_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(property_id, ticket_number)
);
CREATE INDEX kitchen_order_tickets_prop_idx ON kitchen_order_tickets(property_id, station, kot_status, fired_at DESC);
CREATE TRIGGER kitchen_order_tickets_touch BEFORE UPDATE ON kitchen_order_tickets FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- 8. Retail & F&B Stock Movements — APPEND-ONLY IMMUTABLE LEDGER (Ledger #22)
CREATE TABLE pos_stock_movements (
  id bigserial PRIMARY KEY,
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  outlet_id uuid NOT NULL REFERENCES pos_outlets(id) ON DELETE CASCADE,
  menu_item_id uuid NOT NULL REFERENCES pos_menu_items(id) ON DELETE CASCADE,
  order_id uuid REFERENCES pos_orders(id) ON DELETE SET NULL,
  movement_kind text NOT NULL CHECK(movement_kind IN ('receive','sale_deduction','waste','return_restock','audit_adjust')),
  quantity_delta int NOT NULL CHECK(quantity_delta <> 0),
  balance_after int NOT NULL CHECK(balance_after >= 0),
  notes text NOT NULL DEFAULT '',
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX pos_stock_movements_prop_idx ON pos_stock_movements(property_id, menu_item_id, id DESC);

CREATE OR REPLACE FUNCTION public.prevent_pos_stock_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'pos_stock_movements is an append-only immutable ledger';
END;
$$;
CREATE TRIGGER pos_stock_movements_immutable
  BEFORE UPDATE OR DELETE ON public.pos_stock_movements
  FOR EACH ROW EXECUTE FUNCTION public.prevent_pos_stock_mutation();

-- 9. POS & Kitchen Audit Events — APPEND-ONLY IMMUTABLE LEDGER (Ledger #23)
CREATE TABLE pos_audit_events (
  id bigserial PRIMARY KEY,
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  order_id uuid REFERENCES pos_orders(id) ON DELETE SET NULL,
  event_kind text NOT NULL CHECK(event_kind IN ('order_created','kot_fired','kot_status_changed','discount_applied','order_voided','folio_posted','folio_reversed','meal_plan_redeemed','qr_order_verified')),
  amount_minor bigint NOT NULL DEFAULT 0,
  currency_code text NOT NULL CHECK(currency_code ~ '^[A-Z]{3}$'),
  reason text NOT NULL DEFAULT '',
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX pos_audit_events_prop_idx ON pos_audit_events(property_id, id DESC);

CREATE OR REPLACE FUNCTION public.prevent_pos_audit_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'pos_audit_events is an append-only immutable ledger';
END;
$$;
CREATE TRIGGER pos_audit_events_immutable
  BEFORE UPDATE OR DELETE ON public.pos_audit_events
  FOR EACH ROW EXECUTE FUNCTION public.prevent_pos_audit_mutation();

-- Strict RLS & Data API lockdown across all 9 new S6-1 tables.
DO $$
DECLARE
  t text;
  r text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'pos_outlets',
    'pos_tables',
    'pos_menu_items',
    'meal_plan_entitlements',
    'pos_orders',
    'pos_order_items',
    'kitchen_order_tickets',
    'pos_stock_movements',
    'pos_audit_events'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_read ON public.%I FOR SELECT USING(stay_private.is_platform_admin() OR stay_private.has_property_access(property_id))', t);
    EXECUTE format('CREATE POLICY tenant_write ON public.%I FOR ALL USING(stay_private.is_platform_admin() OR stay_private.has_property_access(property_id)) WITH CHECK(stay_private.is_platform_admin() OR stay_private.has_property_access(property_id))', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC', t);
    FOR r IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role') LOOP
      EXECUTE format('REVOKE ALL ON public.%I FROM %I', t, r);
    END LOOP;
  END LOOP;

  REVOKE ALL ON SEQUENCE public.pos_stock_movements_id_seq, public.pos_audit_events_id_seq FROM PUBLIC;
  REVOKE ALL ON FUNCTION public.prevent_pos_stock_mutation(), public.prevent_pos_audit_mutation() FROM PUBLIC;
  FOR r IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role') LOOP
    EXECUTE format('REVOKE ALL ON SEQUENCE public.pos_stock_movements_id_seq, public.pos_audit_events_id_seq FROM %I', r);
    EXECUTE format('REVOKE ALL ON FUNCTION public.prevent_pos_stock_mutation(), public.prevent_pos_audit_mutation() FROM %I', r);
  END LOOP;
END $$;
