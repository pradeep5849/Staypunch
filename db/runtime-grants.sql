-- Run after migrations as owner. Provision stay_app separately with an operator-generated secret.
-- This server login must be NOSUPERUSER NOBYPASSRLS and must not own application objects.
DO $$ BEGIN EXECUTE format('GRANT CONNECT ON DATABASE %I TO stay_app',current_database()); END $$;
REVOKE ALL ON SCHEMA stay_private FROM PUBLIC;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA stay_private FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.current_actor(),public.touch_updated_at() FROM PUBLIC;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
ALTER DEFAULT PRIVILEGES IN SCHEMA stay_private REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
GRANT USAGE ON SCHEMA public,stay_private TO stay_app;
-- Clear legacy application grants, including future-table catch-all privileges.
DO $$ DECLARE t text; r text; BEGIN FOREACH t IN ARRAY ARRAY['users','auth_identities','sessions','auth_tokens','roles','permissions','role_permissions','organizations','properties','memberships','room_types','rooms','amenities','plans','subscriptions','feature_registry','feature_entitlements','property_entitlements','leads','support_tickets','ticket_messages','ota_providers','integration_connections','audit_logs','platform_settings','staff_invitations','rate_limits','email_outbox','schema_migrations','auth_factors','auth_challenges','recovery_codes','brands','buildings','floors','property_images','inventory_units','inventory_unit_links','ota_room_mappings','inventory_calendar','inventory_allotments','inventory_blocks','inventory_holds','inventory_unit_nights','overbooking_authorizations','inventory_movements','rate_plans','rate_rules','rate_restrictions','tax_rules','packages','package_components','rate_override_requests','ota_rate_mappings','guests','guest_consents','guest_notes','registration_card_templates','guest_registration_cards','promo_codes','group_bookings','reservations','reservation_rooms','reservation_guests','reservation_status_history','waitlist_entries','front_desk_shifts','front_desk_incidents','lost_and_found_items','night_audit_runs','folios','payment_intents','refunds','folio_line_items','payment_events','booking_outbox_events'] LOOP
 EXECUTE format('REVOKE ALL ON public.%I FROM stay_app',t);
 EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC',t);
 FOR r IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role') LOOP
  EXECUTE format('REVOKE ALL ON public.%I FROM %I',t,r);
 END LOOP;
 END LOOP;
 FOR r IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role') LOOP
  EXECUTE format('REVOKE ALL ON SEQUENCE public.audit_logs_id_seq FROM %I',r);
  EXECUTE format('REVOKE ALL ON SEQUENCE public.inventory_movements_id_seq FROM %I',r);
  EXECUTE format('REVOKE ALL ON SEQUENCE public.guest_consents_id_seq FROM %I',r);
  EXECUTE format('REVOKE ALL ON SEQUENCE public.reservation_status_history_id_seq FROM %I',r);
  EXECUTE format('REVOKE ALL ON SEQUENCE public.night_audit_runs_id_seq FROM %I',r);
  EXECUTE format('REVOKE ALL ON SEQUENCE public.folio_line_items_id_seq FROM %I',r);
  EXECUTE format('REVOKE ALL ON SEQUENCE public.payment_events_id_seq FROM %I',r);
  EXECUTE format('REVOKE ALL ON SEQUENCE public.booking_outbox_events_id_seq FROM %I',r);
  EXECUTE format('REVOKE ALL ON ALL FUNCTIONS IN SCHEMA stay_private FROM %I',r);
  EXECUTE format('REVOKE ALL ON SCHEMA stay_private FROM %I',r);
  EXECUTE format('REVOKE ALL ON FUNCTION public.current_actor(),public.touch_updated_at(),public.prevent_ledger_mutation(),public.prevent_consent_mutation(),public.prevent_booking_source_mutation(),public.prevent_reservation_history_mutation(),public.prevent_night_audit_mutation(),public.prevent_folio_mutation(),public.prevent_payment_event_mutation() FROM %I',r);
  EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM %I',r);
  EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM %I',r);
  EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM %I',r);
 END LOOP;
END $$;
GRANT SELECT ON users,auth_identities,sessions,auth_tokens,roles,permissions,role_permissions,organizations,properties,memberships,room_types,rooms,amenities,plans,subscriptions,feature_registry,feature_entitlements,property_entitlements,leads,support_tickets,ticket_messages,ota_providers,integration_connections,audit_logs,platform_settings,staff_invitations,rate_limits,brands,buildings,floors,property_images,inventory_units,inventory_unit_links,ota_room_mappings,inventory_calendar,inventory_allotments,inventory_blocks,inventory_holds,inventory_unit_nights,overbooking_authorizations,inventory_movements,rate_plans,rate_rules,rate_restrictions,tax_rules,packages,package_components,rate_override_requests,ota_rate_mappings,guests,guest_consents,guest_notes,registration_card_templates,guest_registration_cards,promo_codes,group_bookings,reservations,reservation_rooms,reservation_guests,reservation_status_history,waitlist_entries,front_desk_shifts,front_desk_incidents,lost_and_found_items,night_audit_runs,folios,payment_intents,refunds,folio_line_items,payment_events,booking_outbox_events TO stay_app;
GRANT INSERT(id,email,name,password_hash) ON users TO stay_app;
GRANT UPDATE(password_hash,status,email_verified_at,updated_at) ON users TO stay_app;
GRANT INSERT ON auth_identities,sessions,auth_tokens,organizations,properties,memberships,room_types,rooms,amenities,subscriptions,feature_entitlements,property_entitlements,leads,support_tickets,ticket_messages,staff_invitations,rate_limits,audit_logs,brands,buildings,floors,property_images,inventory_units,inventory_unit_links,ota_room_mappings,inventory_calendar,inventory_allotments,inventory_blocks,inventory_holds,inventory_unit_nights,overbooking_authorizations,inventory_movements,rate_plans,rate_rules,rate_restrictions,tax_rules,packages,package_components,rate_override_requests,ota_rate_mappings,guests,guest_consents,guest_notes,registration_card_templates,guest_registration_cards,promo_codes,group_bookings,reservations,reservation_rooms,reservation_guests,reservation_status_history,waitlist_entries,front_desk_shifts,front_desk_incidents,lost_and_found_items,night_audit_runs,folios,payment_intents,refunds,folio_line_items,payment_events,booking_outbox_events TO stay_app;
GRANT UPDATE ON properties,room_types,rooms,plans,subscriptions,feature_registry,feature_entitlements,property_entitlements,leads,support_tickets,platform_settings,rate_limits,brands,buildings,floors,property_images,inventory_units,ota_room_mappings,inventory_calendar,inventory_allotments,inventory_blocks,inventory_holds,inventory_unit_nights,overbooking_authorizations,rate_plans,rate_rules,rate_restrictions,tax_rules,packages,package_components,rate_override_requests,ota_rate_mappings,guests,guest_notes,registration_card_templates,guest_registration_cards,promo_codes,group_bookings,reservations,reservation_rooms,waitlist_entries,front_desk_shifts,front_desk_incidents,lost_and_found_items,folios,payment_intents,refunds,booking_outbox_events TO stay_app;
GRANT INSERT ON plans TO stay_app;
GRANT DELETE ON sessions,auth_tokens,amenities,brands,buildings,floors,property_images,inventory_units,inventory_unit_links,ota_room_mappings,rate_rules,rate_restrictions,package_components,ota_rate_mappings,guest_notes,registration_card_templates,promo_codes,reservation_guests,waitlist_entries TO stay_app;
GRANT INSERT(recipient,subject,body,kind) ON email_outbox TO stay_app;
REVOKE ALL ON SEQUENCE audit_logs_id_seq,inventory_movements_id_seq,guest_consents_id_seq,reservation_status_history_id_seq,night_audit_runs_id_seq,folio_line_items_id_seq,payment_events_id_seq,booking_outbox_events_id_seq FROM PUBLIC;
GRANT USAGE,SELECT ON SEQUENCE audit_logs_id_seq,inventory_movements_id_seq,guest_consents_id_seq,reservation_status_history_id_seq,night_audit_runs_id_seq,folio_line_items_id_seq,payment_events_id_seq,booking_outbox_events_id_seq TO stay_app;
GRANT EXECUTE ON FUNCTION public.current_actor(),stay_private.is_platform_admin(),stay_private.has_property_access(uuid),stay_private.has_organization_access(uuid),stay_private.accept_staff_invitation(text,uuid) TO stay_app;
