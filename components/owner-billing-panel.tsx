"use client";

import { useEffect, useState } from "react";
import type { PublishedPricingCatalogue } from "../lib/billing/service";

interface QuoteSummary {
  baseSubscriptionMinor: string;
  recurringAddonsMinor: string;
  oneTimeChargesMinor: string;
  subtotalMinor: string;
  couponDiscountMinor: string;
  taxableMinor: string;
  gstRateBps: number;
  taxMinor: string;
  totalPayableMinor: string;
  couponStatus: {
    valid: boolean;
    reason?: string;
    discountMinor: string;
  } | null;
}

interface BillingState {
  migrated: boolean;
  propertyId: string;
  canManageBilling: boolean;
  livePaymentsEnabled: boolean;
  currentRoomCount: number;
  subscription: {
    plan_id: string;
    plan_name: string;
    status: string;
    room_slab_key?: string;
    room_limit?: number;
    billing_cycle?: string;
    auto_renew?: boolean;
    renews_at?: string | null;
    billing_company_name?: string | null;
    billing_gstin?: string | null;
    billing_address?: string | null;
    billing_email?: string | null;
  } | null;
  activeAddons: Array<{ id: string; addon_code: string; status: string }>;
  invoices: Array<{
    id: string;
    invoice_number: string;
    status: string;
    total_minor: string;
    coupon_code: string | null;
    created_at: string;
  }>;
  catalogue: PublishedPricingCatalogue;
}

function inr(minor: string | number | bigint | undefined): string {
  const n = Number(minor ?? 0) / 100;
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: Number(minor ?? 0) % 100 === 0 ? 0 : 2,
  }).format(n);
}

export function OwnerBillingPanel({ propertyId }: { propertyId?: string }) {
  const [state, setState] = useState<BillingState | null>(null);
  const [planId, setPlanId] = useState("professional");
  const [slabKey, setSlabKey] = useState("1-10");
  const [billingCycle, setBillingCycle] = useState<
    "monthly" | "quarterly" | "half_yearly" | "annual"
  >("monthly");
  const [selectedAddons, setSelectedAddons] = useState<string[]>([]);
  const [couponInput, setCouponInput] = useState("");
  const [appliedCoupon, setAppliedCoupon] = useState<string | null>(null);
  const [quote, setQuote] = useState<QuoteSummary | null>(null);
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const q = propertyId ? `?propertyId=${encodeURIComponent(propertyId)}` : "";
    fetch(`/api/workspace/billing${q}`)
      .then((r) => (r.ok ? (r.json() as Promise<BillingState>) : null))
      .then((d) => {
        if (active && d) {
          setState(d);
          if (
            d.subscription?.plan_id &&
            d.subscription.plan_id !== "enterprise"
          ) {
            setPlanId(d.subscription.plan_id);
          }
          if (d.subscription?.room_slab_key) {
            setSlabKey(d.subscription.room_slab_key);
          }
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [propertyId]);

  useEffect(() => {
    if (!state) return;
    let active = true;
    fetch("/api/workspace/billing", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "preview_quote",
        propertyId: state.propertyId,
        planId,
        roomSlabKey: slabKey,
        billingCycle,
        addonCodes: selectedAddons,
        couponCode: appliedCoupon,
      }),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { quote?: QuoteSummary } | null) => {
        if (active && d?.quote) setQuote(d.quote);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [state, planId, slabKey, billingCycle, selectedAddons, appliedCoupon]);

  if (!state) return null;

  const corePlans = state.catalogue.plans.filter((p) => !p.isEnterprise);
  const activeAddons = state.catalogue.addons.filter(
    (a) => a.status === "active" && a.priceMinor !== null,
  );

  async function placeOrder() {
    if (!state) return;
    setBusy(true);
    setStatusMsg(null);
    try {
      const res = await fetch("/api/workspace/billing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "checkout",
          propertyId: state.propertyId,
          planId,
          roomSlabKey: slabKey,
          billingCycle,
          addonCodes: selectedAddons,
          couponCode: appliedCoupon,
          idempotencyKey: `chk_${state.propertyId}_${Date.now()}`,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        error?: string;
        invoice?: { invoice_number?: string };
      };
      if (!res.ok) {
        setStatusMsg(json.error || "Could not create checkout order.");
        return;
      }
      setStatusMsg(
        `Order & draft invoice ${json.invoice?.invoice_number ?? ""} created (live gateway pending approval).`,
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card" style={{ padding: "1.25rem", marginTop: "1rem" }}>
      <h3 style={{ marginTop: 0 }}>My Subscription, Add-on Store & Checkout</h3>
      {state.subscription && (
        <div
          style={{
            display: "flex",
            gap: "1.5rem",
            flexWrap: "wrap",
            padding: "0.75rem 1rem",
            borderRadius: "8px",
            background: "#edf2e3",
            border: "1px solid #b9ce9d",
            marginBottom: "1rem",
            fontSize: "0.88rem",
          }}
        >
          <span>
            <strong>Plan:</strong> {state.subscription.plan_name}
          </span>
          <span>
            <strong>Status:</strong> {state.subscription.status}
          </span>
          <span>
            <strong>Rooms:</strong> {state.currentRoomCount} /{" "}
            {state.subscription.room_limit ?? "—"}
          </span>
          {state.subscription.renews_at && (
            <span>
              <strong>Renews:</strong>{" "}
              {new Date(state.subscription.renews_at).toLocaleDateString()}
            </span>
          )}
        </div>
      )}

      {statusMsg && (
        <div
          role="status"
          style={{
            padding: "0.6rem 0.85rem",
            borderRadius: "6px",
            background: "rgba(22,163,74,0.1)",
            marginBottom: "0.9rem",
            fontSize: "0.85rem",
          }}
        >
          {statusMsg}
        </div>
      )}

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))",
          gap: "1.25rem",
        }}
      >
        <div>
          <h4>Configure Plan & Add-ons</h4>
          <div style={{ display: "grid", gap: "0.65rem" }}>
            <label
              style={{ display: "grid", gap: "0.2rem", fontSize: "0.85rem" }}
            >
              Plan
              <select
                value={planId}
                onChange={(e) => setPlanId(e.target.value)}
              >
                {corePlans.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
            <label
              style={{ display: "grid", gap: "0.2rem", fontSize: "0.85rem" }}
            >
              Room Capacity
              <select
                value={slabKey}
                onChange={(e) => setSlabKey(e.target.value)}
              >
                <option value="1-10">1–10 rooms</option>
                <option value="11-20">11–20 rooms</option>
                <option value="21-50">21–50 rooms</option>
                <option value="51-100">51–100 rooms</option>
              </select>
            </label>
            <label
              style={{ display: "grid", gap: "0.2rem", fontSize: "0.85rem" }}
            >
              Billing Cycle
              <select
                value={billingCycle}
                onChange={(e) =>
                  setBillingCycle(
                    e.target.value as
                      "monthly" | "quarterly" | "half_yearly" | "annual",
                  )
                }
              >
                <option value="monthly">Monthly</option>
                <option value="quarterly">Quarterly</option>
                <option value="half_yearly">Half-Yearly</option>
                <option value="annual">Annual</option>
              </select>
            </label>
          </div>

          {activeAddons.length > 0 && (
            <div style={{ marginTop: "0.9rem" }}>
              <strong style={{ fontSize: "0.85rem" }}>Add-on Store</strong>
              <div
                style={{ display: "grid", gap: "0.4rem", marginTop: "0.35rem" }}
              >
                {activeAddons.map((addon) => {
                  const included = addon.includedInPlanIds.includes(planId);
                  return (
                    <label
                      key={addon.code}
                      style={{
                        display: "flex",
                        gap: "0.5rem",
                        alignItems: "center",
                        fontSize: "0.82rem",
                      }}
                    >
                      <input
                        type="checkbox"
                        disabled={included}
                        checked={
                          included || selectedAddons.includes(addon.code)
                        }
                        onChange={(e) =>
                          setSelectedAddons((prev) =>
                            e.target.checked
                              ? [...prev, addon.code]
                              : prev.filter((c) => c !== addon.code),
                          )
                        }
                      />
                      <span>
                        {addon.name}{" "}
                        {included ? (
                          <em>(Included)</em>
                        ) : (
                          `— ${inr(addon.priceMinor!)}`
                        )}
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          {/* Apply Coupon */}
          <div
            style={{
              marginTop: "1rem",
              display: "flex",
              gap: "0.4rem",
              alignItems: "end",
            }}
          >
            <label
              style={{
                display: "grid",
                gap: "0.2rem",
                fontSize: "0.85rem",
                flex: 1,
              }}
            >
              Coupon Code
              <input
                value={couponInput}
                onChange={(e) => setCouponInput(e.target.value)}
                placeholder="Enter coupon code"
              />
            </label>
            <button
              type="button"
              className="button outline"
              onClick={() =>
                setAppliedCoupon(couponInput.trim().toUpperCase() || null)
              }
            >
              Apply Coupon
            </button>
            {appliedCoupon && (
              <button
                type="button"
                className="button outline"
                onClick={() => {
                  setAppliedCoupon(null);
                  setCouponInput("");
                }}
              >
                Remove
              </button>
            )}
          </div>
          {quote?.couponStatus && !quote.couponStatus.valid && (
            <p
              style={{
                fontSize: "0.8rem",
                color: "#b91c1c",
                marginTop: "0.3rem",
              }}
            >
              {quote.couponStatus.reason}
            </p>
          )}
        </div>

        {/* Itemized Order Summary */}
        <div
          style={{
            border: "1px solid var(--line, #d9dfd6)",
            borderRadius: "8px",
            padding: "1rem",
          }}
        >
          <h4 style={{ marginTop: 0 }}>Order Summary</h4>
          {quote ? (
            <dl
              style={{
                display: "grid",
                gridTemplateColumns: "1fr auto",
                gap: "0.4rem 1rem",
                fontSize: "0.86rem",
              }}
            >
              <dt>Base subscription</dt>
              <dd>{inr(quote.baseSubscriptionMinor)}</dd>
              <dt>Selected add-ons</dt>
              <dd>{inr(quote.recurringAddonsMinor)}</dd>
              <dt>One-time charges</dt>
              <dd>{inr(quote.oneTimeChargesMinor)}</dd>
              <dt>Subtotal</dt>
              <dd>{inr(quote.subtotalMinor)}</dd>
              <dt>Coupon discount</dt>
              <dd>-{inr(quote.couponDiscountMinor)}</dd>
              <dt>Taxable amount</dt>
              <dd>{inr(quote.taxableMinor)}</dd>
              <dt>GST ({(quote.gstRateBps / 100).toFixed(0)}%)</dt>
              <dd>{inr(quote.taxMinor)}</dd>
              <dt style={{ fontWeight: 700 }}>Final payable amount</dt>
              <dd style={{ fontWeight: 700 }}>
                {inr(quote.totalPayableMinor)}
              </dd>
            </dl>
          ) : (
            <p style={{ fontSize: "0.85rem", color: "var(--muted, #556)" }}>
              Calculating quote…
            </p>
          )}
          <button
            type="button"
            className="button"
            style={{ width: "100%", marginTop: "0.75rem" }}
            disabled={busy || !state.canManageBilling || !state.migrated}
            onClick={() => void placeOrder()}
          >
            {busy
              ? "Creating order…"
              : state.livePaymentsEnabled
                ? "Proceed to Payment"
                : "Create Order & Invoice (Sandbox/Offline)"}
          </button>
          <p
            style={{
              fontSize: "0.75rem",
              color: "var(--muted, #556)",
              marginTop: "0.4rem",
            }}
          >
            All amounts calculated and verified server-side.
          </p>
        </div>
      </div>

      {/* Invoice History */}
      {state.invoices.length > 0 && (
        <div style={{ marginTop: "1.25rem" }}>
          <h4>Invoices & Billing History</h4>
          <table style={{ width: "100%", fontSize: "0.84rem" }}>
            <thead>
              <tr>
                <th style={{ textAlign: "left" }}>Invoice #</th>
                <th>Status</th>
                <th>Total</th>
                <th>Coupon</th>
                <th>Download</th>
              </tr>
            </thead>
            <tbody>
              {state.invoices.map((inv) => (
                <tr key={inv.id}>
                  <td>
                    <code>{inv.invoice_number}</code>
                  </td>
                  <td>{inv.status}</td>
                  <td>{inr(inv.total_minor)}</td>
                  <td>{inv.coupon_code || "—"}</td>
                  <td>
                    <a
                      href={`/api/workspace/billing/invoice/${inv.id}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      View / Print GST Invoice
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
