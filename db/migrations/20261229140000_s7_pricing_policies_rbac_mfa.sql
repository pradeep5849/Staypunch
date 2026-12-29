-- Stage S7 forward-only schema additions:
-- 1. Explicit per-room / per-person pricing basis and occupancy guest basis on rate_plans.
-- 2. Custom RBAC role assignment on property memberships + owner-only RLS policies for staff role management.
-- 3. Session MFA verification timestamp for login-time TOTP/recovery enforcement.
-- Preserves all 164 RLS-enabled public tables and 25 append-only ledgers.

ALTER TABLE public.rate_plans
  ADD COLUMN IF NOT EXISTS pricing_basis text NOT NULL DEFAULT 'per_room'
  CHECK (pricing_basis IN ('per_room', 'per_person'));

ALTER TABLE public.rate_plans
  ADD COLUMN IF NOT EXISTS occupancy_guest_basis text NOT NULL DEFAULT 'adults_only'
  CHECK (occupancy_guest_basis IN ('adults_only', 'total_guests'));

ALTER TABLE public.memberships
  ADD COLUMN IF NOT EXISTS custom_role_id uuid REFERENCES public.custom_rbac_roles(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS memberships_custom_role_idx
  ON public.memberships(custom_role_id)
  WHERE custom_role_id IS NOT NULL;

ALTER TABLE public.sessions
  ADD COLUMN IF NOT EXISTS mfa_verified_at timestamptz;

CREATE OR REPLACE FUNCTION stay_private.is_property_owner(pid uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS(
    SELECT 1
    FROM public.memberships m
    WHERE m.property_id = pid
      AND m.user_id = public.current_actor()
      AND m.role = 'owner'
  )
$$;

REVOKE ALL ON FUNCTION stay_private.is_property_owner(uuid) FROM PUBLIC;
DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON FUNCTION stay_private.is_property_owner(uuid) FROM %I', r);
    END IF;
  END LOOP;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'memberships' AND policyname = 'membership_owner_update'
  ) THEN
    CREATE POLICY membership_owner_update ON public.memberships
      FOR UPDATE
      USING (stay_private.is_property_owner(property_id))
      WITH CHECK (stay_private.is_property_owner(property_id));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'memberships' AND policyname = 'membership_owner_delete'
  ) THEN
    CREATE POLICY membership_owner_delete ON public.memberships
      FOR DELETE
      USING (stay_private.is_property_owner(property_id));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'staff_invitations' AND policyname = 'staff_invitation_owner_delete'
  ) THEN
    CREATE POLICY staff_invitation_owner_delete ON public.staff_invitations
      FOR DELETE
      USING (stay_private.is_property_owner(property_id) OR stay_private.has_property_access(property_id));
  END IF;
END $$;
