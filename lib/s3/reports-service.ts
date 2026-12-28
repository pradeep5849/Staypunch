import { createHash } from "node:crypto";
import type { PoolClient } from "pg";
import { z } from "zod";
import { audit } from "../db";
import { assertIsoDate } from "../global/time";
import { sanitizeCsvCell } from "./accounting-gst-service";
import { type Actor, HttpError } from "../security";

export const REPORT_FORMULA_VERSION = "s3-kpi-v1";

export const REPORT_KINDS = [
  "manager_daily",
  "owner_rollup",
  "revenue_kpis",
  "booking_sources",
  "commissions_taxes_payments",
  "operations_sla",
  "revenue_breakdown",
  "custom_financial",
] as const;
export type ReportKind = (typeof REPORT_KINDS)[number];

export const REPORT_LINEAGE_DEFINITIONS = {
  formulaVersion: REPORT_FORMULA_VERSION,
  definitions: {
    occupancyBps:
      "round_half_up((sold_room_nights * 10000) / available_room_nights); 0 when available_room_nights = 0",
    adrMinor:
      "round_half_up(room_revenue_minor / sold_room_nights); 0 when sold_room_nights = 0",
    netAdrMinor:
      "round_half_up(max(0, room_revenue_minor - commission_minor) / sold_room_nights)",
    revParMinor:
      "round_half_up(room_revenue_minor / available_room_nights); 0 when available_room_nights = 0",
    averageLos:
      "mean(check_out_date - check_in_date) across non-cancelled overnight reservations",
    averageLeadTimeDays:
      "mean(check_in_date - business_date_created) across reservations created in range",
    housekeepingCompletionPct:
      "round((completed_or_inspected_tasks * 100) / total_non_cancelled_tasks)",
    maintenanceSlaCompliancePct:
      "round((resolved_within_sla * 100) / total_resolved_tickets)",
  },
  sourceTables: [
    "inventory_calendar",
    "reservations",
    "reservation_rooms",
    "room_types",
    "rate_plans",
    "folio_line_items",
    "payment_intents",
    "tax_invoices",
    "agent_commissions",
    "housekeeping_tasks",
    "maintenance_tickets",
    "guest_service_requests",
    "night_audit_runs",
  ],
} as const;

// ─── Pure Reconciled KPI & Export Builders (Unit-Testable) ────────────────────

export function divBigIntHalfUp(
  numerator: bigint,
  denominator: bigint,
): bigint {
  if (denominator <= BigInt(0) || numerator <= BigInt(0)) return BigInt(0);
  return (numerator + denominator / BigInt(2)) / denominator;
}

export function computeHospitalityKpis(input: {
  availableRoomNights: number;
  soldRoomNights: number;
  roomRevenueMinor: bigint;
  commissionMinor: bigint;
}) {
  const avail = Math.max(0, Math.trunc(input.availableRoomNights));
  const sold = Math.max(0, Math.trunc(input.soldRoomNights));
  const occupancyBps =
    avail === 0
      ? 0
      : Number(divBigIntHalfUp(BigInt(sold) * BigInt(10000), BigInt(avail)));
  const adrMinor =
    sold === 0
      ? BigInt(0)
      : divBigIntHalfUp(input.roomRevenueMinor, BigInt(sold));
  const netRevenueMinor =
    input.roomRevenueMinor - input.commissionMinor < BigInt(0)
      ? BigInt(0)
      : input.roomRevenueMinor - input.commissionMinor;
  const netAdrMinor =
    sold === 0 ? BigInt(0) : divBigIntHalfUp(netRevenueMinor, BigInt(sold));
  const revParMinor =
    avail === 0
      ? BigInt(0)
      : divBigIntHalfUp(input.roomRevenueMinor, BigInt(avail));

  return {
    availableRoomNights: avail,
    soldRoomNights: sold,
    occupancyBps,
    occupancyPercent: Number((occupancyBps / 100).toFixed(2)),
    roomRevenueMinor: input.roomRevenueMinor.toString(),
    commissionMinor: input.commissionMinor.toString(),
    adrMinor: adrMinor.toString(),
    netAdrMinor: netAdrMinor.toString(),
    revParMinor: revParMinor.toString(),
  };
}

export type PropertyRollupRow = {
  propertyId: string;
  propertyName: string;
  countryCode: string;
  timezone: string;
  currencyCode: string;
  availableRoomNights: number;
  soldRoomNights: number;
  roomRevenueMinor: bigint;
  fbAndActivityRevenueMinor: bigint;
  taxCollectedMinor: bigint;
  commissionMinor: bigint;
};

/**
 * Multi-property owner rollups strictly partition financial sums by ISO 4217 currency code
 * so heterogeneous international portfolios (D-010) never sum incompatible currencies.
 */
export function rollupMultiPropertyByCurrency(
  rows: readonly PropertyRollupRow[],
) {
  const byCurrency = new Map<
    string,
    {
      currencyCode: string;
      propertyCount: number;
      availableRoomNights: number;
      soldRoomNights: number;
      roomRevenueMinor: bigint;
      fbAndActivityRevenueMinor: bigint;
      taxCollectedMinor: bigint;
      commissionMinor: bigint;
    }
  >();

  for (const r of rows) {
    const existing = byCurrency.get(r.currencyCode) ?? {
      currencyCode: r.currencyCode,
      propertyCount: 0,
      availableRoomNights: 0,
      soldRoomNights: 0,
      roomRevenueMinor: BigInt(0),
      fbAndActivityRevenueMinor: BigInt(0),
      taxCollectedMinor: BigInt(0),
      commissionMinor: BigInt(0),
    };
    existing.propertyCount += 1;
    existing.availableRoomNights += r.availableRoomNights;
    existing.soldRoomNights += r.soldRoomNights;
    existing.roomRevenueMinor += r.roomRevenueMinor;
    existing.fbAndActivityRevenueMinor += r.fbAndActivityRevenueMinor;
    existing.taxCollectedMinor += r.taxCollectedMinor;
    existing.commissionMinor += r.commissionMinor;
    byCurrency.set(r.currencyCode, existing);
  }

  return Array.from(byCurrency.values())
    .sort((a, b) => a.currencyCode.localeCompare(b.currencyCode))
    .map((g) => ({
      currencyCode: g.currencyCode,
      propertyCount: g.propertyCount,
      ...computeHospitalityKpis({
        availableRoomNights: g.availableRoomNights,
        soldRoomNights: g.soldRoomNights,
        roomRevenueMinor: g.roomRevenueMinor,
        commissionMinor: g.commissionMinor,
      }),
      fbAndActivityRevenueMinor: g.fbAndActivityRevenueMinor.toString(),
      taxCollectedMinor: g.taxCollectedMinor.toString(),
    }));
}

export function buildCsvExport(
  columns: readonly string[],
  rows: readonly Record<string, unknown>[],
): { content: string; sha256: string } {
  const header = columns.map(sanitizeCsvCell).join(",");
  const body = rows.map((row) =>
    columns.map((c) => sanitizeCsvCell(row[c] ?? "")).join(","),
  );
  const content = [header, ...body].join("\n") + "\n";
  const sha256 = createHash("sha256").update(content, "utf8").digest("hex");
  return { content, sha256 };
}

function escapeXml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export function buildSpreadsheetXmlExport(
  sheetName: string,
  columns: readonly string[],
  rows: readonly Record<string, unknown>[],
): { content: string; sha256: string } {
  const safeSheet = escapeXml(
    sheetName.replace(/[\\/?*[\]:]/g, "").slice(0, 31) || "Report",
  );
  const headerCells = columns
    .map(
      (c) =>
        `<Cell><Data ss:Type="String">${escapeXml(sanitizeCsvCell(c))}</Data></Cell>`,
    )
    .join("");
  const dataRows = rows
    .map((r) => {
      const cells = columns
        .map((c) => {
          const val = r[c];
          const text = sanitizeCsvCell(val ?? "");
          return `<Cell><Data ss:Type="String">${escapeXml(text)}</Data></Cell>`;
        })
        .join("");
      return `<Row>${cells}</Row>`;
    })
    .join("\n");

  const content = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<?mso-application progid="Excel.Sheet"?>`,
    `<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">`,
    `<Worksheet ss:Name="${safeSheet}"><Table>`,
    `<Row>${headerCells}</Row>`,
    dataRows,
    `</Table></Worksheet></Workbook>`,
  ].join("\n");
  const sha256 = createHash("sha256").update(content, "utf8").digest("hex");
  return { content, sha256 };
}

// ─── Validation Schemas ───────────────────────────────────────────────────────

const isoDate = z
  .string()
  .trim()
  .refine((v) => {
    try {
      assertIsoDate(v);
      return true;
    } catch {
      return false;
    }
  }, "Invalid ISO date (YYYY-MM-DD)");

const saveReportDefSchema = z.object({
  name: z.string().trim().min(2).max(140),
  reportKind: z.enum(REPORT_KINDS),
  requiredPermission: z
    .enum(["property.read", "property.write", "staff.write"])
    .default("property.read"),
  filters: z.record(z.string(), z.unknown()).default({}),
  columns: z.array(z.string().trim().min(1).max(80)).max(40).default([]),
  scheduleCron: z.string().trim().max(80).nullable().optional(),
  recipientEmails: z.array(z.string().email()).max(20).default([]),
});

const exportReportSchema = z.object({
  reportDefinitionId: z.string().uuid().nullable().optional(),
  reportKind: z.enum(REPORT_KINDS),
  exportFormat: z.enum(["json", "csv", "xlsx_xml"]).default("csv"),
  startDate: isoDate,
  endDate: isoDate,
});

// ─── Reconciled PostgreSQL Analytics & Reporting Services ─────────────────────

export async function getDailyManagerReport(
  db: PoolClient,
  propertyId: string,
  startDate: string,
  endDate: string,
) {
  assertIsoDate(startDate);
  assertIsoDate(endDate);
  if (endDate < startDate) {
    throw new HttpError(400, "endDate must be on or after startDate");
  }

  const prop = (
    await db.query<{
      id: string;
      name: string;
      country_code: string | null;
      timezone: string;
      currency_code: string;
      currency_minor_units: number;
      current_business_date: string | null;
    }>(
      `SELECT id, name, country_code, timezone, currency_code, currency_minor_units,
              to_char(current_business_date,'YYYY-MM-DD') AS current_business_date
       FROM properties WHERE id=$1`,
      [propertyId],
    )
  ).rows[0];
  if (!prop) throw new HttpError(404, "Property not found");

  // 1. Capacity & Sold Room Nights (L-02).
  const capRow = (
    await db.query<{ available_nights: number; committed_nights: number }>(
      `SELECT coalesce(sum(greatest(0, total_capacity - blocked_count)), 0)::int AS available_nights,
              coalesce(sum(committed_count), 0)::int AS committed_nights
       FROM inventory_calendar
       WHERE property_id=$1 AND stay_date BETWEEN $2::date AND $3::date`,
      [propertyId, startDate, endDate],
    )
  ).rows[0];

  // Fallback/reconcile sold nights directly from non-cancelled reservation_rooms overlapping the window.
  const soldRow = (
    await db.query<{ sold_nights: number }>(
      `SELECT coalesce(sum(
         greatest(0, least(rr.check_out_date, ($3::date + 1)) - greatest(rr.check_in_date, $2::date))
       ), 0)::int AS sold_nights
       FROM reservation_rooms rr
       JOIN reservations r ON r.id = rr.reservation_id AND r.property_id = rr.property_id
       WHERE rr.property_id=$1
         AND r.status IN ('confirmed','in_house','checked_out')
         AND rr.status <> 'cancelled'
         AND rr.check_in_date <= $3::date
         AND rr.check_out_date > $2::date`,
      [propertyId, startDate, endDate],
    )
  ).rows[0];

  // 2. Real Folio Revenue & Taxes (L-02, L-04, L-05).
  const revRow = (
    await db.query<{
      room_rev: string;
      fb_rev: string;
      activity_rev: string;
      extra_rev: string;
      tax_rev: string;
      discounts: string;
    }>(
      `SELECT
         coalesce(sum(amount_minor) FILTER (WHERE direction='debit' AND entry_type IN ('room_charge','package')),0)::text AS room_rev,
         coalesce(sum(amount_minor) FILTER (WHERE direction='debit' AND entry_type='fb_charge'),0)::text AS fb_rev,
         coalesce(sum(amount_minor) FILTER (WHERE direction='debit' AND entry_type='activity_charge'),0)::text AS activity_rev,
         coalesce(sum(amount_minor) FILTER (WHERE direction='debit' AND entry_type IN ('extra_fee','early_checkin','late_checkout')),0)::text AS extra_rev,
         coalesce(sum(amount_minor) FILTER (WHERE direction='debit' AND entry_type='tax'),0)::text AS tax_rev,
         coalesce(sum(amount_minor) FILTER (WHERE direction='credit' AND entry_type='discount'),0)::text AS discounts
       FROM folio_line_items
       WHERE property_id=$1 AND business_date BETWEEN $2::date AND $3::date`,
      [propertyId, startDate, endDate],
    )
  ).rows[0];

  // 3. Commissions, Payout Delays, Taxes & Payment Failures (L-04).
  const commRow = (
    await db.query<{
      total_commission: string;
      pending_payout_count: number;
      disputed_payout_count: number;
    }>(
      `SELECT
         coalesce(sum(ac.commission_minor),0)::text AS total_commission,
         count(*) FILTER (WHERE ac.status IN ('accrued','invoiced'))::int AS pending_payout_count,
         count(*) FILTER (WHERE ac.status='disputed')::int AS disputed_payout_count
       FROM agent_commissions ac
       JOIN reservations r ON r.id = ac.reservation_id AND r.property_id = ac.property_id
       WHERE ac.property_id=$1 AND r.business_date_created BETWEEN $2::date AND $3::date`,
      [propertyId, startDate, endDate],
    )
  ).rows[0];

  const payRow = (
    await db.query<{
      failed_count: number;
      pending_reconciliation_count: number;
      captured_minor: string;
    }>(
      `SELECT
         count(*) FILTER (WHERE pi.status IN ('failed','timed_out'))::int AS failed_count,
         count(*) FILTER (WHERE pi.status='pending_reconciliation')::int AS pending_reconciliation_count,
         coalesce(sum(pi.captured_minor),0)::text AS captured_minor
       FROM payment_intents pi
       JOIN reservations r ON r.id = pi.reservation_id AND r.property_id = pi.property_id
       WHERE pi.property_id=$1 AND r.business_date_created BETWEEN $2::date AND $3::date`,
      [propertyId, startDate, endDate],
    )
  ).rows[0];

  const taxInvRow = (
    await db.query<{
      invoice_count: number;
      credit_note_count: number;
      invoiced_tax_minor: string;
    }>(
      `SELECT
         count(*) FILTER (WHERE document_type='tax_invoice' AND status='issued')::int AS invoice_count,
         count(*) FILTER (WHERE document_type='credit_note' AND status='issued')::int AS credit_note_count,
         coalesce(sum(total_tax_minor) FILTER (WHERE document_type='tax_invoice' AND status='issued'),0)::text AS invoiced_tax_minor
       FROM tax_invoices
       WHERE property_id=$1 AND issue_business_date BETWEEN $2::date AND $3::date`,
      [propertyId, startDate, endDate],
    )
  ).rows[0];

  // 4. Booking Sources, Cancellations, No-Shows, Pickup, Lead Time & LOS (L-02, L-03).
  const bookingSources = (
    await db.query<{
      booking_source: string;
      reservation_count: number;
      cancelled_count: number;
      no_show_count: number;
      quoted_total_minor: string;
      avg_los: string;
      avg_lead_days: string;
    }>(
      `SELECT
         booking_source,
         count(*)::int AS reservation_count,
         count(*) FILTER (WHERE status='cancelled')::int AS cancelled_count,
         count(*) FILTER (WHERE status='no_show')::int AS no_show_count,
         coalesce(sum(quoted_total_minor) FILTER (WHERE status NOT IN ('cancelled','no_show')),0)::text AS quoted_total_minor,
         coalesce(round(avg(greatest(1, check_out_date - check_in_date))::numeric, 2), 0)::text AS avg_los,
         coalesce(round(avg(greatest(0, check_in_date - business_date_created))::numeric, 2), 0)::text AS avg_lead_days
       FROM reservations
       WHERE property_id=$1 AND business_date_created BETWEEN $2::date AND $3::date
       GROUP BY booking_source
       ORDER BY reservation_count DESC, booking_source ASC`,
      [propertyId, startDate, endDate],
    )
  ).rows;

  // Pickup & Pace by business_date_created (L-02).
  const pickupByDate = (
    await db.query<{
      business_date: string;
      bookings_created: number;
      pickup_total_minor: string;
    }>(
      `SELECT
         to_char(business_date_created,'YYYY-MM-DD') AS business_date,
         count(*) FILTER (WHERE status NOT IN ('cancelled','no_show'))::int AS bookings_created,
         coalesce(sum(quoted_total_minor) FILTER (WHERE status NOT IN ('cancelled','no_show')),0)::text AS pickup_total_minor
       FROM reservations
       WHERE property_id=$1 AND business_date_created BETWEEN $2::date AND $3::date
       GROUP BY business_date_created
       ORDER BY business_date_created ASC`,
      [propertyId, startDate, endDate],
    )
  ).rows;

  // 5. Housekeeping Productivity & Maintenance / Guest Request SLA (L-05).
  const hkRow = (
    await db.query<{
      total_tasks: number;
      completed_tasks: number;
      inspected_tasks: number;
    }>(
      `SELECT
         count(*) FILTER (WHERE status <> 'cancelled')::int AS total_tasks,
         count(*) FILTER (WHERE status IN ('completed','inspected'))::int AS completed_tasks,
         count(*) FILTER (WHERE status='inspected')::int AS inspected_tasks
       FROM housekeeping_tasks
       WHERE property_id=$1 AND business_date BETWEEN $2::date AND $3::date`,
      [propertyId, startDate, endDate],
    )
  ).rows[0];

  const mtRow = (
    await db.query<{
      total_tickets: number;
      resolved_tickets: number;
      resolved_within_sla: number;
      escalated_tickets: number;
    }>(
      `SELECT
         count(*)::int AS total_tickets,
         count(*) FILTER (WHERE status IN ('resolved','closed'))::int AS resolved_tickets,
         count(*) FILTER (WHERE status IN ('resolved','closed') AND resolved_at IS NOT NULL AND resolved_at <= sla_due_at)::int AS resolved_within_sla,
         count(*) FILTER (WHERE escalation_level > 0)::int AS escalated_tickets
       FROM maintenance_tickets
       WHERE property_id=$1
         AND coalesce(downtime_start_date, sla_due_at::date, created_at::date) BETWEEN $2::date AND $3::date`,
      [propertyId, startDate, endDate],
    )
  ).rows[0];

  const qrRow = (
    await db.query<{
      total_requests: number;
      completed_requests: number;
      escalated_requests: number;
    }>(
      `SELECT
         count(*)::int AS total_requests,
         count(*) FILTER (WHERE status='completed')::int AS completed_requests,
         count(*) FILTER (WHERE escalation_level > 0)::int AS escalated_requests
       FROM guest_service_requests
       WHERE property_id=$1
         AND coalesce(sla_due_at::date, created_at::date) BETWEEN $2::date AND $3::date`,
      [propertyId, startDate, endDate],
    )
  ).rows[0];

  // 6. Revenue Breakdown by Room Type & Rate Plan (L-06).
  const revenueByRoomType = (
    await db.query<{
      room_type_id: string;
      room_type_name: string;
      booking_count: number;
      room_revenue_minor: string;
      tax_minor: string;
    }>(
      `SELECT
         rt.id AS room_type_id,
         rt.name AS room_type_name,
         count(rr.id)::int AS booking_count,
         coalesce(sum(rr.room_total_minor),0)::text AS room_revenue_minor,
         coalesce(sum(rr.tax_total_minor),0)::text AS tax_minor
       FROM reservation_rooms rr
       JOIN reservations r ON r.id = rr.reservation_id AND r.property_id = rr.property_id
       JOIN room_types rt ON rt.id = rr.room_type_id AND rt.property_id = rr.property_id
       WHERE rr.property_id=$1
         AND r.status IN ('confirmed','in_house','checked_out')
         AND rr.status <> 'cancelled'
         AND rr.check_in_date <= $3::date
         AND rr.check_out_date > $2::date
       GROUP BY rt.id, rt.name
       ORDER BY sum(rr.room_total_minor) DESC`,
      [propertyId, startDate, endDate],
    )
  ).rows;

  const revenueByRatePlan = (
    await db.query<{
      rate_plan_code: string;
      rate_plan_name: string;
      booking_count: number;
      room_revenue_minor: string;
    }>(
      `SELECT
         coalesce(rp.code, 'UNASSIGNED') AS rate_plan_code,
         coalesce(rp.name, 'Unassigned Rate Plan') AS rate_plan_name,
         count(rr.id)::int AS booking_count,
         coalesce(sum(rr.room_total_minor),0)::text AS room_revenue_minor
       FROM reservation_rooms rr
       JOIN reservations r ON r.id = rr.reservation_id AND r.property_id = rr.property_id
       LEFT JOIN rate_plans rp ON rp.id = rr.rate_plan_id AND rp.property_id = rr.property_id
       WHERE rr.property_id=$1
         AND r.status IN ('confirmed','in_house','checked_out')
         AND rr.status <> 'cancelled'
         AND rr.check_in_date <= $3::date
         AND rr.check_out_date > $2::date
       GROUP BY rp.code, rp.name
       ORDER BY sum(rr.room_total_minor) DESC`,
      [propertyId, startDate, endDate],
    )
  ).rows;

  // Room revenue uses posted folio room/package charges when present, otherwise committed reservation_rooms totals for forward pace/forecast clarity.
  const postedRoomMinor = BigInt(revRow.room_rev);
  const bookedRoomMinor = revenueByRoomType.reduce(
    (acc, r) => acc + BigInt(r.room_revenue_minor),
    BigInt(0),
  );
  const effectiveRoomRevenueMinor =
    postedRoomMinor > BigInt(0) ? postedRoomMinor : bookedRoomMinor;

  const kpis = computeHospitalityKpis({
    availableRoomNights: capRow.available_nights,
    soldRoomNights: Math.max(capRow.committed_nights, soldRow.sold_nights),
    roomRevenueMinor: effectiveRoomRevenueMinor,
    commissionMinor: BigInt(commRow.total_commission),
  });

  const hkCompletionPct =
    hkRow.total_tasks === 0
      ? 0
      : Math.round((hkRow.completed_tasks * 100) / hkRow.total_tasks);
  const mtSlaPct =
    mtRow.resolved_tickets === 0
      ? 0
      : Math.round((mtRow.resolved_within_sla * 100) / mtRow.resolved_tickets);

  return {
    property: {
      id: prop.id,
      name: prop.name,
      countryCode: prop.country_code ?? "UNSET",
      timezone: prop.timezone,
      currencyCode: prop.currency_code,
      currencyMinorUnits: prop.currency_minor_units,
      reconciledBusinessDate: prop.current_business_date,
    },
    dateRange: { startDate, endDate },
    kpis,
    revenueSummary: {
      postedRoomRevenueMinor: revRow.room_rev,
      bookedRoomRevenueMinor: bookedRoomMinor.toString(),
      fbRevenueMinor: revRow.fb_rev,
      activityRevenueMinor: revRow.activity_rev,
      extraFeeRevenueMinor: revRow.extra_rev,
      taxCollectedMinor: revRow.tax_rev,
      discountsMinor: revRow.discounts,
    },
    commissionsTaxesPayments: {
      totalCommissionMinor: commRow.total_commission,
      pendingPayoutCount: commRow.pending_payout_count,
      disputedPayoutCount: commRow.disputed_payout_count,
      paymentFailureCount: payRow.failed_count,
      pendingReconciliationCount: payRow.pending_reconciliation_count,
      capturedMinor: payRow.captured_minor,
      taxInvoiceCount: taxInvRow.invoice_count,
      creditNoteCount: taxInvRow.credit_note_count,
      invoicedTaxMinor: taxInvRow.invoiced_tax_minor,
    },
    operations: {
      housekeepingTotalTasks: hkRow.total_tasks,
      housekeepingCompletedTasks: hkRow.completed_tasks,
      housekeepingInspectedTasks: hkRow.inspected_tasks,
      housekeepingCompletionPct: hkCompletionPct,
      maintenanceTotalTickets: mtRow.total_tickets,
      maintenanceResolvedTickets: mtRow.resolved_tickets,
      maintenanceSlaCompliancePct: mtSlaPct,
      maintenanceEscalatedTickets: mtRow.escalated_tickets,
      guestRequestsTotal: qrRow.total_requests,
      guestRequestsCompleted: qrRow.completed_requests,
      guestRequestsEscalated: qrRow.escalated_requests,
    },
    bookingSources,
    pickupByDate,
    revenueByRoomType,
    revenueByRatePlan,
    lineage: {
      ...REPORT_LINEAGE_DEFINITIONS,
      reconciledAtUtc: new Date().toISOString(),
    },
  };
}

export async function getOwnerMultiPropertyRollup(
  db: PoolClient,
  user: Actor,
  startDate: string,
  endDate: string,
) {
  assertIsoDate(startDate);
  assertIsoDate(endDate);
  const props = (
    await db.query<{
      id: string;
      name: string;
      country_code: string | null;
      timezone: string;
      currency_code: string;
    }>(
      user.platform_role === "super_admin"
        ? "SELECT id, name, country_code, timezone, currency_code FROM properties ORDER BY name"
        : `SELECT p.id, p.name, p.country_code, p.timezone, p.currency_code
           FROM properties p
           JOIN memberships m ON m.property_id = p.id
           WHERE m.user_id = $1
           ORDER BY p.name`,
      user.platform_role === "super_admin" ? [] : [user.id],
    )
  ).rows;

  const perProperty: PropertyRollupRow[] = [];
  const detailed = [];
  for (const p of props) {
    const rep = await getDailyManagerReport(db, p.id, startDate, endDate);
    perProperty.push({
      propertyId: p.id,
      propertyName: p.name,
      countryCode: p.country_code ?? "UNSET",
      timezone: p.timezone,
      currencyCode: p.currency_code,
      availableRoomNights: rep.kpis.availableRoomNights,
      soldRoomNights: rep.kpis.soldRoomNights,
      roomRevenueMinor: BigInt(rep.kpis.roomRevenueMinor),
      fbAndActivityRevenueMinor:
        BigInt(rep.revenueSummary.fbRevenueMinor) +
        BigInt(rep.revenueSummary.activityRevenueMinor),
      taxCollectedMinor: BigInt(rep.revenueSummary.taxCollectedMinor),
      commissionMinor: BigInt(rep.kpis.commissionMinor),
    });
    detailed.push({
      propertyId: p.id,
      propertyName: p.name,
      countryCode: p.country_code ?? "UNSET",
      timezone: p.timezone,
      currencyCode: p.currency_code,
      kpis: rep.kpis,
      revenueSummary: rep.revenueSummary,
    });
  }

  return {
    dateRange: { startDate, endDate },
    propertyCount: props.length,
    currencyRollups: rollupMultiPropertyByCurrency(perProperty),
    properties: detailed,
    lineage: {
      ...REPORT_LINEAGE_DEFINITIONS,
      multiCurrencyPolicy:
        "Financial rollups are strictly grouped by ISO 4217 currencyCode; heterogeneous currencies are never summed (D-010).",
    },
  };
}

export async function saveCustomReportDefinition(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  rawInput: unknown,
) {
  const d = saveReportDefSchema.parse(rawInput);
  const prop = (
    await db.query<{ organization_id: string }>(
      "SELECT organization_id FROM properties WHERE id=$1",
      [propertyId],
    )
  ).rows[0];
  if (!prop) throw new HttpError(404, "Property not found");

  const def = (
    await db.query(
      `INSERT INTO report_definitions(
         organization_id,property_id,name,report_kind,required_permission,
         filters,columns,schedule_cron,schedule_enabled,recipient_emails,created_by
       )
       VALUES($1,$2,$3,$4,$5,$6::jsonb,$7::jsonb,$8,false,$9::jsonb,$10)
       RETURNING *`,
      [
        prop.organization_id,
        propertyId,
        d.name,
        d.reportKind,
        d.requiredPermission,
        JSON.stringify(d.filters),
        JSON.stringify(d.columns),
        d.scheduleCron ?? null,
        JSON.stringify(d.recipientEmails),
        user.id,
      ],
    )
  ).rows[0];
  await audit(
    db,
    user.id,
    "reports.definition.create",
    "report_definition",
    def.id,
  );
  return def;
}

export async function exportReportWithLineage(
  db: PoolClient,
  user: Actor,
  role: string,
  propertyId: string,
  rawInput: unknown,
) {
  const d = exportReportSchema.parse(rawInput);

  if (d.reportDefinitionId) {
    const def = (
      await db.query<{ required_permission: string }>(
        "SELECT required_permission FROM report_definitions WHERE id=$1 AND property_id=$2",
        [d.reportDefinitionId, propertyId],
      )
    ).rows[0];
    if (!def) throw new HttpError(404, "Saved report definition not found");
    // Enforce permission filtering on custom reports (L-07).
    if (
      def.required_permission === "staff.write" &&
      role !== "owner" &&
      user.platform_role !== "super_admin"
    ) {
      throw new HttpError(
        403,
        "Insufficient role to export this restricted report",
      );
    }
    if (
      def.required_permission === "property.write" &&
      role === "staff" &&
      user.platform_role !== "super_admin"
    ) {
      throw new HttpError(
        403,
        "Staff role cannot export management financial report",
      );
    }
  }

  let columns: string[] = [];
  let rows: Record<string, unknown>[] = [];
  let currencyScope: string[] = [];

  if (d.reportKind === "owner_rollup") {
    const rollup = await getOwnerMultiPropertyRollup(
      db,
      user,
      d.startDate,
      d.endDate,
    );
    columns = [
      "propertyName",
      "countryCode",
      "currencyCode",
      "availableRoomNights",
      "soldRoomNights",
      "occupancyPercent",
      "roomRevenueMinor",
      "adrMinor",
      "netAdrMinor",
      "revParMinor",
    ];
    rows = rollup.properties.map((p) => ({
      propertyName: p.propertyName,
      countryCode: p.countryCode,
      currencyCode: p.currencyCode,
      availableRoomNights: p.kpis.availableRoomNights,
      soldRoomNights: p.kpis.soldRoomNights,
      occupancyPercent: p.kpis.occupancyPercent,
      roomRevenueMinor: p.kpis.roomRevenueMinor,
      adrMinor: p.kpis.adrMinor,
      netAdrMinor: p.kpis.netAdrMinor,
      revParMinor: p.kpis.revParMinor,
    }));
    currencyScope = rollup.currencyRollups.map((c) => c.currencyCode);
  } else {
    const report = await getDailyManagerReport(
      db,
      propertyId,
      d.startDate,
      d.endDate,
    );
    currencyScope = [report.property.currencyCode];
    if (d.reportKind === "booking_sources") {
      columns = [
        "booking_source",
        "reservation_count",
        "cancelled_count",
        "no_show_count",
        "quoted_total_minor",
        "avg_los",
        "avg_lead_days",
      ];
      rows = report.bookingSources as Record<string, unknown>[];
    } else if (d.reportKind === "revenue_breakdown") {
      columns = [
        "room_type_name",
        "booking_count",
        "room_revenue_minor",
        "tax_minor",
      ];
      rows = report.revenueByRoomType as Record<string, unknown>[];
    } else {
      columns = [
        "propertyName",
        "currencyCode",
        "startDate",
        "endDate",
        "availableRoomNights",
        "soldRoomNights",
        "occupancyPercent",
        "roomRevenueMinor",
        "adrMinor",
        "netAdrMinor",
        "revParMinor",
        "fbRevenueMinor",
        "activityRevenueMinor",
        "taxCollectedMinor",
        "housekeepingCompletionPct",
        "maintenanceSlaCompliancePct",
      ];
      rows = [
        {
          propertyName: report.property.name,
          currencyCode: report.property.currencyCode,
          startDate: d.startDate,
          endDate: d.endDate,
          availableRoomNights: report.kpis.availableRoomNights,
          soldRoomNights: report.kpis.soldRoomNights,
          occupancyPercent: report.kpis.occupancyPercent,
          roomRevenueMinor: report.kpis.roomRevenueMinor,
          adrMinor: report.kpis.adrMinor,
          netAdrMinor: report.kpis.netAdrMinor,
          revParMinor: report.kpis.revParMinor,
          fbRevenueMinor: report.revenueSummary.fbRevenueMinor,
          activityRevenueMinor: report.revenueSummary.activityRevenueMinor,
          taxCollectedMinor: report.revenueSummary.taxCollectedMinor,
          housekeepingCompletionPct:
            report.operations.housekeepingCompletionPct,
          maintenanceSlaCompliancePct:
            report.operations.maintenanceSlaCompliancePct,
        },
      ];
    }
  }

  let content = "";
  let sha256 = "";
  let contentType = "text/csv; charset=utf-8";
  let ext = "csv";

  if (d.exportFormat === "json") {
    content = JSON.stringify(
      {
        reportKind: d.reportKind,
        dateRange: { startDate: d.startDate, endDate: d.endDate },
        currencyScope,
        rows,
        lineage: REPORT_LINEAGE_DEFINITIONS,
      },
      null,
      2,
    );
    sha256 = createHash("sha256").update(content, "utf8").digest("hex");
    contentType = "application/json; charset=utf-8";
    ext = "json";
  } else if (d.exportFormat === "xlsx_xml") {
    const built = buildSpreadsheetXmlExport(d.reportKind, columns, rows);
    content = built.content;
    sha256 = built.sha256;
    contentType = "application/vnd.ms-excel; charset=utf-8";
    ext = "xls";
  } else {
    const built = buildCsvExport(columns, rows);
    content = built.content;
    sha256 = built.sha256;
  }

  const exportRun = (
    await db.query(
      `INSERT INTO report_export_runs(
         property_id,report_definition_id,report_kind,export_format,
         business_date_start,business_date_end,currency_scope,source_tables,
         formula_version,row_count,export_sha256,actor_id
       )
       VALUES($1,$2,$3,$4,$5::date,$6::date,$7::jsonb,$8::jsonb,$9,$10,$11,$12)
       RETURNING *`,
      [
        propertyId,
        d.reportDefinitionId ?? null,
        d.reportKind,
        d.exportFormat,
        d.startDate,
        d.endDate,
        JSON.stringify(currencyScope),
        JSON.stringify(REPORT_LINEAGE_DEFINITIONS.sourceTables),
        REPORT_FORMULA_VERSION,
        rows.length,
        sha256,
        user.id,
      ],
    )
  ).rows[0];
  await audit(
    db,
    user.id,
    `reports.export.${d.exportFormat}`,
    "report_export_run",
    String(exportRun.id),
  );

  return {
    filename: `staypunch-${d.reportKind}-${d.startDate}-to-${d.endDate}.${ext}`,
    contentType,
    content,
    sha256,
    rowCount: rows.length,
    exportRun,
    lineage: REPORT_LINEAGE_DEFINITIONS,
  };
}
