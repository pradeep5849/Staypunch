import {
  AccountSecurity,
  VerificationNotice,
} from "../../../components/account-security";
import { redirect, notFound } from "next/navigation";
import Link from "next/link";
import {
  actor,
  canCustomRoleAccess,
  propertyAccess,
  type CustomRoleRecord,
} from "../../../lib/security";
import { transaction } from "../../../lib/db";
import { modules } from "../../../lib/modules";
import {
  getModuleVisibility,
  getModuleVisibilitySummary,
} from "../../../lib/module-visibility";
import {
  formatMinorCurrency,
  listIso4217Currencies,
} from "../../../lib/global/currency";
import { listIanaTimeZones } from "../../../lib/global/time";
import {
  CATEGORY_KINDS,
  INVENTORY_MODES,
  PROPERTY_TEMPLATES,
  PROPERTY_TYPES,
  UNIT_KINDS,
} from "../../../lib/s1b/property-model";
import { GlobalOnboardingSetup } from "../../../components/s1b-workspace-tools";
import {
  S2FrontDeskWorkbench,
  S2GuestWorkbench,
  S2ReservationWorkbench,
} from "../../../components/s2-workspace-tools";
import {
  S3AccountingWorkbench,
  S3HousekeepingWorkbench,
  S3MaintenanceWorkbench,
  S3ReportsWorkbench,
} from "../../../components/s3-workspace-tools";
import { S4ChannelManagerWorkbench } from "../../../components/s4-workspace-tools";
import {
  S5GrowthDistributionWorkbench,
  S5MessagingLoyaltyWorkbench,
  S5RevenueWorkbench,
} from "../../../components/s5-workspace-tools";
import {
  S6ActivitiesOwnerWorkbench,
  S6BanquetsEventsWorkbench,
  S6EnterpriseSecurityApiWorkbench,
  S6PosKitchenWorkbench,
} from "../../../components/s6-workspace-tools";
import {
  S7InventoryCalendarTools,
  S7PropertyManagementTools,
  S7RatesPricingTools,
  S7RoomsManagementTools,
} from "../../../components/s7-setup-tools";
import {
  S7AccountingGstTools,
  S7FrontDeskTools,
  S7GrowthChannelsEnterpriseTools,
  S7GuestsTools,
  S7HousekeepingTools,
  S7MessagingTools,
  S7PosDiningTools,
  S7ReservationsFolioTools,
} from "../../../components/s7-operations-tools";
import { S7StaffManagementTools } from "../../../components/s7-staff-tools";
import { MfaSettingsCard } from "../../../components/mfa-settings-card";
import { getArApAgingSummary } from "../../../lib/s3/accounting-gst-service";
import {
  getDailyManagerReport,
  getOwnerMultiPropertyRollup,
} from "../../../lib/s3/reports-service";
import { getChannelSyncHealthSummary } from "../../../lib/s4/sync-engine";
import { computeRevenueIntelligenceSnapshot } from "../../../lib/s5/revenue-intelligence";
import { getGuestGrowthOverview } from "../../../lib/s5/guest-growth-service";
import { getDistributionGrowthOverview } from "../../../lib/s5/distribution-growth-service";
import { getPosKitchenOverview } from "../../../lib/s6/pos-kitchen-service";
import { getActivitiesBanquetsOverview } from "../../../lib/s6/activities-banquets-service";
import { getEnterpriseSecurityApiOverview } from "../../../lib/s6/enterprise-security-api-service";
import { Workspace } from "../../../components/workspace";
import { PageTitle, Panel, Empty, Badge } from "../../../components/ui";
import { Form, Field, Select, Textarea } from "../../../components/forms";
export const dynamic = "force-dynamic";
export default async function Customer({
  params,
  searchParams,
}: {
  params: Promise<{ section?: string[] }>;
  searchParams: Promise<{ property?: string }>;
}) {
  const u = await actor();
  if (!u) redirect("/login");
  const section = (await params).section?.[0] ?? "dashboard";
  if (
    ![
      "dashboard",
      "property",
      "rooms",
      "inventory",
      "rates",
      "channels",
      "reservations",
      "guests",
      "front-desk",
      "housekeeping",
      "maintenance",
      "accounting",
      "reports",
      "revenue",
      "messaging",
      "growth",
      "pos",
      "activities",
      "banquets",
      "enterprise",
      "staff",
      "subscription",
      "modules",
      "support",
      "settings",
    ].includes(section)
  )
    notFound();
  const selected = (await searchParams).property;
  const data = await transaction(u.id, async (db) => {
    const memberProperties = (
      await db.query(
        "SELECT p.*,m.role,to_char(p.current_business_date,'YYYY-MM-DD') AS business_date_iso FROM properties p JOIN memberships m ON m.property_id=p.id WHERE m.user_id=$1 ORDER BY p.created_at",
        [u.id],
      )
    ).rows;
    let properties = memberProperties;
    if (u.platform_role === "super_admin") {
      const inspected = (
        await db.query(
          "SELECT p.*,'platform_inspector'::text AS role,to_char(p.current_business_date,'YYYY-MM-DD') AS business_date_iso FROM properties p ORDER BY p.created_at DESC LIMIT 50",
        )
      ).rows;
      const seen = new Set(memberProperties.map((r) => r.id));
      const extras = inspected.filter((r) => !seen.has(r.id));
      for (const row of extras) seen.add(row.id);
      if (
        selected &&
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
          selected,
        ) &&
        !seen.has(selected)
      ) {
        const direct = (
          await db.query(
            "SELECT p.*,'platform_inspector'::text AS role,to_char(p.current_business_date,'YYYY-MM-DD') AS business_date_iso FROM properties p WHERE p.id=$1",
            [selected],
          )
        ).rows[0];
        if (direct) extras.unshift(direct);
      }
      properties = [...memberProperties, ...extras];
    }
    const p = properties.find((p) => p.id === selected) ?? properties[0];
    if (!p) return null;
    await propertyAccess(db, u, p.id, "property.read");
    const rooms = (
      await db.query(
        "SELECT * FROM room_types WHERE property_id=$1 ORDER BY name",
        [p.id],
      )
    ).rows;
    const schemaFlags = (
      await db.query(
        `SELECT to_regclass('public.inventory_units') IS NOT NULL AS has_s1b1,
                to_regclass('public.inventory_blocks') IS NOT NULL AS has_s1b2,
                to_regclass('public.rate_plans') IS NOT NULL AS has_s1b3,
                to_regclass('public.guests') IS NOT NULL AS has_s21,
                to_regclass('public.reservations') IS NOT NULL AS has_s22,
                to_regclass('public.folios') IS NOT NULL AS has_s23,
                to_regclass('public.housekeeping_tasks') IS NOT NULL AS has_s31,
                to_regclass('public.tax_invoices') IS NOT NULL AS has_s32,
                to_regclass('public.report_definitions') IS NOT NULL AS has_s33,
                to_regclass('public.property_channel_routes') IS NOT NULL AS has_s41,
                to_regclass('public.revenue_budgets') IS NOT NULL AS has_s51,
                to_regclass('public.growth_provider_boundaries') IS NOT NULL AS has_s52,
                to_regclass('public.contracted_partner_rates') IS NOT NULL AS has_s53,
                to_regclass('public.pos_outlets') IS NOT NULL AS has_s61,
                to_regclass('public.activity_resources') IS NOT NULL AS has_s62,
                to_regclass('public.enterprise_sso_providers') IS NOT NULL AS has_s63`,
      )
    ).rows[0];
    const units = schemaFlags.has_s1b1
      ? (
          await db.query(
            "SELECT u.*,rt.name AS room_type_name FROM inventory_units u JOIN room_types rt ON rt.id=u.room_type_id WHERE u.property_id=$1 ORDER BY u.unit_code LIMIT 100",
            [p.id],
          )
        ).rows
      : [];
    const buildings = schemaFlags.has_s1b1
      ? (
          await db.query(
            "SELECT * FROM buildings WHERE property_id=$1 ORDER BY sort_order,name",
            [p.id],
          )
        ).rows
      : [];
    const propertyImages =
      schemaFlags.has_s1b1 && section === "property"
        ? (
            await db.query(
              "SELECT id,room_type_id,url,alt_text,is_primary,sort_order FROM property_images WHERE property_id=$1 ORDER BY is_primary DESC, sort_order, created_at DESC LIMIT 60",
              [p.id],
            )
          ).rows
        : [];
    const brands =
      schemaFlags.has_s1b1 && section === "property"
        ? (
            await db.query(
              "SELECT id,name,code,default_locale FROM brands WHERE organization_id=$1 ORDER BY name",
              [p.organization_id],
            )
          ).rows
        : [];
    const floors =
      schemaFlags.has_s1b1 && section === "property"
        ? (
            await db.query(
              "SELECT f.id,f.building_id,b.name AS building_name,f.label,f.level_number FROM floors f JOIN buildings b ON b.id=f.building_id WHERE f.property_id=$1 ORDER BY b.sort_order,f.level_number",
              [p.id],
            )
          ).rows
        : [];
    const unitLinks =
      schemaFlags.has_s1b1 && section === "rooms"
        ? (
            await db.query(
              "SELECT id,parent_unit_id,child_unit_id,link_type FROM inventory_unit_links WHERE property_id=$1 ORDER BY created_at DESC LIMIT 100",
              [p.id],
            )
          ).rows
        : [];
    const blocks = schemaFlags.has_s1b2
      ? (
          await db.query(
            "SELECT b.*,rt.name AS room_type_name,to_char(b.start_date,'YYYY-MM-DD') AS start_iso,to_char(b.end_date,'YYYY-MM-DD') AS end_iso FROM inventory_blocks b JOIN room_types rt ON rt.id=b.room_type_id WHERE b.property_id=$1 ORDER BY b.created_at DESC LIMIT 30",
            [p.id],
          )
        ).rows
      : [];
    const allotments = schemaFlags.has_s1b2
      ? (
          await db.query(
            "SELECT a.*,rt.name AS room_type_name,to_char(a.start_date,'YYYY-MM-DD') AS start_iso,to_char(a.end_date,'YYYY-MM-DD') AS end_iso,to_char(a.release_date,'YYYY-MM-DD') AS release_iso FROM inventory_allotments a JOIN room_types rt ON rt.id=a.room_type_id WHERE a.property_id=$1 ORDER BY a.created_at DESC LIMIT 30",
            [p.id],
          )
        ).rows
      : [];
    const ratePlans = schemaFlags.has_s1b3
      ? (
          await db.query(
            "SELECT rp.*,rt.name AS room_type_name FROM rate_plans rp JOIN room_types rt ON rt.id=rp.room_type_id WHERE rp.property_id=$1 ORDER BY rp.code",
            [p.id],
          )
        ).rows
      : [];
    const rateRules =
      schemaFlags.has_s1b3 && section === "rates"
        ? (
            await db.query(
              "SELECT id,rate_plan_id,rule_type,name,to_char(start_date,'YYYY-MM-DD') AS start_iso,to_char(end_date,'YYYY-MM-DD') AS end_iso,adjustment_mode,adjustment_value FROM rate_rules WHERE property_id=$1 AND is_active=true ORDER BY start_date DESC LIMIT 60",
              [p.id],
            )
          ).rows
        : [];
    const rateRestrictions =
      schemaFlags.has_s1b3 && section === "rates"
        ? (
            await db.query(
              "SELECT id,room_type_id,to_char(start_date,'YYYY-MM-DD') AS start_iso,to_char(end_date,'YYYY-MM-DD') AS end_iso,min_stay,max_stay,closed_to_arrival,closed_to_departure,stop_sell FROM rate_restrictions WHERE property_id=$1 ORDER BY start_date DESC LIMIT 60",
              [p.id],
            )
          ).rows
        : [];
    const packages =
      schemaFlags.has_s1b3 && section === "rates"
        ? (
            await db.query(
              "SELECT id,rate_plan_id,code,name,to_char(start_date,'YYYY-MM-DD') AS start_iso,to_char(end_date,'YYYY-MM-DD') AS end_iso FROM packages WHERE property_id=$1 AND is_active=true ORDER BY code LIMIT 60",
              [p.id],
            )
          ).rows
        : [];
    const taxRules = schemaFlags.has_s1b3
      ? (
          await db.query(
            "SELECT *,to_char(effective_from,'YYYY-MM-DD') AS eff_from,to_char(effective_to,'YYYY-MM-DD') AS eff_to FROM tax_rules WHERE property_id=$1 ORDER BY calculation_order,code",
            [p.id],
          )
        ).rows
      : [];
    const overrides = schemaFlags.has_s1b3
      ? (
          await db.query(
            "SELECT r.*,rp.code AS rate_plan_code,to_char(r.stay_date,'YYYY-MM-DD') AS stay_iso FROM rate_override_requests r JOIN rate_plans rp ON rp.id=r.rate_plan_id WHERE r.property_id=$1 ORDER BY r.created_at DESC LIMIT 30",
            [p.id],
          )
        ).rows
      : [];
    const guests = schemaFlags.has_s21
      ? (
          await db.query(
            "SELECT id,full_name,email,phone,vip_tier FROM guests WHERE organization_id=$1 AND merged_into_guest_id IS NULL ORDER BY created_at DESC LIMIT 100",
            [p.organization_id],
          )
        ).rows
      : [];
    const regTemplates = schemaFlags.has_s21
      ? (
          await db.query(
            "SELECT id,name,locale FROM registration_card_templates WHERE property_id=$1 ORDER BY is_default DESC,name",
            [p.id],
          )
        ).rows
      : [];
    const regCards = schemaFlags.has_s21
      ? (
          await db.query(
            "SELECT id,reservation_ref,signed_by_name,to_char(business_date,'YYYY-MM-DD') AS business_date_iso FROM guest_registration_cards WHERE property_id=$1 ORDER BY created_at DESC LIMIT 50",
            [p.id],
          )
        ).rows
      : [];
    const promoCodes = schemaFlags.has_s21
      ? (
          await db.query(
            "SELECT id,code,kind,name,discount_type,discount_value::text,currency_code,used_count FROM promo_codes WHERE property_id=$1 ORDER BY active DESC,code",
            [p.id],
          )
        ).rows
      : [];
    const reservations = schemaFlags.has_s22
      ? (
          await db.query(
            `SELECT r.id,r.confirmation_code,g.full_name AS guest_name,r.booking_source,r.stay_type,
                    r.status,r.payment_status,r.channel_sync_status,
                    to_char(r.check_in_date,'YYYY-MM-DD') AS check_in_iso,
                    to_char(r.check_out_date,'YYYY-MM-DD') AS check_out_iso,
                    r.currency_code,r.quoted_total_minor::text
             FROM reservations r
             JOIN guests g ON g.id=r.primary_guest_id
             WHERE r.property_id=$1
             ORDER BY r.check_in_date DESC, r.created_at DESC LIMIT 100`,
            [p.id],
          )
        ).rows
      : [];
    const groupBookings = schemaFlags.has_s22
      ? (
          await db.query(
            `SELECT id,group_code,name,status,
                    to_char(arrival_date,'YYYY-MM-DD') AS arrival_iso,
                    to_char(departure_date,'YYYY-MM-DD') AS departure_iso,
                    contracted_rooms,picked_up_rooms
             FROM group_bookings WHERE property_id=$1 ORDER BY arrival_date DESC LIMIT 50`,
            [p.id],
          )
        ).rows
      : [];
    const shiftsCount = schemaFlags.has_s22
      ? Number(
          (
            await db.query(
              "SELECT count(*)::int AS c FROM front_desk_shifts WHERE property_id=$1",
              [p.id],
            )
          ).rows[0].c,
        )
      : 0;
    const nightAuditsCount = schemaFlags.has_s22
      ? Number(
          (
            await db.query(
              "SELECT count(*)::int AS c FROM night_audit_runs WHERE property_id=$1",
              [p.id],
            )
          ).rows[0].c,
        )
      : 0;
    const folios = schemaFlags.has_s23
      ? (
          await db.query(
            `SELECT id,folio_number,reservation_id,currency_code,settlement_currency_code,status,
                    total_charges_minor::text,total_taxes_minor::text,
                    total_payments_minor::text,balance_minor::text
             FROM folios WHERE property_id=$1 ORDER BY created_at DESC LIMIT 50`,
            [p.id],
          )
        ).rows
      : [];
    const activeBusinessDate =
      p.business_date_iso || new Date().toISOString().slice(0, 10);
    const inHouseStays =
      schemaFlags.has_s22 && section === "housekeeping"
        ? (
            await db.query(
              `SELECT r.id AS reservation_id, r.confirmation_code, g.full_name AS guest_name,
                      rr.assigned_unit_id, u.unit_code
               FROM reservations r
               JOIN guests g ON g.id=r.primary_guest_id
               JOIN reservation_rooms rr ON rr.reservation_id=r.id AND rr.property_id=r.property_id
               JOIN inventory_units u ON u.id=rr.assigned_unit_id AND u.property_id=r.property_id
               WHERE r.property_id=$1 AND r.status='in_house' AND rr.assigned_unit_id IS NOT NULL
               ORDER BY r.check_in_date DESC LIMIT 50`,
              [p.id],
            )
          ).rows
        : [];
    const hkTasks =
      schemaFlags.has_s31 && section === "housekeeping"
        ? (
            await db.query(
              `SELECT id, unit_id, task_type, shift_label, priority, status,
                      to_char(business_date,'YYYY-MM-DD') AS business_date_iso
               FROM housekeeping_tasks
               WHERE property_id=$1
               ORDER BY created_at DESC LIMIT 50`,
              [p.id],
            )
          ).rows
        : [];
    const linenItems =
      schemaFlags.has_s31 && section === "housekeeping"
        ? (
            await db.query(
              `SELECT id, sku, name, item_kind, on_hand_qty, in_laundry_qty, par_level
               FROM linen_minibar_items
               WHERE property_id=$1 AND is_active=true
               ORDER BY sku LIMIT 100`,
              [p.id],
            )
          ).rows
        : [];
    const maintAssets =
      schemaFlags.has_s31 && section === "maintenance"
        ? (
            await db.query(
              `SELECT id, asset_code, name, category, status,
                      to_char(next_service_due_on,'YYYY-MM-DD') AS next_service_due_iso
               FROM maintenance_assets
               WHERE property_id=$1
               ORDER BY asset_code LIMIT 100`,
              [p.id],
            )
          ).rows
        : [];
    const maintTickets =
      schemaFlags.has_s31 && section === "maintenance"
        ? (
            await db.query(
              `SELECT id, ticket_number, title, priority, status, blocks_sellability, escalation_level
               FROM maintenance_tickets
               WHERE property_id=$1
               ORDER BY created_at DESC LIMIT 50`,
              [p.id],
            )
          ).rows
        : [];
    const corporateAccounts =
      schemaFlags.has_s32 && section === "accounting"
        ? (
            await db.query(
              `SELECT id, account_code, legal_name, gstin, credit_limit_minor::text
               FROM corporate_accounts
               WHERE property_id=$1
               ORDER BY account_code LIMIT 100`,
              [p.id],
            )
          ).rows
        : [];
    const taxInvoices =
      schemaFlags.has_s32 && section === "accounting"
        ? (
            await db.query(
              `SELECT id, invoice_number, document_type, supply_type, buyer_name,
                      grand_total_minor::text, currency_code
               FROM tax_invoices
               WHERE property_id=$1
               ORDER BY created_at DESC LIMIT 50`,
              [p.id],
            )
          ).rows
        : [];
    const journals =
      schemaFlags.has_s32 && section === "accounting"
        ? (
            await db.query(
              `SELECT id, batch_number, to_char(business_date,'YYYY-MM-DD') AS business_date_iso,
                      total_debit_minor::text, total_credit_minor::text, line_count
               FROM accounting_journal_batches
               WHERE property_id=$1
               ORDER BY business_date DESC, created_at DESC LIMIT 50`,
              [p.id],
            )
          ).rows
        : [];
    const aging =
      schemaFlags.has_s32 && section === "accounting" && p.currency_code
        ? await getArApAgingSummary(db, p.id, activeBusinessDate)
        : null;
    const managerReport =
      schemaFlags.has_s33 &&
      schemaFlags.has_s32 &&
      schemaFlags.has_s31 &&
      section === "reports" &&
      p.currency_code
        ? await getDailyManagerReport(
            db,
            p.id,
            activeBusinessDate,
            activeBusinessDate,
          )
        : null;
    const ownerRollup =
      schemaFlags.has_s33 &&
      schemaFlags.has_s32 &&
      schemaFlags.has_s31 &&
      section === "reports" &&
      p.currency_code
        ? await getOwnerMultiPropertyRollup(
            db,
            u,
            activeBusinessDate,
            activeBusinessDate,
          )
        : null;
    const exportRuns =
      schemaFlags.has_s33 && section === "reports"
        ? (
            await db.query(
              `SELECT id, report_kind, export_format, row_count, export_sha256
               FROM report_export_runs
               WHERE property_id=$1
               ORDER BY id DESC LIMIT 20`,
              [p.id],
            )
          ).rows
        : [];
    const s4Channels =
      schemaFlags.has_s41 && section === "channels"
        ? (
            await db.query(
              "SELECT id, name, channel_kind, supports_content_sync FROM ota_channels WHERE is_active=true ORDER BY channel_kind, name",
            )
          ).rows
        : [];
    const s4Providers =
      schemaFlags.has_s41 && section === "channels"
        ? (
            await db.query(
              `SELECT id, name, provider_kind, supported_channels, certification_status,
                      sandbox_enabled, live_production_enabled
               FROM connectivity_providers
               ORDER BY provider_kind, name`,
            )
          ).rows
        : [];
    const s4Routes =
      schemaFlags.has_s41 && section === "channels"
        ? (
            await db.query(
              `SELECT r.id, r.channel_id, c.name AS channel_name,
                      r.connectivity_provider_id, cp.name AS provider_name,
                      r.environment_mode, r.route_status, r.external_property_id,
                      r.sync_mode, r.last_latency_ms, r.consecutive_failures, r.last_error_code
               FROM property_channel_routes r
               JOIN ota_channels c ON c.id=r.channel_id
               JOIN connectivity_providers cp ON cp.id=r.connectivity_provider_id
               WHERE r.property_id=$1
               ORDER BY c.name, r.created_at DESC`,
              [p.id],
            )
          ).rows
        : [];
    const s4Credentials =
      schemaFlags.has_s41 && section === "channels"
        ? (
            await db.query(
              `SELECT id, route_id, connectivity_provider_id, storage_mode,
                      credential_label, secret_fingerprint, status
               FROM provider_credentials
               WHERE property_id=$1
               ORDER BY created_at DESC LIMIT 50`,
              [p.id],
            )
          ).rows
        : [];
    const s4RoomMappings =
      schemaFlags.has_s41 && section === "channels"
        ? (
            await db.query(
              `SELECT m.id, m.route_id, m.channel_id, rt.name AS room_type_name,
                      m.external_room_id, m.mapping_status
               FROM channel_room_mappings m
               JOIN room_types rt ON rt.id=m.room_type_id
               WHERE m.property_id=$1
               ORDER BY m.channel_id, rt.name`,
              [p.id],
            )
          ).rows
        : [];
    const s4RateMappings =
      schemaFlags.has_s41 && section === "channels"
        ? (
            await db.query(
              `SELECT m.id, m.route_id, m.channel_id, rp.code AS rate_plan_code,
                      m.external_rate_id, m.currency_code, m.tax_basis
               FROM channel_rate_mappings m
               JOIN rate_plans rp ON rp.id=m.rate_plan_id
               WHERE m.property_id=$1
               ORDER BY m.channel_id, rp.code`,
              [p.id],
            )
          ).rows
        : [];
    const s4CommercialRules =
      schemaFlags.has_s41 && section === "channels"
        ? (
            await db.query(
              `SELECT id, channel_id, rule_name, markup_bps, stop_sell,
                      to_char(start_date,'YYYY-MM-DD') AS start_iso,
                      to_char(end_date,'YYYY-MM-DD') AS end_iso
               FROM channel_commercial_rules
               WHERE property_id=$1
               ORDER BY priority ASC, created_at DESC LIMIT 50`,
              [p.id],
            )
          ).rows
        : [];
    const s4Outbox =
      schemaFlags.has_s41 && section === "channels"
        ? (
            await db.query(
              `SELECT id, route_id, channel_id, connectivity_provider_id, operation_type,
                      status, attempt_count, last_http_status, last_error_code
               FROM channel_sync_outbox
               WHERE property_id=$1
               ORDER BY id DESC LIMIT 40`,
              [p.id],
            )
          ).rows
        : [];
    const s4Migrations =
      schemaFlags.has_s41 && section === "channels"
        ? (
            await db.query(
              `SELECT id, channel_id, status, outbox_drained_count,
                      mappings_copied_count, reconciliation_passed
               FROM channel_route_migrations
               WHERE property_id=$1
               ORDER BY created_at DESC LIMIT 20`,
              [p.id],
            )
          ).rows
        : [];
    const s4Reconciliations =
      schemaFlags.has_s41 && section === "channels"
        ? (
            await db.query(
              `SELECT id, channel_id, reconciliation_type, checked_items_count,
                      mismatch_count, replayed_count, status
               FROM channel_reconciliation_runs
               WHERE property_id=$1
               ORDER BY id DESC LIMIT 20`,
              [p.id],
            )
          ).rows
        : [];
    const s4Payouts =
      schemaFlags.has_s41 && section === "channels"
        ? (
            await db.query(
              `SELECT id, channel_id, external_reservation_id, currency_code,
                      gross_booking_minor::text, commission_minor::text,
                      net_payout_minor::text, variance_minor::text, settlement_status
               FROM channel_commission_payouts
               WHERE property_id=$1
               ORDER BY business_date DESC, created_at DESC LIMIT 50`,
              [p.id],
            )
          ).rows
        : [];
    const s4HealthAlerts =
      schemaFlags.has_s41 && section === "channels"
        ? (await getChannelSyncHealthSummary(db, p.id)).alerts
        : [];
    const s5RevenueSnapshot =
      schemaFlags.has_s51 && section === "revenue"
        ? await computeRevenueIntelligenceSnapshot(
            db,
            p.id,
            activeBusinessDate,
            activeBusinessDate,
          )
        : null;
    const s5GuestGrowth =
      schemaFlags.has_s52 && section === "messaging"
        ? await getGuestGrowthOverview(db, p.id)
        : null;
    const s5DistributionGrowth =
      schemaFlags.has_s53 && section === "growth"
        ? await getDistributionGrowthOverview(db, p.id)
        : null;
    const s6PosKitchen =
      schemaFlags.has_s61 && section === "pos"
        ? await getPosKitchenOverview(db, p.id)
        : null;
    const s6ActivitiesBanquets =
      schemaFlags.has_s62 &&
      (section === "activities" || section === "banquets")
        ? await getActivitiesBanquetsOverview(db, p.id)
        : null;
    const s6EnterpriseSecurity =
      schemaFlags.has_s63 && section === "enterprise"
        ? await getEnterpriseSecurityApiOverview(db, u.id, p.id)
        : null;
    const amenities = (
      await db.query("SELECT name FROM amenities WHERE property_id=$1", [p.id])
    ).rows;
    const hasCustomRoleCol = Boolean(
      (
        await db.query(
          "SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='memberships' AND column_name='custom_role_id'",
        )
      ).rowCount,
    );
    const staff = (
      await db.query(
        hasCustomRoleCol
          ? "SELECT u.id AS user_id,u.name,u.email,m.role,m.custom_role_id FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.property_id=$1 ORDER BY u.name"
          : "SELECT u.id AS user_id,u.name,u.email,m.role,NULL::uuid AS custom_role_id FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.property_id=$1 ORDER BY u.name",
        [p.id],
      )
    ).rows;
    const myCustomRoleId =
      hasCustomRoleCol && p.role !== "platform_inspector"
        ? (staff.find((s) => s.user_id === u.id)?.custom_role_id ?? null)
        : null;
    let activeCustomRole: CustomRoleRecord | null = null;
    if (myCustomRoleId && schemaFlags.has_s63) {
      const cr = (
        await db.query(
          "SELECT id,role_code,role_name,base_role,permissions,is_active FROM custom_rbac_roles WHERE id=$1 AND property_id=$2",
          [myCustomRoleId, p.id],
        )
      ).rows[0];
      if (cr) {
        activeCustomRole = {
          id: cr.id,
          role_code: cr.role_code,
          role_name: cr.role_name,
          base_role: cr.base_role,
          permissions: Array.isArray(cr.permissions)
            ? cr.permissions.map(String)
            : [],
          is_active: Boolean(cr.is_active),
        };
      }
    }
    const mfaSummary =
      section === "settings"
        ? {
            verifiedCount: Number(
              (
                await db.query<{ c: string }>(
                  "SELECT count(*)::text c FROM auth_factors WHERE user_id=$1 AND verified_at IS NOT NULL",
                  [u.id],
                )
              ).rows[0]?.c ?? "0",
            ),
            unusedRecoveryCodes: Number(
              (
                await db.query<{ c: string }>(
                  "SELECT count(*)::text c FROM recovery_codes WHERE user_id=$1 AND used_at IS NULL",
                  [u.id],
                )
              ).rows[0]?.c ?? "0",
            ),
          }
        : { verifiedCount: 0, unusedRecoveryCodes: 0 };
    const customRoles =
      schemaFlags.has_s63 && section === "staff"
        ? (
            await db.query(
              "SELECT id,role_code,role_name,base_role FROM custom_rbac_roles WHERE property_id=$1 AND is_active=true ORDER BY role_name",
              [p.id],
            )
          ).rows
        : [];
    const invitations = (
      await db.query(
        "SELECT id,email,role,accepted_at,expires_at FROM staff_invitations WHERE property_id=$1 ORDER BY created_at DESC",
        [p.id],
      )
    ).rows;
    const reservationRooms =
      schemaFlags.has_s22 && section === "reservations"
        ? (
            await db.query(
              `SELECT id,reservation_id,room_type_id,assigned_unit_id,
                      to_char(check_in_date,'YYYY-MM-DD') AS check_in_iso,
                      to_char(check_out_date,'YYYY-MM-DD') AS check_out_iso,adults
               FROM reservation_rooms WHERE property_id=$1 ORDER BY created_at DESC LIMIT 200`,
              [p.id],
            )
          ).rows
        : [];
    const openShifts =
      schemaFlags.has_s22 && section === "front-desk"
        ? (
            await db.query(
              "SELECT id,shift_label,opening_cash_minor::text FROM front_desk_shifts WHERE property_id=$1 AND status='open' ORDER BY opened_at DESC LIMIT 20",
              [p.id],
            )
          ).rows
        : [];
    const guestRequests =
      schemaFlags.has_s31 && section === "housekeeping"
        ? (
            await db.query(
              "SELECT id,title,category,status FROM guest_service_requests WHERE property_id=$1 ORDER BY created_at DESC LIMIT 60",
              [p.id],
            )
          ).rows
        : [];
    const paymentIntents =
      schemaFlags.has_s23 &&
      (section === "reservations" || section === "accounting")
        ? (
            await db.query(
              "SELECT id,reservation_id,provider,amount_minor::text,status FROM payment_intents WHERE property_id=$1 ORDER BY created_at DESC LIMIT 50",
              [p.id],
            )
          ).rows
        : [];
    const sisterPropIds = properties
      .filter((op) => op.id !== p.id)
      .map((op) => op.id);
    const sisterRoomTypes =
      schemaFlags.has_s22 &&
      section === "reservations" &&
      sisterPropIds.length > 0
        ? (
            await db.query(
              "SELECT id,property_id,name FROM room_types WHERE property_id = ANY($1::uuid[]) ORDER BY name",
              [sisterPropIds],
            )
          ).rows
        : [];
    const cityLedger =
      schemaFlags.has_s32 && section === "accounting"
        ? (
            await db.query(
              "SELECT id,reference_number,(amount_minor - paid_minor)::text AS balance_minor FROM city_ledger_entries WHERE property_id=$1 ORDER BY due_date ASC LIMIT 50",
              [p.id],
            )
          ).rows
        : [];
    const vendorExpenses =
      schemaFlags.has_s32 && section === "accounting"
        ? (
            await db.query(
              "SELECT id,vendor_name,total_minor::text AS amount_minor,status FROM vendor_expenses WHERE property_id=$1 ORDER BY due_date ASC LIMIT 50",
              [p.id],
            )
          ).rows
        : [];
    const agentCommissions =
      schemaFlags.has_s32 && section === "accounting"
        ? (
            await db.query(
              "SELECT id,channel_or_agent_name AS agent_name,commission_minor::text,status FROM agent_commissions WHERE property_id=$1 ORDER BY created_at DESC LIMIT 50",
              [p.id],
            )
          ).rows
        : [];
    const paymentLinks =
      schemaFlags.has_s32 && section === "accounting"
        ? (
            await db.query(
              "SELECT id,link_code,amount_minor::text,status FROM payment_links WHERE property_id=$1 ORDER BY created_at DESC LIMIT 50",
              [p.id],
            )
          ).rows
        : [];
    const paymentDisputes =
      schemaFlags.has_s32 && section === "accounting"
        ? (
            await db.query(
              "SELECT id,provider_dispute_id AS dispute_ref,amount_minor::text,status FROM payment_disputes WHERE property_id=$1 ORDER BY created_at DESC LIMIT 50",
              [p.id],
            )
          ).rows
        : [];
    const saasInvoices =
      schemaFlags.has_s32 && section === "accounting"
        ? (
            await db.query(
              "SELECT id,invoice_number,status FROM saas_subscription_invoices WHERE property_id=$1 ORDER BY created_at DESC LIMIT 30",
              [p.id],
            )
          ).rows
        : [];
    const subscription = (
      await db.query(
        "SELECT s.*,p.name,p.price_minor,p.currency FROM subscriptions s JOIN plans p ON p.id=s.plan_id WHERE s.property_id=$1",
        [p.id],
      )
    ).rows[0];
    const tickets = (
      await db.query(
        "SELECT * FROM support_tickets WHERE property_id=$1 ORDER BY created_at DESC LIMIT 50",
        [p.id],
      )
    ).rows;
    const messages = (
      await db.query(
        "SELECT m.*,u.name FROM ticket_messages m JOIN support_tickets t ON t.id=m.ticket_id JOIN users u ON u.id=m.user_id WHERE t.property_id=$1 ORDER BY m.created_at",
        [p.id],
      )
    ).rows;
    return {
      p,
      properties,
      rooms,
      units,
      buildings,
      propertyImages,
      brands,
      floors,
      unitLinks,
      blocks,
      allotments,
      ratePlans,
      rateRules,
      rateRestrictions,
      packages,
      taxRules,
      overrides,
      guests,
      regTemplates,
      regCards,
      promoCodes,
      reservations,
      reservationRooms,
      groupBookings,
      openShifts,
      shiftsCount,
      nightAuditsCount,
      folios,
      paymentIntents,
      sisterRoomTypes,
      activeBusinessDate,
      inHouseStays,
      hkTasks,
      guestRequests,
      linenItems,
      maintAssets,
      maintTickets,
      corporateAccounts,
      taxInvoices,
      cityLedger,
      vendorExpenses,
      agentCommissions,
      paymentLinks,
      paymentDisputes,
      saasInvoices,
      journals,
      aging,
      managerReport,
      ownerRollup,
      exportRuns,
      hasS41: schemaFlags.has_s41,
      hasS51: schemaFlags.has_s51,
      hasS52: schemaFlags.has_s52,
      hasS53: schemaFlags.has_s53,
      hasS61: schemaFlags.has_s61,
      hasS62: schemaFlags.has_s62,
      hasS63: schemaFlags.has_s63,
      s4Channels,
      s4Providers,
      s4Routes,
      s4Credentials,
      s4RoomMappings,
      s4RateMappings,
      s4CommercialRules,
      s4Outbox,
      s4Migrations,
      s4Reconciliations,
      s4Payouts,
      s4HealthAlerts,
      s5RevenueSnapshot,
      s5GuestGrowth,
      s5DistributionGrowth,
      s6PosKitchen,
      s6ActivitiesBanquets,
      s6EnterpriseSecurity,
      amenities,
      staff,
      customRoles,
      activeCustomRole,
      mfaSummary,
      invitations,
      subscription,
      tickets,
      messages,
    };
  });
  if (!data)
    return (
      <Workspace section={section} name={u.name}>
        <Empty
          title="No property workspace yet"
          description={
            u.platform_role === "super_admin"
              ? "No registered properties exist yet for read-only testing preview. StayPunch360 never auto-creates production hotel or guest records."
              : "Accept a staff invitation to join a property. Platform administrators can use the platform dashboard."
          }
        />
        {u.platform_role === "super_admin" && (
          <Link href="/admin" className="button">
            Open platform administration
          </Link>
        )}
      </Workspace>
    );
  const {
    p,
    properties,
    rooms,
    units,
    buildings,
    propertyImages,
    brands,
    floors,
    unitLinks,
    blocks,
    allotments,
    ratePlans,
    rateRules,
    rateRestrictions,
    packages,
    taxRules,
    overrides,
    guests,
    regTemplates,
    regCards,
    promoCodes,
    reservations,
    reservationRooms,
    groupBookings,
    openShifts,
    shiftsCount,
    nightAuditsCount,
    folios,
    paymentIntents,
    sisterRoomTypes,
    activeBusinessDate,
    inHouseStays,
    hkTasks,
    guestRequests,
    linenItems,
    maintAssets,
    maintTickets,
    corporateAccounts,
    taxInvoices,
    cityLedger,
    vendorExpenses,
    agentCommissions,
    paymentLinks,
    paymentDisputes,
    saasInvoices,
    journals,
    aging,
    managerReport,
    ownerRollup,
    exportRuns,
    hasS41,
    hasS51,
    hasS52,
    hasS53,
    hasS61,
    hasS62,
    hasS63,
    s4Channels,
    s4Providers,
    s4Routes,
    s4Credentials,
    s4RoomMappings,
    s4RateMappings,
    s4CommercialRules,
    s4Outbox,
    s4Migrations,
    s4Reconciliations,
    s4Payouts,
    s4HealthAlerts,
    s5RevenueSnapshot,
    s5GuestGrowth,
    s5DistributionGrowth,
    s6PosKitchen,
    s6ActivitiesBanquets,
    s6EnterpriseSecurity,
    amenities,
    staff,
    customRoles,
    activeCustomRole,
    mfaSummary,
    invitations,
    subscription,
    tickets,
    messages,
  } = data;
  const sectionResourceHint: Record<string, string> = {
    property: "property",
    rooms: "rooms",
    inventory: "inventory",
    rates: "rates",
    reservations: "reservations",
    "front-desk": "front-desk",
    guests: "guests",
    housekeeping: "housekeeping",
    maintenance: "maintenance",
    accounting: "accounting",
    reports: "reports",
    channels: "channels",
    revenue: "revenue",
    messaging: "messaging",
    growth: "growth",
    pos: "pos-orders",
    activities: "activity-bookings",
    banquets: "banquet-events",
    enterprise: "enterprise",
    staff: "staff",
  };
  const writable =
    ["owner", "manager"].includes(p.role) &&
    canCustomRoleAccess(
      p.role,
      activeCustomRole,
      "property.write",
      sectionResourceHint[section],
    ).allowed;
  const intro: Record<string, [string, string]> = {
    dashboard: [
      `Welcome back, ${u.name.split(" ")[0]}.`,
      "A clear view of your multi-property hospitality foundation.",
    ],
    property: [
      "Every detail, in one place.",
      "Manage global timezone, ISO 4217 currency, localization, hierarchy, onboarding templates and CSV import.",
    ],
    rooms: [
      "Make room for every stay.",
      "Configure accommodation categories (rooms, villas, cottages, tents, dorms, spaces) and physical units.",
    ],
    inventory: [
      "Canonical inventory foundations.",
      "Configure date-level capacity, OOO/OOS/maintenance/owner blocks and allotments. Live bookings & OTA sync remain Coming Soon.",
    ],
    rates: [
      "Global rate & tax foundations.",
      "Configure currency-native rate plans, worldwide tax rules, overrides and deterministic quote previews. Live sales remain Coming Soon.",
    ],
    channels: [
      "Provider-independent OTA connectivity.",
      "Configure per-OTA provider routes, encrypted credentials, room/rate mappings, 365-day ARI sync, controlled provider migrations and reconciliation (D-013).",
    ],
    revenue: [
      "Revenue intelligence & dynamic pricing.",
      "Reconciled TRevPAR/GOPPAR KPIs, demand event overlays, competitor parity, guardrailed dynamic pricing rules and immutable forecast backtests (Stage S5).",
    ],
    messaging: [
      "Guest messaging, loyalty & grounded AI concierge.",
      "Consent-gated sandbox messaging, unified inbox, reviews, loyalty ledger, property-grounded AI FAQ concierge and masked digital KYC (Stage S5).",
    ],
    growth: [
      "Distribution, metasearch, SEO & group sales.",
      "Contracted partner rates, fail-closed Google Hotel Ads/GDS feeds, parity monitoring, ROAS campaigns, SEO JSON-LD, OTA localization and group sales pipeline (Stage S5).",
    ],
    pos: [
      "F&B POS, kitchen (KOT), QR dining & retail.",
      "Multi-outlet menus, station KOT routing, room-charge folio posting & reversals, meal-plan entitlements and append-only stock/audit ledgers (Stage S6).",
    ],
    activities: [
      "Spa, resort activities, concierge & owner portal.",
      "Resource conflict protection, mandatory safety waivers, airport/valet concierge itineraries and immutable owner/timeshare payout statements (Stage S6).",
    ],
    banquets: [
      "Banquets, weddings & events CRM.",
      "Hall/lawn overlap protection, proposals, contracts, exact minor-unit profitability tracking and Banquet Event Orders (BEOs) (Stage S6).",
    ],
    enterprise: [
      "Enterprise SSO, TOTP MFA, RBAC & Public API.",
      "RFC 6238 TOTP MFA & recovery codes, custom granular RBAC, SHA-256 Public API keys, encrypted webhooks, franchise standards, fiscalization, IoT and risk ledger (Stage S6).",
    ],
    reservations: [
      "Reservations & folio foundations.",
      "Canonical stay lifecycle, atomic inventory commits, append-only folios and hosted booking preview. Live PSP & OTA modules remain Coming Soon.",
    ],
    guests: [
      "Guest CRM & consent foundations.",
      "Manage organization-scoped profiles, append-only privacy consents, printable registration cards and promo/voucher codes.",
    ],
    "front-desk": [
      "Front desk & night audit foundations.",
      "Housekeeping readiness, group blocks, shift cash-drawer handover and immutable business-date day-close.",
    ],
    housekeeping: [
      "Housekeeping, linen & QR services.",
      "Track room-state transitions, mobile-friendly checklists, laundry/minibar stock and room-scoped guest QR links.",
    ],
    maintenance: [
      "Assets, preventive schedules & downtime.",
      "Register property equipment, trigger preventive maintenance, and manage SLA tickets with canonical sellability blocks.",
    ],
    accounting: [
      "Accounting, global tax & GST invoicing.",
      "Issue India GST & worldwide tax invoices, manage corporate city ledger AR/AP aging, and generate balanced double-entry journals.",
    ],
    reports: [
      "Reconciled KPIs & multi-currency rollups.",
      "Audit Occupancy, ADR, Net ADR, RevPAR, currency-segregated owner rollups and SHA-256 export lineage.",
    ],
    staff: [
      "Great stays start with your team.",
      "Invite staff and assign scoped property roles.",
    ],
    subscription: [
      "Your plan, at a glance.",
      "Plan status and renewal configuration. No payment collection is enabled.",
    ],
    modules: [
      "Your platform roadmap.",
      "All unreleased modules remain disabled, regardless of plan settings.",
    ],
    support: [
      "A little help goes a long way.",
      "Create a support request and follow the conversation.",
    ],
    settings: [
      "Your account, your workspace.",
      "Manage account security and review your access.",
    ],
  };
  const propertyQuery =
    selected || p.role === "platform_inspector"
      ? `?property=${encodeURIComponent(p.id)}`
      : "";
  return (
    <Workspace section={section} name={u.name} propertyQuery={propertyQuery}>
      <VerificationNotice user={u} />
      {p.role === "platform_inspector" && (
        <div className="notice">
          <strong>
            Super Admin Authorized Read-Only Testing Preview · Tenant Write RBAC
            &amp; Isolation Enforced
          </strong>
          <p>
            You are inspecting registered property <strong>{p.name}</strong>{" "}
            without a tenant membership. Read-only module previews are visible
            for internal testing while all tenant write APIs remain blocked by
            RBAC.{" "}
            <Link href="/admin/properties" className="text-link">
              Return to Super Admin properties →
            </Link>
          </p>
        </div>
      )}
      <div className="dashboard-title">
        <PageTitle
          eyebrow={p.name}
          title={intro[section][0]}
          description={intro[section][1]}
        />
        <Badge tone={p.status === "active" ? "teal" : "soon"}>
          {p.status === "pending" ? "Awaiting approval" : p.status}
        </Badge>
      </div>
      {properties.length > 1 && (
        <div className="property-switch">
          {properties.map((q) => (
            <Link
              className="button outline small-button"
              key={q.id}
              href={`/app/${section}?property=${q.id}`}
            >
              {q.name}
            </Link>
          ))}
        </div>
      )}
      {section === "dashboard" && (
        <>
          <div className="stats-grid">
            <div className="stat-card">
              <span>PROPERTY STATUS</span>
              <strong>{p.status}</strong>
              <small>Foundation workspace</small>
            </div>
            <div className="stat-card">
              <span>ROOM TYPES</span>
              <strong>{rooms.length}</strong>
              <small>Configured for your property</small>
            </div>
            <div className="stat-card">
              <span>TEAM MEMBERS</span>
              <strong>{staff.length}</strong>
              <small>Scoped property access</small>
            </div>
            <div className="stat-card">
              <span>SUBSCRIPTION</span>
              <strong>{subscription?.name ?? "Unassigned"}</strong>
              <small>{subscription?.status ?? "No subscription"}</small>
            </div>
          </div>
          <div className="dashboard-grid">
            <Panel title="A strong start for your property">
              <div className="onboarding-list">
                {[
                  [
                    "01",
                    "Complete your property profile",
                    "Contacts, amenities and address",
                    "property",
                  ],
                  [
                    "02",
                    "Define your room types",
                    "Room categories, capacity and units",
                    "rooms",
                  ],
                  [
                    "03",
                    "Bring your team together",
                    "Invite your managers and staff",
                    "staff",
                  ],
                ].map(([n, t, d, to]) => (
                  <Link href={`/app/${to}?property=${p.id}`} key={n}>
                    <span>{n}</span>
                    <div>
                      <b>{t}</b>
                      <p>{d}</p>
                    </div>
                    <span>›</span>
                  </Link>
                ))}
              </div>
            </Panel>
            <Panel title="Coming into view">
              <span className="large-icon">◇</span>
              <h3>Everything ahead, clearly marked.</h3>
              <p className="muted">
                Reservations, distribution and operations are planned. No
                bookings, payments or OTA updates can run.
              </p>
              <Link href="/app/modules" className="text-link">
                Explore {modules.length} planned modules ›
              </Link>
            </Panel>
          </div>
          <Panel title="Multi-property portfolio overview">
            <div className="property-summary">
              <span className="large-icon">⌂</span>
              <div>
                <h3>{p.name}</h3>
                <p>
                  {p.type} · {p.country_code || "Location unconfirmed"} ·{" "}
                  {p.timezone || "Timezone unconfirmed"} ·{" "}
                  {p.currency_code || "Currency unconfirmed"}
                </p>
              </div>
              <Link href="/app/property" className="button outline">
                Manage profile
              </Link>
            </div>
            <div className="table-wrap" style={{ marginTop: 16 }}>
              <table>
                <thead>
                  <tr>
                    <th>Property</th>
                    <th>Country</th>
                    <th>IANA Timezone</th>
                    <th>Currency</th>
                    <th>Business Date</th>
                    <th>Role</th>
                  </tr>
                </thead>
                <tbody>
                  {properties.map((q) => (
                    <tr key={q.id}>
                      <td>
                        <Link href={`/app/dashboard?property=${q.id}`}>
                          {q.name}
                        </Link>
                      </td>
                      <td>{q.country_code || "Pending"}</td>
                      <td>{q.timezone || "Pending"}</td>
                      <td>
                        {q.currency_code
                          ? `${q.currency_code} (${q.currency_minor_units ?? 2}d)`
                          : "Pending"}
                      </td>
                      <td>
                        {q.current_business_date
                          ? String(q.current_business_date).slice(0, 10)
                          : "Pending"}
                      </td>
                      <td>
                        <Badge tone="teal">{q.role}</Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
        </>
      )}
      {section === "property" && (
        <>
          <Panel title="Property profile">
            {writable ? (
              <Form
                endpoint="/api/workspace/property"
                values={{ propertyId: p.id }}
                transform="profile"
              >
                <div className="two">
                  <Field label="Property name" name="name" value={p.name} />
                  <Select
                    label="Property type"
                    name="type"
                    options={[...PROPERTY_TYPES]}
                    value={p.type}
                  />
                  <Field
                    label="Property email"
                    name="email"
                    type="email"
                    value={p.email}
                    required={false}
                  />
                  <Field
                    label="Contact phone"
                    name="phone"
                    value={p.phone}
                    required={false}
                  />
                </div>
                <Textarea label="Address" name="address" value={p.address} />
                <Field
                  label="Amenities (comma-separated)"
                  name="amenities"
                  value={amenities.map((a) => a.name).join(", ")}
                  required={false}
                />
              </Form>
            ) : (
              <>
                <h3>{p.name}</h3>
                <p>
                  {p.email} · {p.phone}
                </p>
                <p>{p.address}</p>
                <p>
                  {amenities.map((a) => a.name).join(", ") ||
                    "No amenities added"}
                </p>
                <Badge>Read-only staff access</Badge>
              </>
            )}
          </Panel>
          <GlobalOnboardingSetup
            property={{
              id: p.id,
              name: p.name,
              type: p.type,
              email: p.email,
              phone: p.phone,
              address: p.address,
              country_code: p.country_code,
              region: p.region ?? "",
              city: p.city ?? "",
              timezone: p.timezone,
              currency_code: p.currency_code,
              currency_minor_units: p.currency_minor_units,
              locale: p.locale ?? "en",
              date_format: p.date_format ?? "YYYY-MM-DD",
              time_format: p.time_format ?? "24h",
              measurement_unit: p.measurement_unit ?? "metric",
              tax_jurisdiction: p.tax_jurisdiction ?? "",
              night_audit_cutoff_time: String(
                p.night_audit_cutoff_time ?? "04:00:00",
              ),
              check_in_time: String(p.check_in_time ?? "15:00:00"),
              check_out_time: String(p.check_out_time ?? "11:00:00"),
              default_hold_ttl_minutes: Number(
                p.default_hold_ttl_minutes ?? 15,
              ),
              location_confirmed_at: p.location_confirmed_at
                ? new Date(p.location_confirmed_at).toISOString()
                : null,
            }}
            timezones={listIanaTimeZones()}
            currencies={listIso4217Currencies()}
            templates={PROPERTY_TEMPLATES.map((t) => ({
              id: t.id,
              name: t.name,
              description: t.description,
            }))}
            writable={writable}
          />
          <div className="dashboard-grid">
            <Panel title="Buildings & physical hierarchy">
              {buildings.length ? (
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Building</th>
                        <th>Code</th>
                      </tr>
                    </thead>
                    <tbody>
                      {buildings.map((b) => (
                        <tr key={b.id}>
                          <td>{b.name}</td>
                          <td>{b.code || "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="muted small">No buildings added yet.</p>
              )}
            </Panel>
            {writable && (
              <Panel title="Add building">
                <Form
                  endpoint="/api/workspace/buildings"
                  values={{ propertyId: p.id }}
                  label="Add building"
                >
                  <div className="two">
                    <Field label="Building name" name="name" />
                    <Field label="Code" name="code" required={false} />
                  </div>
                </Form>
              </Panel>
            )}
          </div>
          <S7PropertyManagementTools
            property={{
              id: p.id,
              name: p.name,
              type: p.type,
              email: p.email,
              phone: p.phone,
              address: p.address,
              policies: (p.policies ?? {}) as Record<string, unknown>,
            }}
            organizationId={p.organization_id}
            role={p.role}
            writable={writable}
            roomTypes={rooms.map((r) => ({ id: r.id, name: r.name }))}
            images={propertyImages}
            brands={brands}
            buildings={buildings.map((b) => ({
              id: b.id,
              name: b.name,
              code: b.code ?? "",
            }))}
            floors={floors}
            timezones={listIanaTimeZones()}
            currencies={listIso4217Currencies()}
            propertyTypes={[...PROPERTY_TYPES]}
          />
        </>
      )}
      {section === "rooms" && (
        <>
          <S7RoomsManagementTools
            propertyId={p.id}
            writable={writable}
            rooms={rooms.map((r) => ({
              id: r.id,
              name: r.name,
              code: r.code ?? null,
              category_kind: r.category_kind ?? "room",
              inventory_mode: r.inventory_mode ?? "pooled",
              capacity: Number(r.capacity ?? 2),
              units: Number(r.units ?? 1),
              base_occupancy: Number(r.base_occupancy ?? 2),
              max_adults: Number(r.max_adults ?? r.capacity ?? 2),
              max_children: Number(r.max_children ?? 0),
              max_infants: Number(r.max_infants ?? 0),
              max_extra_beds: Number(r.max_extra_beds ?? 0),
              age_band_override: r.age_band_override ?? null,
              is_accessible: Boolean(r.is_accessible),
            }))}
            units={units.map((u) => ({
              id: u.id,
              unit_code: u.unit_code,
              name: u.name,
              room_type_name: u.room_type_name,
            }))}
            unitLinks={unitLinks}
            categoryKinds={[...CATEGORY_KINDS]}
            inventoryModes={[...INVENTORY_MODES]}
          />
          <div className="dashboard-grid">
            <Panel title="Individual inventory units">
              {units.length ? (
                <div
                  className="table-wrap"
                  tabIndex={0}
                  role="region"
                  aria-label="Individual inventory units"
                >
                  <table>
                    <thead>
                      <tr>
                        <th>Code</th>
                        <th>Name</th>
                        <th>Category</th>
                        <th>Kind</th>
                      </tr>
                    </thead>
                    <tbody>
                      {units.map((unit) => (
                        <tr key={unit.id}>
                          <td>{unit.unit_code}</td>
                          <td>{unit.name}</td>
                          <td>{unit.room_type_name}</td>
                          <td>{String(unit.unit_kind).replaceAll("_", " ")}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="muted small">
                  No individual physical rooms, villas, beds or spaces mapped
                  yet.
                </p>
              )}
            </Panel>
            {writable && rooms.length > 0 && (
              <Panel title="Add individual unit">
                <Form
                  endpoint="/api/workspace/units"
                  values={{ propertyId: p.id }}
                  label="Add unit"
                >
                  <label>
                    Room category
                    <select name="roomTypeId" defaultValue={rooms[0].id}>
                      {rooms.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <div className="two">
                    <Field
                      label="Unit code"
                      name="unitCode"
                      placeholder="101, VILLA-1"
                    />
                    <Field
                      label="Unit name"
                      name="name"
                      placeholder="Ocean Villa 1"
                    />
                  </div>
                  <Select
                    label="Unit kind"
                    name="unitKind"
                    options={[...UNIT_KINDS]}
                    value="room"
                  />
                </Form>
              </Panel>
            )}
          </div>
        </>
      )}
      {section === "inventory" && (
        <>
          <Panel title="Canonical inventory ledger & blocks">
            <Badge>
              Stage S1B Foundation · Live Bookings &amp; OTA Sync Coming Soon
            </Badge>
            <p className="small muted" style={{ marginTop: 8 }}>
              Default booking hold TTL:{" "}
              <strong>{p.default_hold_ttl_minutes ?? 15} minutes</strong> ·
              Overbooking:{" "}
              <strong>
                {p.overbooking_enabled
                  ? "Enabled (owner-authorized only)"
                  : "Disabled (strict 0)"}
              </strong>
            </p>
          </Panel>
          <S7InventoryCalendarTools
            propertyId={p.id}
            role={p.role}
            writable={writable}
            initialStartDate={activeBusinessDate}
            rooms={rooms.map((r) => ({
              id: r.id,
              name: r.name,
              units: Number(r.units ?? 1),
            }))}
            blocks={blocks}
            overbookingEnabled={Boolean(p.overbooking_enabled)}
          />
          <div className="dashboard-grid">
            <Panel title="Active & recent blocks (OOO / OOS / Maintenance / Owner)">
              {blocks.length ? (
                <div
                  className="table-wrap"
                  tabIndex={0}
                  role="region"
                  aria-label="Inventory blocks"
                >
                  <table>
                    <thead>
                      <tr>
                        <th>Category</th>
                        <th>Type</th>
                        <th>Dates</th>
                        <th>Qty</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {blocks.map((b) => (
                        <tr key={b.id}>
                          <td>{b.room_type_name}</td>
                          <td>{b.block_type}</td>
                          <td>
                            {b.start_iso} → {b.end_iso}
                          </td>
                          <td>{b.quantity}</td>
                          <td>{b.status}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="muted small">No inventory blocks recorded.</p>
              )}
            </Panel>
            {writable && rooms.length > 0 && (
              <Panel title="Create inventory block">
                <Form
                  endpoint="/api/workspace/inventory-blocks"
                  values={{ propertyId: p.id }}
                  label="Create block"
                >
                  <label>
                    Room category
                    <select name="roomTypeId" defaultValue={rooms[0].id}>
                      {rooms.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <div className="two">
                    <Select
                      label="Block type"
                      name="blockType"
                      options={["ooo", "oos", "maintenance", "owner"]}
                      value="maintenance"
                    />
                    <Field
                      label="Quantity"
                      name="quantity"
                      type="number"
                      min={1}
                      max={100}
                      value={1}
                    />
                  </div>
                  <div className="two">
                    <Field label="Start date" name="startDate" type="date" />
                    <Field label="End date" name="endDate" type="date" />
                  </div>
                  <Field label="Reason" name="reason" required={false} />
                </Form>
              </Panel>
            )}
          </div>
          <div className="dashboard-grid">
            <Panel title="Inventory allotments (corporate / wholesaler / group)">
              {allotments.length ? (
                <div
                  className="table-wrap"
                  tabIndex={0}
                  role="region"
                  aria-label="Inventory allotments"
                >
                  <table>
                    <thead>
                      <tr>
                        <th>Partner</th>
                        <th>Category</th>
                        <th>Dates</th>
                        <th>Qty</th>
                        <th>Release</th>
                      </tr>
                    </thead>
                    <tbody>
                      {allotments.map((a) => (
                        <tr key={a.id}>
                          <td>{a.partner_name}</td>
                          <td>{a.room_type_name}</td>
                          <td>
                            {a.start_iso} → {a.end_iso}
                          </td>
                          <td>
                            {a.consumed_quantity}/{a.allocated_quantity}
                          </td>
                          <td>{a.release_iso}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="muted small">No allotments configured.</p>
              )}
            </Panel>
            {writable && rooms.length > 0 && (
              <Panel title="Create allotment">
                <Form
                  endpoint="/api/workspace/inventory-allotments"
                  values={{ propertyId: p.id }}
                  label="Create allotment"
                >
                  <label>
                    Room category
                    <select name="roomTypeId" defaultValue={rooms[0].id}>
                      {rooms.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <div className="two">
                    <Field label="Partner name" name="partnerName" />
                    <Select
                      label="Partner type"
                      name="partnerType"
                      options={[
                        "corporate",
                        "wholesaler",
                        "ota",
                        "group",
                        "travel_agent",
                      ]}
                      value="corporate"
                    />
                  </div>
                  <div className="two">
                    <Field label="Start date" name="startDate" type="date" />
                    <Field label="End date" name="endDate" type="date" />
                  </div>
                  <div className="two">
                    <Field
                      label="Allocated units"
                      name="allocatedQuantity"
                      type="number"
                      min={1}
                      max={100}
                      value={1}
                    />
                    <Field
                      label="Release cutoff (days)"
                      name="releaseCutoffDays"
                      type="number"
                      min={0}
                      max={365}
                      value={7}
                    />
                  </div>
                </Form>
              </Panel>
            )}
          </div>
        </>
      )}
      {section === "rates" && (
        <>
          <Panel title="Global rate & worldwide tax foundations">
            <Badge>
              Stage S1B Foundation · Live Sales &amp; Channel Sync Coming Soon
            </Badge>
            <p className="small muted" style={{ marginTop: 8 }}>
              Active property currency:{" "}
              <strong>
                {p.currency_code
                  ? `${p.currency_code} (${p.currency_minor_units ?? 2} minor decimals)`
                  : "Unconfirmed — confirm on Property tab first"}
              </strong>{" "}
              · Timezone: <strong>{p.timezone || "Unconfirmed"}</strong>
            </p>
          </Panel>
          <S7RatesPricingTools
            propertyId={p.id}
            currencyCode={p.currency_code}
            locale={p.locale || "en"}
            role={p.role}
            writable={writable}
            rooms={rooms.map((r) => ({ id: r.id, name: r.name }))}
            ratePlans={ratePlans}
            rateRules={rateRules}
            restrictions={rateRestrictions}
            packages={packages}
            overrides={overrides}
          />
          <Panel title="Worldwide tax rules">
            {taxRules.length ? (
              <div
                className="table-wrap"
                tabIndex={0}
                role="region"
                aria-label="Worldwide tax rules"
              >
                <table>
                  <thead>
                    <tr>
                      <th>Code</th>
                      <th>Type</th>
                      <th>Value</th>
                      <th>Mode</th>
                      <th>Effective</th>
                    </tr>
                  </thead>
                  <tbody>
                    {taxRules.map((tr) => (
                      <tr key={tr.id}>
                        <td>{tr.code}</td>
                        <td>{String(tr.tax_type).replaceAll("_", " ")}</td>
                        <td>{tr.rate_value}</td>
                        <td>
                          {tr.inclusion_mode}
                          {tr.is_compound ? " (compound)" : ""}
                        </td>
                        <td>
                          {tr.eff_from}
                          {tr.eff_to ? ` → ${tr.eff_to}` : "+"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="muted small">No tax rules configured yet.</p>
            )}
            {writable && (
              <div style={{ marginTop: 16 }}>
                <Form
                  endpoint="/api/workspace/tax-rules"
                  values={{ propertyId: p.id }}
                  label="Add tax rule"
                >
                  <div className="two">
                    <Field label="Tax code" name="code" placeholder="VAT-10" />
                    <Field
                      label="Tax name"
                      name="name"
                      placeholder="Local VAT"
                    />
                  </div>
                  <div className="two">
                    <Select
                      label="Tax type"
                      name="taxType"
                      options={[
                        "percentage_bps",
                        "fixed_per_night",
                        "fixed_per_person_per_night",
                        "fixed_per_stay",
                        "tiered_percentage_bps",
                      ]}
                      value="percentage_bps"
                    />
                    <Field
                      label="Rate (bps or minor units)"
                      name="rateValue"
                      type="number"
                      min={0}
                      value={1000}
                    />
                  </div>
                  <div className="two">
                    <Select
                      label="Inclusion mode"
                      name="inclusionMode"
                      options={["exclusive", "inclusive"]}
                      value="exclusive"
                    />
                    <Field
                      label="Effective from"
                      name="effectiveFrom"
                      type="date"
                      value="2026-01-01"
                    />
                  </div>
                </Form>
              </div>
            )}
          </Panel>
        </>
      )}
      {section === "staff" && (
        <div className="dashboard-grid">
          <S7StaffManagementTools
            propertyId={p.id}
            currentUserId={u.id}
            isOwner={p.role === "owner"}
            staff={staff.map((s) => ({
              user_id: String(s.user_id),
              name: String(s.name),
              email: String(s.email),
              role: String(s.role),
              custom_role_id: s.custom_role_id
                ? String(s.custom_role_id)
                : null,
            }))}
            customRoles={customRoles.map((cr) => ({
              id: String(cr.id),
              role_code: String(cr.role_code),
              role_name: String(cr.role_name),
              base_role: String(cr.base_role),
            }))}
            invitations={invitations.map((i) => ({
              id: String(i.id),
              email: String(i.email),
              role: String(i.role),
              accepted_at: i.accepted_at ? String(i.accepted_at) : null,
              expires_at: String(i.expires_at),
            }))}
          />
          {p.role === "owner" && (
            <Panel title="Invite a teammate">
              <Form
                endpoint="/api/workspace/staff"
                values={{ propertyId: p.id }}
                label="Queue invitation"
              >
                <Field label="Email address" name="email" type="email" />
                <Select
                  label="Role"
                  name="role"
                  options={["staff", "manager"]}
                />
                <p className="small muted">
                  Manager: edit property and rooms. Staff: view property and
                  create support requests. Email delivery must be configured.
                </p>
              </Form>
            </Panel>
          )}
        </div>
      )}
      {section === "subscription" && (
        <Panel title="Subscription overview">
          {subscription ? (
            <>
              <Badge tone="teal">{subscription.status}</Badge>
              <h2>{subscription.name}</h2>
              <p>
                {subscription.price_minor === null
                  ? "Price not announced"
                  : formatMinorCurrency(
                      subscription.price_minor,
                      subscription.currency,
                      p.locale || "en",
                    )}
              </p>
              <p>
                Trial end / renewal:{" "}
                {subscription.renews_at
                  ? new Date(subscription.renews_at).toISOString().slice(0, 10)
                  : "Not scheduled"}
              </p>
              <p className="muted">
                A plan assignment does not release unfinished modules. No
                charges or automatic renewals are processed.
              </p>
            </>
          ) : (
            <Empty
              title="No subscription assigned"
              description="Contact platform support to discuss a plan."
            />
          )}
        </Panel>
      )}
      {section === "modules" &&
        (() => {
          const visSummary = getModuleVisibilitySummary();
          return (
            <div className="stack-lg">
              <div className="notice">
                <strong>
                  Internal Testing &amp; Roadmap Hub · Commercial Release: 0 /{" "}
                  {visSummary.total} Released (All Coming Soon)
                </strong>
                <p>
                  Development progress is tracked independently of commercial
                  release locks: <strong>{visSummary.counts.Verified}</strong>{" "}
                  Verified ·{" "}
                  <strong>
                    {visSummary.counts["Ready for Internal Testing"]}
                  </strong>{" "}
                  Ready for Internal Testing ·{" "}
                  <strong>{visSummary.counts["In Development"]}</strong> In
                  Development ·{" "}
                  <strong>{visSummary.counts["Not Started"]}</strong> Not
                  Started ({visSummary.previewableCount} modules with authorized
                  internal preview links). Commercial billing, live payments,
                  and live OTA connections remain disabled.
                </p>
              </div>
              <div className="module-grid">
                {modules.map((m) => {
                  const vis = getModuleVisibility(m.id);
                  const previewHref = vis.previewPath
                    ? `${vis.previewPath}${propertyQuery}`
                    : null;
                  return (
                    <article key={m.id} id={m.id} className="module-card">
                      <div
                        style={{
                          display: "flex",
                          flexWrap: "wrap",
                          gap: 6,
                          alignItems: "center",
                          justifyContent: "space-between",
                        }}
                      >
                        <span className="eyebrow">
                          {m.group} · {vis.roadmapStages}
                        </span>
                        <div
                          style={{ display: "flex", flexWrap: "wrap", gap: 6 }}
                        >
                          <Badge
                            tone={
                              vis.devStatus === "Verified" ||
                              vis.devStatus === "Ready for Internal Testing"
                                ? "teal"
                                : "soon"
                            }
                          >
                            {vis.devStatus}
                          </Badge>
                          <Badge />
                        </div>
                      </div>
                      <span className="large-icon" aria-hidden="true">
                        ◇
                      </span>
                      <h3>{m.name}</h3>
                      <p className="small">
                        <strong>Implemented:</strong> {vis.implementedSummary}
                      </p>
                      <p className="small muted">
                        <strong>Pending / Unavailable:</strong>{" "}
                        {vis.pendingSummary}
                      </p>
                      {previewHref ? (
                        <Link href={previewHref} className="button">
                          Open internal preview →
                        </Link>
                      ) : (
                        <button disabled className="button outline">
                          Not yet available
                        </button>
                      )}
                    </article>
                  );
                })}
              </div>
            </div>
          );
        })()}
      {section === "support" && (
        <div className="dashboard-grid">
          <Panel title="Support history">
            {tickets.length ? (
              tickets.map((t) => (
                <article className="record" key={t.id}>
                  <Badge>{t.status}</Badge>
                  <h3>{t.subject}</h3>
                  <p>{t.message}</p>
                  <p className="small muted">Priority: {t.priority}</p>
                  {messages
                    .filter((m) => m.ticket_id === t.id)
                    .map((m) => (
                      <blockquote key={m.id}>
                        <b>{m.name}</b>
                        <p>{m.message}</p>
                      </blockquote>
                    ))}
                  <Form
                    endpoint="/api/workspace/reply"
                    values={{ propertyId: p.id, ticketId: t.id }}
                    label="Send reply"
                  >
                    <Textarea label="Reply" name="message" required />
                  </Form>
                </article>
              ))
            ) : (
              <Empty
                title="No support requests"
                description="When you need a hand, start a conversation here."
              />
            )}
          </Panel>
          <Panel title="How can we help?">
            <Form
              endpoint="/api/workspace/support"
              values={{ propertyId: p.id }}
              label="Create support request"
            >
              <Field label="Subject" name="subject" />
              <Select
                label="Priority"
                name="priority"
                options={["normal", "low", "high"]}
              />
              <Textarea label="Tell us more" name="message" required />
            </Form>
          </Panel>
        </div>
      )}
      {section === "reservations" && (
        <div className="stack-lg">
          <S2ReservationWorkbench
            propertyId={p.id}
            propertyName={p.name}
            currencyCode={(p.currency_code || "USD").toUpperCase()}
            locale={p.locale || "en"}
            rooms={rooms.map((r) => ({ id: r.id, name: r.name }))}
            ratePlans={ratePlans.map((rp) => ({
              id: rp.id,
              code: rp.code,
              name: rp.name,
              room_type_id: rp.room_type_id,
              base_rate_minor: String(rp.base_rate_minor),
            }))}
            guests={guests}
            reservations={reservations}
            folios={folios}
          />
          <S7ReservationsFolioTools
            propertyId={p.id}
            currencyCode={(p.currency_code || "USD").toUpperCase()}
            locale={p.locale || "en"}
            writable={writable}
            reservations={reservations}
            reservationRooms={reservationRooms}
            roomTypes={rooms.map((r) => ({ id: r.id, name: r.name }))}
            ratePlans={ratePlans.map((rp) => ({
              id: rp.id,
              code: rp.code,
              name: rp.name,
            }))}
            units={units.map((u) => ({
              id: u.id,
              unit_code: u.unit_code,
              name: u.name,
              room_type_id: u.room_type_id,
            }))}
            folios={folios}
            paymentIntents={paymentIntents}
            otherProperties={properties
              .filter((op) => op.id !== p.id)
              .map((op) => ({ id: op.id, name: op.name }))}
            sisterRoomTypes={sisterRoomTypes}
          />
        </div>
      )}
      {section === "guests" && (
        <div className="stack-lg">
          <S2GuestWorkbench
            propertyId={p.id}
            currencyCode={(p.currency_code || "USD").toUpperCase()}
            guests={guests}
            templates={regTemplates}
            cards={regCards}
            promos={promoCodes}
          />
          <S7GuestsTools
            propertyId={p.id}
            role={p.role}
            writable={writable}
            guests={guests}
          />
        </div>
      )}
      {section === "front-desk" && (
        <div className="stack-lg">
          <S2FrontDeskWorkbench
            propertyId={p.id}
            businessDate={
              p.business_date_iso || new Date().toISOString().slice(0, 10)
            }
            currencyCode={(p.currency_code || "USD").toUpperCase()}
            units={units.map((u) => ({
              id: u.id,
              unit_code: u.unit_code,
              name: u.name,
              room_type_name: u.room_type_name,
              housekeeping_status: u.housekeeping_status,
            }))}
            groups={groupBookings}
            shiftsCount={shiftsCount}
            nightAuditsCount={nightAuditsCount}
          />
          <S7FrontDeskTools
            propertyId={p.id}
            writable={writable}
            openShifts={openShifts}
            groups={groupBookings.map((g) => ({
              id: g.id,
              group_code: g.group_code,
              name: g.name,
            }))}
            guests={guests.map((g) => ({ id: g.id, full_name: g.full_name }))}
            roomTypes={rooms.map((r) => ({ id: r.id, name: r.name }))}
          />
        </div>
      )}
      {section === "housekeeping" && (
        <div className="stack-lg">
          <S3HousekeepingWorkbench
            propertyId={p.id}
            businessDate={activeBusinessDate}
            currencyCode={(p.currency_code || "USD").toUpperCase()}
            units={units.map((u) => ({
              id: u.id,
              unit_code: u.unit_code,
              name: u.name,
              room_type_name: u.room_type_name,
              housekeeping_status: u.housekeeping_status,
            }))}
            tasks={hkTasks}
            linenItems={linenItems}
            inHouseStays={inHouseStays}
          />
          <S7HousekeepingTools
            propertyId={p.id}
            requests={guestRequests}
            tasks={hkTasks.map((t) => ({
              id: t.id,
              task_type: t.task_type,
              status: t.status,
            }))}
            units={units.map((u) => ({ id: u.id, unit_code: u.unit_code }))}
          />
        </div>
      )}
      {section === "maintenance" && (
        <S3MaintenanceWorkbench
          propertyId={p.id}
          businessDate={activeBusinessDate}
          units={units.map((u) => ({
            id: u.id,
            unit_code: u.unit_code,
            name: u.name,
          }))}
          assets={maintAssets}
          tickets={maintTickets}
        />
      )}
      {section === "accounting" && (
        <div className="stack-lg">
          <S3AccountingWorkbench
            propertyId={p.id}
            businessDate={activeBusinessDate}
            currencyCode={(p.currency_code || "USD").toUpperCase()}
            countryCode={(p.country_code || "US").toUpperCase()}
            locale={p.locale || "en"}
            corporateAccounts={corporateAccounts}
            taxInvoices={taxInvoices}
            journals={journals}
            aging={aging}
          />
          <S7AccountingGstTools
            propertyId={p.id}
            currencyCode={(p.currency_code || "USD").toUpperCase()}
            locale={p.locale || "en"}
            role={p.role}
            writable={writable}
            taxInvoices={taxInvoices.map((inv) => ({
              id: inv.id,
              invoice_number: inv.invoice_number,
              buyer_name: inv.buyer_name,
              grand_total_minor: String(inv.grand_total_minor),
            }))}
            corporateAccounts={corporateAccounts.map((ca) => ({
              id: ca.id,
              account_code: ca.account_code,
              legal_name: ca.legal_name,
            }))}
            reservations={reservations.map((r) => ({
              id: r.id,
              confirmation_code: r.confirmation_code,
            }))}
            folios={folios.map((f) => ({
              id: f.id,
              folio_number: f.folio_number,
              reservation_id: f.reservation_id,
            }))}
            paymentIntents={paymentIntents}
            cityLedger={cityLedger}
            vendorExpenses={vendorExpenses}
            commissions={agentCommissions}
            paymentLinks={paymentLinks}
            disputes={paymentDisputes}
            saasInvoices={saasInvoices}
          />
        </div>
      )}
      {section === "reports" && (
        <S3ReportsWorkbench
          propertyId={p.id}
          startDate={activeBusinessDate}
          endDate={activeBusinessDate}
          locale={p.locale || "en"}
          managerReport={managerReport}
          ownerRollup={ownerRollup}
          exportRuns={exportRuns}
        />
      )}
      {section === "channels" && (
        <div className="stack-lg">
          <S4ChannelManagerWorkbench
            propertyId={p.id}
            businessDate={activeBusinessDate}
            currencyCode={(p.currency_code || "USD").toUpperCase()}
            locale={p.locale || "en"}
            writable={writable}
            schemaReady={hasS41}
            channels={s4Channels}
            providers={s4Providers}
            routes={s4Routes}
            credentials={s4Credentials}
            rooms={rooms.map((r) => ({ id: r.id, name: r.name }))}
            ratePlans={ratePlans.map((rp) => ({
              id: rp.id,
              code: rp.code,
              name: rp.name,
            }))}
            roomMappings={s4RoomMappings}
            rateMappings={s4RateMappings}
            commercialRules={s4CommercialRules}
            outbox={s4Outbox}
            migrations={s4Migrations}
            reconciliations={s4Reconciliations}
            payouts={s4Payouts}
            healthAlerts={s4HealthAlerts}
          />
          <S7GrowthChannelsEnterpriseTools
            mode="channels"
            propertyId={p.id}
            writable={writable}
            routes={s4Routes.map((r) => ({
              id: r.id,
              channel_name: r.channel_name,
              provider_name: r.provider_name,
            }))}
            payouts={s4Payouts.map((po) => ({
              id: String(po.id),
              expected_payout_minor: String(po.expected_payout_minor),
              status: String(po.status),
            }))}
          />
        </div>
      )}
      {section === "revenue" && (
        <S5RevenueWorkbench
          propertyId={p.id}
          businessDate={activeBusinessDate}
          currencyCode={(p.currency_code || "USD").toUpperCase()}
          locale={p.locale || "en"}
          writable={writable}
          schemaReady={hasS51}
          rooms={rooms.map((r) => ({ id: r.id, name: r.name }))}
          snapshot={s5RevenueSnapshot}
        />
      )}
      {section === "messaging" && (
        <div className="stack-lg">
          <S5MessagingLoyaltyWorkbench
            propertyId={p.id}
            currencyCode={(p.currency_code || "USD").toUpperCase()}
            countryCode={(p.country_code || "US").toUpperCase()}
            writable={writable}
            schemaReady={hasS52}
            guests={guests.map((g) => ({
              id: g.id,
              first_name: g.first_name,
              last_name: g.last_name,
            }))}
            overview={s5GuestGrowth}
          />
          <S7MessagingTools
            propertyId={p.id}
            writable={writable}
            guests={guests.map((g) => ({ id: g.id, full_name: g.full_name }))}
            reviews={(s5GuestGrowth?.reviews ?? []).map((rv) => ({
              id: String(rv.id),
              reviewer_name: String(rv.source_channel ?? "direct_survey"),
              rating: Number(rv.overall_rating ?? 5),
              status: String(rv.issue_status ?? "open"),
            }))}
            loyaltyAccounts={(s5GuestGrowth?.loyaltyAccounts ?? []).map(
              (la) => ({
                id: String(la.id),
                member_number: String(la.member_code ?? la.id),
                points_balance: Number(la.points_balance ?? 0),
              }),
            )}
          />
        </div>
      )}
      {section === "growth" && (
        <div className="stack-lg">
          <S5GrowthDistributionWorkbench
            propertyId={p.id}
            businessDate={activeBusinessDate}
            currencyCode={(p.currency_code || "USD").toUpperCase()}
            locale={p.locale || "en"}
            writable={writable}
            schemaReady={hasS53}
            overview={s5DistributionGrowth}
          />
          <S7GrowthChannelsEnterpriseTools
            mode="growth"
            propertyId={p.id}
            writable={writable}
            abandonedCarts={(s5DistributionGrowth?.abandonedCarts ?? []).map(
              (c) => ({
                id: String(c.id),
                guest_email: String(c.guest_email ?? "guest"),
                status: String(c.recovery_status ?? "abandoned"),
              }),
            )}
          />
        </div>
      )}
      {section === "pos" && (
        <div className="stack-lg">
          <S6PosKitchenWorkbench
            propertyId={p.id}
            currencyCode={(p.currency_code || "USD").toUpperCase()}
            locale={p.locale || "en"}
            writable={writable}
            schemaReady={hasS61}
            overview={s6PosKitchen}
          />
          <S7PosDiningTools
            propertyId={p.id}
            writable={writable}
            outlets={(s6PosKitchen?.outlets ?? []).map((o) => ({
              id: String(o.id),
              code: String(o.code),
              name: String(o.name),
            }))}
            orders={(s6PosKitchen?.orders ?? []).map((o) => ({
              id: String(o.id),
              order_number: String(o.order_number),
              status: String(o.status),
              total_minor: String(o.total_minor),
              folio_posted_line_id: o.folio_posted_line_id
                ? String(o.folio_posted_line_id)
                : null,
            }))}
            folios={folios.map((f) => ({
              id: f.id,
              folio_number: f.folio_number,
            }))}
            reservations={reservations.map((r) => ({
              id: r.id,
              confirmation_code: r.confirmation_code,
              guest_name: r.guest_name,
              check_in_iso: r.check_in_iso,
              check_out_iso: r.check_out_iso,
            }))}
          />
        </div>
      )}
      {section === "activities" && (
        <S6ActivitiesOwnerWorkbench
          propertyId={p.id}
          businessDate={activeBusinessDate}
          currencyCode={(p.currency_code || "USD").toUpperCase()}
          locale={p.locale || "en"}
          writable={writable}
          schemaReady={hasS62}
          overview={s6ActivitiesBanquets}
        />
      )}
      {section === "banquets" && (
        <S6BanquetsEventsWorkbench
          propertyId={p.id}
          businessDate={activeBusinessDate}
          currencyCode={(p.currency_code || "USD").toUpperCase()}
          locale={p.locale || "en"}
          writable={writable}
          schemaReady={hasS62}
          overview={s6ActivitiesBanquets}
        />
      )}
      {section === "enterprise" && (
        <div className="stack-lg">
          <S6EnterpriseSecurityApiWorkbench
            propertyId={p.id}
            countryCode={(p.country_code || "US").toUpperCase()}
            writable={writable}
            schemaReady={hasS63}
            overview={s6EnterpriseSecurity}
          />
          <S7GrowthChannelsEnterpriseTools
            mode="enterprise"
            propertyId={p.id}
            writable={writable}
            apiClients={(s6EnterpriseSecurity?.apiClients ?? []).map((c) => ({
              id: String(c.id),
              client_name: String(c.client_name),
              key_prefix: String(c.key_prefix),
              status: String(c.status),
            }))}
          />
        </div>
      )}
      {section === "settings" && <AccountSecurity user={u} />}
      {section === "settings" && (
        <div className="dashboard-grid">
          <Panel title="Account details">
            <h3>{u.name}</h3>
            <p>{u.email}</p>
            <p>
              Property role: <Badge tone="teal">{p.role}</Badge>
              {activeCustomRole && (
                <>
                  {" "}
                  · Custom RBAC:{" "}
                  <Badge tone="gold">{activeCustomRole.role_name}</Badge>
                </>
              )}
            </p>
            <Link href="/reset-password" className="button outline">
              Reset password
            </Link>
          </Panel>
          <Panel title="Security & Two-Factor Authentication (TOTP)">
            <h3>Scoped access. Mandatory MFA when enrolled.</h3>
            <p className="muted">
              Sessions expire after seven days. Password resets revoke all
              existing sessions. Property and custom RBAC permissions are
              enforced on every server request.
            </p>
            <Badge tone={mfaSummary.verifiedCount > 0 ? "teal" : "gold"}>
              {mfaSummary.verifiedCount > 0
                ? "Two-factor authentication · Enforced on login"
                : "Two-factor authentication · Ready to enroll"}
            </Badge>
            {p.role !== "platform_inspector" && (
              <MfaSettingsCard
                propertyId={p.id}
                mfaVerifiedCount={mfaSummary.verifiedCount}
                remainingRecoveryCodes={mfaSummary.unusedRecoveryCodes}
              />
            )}
          </Panel>
        </div>
      )}
    </Workspace>
  );
}
