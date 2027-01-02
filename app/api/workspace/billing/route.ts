import { NextResponse } from "next/server";
import { z } from "zod";
import type { PoolClient } from "pg";
import { transaction } from "../../../../lib/db";
import {
  checkOrigin,
  HttpError,
  requireActor,
  responseError,
} from "../../../../lib/security";
import {
  buildAuthoritativeQuote,
  createCheckoutOrder,
  getPublishedPricingCatalogue,
  isCommercialBillingMigrated,
  recordBillingAudit,
} from "../../../../lib/billing/service";

const cycleSchema = z.enum(["monthly", "quarterly", "half_yearly", "annual"]);

const postSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("preview_quote"),
    propertyId: z.string().uuid().optional(),
    planId: z.string().trim().min(1),
    roomSlabKey: z.string().trim().min(1),
    billingCycle: cycleSchema.default("monthly"),
    addonCodes: z.array(z.string().trim().min(1)).max(20).optional(),
    couponCode: z.string().trim().max(40).optional().nullable(),
  }),
  z.object({
    action: z.literal("checkout"),
    propertyId: z.string().uuid().optional(),
    planId: z.string().trim().min(1),
    roomSlabKey: z.string().trim().min(1),
    billingCycle: cycleSchema.default("monthly"),
    addonCodes: z.array(z.string().trim().min(1)).max(20).optional(),
    couponCode: z.string().trim().max(40).optional().nullable(),
    idempotencyKey: z.string().trim().min(8).max(120),
    orderType: z
      .enum([
        "new",
        "renewal",
        "upgrade",
        "downgrade",
        "addon",
        "room_expansion",
      ])
      .optional(),
  }),
  z.object({
    action: z.literal("update_billing_profile"),
    propertyId: z.string().uuid().optional(),
    companyName: z.string().trim().max(160),
    gstin: z.string().trim().max(20).optional(),
    address: z.string().trim().max(400).optional(),
    email: z.string().trim().email().max(160).optional(),
    autoRenew: z.boolean().optional(),
  }),
  z.object({
    action: z.literal("cancel_addon"),
    propertyId: z.string().uuid().optional(),
    addonCode: z.string().trim().min(1),
  }),
  z.object({
    action: z.literal("cancel_subscription"),
    propertyId: z.string().uuid().optional(),
    reason: z.string().trim().max(400).optional(),
  }),
]);

async function resolveMember(
  db: PoolClient,
  userId: string,
  requestedPropertyId?: string | null,
) {
  if (requestedPropertyId) {
    const res = await db.query<{ property_id: string; role: string }>(
      "SELECT property_id, role FROM memberships WHERE user_id=$1 AND property_id=$2 LIMIT 1",
      [userId, requestedPropertyId],
    );
    if (res.rows[0]) return res.rows[0];
  }
  return (
    await db.query<{ property_id: string; role: string }>(
      "SELECT property_id, role FROM memberships WHERE user_id=$1 ORDER BY created_at LIMIT 1",
      [userId],
    )
  ).rows[0];
}

export async function GET(req: Request) {
  try {
    const user = await requireActor();
    const url = new URL(req.url);
    const requestedPropertyId = url.searchParams.get("propertyId");
    return await transaction(user.id, async (db) => {
      const member = await resolveMember(db, user.id, requestedPropertyId);
      if (!member) throw new HttpError(404, "No property membership found");

      const [catalogue, migrated] = await Promise.all([
        getPublishedPricingCatalogue(db),
        isCommercialBillingMigrated(db),
      ]);

      const subRes = await db.query(
        `SELECT s.*, pl.name AS plan_name
         FROM subscriptions s
         JOIN plans pl ON pl.id = s.plan_id
         WHERE s.property_id = $1
         LIMIT 1`,
        [member.property_id],
      );
      const invoicesRes = await db.query(
        `SELECT * FROM saas_subscription_invoices
         WHERE property_id = $1
         ORDER BY created_at DESC LIMIT 50`,
        [member.property_id],
      );
      const roomCountRes = await db.query<{ c: string }>(
        "SELECT count(*)::text AS c FROM rooms WHERE property_id = $1",
        [member.property_id],
      );

      let activeAddons: unknown[] = [];
      let orders: unknown[] = [];
      if (migrated) {
        activeAddons = (
          await db.query(
            `SELECT * FROM property_addons
             WHERE property_id = $1 ORDER BY created_at DESC`,
            [member.property_id],
          )
        ).rows;
        orders = (
          await db.query(
            `SELECT * FROM subscription_orders
             WHERE property_id = $1 ORDER BY created_at DESC LIMIT 30`,
            [member.property_id],
          )
        ).rows;
      }

      return NextResponse.json({
        migrated,
        propertyId: member.property_id,
        role: member.role,
        canManageBilling:
          ["owner", "admin"].includes(member.role) ||
          user.platform_role === "super_admin",
        livePaymentsEnabled: process.env.CASHFREE_SAAS_ENV === "production",
        currentRoomCount: Number(roomCountRes.rows[0]?.c ?? "0"),
        subscription: subRes.rows[0] ?? null,
        activeAddons,
        orders,
        invoices: invoicesRes.rows,
        catalogue,
      });
    });
  } catch (err) {
    return responseError(err);
  }
}

export async function POST(req: Request) {
  try {
    checkOrigin(req);
    const user = await requireActor();
    const body = postSchema.parse(await req.json());

    return await transaction(user.id, async (db) => {
      const member = await resolveMember(db, user.id, body.propertyId);
      if (!member) throw new HttpError(404, "No property membership found");

      if (body.action === "preview_quote") {
        const { plan, slab, quote } = await buildAuthoritativeQuote(db, {
          propertyId: member.property_id,
          planId: body.planId,
          roomSlabKey: body.roomSlabKey,
          billingCycle: body.billingCycle,
          addonCodes: body.addonCodes,
          couponCode: body.couponCode,
        });
        return NextResponse.json({
          plan: { id: plan.id, name: plan.name },
          slab,
          quote: serializeQuote(quote),
        });
      }

      if (
        !["owner", "admin"].includes(member.role) &&
        user.platform_role !== "super_admin"
      ) {
        throw new HttpError(
          403,
          "Only property owners or admins can modify subscription billing.",
        );
      }

      const migrated = await isCommercialBillingMigrated(db);
      if (!migrated) {
        throw new HttpError(
          503,
          "Commercial billing migration (20270102160000_commercial_subscription_billing.sql) is not yet applied.",
        );
      }

      if (body.action === "checkout") {
        const result = await createCheckoutOrder(db, {
          actorId: user.id,
          propertyId: member.property_id,
          planId: body.planId,
          roomSlabKey: body.roomSlabKey,
          billingCycle: body.billingCycle,
          addonCodes: body.addonCodes,
          couponCode: body.couponCode,
          idempotencyKey: body.idempotencyKey,
          orderType: body.orderType,
        });
        return NextResponse.json({
          idempotentReplay: result.idempotentReplay,
          order: result.order,
          invoice: result.invoice,
          quote: result.quote ? serializeQuote(result.quote) : null,
        });
      }

      if (body.action === "update_billing_profile") {
        const row = (
          await db.query(
            `UPDATE subscriptions
             SET billing_company_name = $1,
                 billing_gstin = $2,
                 billing_address = $3,
                 billing_email = $4,
                 auto_renew = COALESCE($5, auto_renew)
             WHERE property_id = $6
             RETURNING *`,
            [
              body.companyName,
              body.gstin || null,
              body.address || null,
              body.email || null,
              body.autoRenew ?? null,
              member.property_id,
            ],
          )
        ).rows[0];
        return NextResponse.json({ subscription: row });
      }

      if (body.action === "cancel_addon") {
        const row = (
          await db.query(
            `UPDATE property_addons
             SET status = 'cancelled', cancelled_at = now()
             WHERE property_id = $1 AND addon_code = $2 AND status IN ('active','pending_activation')
             RETURNING *`,
            [member.property_id, body.addonCode],
          )
        ).rows[0];
        if (!row) throw new HttpError(404, "Active add-on not found");
        return NextResponse.json({ addon: row });
      }

      // cancel_subscription (safe retention — never deletes hotel data!)
      const row = (
        await db.query(
          `UPDATE subscriptions
           SET status = 'cancelled', auto_renew = false, cancelled_at = now()
           WHERE property_id = $1
           RETURNING *`,
          [member.property_id],
        )
      ).rows[0];
      await recordBillingAudit(
        db,
        user.id,
        "subscription.cancel",
        "subscriptions",
        member.property_id,
        null,
        { status: "cancelled" },
        body.reason ?? "Owner requested cancellation",
      );
      return NextResponse.json({ subscription: row });
    });
  } catch (err) {
    return responseError(err);
  }
}

function serializeQuote(q: {
  baseSubscriptionMinor: bigint;
  cycleDiscountMinor: bigint;
  recurringAddonsMinor: bigint;
  oneTimeChargesMinor: bigint;
  usageChargesMinor: bigint;
  prorationCreditMinor: bigint;
  subtotalMinor: bigint;
  couponDiscountMinor: bigint;
  taxableMinor: bigint;
  gstRateBps: number;
  taxMinor: bigint;
  totalPayableMinor: bigint;
  currency: string;
  couponStatus: {
    valid: boolean;
    reason?: string;
    discountMinor: bigint;
  } | null;
  lineItems: unknown[];
}) {
  return {
    baseSubscriptionMinor: q.baseSubscriptionMinor.toString(),
    cycleDiscountMinor: q.cycleDiscountMinor.toString(),
    recurringAddonsMinor: q.recurringAddonsMinor.toString(),
    oneTimeChargesMinor: q.oneTimeChargesMinor.toString(),
    usageChargesMinor: q.usageChargesMinor.toString(),
    prorationCreditMinor: q.prorationCreditMinor.toString(),
    subtotalMinor: q.subtotalMinor.toString(),
    couponDiscountMinor: q.couponDiscountMinor.toString(),
    taxableMinor: q.taxableMinor.toString(),
    gstRateBps: q.gstRateBps,
    taxMinor: q.taxMinor.toString(),
    totalPayableMinor: q.totalPayableMinor.toString(),
    currency: q.currency,
    couponStatus: q.couponStatus
      ? {
          valid: q.couponStatus.valid,
          reason: q.couponStatus.reason,
          discountMinor: q.couponStatus.discountMinor.toString(),
        }
      : null,
    lineItems: q.lineItems,
  };
}
