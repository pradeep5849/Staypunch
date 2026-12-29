"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { formatMinorCurrency } from "../lib/global/currency";

function makeQrOpId(): string {
  return `qr-req-${globalThis.crypto.randomUUID()}`;
}

export function QrGuestPortalClient({
  token,
  currencyCode = "USD",
  locale = "en",
  menuItems = [],
  initialRequests,
}: {
  token: string;
  currencyCode?: string;
  locale?: string;
  menuItems?: {
    id: string;
    sku: string;
    name: string;
    category: string;
    unit_price_minor: string;
  }[];
  initialRequests: {
    id: string;
    category: string;
    priority: string;
    status: string;
    title: string;
    details: string;
    guest_messages: { sender: string; body: string; at: string }[];
  }[];
}) {
  const router = useRouter();
  const [category, setCategory] = useState("amenities");
  const [priority, setPriority] = useState("normal");
  const [title, setTitle] = useState("");
  const [details, setDetails] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Interactive In-Room Dining cart
  const [cart, setCart] = useState<Record<string, number>>({});
  const [diningNotes, setDiningNotes] = useState("");
  const [diningMsg, setDiningMsg] = useState<string | null>(null);

  function setItemQty(id: string, qty: number) {
    const next = Math.max(0, Math.min(20, qty));
    setCart((prev) => ({ ...prev, [id]: next }));
  }

  const selectedItems = menuItems.filter((it) => (cart[it.id] ?? 0) > 0);
  const diningSubtotalMinor = selectedItems.reduce(
    (sum, it) => sum + BigInt(it.unit_price_minor) * BigInt(cart[it.id] ?? 0),
    BigInt(0),
  );

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    setErr(null);
    try {
      const res = await fetch(`/api/qr/${encodeURIComponent(token)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category,
          priority,
          title,
          details,
          clientOperationId: makeQrOpId(),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Request failed");
      setTitle("");
      setDetails("");
      setMsg("Your room service request has been sent to our team.");
      router.refresh();
    } catch (error) {
      setErr(
        error instanceof Error ? error.message : "Could not submit request",
      );
    } finally {
      setBusy(false);
    }
  }

  async function submitDiningOrder(e: FormEvent) {
    e.preventDefault();
    if (selectedItems.length === 0) return;
    setBusy(true);
    setDiningMsg(null);
    setErr(null);
    try {
      const summary = selectedItems
        .map((it) => `${cart[it.id]}x ${it.name}`)
        .join(", ");
      const res = await fetch(`/api/qr/${encodeURIComponent(token)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category: "room_service",
          priority: "normal",
          title: `In-Room Dining: ${summary.slice(0, 90)}`,
          details: `Items: ${summary} | Est. total: ${formatMinorCurrency(diningSubtotalMinor, currencyCode, locale)}${diningNotes.trim() ? ` | Notes: ${diningNotes.trim()}` : ""}`,
          clientOperationId: makeQrOpId(),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Order submission failed");
      setCart({});
      setDiningNotes("");
      setDiningMsg(
        "Your in-room dining order has been routed to the kitchen & room service team.",
      );
      router.refresh();
    } catch (error) {
      setErr(
        error instanceof Error
          ? error.message
          : "Could not submit dining order",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ display: "grid", gap: 16 }}>
      {menuItems.length > 0 && (
        <section className="panel">
          <h2>In-Room Dining Menu (QR Order)</h2>
          <p className="small muted">
            Select dishes and quantities to send directly to room service for
            your active stay.
          </p>
          {diningMsg && (
            <p className="notice" role="status">
              {diningMsg}
            </p>
          )}
          <form onSubmit={submitDiningOrder} className="stack-form">
            <div
              className="table-wrap"
              tabIndex={0}
              role="region"
              aria-label="In-room dining menu items"
            >
              <table>
                <thead>
                  <tr>
                    <th>Dish</th>
                    <th>Category</th>
                    <th>Price</th>
                    <th>Qty</th>
                  </tr>
                </thead>
                <tbody>
                  {menuItems.map((it) => (
                    <tr key={it.id}>
                      <td>
                        <strong>{it.name}</strong> ({it.sku})
                      </td>
                      <td>{it.category}</td>
                      <td>
                        {formatMinorCurrency(
                          it.unit_price_minor,
                          currencyCode,
                          locale,
                        )}
                      </td>
                      <td>
                        <input
                          type="number"
                          min={0}
                          max={20}
                          aria-label={`Quantity for ${it.name}`}
                          value={cart[it.id] ?? 0}
                          onChange={(e) =>
                            setItemQty(it.id, Number(e.target.value) || 0)
                          }
                          style={{ width: 72 }}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="field">
              <label htmlFor="qr-dining-notes">
                Dietary / delivery notes (optional)
              </label>
              <input
                id="qr-dining-notes"
                value={diningNotes}
                onChange={(e) => setDiningNotes(e.target.value)}
                placeholder="No nuts, extra cutlery, deliver at 8:00 PM"
              />
            </div>
            <p className="small">
              Selected items: <strong>{selectedItems.length}</strong> ·
              Estimated total:{" "}
              <strong>
                {formatMinorCurrency(diningSubtotalMinor, currencyCode, locale)}
              </strong>
            </p>
            <button
              type="submit"
              className="button"
              disabled={busy || selectedItems.length === 0}
            >
              Submit in-room dining order
            </button>
          </form>
        </section>
      )}

      <div className="dashboard-grid">
        <section className="panel">
          <h2>Request room assistance</h2>
          {msg && <p className="notice">{msg}</p>}
          {err && <p className="error">{err}</p>}
          <form onSubmit={onSubmit} className="stack-form">
            <div className="field-grid">
              <div className="field">
                <label htmlFor="qr-cat">Service category</label>
                <select
                  id="qr-cat"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                >
                  <option value="amenities">Extra amenities</option>
                  <option value="housekeeping">Housekeeping</option>
                  <option value="maintenance">Room maintenance</option>
                  <option value="room_service">Room service</option>
                  <option value="laundry">Laundry pickup</option>
                  <option value="concierge">Concierge</option>
                  <option value="wake_up">Wake-up call</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="qr-prio">Urgency</label>
                <select
                  id="qr-prio"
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
            <div className="field">
              <label htmlFor="qr-title">Request summary</label>
              <input
                id="qr-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Two extra bath towels"
                required
              />
            </div>
            <div className="field">
              <label htmlFor="qr-details">Additional notes (optional)</label>
              <textarea
                id="qr-details"
                rows={3}
                value={details}
                onChange={(e) => setDetails(e.target.value)}
              />
            </div>
            <button type="submit" className="button" disabled={busy}>
              Submit guest request
            </button>
          </form>
        </section>

        <section className="panel">
          <h2>Your room requests</h2>
          {initialRequests.length === 0 ? (
            <p className="muted">No requests submitted for this stay yet.</p>
          ) : (
            <ul className="stack-list">
              {initialRequests.map((r) => (
                <li key={r.id} className="record">
                  <strong>{r.title}</strong> · <span>{r.category}</span> ·{" "}
                  <span>{r.status}</span>
                  {r.details && <p className="small muted">{r.details}</p>}
                  {Array.isArray(r.guest_messages) &&
                    r.guest_messages.length > 0 && (
                      <div className="small">
                        {r.guest_messages.map((m, idx) => (
                          <p key={idx}>Staff update: {m.body}</p>
                        ))}
                      </div>
                    )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
