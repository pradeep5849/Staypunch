import { NextResponse } from "next/server";
import { z } from "zod";
import { pool } from "../../../../../../lib/db";
import { processCashfreeWebhook } from "../../../../../../lib/payments/gateway-service";
import { HttpError, responseError } from "../../../../../../lib/security";

const propertyIdSchema = z.string().uuid();

/**
 * Property-scoped Cashfree webhook receiver.
 * Verifies x-webhook-signature using the property's encrypted server-side secret key.
 * Never trusts caller-supplied secrets.
 */
export async function POST(
  req: Request,
  context: { params: Promise<{ propertyId: string }> },
) {
  try {
    const { propertyId } = await context.params;
    const validPropertyId = propertyIdSchema.parse(propertyId);
    const timestamp = req.headers.get("x-webhook-timestamp") ?? "";
    const signature = req.headers.get("x-webhook-signature") ?? "";
    if (!timestamp || !signature) {
      throw new HttpError(401, "Missing Cashfree webhook signature headers");
    }

    const rawBody = await req.text();
    if (!rawBody || rawBody.length > 262_144) {
      throw new HttpError(400, "Invalid webhook payload size");
    }

    const url = new URL(req.url);
    const envHint =
      url.searchParams.get("env") === "production"
        ? "production"
        : url.searchParams.get("env") === "sandbox"
          ? "sandbox"
          : undefined;

    const db = await pool().connect();
    try {
      await db.query("BEGIN");
      // Set system context for webhook lookup strictly scoped to validPropertyId.
      await db.query(
        "SELECT set_config('stay.is_platform_admin', 'true', true)",
      );
      const result = await processCashfreeWebhook(
        db,
        validPropertyId,
        rawBody,
        timestamp,
        signature,
        envHint,
      );
      await db.query("COMMIT");
      return NextResponse.json({ ok: true, ...result }, { status: 200 });
    } catch (err) {
      await db.query("ROLLBACK");
      throw err;
    } finally {
      db.release();
    }
  } catch (err) {
    return responseError(err);
  }
}
