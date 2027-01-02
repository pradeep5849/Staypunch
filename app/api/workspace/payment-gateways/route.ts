import { NextResponse } from "next/server";
import { z } from "zod";
import type { PoolClient } from "pg";
import {
  checkOrigin,
  HttpError,
  requireActor,
  responseError,
} from "../../../../lib/security";
import { transaction } from "../../../../lib/db";
import {
  buildCashfreeSetupSteps,
  buildCashfreeWebhookUrl,
  connectOrRotatePropertyGateway,
  disconnectPropertyGateway,
  listPropertyGateways,
  listPropertySettlements,
  reverifyPropertyGateway,
} from "../../../../lib/payments/gateway-service";
import {
  GATEWAY_ENVIRONMENTS,
  GATEWAY_PROVIDERS,
} from "../../../../lib/payments/types";

const ALLOWED_WRITE_ROLES = new Set(["owner", "admin", "manager"]);

const postActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("verify_and_connect"),
    provider: z.enum(GATEWAY_PROVIDERS).default("cashfree"),
    environment: z.enum(GATEWAY_ENVIRONMENTS).default("sandbox"),
    appId: z.string().trim().min(4).max(200),
    secretKey: z.string().trim().min(4).max(300),
    webhookSecret: z.string().trim().max(300).optional(),
  }),
  z.object({
    action: z.literal("rotate"),
    provider: z.enum(GATEWAY_PROVIDERS).default("cashfree"),
    environment: z.enum(GATEWAY_ENVIRONMENTS).default("sandbox"),
    appId: z.string().trim().min(4).max(200),
    secretKey: z.string().trim().min(4).max(300),
    webhookSecret: z.string().trim().max(300).optional(),
  }),
  z.object({
    action: z.literal("reverify"),
    provider: z.enum(GATEWAY_PROVIDERS).default("cashfree"),
    environment: z.enum(GATEWAY_ENVIRONMENTS).default("sandbox"),
  }),
  z.object({
    action: z.literal("disconnect"),
    provider: z.enum(GATEWAY_PROVIDERS).default("cashfree"),
    environment: z.enum(GATEWAY_ENVIRONMENTS).default("sandbox"),
  }),
]);

async function hasGatewayTable(db: PoolClient): Promise<boolean> {
  const res = await db.query<{ c: string }>(
    "SELECT count(*)::text c FROM information_schema.tables WHERE table_schema='public' AND table_name='property_payment_gateways'",
  );
  return Number(res.rows[0]?.c ?? "0") === 1;
}

async function resolveMemberProperty(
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
  const res = await db.query<{ property_id: string; role: string }>(
    "SELECT property_id, role FROM memberships WHERE user_id=$1 ORDER BY created_at LIMIT 1",
    [userId],
  );
  return res.rows[0] ?? null;
}

export async function GET(req: Request) {
  try {
    const user = await requireActor();
    const url = new URL(req.url);
    const origin = url.origin;
    const requestedPropertyId = url.searchParams.get("propertyId");
    return await transaction(user.id, async (db) => {
      const member = await resolveMemberProperty(
        db,
        user.id,
        requestedPropertyId,
      );
      if (!member) throw new HttpError(404, "No property membership found");

      const webhookUrl = buildCashfreeWebhookUrl(member.property_id, origin);
      const migrated = await hasGatewayTable(db);
      if (!migrated) {
        return NextResponse.json({
          migrated: false,
          propertyId: member.property_id,
          role: member.role,
          canManage:
            ALLOWED_WRITE_ROLES.has(member.role) ||
            user.platform_role === "super_admin",
          liveActivationEnabled:
            process.env.ALLOW_LIVE_PAYMENT_GATEWAYS === "true",
          webhookUrl,
          setupSteps: buildCashfreeSetupSteps(webhookUrl),
          gateways: [],
          settlements: [],
        });
      }

      const [gateways, settlements] = await Promise.all([
        listPropertyGateways(db, member.property_id, origin),
        listPropertySettlements(db, member.property_id, 25),
      ]);

      return NextResponse.json({
        migrated: true,
        propertyId: member.property_id,
        role: member.role,
        canManage:
          ALLOWED_WRITE_ROLES.has(member.role) ||
          user.platform_role === "super_admin",
        liveActivationEnabled:
          process.env.ALLOW_LIVE_PAYMENT_GATEWAYS === "true",
        webhookUrl,
        setupSteps: buildCashfreeSetupSteps(webhookUrl),
        gateways,
        settlements,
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
    const url = new URL(req.url);
    const origin = url.origin;
    const raw = await req.json();
    const propertyIdParam =
      typeof raw?.propertyId === "string" ? raw.propertyId : null;
    const parsed = postActionSchema.parse(raw);

    return await transaction(user.id, async (db) => {
      const member = await resolveMemberProperty(db, user.id, propertyIdParam);
      if (!member) throw new HttpError(404, "No property membership found");
      if (
        !ALLOWED_WRITE_ROLES.has(member.role) &&
        user.platform_role !== "super_admin"
      ) {
        throw new HttpError(
          403,
          "Only property owners, admins, or managers can configure payment gateways.",
        );
      }
      const migrated = await hasGatewayTable(db);
      if (!migrated) {
        throw new HttpError(
          503,
          "Payment gateway migration (20270102140000_payments_byopg_cashfree.sql) is not yet applied to this database.",
        );
      }

      if (
        parsed.action === "verify_and_connect" ||
        parsed.action === "rotate"
      ) {
        const result = await connectOrRotatePropertyGateway(
          db,
          user,
          member.property_id,
          {
            provider: parsed.provider,
            environment: parsed.environment,
            appId: parsed.appId,
            secretKey: parsed.secretKey,
            webhookSecret: parsed.webhookSecret,
          },
          {
            origin,
            isRotation: parsed.action === "rotate",
          },
        );
        return NextResponse.json(result);
      }

      if (parsed.action === "reverify") {
        const result = await reverifyPropertyGateway(
          db,
          user,
          member.property_id,
          parsed.provider,
          parsed.environment,
          origin,
        );
        return NextResponse.json(result);
      }

      const gateway = await disconnectPropertyGateway(
        db,
        user,
        member.property_id,
        parsed.provider,
        parsed.environment,
        origin,
      );
      return NextResponse.json({ gateway });
    });
  } catch (err) {
    return responseError(err);
  }
}
