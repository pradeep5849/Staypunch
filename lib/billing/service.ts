import { randomBytes } from "node:crypto";
import type { PoolClient } from "pg";
import {
  MODULE_ENTITLEMENT_MATRIX,
  type PlanId,
  planIncludesModule,
} from "./entitlements";
import {
  APPROVED_ROOM_SLABS,
  BILLING_CYCLE_MONTHS,
  type BillingCycle,
  calculateSubscriptionQuote,
  type CouponRule,
  formatInrMinor,
  type OrderAddonItem,
} from "./pricing-engine";
import { HttpError } from "../security";

export interface PublicPlanSlab {
  slabKey: string;
  label: string;
  minRooms: number;
  maxRooms: number;
  monthlyPriceMinor: string;
  currency: string;
}

export interface PublicPlanCatalogueItem {
  id: PlanId;
  name: string;
  description: string;
  isRecommended: boolean;
  isEnterprise: boolean;
  badgeLabel: string | null;
  trialDays: number;
  gstRateBps: number;
  quarterlyDiscountBps: number;
  halfYearlyDiscountBps: number;
  annualDiscountBps: number;
  features: string[];
  slabs: PublicPlanSlab[];
}

export interface PublicAddonCatalogueItem {
  code: string;
  name: string;
  description: string;
  moduleId: string | null;
  chargeType: "recurring" | "one_time" | "usage";
  billingFrequency: string;
  priceMinor: string | null;
  currency: string;
  eligiblePlanIds: string[];
  includedInPlanIds: string[];
  requiresProviderActivation: boolean;
  taxRateBps: number;
  status: "draft" | "coming_soon" | "unavailable" | "active";
}

export interface PublishedPricingCatalogue {
  migrated: boolean;
  plans: PublicPlanCatalogueItem[];
  addons: PublicAddonCatalogueItem[];
  matrix: typeof MODULE_ENTITLEMENT_MATRIX;
}

export async function isCommercialBillingMigrated(
  db: PoolClient,
): Promise<boolean> {
  const res = await db.query<{ c: string }>(
    `SELECT count(*)::text AS c FROM information_schema.tables
     WHERE table_schema = 'public'
       AND table_name IN ('plan_room_slabs','billing_addons','billing_coupons','subscription_orders')`,
  );
  return Number(res.rows[0]?.c ?? "0") === 4;
}

export function getFallbackPublishedCatalogue(): PublishedPricingCatalogue {
  const planDefs: Array<{
    id: PlanId;
    name: string;
    description: string;
    isRecommended: boolean;
    isEnterprise: boolean;
    badgeLabel: string | null;
  }> = [
    {
      id: "starter",
      name: "Starter",
      description:
        "PMS, direct booking engine, GST invoicing, and daily operations.",
      isRecommended: false,
      isEnterprise: false,
      badgeLabel: null,
    },
    {
      id: "professional",
      name: "Professional",
      description:
        "Everything in Starter plus Channel Manager, OTA sync, and reconciliation.",
      isRecommended: true,
      isEnterprise: false,
      badgeLabel: "Most Popular",
    },
    {
      id: "premium",
      name: "Premium",
      description:
        "Everything in Professional plus POS, activities, banquets, revenue & growth.",
      isRecommended: false,
      isEnterprise: false,
      badgeLabel: null,
    },
    {
      id: "enterprise",
      name: "Enterprise",
      description:
        "Multi-property, central reservations, chain controls, and tailored agreements.",
      isRecommended: false,
      isEnterprise: true,
      badgeLabel: null,
    },
  ];

  const plans: PublicPlanCatalogueItem[] = planDefs.map((p) => ({
    ...p,
    trialDays: 14,
    gstRateBps: 1800,
    quarterlyDiscountBps: 0,
    halfYearlyDiscountBps: 0,
    annualDiscountBps: 0,
    features: MODULE_ENTITLEMENT_MATRIX.filter((m) =>
      planIncludesModule(p.id, m.moduleId),
    ).map((m) => m.moduleId),
    slabs:
      p.id === "enterprise"
        ? []
        : APPROVED_ROOM_SLABS[p.id].map((s) => ({
            slabKey: s.slabKey,
            label: s.label,
            minRooms: s.minRooms,
            maxRooms: s.maxRooms,
            monthlyPriceMinor: s.monthlyPriceMinor.toString(),
            currency: s.currency,
          })),
  }));

  return {
    migrated: false,
    plans,
    addons: [],
    matrix: MODULE_ENTITLEMENT_MATRIX,
  };
}

/**
 * Single authoritative published pricing catalogue consumed by:
 * - Public homepage & /pricing page
 * - Hotel owner subscription checkout & add-on store
 * - API quote calculations
 */
export async function getPublishedPricingCatalogue(
  db: PoolClient,
): Promise<PublishedPricingCatalogue> {
  const migrated = await isCommercialBillingMigrated(db);
  if (!migrated) return getFallbackPublishedCatalogue();

  const planRows = (
    await db.query(
      `SELECT id, name, description, trial_days, is_recommended, is_enterprise,
              badge_label, gst_rate_bps, quarterly_discount_bps,
              half_yearly_discount_bps, annual_discount_bps, features
       FROM plans
       WHERE is_public = true AND is_active = true AND status = 'published'
       ORDER BY display_order ASC, id ASC`,
    )
  ).rows;

  const slabRows = (
    await db.query(
      `SELECT plan_id, slab_key, label, min_rooms, max_rooms, monthly_price_minor::text, currency
       FROM plan_room_slabs
       WHERE is_active = true
       ORDER BY min_rooms ASC`,
    )
  ).rows;

  const addonRows = (
    await db.query(
      `SELECT code, name, description, module_id, charge_type, billing_frequency,
              price_minor::text, currency, eligible_plan_ids, included_in_plan_ids,
              requires_provider_activation, tax_rate_bps, status
       FROM billing_addons
       WHERE status IN ('active','coming_soon')
       ORDER BY display_order ASC, name ASC`,
    )
  ).rows;

  const plans: PublicPlanCatalogueItem[] = planRows.map((p) => ({
    id: p.id as PlanId,
    name: String(p.name),
    description: String(p.description ?? ""),
    isRecommended: Boolean(p.is_recommended),
    isEnterprise: Boolean(p.is_enterprise),
    badgeLabel: p.badge_label ? String(p.badge_label) : null,
    trialDays: Number(p.trial_days ?? 14),
    gstRateBps: Number(p.gst_rate_bps ?? 1800),
    quarterlyDiscountBps: Number(p.quarterly_discount_bps ?? 0),
    halfYearlyDiscountBps: Number(p.half_yearly_discount_bps ?? 0),
    annualDiscountBps: Number(p.annual_discount_bps ?? 0),
    features: Array.isArray(p.features) ? p.features.map(String) : [],
    slabs: slabRows
      .filter((s) => s.plan_id === p.id)
      .map((s) => ({
        slabKey: String(s.slab_key),
        label: String(s.label),
        minRooms: Number(s.min_rooms),
        maxRooms: Number(s.max_rooms),
        monthlyPriceMinor: String(s.monthly_price_minor),
        currency: String(s.currency ?? "INR"),
      })),
  }));

  const addons: PublicAddonCatalogueItem[] = addonRows.map((a) => ({
    code: String(a.code),
    name: String(a.name),
    description: String(a.description ?? ""),
    moduleId: a.module_id ? String(a.module_id) : null,
    chargeType: a.charge_type as "recurring" | "one_time" | "usage",
    billingFrequency: String(a.billing_frequency),
    priceMinor: a.price_minor !== null ? String(a.price_minor) : null,
    currency: String(a.currency ?? "INR"),
    eligiblePlanIds: Array.isArray(a.eligible_plan_ids)
      ? a.eligible_plan_ids.map(String)
      : [],
    includedInPlanIds: Array.isArray(a.included_in_plan_ids)
      ? a.included_in_plan_ids.map(String)
      : [],
    requiresProviderActivation: Boolean(a.requires_provider_activation),
    taxRateBps: Number(a.tax_rate_bps ?? 1800),
    status: a.status as "draft" | "coming_soon" | "unavailable" | "active",
  }));

  return {
    migrated: true,
    plans: plans.length ? plans : getFallbackPublishedCatalogue().plans,
    addons,
    matrix: MODULE_ENTITLEMENT_MATRIX,
  };
}

function rowToCouponRule(row: Record<string, unknown>): CouponRule {
  return {
    code: String(row.code),
    discountType: row.discount_type as "percentage" | "fixed_minor",
    discountValue: BigInt(String(row.discount_value)),
    applicablePlanIds: Array.isArray(row.applicable_plan_ids)
      ? row.applicable_plan_ids.map(String)
      : [],
    applicableSlabKeys: Array.isArray(row.applicable_slab_keys)
      ? row.applicable_slab_keys.map(String)
      : [],
    applicableAddonCodes: Array.isArray(row.applicable_addon_codes)
      ? row.applicable_addon_codes.map(String)
      : [],
    applicableBillingCycles: Array.isArray(row.applicable_billing_cycles)
      ? row.applicable_billing_cycles.map(String)
      : [],
    firstPurchaseOnly: Boolean(row.first_purchase_only),
    renewalOnly: Boolean(row.renewal_only),
    targetPropertyId: row.target_property_id
      ? String(row.target_property_id)
      : null,
    minPurchaseMinor: BigInt(String(row.min_purchase_minor ?? 0)),
    maxDiscountMinor:
      row.max_discount_minor !== null && row.max_discount_minor !== undefined
        ? BigInt(String(row.max_discount_minor))
        : null,
    validFrom: row.valid_from ? new Date(String(row.valid_from)) : null,
    validUntil: row.valid_until ? new Date(String(row.valid_until)) : null,
    totalRedemptionLimit:
      row.total_redemption_limit !== null &&
      row.total_redemption_limit !== undefined
        ? Number(row.total_redemption_limit)
        : null,
    perCustomerLimit: Number(row.per_customer_limit ?? 1),
    redeemedCount: Number(row.redeemed_count ?? 0),
    isActive: Boolean(row.is_active),
  };
}

export async function buildAuthoritativeQuote(
  db: PoolClient,
  input: {
    propertyId?: string;
    planId: string;
    roomSlabKey: string;
    billingCycle: BillingCycle;
    addonCodes?: string[];
    couponCode?: string | null;
    isRenewal?: boolean;
    prorationCreditMinor?: bigint;
    lockCouponRow?: boolean;
  },
) {
  if (input.planId === "enterprise") {
    throw new HttpError(
      400,
      "Enterprise plans use tailored quotations. Please contact sales.",
    );
  }
  const catalogue = await getPublishedPricingCatalogue(db);
  const plan = catalogue.plans.find((p) => p.id === input.planId);
  if (!plan) throw new HttpError(404, `Plan '${input.planId}' not found`);
  const slab = plan.slabs.find((s) => s.slabKey === input.roomSlabKey);
  if (!slab) {
    throw new HttpError(
      400,
      `Room slab '${input.roomSlabKey}' is not available for ${plan.name}. Properties above 100 rooms require Enterprise.`,
    );
  }

  const cycleDiscountBps =
    input.billingCycle === "quarterly"
      ? plan.quarterlyDiscountBps
      : input.billingCycle === "half_yearly"
        ? plan.halfYearlyDiscountBps
        : input.billingCycle === "annual"
          ? plan.annualDiscountBps
          : 0;

  const requestedAddons = Array.from(new Set(input.addonCodes ?? []));
  const addonItems: OrderAddonItem[] = [];
  if (requestedAddons.length > 0 && catalogue.migrated) {
    for (const code of requestedAddons) {
      const addon = catalogue.addons.find((a) => a.code === code);
      if (!addon) {
        throw new HttpError(400, `Add-on '${code}' is not available.`);
      }
      if (addon.status !== "active" || addon.priceMinor === null) {
        throw new HttpError(
          400,
          `Add-on '${addon.name}' is not published for purchase yet.`,
        );
      }
      if (addon.includedInPlanIds.includes(plan.id)) {
        // Already included in plan — prevent duplicate billing!
        continue;
      }
      if (!addon.eligiblePlanIds.includes(plan.id)) {
        throw new HttpError(
          400,
          `Add-on '${addon.name}' is not eligible for the ${plan.name} plan.`,
        );
      }
      addonItems.push({
        code: addon.code,
        name: addon.name,
        chargeType: addon.chargeType,
        unitPriceMinor: BigInt(addon.priceMinor),
        quantity: 1,
      });
    }
  }

  let couponRule: CouponRule | null = null;
  let couponId: string | null = null;
  let customerRedemptions = 0;
  let isFirstPurchase = true;

  if (input.couponCode && input.couponCode.trim().length > 0) {
    if (!catalogue.migrated) {
      throw new HttpError(400, "Coupon validation requires billing migration.");
    }
    const normalized = input.couponCode.trim().toUpperCase();
    const lockSql = input.lockCouponRow ? "FOR UPDATE" : "";
    const cRes = await db.query(
      `SELECT * FROM billing_coupons WHERE code = $1 ${lockSql}`,
      [normalized],
    );
    if (!cRes.rows[0]) {
      return {
        plan,
        slab,
        couponId: null,
        quote: {
          ...calculateSubscriptionQuote({
            planId: plan.id,
            planName: plan.name,
            slabKey: slab.slabKey,
            monthlyPriceMinor: BigInt(slab.monthlyPriceMinor),
            billingCycle: input.billingCycle,
            cycleDiscountBps,
            addons: addonItems,
            prorationCreditMinor: input.prorationCreditMinor,
            gstRateBps: plan.gstRateBps,
          }),
          couponStatus: {
            valid: false,
            reason: `Coupon code '${normalized}' was not found.`,
            discountMinor: BigInt(0),
          },
        },
      };
    }
    couponId = String(cRes.rows[0].id);
    couponRule = rowToCouponRule(cRes.rows[0]);

    if (input.propertyId) {
      const usageRes = await db.query<{ c: string }>(
        "SELECT count(*)::text AS c FROM coupon_redemptions WHERE coupon_id=$1 AND property_id=$2",
        [couponId, input.propertyId],
      );
      customerRedemptions = Number(usageRes.rows[0]?.c ?? "0");
      const paidRes = await db.query<{ c: string }>(
        "SELECT count(*)::text AS c FROM subscription_orders WHERE property_id=$1 AND status='paid'",
        [input.propertyId],
      );
      isFirstPurchase = Number(paidRes.rows[0]?.c ?? "0") === 0;
    }
  }

  const quote = calculateSubscriptionQuote({
    planId: plan.id,
    planName: plan.name,
    slabKey: slab.slabKey,
    monthlyPriceMinor: BigInt(slab.monthlyPriceMinor),
    billingCycle: input.billingCycle,
    cycleDiscountBps,
    addons: addonItems,
    prorationCreditMinor: input.prorationCreditMinor,
    gstRateBps: plan.gstRateBps,
    coupon: couponRule,
    propertyId: input.propertyId,
    isFirstPurchase,
    isRenewal: input.isRenewal,
    customerRedemptions,
  });

  return { plan, slab, couponId, quote };
}

export async function recordBillingAudit(
  db: PoolClient,
  actorId: string | null,
  action: string,
  entityType: string,
  entityId: string,
  beforeState: unknown,
  afterState: unknown,
  reason = "",
) {
  await db.query(
    `INSERT INTO billing_audit_events(actor_id, action, entity_type, entity_id, before_state, after_state, reason)
     VALUES($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7)`,
    [
      actorId,
      action,
      entityType,
      entityId,
      beforeState ? JSON.stringify(beforeState) : null,
      afterState ? JSON.stringify(afterState) : null,
      reason,
    ],
  );
}

export async function createCheckoutOrder(
  db: PoolClient,
  input: {
    actorId: string;
    propertyId: string;
    planId: string;
    roomSlabKey: string;
    billingCycle: BillingCycle;
    addonCodes?: string[];
    couponCode?: string | null;
    idempotencyKey: string;
    orderType?:
      "new" | "renewal" | "upgrade" | "downgrade" | "addon" | "room_expansion";
  },
) {
  const existing = (
    await db.query(
      "SELECT * FROM subscription_orders WHERE property_id=$1 AND idempotency_key=$2",
      [input.propertyId, input.idempotencyKey],
    )
  ).rows[0];
  if (existing) {
    return { order: existing, idempotentReplay: true };
  }

  const { plan, slab, couponId, quote } = await buildAuthoritativeQuote(db, {
    propertyId: input.propertyId,
    planId: input.planId,
    roomSlabKey: input.roomSlabKey,
    billingCycle: input.billingCycle,
    addonCodes: input.addonCodes,
    couponCode: input.couponCode,
    isRenewal: input.orderType === "renewal",
    lockCouponRow: true,
  });

  if (input.couponCode && quote.couponStatus && !quote.couponStatus.valid) {
    throw new HttpError(400, quote.couponStatus.reason || "Invalid coupon");
  }

  const orderRow = (
    await db.query(
      `INSERT INTO subscription_orders(
         property_id, plan_id, room_slab_key, billing_cycle, order_type,
         addon_codes, coupon_code, base_amount_minor, recurring_addons_minor,
         one_time_minor, usage_minor, proration_credit_minor, discount_minor,
         taxable_minor, gst_rate_bps, tax_minor, total_payable_minor,
         currency, status, payment_method, idempotency_key, line_items, created_by
       )
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,'INR','pending','manual_pending',$18,$19::jsonb,$20)
       RETURNING *`,
      [
        input.propertyId,
        plan.id,
        slab.slabKey,
        input.billingCycle,
        input.orderType ?? "new",
        input.addonCodes ?? [],
        quote.couponStatus?.valid
          ? input.couponCode?.trim().toUpperCase()
          : null,
        quote.baseSubscriptionMinor.toString(),
        quote.recurringAddonsMinor.toString(),
        quote.oneTimeChargesMinor.toString(),
        quote.usageChargesMinor.toString(),
        quote.prorationCreditMinor.toString(),
        quote.couponDiscountMinor.toString(),
        quote.taxableMinor.toString(),
        quote.gstRateBps,
        quote.taxMinor.toString(),
        quote.totalPayableMinor.toString(),
        input.idempotencyKey,
        JSON.stringify(quote.lineItems),
        input.actorId,
      ],
    )
  ).rows[0];

  // Atomically reserve coupon redemption if applied.
  if (
    couponId &&
    quote.couponStatus?.valid &&
    quote.couponDiscountMinor > BigInt(0)
  ) {
    await db.query(
      `INSERT INTO coupon_redemptions(coupon_id, coupon_code, property_id, order_id, discount_minor, redeemed_by)
       VALUES($1,$2,$3,$4,$5,$6)`,
      [
        couponId,
        input.couponCode!.trim().toUpperCase(),
        input.propertyId,
        orderRow.id,
        quote.couponDiscountMinor.toString(),
        input.actorId,
      ],
    );
    await db.query(
      "UPDATE billing_coupons SET redeemed_count = redeemed_count + 1 WHERE id = $1",
      [couponId],
    );
  }

  // Create itemized draft/open SaaS invoice preserving historical pricing snapshot.
  const subRow = (
    await db.query<{ id: string }>(
      "SELECT id FROM subscriptions WHERE property_id=$1",
      [input.propertyId],
    )
  ).rows[0];
  let invoiceRow = null;
  if (subRow) {
    const months = BILLING_CYCLE_MONTHS[input.billingCycle];
    const start = new Date();
    const end = new Date(start);
    end.setMonth(end.getMonth() + months);
    const due = new Date(start);
    due.setDate(due.getDate() + 7);
    const invoiceNum = `SP360-${start.getFullYear()}-${randomBytes(3).toString("hex").toUpperCase()}`;
    invoiceRow = (
      await db.query(
        `INSERT INTO saas_subscription_invoices(
           property_id, subscription_id, plan_id, invoice_number,
           billing_period_start, billing_period_end, currency_code,
           subtotal_minor, discount_minor, taxable_minor, gst_rate_bps,
           tax_minor, total_minor, status, dunning_stage, due_date,
           idempotency_key, invoice_type, billing_cycle, room_slab_key,
           coupon_code, line_items, created_by
         )
         VALUES($1,$2,$3,$4,$5::date,$6::date,'INR',$7,$8,$9,$10,$11,$12,'open',0,$13::date,$14,'subscription',$15,$16,$17,$18::jsonb,$19)
         RETURNING *`,
        [
          input.propertyId,
          subRow.id,
          plan.id,
          invoiceNum,
          start.toISOString().slice(0, 10),
          end.toISOString().slice(0, 10),
          quote.subtotalMinor.toString(),
          quote.couponDiscountMinor.toString(),
          quote.taxableMinor.toString(),
          quote.gstRateBps,
          quote.taxMinor.toString(),
          quote.totalPayableMinor.toString(),
          due.toISOString().slice(0, 10),
          `order:${orderRow.id}`,
          input.billingCycle,
          slab.slabKey,
          quote.couponStatus?.valid
            ? input.couponCode!.trim().toUpperCase()
            : null,
          JSON.stringify(quote.lineItems),
          input.actorId,
        ],
      )
    ).rows[0];
  }

  return {
    order: orderRow,
    invoice: invoiceRow,
    quote,
    idempotentReplay: false,
  };
}

export async function getSuperAdminCommercialDashboard(db: PoolClient) {
  const migrated = await isCommercialBillingMigrated(db);
  const subCounts = (
    await db.query(
      `SELECT
         count(*) FILTER (WHERE status='active')::int AS active_subscriptions,
         count(*) FILTER (WHERE status='trial')::int AS trial_customers,
         count(*) FILTER (WHERE status='grace')::int AS grace_subscriptions,
         count(*) FILTER (WHERE status='suspended')::int AS suspended_subscriptions,
         count(*) FILTER (WHERE status='expired')::int AS expired_subscriptions,
         count(*) FILTER (WHERE status='cancelled')::int AS cancelled_subscriptions
       FROM subscriptions`,
    )
  ).rows[0];

  if (!migrated) {
    return {
      migrated: false,
      metrics: {
        ...subCounts,
        payingProperties: 0,
        mrrMinor: "0",
        arrMinor: "0",
        collectedRevenueMinor: "0",
        invoicedRevenueMinor: "0",
        outstandingInvoicesMinor: "0",
        discountsMinor: "0",
        refundsMinor: "0",
        providerCostsMinor: "0",
      },
      revenueByPlan: [],
      coupons: [],
      addons: [],
      enterpriseQuotes: [],
      providerCosts: [],
    };
  }

  const invAgg = (
    await db.query(
      `SELECT
         coalesce(sum(total_minor) FILTER (WHERE status='paid'), 0)::text AS collected_minor,
         coalesce(sum(total_minor) FILTER (WHERE status IN ('open','past_due','paid')), 0)::text AS invoiced_minor,
         coalesce(sum(total_minor) FILTER (WHERE status IN ('open','past_due')), 0)::text AS outstanding_minor,
         coalesce(sum(discount_minor) FILTER (WHERE status='paid'), 0)::text AS discounts_minor,
         coalesce(sum(refunded_minor), 0)::text AS refunds_minor,
         count(DISTINCT property_id) FILTER (WHERE status='paid')::int AS paying_properties
       FROM saas_subscription_invoices`,
    )
  ).rows[0];

  const mrrRow = (
    await db.query(
      `SELECT coalesce(sum(
         CASE
           WHEN s.custom_price_override_minor IS NOT NULL THEN s.custom_price_override_minor
           WHEN s.grandfathered_monthly_minor IS NOT NULL THEN s.grandfathered_monthly_minor
           ELSE coalesce(rs.monthly_price_minor, 0)
         END
       ), 0)::text AS mrr_minor
       FROM subscriptions s
       LEFT JOIN plan_room_slabs rs
         ON rs.plan_id = s.plan_id AND rs.slab_key = s.room_slab_key
       WHERE s.status = 'active'`,
    )
  ).rows[0];

  const mrrMinor = BigInt(String(mrrRow?.mrr_minor ?? 0));
  const arrMinor = mrrMinor * BigInt(12);

  const revenueByPlan = (
    await db.query(
      `SELECT plan_id, count(*)::int AS invoice_count,
              coalesce(sum(total_minor) FILTER (WHERE status='paid'), 0)::text AS collected_minor
       FROM saas_subscription_invoices
       GROUP BY plan_id
       ORDER BY plan_id`,
    )
  ).rows;

  const costAgg = (
    await db.query(
      "SELECT coalesce(sum(amount_minor), 0)::text AS total_costs_minor FROM provider_cost_entries",
    )
  ).rows[0];

  const [coupons, addons, enterpriseQuotes, providerCosts] = await Promise.all([
    db.query(
      "SELECT * FROM billing_coupons ORDER BY created_at DESC LIMIT 100",
    ),
    db.query("SELECT * FROM billing_addons ORDER BY display_order ASC"),
    db.query(
      "SELECT * FROM enterprise_quotes ORDER BY created_at DESC LIMIT 100",
    ),
    db.query(
      "SELECT * FROM provider_cost_entries ORDER BY billing_month DESC, created_at DESC LIMIT 100",
    ),
  ]);

  return {
    migrated: true,
    metrics: {
      ...subCounts,
      payingProperties: Number(invAgg?.paying_properties ?? 0),
      mrrMinor: mrrMinor.toString(),
      arrMinor: arrMinor.toString(),
      collectedRevenueMinor: String(invAgg?.collected_minor ?? 0),
      invoicedRevenueMinor: String(invAgg?.invoiced_minor ?? 0),
      outstandingInvoicesMinor: String(invAgg?.outstanding_minor ?? 0),
      discountsMinor: String(invAgg?.discounts_minor ?? 0),
      refundsMinor: String(invAgg?.refunds_minor ?? 0),
      providerCostsMinor: String(costAgg?.total_costs_minor ?? 0),
    },
    revenueByPlan,
    coupons: coupons.rows,
    addons: addons.rows,
    enterpriseQuotes: enterpriseQuotes.rows,
    providerCosts: providerCosts.rows,
  };
}

export function renderPrintableSaasInvoiceHtml(
  invoice: Record<string, unknown>,
  propertyName: string,
): string {
  const lines = Array.isArray(invoice.line_items)
    ? (invoice.line_items as Array<{
        label: string;
        chargeType: string;
        amountMinor: string;
      }>)
    : [];
  const rowsHtml = lines
    .map(
      (l) =>
        `<tr><td>${escapeHtml(l.label)}</td><td>${escapeHtml(l.chargeType)}</td><td style="text-align:right">${formatInrMinor(l.amountMinor)}</td></tr>`,
    )
    .join("");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"/><title>Invoice ${escapeHtml(String(invoice.invoice_number))}</title><style>body{font-family:system-ui,sans-serif;max-width:760px;margin:2rem auto;padding:1.5rem;color:#1b2620}table{width:100%;border-collapse:collapse;margin-top:1.5rem}th,td{border-bottom:1px solid #d9dfd6;padding:.6rem .4rem;text-align:left;font-size:14px}.tot{font-weight:700;font-size:16px}@media print{button{display:none}}</style></head><body><button onclick="window.print()" style="float:right;padding:.4rem .8rem">Print / Save PDF</button><h1>StayPunch360 Tax Invoice</h1><p><strong>Invoice #:</strong> ${escapeHtml(String(invoice.invoice_number))}<br/><strong>Property:</strong> ${escapeHtml(propertyName)}<br/><strong>Status:</strong> ${escapeHtml(String(invoice.status))}<br/><strong>Period:</strong> ${escapeHtml(String(invoice.billing_period_start))} to ${escapeHtml(String(invoice.billing_period_end))}</p><table><thead><tr><th>Description</th><th>Type</th><th style="text-align:right">Amount (INR)</th></tr></thead><tbody>${rowsHtml || `<tr><td>${escapeHtml(String(invoice.plan_id))} subscription</td><td>recurring</td><td style="text-align:right">${formatInrMinor(String(invoice.subtotal_minor))}</td></tr>`}</tbody><tfoot><tr><td colspan="2">Discount${invoice.coupon_code ? ` (${escapeHtml(String(invoice.coupon_code))})` : ""}</td><td style="text-align:right">-${formatInrMinor(String(invoice.discount_minor ?? 0))}</td></tr><tr><td colspan="2">Taxable Amount</td><td style="text-align:right">${formatInrMinor(String(invoice.taxable_minor ?? invoice.subtotal_minor ?? 0))}</td></tr><tr><td colspan="2">GST</td><td style="text-align:right">${formatInrMinor(String(invoice.tax_minor ?? 0))}</td></tr><tr class="tot"><td colspan="2">Total Payable</td><td style="text-align:right">${formatInrMinor(String(invoice.total_minor ?? 0))}</td></tr></tfoot></table><p style="margin-top:2rem;font-size:12px;color:#556">StayPunch360 Software Subscription Billing. Separate from hotel guest booking funds.</p></body></html>`;
}

function escapeHtml(s: string): string {
  return s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
