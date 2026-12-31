import { containsCardData } from "../../../../lib/card-boundary";
import { z } from "zod";
import { transaction } from "../../../../lib/db";
import { propertyAccess, type Actor } from "../../../../lib/security";
import {
  bindingSchema,
  verifyStagingSignature,
} from "../../../../lib/s4/channex-staging";
import { pollRouteReservations } from "../../../../lib/s4/sync-engine";

// A signed notification can wake the revision feed only. Never import its body
// as a reservation or send an ACK within the ingestion transaction.
export async function POST(request: Request) {
  const secret = process.env.CHANNEX_STAGING_WEBHOOK_SECRET;
  if (
    process.env.CHANNEX_STAGING_ENABLED !== "true" ||
    !secret ||
    !process.env.CHANNEX_STAGING_ACTOR_ID
  )
    return new Response(null, { status: 404 });
  try {
    const reader = request.body?.getReader();
    if (!reader) return new Response(null, { status: 400 });
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > 16384) {
        await reader.cancel();
        return new Response(null, { status: 413 });
      }
      chunks.push(value);
    }
    const raw = Buffer.concat(chunks);
    const headers = request.headers;
    if (
      !verifyStagingSignature(
        raw,
        headers.get("x-hmac-timestamp") +
          ":" +
          headers.get("x-hmac-signature-256"),
        secret,
      )
    )
      return new Response(null, { status: 401 });
    const b = bindingSchema.parse(
      JSON.parse(process.env.CHANNEX_STAGING_BINDING || "null"),
    );
    const notification = JSON.parse(raw.toString("utf8"));
    if (containsCardData(notification))
      return new Response(null, { status: 400 });
    const signal = z
      .object({
        event: z.literal("booking"),
        property_id: z.literal(b.externalPropertyId),
        payload: z.object({
          property_id: z.literal(b.externalPropertyId),
          revision_id: z.string().uuid(),
        }),
      })
      .safeParse(notification);
    if (!signal.success) return new Response(null, { status: 400 });
    const actorId = z
      .string()
      .uuid()
      .parse(process.env.CHANNEX_STAGING_ACTOR_ID);
    const saved = await transaction(actorId, async (db) => {
      const actor = (
        await db.query<Actor>(
          "SELECT id,name,email,platform_role,status,email_verified_at FROM users WHERE id=$1 AND status='active' AND email_verified_at IS NOT NULL",
          [actorId],
        )
      ).rows[0];
      if (!actor) throw new Error();
      await propertyAccess(
        db,
        actor,
        b.propertyId,
        "property.write",
        "channel-poll",
      );
      const route = await db.query(
        "SELECT id FROM property_channel_routes WHERE property_id=$1 AND id=$2 AND connectivity_provider_id='channex-staging' AND environment_mode='sandbox' AND external_property_id=$3 FOR UPDATE",
        [b.propertyId, b.routeId, b.externalPropertyId],
      );
      if (!route.rowCount) throw new Error();
      const persisted = async () =>
        Boolean(
          (
            await db.query(
              "SELECT 1 FROM channel_inbound_webhooks WHERE property_id=$1 AND route_id=$2 AND external_event_id=$3 AND processing_outcome='applied' AND canonical_reservation_id IS NOT NULL",
              [b.propertyId, b.routeId, signal.data.payload.revision_id],
            )
          ).rowCount,
        );
      if (await persisted()) return true;
      await pollRouteReservations(db, actor, b.propertyId, b.routeId);
      return persisted();
    });
    return new Response(null, { status: saved ? 200 : 503 });
  } catch {
    return new Response(null, { status: 503 });
  }
}
