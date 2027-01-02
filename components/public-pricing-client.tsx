"use client";

import Link from "next/link";
import { useState } from "react";
import type {
  PublicAddonCatalogueItem,
  PublicPlanCatalogueItem,
} from "../lib/billing/service";

const CYCLE_MONTHS = {
  monthly: 1,
  quarterly: 3,
  half_yearly: 6,
  annual: 12,
} as const;

type Cycle = keyof typeof CYCLE_MONTHS;

const SLABS = [
  { key: "1-10", label: "1–10 rooms" },
  { key: "11-20", label: "11–20 rooms" },
  { key: "21-50", label: "21–50 rooms" },
  { key: "51-100", label: "51–100 rooms" },
] as const;

const PLAN_HIGHLIGHTS: Record<string, string[]> = {
  starter: [
    "PMS and front desk",
    "Direct Booking Engine",
    "Property & room management",
    "Reservations & Guest CRM",
    "Inventory & rate management",
    "Accounting & GST invoicing",
    "Payments & refunds",
    "Housekeeping & maintenance",
    "Staff management & basic reports",
  ],
  professional: [
    "Everything in Starter, plus:",
    "Channel Manager",
    "OTA connectivity & mapping",
    "OTA reservation synchronization",
    "OTA reconciliation",
    "Distribution management",
  ],
  premium: [
    "Everything in Professional, plus:",
    "Restaurant POS",
    "Resort Activities & Banquets",
    "QR Guest Services",
    "Group Bookings & Corporate Ledger",
    "Advanced Revenue Management",
    "Dynamic Pricing",
    "Loyalty, Promotions & Marketing",
  ],
};

function formatInr(minor: bigint): string {
  const rupees = Number(minor) / 100;
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: minor % BigInt(100) === BigInt(0) ? 0 : 2,
  }).format(rupees);
}

export function PublicPricingClient({
  plans,
  addons = [],
  compact = false,
}: {
  plans: PublicPlanCatalogueItem[];
  addons?: PublicAddonCatalogueItem[];
  compact?: boolean;
}) {
  const [slabKey, setSlabKey] = useState<string>("1-10");
  const [cycle, setCycle] = useState<Cycle>("monthly");

  const corePlans = plans.filter((p) => !p.isEnterprise).slice(0, 3);
  const enterprisePlan = plans.find((p) => p.isEnterprise);
  const months = CYCLE_MONTHS[cycle];
  const publishedAddons = addons.filter(
    (a) => a.status === "active" && a.priceMinor !== null,
  );

  return (
    <div className="sp-pricing-wrap">
      <div
        className="sp-pricing-controls"
        role="region"
        aria-label="Pricing filters"
      >
        <div className="sp-pill-group" role="group" aria-label="Room capacity">
          {SLABS.map((s) => (
            <button
              key={s.key}
              type="button"
              className={slabKey === s.key ? "sp-pill active" : "sp-pill"}
              aria-pressed={slabKey === s.key}
              onClick={() => setSlabKey(s.key)}
            >
              {s.label}
            </button>
          ))}
        </div>

        <div className="sp-pill-group" role="group" aria-label="Billing cycle">
          {(
            [
              ["monthly", "Monthly"],
              ["quarterly", "Quarterly"],
              ["half_yearly", "Half-Yearly"],
              ["annual", "Annual"],
            ] as const
          ).map(([val, label]) => (
            <button
              key={val}
              type="button"
              className={cycle === val ? "sp-pill active" : "sp-pill"}
              aria-pressed={cycle === val}
              onClick={() => setCycle(val)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Exactly three main pricing cards — ALL using the same cream background (#edf2e3) */}
      <div className="pricing-grid sp-three-cards">
        {corePlans.map((plan) => {
          const slab =
            plan.slabs.find((s) => s.slabKey === slabKey) ?? plan.slabs[0];
          const monthlyMinor = slab
            ? BigInt(slab.monthlyPriceMinor)
            : BigInt(0);
          const discountBps =
            cycle === "quarterly"
              ? plan.quarterlyDiscountBps
              : cycle === "half_yearly"
                ? plan.halfYearlyDiscountBps
                : cycle === "annual"
                  ? plan.annualDiscountBps
                  : 0;
          const periodRaw = monthlyMinor * BigInt(months);
          const discountMinor =
            (periodRaw * BigInt(discountBps) + BigInt(5000)) / BigInt(10000);
          const periodTotal = periodRaw - discountMinor;
          const effectiveMonthly =
            (periodTotal + BigInt(Math.floor(months / 2))) / BigInt(months);
          const gstNote = `GST (${(plan.gstRateBps / 100).toFixed(0)}%) extra`;
          const highlights = PLAN_HIGHLIGHTS[plan.id] ?? [];

          return (
            <article className="price-card sp-cream-card" key={plan.id}>
              <div className="sp-card-top">
                <h2>{plan.name}</h2>
                {plan.isRecommended && (
                  <span className="sp-rec-badge">
                    {plan.badgeLabel || "Recommended"}
                  </span>
                )}
              </div>
              <p className="sp-card-desc">{plan.description}</p>
              <div className="sp-price-block">
                <strong>{formatInr(effectiveMonthly)}</strong>
                <span className="sp-price-unit">/ month</span>
              </div>
              <p className="sp-price-meta">
                {months > 1
                  ? `${formatInr(periodTotal)} billed ${cycle.replace("_", "-")} · `
                  : ""}
                {slab ? slab.label : ""} · {gstNote}
              </p>
              <ul className="pub-plan-list">
                {highlights.map((h) => (
                  <li key={h}>{h}</li>
                ))}
              </ul>
              <div className="sp-card-cta">
                <Link
                  href={`/register?plan=${encodeURIComponent(plan.id)}&slab=${encodeURIComponent(slabKey)}&cycle=${encodeURIComponent(cycle)}`}
                  className="button"
                >
                  Start {plan.trialDays}-day free trial
                </Link>
              </div>
            </article>
          );
        })}
      </div>

      {/* Enterprise horizontal banner BELOW the three cards */}
      <section className="sp-enterprise-banner" aria-label="Enterprise plan">
        <div className="sp-enterprise-copy">
          <p className="eyebrow">ENTERPRISE</p>
          <h3>
            {enterprisePlan?.name ?? "Enterprise"} — More than 100 rooms or
            multiple properties?
          </h3>
          <p>
            {enterprisePlan?.description ||
              "Everything in Premium plus multi-property management, central reservations, multi-currency controls, hotel chain governance, and tailored agreements."}
          </p>
        </div>
        <div className="sp-enterprise-action">
          <Link href="/contact?topic=enterprise" className="button">
            Contact Sales
          </Link>
        </div>
      </section>

      {!compact && publishedAddons.length > 0 && (
        <section className="sp-addons-preview" aria-label="Available add-ons">
          <h3>Optional Add-ons</h3>
          <div className="sp-addons-grid">
            {publishedAddons.map((addon) => (
              <div className="sp-addon-card" key={addon.code}>
                <strong>{addon.name}</strong>
                <p>{addon.description}</p>
                <span>
                  {formatInr(BigInt(addon.priceMinor!))} /{" "}
                  {addon.billingFrequency.replace("_", " ")} (GST extra)
                </span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
