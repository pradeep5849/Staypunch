-- Stage S1B Slice 1: Global property configuration (D-010), organization/brand/building/floor hierarchy,
-- extended room categories, all accommodation & non-room inventory units, exclusivity links, and OTA room mapping foundation.
-- Existing migrations remain immutable; all additions are forward-only with tenant RLS and zero hardcoded country defaults.

CREATE TABLE brands(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name text NOT NULL,
  code text,
  default_locale text NOT NULL DEFAULT 'en',
  localized_labels jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(organization_id, name),
  UNIQUE(id, organization_id)
);
CREATE INDEX brands_org_idx ON brands(organization_id);
CREATE TRIGGER brands_touch BEFORE UPDATE ON brands FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

ALTER TABLE properties DROP CONSTRAINT IF EXISTS properties_type_check;
ALTER TABLE properties ADD CONSTRAINT properties_type_check
  CHECK(type IN ('hotel','resort','homestay','hostel','villa','cottage','tent','serviced_apartment','other'));

ALTER TABLE properties ADD COLUMN brand_id uuid;
ALTER TABLE properties ADD CONSTRAINT properties_brand_org_fk
  FOREIGN KEY(brand_id, organization_id) REFERENCES brands(id, organization_id);
ALTER TABLE properties ADD COLUMN country_code text CHECK(country_code IS NULL OR country_code ~ '^[A-Z]{2}$');
ALTER TABLE properties ADD COLUMN region text NOT NULL DEFAULT '';
ALTER TABLE properties ADD COLUMN city text NOT NULL DEFAULT '';
ALTER TABLE properties ADD COLUMN postal_code text NOT NULL DEFAULT '';
ALTER TABLE properties ADD COLUMN timezone text CHECK(timezone IS NULL OR length(trim(timezone)) > 0);
ALTER TABLE properties ADD COLUMN currency_code text CHECK(currency_code IS NULL OR currency_code ~ '^[A-Z]{3}$');
ALTER TABLE properties ADD COLUMN currency_minor_units smallint CHECK(currency_minor_units IS NULL OR currency_minor_units BETWEEN 0 AND 4);
ALTER TABLE properties ADD COLUMN locale text NOT NULL DEFAULT 'en';
ALTER TABLE properties ADD COLUMN date_format text NOT NULL DEFAULT 'YYYY-MM-DD'
  CHECK(date_format IN ('YYYY-MM-DD','DD/MM/YYYY','MM/DD/YYYY','DD.MM.YYYY'));
ALTER TABLE properties ADD COLUMN time_format text NOT NULL DEFAULT '24h'
  CHECK(time_format IN ('12h','24h'));
ALTER TABLE properties ADD COLUMN measurement_unit text NOT NULL DEFAULT 'metric'
  CHECK(measurement_unit IN ('metric','imperial'));
ALTER TABLE properties ADD COLUMN tax_jurisdiction text NOT NULL DEFAULT '';
ALTER TABLE properties ADD COLUMN current_business_date date;
ALTER TABLE properties ADD COLUMN night_audit_cutoff_time time NOT NULL DEFAULT '04:00:00';
ALTER TABLE properties ADD COLUMN check_in_time time NOT NULL DEFAULT '15:00:00';
ALTER TABLE properties ADD COLUMN check_out_time time NOT NULL DEFAULT '11:00:00';
ALTER TABLE properties ADD COLUMN default_hold_ttl_minutes int NOT NULL DEFAULT 15
  CHECK(default_hold_ttl_minutes BETWEEN 1 AND 1440);
ALTER TABLE properties ADD COLUMN overbooking_enabled boolean NOT NULL DEFAULT false;
ALTER TABLE properties ADD COLUMN location_confirmed_at timestamptz;
ALTER TABLE properties ADD COLUMN policies jsonb NOT NULL DEFAULT '{}';
ALTER TABLE properties ADD COLUMN age_band_config jsonb NOT NULL DEFAULT '{}';
ALTER TABLE properties ADD COLUMN localized_labels jsonb NOT NULL DEFAULT '{}';
ALTER TABLE properties ADD COLUMN custom_fields jsonb NOT NULL DEFAULT '{}';
CREATE INDEX properties_brand_idx ON properties(brand_id) WHERE brand_id IS NOT NULL;

CREATE TABLE buildings(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  name text NOT NULL,
  code text NOT NULL DEFAULT '',
  sort_order int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(property_id, name),
  UNIQUE(id, property_id)
);
CREATE INDEX buildings_property_idx ON buildings(property_id, sort_order);
CREATE TRIGGER buildings_touch BEFORE UPDATE ON buildings FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE TABLE floors(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  building_id uuid NOT NULL,
  label text NOT NULL,
  level_number int NOT NULL DEFAULT 0,
  sort_order int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(building_id, property_id) REFERENCES buildings(id, property_id) ON DELETE CASCADE,
  UNIQUE(building_id, label),
  UNIQUE(id, property_id)
);
CREATE INDEX floors_building_idx ON floors(building_id, sort_order);

ALTER TABLE room_types DROP CONSTRAINT IF EXISTS room_types_capacity_check;
ALTER TABLE room_types ADD CONSTRAINT room_types_capacity_check CHECK(capacity BETWEEN 1 AND 5000);
ALTER TABLE room_types ADD COLUMN code text;
ALTER TABLE room_types ADD COLUMN category_kind text NOT NULL DEFAULT 'room'
  CHECK(category_kind IN ('room','pooled_category','cottage','villa','tent','dormitory','entire_property','non_room_space'));
ALTER TABLE room_types ADD COLUMN inventory_mode text NOT NULL DEFAULT 'pooled'
  CHECK(inventory_mode IN ('physical','pooled','bed','entire_property','space'));
ALTER TABLE room_types ADD COLUMN base_occupancy int NOT NULL DEFAULT 2 CHECK(base_occupancy BETWEEN 1 AND 5000);
ALTER TABLE room_types ADD COLUMN max_adults int NOT NULL DEFAULT 2 CHECK(max_adults BETWEEN 1 AND 5000);
ALTER TABLE room_types ADD COLUMN max_children int NOT NULL DEFAULT 0 CHECK(max_children BETWEEN 0 AND 1000);
ALTER TABLE room_types ADD COLUMN max_infants int NOT NULL DEFAULT 0 CHECK(max_infants BETWEEN 0 AND 500);
ALTER TABLE room_types ADD COLUMN max_extra_beds int NOT NULL DEFAULT 0 CHECK(max_extra_beds BETWEEN 0 AND 50);
ALTER TABLE room_types ADD COLUMN age_band_override jsonb;
ALTER TABLE room_types ADD COLUMN attributes jsonb NOT NULL DEFAULT '{}';
ALTER TABLE room_types ADD COLUMN is_accessible boolean NOT NULL DEFAULT false;
ALTER TABLE room_types ADD COLUMN overbooking_limit int NOT NULL DEFAULT 0 CHECK(overbooking_limit >= 0);
ALTER TABLE room_types ADD COLUMN localized_labels jsonb NOT NULL DEFAULT '{}';
ALTER TABLE room_types ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();
CREATE UNIQUE INDEX room_types_property_code_uidx ON room_types(property_id, code) WHERE code IS NOT NULL;
CREATE TRIGGER room_types_touch BEFORE UPDATE ON room_types FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE TABLE property_images(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  room_type_id uuid,
  url text NOT NULL CHECK(url ~ '^https?://'),
  alt_text text NOT NULL DEFAULT '',
  localized_captions jsonb NOT NULL DEFAULT '{}',
  sort_order int NOT NULL DEFAULT 0,
  is_primary boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(room_type_id, property_id) REFERENCES room_types(id, property_id) ON DELETE CASCADE
);
CREATE INDEX property_images_property_idx ON property_images(property_id, sort_order);

CREATE TABLE inventory_units(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  room_type_id uuid NOT NULL,
  building_id uuid,
  floor_id uuid,
  unit_code text NOT NULL,
  name text NOT NULL,
  unit_kind text NOT NULL DEFAULT 'room'
    CHECK(unit_kind IN ('room','cottage','villa','tent','dorm_bed','entire_property','non_room_space','pooled_slot')),
  is_sellable boolean NOT NULL DEFAULT true,
  is_accessible boolean NOT NULL DEFAULT false,
  max_occupancy int CHECK(max_occupancy IS NULL OR max_occupancy BETWEEN 1 AND 5000),
  attributes jsonb NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'active' CHECK(status IN ('active','inactive','retired')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(room_type_id, property_id) REFERENCES room_types(id, property_id) ON DELETE RESTRICT,
  FOREIGN KEY(building_id, property_id) REFERENCES buildings(id, property_id) ON DELETE SET NULL,
  FOREIGN KEY(floor_id, property_id) REFERENCES floors(id, property_id) ON DELETE SET NULL,
  UNIQUE(property_id, unit_code),
  UNIQUE(id, property_id)
);
CREATE INDEX inventory_units_property_type_idx ON inventory_units(property_id, room_type_id, status);
CREATE TRIGGER inventory_units_touch BEFORE UPDATE ON inventory_units FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE TABLE inventory_unit_links(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  parent_unit_id uuid NOT NULL,
  child_unit_id uuid NOT NULL,
  link_type text NOT NULL
    CHECK(link_type IN ('connecting','combination','exclusive_parent','dorm_bed_in_room','space_subdivision')),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(parent_unit_id, property_id) REFERENCES inventory_units(id, property_id) ON DELETE CASCADE,
  FOREIGN KEY(child_unit_id, property_id) REFERENCES inventory_units(id, property_id) ON DELETE CASCADE,
  CHECK(parent_unit_id <> child_unit_id),
  UNIQUE(property_id, parent_unit_id, child_unit_id, link_type)
);
CREATE INDEX inventory_unit_links_parent_idx ON inventory_unit_links(property_id, parent_unit_id);
CREATE INDEX inventory_unit_links_child_idx ON inventory_unit_links(property_id, child_unit_id);

-- OTA room mapping foundation (inert while ota_providers.enabled stays false until Stage S4).
CREATE TABLE ota_room_mappings(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  provider_id text NOT NULL REFERENCES ota_providers(id) ON DELETE RESTRICT,
  room_type_id uuid NOT NULL,
  external_room_id text NOT NULL,
  external_room_name text NOT NULL DEFAULT '',
  mapping_status text NOT NULL DEFAULT 'draft' CHECK(mapping_status IN ('draft','mapped','paused')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(room_type_id, property_id) REFERENCES room_types(id, property_id) ON DELETE CASCADE,
  UNIQUE(property_id, provider_id, external_room_id)
);
CREATE INDEX ota_room_mappings_property_idx ON ota_room_mappings(property_id, provider_id);
CREATE TRIGGER ota_room_mappings_touch BEFORE UPDATE ON ota_room_mappings FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- Enable RLS and enforce strict tenant isolation on all new S1B-1 tables.
ALTER TABLE brands ENABLE ROW LEVEL SECURITY;
CREATE POLICY brand_read ON brands FOR SELECT USING(
  stay_private.is_platform_admin()
  OR stay_private.has_organization_access(organization_id)
  OR EXISTS(SELECT 1 FROM public.organizations o WHERE o.id=organization_id AND o.owner_id=public.current_actor())
);
CREATE POLICY brand_write ON brands FOR ALL USING(
  stay_private.is_platform_admin()
  OR EXISTS(SELECT 1 FROM public.organizations o WHERE o.id=organization_id AND o.owner_id=public.current_actor())
) WITH CHECK(
  stay_private.is_platform_admin()
  OR EXISTS(SELECT 1 FROM public.organizations o WHERE o.id=organization_id AND o.owner_id=public.current_actor())
);

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['buildings','floors','property_images','inventory_units','inventory_unit_links','ota_room_mappings'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_read ON public.%I FOR SELECT USING(stay_private.is_platform_admin() OR stay_private.has_property_access(property_id))', t);
    EXECUTE format('CREATE POLICY tenant_write ON public.%I FOR ALL USING(stay_private.is_platform_admin() OR stay_private.has_property_access(property_id)) WITH CHECK(stay_private.is_platform_admin() OR stay_private.has_property_access(property_id))', t);
  END LOOP;
END $$;

-- Revoke PUBLIC and Supabase Data API role privileges on all new S1B-1 tables.
DO $$ DECLARE t text; r text; BEGIN
  FOREACH t IN ARRAY ARRAY['brands','buildings','floors','property_images','inventory_units','inventory_unit_links','ota_room_mappings'] LOOP
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC', t);
    FOR r IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role') LOOP
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM %I', t, r);
    END LOOP;
  END LOOP;
END $$;
