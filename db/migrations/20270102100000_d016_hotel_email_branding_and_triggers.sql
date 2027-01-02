-- D-016 / J-02: Optional hotel email branding columns, 'whatsapp' booking source,
-- internal hotel OTA alerts (never suppressed by guest OTA rules), and missing
-- event triggers across demo@, support@, notifications@, bookings@ and billing@.
-- Forward-only. Preserves existing records, RLS, and stay_mailer least-privilege grants.

ALTER TABLE public.properties
  ADD COLUMN IF NOT EXISTS brand_color text
    CHECK (brand_color IS NULL OR brand_color ~ '^#[0-9a-fA-F]{6}$'),
  ADD COLUMN IF NOT EXISTS logo_url text
    CHECK (logo_url IS NULL OR logo_url ~ '^https?://'),
  ADD COLUMN IF NOT EXISTS cover_photo_url text
    CHECK (cover_photo_url IS NULL OR cover_photo_url ~ '^https?://'),
  ADD COLUMN IF NOT EXISTS tagline text NOT NULL DEFAULT ''
    CHECK (length(tagline) <= 160),
  ADD COLUMN IF NOT EXISTS website_url text
    CHECK (website_url IS NULL OR website_url ~ '^https?://'),
  ADD COLUMN IF NOT EXISTS maps_url text
    CHECK (maps_url IS NULL OR maps_url ~ '^https?://'),
  ADD COLUMN IF NOT EXISTS social_links jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(social_links) = 'array'),
  ADD COLUMN IF NOT EXISTS cancellation_policy text NOT NULL DEFAULT ''
    CHECK (length(cancellation_policy) <= 500),
  ADD COLUMN IF NOT EXISTS gstin text
    CHECK (gstin IS NULL OR length(trim(gstin)) BETWEEN 5 AND 32),
  ADD COLUMN IF NOT EXISTS email_signature text NOT NULL DEFAULT ''
    CHECK (length(email_signature) <= 400),
  ADD COLUMN IF NOT EXISTS communication_preferences jsonb NOT NULL DEFAULT jsonb_build_object(
    'direct_enabled', true,
    'manual_enabled', true,
    'whatsapp_enabled', true,
    'b2b_recipient_role', 'guest',
    'ota_internal_alerts', true
  )
    CHECK (jsonb_typeof(communication_preferences) = 'object');

-- Support 'whatsapp' as a first-class reservation booking_source.
ALTER TABLE public.reservations DROP CONSTRAINT IF EXISTS reservations_booking_source_check;
ALTER TABLE public.reservations ADD CONSTRAINT reservations_booking_source_check CHECK (
  booking_source IN (
    'direct_web','direct_widget','walk_in','phone','whatsapp',
    'travel_agent','group','corporate','ota','crs_transfer'
  )
);

-- Helper: reliable OTA source classification (never assumes every external_ref is OTA).
CREATE OR REPLACE FUNCTION stay_private.is_ota_reservation(p_source text, p_channel text)
RETURNS boolean
LANGUAGE sql IMMUTABLE
AS $$
  SELECT lower(coalesce(p_source,'')) = 'ota'
    OR lower(trim(coalesce(p_channel,''))) IN (
      'ota','booking_com','bookingcom','booking.com','airbnb','expedia',
      'agoda','makemytrip','goibibo','tripadvisor','vrbo','hostelworld',
      'klook','trip_com','trip.com','ctrip','yatra','cleartrip','easemytrip',
      'despegar','hotelbeds','hrs'
    );
$$;
REVOKE ALL ON FUNCTION stay_private.is_ota_reservation(text, text) FROM PUBLIC;

-- Replace queue_mail_event with internal OTA alert branching and missing triggers.
CREATE OR REPLACE FUNCTION stay_private.queue_mail_event() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE
  topic text;
  due timestamptz := now();
  source_id uuid;
  pid uuid;
  stay public.reservations%ROWTYPE;
  arrival timestamptz;
  generation text := NEW.id::text;
  is_ota boolean := false;
BEGIN
  IF current_setting('app.mail_events', true) IS DISTINCT FROM 'on' THEN RETURN NEW; END IF;

  IF TG_TABLE_NAME = 'reservation_status_history' THEN
    SELECT * INTO stay FROM public.reservations
     WHERE id = NEW.reservation_id AND property_id = NEW.property_id;
    IF NOT FOUND THEN RETURN NEW; END IF;
    source_id := stay.id;
    pid := stay.property_id;
    is_ota := stay_private.is_ota_reservation(stay.booking_source, stay.source_channel);

    -- D-016: Internal hotel OTA alerts are NEVER suppressed by guest-email OTA rules.
    IF is_ota THEN
      IF NEW.event_type IN ('created','reinstate','modify','upgrade','room_move','status_change')
         AND NEW.to_status IN ('confirmed','cancelled','in_house') THEN
        INSERT INTO public.email_outbox(recipient,subject,body,kind,event_key,event_data,next_attempt_at)
        VALUES(
          'pending@example.invalid',
          'ota_booking_alert',
          '',
          'routed_event',
          'ota_booking_alert:' || generation,
          jsonb_build_object(
            'source', source_id,
            'property', pid,
            'generation', generation,
            'eventAction', CASE
              WHEN NEW.to_status = 'cancelled' THEN 'OTA cancellation'
              WHEN NEW.event_type IN ('modify','upgrade','room_move') THEN 'OTA modification'
              ELSE 'New OTA reservation'
            END
          ),
          now()
        )
        ON CONFLICT(event_key) DO NOTHING;
      END IF;
      RETURN NEW;
    END IF;

    -- Non-OTA (direct, manual, phone, walk_in, whatsapp, corporate, travel_agent, group):
    IF NEW.event_type IN ('modify','upgrade','room_move') AND stay.status IN ('confirmed','in_house') THEN
      topic := 'changed';
    ELSIF NEW.event_type IN ('created','reinstate','status_change') AND NEW.to_status = 'confirmed' THEN
      topic := CASE WHEN stay.booking_source IN ('corporate','travel_agent','group')
                    THEN 'b2b_confirmation' ELSE 'confirmed' END;
    ELSIF NEW.event_type = 'status_change' AND NEW.to_status = 'cancelled' THEN
      topic := 'cancelled';
    ELSIF NEW.event_type = 'status_change' AND NEW.to_status = 'in_house' THEN
      topic := 'welcome';
    ELSIF NEW.event_type = 'status_change' AND NEW.to_status = 'checked_out' THEN
      topic := 'post_stay';
      due := now() + interval '1 day';
    END IF;

    IF topic IN ('confirmed','b2b_confirmation','changed') AND stay.status = 'confirmed' THEN
      SELECT (stay.check_in_date - 1 + time '09:00') AT TIME ZONE z.name INTO arrival
        FROM public.properties p JOIN pg_timezone_names z ON z.name = p.timezone
       WHERE p.id = pid AND p.status = 'active';
      IF arrival > now() THEN
        INSERT INTO public.email_outbox(recipient,subject,body,kind,event_key,event_data,next_attempt_at)
        VALUES(
          'pending@example.invalid',
          'pre_arrival',
          '',
          'routed_event',
          'pre_arrival:' || stay.id || ':' || stay.check_in_date,
          jsonb_build_object('source', stay.id, 'property', pid, 'guest', stay.primary_guest_id, 'arrival', stay.check_in_date),
          arrival
        )
        ON CONFLICT(event_key) DO NOTHING;
      END IF;
    END IF;

  ELSE
    source_id := NEW.id;
    IF TG_TABLE_NAME = 'leads' THEN
      IF NEW.kind IN ('demo','contact','trial') THEN
        topic := 'enquiry';
        -- Also queue prospect acknowledgement on demo@.
        INSERT INTO public.email_outbox(recipient,subject,body,kind,event_key,event_data,next_attempt_at)
        VALUES(
          'pending@example.invalid',
          'enquiry_ack',
          '',
          'routed_event',
          'enquiry_ack:' || generation,
          jsonb_build_object('source', source_id, 'generation', generation),
          now()
        )
        ON CONFLICT(event_key) DO NOTHING;
      END IF;
    ELSE
      pid := NEW.property_id;
      CASE TG_TABLE_NAME
        WHEN 'support_tickets' THEN
          IF TG_OP = 'INSERT' THEN
            topic := 'support';
            INSERT INTO public.email_outbox(recipient,subject,body,kind,event_key,event_data,next_attempt_at)
            VALUES(
              'pending@example.invalid',
              'support_ack',
              '',
              'routed_event',
              'support_ack:' || generation,
              jsonb_build_object('source', source_id, 'property', pid, 'generation', generation),
              now()
            )
            ON CONFLICT(event_key) DO NOTHING;
          ELSIF TG_OP = 'UPDATE' AND NEW.status IS DISTINCT FROM OLD.status THEN
            topic := 'support_update';
            generation := generation || ':' || NEW.status;
          END IF;
        WHEN 'maintenance_tickets' THEN
          IF NEW.priority IN ('high','critical') AND NEW.status NOT IN ('resolved','closed','cancelled') THEN
            topic := 'maintenance';
          END IF;
        WHEN 'subscriptions' THEN
          IF NEW.status = 'trial' AND NEW.renews_at > now() THEN
            topic := 'trial_expiring';
            due := greatest(now(), NEW.renews_at - interval '3 days');
            generation := generation || ':trial:' || extract(epoch from NEW.renews_at);
          ELSIF NEW.status = 'active' AND NEW.renews_at > now() THEN
            topic := 'renewal';
            due := greatest(now(), NEW.renews_at - interval '7 days');
            generation := generation || ':' || extract(epoch from NEW.renews_at);
          END IF;
        WHEN 'saas_subscription_invoices' THEN
          IF NEW.status = 'open' THEN topic := 'invoice';
          ELSIF NEW.status = 'past_due' THEN topic := 'payment_failed';
          ELSIF NEW.status = 'paid' AND NEW.paid_at IS NOT NULL THEN topic := 'subscription_receipt';
          END IF;
        WHEN 'payment_intents' THEN
          IF NEW.status = 'captured' AND NEW.captured_minor > 0 AND NEW.provider = 'manual_property' THEN
            topic := 'receipt';
            -- Internal payment notification alongside guest receipt.
            INSERT INTO public.email_outbox(recipient,subject,body,kind,event_key,event_data,next_attempt_at)
            VALUES(
              'pending@example.invalid',
              'internal_payment_alert',
              '',
              'routed_event',
              'internal_payment_alert:' || generation,
              jsonb_build_object('source', source_id, 'property', pid, 'generation', generation),
              now()
            )
            ON CONFLICT(event_key) DO NOTHING;
          END IF;
        WHEN 'refunds' THEN
          IF NEW.status = 'succeeded' THEN topic := 'refund'; END IF;
      END CASE;
    END IF;
  END IF;

  IF topic IS NOT NULL THEN
    INSERT INTO public.email_outbox(recipient,subject,body,kind,event_key,event_data,next_attempt_at)
    VALUES(
      'pending@example.invalid',
      topic,
      '',
      'routed_event',
      topic || ':' || generation,
      jsonb_build_object('source', source_id, 'property', pid, 'guest', stay.primary_guest_id, 'generation', generation),
      due
    )
    ON CONFLICT(event_key) DO NOTHING;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION stay_private.queue_mail_event() FROM PUBLIC;

-- Fire support_update when ticket status changes.
DROP TRIGGER IF EXISTS support_update_mail ON public.support_tickets;
CREATE TRIGGER support_update_mail
  AFTER UPDATE OF status ON public.support_tickets
  FOR EACH ROW EXECUTE FUNCTION stay_private.queue_mail_event();

-- Replace mail_context to return persisted hotel branding & resolve new topics.
CREATE OR REPLACE FUNCTION stay_private.mail_context(job uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE
  data jsonb;
  topic text;
  sid uuid;
  pid uuid;
  rid uuid;
  stay public.reservations%ROWTYPE;
  hotel public.properties%ROWTYPE;
  owner_email text;
  guest_email text;
  lead_email text;
  details jsonb := '{}'::jsonb;
  branding jsonb := '{}'::jsonb;
BEGIN
  SELECT event_data, subject INTO data, topic FROM public.email_outbox
   WHERE id = job AND kind = 'routed_event' AND status = 'queued' AND next_attempt_at <= clock_timestamp();
  IF NOT FOUND THEN RETURN NULL; END IF;
  sid := (data->>'source')::uuid;
  pid := (data->>'property')::uuid;

  IF topic = 'enquiry' THEN
    RETURN (SELECT jsonb_build_object('reference', id) FROM public.leads WHERE id = sid);
  ELSIF topic = 'enquiry_ack' THEN
    SELECT email INTO lead_email FROM public.leads WHERE id = sid;
    IF lead_email IS NULL OR lead_email = '' THEN RETURN NULL; END IF;
    RETURN jsonb_build_object('reference', sid, 'recipient', lead_email);
  ELSIF topic = 'support' THEN
    RETURN (SELECT jsonb_build_object('reference', id) FROM public.support_tickets WHERE id = sid AND property_id = pid);
  END IF;

  SELECT * INTO hotel FROM public.properties WHERE id = pid AND status = 'active';
  IF NOT FOUND THEN RETURN NULL; END IF;

  SELECT u.email INTO owner_email FROM public.memberships m JOIN public.users u ON u.id = m.user_id
   WHERE m.property_id = pid AND m.role = 'owner' AND u.status = 'active' AND u.email_verified_at IS NOT NULL
   ORDER BY (u.email = lower(trim(hotel.email))) DESC, m.created_at, u.id LIMIT 1;
  IF owner_email IS NULL THEN RETURN NULL; END IF;

  IF topic IN ('support_ack','support_update') THEN
    SELECT jsonb_build_object('reference', id, 'ticketStatus', status)
      INTO details FROM public.support_tickets WHERE id = sid AND property_id = pid;
    RETURN details || jsonb_build_object('recipient', owner_email, 'hotel', hotel.name);
  ELSIF topic = 'ota_booking_alert' THEN
    SELECT * INTO stay FROM public.reservations WHERE id = sid AND property_id = pid;
    IF NOT FOUND THEN RETURN NULL; END IF;
    RETURN jsonb_build_object(
      'reference', stay.confirmation_code,
      'hotel', hotel.name,
      'recipient', owner_email,
      'otaChannel', stay.source_channel,
      'eventAction', coalesce(data->>'eventAction', 'OTA reservation'),
      'arrival', stay.check_in_date,
      'departure', stay.check_out_date
    );
  ELSIF topic = 'internal_payment_alert' THEN
    SELECT jsonb_build_object('reference', r.confirmation_code, 'amount', p.captured_minor::text, 'currency', p.currency_code)
      INTO details FROM public.payment_intents p
      JOIN public.reservations r ON r.id = p.reservation_id AND r.property_id = p.property_id
     WHERE p.id = sid AND p.property_id = pid AND p.status = 'captured' AND p.provider = 'manual_property';
    IF details IS NULL THEN RETURN NULL; END IF;
    RETURN details || jsonb_build_object('recipient', owner_email, 'hotel', hotel.name);
  ELSIF topic IN ('invoice','subscription_receipt','payment_failed','maintenance','renewal','trial_expiring') THEN
    IF topic = 'maintenance' THEN
      SELECT jsonb_build_object('reference', ticket_number) INTO details FROM public.maintenance_tickets
       WHERE id = sid AND property_id = pid AND priority IN ('high','critical') AND status NOT IN ('resolved','closed','cancelled');
    ELSIF topic IN ('renewal','trial_expiring') THEN
      SELECT jsonb_build_object('reference', plan_id, 'date', renews_at::date) INTO details FROM public.subscriptions
       WHERE id = sid AND property_id = pid AND renews_at > now();
    ELSE
      SELECT jsonb_build_object('reference', invoice_number, 'currency', currency_code, 'amount', total_minor::text, 'date', due_date)
        INTO details FROM public.saas_subscription_invoices WHERE id = sid AND property_id = pid
          AND ((topic = 'invoice' AND status IN ('open','past_due'))
            OR (topic = 'payment_failed' AND status = 'past_due')
            OR (topic = 'subscription_receipt' AND status = 'paid' AND paid_at IS NOT NULL));
    END IF;
    IF details IS NULL THEN RETURN NULL; END IF;
    RETURN details || jsonb_build_object('recipient', owner_email, 'hotel', hotel.name);
  END IF;

  -- Hotel-branded guest emails:
  IF topic = 'receipt' THEN
    SELECT reservation_id, jsonb_build_object('amount', captured_minor::text, 'currency', currency_code)
      INTO rid, details FROM public.payment_intents
     WHERE id = sid AND property_id = pid AND status = 'captured' AND provider = 'manual_property';
  ELSIF topic = 'refund' THEN
    SELECT f.reservation_id, jsonb_build_object('amount', f.amount_minor::text, 'currency', f.currency_code)
      INTO rid, details FROM public.refunds f
      JOIN public.payment_intents i ON i.id = f.payment_intent_id AND i.property_id = f.property_id AND i.reservation_id = f.reservation_id
     WHERE f.id = sid AND f.property_id = pid AND f.status = 'succeeded' AND i.provider = 'manual_property';
  ELSE
    rid := sid;
  END IF;

  SELECT * INTO stay FROM public.reservations WHERE id = rid AND property_id = pid
    AND NOT stay_private.is_ota_reservation(booking_source, source_channel);
  IF NOT FOUND OR owner_email <> lower(trim(hotel.email))
    OR (data->>'guest' IS NOT NULL AND (data->>'guest')::uuid <> stay.primary_guest_id)
    OR (topic IN ('confirmed','b2b_confirmation') AND stay.status <> 'confirmed')
    OR (topic = 'changed' AND stay.status NOT IN ('confirmed','in_house'))
    OR (topic = 'cancelled' AND stay.status <> 'cancelled')
    OR (topic = 'welcome' AND stay.status <> 'in_house')
    OR (topic = 'post_stay' AND stay.status <> 'checked_out')
    OR (topic = 'pre_arrival' AND (stay.status <> 'confirmed' OR stay.check_in_date <> (data->>'arrival')::date
      OR stay.check_in_date <= (now() AT TIME ZONE hotel.timezone)::date))
    THEN RETURN NULL; END IF;

  SELECT email_normalized INTO guest_email FROM public.guests
   WHERE id = stay.primary_guest_id AND organization_id = hotel.organization_id AND anonymized_at IS NULL
     AND merged_into_guest_id IS NULL AND vip_tier <> 'blacklisted'
     AND (date_of_birth IS NULL OR date_of_birth <= current_date - interval '18 years');
  IF guest_email IS NULL OR EXISTS (
    SELECT 1 FROM unnest(ARRAY['booking_terms','privacy_policy'] ||
      CASE WHEN topic = 'post_stay' THEN ARRAY['marketing_email'] ELSE ARRAY[]::text[] END) required(consent)
    WHERE NOT coalesce((SELECT granted FROM public.guest_consents WHERE guest_id = stay.primary_guest_id
      AND organization_id = hotel.organization_id AND (property_id = pid OR property_id IS NULL) AND consent_type = required.consent
      ORDER BY captured_at DESC, id DESC LIMIT 1), false)
  ) THEN RETURN NULL; END IF;

  branding := jsonb_strip_nulls(jsonb_build_object(
    'brandColor', hotel.brand_color,
    'logoUrl', hotel.logo_url,
    'coverPhotoUrl', hotel.cover_photo_url,
    'tagline', nullif(hotel.tagline, ''),
    'phone', nullif(hotel.phone, ''),
    'address', nullif(hotel.address, ''),
    'mapsUrl', hotel.maps_url,
    'websiteUrl', hotel.website_url,
    'socialLinks', CASE WHEN jsonb_array_length(hotel.social_links) > 0 THEN hotel.social_links ELSE NULL END,
    'checkInTime', to_char(hotel.check_in_time, 'HH24:MI'),
    'checkOutTime', to_char(hotel.check_out_time, 'HH24:MI'),
    'cancellationPolicy', nullif(hotel.cancellation_policy, ''),
    'gstin', hotel.gstin,
    'signature', nullif(hotel.email_signature, '')
  ));

  RETURN details || branding || jsonb_build_object(
    'recipient', guest_email,
    'hotel', hotel.name,
    'reply', owner_email,
    'reference', stay.confirmation_code,
    'arrival', stay.check_in_date,
    'departure', stay.check_out_date
  );
END $$;
REVOKE ALL ON FUNCTION stay_private.mail_context(uuid) FROM PUBLIC;
