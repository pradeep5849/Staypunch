"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { formatMinorCurrency } from "../lib/global/currency";
import { IndiaGstAndHighValuePaymentAdvisory } from "./blueprint-compliance-panels";

async function postJson(endpoint: string, payload: Record<string, unknown>) {
  const res = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const json = await res.json();
  if (!res.ok) throw new Error(json.error || "Request failed");
  return json;
}

function fmtMoney(
  minor: string | number | null | undefined,
  currency: string,
  locale: string,
) {
  if (minor === null || minor === undefined || minor === "") return "—";
  try {
    return formatMinorCurrency(BigInt(String(minor)), currency, locale);
  } catch {
    return `${currency} ${minor}`;
  }
}

function fmtBps(bps: number | null | undefined) {
  if (bps === null || bps === undefined) return "—";
  return `${(bps / 100).toFixed(2)}%`;
}

// ─── 1. F&B POS, Kitchen (KOT), QR Dining & Retail Workbench (/app/pos) ──────

export interface S6PosKitchenOverview {
  outlets: Array<{
    id: string;
    outlet_code: string;
    name: string;
    outlet_kind: string;
    currency_code: string;
    tax_inclusive: boolean;
    default_tax_bps: number;
    is_active: boolean;
  }>;
  tables: Array<{
    id: string;
    outlet_id: string;
    table_code: string;
    zone: string;
    seat_capacity: number;
    status: string;
  }>;
  menuItems: Array<{
    id: string;
    outlet_id: string;
    sku: string;
    name: string;
    category: string;
    station: string;
    currency_code: string;
    price_minor: string;
    tax_bps: number;
    is_retail_tracked: boolean;
    stock_on_hand: number;
  }>;
  orders: Array<{
    id: string;
    order_number: string;
    outlet_name: string;
    order_kind: string;
    order_status: string;
    settlement_method: string;
    currency_code: string;
    total_minor: string;
    tax_minor: string;
  }>;
  kots: Array<{
    id: string;
    kot_number: string;
    station: string;
    kot_status: string;
    fired_at: string;
  }>;
  stockMovements: Array<{
    id: number;
    movement_kind: string;
    quantity_delta: number;
    balance_after: number;
    notes: string;
  }>;
  outletSummary: Array<{
    outletId: string;
    outletName: string;
    currencyCode: string;
    activeOrders: number;
    voidedOrders: number;
    roomChargeMinor: string;
    grossSalesMinor: string;
    taxCollectedMinor: string;
  }>;
}

export function S6PosKitchenWorkbench({
  propertyId,
  currencyCode,
  locale,
  writable,
  schemaReady = true,
  overview,
}: {
  propertyId: string;
  currencyCode: string;
  locale: string;
  writable: boolean;
  schemaReady?: boolean;
  overview: S6PosKitchenOverview | null;
}) {
  const router = useRouter();
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const [outletCode, setOutletCode] = useState("MAIN_DINING");
  const [outletName, setOutletName] = useState("");
  const [outletKind, setOutletKind] = useState("restaurant");
  const [outletTaxBps, setOutletTaxBps] = useState("500");

  const [selectedOutletId, setSelectedOutletId] = useState(
    overview?.outlets[0]?.id ?? "",
  );
  const [menuSku, setMenuSku] = useState("CURRY-01");
  const [menuName, setMenuName] = useState("");
  const [menuStation, setMenuStation] = useState("kitchen");
  const [menuPrice, setMenuPrice] = useState("45000");
  const [menuStock, setMenuStock] = useState("20");

  const [selectedItemId, setSelectedItemId] = useState(
    overview?.menuItems[0]?.id ?? "",
  );
  const [orderQty, setOrderQty] = useState("2");
  const [orderKind, setOrderKind] = useState("dine_in");

  const [stockDelta, setStockDelta] = useState("10");
  const [stockNotes, setStockNotes] = useState("Morning kitchen restock");

  const effectiveOutletId = selectedOutletId || overview?.outlets[0]?.id || "";
  const effectiveItemId = selectedItemId || overview?.menuItems[0]?.id || "";

  async function runAction(fn: () => Promise<void>) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await fn();
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Operation failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack">
      <div className="notice">
        <strong>
          F&amp;B POS, Kitchen Order Tickets (KOT), QR Dining &amp; Retail Stock
        </strong>
        <p>
          Currency-native POS menus, station KOT routing, scoped QR room-service
          orders, folio charge posting with audited reversals, and immutable
          stock ledgers.
        </p>
      </div>
      {!schemaReady && (
        <div className="notice">
          <strong>Stage S6 Database Migration Pending</strong>
          <p>
            Stage S6 tables have not been applied to this database yet. Apply
            the approved Stage S6 migrations to enable POS &amp; kitchen
            persistence.
          </p>
        </div>
      )}
      {notice && <div className="notice">{notice}</div>}
      {error && (
        <div className="error" role="alert">
          {error}
        </div>
      )}

      {schemaReady && overview && (
        <>
          <div className="stats-grid">
            <div className="stat-card">
              <span>POS OUTLETS</span>
              <strong>{overview.outlets.length}</strong>
              <small>Restaurants, bars &amp; retail</small>
            </div>
            <div className="stat-card">
              <span>MENU &amp; RETAIL SKUS</span>
              <strong>{overview.menuItems.length}</strong>
              <small>{currencyCode} minor-unit pricing</small>
            </div>
            <div className="stat-card">
              <span>ACTIVE ORDERS</span>
              <strong>{overview.orders.length}</strong>
              <small>Dine-in, QR &amp; retail</small>
            </div>
            <div className="stat-card">
              <span>KITCHEN TICKETS (KOT)</span>
              <strong>{overview.kots.length}</strong>
              <small>Station-routed tickets</small>
            </div>
          </div>

          {writable && (
            <div className="dashboard-grid">
              <section className="panel">
                <h2>Add POS Outlet</h2>
                <form
                  className="form-stack"
                  onSubmit={(e: FormEvent) => {
                    e.preventDefault();
                    runAction(async () => {
                      await postJson("/api/workspace/pos-outlets", {
                        propertyId,
                        outletCode,
                        name: outletName,
                        outletKind,
                        currencyCode,
                        defaultTaxBps: Number(outletTaxBps),
                      });
                      setOutletName("");
                      setNotice("POS outlet saved.");
                    });
                  }}
                >
                  <label>
                    Outlet Code (UPPERCASE)
                    <input
                      value={outletCode}
                      onChange={(e) => setOutletCode(e.target.value)}
                      required
                    />
                  </label>
                  <label>
                    Outlet Name
                    <input
                      value={outletName}
                      onChange={(e) => setOutletName(e.target.value)}
                      placeholder="Spice Terrace Restaurant"
                      required
                    />
                  </label>
                  <label>
                    Outlet Kind
                    <select
                      value={outletKind}
                      onChange={(e) => setOutletKind(e.target.value)}
                    >
                      <option value="restaurant">Restaurant</option>
                      <option value="bar">Bar</option>
                      <option value="in_room_dining">In-Room Dining</option>
                      <option value="cafe">Cafe</option>
                      <option value="retail_shop">Retail Shop</option>
                      <option value="spa_retail">Spa Retail</option>
                    </select>
                  </label>
                  <label>
                    Default Tax (bps)
                    <input
                      type="number"
                      value={outletTaxBps}
                      onChange={(e) => setOutletTaxBps(e.target.value)}
                    />
                  </label>
                  <button className="button" disabled={busy} type="submit">
                    Save POS outlet
                  </button>
                </form>
              </section>

              <section className="panel">
                <h2>Add Menu Item / Retail SKU</h2>
                <form
                  className="form-stack"
                  onSubmit={(e: FormEvent) => {
                    e.preventDefault();
                    runAction(async () => {
                      if (!effectiveOutletId) {
                        throw new Error("Create a POS outlet first.");
                      }
                      await postJson("/api/workspace/pos-menu-items", {
                        propertyId,
                        outletId: effectiveOutletId,
                        sku: menuSku,
                        name: menuName,
                        station: menuStation,
                        currencyCode,
                        priceMinor: menuPrice,
                        taxBps: 500,
                        isRetailTracked: true,
                        stockOnHand: Number(menuStock),
                      });
                      setMenuName("");
                      setNotice("Menu item saved.");
                    });
                  }}
                >
                  <label>
                    Target Outlet
                    <select
                      value={effectiveOutletId}
                      onChange={(e) => setSelectedOutletId(e.target.value)}
                    >
                      {overview.outlets.map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.name} ({o.outlet_code})
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Item SKU (UPPERCASE)
                    <input
                      value={menuSku}
                      onChange={(e) => setMenuSku(e.target.value)}
                      required
                    />
                  </label>
                  <label>
                    Item Name
                    <input
                      value={menuName}
                      onChange={(e) => setMenuName(e.target.value)}
                      placeholder="Malabar Fish Curry"
                      required
                    />
                  </label>
                  <label>
                    KOT Station
                    <select
                      value={menuStation}
                      onChange={(e) => setMenuStation(e.target.value)}
                    >
                      <option value="kitchen">Kitchen</option>
                      <option value="bar">Bar</option>
                      <option value="bakery">Bakery</option>
                      <option value="pantry">Pantry</option>
                      <option value="retail">Retail</option>
                    </select>
                  </label>
                  <label>
                    Price (minor units, {currencyCode})
                    <input
                      type="number"
                      value={menuPrice}
                      onChange={(e) => setMenuPrice(e.target.value)}
                      required
                    />
                  </label>
                  <label>
                    Initial Stock on Hand
                    <input
                      type="number"
                      value={menuStock}
                      onChange={(e) => setMenuStock(e.target.value)}
                    />
                  </label>
                  <button className="button" disabled={busy} type="submit">
                    Save menu item
                  </button>
                </form>
              </section>

              <section className="panel">
                <h2>Create POS Order &amp; Fire KOT</h2>
                <form
                  className="form-stack"
                  onSubmit={(e: FormEvent) => {
                    e.preventDefault();
                    runAction(async () => {
                      const item = overview.menuItems.find(
                        (m) => m.id === effectiveItemId,
                      );
                      if (!item) throw new Error("Add a menu item first.");
                      await postJson("/api/workspace/pos-orders", {
                        propertyId,
                        outletId: item.outlet_id,
                        orderKind,
                        items: [
                          {
                            menuItemId: item.id,
                            quantity: Number(orderQty),
                          },
                        ],
                      });
                      setNotice("POS order created and KOT fired.");
                    });
                  }}
                >
                  <label>
                    Menu Item
                    <select
                      value={effectiveItemId}
                      onChange={(e) => setSelectedItemId(e.target.value)}
                    >
                      {overview.menuItems.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name} (
                          {fmtMoney(m.price_minor, m.currency_code, locale)})
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Order Kind
                    <select
                      value={orderKind}
                      onChange={(e) => setOrderKind(e.target.value)}
                    >
                      <option value="dine_in">Dine-In</option>
                      <option value="takeaway">Takeaway</option>
                      <option value="retail">Retail</option>
                    </select>
                  </label>
                  <label>
                    Quantity
                    <input
                      type="number"
                      min={1}
                      value={orderQty}
                      onChange={(e) => setOrderQty(e.target.value)}
                      required
                    />
                  </label>
                  <button className="button" disabled={busy} type="submit">
                    Create POS order &amp; fire KOT
                  </button>
                </form>
              </section>

              <section className="panel">
                <h2>Append-Only Retail / F&amp;B Stock Adjustment</h2>
                <form
                  className="form-stack"
                  onSubmit={(e: FormEvent) => {
                    e.preventDefault();
                    runAction(async () => {
                      if (!effectiveItemId) {
                        throw new Error("Add a menu item first.");
                      }
                      await postJson("/api/workspace/pos-stock-adjust", {
                        propertyId,
                        menuItemId: effectiveItemId,
                        movementKind: "receive",
                        quantityDelta: Number(stockDelta),
                        notes: stockNotes,
                      });
                      setNotice("Immutable stock movement recorded.");
                    });
                  }}
                >
                  <label>
                    Stock Receive Quantity
                    <input
                      type="number"
                      value={stockDelta}
                      onChange={(e) => setStockDelta(e.target.value)}
                      required
                    />
                  </label>
                  <label>
                    Stock Notes
                    <input
                      value={stockNotes}
                      onChange={(e) => setStockNotes(e.target.value)}
                    />
                  </label>
                  <button className="button" disabled={busy} type="submit">
                    Record stock receipt
                  </button>
                </form>
              </section>
            </div>
          )}

          <section className="panel">
            <h2>POS Orders &amp; Kitchen Order Tickets (KOT)</h2>
            <div
              className="table-wrap"
              tabIndex={0}
              role="region"
              aria-label="POS orders and kitchen tickets"
            >
              <table>
                <thead>
                  <tr>
                    <th>Order #</th>
                    <th>Outlet</th>
                    <th>Kind</th>
                    <th>Status</th>
                    <th>Total</th>
                    <th>Tax</th>
                  </tr>
                </thead>
                <tbody>
                  {overview.orders.map((o) => (
                    <tr key={o.id}>
                      <td>{o.order_number}</td>
                      <td>{o.outlet_name}</td>
                      <td>{o.order_kind}</td>
                      <td>{o.order_status}</td>
                      <td>
                        {fmtMoney(o.total_minor, o.currency_code, locale)}
                      </td>
                      <td>{fmtMoney(o.tax_minor, o.currency_code, locale)}</td>
                    </tr>
                  ))}
                  {!overview.orders.length && (
                    <tr>
                      <td colSpan={6} className="muted">
                        No POS orders fired yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <section className="panel">
            <h2>KOT Station Queue</h2>
            <div
              className="table-wrap"
              tabIndex={0}
              role="region"
              aria-label="Kitchen order ticket queue"
            >
              <table>
                <thead>
                  <tr>
                    <th>KOT #</th>
                    <th>Station</th>
                    <th>Status</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {overview.kots.map((k) => (
                    <tr key={k.id}>
                      <td>{k.kot_number}</td>
                      <td>{k.station}</td>
                      <td>{k.kot_status}</td>
                      <td>
                        {writable && k.kot_status !== "served" ? (
                          <button
                            type="button"
                            className="button outline small-button"
                            disabled={busy}
                            onClick={() =>
                              runAction(async () => {
                                await postJson(
                                  "/api/workspace/pos-kot-status",
                                  {
                                    propertyId,
                                    kotId: k.id,
                                    kotStatus: "served",
                                  },
                                );
                                setNotice(`KOT ${k.kot_number} marked served.`);
                              })
                            }
                          >
                            Mark served
                          </button>
                        ) : (
                          <span className="muted">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                  {!overview.kots.length && (
                    <tr>
                      <td colSpan={4} className="muted">
                        No kitchen tickets queued yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
}

// ─── 2. Spa, Activities, Concierge & Owner Portal Workbench (/app/activities) ─

export interface S6ActivitiesBanquetsOverview {
  resources: Array<{
    id: string;
    resource_code: string;
    name: string;
    resource_kind: string;
    capacity_limit: number;
    requires_waiver: boolean;
    currency_code: string;
    price_minor: string;
  }>;
  activityBookings: Array<{
    id: string;
    resource_name: string;
    slot_start: string;
    slot_end: string;
    party_size: number;
    waiver_signed: boolean;
    currency_code: string;
    total_minor: string;
    status: string;
  }>;
  venues: Array<{
    id: string;
    venue_code: string;
    name: string;
    venue_kind: string;
    max_guests: number;
    currency_code: string;
    base_rental_minor: string;
    catering_per_head_minor: string;
  }>;
  events: Array<{
    id: string;
    event_code: string;
    event_name: string;
    venue_name: string;
    event_kind: string;
    client_name: string;
    estimated_guests: number;
    crm_stage: string;
    currency_code: string;
    rental_minor: string;
    catering_minor: string;
    profitability: {
      grossRevenueMinor: string;
      netProfitMinor: string;
      marginBps: number;
    };
  }>;
  beos: Array<{
    id: string;
    event_id: string;
    beo_number: string;
    setup_style: string;
    beo_status: string;
  }>;
  conciergeItems: Array<{
    id: string;
    service_kind: string;
    title: string;
    scheduled_at: string;
    flight_number: string;
    vehicle_plate: string;
    status: string;
  }>;
  ownerAccounts: Array<{
    id: string;
    owner_code: string;
    owner_name: string;
    ownership_model: string;
    currency_code: string;
    management_fee_bps: number;
    owner_share_bps: number;
    timeshare_points_balance: number;
  }>;
  ownerStatements: Array<{
    id: number;
    owner_name: string;
    statement_reference: string;
    period_start_iso: string;
    period_end_iso: string;
    currency_code: string;
    gross_rental_minor: string;
    management_fee_minor: string;
    net_owner_payout_minor: string;
  }>;
}

export function S6ActivitiesOwnerWorkbench({
  propertyId,
  businessDate,
  currencyCode,
  locale,
  writable,
  schemaReady = true,
  overview,
}: {
  propertyId: string;
  businessDate: string;
  currencyCode: string;
  locale: string;
  writable: boolean;
  schemaReady?: boolean;
  overview: S6ActivitiesBanquetsOverview | null;
}) {
  const router = useRouter();
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const [resCode, setResCode] = useState("SPA-01");
  const [resName, setResName] = useState("");
  const [resKind, setResKind] = useState("spa_room");
  const [resCap, setResCap] = useState("2");
  const [resPrice, setResPrice] = useState("85000");
  const [resWaiver, setResWaiver] = useState(true);

  const [selectedResId, setSelectedResId] = useState(
    overview?.resources[0]?.id ?? "",
  );
  const [waiverSigned, setWaiverSigned] = useState(false);
  const [partySize, setPartySize] = useState("1");

  const [conciergeTitle, setConciergeTitle] = useState("");
  const [flightNumber, setFlightNumber] = useState("AI-512");

  const [ownerCode, setOwnerCode] = useState("OWN-VILLA-01");
  const [ownerName, setOwnerName] = useState("");
  const [ownerModel, setOwnerModel] = useState("villa_rental_pool");

  const [selectedOwnerId, setSelectedOwnerId] = useState(
    overview?.ownerAccounts[0]?.id ?? "",
  );
  const [grossRental, setGrossRental] = useState("1000000");
  const [stmtRef, setStmtRef] = useState("STMT-2026-12");

  const effectiveResId = selectedResId || overview?.resources[0]?.id || "";
  const effectiveOwnerId =
    selectedOwnerId || overview?.ownerAccounts[0]?.id || "";

  async function runAction(fn: () => Promise<void>) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await fn();
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Operation failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack">
      <div className="notice">
        <strong>
          Spa, Resort Activities, Concierge &amp; Owner Statements
        </strong>
        <p>
          Resource capacity and time-overlap protection, mandatory safety waiver
          verification, concierge transfers/parking, and immutable owner
          statements.
        </p>
      </div>
      {!schemaReady && (
        <div className="notice">
          <strong>Stage S6 Database Migration Pending</strong>
          <p>
            Apply the approved Stage S6 migrations to enable activities,
            concierge, and owner statement persistence.
          </p>
        </div>
      )}
      {notice && <div className="notice">{notice}</div>}
      {error && (
        <div className="error" role="alert">
          {error}
        </div>
      )}

      {schemaReady && overview && (
        <>
          <div className="stats-grid">
            <div className="stat-card">
              <span>ACTIVITY RESOURCES</span>
              <strong>{overview.resources.length}</strong>
              <small>Spa rooms, equipment &amp; guides</small>
            </div>
            <div className="stat-card">
              <span>ACTIVITY BOOKINGS</span>
              <strong>{overview.activityBookings.length}</strong>
              <small>Conflict &amp; waiver checked</small>
            </div>
            <div className="stat-card">
              <span>CONCIERGE ITEMS</span>
              <strong>{overview.conciergeItems.length}</strong>
              <small>Transfers, valet &amp; tours</small>
            </div>
            <div className="stat-card">
              <span>OWNER STATEMENTS</span>
              <strong>{overview.ownerStatements.length}</strong>
              <small>Immutable payout ledger</small>
            </div>
          </div>

          {writable && (
            <div className="dashboard-grid">
              <section className="panel">
                <h2>Add Spa / Activity Resource</h2>
                <form
                  className="form-stack"
                  onSubmit={(e: FormEvent) => {
                    e.preventDefault();
                    runAction(async () => {
                      await postJson("/api/workspace/activity-resources", {
                        propertyId,
                        resourceCode: resCode,
                        name: resName,
                        resourceKind: resKind,
                        capacityLimit: Number(resCap),
                        requiresWaiver: resWaiver,
                        currencyCode,
                        priceMinor: resPrice,
                      });
                      setResName("");
                      setNotice("Activity resource saved.");
                    });
                  }}
                >
                  <label>
                    Resource Code (UPPERCASE)
                    <input
                      value={resCode}
                      onChange={(e) => setResCode(e.target.value)}
                      required
                    />
                  </label>
                  <label>
                    Resource Name
                    <input
                      value={resName}
                      onChange={(e) => setResName(e.target.value)}
                      placeholder="Ayurveda Wellness Suite"
                      required
                    />
                  </label>
                  <label>
                    Resource Kind
                    <select
                      value={resKind}
                      onChange={(e) => setResKind(e.target.value)}
                    >
                      <option value="spa_room">Spa Room</option>
                      <option value="therapist">Therapist</option>
                      <option value="instructor">Instructor</option>
                      <option value="equipment">Equipment</option>
                      <option value="cabana">Cabana</option>
                    </select>
                  </label>
                  <label>
                    Capacity Limit
                    <input
                      type="number"
                      min={1}
                      value={resCap}
                      onChange={(e) => setResCap(e.target.value)}
                    />
                  </label>
                  <label>
                    Price (minor units, {currencyCode})
                    <input
                      type="number"
                      value={resPrice}
                      onChange={(e) => setResPrice(e.target.value)}
                    />
                  </label>
                  <label className="checkbox">
                    <input
                      type="checkbox"
                      checked={resWaiver}
                      onChange={(e) => setResWaiver(e.target.checked)}
                    />
                    Require signed safety waiver
                  </label>
                  <button className="button" disabled={busy} type="submit">
                    Save activity resource
                  </button>
                </form>
              </section>

              <section className="panel">
                <h2>Book Activity Slot</h2>
                <form
                  className="form-stack"
                  onSubmit={(e: FormEvent) => {
                    e.preventDefault();
                    runAction(async () => {
                      if (!effectiveResId) {
                        throw new Error("Create an activity resource first.");
                      }
                      await postJson("/api/workspace/activity-bookings", {
                        propertyId,
                        resourceId: effectiveResId,
                        slotStart: `${businessDate}T10:00:00+00:00`,
                        slotEnd: `${businessDate}T11:30:00+00:00`,
                        partySize: Number(partySize),
                        waiverSigned,
                      });
                      setNotice("Activity slot booked.");
                    });
                  }}
                >
                  <label>
                    Select Resource
                    <select
                      value={effectiveResId}
                      onChange={(e) => setSelectedResId(e.target.value)}
                    >
                      {overview.resources.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name} (cap {r.capacity_limit})
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Party Size
                    <input
                      type="number"
                      min={1}
                      value={partySize}
                      onChange={(e) => setPartySize(e.target.value)}
                    />
                  </label>
                  <label className="checkbox">
                    <input
                      type="checkbox"
                      checked={waiverSigned}
                      onChange={(e) => setWaiverSigned(e.target.checked)}
                    />
                    Guest waiver signed
                  </label>
                  <button className="button" disabled={busy} type="submit">
                    Book activity slot
                  </button>
                </form>
              </section>

              <section className="panel">
                <h2>Schedule Concierge / Airport Transfer</h2>
                <form
                  className="form-stack"
                  onSubmit={(e: FormEvent) => {
                    e.preventDefault();
                    runAction(async () => {
                      await postJson("/api/workspace/concierge-itinerary", {
                        propertyId,
                        serviceKind: "airport_transfer",
                        title: conciergeTitle,
                        scheduledAt: `${businessDate}T14:00:00+00:00`,
                        flightNumber,
                      });
                      setConciergeTitle("");
                      setNotice("Concierge itinerary item scheduled.");
                    });
                  }}
                >
                  <label>
                    Concierge Service Title
                    <input
                      value={conciergeTitle}
                      onChange={(e) => setConciergeTitle(e.target.value)}
                      placeholder="COK Airport Private Sedan Pickup"
                      required
                    />
                  </label>
                  <label>
                    Flight Number
                    <input
                      value={flightNumber}
                      onChange={(e) => setFlightNumber(e.target.value)}
                    />
                  </label>
                  <button className="button" disabled={busy} type="submit">
                    Schedule concierge item
                  </button>
                </form>
              </section>

              <section className="panel">
                <h2>Owner / Timeshare Account &amp; Immutable Statement</h2>
                <form
                  className="form-stack"
                  onSubmit={(e: FormEvent) => {
                    e.preventDefault();
                    runAction(async () => {
                      await postJson("/api/workspace/owner-portal-accounts", {
                        propertyId,
                        ownerCode,
                        ownerName,
                        ownershipModel: ownerModel,
                        currencyCode,
                        managementFeeBps: 2000,
                        ownerShareBps: 8000,
                      });
                      setOwnerName("");
                      setNotice("Owner portal account saved.");
                    });
                  }}
                >
                  <label>
                    Owner Code (UPPERCASE)
                    <input
                      value={ownerCode}
                      onChange={(e) => setOwnerCode(e.target.value)}
                      required
                    />
                  </label>
                  <label>
                    Owner Name
                    <input
                      value={ownerName}
                      onChange={(e) => setOwnerName(e.target.value)}
                      placeholder="Meera Nair Villa Trust"
                      required
                    />
                  </label>
                  <label>
                    Ownership Model
                    <select
                      value={ownerModel}
                      onChange={(e) => setOwnerModel(e.target.value)}
                    >
                      <option value="villa_rental_pool">
                        Villa Rental Pool
                      </option>
                      <option value="vacation_rental">Vacation Rental</option>
                      <option value="timeshare">Timeshare</option>
                      <option value="fractional">Fractional</option>
                    </select>
                  </label>
                  <button className="button" disabled={busy} type="submit">
                    Save owner account
                  </button>
                </form>

                {overview.ownerAccounts.length > 0 && (
                  <form
                    className="form-stack"
                    style={{ marginTop: 16 }}
                    onSubmit={(e: FormEvent) => {
                      e.preventDefault();
                      runAction(async () => {
                        await postJson("/api/workspace/owner-statements", {
                          propertyId,
                          ownerAccountId: effectiveOwnerId,
                          periodStart: businessDate,
                          periodEnd: businessDate,
                          grossRentalMinor: grossRental,
                          maintenanceExpenseMinor: "50000",
                          statementReference: stmtRef,
                        });
                        setNotice("Immutable owner statement issued.");
                      });
                    }}
                  >
                    <label>
                      Owner Account
                      <select
                        value={effectiveOwnerId}
                        onChange={(e) => setSelectedOwnerId(e.target.value)}
                      >
                        {overview.ownerAccounts.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.owner_name} ({a.owner_code})
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Gross Rental Revenue (minor units)
                      <input
                        type="number"
                        value={grossRental}
                        onChange={(e) => setGrossRental(e.target.value)}
                      />
                    </label>
                    <label>
                      Statement Reference
                      <input
                        value={stmtRef}
                        onChange={(e) => setStmtRef(e.target.value)}
                        required
                      />
                    </label>
                    <button
                      className="button outline"
                      disabled={busy}
                      type="submit"
                    >
                      Issue immutable statement
                    </button>
                  </form>
                )}
              </section>
            </div>
          )}

          <section className="panel">
            <h2>Owner Payout Ledger (Append-Only)</h2>
            <div
              className="table-wrap"
              tabIndex={0}
              role="region"
              aria-label="Immutable owner statements ledger"
            >
              <table>
                <thead>
                  <tr>
                    <th>Reference</th>
                    <th>Owner</th>
                    <th>Gross Rental</th>
                    <th>Mgmt Fee</th>
                    <th>Net Owner Payout</th>
                  </tr>
                </thead>
                <tbody>
                  {overview.ownerStatements.map((s) => (
                    <tr key={s.id}>
                      <td>{s.statement_reference}</td>
                      <td>{s.owner_name}</td>
                      <td>
                        {fmtMoney(
                          s.gross_rental_minor,
                          s.currency_code,
                          locale,
                        )}
                      </td>
                      <td>
                        {fmtMoney(
                          s.management_fee_minor,
                          s.currency_code,
                          locale,
                        )}
                      </td>
                      <td>
                        {fmtMoney(
                          s.net_owner_payout_minor,
                          s.currency_code,
                          locale,
                        )}
                      </td>
                    </tr>
                  ))}
                  {!overview.ownerStatements.length && (
                    <tr>
                      <td colSpan={5} className="muted">
                        No owner statements issued yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
}

// ─── 3. Banquets, Weddings & Events CRM + BEO Workbench (/app/banquets) ──────

export function S6BanquetsEventsWorkbench({
  propertyId,
  businessDate,
  currencyCode,
  locale,
  writable,
  schemaReady = true,
  overview,
}: {
  propertyId: string;
  businessDate: string;
  currencyCode: string;
  locale: string;
  writable: boolean;
  schemaReady?: boolean;
  overview: S6ActivitiesBanquetsOverview | null;
}) {
  const router = useRouter();
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const [venueCode, setVenueCode] = useState("GRAND-BALLROOM");
  const [venueName, setVenueName] = useState("");
  const [venueCap, setVenueCap] = useState("300");

  const [selectedVenueId, setSelectedVenueId] = useState(
    overview?.venues[0]?.id ?? "",
  );
  const [eventCode, setEventCode] = useState("WED-2026-01");
  const [eventName, setEventName] = useState("");
  const [clientName, setClientName] = useState("Ananya & Vikram");

  const [selectedEventId, setSelectedEventId] = useState(
    overview?.events[0]?.id ?? "",
  );
  const [beoNumber, setBeoNumber] = useState("BEO-2026-01");
  const [cateringMenu, setCateringMenu] = useState(
    "Kerala Sadhya + Live Grill Counter",
  );

  const effectiveVenueId = selectedVenueId || overview?.venues[0]?.id || "";
  const effectiveEventId = selectedEventId || overview?.events[0]?.id || "";

  async function runAction(fn: () => Promise<void>) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await fn();
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Operation failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack">
      <div className="notice">
        <strong>Banquets, Weddings, Conferences &amp; BEO Management</strong>
        <p>
          Venue double-booking prevention, wedding &amp; corporate event CRM,
          exact minor-unit profitability tracking, and Banquet Event Orders
          (BEOs).
        </p>
      </div>
      {!schemaReady && (
        <div className="notice">
          <strong>Stage S6 Database Migration Pending</strong>
          <p>
            Apply the approved Stage S6 migrations to enable banquet venues,
            events CRM, and BEO persistence.
          </p>
        </div>
      )}
      {notice && <div className="notice">{notice}</div>}
      {error && (
        <div className="error" role="alert">
          {error}
        </div>
      )}

      {schemaReady && overview && (
        <>
          <div className="stats-grid">
            <div className="stat-card">
              <span>BANQUET VENUES</span>
              <strong>{overview.venues.length}</strong>
              <small>Halls, lawns &amp; pavilions</small>
            </div>
            <div className="stat-card">
              <span>EVENTS IN CRM</span>
              <strong>{overview.events.length}</strong>
              <small>Venue overlap protected</small>
            </div>
            <div className="stat-card">
              <span>BEO SHEETS</span>
              <strong>{overview.beos.length}</strong>
              <small>Setup, AV &amp; catering timelines</small>
            </div>
          </div>

          {writable && (
            <div className="dashboard-grid">
              <section className="panel">
                <h2>Add Banquet Venue</h2>
                <form
                  className="form-stack"
                  onSubmit={(e: FormEvent) => {
                    e.preventDefault();
                    runAction(async () => {
                      await postJson("/api/workspace/banquet-venues", {
                        propertyId,
                        venueCode,
                        name: venueName,
                        venueKind: "ballroom",
                        maxGuests: Number(venueCap),
                        currencyCode,
                        baseRentalMinor: "400000",
                        cateringPerHeadMinor: "2500",
                      });
                      setVenueName("");
                      setNotice("Banquet venue saved.");
                    });
                  }}
                >
                  <label>
                    Venue Code (UPPERCASE)
                    <input
                      value={venueCode}
                      onChange={(e) => setVenueCode(e.target.value)}
                      required
                    />
                  </label>
                  <label>
                    Venue Name
                    <input
                      value={venueName}
                      onChange={(e) => setVenueName(e.target.value)}
                      placeholder="Emerald Ballroom"
                      required
                    />
                  </label>
                  <label>
                    Max Guest Capacity
                    <input
                      type="number"
                      min={1}
                      value={venueCap}
                      onChange={(e) => setVenueCap(e.target.value)}
                    />
                  </label>
                  <button className="button" disabled={busy} type="submit">
                    Save banquet venue
                  </button>
                </form>
              </section>

              <section className="panel">
                <h2>Create Event / Wedding Proposal</h2>
                <form
                  className="form-stack"
                  onSubmit={(e: FormEvent) => {
                    e.preventDefault();
                    runAction(async () => {
                      if (!effectiveVenueId) {
                        throw new Error("Add a banquet venue first.");
                      }
                      await postJson("/api/workspace/banquet-events", {
                        propertyId,
                        venueId: effectiveVenueId,
                        eventCode,
                        eventName,
                        eventKind: "wedding",
                        clientName,
                        startAt: `${businessDate}T16:00:00+00:00`,
                        endAt: `${businessDate}T22:00:00+00:00`,
                        estimatedGuests: 200,
                        currencyCode,
                        rentalMinor: "500000",
                        cateringMinor: "1500000",
                        depositMinor: "400000",
                        estimatedCostMinor: "900000",
                        crmStage: "contracted",
                      });
                      setEventName("");
                      setNotice("Banquet event & profitability saved.");
                    });
                  }}
                >
                  <label>
                    Banquet Venue
                    <select
                      value={effectiveVenueId}
                      onChange={(e) => setSelectedVenueId(e.target.value)}
                    >
                      {overview.venues.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.name} (max {v.max_guests})
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Event Code (UPPERCASE)
                    <input
                      value={eventCode}
                      onChange={(e) => setEventCode(e.target.value)}
                      required
                    />
                  </label>
                  <label>
                    Event Name
                    <input
                      value={eventName}
                      onChange={(e) => setEventName(e.target.value)}
                      placeholder="Royal Monsoon Wedding Reception"
                      required
                    />
                  </label>
                  <label>
                    Client / Host Name
                    <input
                      value={clientName}
                      onChange={(e) => setClientName(e.target.value)}
                      required
                    />
                  </label>
                  <button className="button" disabled={busy} type="submit">
                    Save banquet event
                  </button>
                </form>
              </section>

              <section className="panel">
                <h2>Create Banquet Event Order (BEO)</h2>
                <form
                  className="form-stack"
                  onSubmit={(e: FormEvent) => {
                    e.preventDefault();
                    runAction(async () => {
                      if (!effectiveEventId) {
                        throw new Error("Create a banquet event first.");
                      }
                      await postJson("/api/workspace/banquet-event-orders", {
                        propertyId,
                        eventId: effectiveEventId,
                        beoNumber,
                        setupStyle: "banquet_rounds",
                        avRequirements: "Dual wireless mics, stage lighting",
                        cateringMenu,
                        beoStatus: "approved",
                      });
                      setNotice("Banquet Event Order (BEO) saved.");
                    });
                  }}
                >
                  <label>
                    Target Event
                    <select
                      value={effectiveEventId}
                      onChange={(e) => setSelectedEventId(e.target.value)}
                    >
                      {overview.events.map((ev) => (
                        <option key={ev.id} value={ev.id}>
                          {ev.event_name} ({ev.event_code})
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    BEO Number
                    <input
                      value={beoNumber}
                      onChange={(e) => setBeoNumber(e.target.value)}
                      required
                    />
                  </label>
                  <label>
                    Catering Menu Summary
                    <input
                      value={cateringMenu}
                      onChange={(e) => setCateringMenu(e.target.value)}
                    />
                  </label>
                  <button className="button" disabled={busy} type="submit">
                    Save BEO sheet
                  </button>
                </form>
              </section>
            </div>
          )}

          <section className="panel">
            <h2>Banquet Events &amp; Profitability</h2>
            <div
              className="table-wrap"
              tabIndex={0}
              role="region"
              aria-label="Banquet events and profitability"
            >
              <table>
                <thead>
                  <tr>
                    <th>Code</th>
                    <th>Event</th>
                    <th>Venue</th>
                    <th>Stage</th>
                    <th>Gross Revenue</th>
                    <th>Net Profit</th>
                    <th>Margin</th>
                  </tr>
                </thead>
                <tbody>
                  {overview.events.map((ev) => (
                    <tr key={ev.id}>
                      <td>{ev.event_code}</td>
                      <td>{ev.event_name}</td>
                      <td>{ev.venue_name}</td>
                      <td>{ev.crm_stage}</td>
                      <td>
                        {fmtMoney(
                          ev.profitability.grossRevenueMinor,
                          ev.currency_code,
                          locale,
                        )}
                      </td>
                      <td>
                        {fmtMoney(
                          ev.profitability.netProfitMinor,
                          ev.currency_code,
                          locale,
                        )}
                      </td>
                      <td>{fmtBps(ev.profitability.marginBps)}</td>
                    </tr>
                  ))}
                  {!overview.events.length && (
                    <tr>
                      <td colSpan={7} className="muted">
                        No banquet events recorded yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <IndiaGstAndHighValuePaymentAdvisory
            currencyCode={currencyCode}
            specifiedPremisesFy={false}
            annualTurnoverMinor={BigInt(0)}
            sampleDepositMinor={BigInt(15_000_000)}
          />
        </>
      )}
    </div>
  );
}

// ─── 4. Enterprise Security (SSO/MFA/RBAC), Public API & Ecosystem (/app/enterprise) ─

export interface S6EnterpriseSecurityOverview {
  mfaFactors: Array<{
    id: string;
    type: string;
    key_version: string;
    verified_at: string | null;
    created_at: string;
  }>;
  remainingRecoveryCodes: number;
  ssoProviders: Array<{
    id: string;
    protocol: string;
    provider_name: string;
    domain: string;
    enforce_sso: boolean;
    scim_enabled: boolean;
    live_production_enabled: boolean;
  }>;
  customRoles: Array<{
    id: string;
    role_code: string;
    role_name: string;
    base_role: string;
    permissions: string[];
    is_active: boolean;
  }>;
  apiClients: Array<{
    id: string;
    client_name: string;
    key_prefix: string;
    scopes: string[];
    rate_limit_rpm: number;
    status: string;
  }>;
  webhooks: Array<{
    id: string;
    endpoint_name: string;
    target_url: string;
    subscribed_events: string[];
    live_production_enabled: boolean;
  }>;
  franchiseStandards: Array<{
    id: string;
    standard_code: string;
    brand_name: string;
    category: string;
    compliance_status: string;
  }>;
  fiscalConnectors: Array<{
    id: string;
    country_code: string;
    connector_code: string;
    regime_name: string;
    live_production_enabled: boolean;
  }>;
  iotBoundaries: Array<{
    id: string;
    vendor_code: string;
    vendor_name: string;
    device_kind: string;
    live_production_enabled: boolean;
  }>;
  riskAssessments: Array<{
    id: number;
    subject_kind: string;
    subject_ref: string;
    risk_score: number;
    risk_level: string;
    identity_consent_verified: boolean;
    recommended_action: string;
  }>;
  marketplaceApps: Array<{
    id: string;
    app_code: string;
    partner_name: string;
    category: string;
    revenue_share_bps: number;
    certification_status: string;
    live_production_enabled: boolean;
  }>;
}

export function S6EnterpriseSecurityApiWorkbench({
  propertyId,
  countryCode,
  writable,
  schemaReady = true,
  overview,
}: {
  propertyId: string;
  countryCode: string;
  writable: boolean;
  schemaReady?: boolean;
  overview: S6EnterpriseSecurityOverview | null;
}) {
  const router = useRouter();
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const [mfaEnrollment, setMfaEnrollment] = useState<{
    factorId: string;
    otpauthUri: string;
    recoveryCodes: string[];
  } | null>(null);
  const [mfaCode, setMfaCode] = useState("");

  const [ssoName, setSsoName] = useState("Okta Enterprise Sandbox");
  const [ssoDomain, setSsoDomain] = useState("hotel-group.example");
  const [roleCode, setRoleCode] = useState("revenue_analyst");
  const [roleName, setRoleName] = useState("Revenue & Audit Analyst");

  const [apiClientName, setApiClientName] = useState("");
  const [oneTimeKey, setOneTimeKey] = useState("");
  const [webhookName, setWebhookName] = useState("ERP Folio Sink");
  const [webhookUrl, setWebhookUrl] = useState(
    "https://erp.hotel-group.example/webhooks",
  );

  const [brandStdCode, setBrandStdCode] = useState("BRAND-STD-01");
  const [brandName, setBrandName] = useState("Canopy Signature Brand");
  const [fiscalCode, setFiscalCode] = useState("regional_einvoice_sbx");
  const [fiscalRegime, setFiscalRegime] = useState(
    "Regional e-Invoice Sandbox",
  );
  const [iotCode, setIotCode] = useState("ble_smart_lock_sbx");
  const [iotVendor, setIotVendor] = useState("SmartLock BLE Access (Sandbox)");
  const [riskRef, setRiskRef] = useState("RES-2026-RISK-01");
  const [marketCode, setMarketCode] = useState("tally_erp_bridge");
  const [marketPartner, setMarketPartner] = useState("Tally Accounting Bridge");

  async function runAction(fn: () => Promise<void>) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await fn();
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Operation failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack">
      <div className="notice">
        <strong>
          Enterprise Security, TOTP MFA, Custom RBAC, Public API &amp; External
          Connectors
        </strong>
        <p>
          Self-only TOTP MFA &amp; single-use recovery codes, custom RBAC role
          matrices, SHA-256 Public API keys, encrypted webhook signing secrets,
          and immutable fraud risk ledger are active. External third-party
          connectors (Enterprise SSO IdP, live webhook dispatch, regional
          fiscalization, IoT/smart locks, and marketplace apps) remain disabled
          until certified and approved.
        </p>
      </div>
      {!schemaReady && (
        <div className="notice">
          <strong>Stage S6 Database Migration Pending</strong>
          <p>
            Apply the approved Stage S6 migrations to enable Enterprise
            Security, Public API, and ecosystem persistence.
          </p>
        </div>
      )}
      {notice && <div className="notice">{notice}</div>}
      {error && (
        <div className="error" role="alert">
          {error}
        </div>
      )}

      {schemaReady && overview && (
        <>
          <div className="stats-grid">
            <div className="stat-card">
              <span>MFA FACTORS (SELF)</span>
              <strong>{overview.mfaFactors.length}</strong>
              <small>
                {overview.remainingRecoveryCodes} recovery codes left
              </small>
            </div>
            <div className="stat-card">
              <span>SSO &amp; CUSTOM RBAC</span>
              <strong>
                {overview.ssoProviders.length} / {overview.customRoles.length}
              </strong>
              <small>Live SSO Disabled (DB Lock)</small>
            </div>
            <div className="stat-card">
              <span>PUBLIC API &amp; WEBHOOKS</span>
              <strong>
                {overview.apiClients.length} / {overview.webhooks.length}
              </strong>
              <small>SHA-256 hashed · AES-256-GCM</small>
            </div>
            <div className="stat-card">
              <span>RISK LEDGER (IMMUTABLE)</span>
              <strong>{overview.riskAssessments.length}</strong>
              <small>Append-only ledger #25</small>
            </div>
          </div>

          {writable && (
            <div className="dashboard-grid">
              <section className="panel">
                <h2>RFC 6238 TOTP MFA &amp; Recovery Codes</h2>
                <button
                  type="button"
                  className="button"
                  disabled={busy}
                  onClick={() =>
                    runAction(async () => {
                      const res = await postJson(
                        "/api/workspace/mfa-totp-enroll",
                        { propertyId },
                      );
                      setMfaEnrollment(res.record);
                      setNotice(
                        "TOTP MFA enrolled with 8 single-use recovery codes.",
                      );
                    })
                  }
                >
                  Enroll TOTP MFA
                </button>
                {mfaEnrollment && (
                  <div className="notice" style={{ marginTop: 12 }}>
                    <p>
                      <strong>Authenticator URI generated</strong> (encrypted at
                      rest in <code>auth_factors</code>).
                    </p>
                    <p>
                      Sample single-use recovery code:{" "}
                      <code data-testid="first-recovery-code">
                        {mfaEnrollment.recoveryCodes[0]}
                      </code>
                    </p>
                  </div>
                )}
                <form
                  className="form-stack"
                  style={{ marginTop: 12 }}
                  onSubmit={(e: FormEvent) => {
                    e.preventDefault();
                    runAction(async () => {
                      const res = await postJson(
                        "/api/workspace/mfa-totp-verify",
                        {
                          propertyId,
                          factorId: mfaEnrollment?.factorId,
                          code: mfaCode,
                        },
                      );
                      setMfaCode("");
                      setNotice(
                        `MFA verified via ${res.record.method} (${res.record.remainingRecoveryCodes} recovery codes remaining).`,
                      );
                    });
                  }}
                >
                  <label>
                    TOTP 6-Digit or Recovery Code
                    <input
                      value={mfaCode}
                      onChange={(e) => setMfaCode(e.target.value)}
                      placeholder="123456 or STAY-XXXX-XXXX"
                      required
                    />
                  </label>
                  <button
                    className="button outline"
                    disabled={busy}
                    type="submit"
                  >
                    Verify MFA code
                  </button>
                </form>
              </section>

              <section className="panel">
                <h2>Enterprise SSO &amp; Custom RBAC</h2>
                <form
                  className="form-stack"
                  onSubmit={(e: FormEvent) => {
                    e.preventDefault();
                    runAction(async () => {
                      await postJson("/api/workspace/enterprise-sso", {
                        propertyId,
                        protocol: "oidc",
                        providerName: ssoName,
                        domain: ssoDomain,
                        issuerUrl: `https://idp.${ssoDomain}`,
                        ssoEntrypoint: `https://idp.${ssoDomain}/oauth2/authorize`,
                        enforceSso: true,
                        scimEnabled: true,
                      });
                      setNotice("Enterprise SSO sandbox boundary saved.");
                    });
                  }}
                >
                  <label>
                    SSO Identity Provider Name
                    <input
                      value={ssoName}
                      onChange={(e) => setSsoName(e.target.value)}
                      required
                    />
                  </label>
                  <label>
                    Corporate Domain
                    <input
                      value={ssoDomain}
                      onChange={(e) => setSsoDomain(e.target.value)}
                      required
                    />
                  </label>
                  <button className="button" disabled={busy} type="submit">
                    Save SSO boundary
                  </button>
                </form>

                <form
                  className="form-stack"
                  style={{ marginTop: 16 }}
                  onSubmit={(e: FormEvent) => {
                    e.preventDefault();
                    runAction(async () => {
                      await postJson("/api/workspace/custom-rbac-roles", {
                        propertyId,
                        roleCode,
                        roleName,
                        baseRole: "manager",
                        permissions: [
                          "revenue.read",
                          "rates.propose",
                          "reports.export",
                        ],
                      });
                      setNotice("Custom granular RBAC role saved.");
                    });
                  }}
                >
                  <label>
                    Custom Role Code
                    <input
                      value={roleCode}
                      onChange={(e) => setRoleCode(e.target.value)}
                      required
                    />
                  </label>
                  <label>
                    Custom Role Name
                    <input
                      value={roleName}
                      onChange={(e) => setRoleName(e.target.value)}
                      required
                    />
                  </label>
                  <button
                    className="button outline"
                    disabled={busy}
                    type="submit"
                  >
                    Save custom RBAC role
                  </button>
                </form>
              </section>

              <section className="panel">
                <h2>Public API Clients &amp; Outbound Webhooks</h2>
                <form
                  className="form-stack"
                  onSubmit={(e: FormEvent) => {
                    e.preventDefault();
                    runAction(async () => {
                      const res = await postJson(
                        "/api/workspace/public-api-clients",
                        {
                          propertyId,
                          clientName: apiClientName,
                          scopes: ["reservations.read", "reports.read"],
                          rateLimitRpm: 120,
                        },
                      );
                      setApiClientName("");
                      setOneTimeKey(res.record.oneTimeApiKey);
                      setNotice("Public API client created (SHA-256 hashed).");
                    });
                  }}
                >
                  <label>
                    API Client Name
                    <input
                      value={apiClientName}
                      onChange={(e) => setApiClientName(e.target.value)}
                      placeholder="BI Analytics Warehouse"
                      required
                    />
                  </label>
                  <button className="button" disabled={busy} type="submit">
                    Create Public API key
                  </button>
                </form>
                {oneTimeKey && (
                  <div className="notice" style={{ marginTop: 10 }}>
                    <strong>One-Time Sandbox API Key:</strong>{" "}
                    <code>{oneTimeKey.slice(0, 16)}…</code> (stored as SHA-256
                    hash only)
                  </div>
                )}

                <form
                  className="form-stack"
                  style={{ marginTop: 16 }}
                  onSubmit={(e: FormEvent) => {
                    e.preventDefault();
                    runAction(async () => {
                      await postJson("/api/workspace/outbound-webhooks", {
                        propertyId,
                        endpointName: webhookName,
                        targetUrl: webhookUrl,
                        subscribedEvents: ["folio.posted", "invoice.issued"],
                      });
                      setNotice(
                        "Outbound webhook boundary saved (AES-256-GCM secret).",
                      );
                    });
                  }}
                >
                  <label>
                    Webhook Endpoint Name
                    <input
                      value={webhookName}
                      onChange={(e) => setWebhookName(e.target.value)}
                      required
                    />
                  </label>
                  <label>
                    HTTPS Target URL
                    <input
                      value={webhookUrl}
                      onChange={(e) => setWebhookUrl(e.target.value)}
                      required
                    />
                  </label>
                  <button
                    className="button outline"
                    disabled={busy}
                    type="submit"
                  >
                    Save outbound webhook
                  </button>
                </form>
              </section>

              <section className="panel">
                <h2>
                  Ecosystem Boundaries (N-04 IoT · N-05 Franchise · N-06 Fiscal
                  · N-07 Risk · N-08 Marketplace)
                </h2>
                <div className="form-stack">
                  <form
                    className="form-stack"
                    onSubmit={(e: FormEvent) => {
                      e.preventDefault();
                      runAction(async () => {
                        await postJson("/api/workspace/franchise-standards", {
                          propertyId,
                          standardCode: brandStdCode,
                          brandName,
                          category: "guest_experience",
                          complianceStatus: "compliant",
                        });
                        setNotice("Franchise brand standard saved.");
                      });
                    }}
                  >
                    <label>
                      Brand Standard Code
                      <input
                        value={brandStdCode}
                        onChange={(e) => setBrandStdCode(e.target.value)}
                      />
                    </label>
                    <label>
                      Franchise Brand Name
                      <input
                        value={brandName}
                        onChange={(e) => setBrandName(e.target.value)}
                      />
                    </label>
                    <button
                      className="button outline"
                      disabled={busy}
                      type="submit"
                    >
                      Save franchise standard
                    </button>
                  </form>

                  <form
                    className="form-stack"
                    onSubmit={(e: FormEvent) => {
                      e.preventDefault();
                      runAction(async () => {
                        await postJson(
                          "/api/workspace/fiscalization-connectors",
                          {
                            propertyId,
                            countryCode,
                            connectorCode: fiscalCode,
                            regimeName: fiscalRegime,
                          },
                        );
                        await postJson("/api/workspace/iot-boundaries", {
                          propertyId,
                          vendorCode: iotCode,
                          vendorName: iotVendor,
                          deviceKind: "ble_lock",
                        });
                        await postJson("/api/workspace/marketplace-apps", {
                          propertyId,
                          appCode: marketCode,
                          partnerName: marketPartner,
                          category: "accounting",
                          revenueShareBps: 1500,
                          certificationStatus: "certified_sandbox",
                        });
                        setNotice(
                          "Fiscalization, IoT smart-lock, and marketplace sandbox boundaries saved.",
                        );
                      });
                    }}
                  >
                    <label>
                      Fiscalization Regime ({countryCode})
                      <input
                        value={fiscalRegime}
                        onChange={(e) => setFiscalRegime(e.target.value)}
                      />
                    </label>
                    <label>
                      IoT / Smart-Lock Vendor
                      <input
                        value={iotVendor}
                        onChange={(e) => setIotVendor(e.target.value)}
                      />
                    </label>
                    <label>
                      Marketplace Partner App
                      <input
                        value={marketPartner}
                        onChange={(e) => setMarketPartner(e.target.value)}
                      />
                    </label>
                    <button
                      className="button outline"
                      disabled={busy}
                      type="submit"
                    >
                      Save sandbox ecosystem boundaries
                    </button>
                  </form>

                  <form
                    className="form-stack"
                    onSubmit={(e: FormEvent) => {
                      e.preventDefault();
                      runAction(async () => {
                        await postJson("/api/workspace/risk-assessments", {
                          propertyId,
                          subjectKind: "reservation",
                          subjectRef: riskRef,
                          amountMinor: 280000,
                          leadTimeHours: 4,
                          isNewGuest: true,
                          failedPaymentCount: 2,
                          countryMismatch: true,
                          identityConsentVerified: false,
                        });
                        setNotice("Immutable fraud/risk assessment recorded.");
                      });
                    }}
                  >
                    <label>
                      Risk Subject Reference
                      <input
                        value={riskRef}
                        onChange={(e) => setRiskRef(e.target.value)}
                      />
                    </label>
                    <button className="button" disabled={busy} type="submit">
                      Run fraud risk assessment
                    </button>
                  </form>
                </div>
              </section>
            </div>
          )}

          <section className="panel">
            <h2>Fail-Closed External Boundaries &amp; Immutable Risk Ledger</h2>
            <div
              className="table-wrap"
              tabIndex={0}
              role="region"
              aria-label="Fail-closed enterprise boundaries"
            >
              <table>
                <thead>
                  <tr>
                    <th>Boundary</th>
                    <th>Name</th>
                    <th>Mode</th>
                    <th>Live Production Lock</th>
                  </tr>
                </thead>
                <tbody>
                  {overview.ssoProviders.map((s) => (
                    <tr key={s.id}>
                      <td>Enterprise SSO ({s.protocol})</td>
                      <td>
                        {s.provider_name} ({s.domain})
                      </td>
                      <td>Sandbox</td>
                      <td>
                        {s.live_production_enabled
                          ? "Enabled"
                          : "Live Disabled (DB Lock)"}
                      </td>
                    </tr>
                  ))}
                  {overview.webhooks.map((w) => (
                    <tr key={w.id}>
                      <td>Outbound Webhook</td>
                      <td>{w.endpoint_name}</td>
                      <td>HMAC-SHA256</td>
                      <td>
                        {w.live_production_enabled
                          ? "Enabled"
                          : "Live Disabled (DB Lock)"}
                      </td>
                    </tr>
                  ))}
                  {overview.fiscalConnectors.map((f) => (
                    <tr key={f.id}>
                      <td>Fiscalization ({f.country_code})</td>
                      <td>{f.regime_name}</td>
                      <td>Sandbox</td>
                      <td>
                        {f.live_production_enabled
                          ? "Enabled"
                          : "Live Disabled (DB Lock)"}
                      </td>
                    </tr>
                  ))}
                  {overview.iotBoundaries.map((i) => (
                    <tr key={i.id}>
                      <td>IoT / {i.device_kind}</td>
                      <td>{i.vendor_name}</td>
                      <td>Sandbox</td>
                      <td>
                        {i.live_production_enabled
                          ? "Enabled"
                          : "Live Disabled (DB Lock)"}
                      </td>
                    </tr>
                  ))}
                  {overview.marketplaceApps.map((m) => (
                    <tr key={m.id}>
                      <td>Marketplace ({m.category})</td>
                      <td>
                        {m.partner_name} ({fmtBps(m.revenue_share_bps)} share)
                      </td>
                      <td>{m.certification_status}</td>
                      <td>
                        {m.live_production_enabled
                          ? "Enabled"
                          : "Live Disabled (DB Lock)"}
                      </td>
                    </tr>
                  ))}
                  {overview.riskAssessments.map((r) => (
                    <tr key={r.id}>
                      <td>Risk Ledger #{r.id}</td>
                      <td>{r.subject_ref}</td>
                      <td>
                        Score {r.risk_score}/100 ({r.risk_level})
                      </td>
                      <td>Append-Only Immutable</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
