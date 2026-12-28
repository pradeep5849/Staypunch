-- Stage S4 Slice S4-1: Provider-Independent OTA Connectivity & Channel Manager Schema (D-013).
-- Preserves legacy ota_providers (enabled=false) and all 39 Coming Soon modules (0 released).
-- Enforces single active route per (property_id, channel_id), live_production_enabled=false lock,
-- strict tenant RLS, and append-only immutability on webhooks and reconciliation runs.

-- 1. Canonical distribution channels (OTAs, GDS, wholesalers, future direct TravelPunch360 slot).
CREATE TABLE ota_channels(
  id text PRIMARY KEY CHECK(id ~ '^[a-z0-9-]{2,48}$'),
  name text NOT NULL,
  channel_kind text NOT NULL CHECK(channel_kind IN ('ota','gds','wholesaler','bedbank','metasearch','direct_marketplace')),
  is_active boolean NOT NULL DEFAULT true,
  supports_content_sync boolean NOT NULL DEFAULT false,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER ota_channels_touch BEFORE UPDATE ON ota_channels FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

INSERT INTO ota_channels(id, name, channel_kind, supports_content_sync, metadata) VALUES
  ('booking-com', 'Booking.com', 'ota', true, '{"region":"global","directAdapterSupported":true}'::jsonb),
  ('agoda', 'Agoda', 'ota', true, '{"region":"global","directAdapterSupported":true}'::jsonb),
  ('expedia', 'Expedia', 'ota', true, '{"region":"global","directAdapterSupported":true}'::jsonb),
  ('airbnb', 'Airbnb', 'ota', true, '{"region":"global","directAdapterSupported":true}'::jsonb),
  ('makemytrip', 'MakeMyTrip', 'ota', false, '{"region":"india_and_apac","directAdapterSupported":true}'::jsonb),
  ('goibibo', 'Goibibo', 'ota', false, '{"region":"india_and_apac","directAdapterSupported":true}'::jsonb),
  ('gds-amadeus', 'GDS / Amadeus', 'gds', false, '{"contractRequired":true}'::jsonb),
  ('b2b-wholesaler', 'B2B Bed Bank / Wholesaler', 'wholesaler', false, '{"contractRequired":true}'::jsonb),
  ('travelpunch360', 'TravelPunch360 Direct', 'direct_marketplace', true, '{"futureDirectSlot":true,"marketplaceScopeExpanded":false}'::jsonb)
ON CONFLICT(id) DO NOTHING;

-- 2. Provider-independent connectivity provider registry (third-party aggregators, direct OTAs, mocks).
-- live_production_enabled stays hard-locked to false at DB level until separate explicit owner approval (E-14).
CREATE TABLE connectivity_providers(
  id text PRIMARY KEY CHECK(id ~ '^[a-z0-9-]{2,48}$'),
  name text NOT NULL,
  provider_kind text NOT NULL CHECK(provider_kind IN ('third_party_aggregator','direct_ota','internal_marketplace','gds_wholesaler','mock_sandbox')),
  supported_channels text[] NOT NULL DEFAULT '{}'::text[],
  capabilities jsonb NOT NULL DEFAULT '{}'::jsonb,
  certification_status text NOT NULL DEFAULT 'unverified' CHECK(certification_status IN ('unverified','sandbox_in_progress','sandbox_certified','production_approved','suspended')),
  certification_evidence jsonb NOT NULL DEFAULT '{}'::jsonb,
  sandbox_enabled boolean NOT NULL DEFAULT false,
  live_production_enabled boolean NOT NULL DEFAULT false CHECK(live_production_enabled = false),
  notes text NOT NULL DEFAULT '',
  updated_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER connectivity_providers_touch BEFORE UPDATE ON connectivity_providers FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

INSERT INTO connectivity_providers(
  id, name, provider_kind, supported_channels, capabilities, certification_status, sandbox_enabled, notes
) VALUES
  (
    'mock-ota-provider',
    'StayPunch Mock OTA Sandbox Provider',
    'mock_sandbox',
    ARRAY['booking-com','agoda','expedia','airbnb','makemytrip','goibibo','gds-amadeus','b2b-wholesaler','travelpunch360'],
    '{"supportsAri":true,"supportsReservations":true,"supportsModifications":true,"supportsCancellations":true,"supportsWebhooks":true,"supportsPolling":true,"supportsContentSync":true,"supportsMessaging":false,"supportsPayouts":true,"maxHorizonDays":365,"specVerified":true}'::jsonb,
    'sandbox_certified',
    true,
    'Deterministic in-process mock provider for credential-free contract, sync, migration, and reconciliation testing (E-03.11).'
  ),
  (
    'su-api',
    'SU API Connectivity Aggregator (Optional Boundary)',
    'third_party_aggregator',
    ARRAY['booking-com','agoda','expedia','airbnb','makemytrip','goibibo'],
    '{"supportsAri":true,"supportsReservations":true,"supportsModifications":true,"supportsCancellations":true,"supportsWebhooks":true,"supportsPolling":true,"supportsContentSync":false,"supportsMessaging":false,"supportsPayouts":false,"maxHorizonDays":365,"specVerified":false}'::jsonb,
    'unverified',
    false,
    'Optional third-party connectivity boundary (E-03.2). No unverified endpoints or wire contracts hardcoded; requires official SU API specification and sandbox credentials.'
  ),
  (
    'axisrooms',
    'AxisRooms Connectivity Aggregator (Optional)',
    'third_party_aggregator',
    ARRAY['booking-com','agoda','expedia','makemytrip','goibibo'],
    '{"supportsAri":true,"supportsReservations":true,"supportsModifications":true,"supportsCancellations":true,"supportsWebhooks":true,"supportsPolling":true,"supportsContentSync":false,"supportsMessaging":false,"supportsPayouts":false,"maxHorizonDays":365,"specVerified":false}'::jsonb,
    'unverified',
    false,
    'Optional third-party connectivity provider subject to API availability and commercial approval (E-03.3).'
  ),
  (
    'direct-booking-com',
    'Booking.com Direct OTA Adapter',
    'direct_ota',
    ARRAY['booking-com'],
    '{"supportsAri":true,"supportsReservations":true,"supportsModifications":true,"supportsCancellations":true,"supportsWebhooks":true,"supportsPolling":true,"supportsContentSync":true,"supportsMessaging":false,"supportsPayouts":true,"maxHorizonDays":365,"specVerified":false}'::jsonb,
    'unverified',
    false,
    'Direct Booking.com connectivity adapter boundary (E-03.4); requires partner approval and sandbox certification.'
  ),
  (
    'direct-agoda',
    'Agoda Direct OTA Adapter',
    'direct_ota',
    ARRAY['agoda'],
    '{"supportsAri":true,"supportsReservations":true,"supportsModifications":true,"supportsCancellations":true,"supportsWebhooks":true,"supportsPolling":true,"supportsContentSync":true,"supportsMessaging":false,"supportsPayouts":true,"maxHorizonDays":365,"specVerified":false}'::jsonb,
    'unverified',
    false,
    'Direct Agoda connectivity adapter boundary (E-03.4).'
  ),
  (
    'direct-expedia',
    'Expedia Group Direct OTA Adapter',
    'direct_ota',
    ARRAY['expedia'],
    '{"supportsAri":true,"supportsReservations":true,"supportsModifications":true,"supportsCancellations":true,"supportsWebhooks":true,"supportsPolling":true,"supportsContentSync":true,"supportsMessaging":false,"supportsPayouts":true,"maxHorizonDays":365,"specVerified":false}'::jsonb,
    'unverified',
    false,
    'Direct Expedia connectivity adapter boundary (E-03.4).'
  ),
  (
    'direct-airbnb',
    'Airbnb Direct OTA Adapter',
    'direct_ota',
    ARRAY['airbnb'],
    '{"supportsAri":true,"supportsReservations":true,"supportsModifications":true,"supportsCancellations":true,"supportsWebhooks":true,"supportsPolling":true,"supportsContentSync":true,"supportsMessaging":true,"supportsPayouts":true,"maxHorizonDays":365,"specVerified":false}'::jsonb,
    'unverified',
    false,
    'Direct Airbnb connectivity adapter boundary (E-03.4).'
  ),
  (
    'direct-makemytrip',
    'MakeMyTrip Direct OTA Adapter',
    'direct_ota',
    ARRAY['makemytrip'],
    '{"supportsAri":true,"supportsReservations":true,"supportsModifications":true,"supportsCancellations":true,"supportsWebhooks":true,"supportsPolling":true,"supportsContentSync":false,"supportsMessaging":false,"supportsPayouts":true,"maxHorizonDays":365,"specVerified":false}'::jsonb,
    'unverified',
    false,
    'Direct MakeMyTrip connectivity adapter boundary (E-03.4).'
  ),
  (
    'direct-goibibo',
    'Goibibo Direct OTA Adapter',
    'direct_ota',
    ARRAY['goibibo'],
    '{"supportsAri":true,"supportsReservations":true,"supportsModifications":true,"supportsCancellations":true,"supportsWebhooks":true,"supportsPolling":true,"supportsContentSync":false,"supportsMessaging":false,"supportsPayouts":true,"maxHorizonDays":365,"specVerified":false}'::jsonb,
    'unverified',
    false,
    'Direct Goibibo connectivity adapter boundary (E-03.4).'
  ),
  (
    'gds-wholesaler-direct',
    'GDS & B2B Wholesaler Contract Adapter',
    'gds_wholesaler',
    ARRAY['gds-amadeus','b2b-wholesaler'],
    '{"supportsAri":true,"supportsReservations":true,"supportsModifications":true,"supportsCancellations":true,"supportsWebhooks":false,"supportsPolling":true,"supportsContentSync":false,"supportsMessaging":false,"supportsPayouts":true,"maxHorizonDays":365,"specVerified":false}'::jsonb,
    'unverified',
    false,
    'Contracted GDS, bed-bank, and wholesale allocation adapter boundary (E-11).'
  ),
  (
    'direct-travelpunch360',
    'TravelPunch360 Direct Connectivity Slot (Future)',
    'internal_marketplace',
    ARRAY['travelpunch360'],
    '{"supportsAri":true,"supportsReservations":true,"supportsModifications":true,"supportsCancellations":true,"supportsWebhooks":true,"supportsPolling":true,"supportsContentSync":true,"supportsMessaging":false,"supportsPayouts":true,"maxHorizonDays":365,"specVerified":false}'::jsonb,
    'unverified',
    false,
    'Reserved future direct connectivity adapter slot for TravelPunch360 (E-03.10); no marketplace expansion in current scope.'
  )
ON CONFLICT(id) DO NOTHING;

-- 3. Property-wise and OTA-wise connectivity routes with strict SINGLE ACTIVE ROUTE enforcement.
CREATE TABLE property_channel_routes(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  channel_id text NOT NULL REFERENCES ota_channels(id) ON DELETE RESTRICT,
  connectivity_provider_id text NOT NULL REFERENCES connectivity_providers(id) ON DELETE RESTRICT,
  environment_mode text NOT NULL DEFAULT 'mock' CHECK(environment_mode IN ('mock','sandbox')),
  route_status text NOT NULL DEFAULT 'draft' CHECK(route_status IN ('draft','configuring','sandbox_testing','active_sandbox','migrating_out','paused','disconnected')),
  external_property_id text NOT NULL DEFAULT '',
  sync_mode text NOT NULL DEFAULT 'webhook' CHECK(sync_mode IN ('webhook','polling','hybrid')),
  polling_cursor text,
  last_sync_at timestamptz,
  last_success_at timestamptz,
  last_latency_ms int CHECK(last_latency_ms IS NULL OR last_latency_ms >= 0),
  consecutive_failures int NOT NULL DEFAULT 0 CHECK(consecutive_failures >= 0),
  last_error_code text,
  last_error_message text,
  authorized_by uuid REFERENCES users(id),
  authorized_at timestamptz,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(id, property_id),
  UNIQUE(property_id, channel_id, connectivity_provider_id)
);
-- Guarantees strictly AT MOST ONE active synchronization route per (property_id, channel_id) (D-013, E-03.5, E-03.8).
CREATE UNIQUE INDEX property_channel_routes_single_active_idx
  ON property_channel_routes(property_id, channel_id)
  WHERE route_status IN ('active_sandbox','migrating_out');
CREATE INDEX property_channel_routes_property_idx ON property_channel_routes(property_id, channel_id, route_status);
CREATE TRIGGER property_channel_routes_touch BEFORE UPDATE ON property_channel_routes FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- 4. Encrypted / vault-referenced provider credentials (never expose plaintext in queries or responses).
CREATE TABLE provider_credentials(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  route_id uuid NOT NULL,
  connectivity_provider_id text NOT NULL REFERENCES connectivity_providers(id) ON DELETE RESTRICT,
  storage_mode text NOT NULL DEFAULT 'encrypted_envelope' CHECK(storage_mode IN ('encrypted_envelope','vault_ref')),
  credential_label text NOT NULL DEFAULT 'default',
  vault_reference text,
  encrypted_payload text,
  encryption_iv text,
  encryption_tag text,
  key_version text NOT NULL DEFAULT 'v1',
  secret_fingerprint text NOT NULL CHECK(length(secret_fingerprint) = 64),
  status text NOT NULL DEFAULT 'active' CHECK(status IN ('active','rotating','revoked')),
  rotated_at timestamptz,
  expires_at timestamptz,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(route_id, property_id) REFERENCES property_channel_routes(id, property_id) ON DELETE CASCADE,
  CHECK(
    (storage_mode = 'vault_ref' AND vault_reference IS NOT NULL AND length(trim(vault_reference)) >= 4)
    OR (storage_mode = 'encrypted_envelope' AND encrypted_payload IS NOT NULL AND encryption_iv IS NOT NULL AND encryption_tag IS NOT NULL)
  )
);
CREATE UNIQUE INDEX provider_credentials_active_route_idx
  ON provider_credentials(route_id, credential_label)
  WHERE status = 'active';
CREATE INDEX provider_credentials_property_idx ON provider_credentials(property_id, route_id);
CREATE TRIGGER provider_credentials_touch BEFORE UPDATE ON provider_credentials FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- 5. Route-scoped room category mapping (E-02).
CREATE TABLE channel_room_mappings(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  route_id uuid NOT NULL,
  channel_id text NOT NULL REFERENCES ota_channels(id) ON DELETE RESTRICT,
  room_type_id uuid NOT NULL,
  external_room_id text NOT NULL CHECK(length(trim(external_room_id)) BETWEEN 1 AND 120),
  external_room_name text NOT NULL DEFAULT '',
  max_occupancy_override int CHECK(max_occupancy_override IS NULL OR max_occupancy_override BETWEEN 1 AND 100),
  default_allotment int CHECK(default_allotment IS NULL OR default_allotment >= 0),
  mapping_status text NOT NULL DEFAULT 'draft' CHECK(mapping_status IN ('draft','mapped','paused')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(route_id, property_id) REFERENCES property_channel_routes(id, property_id) ON DELETE CASCADE,
  FOREIGN KEY(room_type_id, property_id) REFERENCES room_types(id, property_id) ON DELETE CASCADE,
  UNIQUE(route_id, external_room_id),
  UNIQUE(route_id, room_type_id)
);
CREATE INDEX channel_room_mappings_property_idx ON channel_room_mappings(property_id, route_id);
CREATE TRIGGER channel_room_mappings_touch BEFORE UPDATE ON channel_room_mappings FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- 6. Route-scoped rate-plan, occupancy, currency, and tax-basis mapping (E-02).
CREATE TABLE channel_rate_mappings(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  route_id uuid NOT NULL,
  channel_id text NOT NULL REFERENCES ota_channels(id) ON DELETE RESTRICT,
  rate_plan_id uuid NOT NULL,
  external_rate_id text NOT NULL CHECK(length(trim(external_rate_id)) BETWEEN 1 AND 120),
  external_rate_name text NOT NULL DEFAULT '',
  currency_code text NOT NULL CHECK(currency_code ~ '^[A-Z]{3}$'),
  tax_basis text NOT NULL DEFAULT 'exclusive' CHECK(tax_basis IN ('exclusive','inclusive','net_of_commission')),
  occupancy_basis text NOT NULL DEFAULT 'per_room' CHECK(occupancy_basis IN ('per_room','per_person','tiered')),
  mapping_status text NOT NULL DEFAULT 'draft' CHECK(mapping_status IN ('draft','mapped','paused')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(route_id, property_id) REFERENCES property_channel_routes(id, property_id) ON DELETE CASCADE,
  FOREIGN KEY(rate_plan_id, property_id) REFERENCES rate_plans(id, property_id) ON DELETE CASCADE,
  UNIQUE(route_id, external_rate_id),
  UNIQUE(route_id, rate_plan_id)
);
CREATE INDEX channel_rate_mappings_property_idx ON channel_rate_mappings(property_id, route_id);
CREATE TRIGGER channel_rate_mappings_touch BEFORE UPDATE ON channel_rate_mappings FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- 7. Per-channel commercial rules: markup, net rates, restrictions, stop-sell, promotions, wholesale caps (E-04, E-11).
CREATE TABLE channel_commercial_rules(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  route_id uuid NOT NULL,
  channel_id text NOT NULL REFERENCES ota_channels(id) ON DELETE RESTRICT,
  room_type_id uuid,
  rate_plan_id uuid,
  rule_name text NOT NULL,
  markup_bps int NOT NULL DEFAULT 0 CHECK(markup_bps BETWEEN -9000 AND 50000),
  fixed_adjustment_minor bigint NOT NULL DEFAULT 0,
  commission_deduction_bps int NOT NULL DEFAULT 0 CHECK(commission_deduction_bps BETWEEN 0 AND 9000),
  min_los_override int CHECK(min_los_override IS NULL OR min_los_override BETWEEN 1 AND 365),
  max_los_override int CHECK(max_los_override IS NULL OR max_los_override BETWEEN 1 AND 365),
  closed_to_arrival boolean NOT NULL DEFAULT false,
  closed_to_departure boolean NOT NULL DEFAULT false,
  stop_sell boolean NOT NULL DEFAULT false,
  wholesale_allocation_cap int CHECK(wholesale_allocation_cap IS NULL OR wholesale_allocation_cap >= 0),
  promo_code_tag text NOT NULL DEFAULT '',
  start_date date NOT NULL,
  end_date date NOT NULL,
  priority int NOT NULL DEFAULT 100 CHECK(priority BETWEEN 1 AND 1000),
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(route_id, property_id) REFERENCES property_channel_routes(id, property_id) ON DELETE CASCADE,
  FOREIGN KEY(room_type_id, property_id) REFERENCES room_types(id, property_id) ON DELETE CASCADE,
  FOREIGN KEY(rate_plan_id, property_id) REFERENCES rate_plans(id, property_id) ON DELETE CASCADE,
  CHECK(end_date >= start_date),
  CHECK(max_los_override IS NULL OR min_los_override IS NULL OR max_los_override >= min_los_override)
);
CREATE INDEX channel_commercial_rules_lookup_idx ON channel_commercial_rules(property_id, route_id, is_active, start_date, end_date);
CREATE TRIGGER channel_commercial_rules_touch BEFORE UPDATE ON channel_commercial_rules FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- 8. Provider-independent external reservation mapping & deduplication (E-01, E-03.8, E-03.9).
CREATE TABLE external_reservation_refs(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  channel_id text NOT NULL REFERENCES ota_channels(id) ON DELETE RESTRICT,
  external_reservation_id text NOT NULL CHECK(length(trim(external_reservation_id)) BETWEEN 1 AND 140),
  reservation_id uuid NOT NULL,
  origin_connectivity_provider_id text NOT NULL REFERENCES connectivity_providers(id) ON DELETE RESTRICT,
  last_connectivity_provider_id text NOT NULL REFERENCES connectivity_providers(id) ON DELETE RESTRICT,
  last_external_revision_seq bigint NOT NULL DEFAULT 1 CHECK(last_external_revision_seq >= 1),
  last_event_hash text NOT NULL DEFAULT '',
  external_status text NOT NULL DEFAULT 'confirmed' CHECK(external_status IN ('confirmed','modified','cancelled','no_show','pending_reconciliation')),
  currency_code text NOT NULL CHECK(currency_code ~ '^[A-Z]{3}$'),
  gross_amount_minor bigint NOT NULL DEFAULT 0 CHECK(gross_amount_minor >= 0),
  commission_minor bigint NOT NULL DEFAULT 0 CHECK(commission_minor >= 0),
  net_payout_minor bigint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(reservation_id, property_id) REFERENCES reservations(id, property_id) ON DELETE CASCADE,
  UNIQUE(property_id, channel_id, external_reservation_id),
  UNIQUE(property_id, reservation_id, channel_id)
);
CREATE INDEX external_reservation_refs_res_idx ON external_reservation_refs(property_id, reservation_id);
CREATE TRIGGER external_reservation_refs_touch BEFORE UPDATE ON external_reservation_refs FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- 9. Idempotent outbound channel sync queue with retry backoff & dead-letter queue (E-05, E-08, E-10).
CREATE TABLE channel_sync_outbox(
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  route_id uuid NOT NULL,
  channel_id text NOT NULL REFERENCES ota_channels(id) ON DELETE RESTRICT,
  connectivity_provider_id text NOT NULL REFERENCES connectivity_providers(id) ON DELETE RESTRICT,
  operation_type text NOT NULL CHECK(operation_type IN ('ari_availability','ari_rates','ari_restrictions','ari_full_sync','content_sync','reservation_ack','stop_sell')),
  idempotency_key text NOT NULL CHECK(length(trim(idempotency_key)) BETWEEN 6 AND 160),
  horizon_start date,
  horizon_end date,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  payload_sha256 text NOT NULL CHECK(length(payload_sha256) = 64),
  status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','processing','succeeded','retry_scheduled','dead_letter','cancelled')),
  attempt_count int NOT NULL DEFAULT 0 CHECK(attempt_count >= 0),
  max_attempts int NOT NULL DEFAULT 5 CHECK(max_attempts BETWEEN 1 AND 20),
  next_retry_at timestamptz NOT NULL DEFAULT now(),
  last_http_status int,
  last_latency_ms int CHECK(last_latency_ms IS NULL OR last_latency_ms >= 0),
  last_error_code text,
  last_error_message text,
  provider_message_id text,
  processed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(route_id, property_id) REFERENCES property_channel_routes(id, property_id) ON DELETE CASCADE,
  CHECK(horizon_end IS NULL OR horizon_start IS NULL OR horizon_end >= horizon_start),
  UNIQUE(property_id, idempotency_key)
);
CREATE INDEX channel_sync_outbox_queue_idx ON channel_sync_outbox(property_id, status, next_retry_at);
CREATE INDEX channel_sync_outbox_route_idx ON channel_sync_outbox(route_id, status, id DESC);
CREATE TRIGGER channel_sync_outbox_touch BEFORE UPDATE ON channel_sync_outbox FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- 10. Append-only immutable inbound webhook & polling event audit log (E-06).
CREATE TABLE channel_inbound_webhooks(
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  route_id uuid,
  channel_id text NOT NULL REFERENCES ota_channels(id) ON DELETE RESTRICT,
  connectivity_provider_id text NOT NULL REFERENCES connectivity_providers(id) ON DELETE RESTRICT,
  delivery_mode text NOT NULL DEFAULT 'webhook' CHECK(delivery_mode IN ('webhook','polling')),
  external_event_id text NOT NULL CHECK(length(trim(external_event_id)) BETWEEN 1 AND 160),
  external_reservation_id text,
  external_revision_seq bigint NOT NULL DEFAULT 1 CHECK(external_revision_seq >= 1),
  event_type text NOT NULL CHECK(event_type IN ('reservation_create','reservation_modify','reservation_cancel','ari_ack','reconciliation_notice')),
  signature_verified boolean NOT NULL DEFAULT false,
  processing_outcome text NOT NULL CHECK(processing_outcome IN ('applied','duplicate_ignored','stale_out_of_order_ignored','rejected','pending_reconciliation')),
  canonical_reservation_id uuid,
  payload_sha256 text NOT NULL CHECK(length(payload_sha256) = 64),
  sanitized_payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  received_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(route_id, property_id) REFERENCES property_channel_routes(id, property_id) ON DELETE SET NULL,
  UNIQUE(property_id, channel_id, external_event_id)
);
CREATE INDEX channel_inbound_webhooks_property_idx ON channel_inbound_webhooks(property_id, channel_id, id DESC);

CREATE OR REPLACE FUNCTION public.prevent_channel_webhook_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'channel_inbound_webhooks is append-only and cannot be modified or deleted';
END;
$$;
CREATE TRIGGER channel_inbound_webhooks_immutable
  BEFORE UPDATE OR DELETE ON channel_inbound_webhooks
  FOR EACH ROW EXECUTE FUNCTION public.prevent_channel_webhook_mutation();

-- 11. Controlled provider-to-provider & provider-to-direct migration audit records (E-03.7, E-03.8).
CREATE TABLE channel_route_migrations(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  channel_id text NOT NULL REFERENCES ota_channels(id) ON DELETE RESTRICT,
  from_route_id uuid NOT NULL,
  to_route_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'planned' CHECK(status IN ('planned','draining','cutover_reconciling','completed','rolled_back','cancelled')),
  outbox_drained_count int NOT NULL DEFAULT 0 CHECK(outbox_drained_count >= 0),
  mappings_copied_count int NOT NULL DEFAULT 0 CHECK(mappings_copied_count >= 0),
  reconciliation_passed boolean NOT NULL DEFAULT false,
  initiated_by uuid REFERENCES users(id),
  completed_by uuid REFERENCES users(id),
  notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(from_route_id, property_id) REFERENCES property_channel_routes(id, property_id) ON DELETE RESTRICT,
  FOREIGN KEY(to_route_id, property_id) REFERENCES property_channel_routes(id, property_id) ON DELETE RESTRICT,
  CHECK(from_route_id <> to_route_id)
);
CREATE INDEX channel_route_migrations_property_idx ON channel_route_migrations(property_id, channel_id, created_at DESC);
CREATE TRIGGER channel_route_migrations_touch BEFORE UPDATE ON channel_route_migrations FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- 12. Append-only immutable OTA extranet reconciliation runs (E-09).
CREATE TABLE channel_reconciliation_runs(
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  route_id uuid NOT NULL,
  channel_id text NOT NULL REFERENCES ota_channels(id) ON DELETE RESTRICT,
  connectivity_provider_id text NOT NULL REFERENCES connectivity_providers(id) ON DELETE RESTRICT,
  reconciliation_type text NOT NULL CHECK(reconciliation_type IN ('ari_extranet_compare','reservation_parity','commission_payout','migration_cutover')),
  horizon_start date NOT NULL,
  horizon_end date NOT NULL,
  checked_items_count int NOT NULL DEFAULT 0 CHECK(checked_items_count >= 0),
  mismatch_count int NOT NULL DEFAULT 0 CHECK(mismatch_count >= 0),
  replayed_count int NOT NULL DEFAULT 0 CHECK(replayed_count >= 0),
  status text NOT NULL CHECK(status IN ('matched','mismatches_found','replayed','failed')),
  mismatches jsonb NOT NULL DEFAULT '[]'::jsonb,
  initiated_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(route_id, property_id) REFERENCES property_channel_routes(id, property_id) ON DELETE CASCADE,
  CHECK(horizon_end >= horizon_start)
);
CREATE INDEX channel_reconciliation_runs_property_idx ON channel_reconciliation_runs(property_id, route_id, id DESC);

CREATE OR REPLACE FUNCTION public.prevent_channel_reconciliation_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'channel_reconciliation_runs is append-only and cannot be modified or deleted';
END;
$$;
CREATE TRIGGER channel_reconciliation_runs_immutable
  BEFORE UPDATE OR DELETE ON channel_reconciliation_runs
  FOR EACH ROW EXECUTE FUNCTION public.prevent_channel_reconciliation_mutation();

-- 13. Channel commission, tax, payout & settlement reconciliation (E-12).
CREATE TABLE channel_commission_payouts(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  channel_id text NOT NULL REFERENCES ota_channels(id) ON DELETE RESTRICT,
  reservation_id uuid,
  external_reservation_id text NOT NULL CHECK(length(trim(external_reservation_id)) BETWEEN 1 AND 140),
  currency_code text NOT NULL CHECK(currency_code ~ '^[A-Z]{3}$'),
  gross_booking_minor bigint NOT NULL CHECK(gross_booking_minor >= 0),
  commission_rate_bps int NOT NULL DEFAULT 0 CHECK(commission_rate_bps BETWEEN 0 AND 10000),
  commission_minor bigint NOT NULL DEFAULT 0 CHECK(commission_minor >= 0),
  tax_on_commission_minor bigint NOT NULL DEFAULT 0 CHECK(tax_on_commission_minor >= 0),
  net_payout_minor bigint NOT NULL DEFAULT 0,
  actual_payout_minor bigint,
  variance_minor bigint NOT NULL DEFAULT 0,
  payout_reference text NOT NULL DEFAULT '',
  settlement_status text NOT NULL DEFAULT 'accrued' CHECK(settlement_status IN ('accrued','invoiced','settled','disputed')),
  business_date date NOT NULL,
  reconciled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(reservation_id, property_id) REFERENCES reservations(id, property_id) ON DELETE SET NULL,
  UNIQUE(property_id, channel_id, external_reservation_id)
);
CREATE INDEX channel_commission_payouts_property_idx ON channel_commission_payouts(property_id, channel_id, settlement_status, business_date DESC);
CREATE TRIGGER channel_commission_payouts_touch BEFORE UPDATE ON channel_commission_payouts FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- Enable RLS on platform catalogue tables (authenticated read, platform super_admin write).
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['ota_channels','connectivity_providers'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY catalogue_read ON public.%I FOR SELECT USING(public.current_actor() IS NOT NULL)', t);
    EXECUTE format('CREATE POLICY catalogue_admin_write ON public.%I FOR ALL USING(stay_private.is_platform_admin()) WITH CHECK(stay_private.is_platform_admin())', t);
  END LOOP;
END $$;

-- Enable strict tenant RLS on all 11 property-scoped S4-1 tables.
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY[
    'property_channel_routes',
    'provider_credentials',
    'channel_room_mappings',
    'channel_rate_mappings',
    'channel_commercial_rules',
    'external_reservation_refs',
    'channel_sync_outbox',
    'channel_inbound_webhooks',
    'channel_route_migrations',
    'channel_reconciliation_runs',
    'channel_commission_payouts'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_read ON public.%I FOR SELECT USING(stay_private.is_platform_admin() OR stay_private.has_property_access(property_id))', t);
    EXECUTE format('CREATE POLICY tenant_write ON public.%I FOR ALL USING(stay_private.is_platform_admin() OR stay_private.has_property_access(property_id)) WITH CHECK(stay_private.is_platform_admin() OR stay_private.has_property_access(property_id))', t);
  END LOOP;
END $$;

-- Revoke PUBLIC and Supabase Data API role privileges on all 13 S4-1 tables, sequences, and trigger functions.
DO $$ DECLARE t text; r text; BEGIN
  FOREACH t IN ARRAY ARRAY[
    'ota_channels',
    'connectivity_providers',
    'property_channel_routes',
    'provider_credentials',
    'channel_room_mappings',
    'channel_rate_mappings',
    'channel_commercial_rules',
    'external_reservation_refs',
    'channel_sync_outbox',
    'channel_inbound_webhooks',
    'channel_route_migrations',
    'channel_reconciliation_runs',
    'channel_commission_payouts'
  ] LOOP
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC', t);
    FOR r IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role') LOOP
      EXECUTE format('REVOKE ALL ON public.%I FROM %I', t, r);
    END LOOP;
  END LOOP;

  REVOKE ALL ON SEQUENCE public.channel_sync_outbox_id_seq, public.channel_inbound_webhooks_id_seq, public.channel_reconciliation_runs_id_seq FROM PUBLIC;
  REVOKE ALL ON FUNCTION public.prevent_channel_webhook_mutation(), public.prevent_channel_reconciliation_mutation() FROM PUBLIC;
  FOR r IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role') LOOP
    EXECUTE format('REVOKE ALL ON SEQUENCE public.channel_sync_outbox_id_seq, public.channel_inbound_webhooks_id_seq, public.channel_reconciliation_runs_id_seq FROM %I', r);
    EXECUTE format('REVOKE ALL ON FUNCTION public.prevent_channel_webhook_mutation(), public.prevent_channel_reconciliation_mutation() FROM %I', r);
  END LOOP;
END $$;
