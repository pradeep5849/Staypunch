import { Pool } from "pg";
import { databaseConfig } from "../lib/database-config";
const pool = new Pool(databaseConfig("runtime"));
try {
  const db = await pool.connect();
  try {
    const role = (
      await db.query(
        "SELECT rolsuper,rolbypassrls FROM pg_roles WHERE rolname=current_user",
      )
    ).rows[0];
    if (role.rolsuper || role.rolbypassrls)
      throw new Error("Runtime role must not be superuser or bypass RLS");
    const owner = (
      await db.query(
        "SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname IN ('public','stay_private') AND c.relowner=(SELECT oid FROM pg_roles WHERE rolname=current_user) LIMIT 1",
      )
    ).rowCount;
    if (owner) throw new Error("Runtime role must not own application objects");
    const requiredTables = [
      "users",
      "sessions",
      "auth_tokens",
      "organizations",
      "properties",
      "memberships",
      "room_types",
      "rooms",
      "amenities",
      "subscriptions",
      "support_tickets",
      "ticket_messages",
      "email_outbox",
      "auth_factors",
      "schema_migrations",
      "brands",
      "buildings",
      "floors",
      "property_images",
      "inventory_units",
      "inventory_unit_links",
      "ota_room_mappings",
      "inventory_calendar",
      "inventory_allotments",
      "inventory_blocks",
      "inventory_holds",
      "inventory_unit_nights",
      "overbooking_authorizations",
      "inventory_movements",
      "rate_plans",
      "rate_rules",
      "rate_restrictions",
      "tax_rules",
      "packages",
      "package_components",
      "rate_override_requests",
      "ota_rate_mappings",
      "guests",
      "guest_consents",
      "guest_notes",
      "registration_card_templates",
      "guest_registration_cards",
      "promo_codes",
      "group_bookings",
      "reservations",
      "reservation_rooms",
      "reservation_guests",
      "reservation_status_history",
      "waitlist_entries",
      "front_desk_shifts",
      "front_desk_incidents",
      "lost_and_found_items",
      "night_audit_runs",
      "folios",
      "payment_intents",
      "refunds",
      "folio_line_items",
      "payment_events",
      "booking_outbox_events",
      "housekeeping_tasks",
      "housekeeping_state_history",
      "maintenance_assets",
      "maintenance_tickets",
      "linen_minibar_items",
      "linen_minibar_movements",
      "guest_service_tokens",
      "guest_service_requests",
      "staff_task_comments",
      "corporate_accounts",
      "city_ledger_entries",
      "tax_invoices",
      "tax_invoice_lines",
      "payment_links",
      "payment_disputes",
      "cash_bank_ledger_entries",
      "vendor_expenses",
      "agent_commissions",
      "accounting_journal_batches",
      "accounting_journal_lines",
      "saas_subscription_invoices",
      "saas_dunning_events",
      "report_definitions",
      "report_export_runs",
      "ota_channels",
      "connectivity_providers",
      "property_channel_routes",
      "provider_credentials",
      "channel_room_mappings",
      "channel_rate_mappings",
      "channel_commercial_rules",
      "external_reservation_refs",
      "channel_sync_outbox",
      "channel_inbound_webhooks",
      "channel_route_migrations",
      "channel_reconciliation_runs",
      "channel_commission_payouts",
      "revenue_budgets",
      "local_demand_events",
      "competitor_rate_snapshots",
      "dynamic_pricing_rules",
      "rate_recommendations",
      "forecast_backtest_runs",
      "growth_provider_boundaries",
      "guest_message_templates",
      "guest_journeys",
      "unified_inbox_threads",
      "unified_inbox_messages",
      "guest_reviews_surveys",
      "loyalty_programs",
      "loyalty_accounts",
      "loyalty_points_ledger",
      "property_knowledge_base",
      "digital_checkin_submissions",
      "contracted_partner_rates",
      "metasearch_feed_profiles",
      "price_parity_checks",
      "marketing_campaigns",
      "abandoned_booking_carts",
      "property_website_pages",
      "ota_content_localizations",
      "group_sales_leads",
      "pos_outlets",
      "pos_tables",
      "pos_menu_items",
      "meal_plan_entitlements",
      "pos_orders",
      "pos_order_items",
      "kitchen_order_tickets",
      "pos_stock_movements",
      "pos_audit_events",
      "activity_resources",
      "activity_bookings",
      "banquet_venues",
      "banquet_events",
      "banquet_event_orders",
      "concierge_itinerary_items",
      "owner_portal_accounts",
      "owner_statements_ledger",
      "enterprise_sso_providers",
      "custom_rbac_roles",
      "public_api_clients",
      "outbound_webhook_endpoints",
      "franchise_brand_standards",
      "regional_fiscalization_connectors",
      "iot_smart_lock_boundaries",
      "risk_fraud_assessments",
      "marketplace_partner_apps",
    ];
    const tables = (
      await db.query(
        "SELECT c.relname,c.relrowsecurity FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r' AND c.relname=ANY($1::text[])",
        [requiredTables],
      )
    ).rows;
    if (
      tables.length !== requiredTables.length ||
      tables.some((t) => !t.relrowsecurity)
    )
      throw new Error("Required tables or RLS protections are missing");
    for (const role of ["anon", "authenticated", "service_role"]) {
      if (
        !(await db.query("SELECT 1 FROM pg_roles WHERE rolname=$1", [role]))
          .rowCount
      )
        continue;
      const exposed = await db.query(
        "SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r' AND c.relname=ANY($2::text[]) AND has_table_privilege($1,c.oid,'SELECT,INSERT,UPDATE,DELETE') LIMIT 1",
        [role, tables.map((t) => t.relname)],
      );
      if (exposed.rowCount)
        throw new Error("A Data API role has application table privileges");
    }
    const functions = (
      await db.query(
        "SELECT p.oid FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.prosecdef AND p.proname IN ('is_platform_admin','has_property_access','accept_staff_invitation')",
      )
    ).rows;
    if (functions.length)
      throw new Error("Privileged helpers must not be in the exposed schema");
    console.log(
      "Database readiness checks passed. This checks the configured PostgreSQL boundary, not production hosting or email delivery.",
    );
  } finally {
    db.release();
  }
} finally {
  await pool.end();
}
