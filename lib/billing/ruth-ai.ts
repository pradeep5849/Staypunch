import type { PoolClient } from "pg";
import { HttpError } from "../security";

const DISALLOWED_NON_HOTEL_PATTERNS = [
  /\b(joke|poem|recipe|cook|horoscope|astrology|movie|cricket|football|bitcoin|crypto|stock tip|homework|essay)\b/i,
  /\b(whatsapp|voice call|phone call|browse the web|search google|public chatbot|guest chatbot)\b/i,
];

const HOTEL_DOMAIN_KEYWORDS = [
  "room",
  "booking",
  "reservation",
  "guest",
  "check-in",
  "checkin",
  "check-out",
  "checkout",
  "rate",
  "price",
  "tariff",
  "occupancy",
  "inventory",
  "availability",
  "folio",
  "invoice",
  "gst",
  "tax",
  "payment",
  "refund",
  "housekeeping",
  "maintenance",
  "clean",
  "pos",
  "restaurant",
  "banquet",
  "activity",
  "staff",
  "report",
  "revenue",
  "ota",
  "channel",
  "property",
  "cancel",
  "upgrade",
  "billing",
  "subscription",
  "credit",
];

export type PromptClassification =
  | { allowed: true; reason: "hotel_operational" }
  | { allowed: false; reason: "out_of_scope_general" | "unsupported_channel" };

/**
 * Ruth AI scope guard (text-only, authenticated internal app chat only):
 * - Allows hotel-related questions & authorized operational instructions.
 * - Rejects unrelated general-purpose prompts and unsupported channels (voice, WhatsApp, web browsing, public/guest chatbot).
 * - Never consumes customer credits when rejecting.
 */
export function classifyRuthAiPrompt(prompt: string): PromptClassification {
  const text = prompt.trim();
  if (!text) return { allowed: false, reason: "out_of_scope_general" };
  if (
    /\b(whatsapp|voice call|phone call|browse the web|search google|public chatbot|guest chatbot)\b/i.test(
      text,
    )
  ) {
    return { allowed: false, reason: "unsupported_channel" };
  }
  const lower = text.toLowerCase();
  const hasHotelTerm = HOTEL_DOMAIN_KEYWORDS.some((kw) => lower.includes(kw));
  if (
    !hasHotelTerm &&
    DISALLOWED_NON_HOTEL_PATTERNS.some((re) => re.test(text))
  ) {
    return { allowed: false, reason: "out_of_scope_general" };
  }
  if (!hasHotelTerm) {
    return { allowed: false, reason: "out_of_scope_general" };
  }
  return { allowed: true, reason: "hotel_operational" };
}

export interface RuthAiConsumeResult {
  allowed: boolean;
  consumedCredits: number;
  bucket: "complimentary" | "purchased" | "pilot" | "none";
  remainingComplimentary: number;
  remainingPurchased: number;
  pilotUnlimited: boolean;
  showBuyCredits: boolean;
  reason?: string;
}

/**
 * Concurrency-safe credit consumption inside a DB transaction (SELECT ... FOR UPDATE).
 * - Confirmation buttons, clarification steps, and failed system ops consume 0 credits.
 * - Prevents concurrent requests from overspending available credits.
 * - Enforces pilot unlimited emergency spending cap.
 * - Never throws for exhausted credits — returns showBuyCredits: true so manual ops continue unaffected.
 */
export async function consumeRuthAiCredit(
  db: PoolClient,
  input: {
    propertyId: string;
    actorId: string;
    requestId: string;
    stepType: "execute" | "confirmation" | "clarification";
    operationFailed?: boolean;
  },
): Promise<RuthAiConsumeResult> {
  // Ensure wallet row exists.
  await db.query(
    `INSERT INTO ruth_ai_credit_wallets(property_id)
     VALUES($1) ON CONFLICT (property_id) DO NOTHING`,
    [input.propertyId],
  );

  // Lock wallet row strictly to prevent concurrent overspending!
  const wallet = (
    await db.query(
      `SELECT property_id, complimentary_credits, purchased_credits,
              pilot_unlimited, emergency_spend_cap_minor::text,
              monthly_provider_spend_minor::text, is_ai_enabled
       FROM ruth_ai_credit_wallets
       WHERE property_id = $1
       FOR UPDATE`,
      [input.propertyId],
    )
  ).rows[0];

  const comp = Number(wallet.complimentary_credits ?? 0);
  const purch = Number(wallet.purchased_credits ?? 0);
  const pilotUnlimited = Boolean(wallet.pilot_unlimited);
  const isEnabled = Boolean(wallet.is_ai_enabled);
  const capMinor = BigInt(String(wallet.emergency_spend_cap_minor ?? 0));
  const spendMinor = BigInt(String(wallet.monthly_provider_spend_minor ?? 0));

  if (!isEnabled) {
    return {
      allowed: false,
      consumedCredits: 0,
      bucket: "none",
      remainingComplimentary: comp,
      remainingPurchased: purch,
      pilotUnlimited,
      showBuyCredits: false,
      reason:
        "Ruth AI is currently paused for this property. Manual operations remain fully available.",
    };
  }

  // Confirmation buttons, clarification steps, and failed system ops consume 0 credits!
  if (
    input.stepType === "confirmation" ||
    input.stepType === "clarification" ||
    input.operationFailed
  ) {
    return {
      allowed: true,
      consumedCredits: 0,
      bucket: "none",
      remainingComplimentary: comp,
      remainingPurchased: purch,
      pilotUnlimited,
      showBuyCredits: false,
    };
  }

  // Idempotency guard: never double-debit same request_id.
  const dup = (
    await db.query(
      "SELECT id FROM ruth_ai_credit_ledger WHERE property_id=$1 AND request_id=$2",
      [input.propertyId, input.requestId],
    )
  ).rows[0];
  if (dup) {
    return {
      allowed: true,
      consumedCredits: 0,
      bucket: "none",
      remainingComplimentary: comp,
      remainingPurchased: purch,
      pilotUnlimited,
      showBuyCredits: false,
    };
  }

  // Pilot unlimited credits subject to emergency spending protection!
  if (pilotUnlimited) {
    if (capMinor > BigInt(0) && spendMinor >= capMinor) {
      return {
        allowed: false,
        consumedCredits: 0,
        bucket: "pilot",
        remainingComplimentary: comp,
        remainingPurchased: purch,
        pilotUnlimited: true,
        showBuyCredits: false,
        reason:
          "Emergency spending protection cap reached for pilot credits. Manual hotel operations remain available.",
      };
    }
    await db.query(
      `INSERT INTO ruth_ai_credit_ledger(property_id, actor_id, operation_source, entry_type, credits_delta, bucket, request_id, notes)
       VALUES($1,$2,'ruth_ai','consume',0,'pilot',$3,'Pilot unlimited execution')`,
      [input.propertyId, input.actorId, input.requestId],
    );
    return {
      allowed: true,
      consumedCredits: 0,
      bucket: "pilot",
      remainingComplimentary: comp,
      remainingPurchased: purch,
      pilotUnlimited: true,
      showBuyCredits: false,
    };
  }

  // Consume complimentary credits first, then purchased credits.
  if (comp > 0) {
    await db.query(
      `UPDATE ruth_ai_credit_wallets
       SET complimentary_credits = complimentary_credits - 1
       WHERE property_id = $1`,
      [input.propertyId],
    );
    await db.query(
      `INSERT INTO ruth_ai_credit_ledger(property_id, actor_id, operation_source, entry_type, credits_delta, bucket, request_id, notes)
       VALUES($1,$2,'ruth_ai','consume',-1,'complimentary',$3,'Ruth AI operational request')`,
      [input.propertyId, input.actorId, input.requestId],
    );
    return {
      allowed: true,
      consumedCredits: 1,
      bucket: "complimentary",
      remainingComplimentary: comp - 1,
      remainingPurchased: purch,
      pilotUnlimited: false,
      showBuyCredits: false,
    };
  }

  if (purch > 0) {
    await db.query(
      `UPDATE ruth_ai_credit_wallets
       SET purchased_credits = purchased_credits - 1
       WHERE property_id = $1`,
      [input.propertyId],
    );
    await db.query(
      `INSERT INTO ruth_ai_credit_ledger(property_id, actor_id, operation_source, entry_type, credits_delta, bucket, request_id, notes)
       VALUES($1,$2,'ruth_ai','consume',-1,'purchased',$3,'Ruth AI operational request')`,
      [input.propertyId, input.actorId, input.requestId],
    );
    return {
      allowed: true,
      consumedCredits: 1,
      bucket: "purchased",
      remainingComplimentary: 0,
      remainingPurchased: purch - 1,
      pilotUnlimited: false,
      showBuyCredits: false,
    };
  }

  // Exhausted — show Buy AI Credits in chat box; manual operations unaffected!
  return {
    allowed: false,
    consumedCredits: 0,
    bucket: "none",
    remainingComplimentary: 0,
    remainingPurchased: 0,
    pilotUnlimited: false,
    showBuyCredits: true,
    reason:
      "Your Ruth AI credits are exhausted. Buy AI Credits to continue using Ruth AI, or continue with manual hotel operations.",
  };
}

export async function grantRuthAiCredits(
  db: PoolClient,
  input: {
    propertyId: string;
    actorId: string | null;
    credits: number;
    bucket: "complimentary" | "purchased";
    entryType: "grant_monthly" | "purchase_pack" | "admin_adjustment";
    requestId: string;
    notes?: string;
  },
) {
  if (!Number.isInteger(input.credits) || input.credits <= 0) {
    throw new HttpError(400, "Credits must be a positive integer");
  }
  await db.query(
    `INSERT INTO ruth_ai_credit_wallets(property_id)
     VALUES($1) ON CONFLICT (property_id) DO NOTHING`,
    [input.propertyId],
  );
  const col =
    input.bucket === "complimentary"
      ? "complimentary_credits"
      : "purchased_credits";
  await db.query(
    `UPDATE ruth_ai_credit_wallets SET ${col} = ${col} + $1 WHERE property_id = $2`,
    [input.credits, input.propertyId],
  );
  await db.query(
    `INSERT INTO ruth_ai_credit_ledger(property_id, actor_id, operation_source, entry_type, credits_delta, bucket, request_id, notes)
     VALUES($1,$2,'system',$3,$4,$5,$6,$7)`,
    [
      input.propertyId,
      input.actorId,
      input.entryType,
      input.credits,
      input.bucket,
      input.requestId,
      input.notes ?? "",
    ],
  );
}

export async function expireComplimentaryRuthAiCredits(
  db: PoolClient,
  propertyId: string,
  requestId: string,
) {
  const wallet = (
    await db.query(
      "SELECT complimentary_credits FROM ruth_ai_credit_wallets WHERE property_id=$1 FOR UPDATE",
      [propertyId],
    )
  ).rows[0];
  const comp = Number(wallet?.complimentary_credits ?? 0);
  if (comp <= 0) return 0;
  await db.query(
    "UPDATE ruth_ai_credit_wallets SET complimentary_credits = 0 WHERE property_id = $1",
    [propertyId],
  );
  await db.query(
    `INSERT INTO ruth_ai_credit_ledger(property_id, operation_source, entry_type, credits_delta, bucket, request_id, notes)
     VALUES($1,'system','expire',$2,'complimentary',$3,'Monthly complimentary credit expiry')`,
    [propertyId, -comp, requestId],
  );
  return comp;
}

export async function refundRuthAiCredit(
  db: PoolClient,
  input: {
    propertyId: string;
    actorId: string | null;
    bucket: "complimentary" | "purchased";
    requestId: string;
    notes?: string;
  },
) {
  const col =
    input.bucket === "complimentary"
      ? "complimentary_credits"
      : "purchased_credits";
  await db.query(
    `UPDATE ruth_ai_credit_wallets SET ${col} = ${col} + 1 WHERE property_id = $1`,
    [input.propertyId],
  );
  await db.query(
    `INSERT INTO ruth_ai_credit_ledger(property_id, actor_id, operation_source, entry_type, credits_delta, bucket, request_id, notes)
     VALUES($1,$2,'system','refund_failed_op',1,$3,$4,$5)`,
    [
      input.propertyId,
      input.actorId,
      input.bucket,
      input.requestId,
      input.notes ?? "Refund for failed system operation",
    ],
  );
}
