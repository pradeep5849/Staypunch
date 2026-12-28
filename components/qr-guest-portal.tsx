"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";

function makeQrOpId(): string {
  return `qr-req-${globalThis.crypto.randomUUID()}`;
}

export function QrGuestPortalClient({
  token,
  initialRequests,
}: {
  token: string;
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

  return (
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
  );
}
