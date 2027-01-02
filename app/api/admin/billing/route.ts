import { NextResponse } from "next/server";
import { z } from "zod";
import { transaction } from "../../../../lib/db";
import {
  getSuperAdminCommercialDashboard,
  isCommercialBillingMigrated,
  recordBillingAudit,
} from "../../../../lib/billing/service";
import {
  checkOrigin,
  HttpError,
  requireActor,
  responseError,
} from "../../../../lib/security";

const adminActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("upsert_slab"),
    planId: z.string().trim().min(1),
    slabKey: z.string().trim().min(1),
    monthlyPriceMinor: z.number().int().min(0),
    reason: z.string().trim().max(300).optional(),
  }),
  z.object({
    action: z.literal("upsert_addon"),
    code: z
      .string()
      .trim()
      .regex(/^[a-z0-9_-]+$/),
    name: z.string().trim().min(2).max(120),
    description: z.string().trim().max(400).default(""),
    chargeType: z.enum(["recurring", "one_time", "usage"]).default("recurring"),
    billingFrequency: z
      .enum([
        "monthly",
        "quarterly",
        "half_yearly",
        "annual",
        "one_time",
        "per_unit",
      ])
      .default("monthly"),
    priceMinor: z.number().int().min(0).nullable(),
    status: z
      .enum(["draft", "coming_soon", "unavailable", "active"])
      .default("draft"),
    taxRateBps: z.number().int().min(0).max(5000).default(1800),
  }),
  z.object({
    action: z.literal("create_coupon"),
    code: z.string().trim().min(3).max(40),
    description: z.string().trim().max(300).default(""),
    discountType: z.enum(["percentage", "fixed_minor"]),
    discountValue: z.number().int().positive(),
    applicablePlanIds: z.array(z.string().trim()).default([]),
    applicableSlabKeys: z.array(z.string().trim()).default([]),
    applicableAddonCodes: z.array(z.string().trim()).default([]),
    applicableBillingCycles: z.array(z.string().trim()).default([]),
    firstPurchaseOnly: z.boolean().default(false),
    renewalOnly: z.boolean().default(false),
    isPublic: z.boolean().default(false),
    minPurchaseMinor: z.number().int().min(0).default(0),
    maxDiscountMinor: z.number().int().min(0).nullable().default(null),
    validFrom: z.string().optional().nullable(),
    validUntil: z.string().optional().nullable(),
    totalRedemptionLimit: z.number().int().positive().nullable().default(null),
    perCustomerLimit: z.number().int().positive().default(1),
  }),
  z.object({
    action: z.literal("toggle_coupon"),
    couponId: z.string().uuid(),
    isActive: z.boolean(),
  }),
  z.object({
    action: z.literal("add_provider_cost"),
    providerName: z.string().trim().min(2).max(120),
    costType: z.enum([
      "fixed_platform_monthly",
      "per_property_monthly",
      "per_transaction",
      "one_time",
    ]),
    propertyId: z.string().uuid().optional().nullable(),
    currency: z.string().trim().length(3).default("INR"),
    amountMinor: z.number().int().min(0),
    billingMonth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    notes: z.string().trim().max(400).default(""),
  }),
  z.object({
    action: z.literal("override_subscription"),
    propertyId: z.string().uuid(),
    planId: z.string().trim().min(1),
    status: z.enum([
      "trial",
      "active",
      "grace",
      "suspended",
      "expired",
      "cancelled",
    ]),
    customPriceOverrideMinor: z.number().int().min(0).nullable().optional(),
    reason: z.string().trim().min(4).max(400),
  }),
]);

export async function GET() {
  try {
    const user = await requireActor();
    if (user.platform_role !== "super_admin") {
      throw new HttpError(403, "Super Admin access required");
    }
    return await transaction(user.id, async (db) => {
      const data = await getSuperAdminCommercialDashboard(db);
      return NextResponse.json(data);
    });
  } catch (err) {
    return responseError(err);
  }
}

export async function POST(req: Request) {
  try {
    checkOrigin(req);
    const user = await requireActor();
    if (user.platform_role !== "super_admin") {
      throw new HttpError(403, "Super Admin access required");
    }
    const body = adminActionSchema.parse(await req.json());

    return await transaction(user.id, async (db) => {
      const migrated = await isCommercialBillingMigrated(db);
      if (!migrated) {
        throw new HttpError(
          503,
          "Commercial billing migration (20270102160000_commercial_subscription_billing.sql) is not yet applied.",
        );
      }

      if (body.action === "upsert_slab") {
        const prev = (
          await db.query(
            "SELECT * FROM plan_room_slabs WHERE plan_id=$1 AND slab_key=$2",
            [body.planId, body.slabKey],
          )
        ).rows[0];
        const updated = (
          await db.query(
            `UPDATE plan_room_slabs
             SET monthly_price_minor = $1, pricing_version = pricing_version + 1, effective_from = now()
             WHERE plan_id = $2 AND slab_key = $3
             RETURNING *`,
            [body.monthlyPriceMinor, body.planId, body.slabKey],
          )
        ).rows[0];
        if (!updated) throw new HttpError(404, "Plan room slab not found");
        await db.query(
          `INSERT INTO plan_price_history(plan_id, slab_key, pricing_version, previous_price_minor, new_price_minor, change_reason, changed_by)
           VALUES($1,$2,$3,$4,$5,$6,$7)`,
          [
            body.planId,
            body.slabKey,
            updated.pricing_version,
            prev?.monthly_price_minor ?? null,
            body.monthlyPriceMinor,
            body.reason ?? "Super Admin price update",
            user.id,
          ],
        );
        await recordBillingAudit(
          db,
          user.id,
          "plan_slab.update_price",
          "plan_room_slabs",
          String(updated.id),
          prev,
          updated,
          body.reason ?? "",
        );
        return NextResponse.json({ slab: updated });
      }

      if (body.action === "upsert_addon") {
        const row = (
          await db.query(
            `INSERT INTO billing_addons(code, name, description, charge_type, billing_frequency, price_minor, status, tax_rate_bps)
             VALUES($1,$2,$3,$4,$5,$6,$7,$8)
             ON CONFLICT (code) DO UPDATE SET
               name = EXCLUDED.name,
               description = EXCLUDED.description,
               charge_type = EXCLUDED.charge_type,
               billing_frequency = EXCLUDED.billing_frequency,
               price_minor = EXCLUDED.price_minor,
               status = EXCLUDED.status,
               tax_rate_bps = EXCLUDED.tax_rate_bps
             RETURNING *`,
            [
              body.code,
              body.name,
              body.description,
              body.chargeType,
              body.billingFrequency,
              body.priceMinor,
              body.status,
              body.taxRateBps,
            ],
          )
        ).rows[0];
        await recordBillingAudit(
          db,
          user.id,
          "addon.upsert",
          "billing_addons",
          String(row.id),
          null,
          row,
        );
        return NextResponse.json({ addon: row });
      }

      if (body.action === "create_coupon") {
        const code = body.code.trim().toUpperCase();
        if (body.firstPurchaseOnly && body.renewalOnly) {
          throw new HttpError(
            400,
            "Coupon cannot be both first-purchase-only and renewal-only.",
          );
        }
        const row = (
          await db.query(
            `INSERT INTO billing_coupons(
               code, description, discount_type, discount_value,
               applicable_plan_ids, applicable_slab_keys, applicable_addon_codes,
               applicable_billing_cycles, first_purchase_only, renewal_only,
               is_public, min_purchase_minor, max_discount_minor,
               valid_from, valid_until, total_redemption_limit, per_customer_limit, created_by
             )
             VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
             RETURNING *`,
            [
              code,
              body.description,
              body.discountType,
              body.discountValue,
              body.applicablePlanIds,
              body.applicableSlabKeys,
              body.applicableAddonCodes,
              body.applicableBillingCycles,
              body.firstPurchaseOnly,
              body.renewalOnly,
              body.isPublic,
              body.minPurchaseMinor,
              body.maxDiscountMinor,
              body.validFrom || null,
              body.validUntil || null,
              body.totalRedemptionLimit,
              body.perCustomerLimit,
              user.id,
            ],
          )
        ).rows[0];
        await recordBillingAudit(
          db,
          user.id,
          "coupon.create",
          "billing_coupons",
          String(row.id),
          null,
          row,
        );
        return NextResponse.json({ coupon: row }, { status: 201 });
      }

      if (body.action === "toggle_coupon") {
        const row = (
          await db.query(
            "UPDATE billing_coupons SET is_active=$1 WHERE id=$2 RETURNING *",
            [body.isActive, body.couponId],
          )
        ).rows[0];
        if (!row) throw new HttpError(404, "Coupon not found");
        await recordBillingAudit(
          db,
          user.id,
          "coupon.toggle",
          "billing_coupons",
          String(row.id),
          null,
          { is_active: body.isActive },
        );
        return NextResponse.json({ coupon: row });
      }

      if (body.action === "add_provider_cost") {
        const row = (
          await db.query(
            `INSERT INTO provider_cost_entries(provider_name, cost_type, property_id, currency, amount_minor, billing_month, notes, created_by)
             VALUES($1,$2,$3,$4,$5,$6::date,$7,$8)
             RETURNING *`,
            [
              body.providerName,
              body.costType,
              body.propertyId || null,
              body.currency.toUpperCase(),
              body.amountMinor,
              body.billingMonth,
              body.notes,
              user.id,
            ],
          )
        ).rows[0];
        await recordBillingAudit(
          db,
          user.id,
          "provider_cost.create",
          "provider_cost_entries",
          String(row.id),
          null,
          row,
        );
        return NextResponse.json({ cost: row }, { status: 201 });
      }

      // override_subscription (mandatory audit reason)
      const prev = (
        await db.query("SELECT * FROM subscriptions WHERE property_id=$1", [
          body.propertyId,
        ])
      ).rows[0];
      const updated = (
        await db.query(
          `UPDATE subscriptions
           SET plan_id = $1,
               status = $2,
               custom_price_override_minor = $3
           WHERE property_id = $4
           RETURNING *`,
          [
            body.planId,
            body.status,
            body.customPriceOverrideMinor ?? null,
            body.propertyId,
          ],
        )
      ).rows[0];
      if (!updated) throw new HttpError(404, "Subscription not found");
      await recordBillingAudit(
        db,
        user.id,
        "subscription.override",
        "subscriptions",
        body.propertyId,
        prev,
        updated,
        body.reason,
      );
      return NextResponse.json({ subscription: updated });
    });
  } catch (err) {
    return responseError(err);
  }
}
