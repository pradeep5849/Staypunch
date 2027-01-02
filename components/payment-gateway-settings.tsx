"use client";

import { useCallback, useEffect, useState } from "react";

interface GatewayView {
  id: string;
  provider: string;
  integrationMode: "byopg" | "embedded_partner";
  environment: "sandbox" | "production";
  status: string;
  appIdMasked: string;
  lastVerifiedAt: string | null;
  lastVerificationError: string | null;
  rotatedAt: string | null;
  webhookUrl: string;
  setupSteps: string[];
}

interface SettlementRow {
  id: string;
  provider_settlement_id: string;
  provider_order_id: string | null;
  utr: string | null;
  settlement_status: string;
  currency_code: string;
  gross_amount_minor: string;
  service_charge_minor: string;
  service_tax_minor: string;
  net_amount_minor: string;
  settled_at: string | null;
}

interface ApiState {
  migrated: boolean;
  propertyId: string;
  canManage: boolean;
  liveActivationEnabled: boolean;
  webhookUrl: string;
  setupSteps: string[];
  gateways: GatewayView[];
  settlements: SettlementRow[];
}

export function PaymentGatewaySettings({
  propertyId,
}: {
  propertyId?: string;
}) {
  const [state, setState] = useState<ApiState | null>(null);
  const [loading, setLoading] = useState(true);
  const [provider, setProvider] = useState("cashfree");
  const [environment, setEnvironment] = useState<"sandbox" | "production">(
    "sandbox",
  );
  const [appId, setAppId] = useState("");
  const [secretKey, setSecretKey] = useState("");
  const [webhookSecret, setWebhookSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{
    type: "ok" | "error";
    text: string;
  } | null>(null);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    try {
      const q = propertyId
        ? `?propertyId=${encodeURIComponent(propertyId)}`
        : "";
      const res = await fetch(`/api/workspace/payment-gateways${q}`);
      if (!res.ok) return;
      const data = (await res.json()) as ApiState;
      setState(data);
    } finally {
      setLoading(false);
    }
  }, [propertyId]);

  useEffect(() => {
    let active = true;
    const q = propertyId ? `?propertyId=${encodeURIComponent(propertyId)}` : "";
    fetch(`/api/workspace/payment-gateways${q}`)
      .then((res) => (res.ok ? (res.json() as Promise<ApiState>) : null))
      .then((data) => {
        if (active && data) setState(data);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [propertyId]);

  async function submitAction(
    action: "verify_and_connect" | "rotate" | "reverify" | "disconnect",
    targetEnv: "sandbox" | "production" = environment,
    targetProvider: string = provider,
  ) {
    setBusy(true);
    setMessage(null);
    try {
      const body: Record<string, unknown> = {
        action,
        provider: targetProvider,
        environment: targetEnv,
        ...(propertyId ? { propertyId } : {}),
      };
      if (action === "verify_and_connect" || action === "rotate") {
        body.appId = appId;
        body.secretKey = secretKey;
        if (webhookSecret.trim()) body.webhookSecret = webhookSecret.trim();
      }
      const res = await fetch("/api/workspace/payment-gateways", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = (await res.json()) as {
        error?: string;
        verification?: { message?: string };
      };
      if (!res.ok) {
        setMessage({
          type: "error",
          text: data.error || "Could not update payment gateway settings.",
        });
        return;
      }
      setAppId("");
      setSecretKey("");
      setWebhookSecret("");
      setMessage({
        type: "ok",
        text:
          data.verification?.message ||
          (action === "disconnect"
            ? "Gateway disconnected and stored credentials cleared."
            : "Payment gateway updated."),
      });
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function copyWebhook() {
    if (!state?.webhookUrl) return;
    await navigator.clipboard.writeText(state.webhookUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  if (loading) {
    return (
      <section
        className="card"
        style={{ padding: "1.25rem", marginTop: "1rem" }}
      >
        <h3>Online Payment Gateway</h3>
        <p style={{ color: "var(--muted)", marginTop: "0.5rem" }}>
          Loading payment gateway settings…
        </p>
      </section>
    );
  }

  if (!state) return null;

  return (
    <section className="card" style={{ padding: "1.25rem", marginTop: "1rem" }}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "1rem",
          flexWrap: "wrap",
        }}
      >
        <div>
          <h3 style={{ margin: 0 }}>Online Payment Gateway (BYOPG)</h3>
          <p
            style={{
              margin: "0.25rem 0 0",
              fontSize: "0.9rem",
              color: "var(--muted)",
            }}
          >
            Connect your hotel&apos;s own merchant account. Guest payments
            settle directly into your hotel bank account.
          </p>
        </div>
        <span
          style={{
            fontSize: "0.75rem",
            padding: "0.25rem 0.6rem",
            borderRadius: "999px",
            border: "1px solid var(--border)",
          }}
        >
          {state.liveActivationEnabled
            ? "Sandbox & Production Ready"
            : "Sandbox Mode (Live Pending Approval)"}
        </span>
      </div>

      {!state.migrated && (
        <div
          style={{
            marginTop: "0.75rem",
            padding: "0.75rem",
            borderRadius: "8px",
            background: "rgba(217, 119, 6, 0.08)",
            fontSize: "0.875rem",
          }}
        >
          Database schema update pending (
          <code>20270102140000_payments_byopg_cashfree.sql</code>). You can
          still copy your webhook URL below.
        </div>
      )}

      {message && (
        <div
          role="status"
          style={{
            marginTop: "0.75rem",
            padding: "0.7rem 0.9rem",
            borderRadius: "8px",
            fontSize: "0.875rem",
            background:
              message.type === "ok"
                ? "rgba(22, 163, 74, 0.1)"
                : "rgba(220, 38, 38, 0.1)",
          }}
        >
          {message.text}
        </div>
      )}

      {state.gateways.length > 0 && (
        <div style={{ marginTop: "1rem", display: "grid", gap: "0.75rem" }}>
          {state.gateways.map((gw) => (
            <div
              key={gw.id}
              style={{
                border: "1px solid var(--border)",
                borderRadius: "8px",
                padding: "0.9rem",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                flexWrap: "wrap",
                gap: "0.75rem",
              }}
            >
              <div>
                <div style={{ fontWeight: 600 }}>
                  {gw.provider.toUpperCase()} · {gw.environment} ·{" "}
                  <span style={{ fontWeight: 500 }}>{gw.status}</span>
                </div>
                <div style={{ fontSize: "0.82rem", color: "var(--muted)" }}>
                  App ID: <code>{gw.appIdMasked}</code>
                  {gw.lastVerifiedAt
                    ? ` · Verified ${new Date(gw.lastVerifiedAt).toLocaleString()}`
                    : ""}
                </div>
              </div>
              {state.canManage && (
                <div style={{ display: "flex", gap: "0.5rem" }}>
                  <button
                    type="button"
                    className="btn secondary"
                    disabled={busy || gw.status === "disconnected"}
                    onClick={() =>
                      void submitAction("reverify", gw.environment, gw.provider)
                    }
                  >
                    Re-verify
                  </button>
                  <button
                    type="button"
                    className="btn secondary"
                    disabled={busy || gw.status === "disconnected"}
                    onClick={() =>
                      void submitAction(
                        "disconnect",
                        gw.environment,
                        gw.provider,
                      )
                    }
                  >
                    Disconnect
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {state.canManage && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const existing = state.gateways.some(
              (g) => g.provider === provider && g.environment === environment,
            );
            void submitAction(
              existing ? "rotate" : "verify_and_connect",
              environment,
              provider,
            );
          }}
          style={{
            marginTop: "1rem",
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
            gap: "0.75rem",
          }}
        >
          <label
            style={{ display: "grid", gap: "0.25rem", fontSize: "0.85rem" }}
          >
            Payment Provider
            <select
              value={provider}
              onChange={(e) => setProvider(e.target.value)}
            >
              <option value="cashfree">Cashfree Payments (Active)</option>
              <option value="razorpay" disabled>
                Razorpay (Planned)
              </option>
              <option value="stripe" disabled>
                Stripe (Planned)
              </option>
              <option value="adyen" disabled>
                Adyen (Planned)
              </option>
            </select>
          </label>

          <label
            style={{ display: "grid", gap: "0.25rem", fontSize: "0.85rem" }}
          >
            Environment
            <select
              value={environment}
              onChange={(e) =>
                setEnvironment(e.target.value as "sandbox" | "production")
              }
            >
              <option value="sandbox">Sandbox (Testing)</option>
              <option
                value="production"
                disabled={!state.liveActivationEnabled}
              >
                Production{" "}
                {state.liveActivationEnabled ? "(Live)" : "(Pending Approval)"}
              </option>
            </select>
          </label>

          <label
            style={{ display: "grid", gap: "0.25rem", fontSize: "0.85rem" }}
          >
            Cashfree App ID
            <input
              type="text"
              value={appId}
              onChange={(e) => setAppId(e.target.value)}
              placeholder="Enter App ID"
              required
              autoComplete="off"
            />
          </label>

          <label
            style={{ display: "grid", gap: "0.25rem", fontSize: "0.85rem" }}
          >
            Cashfree Secret Key
            <input
              type="password"
              value={secretKey}
              onChange={(e) => setSecretKey(e.target.value)}
              placeholder="Enter Secret Key"
              required
              autoComplete="new-password"
            />
          </label>

          <label
            style={{ display: "grid", gap: "0.25rem", fontSize: "0.85rem" }}
          >
            Webhook Secret (optional)
            <input
              type="password"
              value={webhookSecret}
              onChange={(e) => setWebhookSecret(e.target.value)}
              placeholder="Defaults to Secret Key"
              autoComplete="new-password"
            />
          </label>

          <div style={{ display: "flex", alignItems: "flex-end" }}>
            <button type="submit" className="btn" disabled={busy}>
              {busy ? "Verifying…" : "Verify & Connect"}
            </button>
          </div>
        </form>
      )}

      <div
        style={{
          marginTop: "1rem",
          padding: "0.9rem",
          borderRadius: "8px",
          border: "1px solid var(--border)",
          fontSize: "0.85rem",
        }}
      >
        <div style={{ fontWeight: 600, marginBottom: "0.4rem" }}>
          Guided Setup (No Coding Required)
        </div>
        <div
          style={{
            display: "flex",
            gap: "0.5rem",
            alignItems: "center",
            flexWrap: "wrap",
            marginBottom: "0.5rem",
          }}
        >
          <code
            style={{
              padding: "0.3rem 0.5rem",
              borderRadius: "6px",
              border: "1px solid var(--border)",
              wordBreak: "break-all",
            }}
          >
            {state.webhookUrl}
          </code>
          <button
            type="button"
            className="btn secondary"
            onClick={() => void copyWebhook()}
          >
            {copied ? "Copied" : "Copy Webhook URL"}
          </button>
        </div>
        <ol style={{ margin: 0, paddingLeft: "1.2rem", color: "var(--muted)" }}>
          {state.setupSteps.map((step, idx) => (
            <li key={idx} style={{ marginBottom: "0.2rem" }}>
              {step}
            </li>
          ))}
        </ol>
      </div>

      <p
        style={{
          marginTop: "0.75rem",
          marginBottom: 0,
          fontSize: "0.8rem",
          color: "var(--muted)",
        }}
      >
        Coming later (Phase 2): Apply for Cashfree Embedded Payments onboarding
        directly inside StayPunch360 after partnership approval. Existing BYOPG
        connections will remain supported permanently.
      </p>
    </section>
  );
}
