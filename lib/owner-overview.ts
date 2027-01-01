import type { PoolClient } from "pg";
import { z } from "zod";
import { type Actor, propertyAccess, canCustomRoleAccess } from "./security";
import { computeBusinessDate } from "./global/time";
import { inventoryGrid, hasSharedInventory } from "./s1b/inventory-ledger";
import { getDailyManagerReport } from "./s3/reports-service";
import { getArApAgingSummary } from "./s3/accounting-gst-service";
import { getChannelSyncHealthSummary } from "./s4/sync-engine";

type Grid = Awaited<ReturnType<typeof inventoryGrid>>["rows"];
export function summarize(rows: Grid, index: number) {
  const cells = rows.map((r) => r.days[index]);
  if (!cells.length) return null;
  const sum = (
    key:
      | "totalCapacity"
      | "committedCount"
      | "blockedCount"
      | "heldCount"
      | "sellableAvailable"
      | "allottedCount"
      | "authorizedOverbooking",
  ) => cells.reduce((n, c) => n + c[key], 0);
  const total = sum("totalCapacity"),
    booked = sum("committedCount"),
    blocked = sum("blockedCount");
  return {
    total,
    booked,
    blocked,
    held: sum("heldCount"),
    open: sum("sellableAvailable"),
    allotted: sum("allottedCount"),
    extra: sum("authorizedOverbooking"),
    occupancy:
      total > blocked ? Math.round((100 * booked) / (total - blocked)) : null,
  };
}
export async function ownerOverview(
  db: PoolClient,
  user: Actor,
  id: string,
  q: { date?: string; days?: string; category?: string },
) {
  const access = await propertyAccess(db, user, id, "property.read");
  const can = (resource: string) =>
    canCustomRoleAccess(
      access.role,
      access.customRole,
      "property.read",
      resource,
    ).allowed;
  const p = (
    await db.query(
      "SELECT currency_code,currency_minor_units,timezone,night_audit_cutoff_time::text as cutoff,to_char(current_business_date,'YYYY-MM-DD') as day FROM properties WHERE id=$1",
      [id],
    )
  ).rows[0];
  const business =
    p.day ||
    computeBusinessDate(
      new Date(),
      p.timezone || "UTC",
      p.cutoff || "04:00:00",
    );
  const date =
    z.iso.date().safeParse(q.date).success &&
    q.date! >= "1900-01-01" &&
    q.date! <= "9999-11-30"
      ? q.date!
      : business;
  const days = q.days === "30" ? 30 : q.days === "14" ? 14 : 7;
  const inventory = can("inventory-grid");
  const rows = inventory ? (await inventoryGrid(db, id, date, days)).rows : [];
  const shared = inventory && (await hasSharedInventory(db, id));
  const category =
    rows.find((r) => r.roomTypeId === q.category)?.roomTypeId ??
    (shared ? rows[0]?.roomTypeId : "");
  const selected = category
    ? rows.filter((r) => r.roomTypeId === category)
    : rows;
  const movements = can("reservations")
    ? (
        await db.query(
          `SELECT
count(*) FILTER(WHERE rr.check_in_date=$2 AND r.status='confirmed' AND rr.status='reserved')::int arrivals,
count(*) FILTER(WHERE rr.check_out_date=$2 AND r.status IN ('confirmed','in_house'))::int departures,
count(*) FILTER(WHERE r.status='in_house' AND rr.status='checked_in' AND rr.check_in_date<=$2 AND rr.check_out_date>$2)::int staying
FROM reservation_rooms rr JOIN reservations r ON r.id=rr.reservation_id AND r.property_id=rr.property_id
WHERE rr.property_id=$1 AND rr.status NOT IN ('moved','cancelled','checked_out')`,
          [id, date],
        )
      ).rows[0]
    : null;
  const operations =
    can("housekeeping") && can("reports") && p.currency_code
      ? (await getDailyManagerReport(db, id, date, date)).operations
      : null;
  const sync = can("channels")
    ? await getChannelSyncHealthSummary(db, id)
    : null;
  let money = null;
  if (access.role === "owner" && can("accounting") && p.currency_code) {
    const ledger = (
      await db.query(
        `SELECT
sum(amount_minor) FILTER(WHERE business_date=$2 AND category='guest_payment' AND entry_direction='inflow') receipts,
sum(amount_minor) FILTER(WHERE business_date=$2 AND category IN ('petty_cash_expense','vendor_payout') AND entry_direction='outflow') expenses,
sum(CASE WHEN entry_direction='inflow' THEN amount_minor ELSE -amount_minor END) FILTER(WHERE account_bucket in ('cash_drawer','petty_cash')) cash,
sum(CASE WHEN entry_direction='inflow' THEN amount_minor ELSE -amount_minor END) FILTER(WHERE account_bucket='bank_account') bank
FROM cash_bank_ledger_entries WHERE property_id=$1 AND business_date<=$2 AND currency_code=$3`,
        [id, date, p.currency_code],
      )
    ).rows[0];
    const aging = await getArApAgingSummary(db, id, business);
    money = {
      ...ledger,
      ar: Object.values(aging.receivablesAgingMinor)
        .reduce((a, b) => a + BigInt(b), BigInt(0))
        .toString(),
      currency: p.currency_code,
      scale: p.currency_minor_units ?? 2,
    };
  }
  return {
    owner: access.role === "owner" && can("accounting"),
    id,
    business,
    date,
    days,
    category,
    shared,
    inventory,
    rows,
    movements,
    operations,
    sync,
    money,
    calendar: Array.from({ length: days }, (_, i) => summarize(selected, i)),
    links: [
      "rooms",
      "reservations",
      "front-desk",
      "inventory",
      "rates",
      "housekeeping",
      "maintenance",
      "accounting",
      "reports",
      "channels",
      "property",
      "subscription",
    ].filter(can),
  };
}
