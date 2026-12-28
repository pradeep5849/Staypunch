"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { formatMinorCurrency } from "../lib/global/currency";

function makeClientOpKey(prefix: string): string {
  return `${prefix}-${globalThis.crypto.randomUUID()}`;
}

async function postWorkspace(
  resource: string,
  payload: Record<string, unknown>,
) {
  const res = await fetch(`/api/workspace/${resource}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const json = await res.json();
  if (!res.ok) throw new Error(json.error || "Request failed");
  return json;
}

// ─── 1. Housekeeping, Linen/Minibar & QR Token Workbench (/app/housekeeping) ──

export function S3HousekeepingWorkbench({
  propertyId,
  businessDate,
  currencyCode,
  units,
  tasks,
  linenItems,
  inHouseStays,
}: {
  propertyId: string;
  businessDate: string;
  currencyCode: string;
  units: {
    id: string;
    unit_code: string;
    name: string;
    room_type_name: string;
    housekeeping_status?: string | null;
  }[];
  tasks: {
    id: string;
    unit_id: string;
    task_type: string;
    shift_label: string;
    priority: string;
    status: string;
    business_date_iso: string;
  }[];
  linenItems: {
    id: string;
    sku: string;
    name: string;
    item_kind: string;
    on_hand_qty: number;
    in_laundry_qty: number;
    par_level: number;
  }[];
  inHouseStays: {
    reservation_id: string;
    confirmation_code: string;
    guest_name: string;
    assigned_unit_id: string;
    unit_code: string;
  }[];
}) {
  const router = useRouter();
  const [unitId, setUnitId] = useState(units[0]?.id ?? "");
  const [taskType, setTaskType] = useState("checkout_clean");
  const [shiftLabel, setShiftLabel] = useState("morning");
  const [priority, setPriority] = useState("high");
  const [toStatus, setToStatus] = useState("dirty");
  const [sku, setSku] = useState("LIN-SHEET");
  const [itemName, setItemName] = useState("King Cotton Sheet");
  const [itemKind, setItemKind] = useState("linen");
  const [onHandQty, setOnHandQty] = useState("20");
  const [moveItemId, setMoveItemId] = useState(linenItems[0]?.id ?? "");
  const [moveType, setMoveType] = useState("laundry_send");
  const [moveQty, setMoveQty] = useState("4");
  const [qrStayKey, setQrStayKey] = useState(
    inHouseStays[0]
      ? `${inHouseStays[0].reservation_id}:${inHouseStays[0].assigned_unit_id}`
      : "",
  );
  const [issuedPortalPath, setIssuedPortalPath] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const unitMap = new Map(units.map((u) => [u.id, u]));

  async function onCreateTask(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    setErr(null);
    try {
      await postWorkspace("housekeeping-tasks", {
        propertyId,
        unitId,
        businessDate,
        taskType,
        shiftLabel,
        priority,
        checklist: [
          { item: "Linens & towels refreshed", done: true },
          { item: "Bathroom sanitized", done: true },
        ],
        clientOperationId: makeClientOpKey("hk-ui"),
      });
      setMsg("Housekeeping task created with offline idempotency key.");
      router.refresh();
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Failed to create task");
    } finally {
      setBusy(false);
    }
  }

  async function onTransitionRoom(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    setErr(null);
    try {
      await postWorkspace("housekeeping-transition", {
        propertyId,
        unitId,
        toStatus,
        reason: "Updated from housekeeping board",
      });
      setMsg(`Room housekeeping state transitioned to ${toStatus}.`);
      router.refresh();
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Transition failed");
    } finally {
      setBusy(false);
    }
  }

  async function onUpdateTaskStatus(taskId: string, status: string) {
    setBusy(true);
    setMsg(null);
    setErr(null);
    try {
      await postWorkspace("housekeeping-tasks-update", {
        propertyId,
        taskId,
        status,
      });
      setMsg(`Housekeeping task marked ${status}.`);
      router.refresh();
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Update failed");
    } finally {
      setBusy(false);
    }
  }

  async function onCreateLinenItem(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    setErr(null);
    try {
      const res = await postWorkspace("linen-minibar-items", {
        propertyId,
        sku,
        name: itemName,
        itemKind,
        parLevel: Number(onHandQty) || 10,
        onHandQty: Number(onHandQty) || 10,
        currencyCode,
      });
      if (res.record?.id && !moveItemId) setMoveItemId(res.record.id);
      setMsg(`Catalog item ${sku.toUpperCase()} saved.`);
      router.refresh();
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Failed to save item");
    } finally {
      setBusy(false);
    }
  }

  async function onRecordMovement(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    setErr(null);
    try {
      await postWorkspace("linen-minibar-movements", {
        propertyId,
        itemId: moveItemId || linenItems[0]?.id,
        movementType: moveType,
        quantity: Number(moveQty) || 1,
        idempotencyKey: makeClientOpKey("lin-mv"),
      });
      setMsg(`Stock movement (${moveType}) recorded in append-only ledger.`);
      router.refresh();
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Movement failed");
    } finally {
      setBusy(false);
    }
  }

  async function onIssueQrToken(e: FormEvent) {
    e.preventDefault();
    const effectiveKey =
      qrStayKey ||
      (inHouseStays[0]
        ? `${inHouseStays[0].reservation_id}:${inHouseStays[0].assigned_unit_id}`
        : "");
    if (!effectiveKey) return;
    setBusy(true);
    setMsg(null);
    setErr(null);
    try {
      const [reservationId, assignedUnitId] = effectiveKey.split(":");
      const res = await postWorkspace("qr-tokens", {
        propertyId,
        reservationId,
        unitId: assignedUnitId,
        ttlHours: 48,
      });
      setIssuedPortalPath(res.record?.portalPath ?? null);
      setMsg("Room-scoped QR guest service token issued.");
      router.refresh();
    } catch (error) {
      setErr(error instanceof Error ? error.message : "QR issuance failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="dashboard-grid">
      <section className="panel">
        <h2>Housekeeping board &amp; room states</h2>
        <p className="muted small">
          Foundation preview (Housekeeping &amp; QR Guest Services modules
          remain Coming Soon). Every room state change writes an append-only
          audit entry.
        </p>
        {msg && <p className="notice">{msg}</p>}
        {err && <p className="error">{err}</p>}

        {units.length === 0 ? (
          <p className="muted">
            Add physical units under Rooms &amp; Inventory before creating
            housekeeping tasks.
          </p>
        ) : (
          <>
            <form onSubmit={onCreateTask} className="stack-form">
              <div className="field-grid">
                <div className="field">
                  <label htmlFor="hk-unit">Unit</label>
                  <select
                    id="hk-unit"
                    value={unitId}
                    onChange={(e) => setUnitId(e.target.value)}
                  >
                    {units.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.unit_code} ({u.housekeeping_status ?? "inspected"})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="hk-type">Task type</label>
                  <select
                    id="hk-type"
                    value={taskType}
                    onChange={(e) => setTaskType(e.target.value)}
                  >
                    <option value="checkout_clean">Checkout clean</option>
                    <option value="stayover">Stayover</option>
                    <option value="deep_clean">Deep clean</option>
                    <option value="turndown">Turndown</option>
                    <option value="inspection">Inspection</option>
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="hk-shift">Shift</label>
                  <select
                    id="hk-shift"
                    value={shiftLabel}
                    onChange={(e) => setShiftLabel(e.target.value)}
                  >
                    <option value="morning">Morning</option>
                    <option value="afternoon">Afternoon</option>
                    <option value="evening">Evening</option>
                    <option value="night">Night</option>
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="hk-priority">Priority</label>
                  <select
                    id="hk-priority"
                    value={priority}
                    onChange={(e) => setPriority(e.target.value)}
                  >
                    <option value="low">Low</option>
                    <option value="normal">Normal</option>
                    <option value="high">High</option>
                    <option value="urgent">Urgent</option>
                  </select>
                </div>
              </div>
              <button type="submit" className="button" disabled={busy}>
                Create housekeeping task
              </button>
            </form>

            <form
              onSubmit={onTransitionRoom}
              className="stack-form"
              style={{ marginTop: 16 }}
            >
              <div className="field-grid">
                <div className="field">
                  <label htmlFor="hk-to-status">
                    Transition selected unit to
                  </label>
                  <select
                    id="hk-to-status"
                    value={toStatus}
                    onChange={(e) => setToStatus(e.target.value)}
                  >
                    <option value="dirty">Dirty</option>
                    <option value="clean">Clean</option>
                    <option value="inspected">Inspected</option>
                    <option value="out_of_service">Out of service</option>
                  </select>
                </div>
              </div>
              <button type="submit" className="button outline" disabled={busy}>
                Update room state
              </button>
            </form>
          </>
        )}

        <div className="table-wrap" style={{ marginTop: 16 }}>
          <table>
            <thead>
              <tr>
                <th>Unit</th>
                <th>Type</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {tasks.length === 0 ? (
                <tr>
                  <td colSpan={4} className="muted">
                    No housekeeping tasks queued yet.
                  </td>
                </tr>
              ) : (
                tasks.map((t) => (
                  <tr key={t.id}>
                    <td>
                      {unitMap.get(t.unit_id)?.unit_code ??
                        t.unit_id.slice(0, 8)}
                    </td>
                    <td>{t.task_type}</td>
                    <td>{t.status}</td>
                    <td>
                      <div className="inline-actions">
                        {t.status === "pending" && (
                          <button
                            type="button"
                            className="button outline small"
                            disabled={busy}
                            onClick={() =>
                              onUpdateTaskStatus(t.id, "completed")
                            }
                          >
                            Mark clean
                          </button>
                        )}
                        {t.status === "completed" && (
                          <button
                            type="button"
                            className="button small"
                            disabled={busy}
                            onClick={() =>
                              onUpdateTaskStatus(t.id, "inspected")
                            }
                          >
                            Inspect &amp; approve
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="panel">
        <h2>Linen, laundry, minibar &amp; scoped QR tokens</h2>
        <form onSubmit={onCreateLinenItem} className="stack-form">
          <div className="field-grid">
            <div className="field">
              <label htmlFor="lin-sku">Item SKU</label>
              <input
                id="lin-sku"
                value={sku}
                onChange={(e) => setSku(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label htmlFor="lin-name">Item name</label>
              <input
                id="lin-name"
                value={itemName}
                onChange={(e) => setItemName(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label htmlFor="lin-kind">Category</label>
              <select
                id="lin-kind"
                value={itemKind}
                onChange={(e) => setItemKind(e.target.value)}
              >
                <option value="linen">Linen</option>
                <option value="laundry">Laundry</option>
                <option value="minibar">Minibar</option>
                <option value="amenity">Amenity</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="lin-qty">Opening stock</label>
              <input
                id="lin-qty"
                type="number"
                min={0}
                value={onHandQty}
                onChange={(e) => setOnHandQty(e.target.value)}
              />
            </div>
          </div>
          <button type="submit" className="button" disabled={busy}>
            Save stock item
          </button>
        </form>

        {linenItems.length > 0 && (
          <form
            onSubmit={onRecordMovement}
            className="stack-form"
            style={{ marginTop: 16 }}
          >
            <div className="field-grid">
              <div className="field">
                <label htmlFor="mv-item">Stock item</label>
                <select
                  id="mv-item"
                  value={moveItemId || linenItems[0].id}
                  onChange={(e) => setMoveItemId(e.target.value)}
                >
                  {linenItems.map((it) => (
                    <option key={it.id} value={it.id}>
                      {it.sku} · On hand {it.on_hand_qty} / Laundry{" "}
                      {it.in_laundry_qty}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="mv-type">Movement</label>
                <select
                  id="mv-type"
                  value={moveType}
                  onChange={(e) => setMoveType(e.target.value)}
                >
                  <option value="laundry_send">Send to laundry</option>
                  <option value="laundry_return">Return from laundry</option>
                  <option value="restock">Restock</option>
                  <option value="minibar_consume">Minibar consume</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="mv-qty">Quantity</label>
                <input
                  id="mv-qty"
                  type="number"
                  min={1}
                  value={moveQty}
                  onChange={(e) => setMoveQty(e.target.value)}
                />
              </div>
            </div>
            <button type="submit" className="button outline" disabled={busy}>
              Record stock movement
            </button>
          </form>
        )}

        <div style={{ marginTop: 20 }}>
          <h3>Scoped QR guest service link (in-house stays only)</h3>
          {inHouseStays.length === 0 ? (
            <p className="small muted">
              Check in a reservation with an assigned room to issue a scoped QR
              service link.
            </p>
          ) : (
            <form onSubmit={onIssueQrToken} className="stack-form">
              <div className="field">
                <label htmlFor="qr-stay">Active in-house stay</label>
                <select
                  id="qr-stay"
                  value={qrStayKey}
                  onChange={(e) => setQrStayKey(e.target.value)}
                >
                  {inHouseStays.map((s) => (
                    <option
                      key={`${s.reservation_id}:${s.assigned_unit_id}`}
                      value={`${s.reservation_id}:${s.assigned_unit_id}`}
                    >
                      {s.confirmation_code} · {s.guest_name} · Room{" "}
                      {s.unit_code}
                    </option>
                  ))}
                </select>
              </div>
              <button type="submit" className="button" disabled={busy}>
                Issue room QR link
              </button>
            </form>
          )}
          {issuedPortalPath && (
            <p className="notice" style={{ marginTop: 12 }}>
              Scoped QR preview link:{" "}
              <a href={issuedPortalPath}>Open QR guest portal</a>
            </p>
          )}
        </div>
      </section>
    </div>
  );
}

// ─── 2. Maintenance Assets, Preventive Schedules & Downtime (/app/maintenance) ─

export function S3MaintenanceWorkbench({
  propertyId,
  businessDate,
  units,
  assets,
  tickets,
}: {
  propertyId: string;
  businessDate: string;
  units: { id: string; unit_code: string; name: string }[];
  assets: {
    id: string;
    asset_code: string;
    name: string;
    category: string;
    status: string;
    next_service_due_iso: string | null;
  }[];
  tickets: {
    id: string;
    ticket_number: string;
    title: string;
    priority: string;
    status: string;
    blocks_sellability: boolean;
    escalation_level: number;
  }[];
}) {
  const router = useRouter();
  const [assetCode, setAssetCode] = useState("AC-101");
  const [assetName, setAssetName] = useState("Split Air Conditioner");
  const [category, setCategory] = useState("hvac");
  const [unitId, setUnitId] = useState(units[0]?.id ?? "");
  const [title, setTitle] = useState("Cooling coil inspection & repair");
  const [priority, setPriority] = useState("high");
  const [blocksSellability, setBlocksSellability] = useState(true);
  const [downtimeStart, setDowntimeStart] = useState(businessDate);
  const [downtimeEnd, setDowntimeEnd] = useState(businessDate);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onCreateAsset(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    setErr(null);
    try {
      await postWorkspace("maintenance-assets", {
        propertyId,
        unitId: unitId || null,
        assetCode,
        name: assetName,
        category,
        preventiveIntervalDays: 90,
        nextServiceDueOn: businessDate,
      });
      setMsg(`Maintenance asset ${assetCode.toUpperCase()} registered.`);
      router.refresh();
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Asset save failed");
    } finally {
      setBusy(false);
    }
  }

  async function onCreateTicket(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    setErr(null);
    try {
      await postWorkspace("maintenance-tickets", {
        propertyId,
        unitId: unitId || null,
        ticketType: "reactive",
        priority,
        title,
        blocksSellability: blocksSellability && Boolean(unitId),
        downtimeStartDate: blocksSellability && unitId ? downtimeStart : null,
        downtimeEndDate: blocksSellability && unitId ? downtimeEnd : null,
        clientOperationId: makeClientOpKey("mt-ui"),
      });
      setMsg(
        blocksSellability && unitId
          ? "Maintenance ticket opened and S1B sellability block applied."
          : "Maintenance ticket opened.",
      );
      router.refresh();
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Ticket creation failed");
    } finally {
      setBusy(false);
    }
  }

  async function onResolveTicket(ticketId: string) {
    setBusy(true);
    setMsg(null);
    setErr(null);
    try {
      await postWorkspace("maintenance-tickets-update", {
        propertyId,
        ticketId,
        status: "resolved",
        resolutionNotes: "Resolved via maintenance workbench",
      });
      setMsg(
        "Maintenance ticket resolved; any linked sellability block released.",
      );
      router.refresh();
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Resolve failed");
    } finally {
      setBusy(false);
    }
  }

  async function onRunPm() {
    setBusy(true);
    setMsg(null);
    setErr(null);
    try {
      const res = await postWorkspace("maintenance-pm-generate", {
        propertyId,
      });
      setMsg(
        `Preventive maintenance check complete (${res.record?.createdCount ?? 0} due ticket(s) created).`,
      );
      router.refresh();
    } catch (error) {
      setErr(error instanceof Error ? error.message : "PM run failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="dashboard-grid">
      <section className="panel">
        <h2>Asset register &amp; preventive schedules</h2>
        {msg && <p className="notice">{msg}</p>}
        {err && <p className="error">{err}</p>}
        <form onSubmit={onCreateAsset} className="stack-form">
          <div className="field-grid">
            <div className="field">
              <label htmlFor="asset-code">Asset code</label>
              <input
                id="asset-code"
                value={assetCode}
                onChange={(e) => setAssetCode(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label htmlFor="asset-name">Asset name</label>
              <input
                id="asset-name"
                value={assetName}
                onChange={(e) => setAssetName(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label htmlFor="asset-cat">Category</label>
              <select
                id="asset-cat"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              >
                <option value="hvac">HVAC</option>
                <option value="plumbing">Plumbing</option>
                <option value="electrical">Electrical</option>
                <option value="appliance">Appliance</option>
                <option value="safety">Safety</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="asset-unit">Linked unit</label>
              <select
                id="asset-unit"
                value={unitId}
                onChange={(e) => setUnitId(e.target.value)}
              >
                <option value="">Property-wide</option>
                {units.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.unit_code} · {u.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="inline-actions">
            <button type="submit" className="button" disabled={busy}>
              Register asset
            </button>
            <button
              type="button"
              className="button outline"
              disabled={busy}
              onClick={onRunPm}
            >
              Generate due PM tickets
            </button>
          </div>
        </form>

        <div className="table-wrap" style={{ marginTop: 16 }}>
          <table>
            <thead>
              <tr>
                <th>Code</th>
                <th>Name</th>
                <th>Status</th>
                <th>Next PM due</th>
              </tr>
            </thead>
            <tbody>
              {assets.length === 0 ? (
                <tr>
                  <td colSpan={4} className="muted">
                    No assets registered yet.
                  </td>
                </tr>
              ) : (
                assets.map((a) => (
                  <tr key={a.id}>
                    <td>{a.asset_code}</td>
                    <td>{a.name}</td>
                    <td>{a.status}</td>
                    <td>{a.next_service_due_iso ?? "—"}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="panel">
        <h2>Maintenance tickets &amp; sellability downtime blocks</h2>
        <form onSubmit={onCreateTicket} className="stack-form">
          <div className="field-grid">
            <div className="field">
              <label htmlFor="mt-title">Issue title</label>
              <input
                id="mt-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label htmlFor="mt-prio">Priority</label>
              <select
                id="mt-prio"
                value={priority}
                onChange={(e) => setPriority(e.target.value)}
              >
                <option value="low">Low</option>
                <option value="normal">Normal</option>
                <option value="high">High</option>
                <option value="critical">Critical</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="mt-start">Downtime start</label>
              <input
                id="mt-start"
                type="date"
                value={downtimeStart}
                onChange={(e) => setDowntimeStart(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="mt-end">Downtime end</label>
              <input
                id="mt-end"
                type="date"
                value={downtimeEnd}
                onChange={(e) => setDowntimeEnd(e.target.value)}
              />
            </div>
          </div>
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={blocksSellability}
              onChange={(e) => setBlocksSellability(e.target.checked)}
            />
            <span>Propagate maintenance downtime block to S1B inventory</span>
          </label>
          <button type="submit" className="button" disabled={busy}>
            Open maintenance ticket
          </button>
        </form>

        <div className="table-wrap" style={{ marginTop: 16 }}>
          <table>
            <thead>
              <tr>
                <th>Ticket</th>
                <th>Title</th>
                <th>Sellability</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {tickets.length === 0 ? (
                <tr>
                  <td colSpan={5} className="muted">
                    No maintenance tickets yet.
                  </td>
                </tr>
              ) : (
                tickets.map((t) => (
                  <tr key={t.id}>
                    <td>{t.ticket_number}</td>
                    <td>{t.title}</td>
                    <td>{t.blocks_sellability ? "Blocked OOS" : "Sellable"}</td>
                    <td>{t.status}</td>
                    <td>
                      {!["resolved", "closed", "cancelled"].includes(
                        t.status,
                      ) ? (
                        <button
                          type="button"
                          className="button outline small"
                          disabled={busy}
                          onClick={() => onResolveTicket(t.id)}
                        >
                          Resolve
                        </button>
                      ) : (
                        "—"
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

// ─── 3. Accounting, India GST / Global Tax Invoices & Journals (/app/accounting)

export function S3AccountingWorkbench({
  propertyId,
  businessDate,
  currencyCode,
  countryCode,
  locale,
  corporateAccounts,
  taxInvoices,
  journals,
  aging,
}: {
  propertyId: string;
  businessDate: string;
  currencyCode: string;
  countryCode: string;
  locale: string;
  corporateAccounts: {
    id: string;
    account_code: string;
    legal_name: string;
    gstin: string | null;
    credit_limit_minor: string;
  }[];
  taxInvoices: {
    id: string;
    invoice_number: string;
    document_type: string;
    supply_type: string;
    buyer_name: string;
    grand_total_minor: string;
    currency_code: string;
  }[];
  journals: {
    id: string;
    batch_number: string;
    business_date_iso: string;
    total_debit_minor: string;
    total_credit_minor: string;
    line_count: number;
  }[];
  aging: {
    receivablesAgingMinor: Record<string, string>;
    payablesAgingMinor: Record<string, string>;
  } | null;
}) {
  const router = useRouter();
  const [corpCode, setCorpCode] = useState("CORP01");
  const [corpName, setCorpName] = useState("Apex Corporate Travel");
  const [buyerName, setBuyerName] = useState("Walk-In Guest");
  const [lineDesc, setLineDesc] = useState("Room Accommodation Charge");
  const [unitPriceMinor, setUnitPriceMinor] = useState("500000");
  const [taxRateBps, setTaxRateBps] = useState("1200");
  const [journalCsv, setJournalCsv] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onCreateCorp(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    setErr(null);
    try {
      await postWorkspace("corporate-accounts", {
        propertyId,
        accountCode: corpCode,
        accountType: "corporate",
        legalName: corpName,
        creditLimitMinor: 1000000,
        currencyCode,
      });
      setMsg(`Corporate account ${corpCode.toUpperCase()} saved.`);
      router.refresh();
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Corporate save failed");
    } finally {
      setBusy(false);
    }
  }

  async function onIssueInvoice(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    setErr(null);
    try {
      const res = await postWorkspace("tax-invoices", {
        propertyId,
        documentType: "tax_invoice",
        taxJurisdiction: countryCode || "IN",
        buyerName,
        currencyCode,
        issueBusinessDate: businessDate,
        lines: [
          {
            description: lineDesc,
            hsnSacCode: "996311",
            quantity: 1,
            unitPriceMinor: Number(unitPriceMinor) || 100000,
            taxRateBps: Number(taxRateBps) || 0,
          },
        ],
        idempotencyKey: makeClientOpKey("inv-ui"),
      });
      setMsg(
        `Sequential tax invoice ${res.record?.invoice?.invoice_number ?? ""} issued.`,
      );
      router.refresh();
    } catch (error) {
      setErr(
        error instanceof Error ? error.message : "Invoice issuance failed",
      );
    } finally {
      setBusy(false);
    }
  }

  async function onGenerateJournal() {
    setBusy(true);
    setMsg(null);
    setErr(null);
    try {
      const res = await postWorkspace("accounting-journals", {
        propertyId,
        businessDate,
        idempotencyKey: makeClientOpKey("jrn-ui"),
      });
      setJournalCsv(res.record?.csv ?? null);
      setMsg(
        `Balanced double-entry journal ${res.record?.batch?.batch_number ?? ""} generated.`,
      );
      router.refresh();
    } catch (error) {
      setErr(
        error instanceof Error ? error.message : "Journal generation failed",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="dashboard-grid">
      <section className="panel">
        <h2>Tax invoices &amp; corporate city ledger</h2>
        <p className="muted small">
          Supports India GST (GSTIN, CGST+SGST vs IGST, credit/debit notes) and
          worldwide tax jurisdictions ({countryCode || "Global"} ·{" "}
          {currencyCode}
          ). Live PSP billing remains disabled per D-012.
        </p>
        {msg && <p className="notice">{msg}</p>}
        {err && <p className="error">{err}</p>}

        <form onSubmit={onIssueInvoice} className="stack-form">
          <div className="field-grid">
            <div className="field">
              <label htmlFor="inv-buyer">Buyer name</label>
              <input
                id="inv-buyer"
                value={buyerName}
                onChange={(e) => setBuyerName(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label htmlFor="inv-desc">Line description</label>
              <input
                id="inv-desc"
                value={lineDesc}
                onChange={(e) => setLineDesc(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label htmlFor="inv-amt">Taxable amount (minor units)</label>
              <input
                id="inv-amt"
                type="number"
                min={0}
                value={unitPriceMinor}
                onChange={(e) => setUnitPriceMinor(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label htmlFor="inv-bps">
                Tax rate (basis points, 1200 = 12%)
              </label>
              <input
                id="inv-bps"
                type="number"
                min={0}
                value={taxRateBps}
                onChange={(e) => setTaxRateBps(e.target.value)}
              />
            </div>
          </div>
          <button type="submit" className="button" disabled={busy}>
            Issue tax invoice
          </button>
        </form>

        <div className="table-wrap" style={{ marginTop: 16 }}>
          <table>
            <thead>
              <tr>
                <th>Invoice #</th>
                <th>Type</th>
                <th>Buyer</th>
                <th>Grand total</th>
              </tr>
            </thead>
            <tbody>
              {taxInvoices.length === 0 ? (
                <tr>
                  <td colSpan={4} className="muted">
                    No tax invoices issued yet.
                  </td>
                </tr>
              ) : (
                taxInvoices.map((inv) => (
                  <tr key={inv.id}>
                    <td>{inv.invoice_number}</td>
                    <td>
                      {inv.document_type} ({inv.supply_type})
                    </td>
                    <td>{inv.buyer_name}</td>
                    <td>
                      {formatMinorCurrency(
                        inv.grand_total_minor,
                        inv.currency_code,
                        locale,
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="panel">
        <h2>Corporate accounts, AR/AP aging &amp; double-entry journals</h2>
        <form onSubmit={onCreateCorp} className="stack-form">
          <div className="field-grid">
            <div className="field">
              <label htmlFor="corp-code">Corporate code</label>
              <input
                id="corp-code"
                value={corpCode}
                onChange={(e) => setCorpCode(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label htmlFor="corp-name">Corporate legal name</label>
              <input
                id="corp-name"
                value={corpName}
                onChange={(e) => setCorpName(e.target.value)}
                required
              />
            </div>
          </div>
          <button type="submit" className="button outline" disabled={busy}>
            Create corporate account
          </button>
        </form>

        {corporateAccounts.length > 0 && (
          <p className="small muted" style={{ marginTop: 10 }}>
            Active corporate/city-ledger accounts: {corporateAccounts.length}
          </p>
        )}

        {aging && (
          <div style={{ marginTop: 12 }}>
            <h3>AR / AP aging snapshot ({currencyCode})</h3>
            <p className="small muted">
              AR current:{" "}
              {formatMinorCurrency(
                aging.receivablesAgingMinor.current ?? "0",
                currencyCode,
                locale,
              )}{" "}
              · AP current:{" "}
              {formatMinorCurrency(
                aging.payablesAgingMinor.current ?? "0",
                currencyCode,
                locale,
              )}
            </p>
          </div>
        )}

        <div style={{ marginTop: 16 }}>
          <h3>Night-audit double-entry journal ({businessDate})</h3>
          <button
            type="button"
            className="button"
            disabled={busy}
            onClick={onGenerateJournal}
          >
            Generate balanced journal batch
          </button>
          {journals.length > 0 && (
            <ul className="small" style={{ marginTop: 10 }}>
              {journals.slice(0, 5).map((j) => (
                <li key={j.id}>
                  {j.batch_number} ({j.business_date_iso}) · DR{" "}
                  {formatMinorCurrency(
                    j.total_debit_minor,
                    currencyCode,
                    locale,
                  )}{" "}
                  = CR{" "}
                  {formatMinorCurrency(
                    j.total_credit_minor,
                    currencyCode,
                    locale,
                  )}
                </li>
              ))}
            </ul>
          )}
          {journalCsv && (
            <pre className="code-preview" aria-label="Journal CSV preview">
              {journalCsv}
            </pre>
          )}
        </div>
      </section>
    </div>
  );
}

// ─── 4. Reconciled KPI Reports, Owner Rollups & Data Lineage (/app/reports) ───

export function S3ReportsWorkbench({
  propertyId,
  startDate,
  endDate,
  locale,
  managerReport,
  ownerRollup,
  exportRuns,
}: {
  propertyId: string;
  startDate: string;
  endDate: string;
  locale: string;
  managerReport: {
    property: { name: string; currencyCode: string };
    kpis: {
      availableRoomNights: number;
      soldRoomNights: number;
      occupancyPercent: number;
      roomRevenueMinor: string;
      adrMinor: string;
      netAdrMinor: string;
      revParMinor: string;
    };
    revenueSummary: {
      fbRevenueMinor: string;
      activityRevenueMinor: string;
      taxCollectedMinor: string;
    };
    operations: {
      housekeepingCompletionPct: number;
      maintenanceSlaCompliancePct: number;
    };
    lineage: { formulaVersion: string };
  } | null;
  ownerRollup: {
    propertyCount: number;
    currencyRollups: {
      currencyCode: string;
      propertyCount: number;
      occupancyPercent: number;
      roomRevenueMinor: string;
      revParMinor: string;
    }[];
  } | null;
  exportRuns: {
    id: number;
    report_kind: string;
    export_format: string;
    row_count: number;
    export_sha256: string;
  }[];
}) {
  const router = useRouter();
  const [reportName, setReportName] = useState("Daily Manager KPI Pack");
  const [exportFormat, setExportFormat] = useState("csv");
  const [lastExport, setLastExport] = useState<{
    filename: string;
    sha256: string;
    preview: string;
  } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSaveDef(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    setErr(null);
    try {
      await postWorkspace("report-definitions", {
        propertyId,
        name: reportName,
        reportKind: "manager_daily",
        requiredPermission: "property.read",
      });
      setMsg(`Saved custom report "${reportName}".`);
      router.refresh();
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Save failed");
    } finally {
      setBusy(false);
    }
  }

  async function onExport() {
    setBusy(true);
    setMsg(null);
    setErr(null);
    try {
      const res = await postWorkspace("reports-export", {
        propertyId,
        reportKind: "manager_daily",
        exportFormat,
        startDate,
        endDate,
      });
      setLastExport({
        filename: res.record?.filename ?? "report.csv",
        sha256: res.record?.sha256 ?? "",
        preview: String(res.record?.content ?? "").slice(0, 600),
      });
      setMsg("Reconciled report exported with append-only SHA-256 lineage.");
      router.refresh();
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Export failed");
    } finally {
      setBusy(false);
    }
  }

  const cur = managerReport?.property.currencyCode ?? "USD";

  return (
    <div className="dashboard-grid">
      <section className="panel">
        <h2>
          Reconciled manager KPIs ({startDate} to {endDate})
        </h2>
        <p className="muted small">
          Computed strictly from real persisted PostgreSQL records (zero
          fabricated metrics · lineage{" "}
          {managerReport?.lineage.formulaVersion ?? "s3-kpi-v1"}).
        </p>
        {msg && <p className="notice">{msg}</p>}
        {err && <p className="error">{err}</p>}

        {managerReport ? (
          <div className="stat-grid">
            <div className="stat-card">
              <span className="eyebrow">Occupancy</span>
              <strong>{managerReport.kpis.occupancyPercent}%</strong>
              <small className="muted">
                {managerReport.kpis.soldRoomNights}/
                {managerReport.kpis.availableRoomNights} nights
              </small>
            </div>
            <div className="stat-card">
              <span className="eyebrow">ADR / Net ADR</span>
              <strong>
                {formatMinorCurrency(managerReport.kpis.adrMinor, cur, locale)}
              </strong>
              <small className="muted">
                Net{" "}
                {formatMinorCurrency(
                  managerReport.kpis.netAdrMinor,
                  cur,
                  locale,
                )}
              </small>
            </div>
            <div className="stat-card">
              <span className="eyebrow">RevPAR</span>
              <strong>
                {formatMinorCurrency(
                  managerReport.kpis.revParMinor,
                  cur,
                  locale,
                )}
              </strong>
              <small className="muted">
                F&amp;B{" "}
                {formatMinorCurrency(
                  managerReport.revenueSummary.fbRevenueMinor,
                  cur,
                  locale,
                )}
              </small>
            </div>
            <div className="stat-card">
              <span className="eyebrow">Ops SLA</span>
              <strong>
                HK {managerReport.operations.housekeepingCompletionPct}%
              </strong>
              <small className="muted">
                Maint SLA {managerReport.operations.maintenanceSlaCompliancePct}
                %
              </small>
            </div>
          </div>
        ) : (
          <p className="muted">No reconciled report data available yet.</p>
        )}

        {ownerRollup && ownerRollup.currencyRollups.length > 0 && (
          <div style={{ marginTop: 16 }}>
            <h3>
              Multi-property owner rollup ({ownerRollup.propertyCount}{" "}
              properties, currency-segregated)
            </h3>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Currency</th>
                    <th>Properties</th>
                    <th>Occupancy</th>
                    <th>Room revenue</th>
                  </tr>
                </thead>
                <tbody>
                  {ownerRollup.currencyRollups.map((c) => (
                    <tr key={c.currencyCode}>
                      <td>{c.currencyCode}</td>
                      <td>{c.propertyCount}</td>
                      <td>{c.occupancyPercent}%</td>
                      <td>
                        {formatMinorCurrency(
                          c.roomRevenueMinor,
                          c.currencyCode,
                          locale,
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>

      <section className="panel">
        <h2>Custom reports, formula-safe exports &amp; lineage</h2>
        <form onSubmit={onSaveDef} className="stack-form">
          <div className="field">
            <label htmlFor="rep-name">Custom report name</label>
            <input
              id="rep-name"
              value={reportName}
              onChange={(e) => setReportName(e.target.value)}
              required
            />
          </div>
          <button type="submit" className="button outline" disabled={busy}>
            Save custom report
          </button>
        </form>

        <div className="stack-form" style={{ marginTop: 16 }}>
          <div className="field">
            <label htmlFor="exp-fmt">Export format</label>
            <select
              id="exp-fmt"
              value={exportFormat}
              onChange={(e) => setExportFormat(e.target.value)}
            >
              <option value="csv">CSV (RFC 4180 formula-safe)</option>
              <option value="xlsx_xml">SpreadsheetML XLSX (Excel XML)</option>
              <option value="json">JSON with lineage manifest</option>
            </select>
          </div>
          <button
            type="button"
            className="button"
            disabled={busy}
            onClick={onExport}
          >
            Export reconciled report
          </button>
        </div>

        {lastExport && (
          <div style={{ marginTop: 12 }}>
            <p className="small">
              <strong>{lastExport.filename}</strong> · SHA-256{" "}
              <code>{lastExport.sha256.slice(0, 16)}…</code>
            </p>
            <pre className="code-preview" aria-label="Export preview">
              {lastExport.preview}
            </pre>
          </div>
        )}

        {exportRuns.length > 0 && (
          <div style={{ marginTop: 16 }}>
            <h3>Recent append-only export lineage</h3>
            <ul className="small">
              {exportRuns.slice(0, 5).map((r) => (
                <li key={r.id}>
                  #{r.id} · {r.report_kind} ({r.export_format}) · {r.row_count}{" "}
                  row(s) · <code>{r.export_sha256.slice(0, 12)}</code>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>
    </div>
  );
}
