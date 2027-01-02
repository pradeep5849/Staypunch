import { NextResponse } from "next/server";
import { z } from "zod";
import { transaction } from "../../../../lib/db";
import {
  classifyRuthAiPrompt,
  consumeRuthAiCredit,
} from "../../../../lib/billing/ruth-ai";
import {
  checkOrigin,
  HttpError,
  requireActor,
  responseError,
} from "../../../../lib/security";

const postSchema = z.object({
  propertyId: z.string().uuid().optional(),
  prompt: z.string().trim().min(1).max(2000),
  requestId: z.string().trim().min(6).max(120),
  stepType: z
    .enum(["execute", "confirmation", "clarification"])
    .default("execute"),
});

async function hasRuthTables(db: import("pg").PoolClient) {
  const res = await db.query<{ c: string }>(
    `SELECT count(*)::text AS c FROM information_schema.tables
     WHERE table_schema='public' AND table_name IN ('ruth_ai_credit_wallets','ruth_ai_credit_ledger')`,
  );
  return Number(res.rows[0]?.c ?? "0") === 2;
}

export async function GET(req: Request) {
  try {
    const user = await requireActor();
    const url = new URL(req.url);
    const requestedPid = url.searchParams.get("propertyId");
    return await transaction(user.id, async (db) => {
      const mem = requestedPid
        ? (
            await db.query<{ property_id: string }>(
              "SELECT property_id FROM memberships WHERE user_id=$1 AND property_id=$2 LIMIT 1",
              [user.id, requestedPid],
            )
          ).rows[0]
        : (
            await db.query<{ property_id: string }>(
              "SELECT property_id FROM memberships WHERE user_id=$1 ORDER BY created_at LIMIT 1",
              [user.id],
            )
          ).rows[0];
      if (!mem) throw new HttpError(404, "No property membership found");

      if (!(await hasRuthTables(db))) {
        return NextResponse.json({
          migrated: false,
          propertyId: mem.property_id,
          complimentaryCredits: 0,
          purchasedCredits: 0,
          pilotUnlimited: false,
          isAiEnabled: true,
          creditsExhausted: false,
          mode: "text_only_internal",
        });
      }

      const w = (
        await db.query(
          "SELECT complimentary_credits, purchased_credits, pilot_unlimited, is_ai_enabled FROM ruth_ai_credit_wallets WHERE property_id=$1",
          [mem.property_id],
        )
      ).rows[0];
      const comp = Number(w?.complimentary_credits ?? 0);
      const purch = Number(w?.purchased_credits ?? 0);
      const pilot = Boolean(w?.pilot_unlimited);
      return NextResponse.json({
        migrated: true,
        propertyId: mem.property_id,
        complimentaryCredits: comp,
        purchasedCredits: purch,
        pilotUnlimited: pilot,
        isAiEnabled: w ? Boolean(w.is_ai_enabled) : true,
        creditsExhausted: !pilot && comp === 0 && purch === 0,
        mode: "text_only_internal",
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

    // Scope guard first — never consumes credits on out-of-scope prompts!
    const classification = classifyRuthAiPrompt(body.prompt);
    if (!classification.allowed) {
      return NextResponse.json({
        ok: false,
        operationSource: "ruth_ai",
        actorId: user.id,
        consumedCredits: 0,
        showBuyCredits: false,
        reply:
          classification.reason === "unsupported_channel"
            ? "Ruth AI is text-only inside the authenticated StayPunch360 app. Voice, WhatsApp, external web browsing, and guest-facing chat are not supported."
            : "Ruth AI only answers hotel operations questions and authorized property instructions.",
      });
    }

    return await transaction(user.id, async (db) => {
      const mem = body.propertyId
        ? (
            await db.query<{ property_id: string }>(
              "SELECT property_id FROM memberships WHERE user_id=$1 AND property_id=$2 LIMIT 1",
              [user.id, body.propertyId],
            )
          ).rows[0]
        : (
            await db.query<{ property_id: string }>(
              "SELECT property_id FROM memberships WHERE user_id=$1 ORDER BY created_at LIMIT 1",
              [user.id],
            )
          ).rows[0];
      if (!mem) throw new HttpError(404, "No property membership found");

      const tablesReady = await hasRuthTables(db);
      if (!tablesReady) {
        return NextResponse.json({
          ok: true,
          operationSource: "ruth_ai",
          actorId: user.id,
          consumedCredits: 0,
          showBuyCredits: false,
          reply:
            "Ruth AI workspace chat is ready (text-only). Apply migration 20270102160000 to activate credit metering.",
        });
      }

      // Enforce per-staff activation & Ruth AI permission even for existing sessions.
      const flagRes = await db.query<{
        is_active: boolean;
        ruth_ai_enabled: boolean;
      }>(
        "SELECT is_active, ruth_ai_enabled FROM memberships WHERE user_id=$1 AND property_id=$2 LIMIT 1",
        [user.id, mem.property_id],
      );
      if (flagRes.rows[0] && !flagRes.rows[0].is_active) {
        throw new HttpError(
          403,
          "Your staff account is deactivated and cannot access Ruth AI.",
        );
      }
      if (flagRes.rows[0] && !flagRes.rows[0].ruth_ai_enabled) {
        throw new HttpError(
          403,
          "Ruth AI access is disabled for your staff profile.",
        );
      }

      const creditRes = await consumeRuthAiCredit(db, {
        propertyId: mem.property_id,
        actorId: user.id,
        requestId: body.requestId,
        stepType: body.stepType,
      });

      if (!creditRes.allowed) {
        return NextResponse.json({
          ok: false,
          operationSource: "ruth_ai",
          actorId: user.id,
          consumedCredits: 0,
          showBuyCredits: creditRes.showBuyCredits,
          buyCreditsUrl: "/app/subscription",
          reply:
            creditRes.reason ||
            "Your Ruth AI credits are exhausted. Manual hotel operations remain fully available.",
        });
      }

      return NextResponse.json({
        ok: true,
        operationSource: "ruth_ai",
        actorId: user.id,
        consumedCredits: creditRes.consumedCredits,
        bucket: creditRes.bucket,
        remainingComplimentary: creditRes.remainingComplimentary,
        remainingPurchased: creditRes.remainingPurchased,
        pilotUnlimited: creditRes.pilotUnlimited,
        showBuyCredits: false,
        reply:
          body.stepType === "clarification"
            ? "Please confirm which room category or date range you want to update. (Clarification steps consume 0 credits.)"
            : body.stepType === "confirmation"
              ? "Action confirmed by staff. (Confirmation steps consume 0 credits.)"
              : "Ruth AI received your hotel operational request. Live external AI provider calls remain disabled until authorized.",
      });
    });
  } catch (err) {
    return responseError(err);
  }
}
