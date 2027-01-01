-- No backfill. New events are opt-in per application transaction.
ALTER TABLE public.email_outbox
  ADD COLUMN event_key text UNIQUE,
  ADD COLUMN event_data jsonb,
  DROP CONSTRAINT email_outbox_kind_check,
  ADD CONSTRAINT email_outbox_kind_check CHECK(kind IN
    ('verification','password_reset','staff_invitation','account_notification',
     'booking_confirmation','reservation_cancellation','routed_event')),
  ADD CONSTRAINT mail_event_source CHECK (
    (kind='routed_event' AND event_key IS NOT NULL AND event_data IS NOT NULL)
    OR (kind<>'routed_event' AND event_key IS NULL AND event_data IS NULL));

-- Only triggers can set event_data. The web role retains its four existing insert columns.
CREATE FUNCTION stay_private.queue_mail_event() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE
  topic text;
  due timestamptz := now();
  source_id uuid;
  pid uuid;
  stay public.reservations%ROWTYPE;
  arrival timestamptz;
  generation text := NEW.id::text;
BEGIN
  IF current_setting('app.mail_events', true) IS DISTINCT FROM 'on' THEN RETURN NEW; END IF;
  IF TG_TABLE_NAME='reservation_status_history' THEN
    SELECT * INTO stay FROM public.reservations WHERE id=NEW.reservation_id AND property_id=NEW.property_id;
    IF NOT FOUND OR stay.booking_source NOT IN ('direct_web','direct_widget','phone','walk_in')
       OR stay.source_channel <> 'direct' THEN RETURN NEW; END IF;
    source_id := stay.id;
    pid := stay.property_id;
    IF NEW.event_type IN ('modify','upgrade','room_move') AND stay.status IN ('confirmed','in_house') THEN
      topic := 'changed';
    ELSIF NEW.event_type IN ('created','reinstate','status_change') AND NEW.to_status='confirmed' THEN
      topic := 'confirmed';
    ELSIF NEW.event_type='status_change' AND NEW.to_status='cancelled' THEN
      topic := 'cancelled';
    ELSIF NEW.event_type='status_change' AND NEW.to_status='checked_out' THEN
      topic := 'post_stay';
      due := now()+interval '1 day';
    END IF;
    IF topic IN ('confirmed','changed') AND stay.status='confirmed' THEN
      SELECT (stay.check_in_date-1+time '09:00') AT TIME ZONE z.name INTO arrival
        FROM public.properties p JOIN pg_catalog.pg_timezone_names z ON z.name=p.timezone WHERE p.id=pid;
      IF arrival>now() THEN
        INSERT INTO public.email_outbox(recipient,subject,body,kind,event_key,event_data,next_attempt_at)
          VALUES ('pending@example.invalid','pre_arrival','','routed_event',
            'arrival:'||source_id||':'||stay.check_in_date,
            jsonb_build_object('source',source_id,'property',pid,'arrival',stay.check_in_date,'guest',stay.primary_guest_id),arrival)
          ON CONFLICT(event_key) DO NOTHING;
      END IF;
    END IF;
  ELSE
    source_id := NEW.id;
    IF TG_TABLE_NAME='leads' THEN
      IF NEW.kind IN ('demo','contact','trial') THEN topic := 'enquiry'; END IF;
    ELSE
      pid := NEW.property_id;
      CASE TG_TABLE_NAME
        WHEN 'support_tickets' THEN topic := 'support';
        WHEN 'maintenance_tickets' THEN
          IF NEW.priority IN ('high','critical') AND NEW.status NOT IN ('resolved','closed','cancelled') THEN topic:='maintenance'; END IF;
        WHEN 'subscriptions' THEN
          IF NEW.status IN ('active','trial') AND NEW.renews_at>now() THEN
            topic:='renewal';
            due:=greatest(now(),NEW.renews_at-interval '7 days');
            generation:=generation||':'||extract(epoch from NEW.renews_at);
          END IF;
        WHEN 'saas_subscription_invoices' THEN
          IF NEW.status='open' THEN topic:='invoice';
          ELSIF NEW.status='paid' AND NEW.paid_at IS NOT NULL THEN topic:='subscription_receipt'; END IF;
        WHEN 'payment_intents' THEN
          IF NEW.status='captured' AND NEW.captured_minor>0 AND NEW.provider='manual_property' THEN topic:='receipt'; END IF;
        WHEN 'refunds' THEN
          IF NEW.status='succeeded' THEN topic:='refund'; END IF;
      END CASE;
    END IF;
  END IF;
  IF topic IS NOT NULL THEN
    INSERT INTO public.email_outbox(recipient,subject,body,kind,event_key,event_data,next_attempt_at)
      VALUES('pending@example.invalid',topic,'','routed_event',topic||':'||generation,
        jsonb_build_object('source',source_id,'property',pid,'guest',stay.primary_guest_id,'generation',generation),due)
      ON CONFLICT(event_key) DO NOTHING;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION stay_private.queue_mail_event() FROM PUBLIC;
CREATE TRIGGER lead_mail AFTER INSERT ON public.leads FOR EACH ROW EXECUTE FUNCTION stay_private.queue_mail_event();
CREATE TRIGGER support_mail AFTER INSERT ON public.support_tickets FOR EACH ROW EXECUTE FUNCTION stay_private.queue_mail_event();
CREATE TRIGGER operations_mail AFTER INSERT OR UPDATE OF priority ON public.maintenance_tickets FOR EACH ROW EXECUTE FUNCTION stay_private.queue_mail_event();
CREATE TRIGGER stay_mail AFTER INSERT ON public.reservation_status_history FOR EACH ROW EXECUTE FUNCTION stay_private.queue_mail_event();
CREATE TRIGGER renewal_mail AFTER INSERT OR UPDATE OF renews_at,status ON public.subscriptions FOR EACH ROW EXECUTE FUNCTION stay_private.queue_mail_event();
CREATE TRIGGER invoice_mail AFTER INSERT OR UPDATE OF status ON public.saas_subscription_invoices FOR EACH ROW EXECUTE FUNCTION stay_private.queue_mail_event();
CREATE TRIGGER receipt_mail AFTER INSERT OR UPDATE OF status ON public.payment_intents FOR EACH ROW EXECUTE FUNCTION stay_private.queue_mail_event();
CREATE TRIGGER refund_mail AFTER INSERT OR UPDATE OF status ON public.refunds FOR EACH ROW EXECUTE FUNCTION stay_private.queue_mail_event();

-- Resolve just one due event. No direct grants on business tables or arbitrary lookup IDs.
CREATE FUNCTION stay_private.mail_context(job uuid) RETURNS jsonb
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
  details jsonb := '{}'::jsonb;
BEGIN
  SELECT event_data,subject INTO data,topic FROM public.email_outbox
   WHERE id=job AND kind='routed_event' AND status='queued' AND next_attempt_at<=clock_timestamp();
  IF NOT FOUND THEN RETURN NULL; END IF;
  sid:=(data->>'source')::uuid;
  pid:=(data->>'property')::uuid;
  IF topic='enquiry' THEN
    RETURN (SELECT jsonb_build_object('reference',id) FROM public.leads WHERE id=sid);
  ELSIF topic='support' THEN
    RETURN (SELECT jsonb_build_object('reference',id) FROM public.support_tickets WHERE id=sid AND property_id=pid);
  END IF;
  SELECT * INTO hotel FROM public.properties WHERE id=pid AND status='active';
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT u.email INTO owner_email FROM public.memberships m JOIN public.users u ON u.id=m.user_id
    WHERE m.property_id=pid AND m.role='owner' AND u.status='active' AND u.email_verified_at IS NOT NULL
    ORDER BY (u.email=lower(trim(hotel.email))) DESC,m.created_at,u.id LIMIT 1;
  IF owner_email IS NULL THEN RETURN NULL; END IF;
  IF topic IN ('invoice','subscription_receipt','maintenance','renewal') THEN
    IF topic='maintenance' THEN
      SELECT jsonb_build_object('reference',ticket_number) INTO details FROM public.maintenance_tickets
       WHERE id=sid AND property_id=pid AND priority IN ('high','critical') AND status NOT IN ('resolved','closed','cancelled');
    ELSIF topic='renewal' THEN
      SELECT jsonb_build_object('reference',plan_id,'date',renews_at::date) INTO details FROM public.subscriptions
       WHERE id=sid AND property_id=pid AND status IN ('active','trial') AND renews_at>now()
        AND sid||':'||extract(epoch from renews_at)=data->>'generation';
    ELSE
      SELECT jsonb_build_object('reference',invoice_number,'currency',currency_code,'amount',total_minor::text,'date',due_date)
        INTO details FROM public.saas_subscription_invoices WHERE id=sid AND property_id=pid
          AND ((topic='invoice' AND status IN ('open','past_due')) OR (topic='subscription_receipt' AND status='paid' AND paid_at IS NOT NULL));
    END IF;
    RETURN details||jsonb_build_object('recipient',owner_email,'hotel',hotel.name);
  END IF;
  IF topic='receipt' THEN
    SELECT reservation_id,jsonb_build_object('amount',captured_minor::text,'currency',currency_code)
      INTO rid,details FROM public.payment_intents WHERE id=sid AND property_id=pid AND status='captured' AND provider='manual_property';
  ELSIF topic='refund' THEN
    SELECT f.reservation_id,jsonb_build_object('amount',f.amount_minor::text,'currency',f.currency_code)
      INTO rid,details FROM public.refunds f JOIN public.payment_intents i ON i.id=f.payment_intent_id AND i.property_id=f.property_id AND i.reservation_id=f.reservation_id
      WHERE f.id=sid AND f.property_id=pid AND f.status='succeeded' AND i.provider='manual_property';
  ELSE rid:=sid;
  END IF;
  SELECT * INTO stay FROM public.reservations WHERE id=rid AND property_id=pid
    AND booking_source IN ('direct_web','direct_widget','phone','walk_in') AND source_channel='direct'
    AND NOT EXISTS (SELECT 1 FROM public.external_reservation_refs WHERE reservation_id=rid AND property_id=pid);
  IF NOT FOUND OR owner_email<>lower(trim(hotel.email))
    OR (data->>'guest' IS NOT NULL AND (data->>'guest')::uuid<>stay.primary_guest_id)
    OR (topic='confirmed' AND stay.status<>'confirmed')
    OR (topic='changed' AND stay.status NOT IN ('confirmed','in_house'))
    OR (topic='cancelled' AND stay.status<>'cancelled')
    OR (topic='post_stay' AND stay.status<>'checked_out')
    OR (topic='pre_arrival' AND (stay.status<>'confirmed' OR stay.check_in_date<>(data->>'arrival')::date
      OR stay.check_in_date<=(now() AT TIME ZONE hotel.timezone)::date))
    THEN RETURN NULL; END IF;
  SELECT email_normalized INTO guest_email FROM public.guests
    WHERE id=stay.primary_guest_id AND organization_id=hotel.organization_id AND anonymized_at IS NULL
      AND merged_into_guest_id IS NULL AND vip_tier<>'blacklisted'
      AND (date_of_birth IS NULL OR date_of_birth<=current_date-interval '18 years');
  IF guest_email IS NULL OR EXISTS (
    SELECT 1 FROM unnest(ARRAY['booking_terms','privacy_policy'] ||
      CASE WHEN topic='post_stay' THEN ARRAY['marketing_email'] ELSE ARRAY[]::text[] END) required(consent)
    WHERE NOT coalesce((SELECT granted FROM public.guest_consents WHERE guest_id=stay.primary_guest_id
      AND organization_id=hotel.organization_id AND (property_id=pid OR property_id IS NULL) AND consent_type=required.consent
      ORDER BY captured_at DESC,id DESC LIMIT 1),false)
  ) THEN RETURN NULL; END IF;
  RETURN details||jsonb_build_object('recipient',guest_email,'hotel',hotel.name,'reply',owner_email,
    'reference',stay.confirmation_code,'arrival',stay.check_in_date,'departure',stay.check_out_date);
END $$;
REVOKE ALL ON FUNCTION stay_private.mail_context(uuid) FROM PUBLIC;
