"use client";

import { useEffect, useState } from "react";

interface DashboardMetrics {
  active_subscriptions: number;
  trial_customers: number;
  grace_subscriptions: number;
  suspended_subscriptions: number;
  expired_subscriptions: number;
  cancelled_subscriptions: number;
  payingProperties: number;
  mrrMinor: string;
  arrMinor: string;
  collectedRevenueMinor: string;
  invoicedRevenueMinor: string;
  outstandingInvoicesMinor: string;
  discountsMinor: string;
  refundsMinor: string;
  providerCostsMinor: string;
}

interface AdminCoupon {
  id: string;
  code: string;
  description: string;
  discount_type: string;
  discount_value: string;
  redeemed_count: number;
  total_redemption_limit: number | null;
  per_customer_limit: number;
  valid_until: string | null;
  is_active: boolean;
}

interface AdminAddon {
  id: string;
  code: string;
  name: string;
  charge_type: string;
  billing_frequency: string;
  price_minor: string | null;
  status: string;
}

interface AdminState {
  migrated: boolean;
  metrics: DashboardMetrics;
  coupons: AdminCoupon[];
  addons: AdminAddon[];
  providerCosts: Array<{
    id: string;
    provider_name: string;
    cost_type: string;
    amount_minor: string;
    currency: string;
    billing_month: string;
  }>;
}

function inr(minor: string | number | undefined): string {
  const n = Number(minor ?? 0) / 100;
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(n);
}

export function SuperAdminBillingSuite() {
  const [data, setData] = useState<AdminState | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Coupon form state
  const [code, setCode] = useState("");
  const [discountType, setDiscountType] = useState<
    "percentage" | "fixed_minor"
  >("percentage");
  const [discountValue, setDiscountValue] = useState("1000"); // 10% = 1000 bps or ₹ value in paise
  const [validUntil, setValidUntil] = useState("");
  const [totalLimit, setTotalLimit] = useState("");
  const [perCustomerLimit, setPerCustomerLimit] = useState("1");

  // Provider cost form state
  const [providerName, setProviderName] = useState("Channex");
  const [costAmount, setCostAmount] = useState("");
  const [costMonth, setCostMonth] = useState("2027-01-01");

  useEffect(() => {
    let active = true;
    fetch("/api/admin/billing")
      .then((r) => (r.ok ? (r.json() as Promise<AdminState>) : null))
      .then((d) => {
        if (active && d) setData(d);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  async function refresh() {
    const r = await fetch("/api/admin/billing");
    if (r.ok) setData((await r.json()) as AdminState);
  }

  async function postAdmin(payload: Record<string, unknown>, okText: string) {
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch("/api/admin/billing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = (await r.json().catch(() => ({}))) as { error?: string };
      if (!r.ok) {
        setMsg(json.error || "Action failed.");
        return;
      }
      setMsg(okText);
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  if (!data) return null;

  const m = data.metrics;
  return (
    <section className="card" style={{ padding: "1.25rem", marginTop: "1rem" }}>
      <h3 style={{ marginTop: 0 }}>Commercial Billing & Revenue Suite</h3>
      {!data.migrated && (
        <p style={{ fontSize: "0.85rem", color: "#92400e" }}>
          Commercial billing migration{" "}
          <code>20270102160000_commercial_subscription_billing.sql</code> is
          pending production approval. Showing live subscription counts only.
        </p>
      )}
      {msg && (
        <p
          role="status"
          style={{
            padding: "0.5rem 0.75rem",
            background: "#edf2e3",
            borderRadius: "6px",
            fontSize: "0.85rem",
          }}
        >
          {msg}
        </p>
      )}

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
          gap: "0.75rem",
          margin: "1rem 0",
        }}
      >
        {[
          ["Active Subs", String(m.active_subscriptions ?? 0)],
          ["Trial Properties", String(m.trial_customers ?? 0)],
          ["Paying Properties", String(m.payingProperties ?? 0)],
          ["MRR (Projected)", inr(m.mrrMinor)],
          ["ARR (Projected)", inr(m.arrMinor)],
          ["Collected Revenue", inr(m.collectedRevenueMinor)],
          ["Invoiced Revenue", inr(m.invoicedRevenueMinor)],
          ["Outstanding", inr(m.outstandingInvoicesMinor)],
          ["Discounts", inr(m.discountsMinor)],
          ["Refunds", inr(m.refundsMinor)],
          ["Provider Costs", inr(m.providerCostsMinor)],
        ].map(([label, value]) => (
          <div
            key={label}
            style={{
              border: "1px solid var(--line, #d9dfd6)",
              borderRadius: "8px",
              padding: "0.7rem",
            }}
          >
            <div style={{ fontSize: "0.75rem", color: "var(--muted, #556)" }}>
              {label}
            </div>
            <div style={{ fontSize: "1.1rem", fontWeight: 700 }}>{value}</div>
          </div>
        ))}
      </div>

      {/* Discount Coupon Manager */}
      <div style={{ marginTop: "1.25rem" }}>
        <h4>Discount Coupon Manager</h4>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void postAdmin(
              {
                action: "create_coupon",
                code: code.trim().toUpperCase(),
                discountType,
                discountValue: Number(discountValue),
                validUntil: validUntil || null,
                totalRedemptionLimit: totalLimit ? Number(totalLimit) : null,
                perCustomerLimit: Number(perCustomerLimit) || 1,
                isPublic: true,
              },
              `Coupon ${code.trim().toUpperCase()} created.`,
            );
            setCode("");
          }}
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
            gap: "0.6rem",
            alignItems: "end",
          }}
        >
          <label style={{ display: "grid", gap: "0.2rem", fontSize: "0.8rem" }}>
            Code
            <input
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="WELCOME10"
              required
            />
          </label>
          <label style={{ display: "grid", gap: "0.2rem", fontSize: "0.8rem" }}>
            Type
            <select
              value={discountType}
              onChange={(e) =>
                setDiscountType(e.target.value as "percentage" | "fixed_minor")
              }
            >
              <option value="percentage">Percentage (bps: 1000 = 10%)</option>
              <option value="fixed_minor">Fixed INR (paise)</option>
            </select>
          </label>
          <label style={{ display: "grid", gap: "0.2rem", fontSize: "0.8rem" }}>
            Value
            <input
              type="number"
              min="1"
              value={discountValue}
              onChange={(e) => setDiscountValue(e.target.value)}
              required
            />
          </label>
          <label style={{ display: "grid", gap: "0.2rem", fontSize: "0.8rem" }}>
            Expiry Date
            <input
              type="date"
              value={validUntil}
              onChange={(e) => setValidUntil(e.target.value)}
            />
          </label>
          <label style={{ display: "grid", gap: "0.2rem", fontSize: "0.8rem" }}>
            Total Limit
            <input
              type="number"
              min="1"
              value={totalLimit}
              onChange={(e) => setTotalLimit(e.target.value)}
              placeholder="Unlimited"
            />
          </label>
          <label style={{ display: "grid", gap: "0.2rem", fontSize: "0.8rem" }}>
            Per-Customer
            <input
              type="number"
              min="1"
              value={perCustomerLimit}
              onChange={(e) => setPerCustomerLimit(e.target.value)}
            />
          </label>
          <button
            className="button"
            type="submit"
            disabled={busy || !data.migrated}
          >
            Create Coupon
          </button>
        </form>

        {data.coupons.length > 0 && (
          <table
            style={{ width: "100%", marginTop: "0.75rem", fontSize: "0.82rem" }}
          >
            <thead>
              <tr>
                <th style={{ textAlign: "left" }}>Code</th>
                <th>Type</th>
                <th>Value</th>
                <th>Used</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {data.coupons.map((c) => (
                <tr key={c.id}>
                  <td>
                    <code>{c.code}</code>
                  </td>
                  <td>{c.discount_type}</td>
                  <td>{c.discount_value}</td>
                  <td>
                    {c.redeemed_count} / {c.total_redemption_limit ?? "∞"}
                  </td>
                  <td>{c.is_active ? "Active" : "Inactive"}</td>
                  <td>
                    <button
                      type="button"
                      className="button outline"
                      disabled={busy}
                      onClick={() =>
                        void postAdmin(
                          {
                            action: "toggle_coupon",
                            couponId: c.id,
                            isActive: !c.is_active,
                          },
                          `Coupon ${c.code} ${c.is_active ? "deactivated" : "activated"}.`,
                        )
                      }
                    >
                      {c.is_active ? "Deactivate" : "Activate"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* External Provider Cost Tracker */}
      <div style={{ marginTop: "1.25rem" }}>
        <h4>External Provider Cost Tracker</h4>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void postAdmin(
              {
                action: "add_provider_cost",
                providerName,
                costType: "fixed_platform_monthly",
                amountMinor: Math.round(Number(costAmount) * 100),
                billingMonth: costMonth,
                currency: "INR",
              },
              "Provider cost entry recorded.",
            );
            setCostAmount("");
          }}
          style={{
            display: "flex",
            gap: "0.6rem",
            flexWrap: "wrap",
            alignItems: "end",
          }}
        >
          <label style={{ display: "grid", gap: "0.2rem", fontSize: "0.8rem" }}>
            Provider
            <input
              value={providerName}
              onChange={(e) => setProviderName(e.target.value)}
              required
            />
          </label>
          <label style={{ display: "grid", gap: "0.2rem", fontSize: "0.8rem" }}>
            Amount (INR)
            <input
              type="number"
              min="0"
              step="0.01"
              value={costAmount}
              onChange={(e) => setCostAmount(e.target.value)}
              required
            />
          </label>
          <label style={{ display: "grid", gap: "0.2rem", fontSize: "0.8rem" }}>
            Month
            <input
              type="date"
              value={costMonth}
              onChange={(e) => setCostMonth(e.target.value)}
              required
            />
          </label>
          <button
            className="button"
            type="submit"
            disabled={busy || !data.migrated}
          >
            Log Cost
          </button>
        </form>
      </div>

      {/* Ruth AI Credit & Spend-Protection Configuration */}
      <div
        style={{
          marginTop: "1.25rem",
          padding: "0.9rem",
          borderRadius: "8px",
          border: "1px solid #b9ce9d",
          background: "#edf2e3",
        }}
      >
        <h4 style={{ marginTop: 0 }}>Ruth AI Credit Configuration</h4>
        <p style={{ fontSize: "0.84rem", margin: 0 }}>
          Text-only internal operational assistant available across Starter,
          Professional, Premium, and Enterprise. Complimentary monthly credits,
          add-on pack prices, pilot unlimited grants, emergency spending caps,
          and staff/property/platform rate limits are stored in{" "}
          <code>ruth_ai_plan_allowances</code> &amp;{" "}
          <code>ruth_ai_credit_wallets</code>. Customer credits remain strictly
          separate from internal provider token costs (
          <code>ruth_ai_provider_usage</code>). Unapproved allowances default to{" "}
          <strong>0 (unpublished)</strong>.
        </p>
      </div>
    </section>
  );
}
