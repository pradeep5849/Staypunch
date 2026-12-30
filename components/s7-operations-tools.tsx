"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { formatMinorCurrency } from "../lib/global/currency";
import {
  DpdpComplianceGuestPanel,
  FormIIIReadinessPanel,
  IndiaGstAndHighValuePaymentAdvisory,
} from "./blueprint-compliance-panels";

type Msg = { text: string; err: boolean } | null;

async function postJson(endpoint: string, payload: Record<string, unknown>) {
  const res = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const json = await res.json().catch(() => ({}));
  return { ok: res.ok, json };
}

function makeKey(prefix: string) {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

/* -------------------------------------------------------------------------- */
/* 1. Reservations & Folios Extended Operations (/app/reservations)           */
/* -------------------------------------------------------------------------- */

export function S7ReservationsFolioTools({
  propertyId,
  currencyCode,
  locale,
  writable,
  reservations,
  reservationRooms,
  roomTypes,
  ratePlans,
  units,
  folios,
  paymentIntents = [],
  otherProperties,
  sisterRoomTypes = [],
}: {
  propertyId: string;
  currencyCode: string;
  locale: string;
  writable: boolean;
  reservations: Array<{
    id: string;
    confirmation_code: string;
    guest_name: string;
    status: string;
    check_in_iso: string;
    check_out_iso: string;
    quoted_total_minor: string;
  }>;
  reservationRooms: Array<{
    id: string;
    reservation_id: string;
    room_type_id: string;
    assigned_unit_id: string | null;
    check_in_iso: string;
    check_out_iso: string;
    adults: number;
  }>;
  roomTypes: Array<{ id: string; name: string }>;
  ratePlans: Array<{ id: string; code: string; name: string }>;
  units: Array<{
    id: string;
    unit_code: string;
    name: string;
    room_type_id: string;
  }>;
  folios: Array<{
    id: string;
    folio_number: string;
    reservation_id: string;
    balance_minor: string;
  }>;
  paymentIntents?: Array<{
    id: string;
    reservation_id: string;
    provider: string;
    amount_minor: string;
    status: string;
  }>;
  otherProperties: Array<{ id: string; name: string }>;
  sisterRoomTypes?: Array<{ id: string; property_id: string; name: string }>;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  // Modify reservation state
  const [modResId, setModResId] = useState(reservations[0]?.id ?? "");
  const [modCheckIn, setModCheckIn] = useState(
    reservations[0]?.check_in_iso ?? "2026-12-20",
  );
  const [modCheckOut, setModCheckOut] = useState(
    reservations[0]?.check_out_iso ?? "2026-12-22",
  );
  const [modRoomTypeId, setModRoomTypeId] = useState(roomTypes[0]?.id ?? "");
  const [modRatePlanId, setModRatePlanId] = useState("");
  const [modAdults, setModAdults] = useState("2");
  const [modReason, setModReason] = useState("Guest date/occupancy change");
  const [modMsg, setModMsg] = useState<Msg>(null);

  // Check-in Room Allocation Picker & Room Move state
  const [allocResId, setAllocResId] = useState(reservations[0]?.id ?? "");
  const [suggestions, setSuggestions] = useState<
    Array<{ id: string; unitCode: string; housekeepingStatus: string }>
  >([]);
  const [pickedUnitId, setPickedUnitId] = useState(units[0]?.id ?? "");
  const [moveTargetUnitId, setMoveTargetUnitId] = useState(units[0]?.id ?? "");
  const [moveUpgrade, setMoveUpgrade] = useState(false);
  const [moveReason, setMoveReason] = useState("Guest room preference");
  const [allocMsg, setAllocMsg] = useState<Msg>(null);

  // No-show / Reinstate / CRS Transfer
  const [statusResId, setStatusResId] = useState(reservations[0]?.id ?? "");
  const [crsTargetPropId, setCrsTargetPropId] = useState(
    otherProperties[0]?.id ?? "",
  );
  const [statusMsg, setStatusMsg] = useState<Msg>(null);

  // Folio inspector, charges, reversal, split, payment capture & refund
  const [folioId, setFolioId] = useState(folios[0]?.id ?? "");
  const [folioItems, setFolioItems] = useState<
    Array<{
      id: string;
      entry_type: string;
      description: string;
      amount_minor: string;
      tax_minor: string;
      payer_type: string;
    }>
  >([]);
  const [chargeType, setChargeType] = useState("extra_fee");
  const [chargeDesc, setChargeDesc] = useState("Airport transfer");
  const [chargeAmt, setChargeAmt] = useState("150000");
  const [revLineId, setRevLineId] = useState("");
  const [revReason, setRevReason] = useState("Billing correction");
  const [splitPayer, setSplitPayer] = useState("corporate");
  const [splitPayerName, setSplitPayerName] = useState("Corporate Sponsor");
  const [splitAmt, setSplitAmt] = useState("100000");
  const [payResId, setPayResId] = useState(reservations[0]?.id ?? "");
  const [payMethod, setPayMethod] = useState("pay_at_property");
  const [payAmt, setPayAmt] = useState("250000");
  const [refundIntentId, setRefundIntentId] = useState(
    paymentIntents[0]?.id ?? "",
  );
  const [refundAmt, setRefundAmt] = useState("50000");
  const [refundReason, setRefundReason] = useState(
    "Cancellation policy refund",
  );
  const [folioMsg, setFolioMsg] = useState<Msg>(null);

  const selectedModRoom = reservationRooms.find(
    (rr) => rr.reservation_id === (modResId || reservations[0]?.id),
  );
  const selectedAllocRoom = reservationRooms.find(
    (rr) => rr.reservation_id === (allocResId || reservations[0]?.id),
  );

  async function submitModify(e: FormEvent) {
    e.preventDefault();
    if (!selectedModRoom) {
      setModMsg({
        text: "No room line found for selected reservation.",
        err: true,
      });
      return;
    }
    setBusy(true);
    setModMsg(null);
    const { ok, json } = await postJson("/api/workspace/reservations-modify", {
      propertyId,
      reservationId: modResId || reservations[0]?.id,
      reservationRoomId: selectedModRoom.id,
      newRoomTypeId: modRoomTypeId || selectedModRoom.room_type_id,
      newRatePlanId: modRatePlanId || null,
      newCheckInDate: modCheckIn,
      newCheckOutDate: modCheckOut,
      adults: Number(modAdults) || 2,
      reason: modReason.trim(),
    });
    setModMsg({
      text: ok
        ? "Reservation modified with updated dates/room."
        : (json.error ?? "Unable to modify reservation."),
      err: !ok,
    });
    if (ok) router.refresh();
    setBusy(false);
  }

  async function loadRoomSuggestions() {
    if (!selectedAllocRoom) return;
    setBusy(true);
    setAllocMsg(null);
    const qs = new URLSearchParams({
      propertyId,
      roomTypeId: selectedAllocRoom.room_type_id,
      checkInDate: selectedAllocRoom.check_in_iso,
      checkOutDate: selectedAllocRoom.check_out_iso,
    });
    const res = await fetch(`/api/workspace/room-suggestions?${qs.toString()}`);
    const json = await res.json().catch(() => ({}));
    if (res.ok && Array.isArray(json.suggestions)) {
      setSuggestions(json.suggestions);
      if (json.suggestions[0]?.id) setPickedUnitId(json.suggestions[0].id);
      setAllocMsg({
        text: `Loaded ${json.suggestions.length} available room suggestion(s).`,
        err: false,
      });
    } else {
      setAllocMsg({
        text: json.error ?? "Unable to load room suggestions.",
        err: true,
      });
    }
    setBusy(false);
  }

  async function checkInWithUnit() {
    if (!selectedAllocRoom || !pickedUnitId) return;
    setBusy(true);
    setAllocMsg(null);
    const { ok, json } = await postJson(
      "/api/workspace/reservations-check-in",
      {
        propertyId,
        reservationId: allocResId || reservations[0]?.id,
        unitAssignments: [
          { reservationRoomId: selectedAllocRoom.id, unitId: pickedUnitId },
        ],
        allowDirtyOverride: true,
      },
    );
    setAllocMsg({
      text: ok
        ? "Guest checked in with assigned physical room."
        : (json.error ?? "Unable to check in with room assignment."),
      err: !ok,
    });
    if (ok) router.refresh();
    setBusy(false);
  }

  async function submitRoomMove(e: FormEvent) {
    e.preventDefault();
    if (!selectedAllocRoom || !moveTargetUnitId) return;
    setBusy(true);
    setAllocMsg(null);
    const { ok, json } = await postJson(
      "/api/workspace/reservations-room-move",
      {
        propertyId,
        reservationId: allocResId || reservations[0]?.id,
        reservationRoomId: selectedAllocRoom.id,
        targetUnitId: moveTargetUnitId,
        isUpgrade: moveUpgrade,
        reason: moveReason.trim(),
      },
    );
    setAllocMsg({
      text: ok
        ? "In-house guest moved to new room."
        : (json.error ?? "Unable to move room."),
      err: !ok,
    });
    if (ok) router.refresh();
    setBusy(false);
  }

  async function runStatusAction(action: "no-show" | "reinstate") {
    const rid = statusResId || reservations[0]?.id;
    if (!rid) return;
    setBusy(true);
    setStatusMsg(null);
    const endpoint =
      action === "no-show"
        ? "/api/workspace/reservations-no-show"
        : "/api/workspace/reservations-reinstate";
    const { ok, json } = await postJson(endpoint, {
      propertyId,
      reservationId: rid,
      reason:
        action === "no-show"
          ? "Guest did not arrive by cutoff"
          : "Reinstated by front desk",
    });
    setStatusMsg({
      text: ok
        ? `Reservation ${action} completed.`
        : (json.error ?? `Unable to run ${action}.`),
      err: !ok,
    });
    if (ok) router.refresh();
    setBusy(false);
  }

  async function submitCrsTransfer(e: FormEvent) {
    e.preventDefault();
    const rid = statusResId || reservations[0]?.id;
    const targetProp = crsTargetPropId || otherProperties[0]?.id;
    const targetRt = sisterRoomTypes.find(
      (rt) => rt.property_id === targetProp,
    );
    if (!rid || !targetProp || !targetRt) {
      setStatusMsg({
        text: "Target sister property must have at least one active room category.",
        err: true,
      });
      return;
    }
    setBusy(true);
    setStatusMsg(null);
    const { ok, json } = await postJson(
      "/api/workspace/reservations-crs-transfer",
      {
        propertyId,
        reservationId: rid,
        targetPropertyId: targetProp,
        targetRoomTypeId: targetRt.id,
        reason: "CRS portfolio guest transfer",
      },
    );
    setStatusMsg({
      text: ok
        ? "Reservation transferred across sister properties."
        : (json.error ?? "Unable to transfer reservation."),
      err: !ok,
    });
    if (ok) router.refresh();
    setBusy(false);
  }

  async function loadFolioLines() {
    const fid = folioId || folios[0]?.id;
    if (!fid) return;
    setBusy(true);
    setFolioMsg(null);
    const qs = new URLSearchParams({ propertyId, folioId: fid });
    const res = await fetch(`/api/workspace/folio-detail?${qs.toString()}`);
    const json = await res.json().catch(() => ({}));
    if (res.ok && Array.isArray(json.items)) {
      setFolioItems(json.items);
      if (json.items[0]?.id) setRevLineId(String(json.items[0].id));
      setFolioMsg({
        text: `Loaded ${json.items.length} folio ledger line(s).`,
        err: false,
      });
    } else {
      setFolioMsg({
        text: json.error ?? "Unable to load folio line items.",
        err: true,
      });
    }
    setBusy(false);
  }

  async function postCharge(e: FormEvent) {
    e.preventDefault();
    const fid = folioId || folios[0]?.id;
    if (!fid) return;
    setBusy(true);
    setFolioMsg(null);
    const direction =
      chargeType === "discount" ||
      chargeType === "payment" ||
      chargeType === "refund"
        ? "credit"
        : "debit";
    const { ok, json } = await postJson("/api/workspace/folio-line-items", {
      propertyId,
      folioId: fid,
      entryType: chargeType,
      direction,
      description: chargeDesc.trim(),
      amountMinor: chargeAmt,
      idempotencyKey: makeKey("folio-chg"),
    });
    setFolioMsg({
      text: ok
        ? "Folio charge posted."
        : (json.error ?? "Failed to post charge."),
      err: !ok,
    });
    if (ok) {
      await loadFolioLines();
      router.refresh();
    }
    setBusy(false);
  }

  async function reverseLine(e: FormEvent) {
    e.preventDefault();
    if (!revLineId.trim()) return;
    setBusy(true);
    setFolioMsg(null);
    const { ok, json } = await postJson("/api/workspace/folio-reverse", {
      propertyId,
      lineItemId: revLineId.trim(),
      reason: revReason.trim(),
      idempotencyKey: makeKey("folio-rev"),
    });
    setFolioMsg({
      text: ok
        ? "Reversal entry appended to folio ledger."
        : (json.error ?? "Failed to reverse line item."),
      err: !ok,
    });
    if (ok) {
      await loadFolioLines();
      router.refresh();
    }
    setBusy(false);
  }

  async function splitFolio(e: FormEvent) {
    e.preventDefault();
    const fid = folioId || folios[0]?.id;
    if (!fid) return;
    setBusy(true);
    setFolioMsg(null);
    const { ok, json } = await postJson("/api/workspace/folio-split", {
      propertyId,
      sourceFolioId: fid,
      payerType: splitPayer,
      payerName: splitPayerName.trim() || "Corporate Payer",
      amountMinor: splitAmt,
      description: `Split folio to ${splitPayer}`,
      idempotencyKey: makeKey("folio-split"),
    });
    setFolioMsg({
      text: ok
        ? `Folio split to ${splitPayer} payer.`
        : (json.error ?? "Failed to split folio."),
      err: !ok,
    });
    if (ok) router.refresh();
    setBusy(false);
  }

  async function captureManualPayment(e: FormEvent) {
    e.preventDefault();
    const rid = payResId || reservations[0]?.id;
    if (!rid) return;
    setBusy(true);
    setFolioMsg(null);
    const { ok, json } = await postJson("/api/workspace/payment-intents", {
      propertyId,
      reservationId: rid,
      provider: "manual_property",
      paymentMethodType: payMethod,
      intentType: "balance",
      amountMinor: payAmt,
      idempotencyKey: makeKey("pay-man"),
    });
    setFolioMsg({
      text: ok
        ? "Manual/sandbox payment intent recorded."
        : (json.error ?? "Failed to record payment."),
      err: !ok,
    });
    if (ok) router.refresh();
    setBusy(false);
  }

  async function submitRefund(e: FormEvent) {
    e.preventDefault();
    const pidIntent = refundIntentId || paymentIntents[0]?.id;
    if (!pidIntent) {
      setFolioMsg({
        text: "Select a recorded payment intent before submitting a refund.",
        err: true,
      });
      return;
    }
    setBusy(true);
    setFolioMsg(null);
    const { ok, json } = await postJson("/api/workspace/refunds", {
      propertyId,
      paymentIntentId: pidIntent,
      amountMinor: refundAmt,
      reason: refundReason.trim(),
      idempotencyKey: makeKey("refund"),
    });
    setFolioMsg({
      text: ok
        ? "Refund request processed and appended to folio."
        : (json.error ?? "Failed to process refund."),
      err: !ok,
    });
    if (ok) router.refresh();
    setBusy(false);
  }

  if (!writable || reservations.length === 0) return null;

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <div className="dashboard-grid">
        <section className="panel">
          <h2>Modify reservation, no-show, reinstate &amp; CRS transfer</h2>
          <form onSubmit={submitModify} className="form">
            <label>
              Reservation to modify
              <select
                value={modResId || reservations[0].id}
                onChange={(e) => setModResId(e.target.value)}
              >
                {reservations.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.confirmation_code} — {r.guest_name} ({r.status})
                  </option>
                ))}
              </select>
            </label>
            <div className="two">
              <label>
                New check-in
                <input
                  type="date"
                  value={modCheckIn}
                  onChange={(e) => setModCheckIn(e.target.value)}
                />
              </label>
              <label>
                New check-out
                <input
                  type="date"
                  value={modCheckOut}
                  onChange={(e) => setModCheckOut(e.target.value)}
                />
              </label>
            </div>
            <div className="two">
              <label>
                Room category
                <select
                  value={modRoomTypeId || roomTypes[0]?.id || ""}
                  onChange={(e) => setModRoomTypeId(e.target.value)}
                >
                  {roomTypes.map((rt) => (
                    <option key={rt.id} value={rt.id}>
                      {rt.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Rate plan (optional)
                <select
                  value={modRatePlanId}
                  onChange={(e) => setModRatePlanId(e.target.value)}
                >
                  <option value="">Keep current plan</option>
                  {ratePlans.map((rp) => (
                    <option key={rp.id} value={rp.id}>
                      {rp.code} — {rp.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="two">
              <label>
                Adults
                <input
                  type="number"
                  min={1}
                  max={20}
                  value={modAdults}
                  onChange={(e) => setModAdults(e.target.value)}
                />
              </label>
              <label>
                Modification reason
                <input
                  required
                  value={modReason}
                  onChange={(e) => setModReason(e.target.value)}
                />
              </label>
            </div>
            <button type="submit" disabled={busy}>
              Save reservation modification
            </button>
            {modMsg && (
              <p
                className={modMsg.err ? "error" : "success"}
                role={modMsg.err ? "alert" : "status"}
              >
                {modMsg.text}
              </p>
            )}
          </form>

          <hr />
          <h3>No-show, reinstate &amp; CRS cross-property transfer</h3>
          <div className="form">
            <label>
              Target reservation
              <select
                value={statusResId || reservations[0].id}
                onChange={(e) => setStatusResId(e.target.value)}
              >
                {reservations.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.confirmation_code} — {r.guest_name} ({r.status})
                  </option>
                ))}
              </select>
            </label>
            <div className="two">
              <button
                type="button"
                className="button outline"
                disabled={busy}
                onClick={() => runStatusAction("no-show")}
              >
                Mark no-show
              </button>
              <button
                type="button"
                className="button outline"
                disabled={busy}
                onClick={() => runStatusAction("reinstate")}
              >
                Reinstate cancelled / no-show
              </button>
            </div>
            {otherProperties.length > 0 && (
              <form onSubmit={submitCrsTransfer} className="form">
                <label>
                  CRS transfer to sister property
                  <select
                    value={crsTargetPropId || otherProperties[0].id}
                    onChange={(e) => setCrsTargetPropId(e.target.value)}
                  >
                    {otherProperties.map((op) => (
                      <option key={op.id} value={op.id}>
                        {op.name}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  type="submit"
                  className="button outline"
                  disabled={busy}
                >
                  Transfer via CRS
                </button>
              </form>
            )}
            {statusMsg && (
              <p
                className={statusMsg.err ? "error" : "success"}
                role={statusMsg.err ? "alert" : "status"}
              >
                {statusMsg.text}
              </p>
            )}
          </div>
        </section>

        <section className="panel">
          <h2>Room allocation picker &amp; in-house room move / upgrade</h2>
          <div className="form">
            <label>
              Reservation
              <select
                value={allocResId || reservations[0].id}
                onChange={(e) => setAllocResId(e.target.value)}
              >
                {reservations.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.confirmation_code} — {r.guest_name} ({r.status})
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              className="button outline"
              disabled={busy}
              onClick={loadRoomSuggestions}
            >
              Suggest clean / available rooms
            </button>
            <label>
              Assign physical room for check-in
              <select
                value={pickedUnitId}
                onChange={(e) => setPickedUnitId(e.target.value)}
              >
                {(suggestions.length
                  ? suggestions.map((s) => ({
                      id: s.id,
                      label: `${s.unitCode} (${s.housekeepingStatus})`,
                    }))
                  : units.map((u) => ({
                      id: u.id,
                      label: `${u.unit_code} — ${u.name}`,
                    }))
                ).map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              disabled={busy || !pickedUnitId}
              onClick={checkInWithUnit}
            >
              Check in with selected room
            </button>
          </div>

          <hr />
          <h3>Move or upgrade in-house room</h3>
          <form onSubmit={submitRoomMove} className="form">
            <label>
              Target physical room
              <select
                value={moveTargetUnitId || units[0]?.id || ""}
                onChange={(e) => setMoveTargetUnitId(e.target.value)}
              >
                {units.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.unit_code} — {u.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Move / upgrade reason
              <input
                required
                value={moveReason}
                onChange={(e) => setMoveReason(e.target.value)}
              />
            </label>
            <label style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <input
                type="checkbox"
                checked={moveUpgrade}
                onChange={(e) => setMoveUpgrade(e.target.checked)}
                style={{ width: "auto" }}
              />
              <span>Mark as complimentary / paid room upgrade</span>
            </label>
            <button
              type="submit"
              className="button outline"
              disabled={busy || !units.length}
            >
              Move / upgrade room
            </button>
            {allocMsg && (
              <p
                className={allocMsg.err ? "error" : "success"}
                role={allocMsg.err ? "alert" : "status"}
              >
                {allocMsg.text}
              </p>
            )}
          </form>
        </section>
      </div>

      {/* Itemized Folio Inspector, Charges, Reversals, Splits, Payments & Refunds */}
      <section className="panel">
        <h2>
          Itemized folio ledger, charges, reversals, splits, payments &amp;
          refunds
        </h2>
        {folioMsg && (
          <p
            className={folioMsg.err ? "error" : "success"}
            role={folioMsg.err ? "alert" : "status"}
          >
            {folioMsg.text}
          </p>
        )}
        <div className="dashboard-grid">
          <div className="form">
            <label>
              Active folio
              <select
                value={folioId || folios[0]?.id || ""}
                onChange={(e) => setFolioId(e.target.value)}
              >
                {folios.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.folio_number} (Bal:{" "}
                    {formatMinorCurrency(f.balance_minor, currencyCode, locale)}
                    )
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              className="button outline"
              disabled={busy || !folios.length}
              onClick={loadFolioLines}
            >
              Inspect itemized folio lines
            </button>
            {folioItems.length > 0 && (
              <div
                className="table-wrap"
                tabIndex={0}
                role="region"
                aria-label="Itemized folio ledger lines"
              >
                <table>
                  <thead>
                    <tr>
                      <th>ID</th>
                      <th>Type</th>
                      <th>Description</th>
                      <th>Amount</th>
                      <th>Payer</th>
                    </tr>
                  </thead>
                  <tbody>
                    {folioItems.map((it) => (
                      <tr key={it.id}>
                        <td>{it.id}</td>
                        <td>{it.entry_type}</td>
                        <td>{it.description}</td>
                        <td>
                          {formatMinorCurrency(
                            it.amount_minor,
                            currencyCode,
                            locale,
                          )}
                        </td>
                        <td>{it.payer_type}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <form onSubmit={postCharge} className="form">
              <div className="two">
                <label>
                  Charge type
                  <select
                    value={chargeType}
                    onChange={(e) => setChargeType(e.target.value)}
                  >
                    {[
                      "extra_fee",
                      "room_charge",
                      "fb_charge",
                      "activity_charge",
                      "early_checkin",
                      "late_checkout",
                      "discount",
                      "adjustment",
                    ].map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Amount (minor units)
                  <input
                    type="number"
                    required
                    value={chargeAmt}
                    onChange={(e) => setChargeAmt(e.target.value)}
                  />
                </label>
              </div>
              <label>
                Description
                <input
                  required
                  value={chargeDesc}
                  onChange={(e) => setChargeDesc(e.target.value)}
                />
              </label>
              <button type="submit" disabled={busy || !folios.length}>
                Post folio charge
              </button>
            </form>
            <form onSubmit={reverseLine} className="form">
              <div className="two">
                <label>
                  Line item ID to reverse
                  <input
                    required
                    value={revLineId}
                    onChange={(e) => setRevLineId(e.target.value)}
                    placeholder="Line ID"
                  />
                </label>
                <label>
                  Reversal reason
                  <input
                    required
                    value={revReason}
                    onChange={(e) => setRevReason(e.target.value)}
                  />
                </label>
              </div>
              <button type="submit" className="button outline" disabled={busy}>
                Append folio reversal
              </button>
            </form>
          </div>

          <div className="form">
            <form onSubmit={splitFolio} className="form">
              <h3>Split folio to corporate / secondary payer</h3>
              <div className="two">
                <label>
                  Target payer
                  <select
                    value={splitPayer}
                    onChange={(e) => setSplitPayer(e.target.value)}
                  >
                    <option value="corporate">corporate</option>
                    <option value="travel_agent">travel_agent</option>
                    <option value="group">group</option>
                    <option value="guest">guest</option>
                  </select>
                </label>
                <label>
                  Payer legal name
                  <input
                    required
                    value={splitPayerName}
                    onChange={(e) => setSplitPayerName(e.target.value)}
                  />
                </label>
              </div>
              <label>
                Split amount (minor)
                <input
                  type="number"
                  min={1}
                  value={splitAmt}
                  onChange={(e) => setSplitAmt(e.target.value)}
                />
              </label>
              <button
                type="submit"
                className="button outline"
                disabled={busy || !folios.length}
              >
                Split folio charge
              </button>
            </form>
            <hr />
            <form onSubmit={captureManualPayment} className="form">
              <h3>Record manual / sandbox payment</h3>
              <label>
                Reservation
                <select
                  value={payResId || reservations[0].id}
                  onChange={(e) => setPayResId(e.target.value)}
                >
                  {reservations.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.confirmation_code} — {r.guest_name}
                    </option>
                  ))}
                </select>
              </label>
              <div className="two">
                <label>
                  Payment method
                  <select
                    value={payMethod}
                    onChange={(e) => setPayMethod(e.target.value)}
                  >
                    {[
                      "pay_at_property",
                      "cash",
                      "bank_transfer",
                      "card",
                      "upi",
                    ].map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Amount (minor)
                  <input
                    type="number"
                    min={1}
                    value={payAmt}
                    onChange={(e) => setPayAmt(e.target.value)}
                  />
                </label>
              </div>
              <button type="submit" disabled={busy}>
                Record payment intent
              </button>
            </form>
            <hr />
            <form onSubmit={submitRefund} className="form">
              <h3>Process refund</h3>
              <div className="two">
                <label>
                  Payment intent
                  <select
                    value={refundIntentId || paymentIntents[0]?.id || ""}
                    onChange={(e) => setRefundIntentId(e.target.value)}
                  >
                    {paymentIntents.length === 0 ? (
                      <option value="">No payment intents yet</option>
                    ) : (
                      paymentIntents.map((pi) => (
                        <option key={pi.id} value={pi.id}>
                          {pi.provider} —{" "}
                          {formatMinorCurrency(
                            pi.amount_minor,
                            currencyCode,
                            locale,
                          )}{" "}
                          ({pi.status})
                        </option>
                      ))
                    )}
                  </select>
                </label>
                <label>
                  Refund amount (minor)
                  <input
                    type="number"
                    min={1}
                    value={refundAmt}
                    onChange={(e) => setRefundAmt(e.target.value)}
                  />
                </label>
              </div>
              <label>
                Refund reason
                <input
                  required
                  value={refundReason}
                  onChange={(e) => setRefundReason(e.target.value)}
                />
              </label>
              <button
                type="submit"
                className="button outline"
                disabled={busy || paymentIntents.length === 0}
              >
                Submit refund
              </button>
            </form>
          </div>
        </div>
      </section>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 2. Front Desk Extended Operations (/app/front-desk)                        */
/* -------------------------------------------------------------------------- */

export function S7FrontDeskTools({
  propertyId,
  writable,
  openShifts,
  groups,
  guests,
  roomTypes,
}: {
  propertyId: string;
  writable: boolean;
  openShifts: Array<{
    id: string;
    shift_label: string;
    opening_cash_minor: string;
  }>;
  groups: Array<{ id: string; group_code: string; name: string }>;
  guests: Array<{ id: string; full_name: string }>;
  roomTypes: Array<{ id: string; name: string }>;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);

  const [shiftId, setShiftId] = useState(openShifts[0]?.id ?? "");
  const [closingCash, setClosingCash] = useState("100000");
  const [handoverNotes, setHandoverNotes] = useState("Cash drawer balanced");

  const [incTitle, setIncTitle] = useState("");
  const [incSeverity, setIncSeverity] = useState("medium");
  const [incDetails, setIncDetails] = useState("");

  const [lfItem, setLfItem] = useState("");
  const [lfLocation, setLfLocation] = useState("Lobby Lounge");

  const [wlGuestId, setWlGuestId] = useState(guests[0]?.id ?? "");
  const [wlRoomId, setWlRoomId] = useState(roomTypes[0]?.id ?? "");
  const [wlCheckIn, setWlCheckIn] = useState("2026-12-25");
  const [wlCheckOut, setWlCheckOut] = useState("2026-12-27");

  const [bulkGroupId, setBulkGroupId] = useState(groups[0]?.id ?? "");

  if (!writable) return null;

  async function runAction(
    endpoint: string,
    payload: Record<string, unknown>,
    successMsg: string,
  ) {
    setBusy(true);
    setMsg(null);
    const { ok, json } = await postJson(endpoint, { propertyId, ...payload });
    setMsg({
      text: ok ? successMsg : (json.error ?? "Front desk action failed."),
      err: !ok,
    });
    if (ok) router.refresh();
    setBusy(false);
  }

  return (
    <div className="dashboard-grid">
      <section className="panel">
        <h2>Shift handover, incidents &amp; lost-and-found</h2>
        {msg && (
          <p
            className={msg.err ? "error" : "success"}
            role={msg.err ? "alert" : "status"}
          >
            {msg.text}
          </p>
        )}
        {openShifts.length > 0 && (
          <form
            className="form"
            onSubmit={(e) => {
              e.preventDefault();
              void runAction(
                "/api/workspace/front-desk-shift-close",
                {
                  shiftId: shiftId || openShifts[0].id,
                  expectedCashMinor: closingCash,
                  actualCashMinor: closingCash,
                  handoverNotes,
                },
                "Front-desk shift closed with cash handover.",
              );
            }}
          >
            <h3>Close active shift</h3>
            <div className="two">
              <label>
                Open shift
                <select
                  value={shiftId || openShifts[0].id}
                  onChange={(e) => setShiftId(e.target.value)}
                >
                  {openShifts.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.shift_label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Closing cash (minor)
                <input
                  type="number"
                  min={0}
                  value={closingCash}
                  onChange={(e) => setClosingCash(e.target.value)}
                />
              </label>
            </div>
            <label>
              Handover notes
              <input
                value={handoverNotes}
                onChange={(e) => setHandoverNotes(e.target.value)}
              />
            </label>
            <button type="submit" disabled={busy}>
              Close front-desk shift
            </button>
          </form>
        )}
        <hr />
        <form
          className="form"
          onSubmit={(e) => {
            e.preventDefault();
            void runAction(
              "/api/workspace/front-desk-incidents",
              {
                category: incTitle.trim() || "service",
                severity: incSeverity,
                summary: incDetails.trim() || incTitle.trim(),
              },
              "Front-desk incident logged.",
            );
            setIncTitle("");
            setIncDetails("");
          }}
        >
          <h3>Log front-desk incident</h3>
          <div className="two">
            <label>
              Incident title
              <input
                required
                value={incTitle}
                onChange={(e) => setIncTitle(e.target.value)}
                placeholder="Keycard encoder jam"
              />
            </label>
            <label>
              Severity
              <select
                value={incSeverity}
                onChange={(e) => setIncSeverity(e.target.value)}
              >
                <option value="low">low</option>
                <option value="medium">medium</option>
                <option value="high">high</option>
                <option value="critical">critical</option>
              </select>
            </label>
          </div>
          <label>
            Details
            <input
              value={incDetails}
              onChange={(e) => setIncDetails(e.target.value)}
            />
          </label>
          <button type="submit" className="button outline" disabled={busy}>
            Record incident
          </button>
        </form>
        <hr />
        <form
          className="form"
          onSubmit={(e) => {
            e.preventDefault();
            void runAction(
              "/api/workspace/lost-and-found",
              {
                itemDescription: lfItem.trim(),
                foundLocation: lfLocation.trim(),
              },
              "Lost & found item logged.",
            );
            setLfItem("");
          }}
        >
          <h3>Lost &amp; found register</h3>
          <div className="two">
            <label>
              Item description
              <input
                required
                value={lfItem}
                onChange={(e) => setLfItem(e.target.value)}
                placeholder="Black leather wallet"
              />
            </label>
            <label>
              Found location
              <input
                required
                value={lfLocation}
                onChange={(e) => setLfLocation(e.target.value)}
              />
            </label>
          </div>
          <button type="submit" className="button outline" disabled={busy}>
            Log lost &amp; found item
          </button>
        </form>
      </section>

      <section className="panel">
        <h2>Waitlist &amp; group bulk check-in / check-out</h2>
        {guests.length > 0 && roomTypes.length > 0 && (
          <form
            className="form"
            onSubmit={(e) => {
              e.preventDefault();
              void runAction(
                "/api/workspace/waitlist",
                {
                  guestId: wlGuestId || guests[0].id,
                  roomTypeId: wlRoomId || roomTypes[0].id,
                  checkInDate: wlCheckIn,
                  checkOutDate: wlCheckOut,
                },
                "Guest added to priority waitlist.",
              );
            }}
          >
            <h3>Add guest to waitlist</h3>
            <div className="two">
              <label>
                Guest
                <select
                  value={wlGuestId || guests[0].id}
                  onChange={(e) => setWlGuestId(e.target.value)}
                >
                  {guests.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.full_name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Requested category
                <select
                  value={wlRoomId || roomTypes[0].id}
                  onChange={(e) => setWlRoomId(e.target.value)}
                >
                  {roomTypes.map((rt) => (
                    <option key={rt.id} value={rt.id}>
                      {rt.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="two">
              <label>
                Desired check-in
                <input
                  type="date"
                  value={wlCheckIn}
                  onChange={(e) => setWlCheckIn(e.target.value)}
                />
              </label>
              <label>
                Desired check-out
                <input
                  type="date"
                  value={wlCheckOut}
                  onChange={(e) => setWlCheckOut(e.target.value)}
                />
              </label>
            </div>
            <button type="submit" disabled={busy}>
              Add to waitlist
            </button>
          </form>
        )}
        {groups.length > 0 && (
          <>
            <hr />
            <h3>Group bulk check-in / check-out</h3>
            <div className="form">
              <label>
                Group block
                <select
                  value={bulkGroupId || groups[0].id}
                  onChange={(e) => setBulkGroupId(e.target.value)}
                >
                  {groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.group_code} — {g.name}
                    </option>
                  ))}
                </select>
              </label>
              <div className="two">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void runAction(
                      "/api/workspace/group-bookings-bulk",
                      {
                        groupBookingId: bulkGroupId || groups[0].id,
                        action: "check_in",
                      },
                      "Group bulk check-in executed.",
                    )
                  }
                >
                  Bulk check-in group
                </button>
                <button
                  type="button"
                  className="button outline"
                  disabled={busy}
                  onClick={() =>
                    void runAction(
                      "/api/workspace/group-bookings-bulk",
                      {
                        groupBookingId: bulkGroupId || groups[0].id,
                        action: "check_out",
                      },
                      "Group bulk check-out executed.",
                    )
                  }
                >
                  Bulk check-out group
                </button>
              </div>
            </div>
          </>
        )}
      </section>

      <FormIIIReadinessPanel
        propertyId={propertyId}
        guests={guests}
        writable={writable}
      />
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 3. POS Room-Charge Folio Posting, Reversals, Tables & Meal Plans (/app/pos)*/
/* -------------------------------------------------------------------------- */

export function S7PosDiningTools({
  propertyId,
  writable,
  outlets,
  orders,
  folios,
  reservations,
}: {
  propertyId: string;
  writable: boolean;
  outlets: Array<{ id: string; code: string; name: string }>;
  orders: Array<{
    id: string;
    order_number: string;
    status: string;
    total_minor: string;
    folio_posted_line_id?: string | null;
  }>;
  folios: Array<{ id: string; folio_number: string }>;
  reservations: Array<{
    id: string;
    confirmation_code: string;
    guest_name: string;
    check_in_iso?: string;
    check_out_iso?: string;
  }>;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);

  const [orderId, setOrderId] = useState(orders[0]?.id ?? "");
  const [folioId, setFolioId] = useState(folios[0]?.id ?? "");
  const [revReason, setRevReason] = useState("Guest disputed F&B item");

  const [tblOutletId, setTblOutletId] = useState(outlets[0]?.id ?? "");
  const [tblCode, setTblCode] = useState("T-01");
  const [tblSeats, setTblSeats] = useState("4");

  const [mpResId, setMpResId] = useState(reservations[0]?.id ?? "");
  const [mpPlan, setMpPlan] = useState("CP");
  const [mpCredits, setMpCredits] = useState("2");

  if (!writable) return null;

  async function runPos(
    endpoint: string,
    payload: Record<string, unknown>,
    successMsg: string,
  ) {
    setBusy(true);
    setMsg(null);
    const { ok, json } = await postJson(endpoint, { propertyId, ...payload });
    setMsg({
      text: ok ? successMsg : (json.error ?? "POS action failed."),
      err: !ok,
    });
    if (ok) router.refresh();
    setBusy(false);
  }

  return (
    <div className="dashboard-grid">
      <section className="panel">
        <h2>Post POS orders to room folio &amp; reverse charges</h2>
        {msg && (
          <p
            className={msg.err ? "error" : "success"}
            role={msg.err ? "alert" : "status"}
          >
            {msg.text}
          </p>
        )}
        {orders.length > 0 && folios.length > 0 ? (
          <div className="form">
            <div className="two">
              <label>
                POS order
                <select
                  value={orderId || orders[0].id}
                  onChange={(e) => setOrderId(e.target.value)}
                >
                  {orders.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.order_number} ({o.status})
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Destination room folio
                <select
                  value={folioId || folios[0].id}
                  onChange={(e) => setFolioId(e.target.value)}
                >
                  {folios.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.folio_number}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void runPos(
                  "/api/workspace/pos-folio-post",
                  {
                    orderId: orderId || orders[0].id,
                    folioId: folioId || folios[0].id,
                    idempotencyKey: makeKey("pos-post"),
                  },
                  "POS order posted to guest room folio.",
                )
              }
            >
              Post POS order to room folio
            </button>
            <label>
              Reversal reason
              <input
                value={revReason}
                onChange={(e) => setRevReason(e.target.value)}
              />
            </label>
            <button
              type="button"
              className="button outline"
              disabled={busy}
              onClick={() =>
                void runPos(
                  "/api/workspace/pos-folio-reverse",
                  {
                    orderId: orderId || orders[0].id,
                    reason: revReason.trim(),
                    idempotencyKey: makeKey("pos-rev"),
                  },
                  "POS room folio charge reversed.",
                )
              }
            >
              Reverse POS room charge
            </button>
          </div>
        ) : (
          <p className="small muted">
            Create a POS order and open a guest reservation folio to post or
            reverse room charges.
          </p>
        )}
      </section>

      <section className="panel">
        <h2>Dining tables &amp; meal-plan entitlements</h2>
        {outlets.length > 0 && (
          <form
            className="form"
            onSubmit={(e) => {
              e.preventDefault();
              void runPos(
                "/api/workspace/pos-tables",
                {
                  outletId: tblOutletId || outlets[0].id,
                  tableCode: tblCode.trim(),
                  seatCapacity: Number(tblSeats) || 4,
                },
                `Dining table ${tblCode} saved.`,
              );
            }}
          >
            <div className="two">
              <label>
                POS outlet
                <select
                  value={tblOutletId || outlets[0].id}
                  onChange={(e) => setTblOutletId(e.target.value)}
                >
                  {outlets.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name} ({o.code})
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Table code
                <input
                  required
                  value={tblCode}
                  onChange={(e) => setTblCode(e.target.value)}
                />
              </label>
            </div>
            <label>
              Seating capacity
              <input
                type="number"
                min={1}
                max={40}
                value={tblSeats}
                onChange={(e) => setTblSeats(e.target.value)}
              />
            </label>
            <button type="submit" className="button outline" disabled={busy}>
              Save dining table
            </button>
          </form>
        )}
        {reservations.length > 0 && (
          <>
            <hr />
            <form
              className="form"
              onSubmit={(e) => {
                e.preventDefault();
                const chosen =
                  reservations.find(
                    (r) => r.id === (mpResId || reservations[0].id),
                  ) ?? reservations[0];
                const includedMeals =
                  mpPlan === "CP" || mpPlan === "EP"
                    ? ["breakfast"]
                    : mpPlan === "MAP"
                      ? ["breakfast", "dinner"]
                      : ["breakfast", "lunch", "dinner"];
                const today = new Date().toISOString().slice(0, 10);
                void runPos(
                  "/api/workspace/meal-plan-entitlements",
                  {
                    reservationId: chosen.id,
                    planCode: mpPlan,
                    includedMeals,
                    totalAllowance: Number(mpCredits) || 1,
                    validFrom: chosen.check_in_iso || today,
                    validTo: chosen.check_out_iso || today,
                  },
                  "Meal-plan entitlement saved for stay.",
                );
              }}
            >
              <label>
                Reservation
                <select
                  value={mpResId || reservations[0].id}
                  onChange={(e) => setMpResId(e.target.value)}
                >
                  {reservations.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.confirmation_code} — {r.guest_name}
                    </option>
                  ))}
                </select>
              </label>
              <div className="two">
                <label>
                  Meal plan
                  <select
                    value={mpPlan}
                    onChange={(e) => setMpPlan(e.target.value)}
                  >
                    <option value="CP">CP — Bed &amp; Breakfast</option>
                    <option value="MAP">MAP — Half Board</option>
                    <option value="AP">AP — Full Board</option>
                    <option value="AI">AI — All Inclusive</option>
                    <option value="BUFFET_PASS">Buffet Pass</option>
                  </select>
                </label>
                <label>
                  Included meal credits
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={mpCredits}
                    onChange={(e) => setMpCredits(e.target.value)}
                  />
                </label>
              </div>
              <button type="submit" className="button outline" disabled={busy}>
                Save meal-plan entitlement
              </button>
            </form>
          </>
        )}
      </section>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 4. Printable GST Invoices, AR/AP, Expenses, Commissions, Links (/accounting)*/
/* -------------------------------------------------------------------------- */

type InvoiceDetail = {
  invoice: {
    id: string;
    invoice_number: string;
    document_type: string;
    supply_type: string;
    issue_date_iso: string;
    supplier_gstin: string | null;
    buyer_name: string;
    buyer_gstin: string | null;
    currency_code: string;
    taxable_subtotal_minor: string;
    cgst_minor: string;
    sgst_minor: string;
    igst_minor: string;
    total_tax_minor: string;
    grand_total_minor: string;
  };
  lines: Array<{
    id: string;
    description: string;
    hsn_sac_code: string | null;
    quantity: number;
    taxable_minor: string;
    cgst_minor: string;
    sgst_minor: string;
    igst_minor: string;
    line_total_minor: string;
  }>;
  property: {
    name: string;
    address: string;
    email: string;
    phone: string;
  };
};

export function S7AccountingGstTools({
  propertyId,
  currencyCode,
  locale,
  role,
  writable,
  taxInvoices,
  corporateAccounts,
  reservations,
  folios = [],
  paymentIntents = [],
  cityLedger,
  vendorExpenses,
  commissions,
  paymentLinks,
  disputes,
  saasInvoices,
}: {
  propertyId: string;
  currencyCode: string;
  locale: string;
  role: string;
  writable: boolean;
  taxInvoices: Array<{
    id: string;
    invoice_number: string;
    buyer_name: string;
    grand_total_minor: string;
  }>;
  corporateAccounts: Array<{
    id: string;
    account_code: string;
    legal_name: string;
  }>;
  reservations: Array<{ id: string; confirmation_code: string }>;
  folios?: Array<{ id: string; folio_number: string; reservation_id: string }>;
  paymentIntents?: Array<{
    id: string;
    reservation_id: string;
    provider: string;
    amount_minor: string;
    status: string;
  }>;
  cityLedger: Array<{
    id: string;
    reference_number: string;
    balance_minor: string;
  }>;
  vendorExpenses: Array<{
    id: string;
    vendor_name: string;
    amount_minor: string;
    status: string;
  }>;
  commissions: Array<{
    id: string;
    agent_name: string;
    commission_minor: string;
    status: string;
  }>;
  paymentLinks: Array<{
    id: string;
    link_code: string;
    amount_minor: string;
    status: string;
  }>;
  disputes: Array<{
    id: string;
    dispute_ref: string;
    amount_minor: string;
    status: string;
  }>;
  saasInvoices: Array<{ id: string; invoice_number: string; status: string }>;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);

  // Printable GST Invoice viewer
  const [selectedInvId, setSelectedInvId] = useState(taxInvoices[0]?.id ?? "");
  const [invDetail, setInvDetail] = useState<InvoiceDetail | null>(null);

  // City ledger payment
  const [clEntryId, setClEntryId] = useState(cityLedger[0]?.id ?? "");
  const [clPayAmt, setClPayAmt] = useState("100000");

  // Vendor expenses
  const [venName, setVenName] = useState("");
  const [venCategory, setVenCategory] = useState("housekeeping_supplies");
  const [venAmt, setVenAmt] = useState("50000");
  const [venDue, setVenDue] = useState("2027-01-15");
  const [payExpId, setPayExpId] = useState(vendorExpenses[0]?.id ?? "");

  // Agent commissions
  const [agName, setAgName] = useState("");
  const [agResId, setAgResId] = useState(reservations[0]?.id ?? "");
  const [agGross, setAgGross] = useState("500000");
  const [agRateBps, setAgRateBps] = useState("1500");
  const [recCommId, setRecCommId] = useState(commissions[0]?.id ?? "");

  // Cash/Bank ledger
  const [cbAccount, setCbAccount] = useState("bank_account");
  const [cbDir, setCbDir] = useState("inflow");
  const [cbAmt, setCbAmt] = useState("100000");
  const [cbDesc, setCbDesc] = useState("Bank deposit settlement");

  // Payment links & disputes
  const [plFolioId, setPlFolioId] = useState(folios[0]?.id ?? "");
  const [plAmt, setPlAmt] = useState("150000");
  const [plActionId, setPlActionId] = useState(paymentLinks[0]?.id ?? "");
  const [dispIntentId, setDispIntentId] = useState(paymentIntents[0]?.id ?? "");
  const [dispRef, setDispRef] = useState("CB-2026-01");
  const [dispAmt, setDispAmt] = useState("50000");
  const [dispUpdateId, setDispUpdateId] = useState(disputes[0]?.id ?? "");

  // Owner-only SaaS billing preview
  const [saasAmt, setSaasAmt] = useState("499900");
  const [saasInvId, setSaasInvId] = useState(saasInvoices[0]?.id ?? "");

  async function loadPrintableInvoice() {
    const id = selectedInvId || taxInvoices[0]?.id;
    if (!id) return;
    setBusy(true);
    setMsg(null);
    const qs = new URLSearchParams({ propertyId, invoiceId: id });
    const res = await fetch(
      `/api/workspace/tax-invoice-detail?${qs.toString()}`,
    );
    const json = await res.json().catch(() => ({}));
    if (res.ok && json.invoice) {
      setInvDetail(json as InvoiceDetail);
    } else {
      setMsg({
        text: json.error ?? "Unable to load tax invoice details.",
        err: true,
      });
    }
    setBusy(false);
  }

  async function runAcc(
    endpoint: string,
    payload: Record<string, unknown>,
    successMsg: string,
  ) {
    setBusy(true);
    setMsg(null);
    const { ok, json } = await postJson(endpoint, { propertyId, ...payload });
    setMsg({
      text: ok ? successMsg : (json.error ?? "Accounting action failed."),
      err: !ok,
    });
    if (ok) router.refresh();
    setBusy(false);
  }

  return (
    <div style={{ display: "grid", gap: 16 }}>
      {/* Printable GST Tax Invoice Panel */}
      <section className="panel">
        <h2>Printable GST &amp; Tax Invoice viewer</h2>
        {msg && (
          <p
            className={msg.err ? "error" : "success"}
            role={msg.err ? "alert" : "status"}
          >
            {msg.text}
          </p>
        )}
        {taxInvoices.length > 0 ? (
          <div
            style={{
              display: "flex",
              gap: 10,
              flexWrap: "wrap",
              alignItems: "flex-end",
            }}
          >
            <label style={{ flex: "1 1 260px" }}>
              Select tax invoice to preview / print
              <select
                value={selectedInvId || taxInvoices[0].id}
                onChange={(e) => setSelectedInvId(e.target.value)}
              >
                {taxInvoices.map((inv) => (
                  <option key={inv.id} value={inv.id}>
                    {inv.invoice_number} — {inv.buyer_name} (
                    {formatMinorCurrency(
                      inv.grand_total_minor,
                      currencyCode,
                      locale,
                    )}
                    )
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              disabled={busy}
              onClick={loadPrintableInvoice}
            >
              Open printable GST invoice
            </button>
          </div>
        ) : (
          <p className="small muted">
            Issue a tax invoice above to open and print its formatted GST
            invoice sheet.
          </p>
        )}

        {invDetail && (
          <div
            className="record"
            style={{ marginTop: 14, padding: 18, background: "#fff" }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                flexWrap: "wrap",
                gap: 10,
              }}
            >
              <div>
                <h3 style={{ margin: 0 }}>{invDetail.property.name}</h3>
                <p className="small muted" style={{ margin: "2px 0" }}>
                  {invDetail.property.address} · {invDetail.property.email}
                </p>
                <p className="small" style={{ margin: 0 }}>
                  Supplier GSTIN / Tax ID:{" "}
                  <strong>
                    {invDetail.invoice.supplier_gstin || "Unregistered"}
                  </strong>
                </p>
              </div>
              <div style={{ textAlign: "right" }}>
                <strong>TAX INVOICE #{invDetail.invoice.invoice_number}</strong>
                <p className="small muted" style={{ margin: "2px 0" }}>
                  Date: {invDetail.invoice.issue_date_iso} · Supply:{" "}
                  {invDetail.invoice.supply_type}
                </p>
                <p className="small" style={{ margin: 0 }}>
                  Buyer: <strong>{invDetail.invoice.buyer_name}</strong>
                  {invDetail.invoice.buyer_gstin
                    ? ` (GSTIN: ${invDetail.invoice.buyer_gstin})`
                    : ""}
                </p>
              </div>
            </div>
            <div
              className="table-wrap"
              tabIndex={0}
              role="region"
              aria-label="Printable GST invoice line items"
              style={{ marginTop: 12 }}
            >
              <table>
                <thead>
                  <tr>
                    <th>Description</th>
                    <th>SAC/HSN</th>
                    <th>Qty</th>
                    <th>Taxable</th>
                    <th>CGST</th>
                    <th>SGST</th>
                    <th>IGST</th>
                    <th>Line Total</th>
                  </tr>
                </thead>
                <tbody>
                  {invDetail.lines.map((ln) => (
                    <tr key={ln.id}>
                      <td>{ln.description}</td>
                      <td>{ln.hsn_sac_code || "996311"}</td>
                      <td>{ln.quantity}</td>
                      <td>
                        {formatMinorCurrency(
                          ln.taxable_minor,
                          invDetail.invoice.currency_code,
                          locale,
                        )}
                      </td>
                      <td>
                        {formatMinorCurrency(
                          ln.cgst_minor,
                          invDetail.invoice.currency_code,
                          locale,
                        )}
                      </td>
                      <td>
                        {formatMinorCurrency(
                          ln.sgst_minor,
                          invDetail.invoice.currency_code,
                          locale,
                        )}
                      </td>
                      <td>
                        {formatMinorCurrency(
                          ln.igst_minor,
                          invDetail.invoice.currency_code,
                          locale,
                        )}
                      </td>
                      <td>
                        {formatMinorCurrency(
                          ln.line_total_minor,
                          invDetail.invoice.currency_code,
                          locale,
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p style={{ textAlign: "right", marginTop: 10 }}>
              Taxable:{" "}
              <strong>
                {formatMinorCurrency(
                  invDetail.invoice.taxable_subtotal_minor,
                  invDetail.invoice.currency_code,
                  locale,
                )}
              </strong>{" "}
              · CGST:{" "}
              {formatMinorCurrency(
                invDetail.invoice.cgst_minor,
                invDetail.invoice.currency_code,
                locale,
              )}{" "}
              · SGST:{" "}
              {formatMinorCurrency(
                invDetail.invoice.sgst_minor,
                invDetail.invoice.currency_code,
                locale,
              )}{" "}
              · IGST:{" "}
              {formatMinorCurrency(
                invDetail.invoice.igst_minor,
                invDetail.invoice.currency_code,
                locale,
              )}{" "}
              · Grand Total:{" "}
              <strong>
                {formatMinorCurrency(
                  invDetail.invoice.grand_total_minor,
                  invDetail.invoice.currency_code,
                  locale,
                )}
              </strong>
            </p>
            <button
              type="button"
              className="button"
              onClick={() => window.print()}
            >
              Print GST invoice
            </button>
          </div>
        )}
      </section>

      {writable && (
        <div className="dashboard-grid">
          <section className="panel">
            <h2>City ledger, vendor AP &amp; agent commissions</h2>
            {cityLedger.length > 0 && (
              <form
                className="form"
                onSubmit={(e) => {
                  e.preventDefault();
                  void runAcc(
                    "/api/workspace/city-ledger-payment",
                    {
                      entryId: clEntryId || cityLedger[0].id,
                      amountMinor: clPayAmt,
                      accountBucket: "bank_account",
                      reference: makeKey("cl-ref"),
                      idempotencyKey: makeKey("cl-pay"),
                    },
                    "City-ledger payment recorded.",
                  );
                }}
              >
                <h3>Settle corporate city-ledger entry</h3>
                <div className="two">
                  <label>
                    City-ledger invoice
                    <select
                      value={clEntryId || cityLedger[0].id}
                      onChange={(e) => setClEntryId(e.target.value)}
                    >
                      {cityLedger.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.reference_number}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Payment amount (minor)
                    <input
                      type="number"
                      min={1}
                      value={clPayAmt}
                      onChange={(e) => setClPayAmt(e.target.value)}
                    />
                  </label>
                </div>
                <button
                  type="submit"
                  className="button outline"
                  disabled={busy}
                >
                  Record city-ledger settlement
                </button>
              </form>
            )}
            <hr />
            <form
              className="form"
              onSubmit={(e) => {
                e.preventDefault();
                void runAcc(
                  "/api/workspace/vendor-expenses",
                  {
                    vendorName: venName.trim(),
                    billNumber: makeKey("BILL").toUpperCase(),
                    expenseCategory: venCategory,
                    billDate: venDue,
                    dueDate: venDue,
                    subtotalMinor: venAmt,
                    taxMinor: "0",
                  },
                  "Vendor expense recorded.",
                );
                setVenName("");
              }}
            >
              <h3>Vendor expenses (AP)</h3>
              <div className="two">
                <label>
                  Vendor name
                  <input
                    required
                    value={venName}
                    onChange={(e) => setVenName(e.target.value)}
                    placeholder="Fresh Linens Co."
                  />
                </label>
                <label>
                  Category
                  <select
                    value={venCategory}
                    onChange={(e) => setVenCategory(e.target.value)}
                  >
                    {[
                      "housekeeping_supplies",
                      "maintenance",
                      "utilities",
                      "fb_procurement",
                      "marketing",
                      "staff",
                      "software",
                      "commission",
                      "other",
                    ].map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="two">
                <label>
                  Amount (minor)
                  <input
                    type="number"
                    min={1}
                    value={venAmt}
                    onChange={(e) => setVenAmt(e.target.value)}
                  />
                </label>
                <label>
                  Due date
                  <input
                    type="date"
                    value={venDue}
                    onChange={(e) => setVenDue(e.target.value)}
                  />
                </label>
              </div>
              <button type="submit" disabled={busy}>
                Record vendor expense
              </button>
            </form>
            {vendorExpenses.length > 0 && (
              <div className="two" style={{ marginTop: 10 }}>
                <select
                  aria-label="Vendor expense to pay"
                  value={payExpId || vendorExpenses[0].id}
                  onChange={(e) => setPayExpId(e.target.value)}
                >
                  {vendorExpenses.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.vendor_name} ({v.status})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="button outline"
                  disabled={busy}
                  onClick={() => {
                    const exp =
                      vendorExpenses.find(
                        (v) => v.id === (payExpId || vendorExpenses[0].id),
                      ) ?? vendorExpenses[0];
                    void runAcc(
                      "/api/workspace/vendor-expenses-pay",
                      {
                        expenseId: exp.id,
                        amountMinor: exp.amount_minor,
                        accountBucket: "bank_account",
                        idempotencyKey: makeKey("ap-pay"),
                      },
                      "Vendor expense marked paid.",
                    );
                  }}
                >
                  Pay vendor expense
                </button>
              </div>
            )}
            <hr />
            <form
              className="form"
              onSubmit={(e) => {
                e.preventDefault();
                const rid = agResId || reservations[0]?.id;
                if (!rid) {
                  setMsg({
                    text: "Select a reservation to accrue agent commission.",
                    err: true,
                  });
                  return;
                }
                void runAcc(
                  "/api/workspace/agent-commissions",
                  {
                    channelOrAgentName: agName.trim(),
                    reservationId: rid,
                    grossBookingMinor: agGross,
                    commissionRateBps: Number(agRateBps) || 1500,
                  },
                  "Agent commission recorded.",
                );
                setAgName("");
              }}
            >
              <h3>Agent / OTA commissions</h3>
              <div className="two">
                <label>
                  Agent / OTA name
                  <input
                    required
                    value={agName}
                    onChange={(e) => setAgName(e.target.value)}
                    placeholder="Booking.com"
                  />
                </label>
                <label>
                  Commission bps (1500=15%)
                  <input
                    type="number"
                    min={0}
                    max={10000}
                    value={agRateBps}
                    onChange={(e) => setAgRateBps(e.target.value)}
                  />
                </label>
              </div>
              <div className="two">
                <label>
                  Gross booking (minor)
                  <input
                    type="number"
                    min={1}
                    value={agGross}
                    onChange={(e) => setAgGross(e.target.value)}
                  />
                </label>
                <label>
                  Commission reservation
                  <select
                    value={agResId || reservations[0]?.id || ""}
                    onChange={(e) => setAgResId(e.target.value)}
                  >
                    {reservations.length === 0 ? (
                      <option value="">No reservations yet</option>
                    ) : (
                      reservations.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.confirmation_code}
                        </option>
                      ))
                    )}
                  </select>
                </label>
              </div>
              <button
                type="submit"
                className="button outline"
                disabled={busy || reservations.length === 0}
              >
                Record commission
              </button>
            </form>
            {commissions.length > 0 && (
              <div className="two" style={{ marginTop: 10 }}>
                <select
                  aria-label="Commission to reconcile"
                  value={recCommId || commissions[0].id}
                  onChange={(e) => setRecCommId(e.target.value)}
                >
                  {commissions.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.agent_name} ({c.status})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="button outline"
                  disabled={busy}
                  onClick={() => {
                    const comm =
                      commissions.find(
                        (c) => c.id === (recCommId || commissions[0].id),
                      ) ?? commissions[0];
                    void runAcc(
                      "/api/workspace/agent-commissions-reconcile",
                      {
                        commissionId: comm.id,
                        payoutReceivedMinor: comm.commission_minor,
                        payoutReference: makeKey("comm-rec"),
                      },
                      "Agent commission reconciled.",
                    );
                  }}
                >
                  Reconcile commission
                </button>
              </div>
            )}
          </section>

          <section className="panel">
            <h2>
              Cash/bank ledger, payment links, disputes &amp; SaaS billing
            </h2>
            <form
              className="form"
              onSubmit={(e) => {
                e.preventDefault();
                void runAcc(
                  "/api/workspace/cash-bank-ledger",
                  {
                    accountBucket: cbAccount,
                    entryDirection: cbDir,
                    category:
                      cbDir === "inflow"
                        ? "guest_payment"
                        : "petty_cash_expense",
                    amountMinor: cbAmt,
                    description: cbDesc.trim(),
                    idempotencyKey: makeKey("cb"),
                  },
                  "Cash/bank ledger entry appended.",
                );
              }}
            >
              <h3>Cash &amp; bank ledger entry</h3>
              <div className="two">
                <label>
                  Account
                  <select
                    value={cbAccount}
                    onChange={(e) => setCbAccount(e.target.value)}
                  >
                    <option value="cash_drawer">cash_drawer</option>
                    <option value="petty_cash">petty_cash</option>
                    <option value="bank_account">bank_account</option>
                    <option value="upi_clearing">upi_clearing</option>
                    <option value="card_clearing">card_clearing</option>
                  </select>
                </label>
                <label>
                  Direction
                  <select
                    value={cbDir}
                    onChange={(e) => setCbDir(e.target.value)}
                  >
                    <option value="inflow">inflow</option>
                    <option value="outflow">outflow</option>
                  </select>
                </label>
              </div>
              <div className="two">
                <label>
                  Amount (minor)
                  <input
                    type="number"
                    min={1}
                    value={cbAmt}
                    onChange={(e) => setCbAmt(e.target.value)}
                  />
                </label>
                <label>
                  Narration
                  <input
                    required
                    value={cbDesc}
                    onChange={(e) => setCbDesc(e.target.value)}
                  />
                </label>
              </div>
              <button type="submit" disabled={busy}>
                Append cash/bank entry
              </button>
            </form>
            <hr />
            <form
              className="form"
              onSubmit={(e) => {
                e.preventDefault();
                const chosenFolio =
                  folios.find((f) => f.id === (plFolioId || folios[0]?.id)) ??
                  folios[0];
                if (!chosenFolio) {
                  setMsg({
                    text: "An open reservation folio is required to create a payment link.",
                    err: true,
                  });
                  return;
                }
                void runAcc(
                  "/api/workspace/payment-links",
                  {
                    reservationId: chosenFolio.reservation_id,
                    folioId: chosenFolio.id,
                    provider: "manual_property",
                    amountMinor: plAmt,
                    idempotencyKey: makeKey("plink"),
                  },
                  "Payment link created (sandbox mode).",
                );
              }}
            >
              <h3>Payment links &amp; disputes</h3>
              <div className="two">
                <label>
                  Target folio
                  <select
                    value={plFolioId || folios[0]?.id || ""}
                    onChange={(e) => setPlFolioId(e.target.value)}
                  >
                    {folios.length === 0 ? (
                      <option value="">No folios yet</option>
                    ) : (
                      folios.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.folio_number}
                        </option>
                      ))
                    )}
                  </select>
                </label>
                <label>
                  Link amount (minor)
                  <input
                    type="number"
                    min={1}
                    value={plAmt}
                    onChange={(e) => setPlAmt(e.target.value)}
                  />
                </label>
              </div>
              <button
                type="submit"
                className="button outline"
                disabled={busy || folios.length === 0}
              >
                Create payment link
              </button>
            </form>
            {paymentLinks.length > 0 && (
              <div className="two" style={{ marginTop: 8 }}>
                <select
                  aria-label="Payment link to settle"
                  value={plActionId || paymentLinks[0].id}
                  onChange={(e) => setPlActionId(e.target.value)}
                >
                  {paymentLinks.map((pl) => (
                    <option key={pl.id} value={pl.id}>
                      {pl.link_code} ({pl.status})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="button outline"
                  disabled={busy}
                  onClick={() =>
                    void runAcc(
                      "/api/workspace/payment-links-action",
                      {
                        linkId: plActionId || paymentLinks[0].id,
                        action: "remind",
                      },
                      "Payment link reminder logged.",
                    )
                  }
                >
                  Send link reminder
                </button>
              </div>
            )}
            <form
              className="form"
              style={{ marginTop: 10 }}
              onSubmit={(e) => {
                e.preventDefault();
                const pidIntent = dispIntentId || paymentIntents[0]?.id;
                if (!pidIntent) {
                  setMsg({
                    text: "Select a payment intent to open a dispute.",
                    err: true,
                  });
                  return;
                }
                void runAcc(
                  "/api/workspace/payment-disputes",
                  {
                    paymentIntentId: pidIntent,
                    providerDisputeId: dispRef.trim(),
                    reasonCode: "chargeback_inquiry",
                    amountMinor: dispAmt,
                  },
                  "Payment dispute logged.",
                );
              }}
            >
              <label>
                Disputed payment intent
                <select
                  value={dispIntentId || paymentIntents[0]?.id || ""}
                  onChange={(e) => setDispIntentId(e.target.value)}
                >
                  {paymentIntents.length === 0 ? (
                    <option value="">No payment intents yet</option>
                  ) : (
                    paymentIntents.map((pi) => (
                      <option key={pi.id} value={pi.id}>
                        {pi.provider} —{" "}
                        {formatMinorCurrency(
                          pi.amount_minor,
                          currencyCode,
                          locale,
                        )}{" "}
                        ({pi.status})
                      </option>
                    ))
                  )}
                </select>
              </label>
              <div className="two">
                <label>
                  Dispute ref
                  <input
                    required
                    value={dispRef}
                    onChange={(e) => setDispRef(e.target.value)}
                  />
                </label>
                <label>
                  Disputed amount (minor)
                  <input
                    type="number"
                    min={1}
                    value={dispAmt}
                    onChange={(e) => setDispAmt(e.target.value)}
                  />
                </label>
              </div>
              <button
                type="submit"
                className="button outline"
                disabled={busy || paymentIntents.length === 0}
              >
                Open payment dispute
              </button>
            </form>
            {disputes.length > 0 && (
              <div className="two" style={{ marginTop: 8 }}>
                <select
                  aria-label="Dispute to update"
                  value={dispUpdateId || disputes[0].id}
                  onChange={(e) => setDispUpdateId(e.target.value)}
                >
                  {disputes.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.dispute_ref} ({d.status})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="button outline"
                  disabled={busy}
                  onClick={() =>
                    void runAcc(
                      "/api/workspace/payment-disputes-update",
                      {
                        disputeId: dispUpdateId || disputes[0].id,
                        status: "evidence_submitted",
                        appendEvidence: {
                          kind: "registration_card",
                          summary: "Submitted signed registration card",
                        },
                      },
                      "Dispute updated to evidence_submitted.",
                    )
                  }
                >
                  Submit dispute evidence
                </button>
              </div>
            )}

            {role === "owner" && (
              <>
                <hr />
                <h3>Owner-only SaaS subscription billing preview</h3>
                <p className="small muted">
                  Internal billing preview only (no live charge collected).
                  Corporate accounts configured: {corporateAccounts.length}.
                </p>
                <div className="two">
                  <input
                    type="number"
                    min={1}
                    aria-label="SaaS preview invoice amount"
                    value={saasAmt}
                    onChange={(e) => setSaasAmt(e.target.value)}
                  />
                  <button
                    type="button"
                    className="button outline"
                    disabled={busy}
                    onClick={() =>
                      void runAcc(
                        "/api/workspace/saas-invoices",
                        {
                          billingPeriodStart: "2026-12-01",
                          billingPeriodEnd: "2026-12-31",
                          subtotalMinor: saasAmt,
                          dueDate: "2027-01-15",
                          idempotencyKey: makeKey("saas-inv"),
                        },
                        "Preview SaaS invoice drafted.",
                      )
                    }
                  >
                    Draft SaaS invoice
                  </button>
                </div>
                {saasInvoices.length > 0 && (
                  <div className="two" style={{ marginTop: 8 }}>
                    <select
                      aria-label="SaaS invoice for dunning"
                      value={saasInvId || saasInvoices[0].id}
                      onChange={(e) => setSaasInvId(e.target.value)}
                    >
                      {saasInvoices.map((si) => (
                        <option key={si.id} value={si.id}>
                          {si.invoice_number} ({si.status})
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className="button outline"
                      disabled={busy}
                      onClick={() =>
                        void runAcc(
                          "/api/workspace/saas-dunning",
                          {
                            saasInvoiceId: saasInvId || saasInvoices[0].id,
                            actionTaken: "reminder_1",
                            notes: "Sandbox dunning step",
                          },
                          "SaaS dunning event logged.",
                        )
                      }
                    >
                      Log dunning reminder
                    </button>
                  </div>
                )}
              </>
            )}
          </section>
        </div>
      )}

      <IndiaGstAndHighValuePaymentAdvisory
        currencyCode={currencyCode}
        specifiedPremisesFy={false}
        annualTurnoverMinor={BigInt(0)}
        sampleDepositMinor={BigInt(12_000_000)}
      />
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 5. Guest CRM Extended Tools (/app/guests)                                  */
/* -------------------------------------------------------------------------- */

export function S7GuestsTools({
  propertyId,
  role,
  writable,
  guests,
}: {
  propertyId: string;
  role: string;
  writable: boolean;
  guests: Array<{
    id: string;
    full_name: string;
    email: string | null;
    phone: string | null;
    vip_tier: string;
  }>;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);

  const [editId, setEditId] = useState(guests[0]?.id ?? "");
  const [editFirst, setEditFirst] = useState("");
  const [editVip, setEditVip] = useState("gold");

  const [noteGuestId, setNoteGuestId] = useState(guests[0]?.id ?? "");
  const [noteCat, setNoteCat] = useState("preference");
  const [noteBody, setNoteBody] = useState("");

  const [consentGuestId, setConsentGuestId] = useState(guests[0]?.id ?? "");
  const [consentType, setConsentType] = useState("marketing_email");
  const [consentGranted, setConsentGranted] = useState(true);

  const [mergePrimaryId, setMergePrimaryId] = useState(guests[0]?.id ?? "");
  const [mergeDupId, setMergeDupId] = useState(guests[1]?.id ?? "");

  if (!writable || guests.length === 0) return null;

  async function runGuest(
    endpoint: string,
    payload: Record<string, unknown>,
    successMsg: string,
  ) {
    setBusy(true);
    setMsg(null);
    const { ok, json } = await postJson(endpoint, { propertyId, ...payload });
    setMsg({
      text: ok ? successMsg : (json.error ?? "Guest CRM action failed."),
      err: !ok,
    });
    if (ok) router.refresh();
    setBusy(false);
  }

  return (
    <div className="dashboard-grid">
      <section className="panel">
        <h2>Edit guest profile, notes &amp; privacy consents</h2>
        {msg && (
          <p
            className={msg.err ? "error" : "success"}
            role={msg.err ? "alert" : "status"}
          >
            {msg.text}
          </p>
        )}
        <form
          className="form"
          onSubmit={(e) => {
            e.preventDefault();
            void runGuest(
              "/api/workspace/guests-update",
              {
                guestId: editId || guests[0].id,
                ...(editFirst.trim() ? { firstName: editFirst.trim() } : {}),
                vipTier: editVip,
              },
              "Guest profile updated.",
            );
          }}
        >
          <div className="two">
            <label>
              Guest to edit
              <select
                value={editId || guests[0].id}
                onChange={(e) => setEditId(e.target.value)}
              >
                {guests.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.full_name} ({g.vip_tier})
                  </option>
                ))}
              </select>
            </label>
            <label>
              VIP tier
              <select
                value={editVip}
                onChange={(e) => setEditVip(e.target.value)}
              >
                {["standard", "silver", "gold", "platinum", "vip"].map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label>
            Updated first name (optional)
            <input
              value={editFirst}
              onChange={(e) => setEditFirst(e.target.value)}
              placeholder="Leave blank to keep current"
            />
          </label>
          <button type="submit" disabled={busy}>
            Update guest profile
          </button>
        </form>
        <hr />
        <form
          className="form"
          onSubmit={(e) => {
            e.preventDefault();
            void runGuest(
              "/api/workspace/guest-notes",
              {
                guestId: noteGuestId || guests[0].id,
                category: noteCat,
                body: noteBody.trim(),
              },
              "Guest note saved.",
            );
            setNoteBody("");
          }}
        >
          <div className="two">
            <label>
              Guest for note
              <select
                value={noteGuestId || guests[0].id}
                onChange={(e) => setNoteGuestId(e.target.value)}
              >
                {guests.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.full_name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Note category
              <select
                value={noteCat}
                onChange={(e) => setNoteCat(e.target.value)}
              >
                {[
                  "preference",
                  "allergy",
                  "vip",
                  "incident",
                  "billing",
                  "general",
                ].map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label>
            Note text
            <input
              required
              value={noteBody}
              onChange={(e) => setNoteBody(e.target.value)}
              placeholder="Prefers feather-free pillows & high floor"
            />
          </label>
          <button type="submit" className="button outline" disabled={busy}>
            Add guest note
          </button>
        </form>
        <hr />
        <form
          className="form"
          onSubmit={(e) => {
            e.preventDefault();
            void runGuest(
              "/api/workspace/guest-consents",
              {
                guestId: consentGuestId || guests[0].id,
                consentType,
                granted: consentGranted,
              },
              "Append-only guest consent recorded.",
            );
          }}
        >
          <div className="two">
            <label>
              Guest for consent
              <select
                value={consentGuestId || guests[0].id}
                onChange={(e) => setConsentGuestId(e.target.value)}
              >
                {guests.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.full_name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Consent purpose
              <select
                value={consentType}
                onChange={(e) => setConsentType(e.target.value)}
              >
                {[
                  "marketing_email",
                  "marketing_sms",
                  "whatsapp",
                  "privacy_policy",
                  "booking_terms",
                  "data_processing",
                ].map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <input
              type="checkbox"
              checked={consentGranted}
              onChange={(e) => setConsentGranted(e.target.checked)}
              style={{ width: "auto" }}
            />
            <span>Consent granted (uncheck to revoke)</span>
          </label>
          <button type="submit" className="button outline" disabled={busy}>
            Record consent ledger entry
          </button>
        </form>
      </section>

      <section className="panel">
        <h2>Duplicate merge &amp; owner-only GDPR anonymization</h2>
        {guests.length >= 2 && (
          <form
            className="form"
            onSubmit={(e) => {
              e.preventDefault();
              void runGuest(
                "/api/workspace/guest-merge",
                {
                  primaryGuestId: mergePrimaryId || guests[0].id,
                  duplicateGuestId: mergeDupId || guests[1].id,
                },
                "Duplicate guest profile merged cleanly.",
              );
            }}
          >
            <h3>Merge duplicate guest profiles</h3>
            <label>
              Primary profile (keep)
              <select
                value={mergePrimaryId || guests[0].id}
                onChange={(e) => setMergePrimaryId(e.target.value)}
              >
                {guests.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.full_name} ({g.email || "no email"})
                  </option>
                ))}
              </select>
            </label>
            <label>
              Duplicate profile (merge into primary)
              <select
                value={mergeDupId || guests[1].id}
                onChange={(e) => setMergeDupId(e.target.value)}
              >
                {guests.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.full_name} ({g.email || "no email"})
                  </option>
                ))}
              </select>
            </label>
            <button type="submit" className="button outline" disabled={busy}>
              Merge duplicate profile
            </button>
          </form>
        )}
        {role === "owner" && (
          <>
            <hr />
            <h3>Owner-only GDPR anonymization</h3>
            <p className="small muted">
              Irreversibly scrubs personal identifiers on a guest profile while
              preserving statutory financial &amp; reservation ledgers.
            </p>
            <button
              type="button"
              className="button outline"
              disabled={busy}
              onClick={() =>
                void runGuest(
                  "/api/workspace/guest-anonymize",
                  { guestId: editId || guests[0].id },
                  "Guest personal identifiers anonymized per GDPR policy.",
                )
              }
            >
              Anonymize selected guest (
              {guests.find((g) => g.id === (editId || guests[0].id))?.full_name}
              )
            </button>
          </>
        )}
      </section>

      <DpdpComplianceGuestPanel />
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 6. Housekeeping Requests & Comments + Commercial/Channel/API Tools         */
/* -------------------------------------------------------------------------- */

export function S7HousekeepingTools({
  propertyId,
  requests,
  tasks,
  units,
}: {
  propertyId: string;
  requests: Array<{
    id: string;
    title: string;
    category: string;
    status: string;
  }>;
  tasks: Array<{ id: string; task_type: string; status: string }>;
  units: Array<{ id: string; unit_code: string }>;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);

  const [reqTitle, setReqTitle] = useState("");
  const [reqCat, setReqCat] = useState("amenities");
  const [reqUnitId, setReqUnitId] = useState(units[0]?.id ?? "");
  const [updReqId, setUpdReqId] = useState(requests[0]?.id ?? "");
  const [updReqStatus, setUpdReqStatus] = useState("completed");
  const [commTaskId, setCommTaskId] = useState(tasks[0]?.id ?? "");
  const [commBody, setCommBody] = useState("");

  async function runHk(
    endpoint: string,
    payload: Record<string, unknown>,
    successMsg: string,
  ) {
    setBusy(true);
    setMsg(null);
    const { ok, json } = await postJson(endpoint, { propertyId, ...payload });
    setMsg({
      text: ok ? successMsg : (json.error ?? "Operations action failed."),
      err: !ok,
    });
    if (ok) router.refresh();
    setBusy(false);
  }

  return (
    <div className="dashboard-grid">
      <section className="panel">
        <h2>Guest service requests desk</h2>
        {msg && (
          <p
            className={msg.err ? "error" : "success"}
            role={msg.err ? "alert" : "status"}
          >
            {msg.text}
          </p>
        )}
        <form
          className="form"
          onSubmit={(e) => {
            e.preventDefault();
            void runHk(
              "/api/workspace/guest-requests",
              {
                title: reqTitle.trim(),
                category: reqCat,
                unitId: reqUnitId || undefined,
              },
              "Guest service request logged.",
            );
            setReqTitle("");
          }}
        >
          <div className="two">
            <label>
              Request title
              <input
                required
                value={reqTitle}
                onChange={(e) => setReqTitle(e.target.value)}
                placeholder="Extra baby crib"
              />
            </label>
            <label>
              Category
              <select
                value={reqCat}
                onChange={(e) => setReqCat(e.target.value)}
              >
                {[
                  "amenities",
                  "housekeeping",
                  "maintenance",
                  "room_service",
                  "laundry",
                  "concierge",
                  "wake_up",
                ].map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {units.length > 0 && (
            <label>
              Room unit (optional)
              <select
                value={reqUnitId}
                onChange={(e) => setReqUnitId(e.target.value)}
              >
                <option value="">General</option>
                {units.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.unit_code}
                  </option>
                ))}
              </select>
            </label>
          )}
          <button type="submit" disabled={busy}>
            Create guest request
          </button>
        </form>
        {requests.length > 0 && (
          <div className="form" style={{ marginTop: 12 }}>
            <div className="two">
              <select
                aria-label="Guest request to update"
                value={updReqId || requests[0].id}
                onChange={(e) => setUpdReqId(e.target.value)}
              >
                {requests.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.title} ({r.status})
                  </option>
                ))}
              </select>
              <select
                aria-label="New guest request status"
                value={updReqStatus}
                onChange={(e) => setUpdReqStatus(e.target.value)}
              >
                <option value="acknowledged">acknowledged</option>
                <option value="in_progress">in_progress</option>
                <option value="completed">completed</option>
                <option value="cancelled">cancelled</option>
              </select>
            </div>
            <button
              type="button"
              className="button outline"
              disabled={busy}
              onClick={() =>
                void runHk(
                  "/api/workspace/guest-requests-update",
                  {
                    requestId: updReqId || requests[0].id,
                    status: updReqStatus,
                    guestReply: `Marked ${updReqStatus} by housekeeping desk`,
                  },
                  "Guest request updated.",
                )
              }
            >
              Update guest request status
            </button>
          </div>
        )}
      </section>

      <section className="panel">
        <h2>Internal staff task comments</h2>
        {tasks.length > 0 ? (
          <form
            className="form"
            onSubmit={(e) => {
              e.preventDefault();
              void runHk(
                "/api/workspace/staff-comments",
                {
                  entityType: "housekeeping_task",
                  entityId: commTaskId || tasks[0].id,
                  body: commBody.trim(),
                },
                "Internal staff comment appended.",
              );
              setCommBody("");
            }}
          >
            <label>
              Housekeeping task
              <select
                value={commTaskId || tasks[0].id}
                onChange={(e) => setCommTaskId(e.target.value)}
              >
                {tasks.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.task_type} ({t.status})
                  </option>
                ))}
              </select>
            </label>
            <label>
              Staff comment
              <input
                required
                value={commBody}
                onChange={(e) => setCommBody(e.target.value)}
                placeholder="Minibar restocked and bathroom inspected"
              />
            </label>
            <button type="submit" className="button outline" disabled={busy}>
              Append staff comment
            </button>
          </form>
        ) : (
          <p className="small muted">
            Create a housekeeping task above to append internal handoff notes.
          </p>
        )}
      </section>
    </div>
  );
}

export function S7MessagingTools({
  propertyId,
  writable,
  guests,
  reviews,
  loyaltyAccounts,
}: {
  propertyId: string;
  writable: boolean;
  guests: Array<{ id: string; full_name: string }>;
  reviews: Array<{
    id: string;
    reviewer_name: string;
    rating: number;
    status: string;
  }>;
  loyaltyAccounts: Array<{
    id: string;
    member_number: string;
    points_balance: number;
  }>;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);

  const [jName, setJName] = useState("");
  const [jTrigger, setJTrigger] = useState("pre_arrival");
  const [revName, setRevName] = useState("");
  const [revScore, setRevScore] = useState("5");
  const [revText, setRevText] = useState("");
  const [resolveRevId, setResolveRevId] = useState(reviews[0]?.id ?? "");
  const [enrollGuestId, setEnrollGuestId] = useState(guests[0]?.id ?? "");
  const [ptsAcctId, setPtsAcctId] = useState(loyaltyAccounts[0]?.id ?? "");
  const [ptsDelta, setPtsDelta] = useState("500");

  if (!writable) return null;

  async function runMsg(
    endpoint: string,
    payload: Record<string, unknown>,
    successMsg: string,
  ) {
    setBusy(true);
    setMsg(null);
    const { ok, json } = await postJson(endpoint, { propertyId, ...payload });
    setMsg({
      text: ok ? successMsg : (json.error ?? "Action failed."),
      err: !ok,
    });
    if (ok) router.refresh();
    setBusy(false);
  }

  return (
    <div className="dashboard-grid">
      <section className="panel">
        <h2>Automated guest journeys &amp; review management</h2>
        {msg && (
          <p
            className={msg.err ? "error" : "success"}
            role={msg.err ? "alert" : "status"}
          >
            {msg.text}
          </p>
        )}
        <form
          className="form"
          onSubmit={(e) => {
            e.preventDefault();
            void runMsg(
              "/api/workspace/guest-journeys",
              {
                journeyName: jName.trim(),
                triggerStage: jTrigger,
                channel: "email",
                offsetHours: -24,
              },
              "Guest journey automation saved.",
            );
            setJName("");
          }}
        >
          <div className="two">
            <label>
              Journey name
              <input
                required
                value={jName}
                onChange={(e) => setJName(e.target.value)}
                placeholder="Pre-arrival welcome guide"
              />
            </label>
            <label>
              Trigger
              <select
                value={jTrigger}
                onChange={(e) => setJTrigger(e.target.value)}
              >
                <option value="booking_confirmed">booking_confirmed</option>
                <option value="pre_arrival">pre_arrival</option>
                <option value="during_stay">during_stay</option>
                <option value="post_stay">post_stay</option>
                <option value="abandoned_cart">abandoned_cart</option>
              </select>
            </label>
          </div>
          <button type="submit" className="button outline" disabled={busy}>
            Create guest journey
          </button>
        </form>
        <hr />
        <form
          className="form"
          onSubmit={(e) => {
            e.preventDefault();
            void runMsg(
              "/api/workspace/guest-reviews",
              {
                sourceChannel: revName.trim() || "direct_survey",
                overallRating: Number(revScore) || 5,
                comment: revText.trim(),
              },
              "Guest review logged.",
            );
            setRevName("");
            setRevText("");
          }}
        >
          <div className="two">
            <label>
              Review source channel
              <input
                required
                value={revName}
                onChange={(e) => setRevName(e.target.value)}
                placeholder="direct_survey"
              />
            </label>
            <label>
              Rating (1–5)
              <input
                type="number"
                min={1}
                max={5}
                value={revScore}
                onChange={(e) => setRevScore(e.target.value)}
              />
            </label>
          </div>
          <label>
            Review comment
            <input
              required
              value={revText}
              onChange={(e) => setRevText(e.target.value)}
              placeholder="Wonderful hospitality and mountain views"
            />
          </label>
          <button type="submit" className="button outline" disabled={busy}>
            Log guest review
          </button>
        </form>
        {reviews.length > 0 && (
          <div className="two" style={{ marginTop: 8 }}>
            <select
              aria-label="Review to resolve"
              value={resolveRevId || reviews[0].id}
              onChange={(e) => setResolveRevId(e.target.value)}
            >
              {reviews.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.reviewer_name} ({r.rating}★ · {r.status})
                </option>
              ))}
            </select>
            <button
              type="button"
              className="button outline"
              disabled={busy}
              onClick={() =>
                void runMsg(
                  "/api/workspace/guest-reviews-resolve",
                  {
                    reviewId: resolveRevId || reviews[0].id,
                    issueStatus: "resolved",
                    resolutionNotes: "Thank you for staying with us!",
                  },
                  "Review marked resolved.",
                )
              }
            >
              Resolve review
            </button>
          </div>
        )}
      </section>

      <section className="panel">
        <h2>Loyalty member enrollment &amp; points ledger</h2>
        {guests.length > 0 && (
          <form
            className="form"
            onSubmit={(e) => {
              e.preventDefault();
              void runMsg(
                "/api/workspace/loyalty-enroll",
                { guestId: enrollGuestId || guests[0].id },
                "Guest enrolled in loyalty program.",
              );
            }}
          >
            <label>
              Enroll guest
              <select
                value={enrollGuestId || guests[0].id}
                onChange={(e) => setEnrollGuestId(e.target.value)}
              >
                {guests.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.full_name}
                  </option>
                ))}
              </select>
            </label>
            <button type="submit" disabled={busy}>
              Enroll loyalty member
            </button>
          </form>
        )}
        {loyaltyAccounts.length > 0 && (
          <form
            className="form"
            style={{ marginTop: 12 }}
            onSubmit={(e) => {
              e.preventDefault();
              void runMsg(
                "/api/workspace/loyalty-points",
                {
                  accountId: ptsAcctId || loyaltyAccounts[0].id,
                  movementKind: "manual_adjust",
                  pointsDelta: Number(ptsDelta) || 100,
                  notes: "Direct stay bonus points",
                },
                "Loyalty points ledger entry appended.",
              );
            }}
          >
            <div className="two">
              <label>
                Loyalty account
                <select
                  value={ptsAcctId || loyaltyAccounts[0].id}
                  onChange={(e) => setPtsAcctId(e.target.value)}
                >
                  {loyaltyAccounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.member_number} ({a.points_balance} pts)
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Points to credit
                <input
                  type="number"
                  min={1}
                  value={ptsDelta}
                  onChange={(e) => setPtsDelta(e.target.value)}
                />
              </label>
            </div>
            <button type="submit" className="button outline" disabled={busy}>
              Credit loyalty points
            </button>
          </form>
        )}
      </section>
    </div>
  );
}

export function S7GrowthChannelsEnterpriseTools({
  mode,
  propertyId,
  writable,
  abandonedCarts = [],
  routes = [],
  payouts = [],
  apiClients = [],
}: {
  mode: "growth" | "channels" | "enterprise";
  propertyId: string;
  writable: boolean;
  abandonedCarts?: Array<{ id: string; guest_email: string; status: string }>;
  routes?: Array<{ id: string; channel_name: string; provider_name: string }>;
  payouts?: Array<{
    id: string;
    expected_payout_minor: string;
    status: string;
  }>;
  apiClients?: Array<{
    id: string;
    client_name: string;
    key_prefix: string;
    status: string;
  }>;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);

  const [cartId, setCartId] = useState(abandonedCarts[0]?.id ?? "");
  const [routeId, setRouteId] = useState(routes[0]?.id ?? "");
  const [payoutId, setPayoutId] = useState(payouts[0]?.id ?? "");
  const [payoutNet, setPayoutNet] = useState(
    payouts[0]?.expected_payout_minor ?? "425000",
  );
  const [clientId, setClientId] = useState(apiClients[0]?.id ?? "");

  if (!writable) return null;

  async function runTool(
    endpoint: string,
    payload: Record<string, unknown>,
    successMsg: string,
  ) {
    setBusy(true);
    setMsg(null);
    const { ok, json } = await postJson(endpoint, { propertyId, ...payload });
    setMsg({
      text: ok ? successMsg : (json.error ?? "Action failed."),
      err: !ok,
    });
    if (ok) router.refresh();
    setBusy(false);
  }

  if (mode === "growth") {
    return (
      <section className="panel">
        <h2>Abandoned booking cart recovery</h2>
        {msg && (
          <p
            className={msg.err ? "error" : "success"}
            role={msg.err ? "alert" : "status"}
          >
            {msg.text}
          </p>
        )}
        {abandonedCarts.length > 0 ? (
          <div className="two">
            <select
              aria-label="Abandoned cart to recover"
              value={cartId || abandonedCarts[0].id}
              onChange={(e) => setCartId(e.target.value)}
            >
              {abandonedCarts.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.guest_email} ({c.status})
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void runTool(
                  "/api/workspace/abandoned-carts-recover",
                  { cartId: cartId || abandonedCarts[0].id },
                  "Abandoned cart recovery workflow triggered (sandbox).",
                )
              }
            >
              Trigger cart recovery
            </button>
          </div>
        ) : (
          <p className="small muted">
            No abandoned booking carts pending recovery.
          </p>
        )}
      </section>
    );
  }

  if (mode === "channels") {
    return (
      <section className="panel">
        <h2>OTA content sync &amp; payout reconciliation</h2>
        {msg && (
          <p
            className={msg.err ? "error" : "success"}
            role={msg.err ? "alert" : "status"}
          >
            {msg.text}
          </p>
        )}
        {routes.length > 0 ? (
          <div className="form">
            <label>
              Active OTA route
              <select
                value={routeId || routes[0].id}
                onChange={(e) => setRouteId(e.target.value)}
              >
                {routes.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.channel_name} via {r.provider_name}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              className="button outline"
              disabled={busy}
              onClick={() =>
                void runTool(
                  "/api/workspace/channel-content-sync",
                  {
                    routeId: routeId || routes[0].id,
                    description: "Property description, policies & amenities",
                    idempotencyKey: makeKey("cnt-sync"),
                  },
                  "OTA content sync enqueued to outbox.",
                )
              }
            >
              Enqueue OTA content sync
            </button>
            {payouts.length > 0 && (
              <>
                <hr />
                <div className="two">
                  <label>
                    OTA payout statement
                    <select
                      value={payoutId || payouts[0].id}
                      onChange={(e) => setPayoutId(e.target.value)}
                    >
                      {payouts.map((po) => (
                        <option key={po.id} value={po.id}>
                          {po.id.slice(0, 8)} — {po.expected_payout_minor} (
                          {po.status})
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Actual payout received (minor)
                    <input
                      type="number"
                      value={payoutNet}
                      onChange={(e) => setPayoutNet(e.target.value)}
                    />
                  </label>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void runTool(
                      "/api/workspace/channel-payout-reconcile",
                      {
                        payoutId: payoutId || payouts[0].id,
                        actualPayoutMinor: payoutNet,
                        payoutReference: makeKey("ota-pay"),
                      },
                      "OTA commission payout reconciled.",
                    )
                  }
                >
                  Reconcile channel payout
                </button>
              </>
            )}
          </div>
        ) : (
          <p className="small muted">
            Configure an OTA route above to enqueue content sync or reconcile
            payouts.
          </p>
        )}
      </section>
    );
  }

  return (
    <section className="panel">
      <h2>Revoke Public API Client Keys</h2>
      {msg && (
        <p
          className={msg.err ? "error" : "success"}
          role={msg.err ? "alert" : "status"}
        >
          {msg.text}
        </p>
      )}
      {apiClients.filter((c) => c.status === "active").length > 0 ? (
        <div className="two">
          <select
            aria-label="API client key to revoke"
            value={
              clientId ||
              apiClients.find((c) => c.status === "active")?.id ||
              ""
            }
            onChange={(e) => setClientId(e.target.value)}
          >
            {apiClients
              .filter((c) => c.status === "active")
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.client_name} ({c.key_prefix}…)
                </option>
              ))}
          </select>
          <button
            type="button"
            className="button outline"
            disabled={busy}
            onClick={() =>
              void runTool(
                "/api/workspace/public-api-clients-revoke",
                {
                  clientId:
                    clientId ||
                    apiClients.find((c) => c.status === "active")?.id,
                },
                "Public API client key revoked.",
              )
            }
          >
            Revoke API client key
          </button>
        </div>
      ) : (
        <p className="small muted">No active Public API keys to revoke.</p>
      )}
    </section>
  );
}
