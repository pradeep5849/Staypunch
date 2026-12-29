import { Pool } from "pg";
import { databaseConfig } from "../lib/database-config";

const pool = new Pool(databaseConfig("migration"));

try {
  const db = await pool.connect();
  try {
    const tablesRes = await db.query<{
      relname: string;
      relrowsecurity: boolean;
    }>(
      `SELECT c.relname, c.relrowsecurity
       FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relkind = 'r'
       ORDER BY c.relname`,
    );

    const unprotected = tablesRes.rows
      .filter((row) => !row.relrowsecurity)
      .map((row) => row.relname);
    if (unprotected.length > 0) {
      throw new Error(`Public tables missing RLS: ${unprotected.join(", ")}`);
    }

    for (const apiRole of ["anon", "authenticated", "service_role"]) {
      const roleExists = await db.query(
        "SELECT 1 FROM pg_roles WHERE rolname = $1",
        [apiRole],
      );
      if (!roleExists.rowCount) continue;
      const exposed = await db.query<{ relname: string }>(
        `SELECT c.relname
         FROM pg_class c
         JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = 'public'
           AND c.relkind = 'r'
           AND has_table_privilege($1, c.oid, 'SELECT,INSERT,UPDATE,DELETE')
         ORDER BY c.relname`,
        [apiRole],
      );
      if (exposed.rowCount && exposed.rowCount > 0) {
        throw new Error(
          `Data API role ${apiRole} has privileges on: ${exposed.rows.map((r) => r.relname).join(", ")}`,
        );
      }
    }

    const leakyFunctions = await db.query<{ proname: string }>(
      `SELECT p.proname
       FROM pg_proc p
       JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = 'public'
         AND p.prosecdef
         AND p.proname IN ('is_platform_admin', 'has_property_access', 'accept_staff_invitation')`,
    );
    if (leakyFunctions.rowCount && leakyFunctions.rowCount > 0) {
      throw new Error(
        `Privileged helper functions found in public schema: ${leakyFunctions.rows.map((r) => r.proname).join(", ")}`,
      );
    }

    const rolesRes = await db.query<{
      rolname: string;
      rolsuper: boolean;
      rolbypassrls: boolean;
    }>(
      `SELECT rolname, rolsuper, rolbypassrls
       FROM pg_roles
       WHERE rolname IN ('stay_app', 'stay_mailer')
       ORDER BY rolname`,
    );
    const rolesByName = new Map(rolesRes.rows.map((r) => [r.rolname, r]));
    for (const requiredRole of ["stay_app", "stay_mailer"]) {
      const info = rolesByName.get(requiredRole);
      if (!info) {
        throw new Error(`Expected restricted role ${requiredRole} is missing`);
      }
      if (info.rolsuper || info.rolbypassrls) {
        throw new Error(
          `Restricted role ${requiredRole} must be NOSUPERUSER NOBYPASSRLS`,
        );
      }
      const owned = await db.query(
        `SELECT 1
         FROM pg_class c
         JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname IN ('public', 'stay_private')
           AND c.relowner = (SELECT oid FROM pg_roles WHERE rolname = $1)
         LIMIT 1`,
        [requiredRole],
      );
      if (owned.rowCount) {
        throw new Error(
          `Restricted role ${requiredRole} must not own application objects`,
        );
      }
    }

    const appRequiredTables = [
      "properties",
      "room_types",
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
      "auth_factors",
      "recovery_codes",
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
    const appPrivRes = await db.query<{
      relname: string;
      can_select: boolean;
      can_insert: boolean;
    }>(
      `SELECT c.relname,
              has_table_privilege('stay_app', c.oid, 'SELECT') AS can_select,
              has_table_privilege('stay_app', c.oid, 'INSERT') AS can_insert
       FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public'
         AND c.relkind = 'r'
         AND c.relname = ANY($1::text[])`,
      [appRequiredTables],
    );
    if (appPrivRes.rows.length !== appRequiredTables.length) {
      throw new Error(
        `Expected ${appRequiredTables.length} required tables, found ${appPrivRes.rows.length}`,
      );
    }
    const missingAppPrivs = appPrivRes.rows.filter(
      (r) => !r.can_select || !r.can_insert,
    );
    if (missingAppPrivs.length > 0) {
      throw new Error(
        `stay_app missing SELECT/INSERT grants on: ${missingAppPrivs.map((r) => r.relname).join(", ")}`,
      );
    }

    const scopedPrivs = await db.query<{
      users_select: boolean;
      users_insert_email: boolean;
      outbox_insert_recipient: boolean;
      outbox_select: boolean;
    }>(
      `SELECT has_table_privilege('stay_app', 'public.users', 'SELECT') AS users_select,
              has_column_privilege('stay_app', 'public.users', 'email', 'INSERT') AS users_insert_email,
              has_column_privilege('stay_app', 'public.email_outbox', 'recipient', 'INSERT') AS outbox_insert_recipient,
              has_table_privilege('stay_app', 'public.email_outbox', 'SELECT') AS outbox_select`,
    );
    const sp = scopedPrivs.rows[0];
    if (
      !sp?.users_select ||
      !sp?.users_insert_email ||
      !sp?.outbox_insert_recipient ||
      sp?.outbox_select
    ) {
      throw new Error(
        "stay_app column-scoped grants on users/email_outbox are invalid",
      );
    }

    const expectedAppendOnlyLedgers = [
      "audit_logs",
      "inventory_movements",
      "guest_consents",
      "reservation_status_history",
      "night_audit_runs",
      "folio_line_items",
      "payment_events",
      "housekeeping_state_history",
      "linen_minibar_movements",
      "staff_task_comments",
      "tax_invoice_lines",
      "cash_bank_ledger_entries",
      "accounting_journal_batches",
      "accounting_journal_lines",
      "saas_dunning_events",
      "report_export_runs",
      "channel_inbound_webhooks",
      "channel_reconciliation_runs",
      "forecast_backtest_runs",
      "unified_inbox_messages",
      "loyalty_points_ledger",
      "pos_stock_movements",
      "pos_audit_events",
      "owner_statements_ledger",
      "risk_fraud_assessments",
    ];
    const appendOnlyCheck = await db.query<{
      relname: string;
      can_update: boolean;
      can_delete: boolean;
    }>(
      `SELECT c.relname,
              has_table_privilege('stay_app', c.oid, 'UPDATE') AS can_update,
              has_table_privilege('stay_app', c.oid, 'DELETE') AS can_delete
       FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public'
         AND c.relkind = 'r'
         AND c.relname = ANY($1::text[])`,
      [expectedAppendOnlyLedgers],
    );
    if (appendOnlyCheck.rows.length !== expectedAppendOnlyLedgers.length) {
      throw new Error(
        `Expected ${expectedAppendOnlyLedgers.length} append-only ledgers, found ${appendOnlyCheck.rows.length}`,
      );
    }
    const mutableLedger = appendOnlyCheck.rows.filter(
      (r) => r.can_update || r.can_delete,
    );
    if (mutableLedger.length > 0) {
      throw new Error(
        `Append-only tables must not allow stay_app UPDATE/DELETE: ${mutableLedger.map((r) => r.relname).join(", ")}`,
      );
    }

    const mailerLeak = await db.query<{ relname: string }>(
      `SELECT c.relname
       FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public'
         AND c.relkind = 'r'
         AND c.relname <> 'email_outbox'
         AND has_table_privilege('stay_mailer', c.oid, 'SELECT,INSERT,UPDATE,DELETE')`,
    );
    if (mailerLeak.rowCount && mailerLeak.rowCount > 0) {
      throw new Error(
        `stay_mailer has unexpected table privileges on: ${mailerLeak.rows.map((r) => r.relname).join(", ")}`,
      );
    }

    const liveProviders = await db.query<{
      ota_live: number;
      growth_live: number;
      metasearch_live: number;
      sso_live: number;
      webhooks_live: number;
      fiscal_live: number;
      iot_live: number;
      marketplace_live: number;
    }>(
      `SELECT (SELECT count(*)::int FROM public.connectivity_providers WHERE live_production_enabled = true) AS ota_live,
              (SELECT count(*)::int FROM public.growth_provider_boundaries WHERE live_production_enabled = true) AS growth_live,
              (SELECT count(*)::int FROM public.metasearch_feed_profiles WHERE live_production_enabled = true) AS metasearch_live,
              (SELECT count(*)::int FROM public.enterprise_sso_providers WHERE live_production_enabled = true) AS sso_live,
              (SELECT count(*)::int FROM public.outbound_webhook_endpoints WHERE live_production_enabled = true) AS webhooks_live,
              (SELECT count(*)::int FROM public.regional_fiscalization_connectors WHERE live_production_enabled = true) AS fiscal_live,
              (SELECT count(*)::int FROM public.iot_smart_lock_boundaries WHERE live_production_enabled = true) AS iot_live,
              (SELECT count(*)::int FROM public.marketplace_partner_apps WHERE live_production_enabled = true) AS marketplace_live`,
    );
    const lp = liveProviders.rows[0];
    if (
      (lp?.ota_live ?? 0) > 0 ||
      (lp?.growth_live ?? 0) > 0 ||
      (lp?.metasearch_live ?? 0) > 0 ||
      (lp?.sso_live ?? 0) > 0 ||
      (lp?.webhooks_live ?? 0) > 0 ||
      (lp?.fiscal_live ?? 0) > 0 ||
      (lp?.iot_live ?? 0) > 0 ||
      (lp?.marketplace_live ?? 0) > 0
    ) {
      throw new Error(
        "Live OTA, messaging/AI, metasearch/GDS, SSO, outbound webhook, fiscalization, IoT, and marketplace production boundaries must remain disabled until explicit owner approval",
      );
    }

    const registryRes = await db.query<{ total: number; released: number }>(
      `SELECT count(*)::int AS total,
              count(*) FILTER (WHERE release_state = 'released')::int AS released
       FROM public.feature_registry`,
    );
    const registry = registryRes.rows[0];
    if (!registry || registry.total < 39 || registry.released !== 0) {
      throw new Error(
        `Unexpected feature_registry state: total=${registry?.total ?? 0}, released=${registry?.released ?? -1}`,
      );
    }

    const migrationsRes = await db.query<{ name: string }>(
      "SELECT name FROM public.schema_migrations ORDER BY name ASC",
    );

    console.log(
      JSON.stringify({
        ok: true,
        publicTablesWithRls: tablesRes.rows.length,
        unprotectedPublicTables: 0,
        appendOnlyLedgersVerified: appendOnlyCheck.rows.length,
        liveExternalProvidersCount: 0,
        featureRegistryTotal: registry.total,
        featureRegistryReleased: registry.released,
        appliedMigrationsCount: migrationsRes.rows.length,
        latestMigration:
          migrationsRes.rows[migrationsRes.rows.length - 1]?.name ?? null,
      }),
    );
  } finally {
    db.release();
  }
} finally {
  await pool.end();
}
