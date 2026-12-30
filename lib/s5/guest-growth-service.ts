import { randomBytes } from "node:crypto";
import type { PoolClient } from "pg";
import { z } from "zod";
import { audit } from "../db";
import { evaluateDpdpMinorProtection } from "../s2/dpdp-compliance";
import { getEffectiveGuestConsents } from "../s2/guest-crm";
import { HttpError, type Actor } from "../security";

const templateSchema = z.object({
  propertyId: z.string().uuid(),
  templateCode: z.string().regex(/^[a-z0-9_-]{2,64}$/),
  channel: z.enum(["whatsapp", "email", "sms", "in_app"]).default("whatsapp"),
  locale: z.string().trim().min(2).max(16).default("en"),
  subject: z.string().max(180).default(""),
  bodyTemplate: z.string().trim().min(5).max(4000),
  approvalStatus: z
    .enum(["draft", "approved_sandbox", "paused"])
    .default("approved_sandbox"),
});

const journeySchema = z.object({
  propertyId: z.string().uuid(),
  journeyName: z.string().trim().min(2).max(120),
  triggerStage: z.enum([
    "booking_confirmed",
    "pre_arrival",
    "during_stay",
    "post_stay",
    "abandoned_cart",
  ]),
  offsetHours: z.coerce.number().int().min(-720).max(720).default(0),
  channel: z.enum(["whatsapp", "email", "sms", "in_app"]).default("whatsapp"),
  templateId: z.string().uuid().nullable().optional(),
  isActive: z.boolean().default(true),
});

const dispatchMessageSchema = z.object({
  propertyId: z.string().uuid(),
  guestId: z.string().uuid(),
  reservationId: z.string().uuid().nullable().optional(),
  channel: z.enum(["whatsapp", "email", "sms", "in_app"]).default("whatsapp"),
  consentChannel: z
    .enum(["marketing_whatsapp", "marketing_email", "marketing_sms", "service"])
    .default("marketing_whatsapp"),
  subject: z.string().max(180).default(""),
  body: z.string().trim().min(1).max(4000),
  locale: z.string().trim().min(2).max(16).default("en"),
});

const reviewSurveySchema = z.object({
  propertyId: z.string().uuid(),
  guestId: z.string().uuid().nullable().optional(),
  reservationId: z.string().uuid().nullable().optional(),
  sourceChannel: z.string().trim().min(2).max(48).default("direct_survey"),
  overallRating: z.coerce.number().int().min(1).max(5),
  cleanlinessRating: z.coerce
    .number()
    .int()
    .min(1)
    .max(5)
    .nullable()
    .optional(),
  serviceRating: z.coerce.number().int().min(1).max(5).nullable().optional(),
  comment: z.string().max(4000).default(""),
});

const resolveReviewSchema = z.object({
  propertyId: z.string().uuid(),
  reviewId: z.string().uuid(),
  issueStatus: z.enum(["in_progress", "resolved"]),
  resolutionNotes: z.string().trim().min(2).max(2000),
});

const loyaltyProgramSchema = z
  .object({
    propertyId: z.string().uuid(),
    programName: z.string().trim().min(2).max(120),
    currencyCode: z.string().regex(/^[A-Z]{3}$/),
    pointsPerUnitMinor: z.coerce.bigint().min(BigInt(1)).default(BigInt(10000)),
    silverThreshold: z.coerce.number().int().min(0).default(1000),
    goldThreshold: z.coerce.number().int().min(0).default(5000),
    platinumThreshold: z.coerce.number().int().min(0).default(15000),
    memberDiscountBps: z.coerce.number().int().min(0).max(5000).default(500),
    referralBonusPoints: z.coerce.number().int().min(0).default(250),
  })
  .refine(
    (d) =>
      d.goldThreshold >= d.silverThreshold &&
      d.platinumThreshold >= d.goldThreshold,
    "Tier thresholds must be ascending (silver <= gold <= platinum)",
  );

const enrollLoyaltySchema = z.object({
  propertyId: z.string().uuid(),
  guestId: z.string().uuid(),
});

const loyaltyMovementSchema = z.object({
  propertyId: z.string().uuid(),
  accountId: z.string().uuid(),
  movementKind: z.enum([
    "earn_stay",
    "redeem_voucher",
    "referral_bonus",
    "manual_adjust",
    "expire",
  ]),
  pointsDelta: z.coerce
    .number()
    .int()
    .refine((n) => n !== 0, "pointsDelta cannot be 0"),
  referenceCode: z.string().max(80).default(""),
  notes: z.string().max(500).default(""),
});

const knowledgeBaseSchema = z.object({
  propertyId: z.string().uuid(),
  topic: z.string().trim().min(2).max(120),
  locale: z.string().trim().min(2).max(16).default("en"),
  keywords: z.array(z.string().trim().min(1).max(64)).min(1),
  answerText: z.string().trim().min(5).max(4000),
});

const askAiSchema = z.object({
  propertyId: z.string().uuid(),
  guestId: z.string().uuid().nullable().optional(),
  reservationId: z.string().uuid().nullable().optional(),
  channel: z
    .enum(["whatsapp", "email", "sms", "ota", "qr_portal", "web_chat"])
    .default("web_chat"),
  question: z.string().trim().min(2).max(2000),
  locale: z.string().trim().min(2).max(16).default("en"),
});

const digitalCheckinSchema = z.object({
  propertyId: z.string().uuid(),
  reservationId: z.string().uuid().nullable().optional(),
  guestId: z.string().uuid(),
  jurisdictionCountry: z.string().regex(/^[A-Z]{2}$/),
  documentType: z.enum([
    "passport",
    "national_id",
    "drivers_license",
    "visa",
    "other",
  ]),
  rawDocumentNumber: z.string().trim().min(4).max(48),
  consentRecorded: z.literal(true),
  estimatedArrivalTime: z.string().max(40).default(""),
  specialRequests: z.string().max(1000).default(""),
});

const HANDOFF_TRIGGER_TERMS = [
  "refund",
  "chargeback",
  "dispute",
  "complaint",
  "emergency",
  "medical",
  "police",
  "legal",
  "lawyer",
  "discount",
  "price match",
  "cancel",
  "manager",
  "human",
];

// ─── Pure Deterministic Helpers ──────────────────────────────────────────────

export function resolveLoyaltyTier(
  lifetimePoints: number,
  thresholds: { silver: number; gold: number; platinum: number },
): "member" | "silver" | "gold" | "platinum" {
  if (lifetimePoints >= thresholds.platinum) return "platinum";
  if (lifetimePoints >= thresholds.gold) return "gold";
  if (lifetimePoints >= thresholds.silver) return "silver";
  return "member";
}

export function maskKycDocumentNumber(raw: string): string {
  const cleaned = raw.trim().replace(/\s+/g, "");
  if (cleaned.length <= 4) return "****";
  return `${"*".repeat(Math.max(4, cleaned.length - 4))}${cleaned.slice(-4)}`;
}

export interface GroundedKnowledgeEntry {
  id: string;
  topic: string;
  locale: string;
  keywords: string[];
  answerText: string;
}

/**
 * Deterministic property-grounded FAQ answerer with strict anti-hallucination
 * guardrails and mandatory human handoff triggers (J-07, J-08).
 */
export function answerFromGroundedKnowledgeBase(input: {
  question: string;
  entries: GroundedKnowledgeEntry[];
  propertyName: string;
}) {
  const qLower = input.question.toLowerCase();
  const hitEscalation = HANDOFF_TRIGGER_TERMS.find((term) =>
    qLower.includes(term),
  );
  if (hitEscalation) {
    return {
      grounded: false,
      requiresHumanHandoff: true,
      handoffReason: `Sensitive/escalation term detected ('${hitEscalation}')`,
      confidenceBps: 0,
      citedEntryIds: [] as string[],
      replyText: `I have routed your message to the ${input.propertyName} team so a staff member can assist you directly.`,
    };
  }

  const qTokens = new Set(
    qLower
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter((t) => t.length >= 3),
  );

  let best: { entry: GroundedKnowledgeEntry; score: number } | null = null;
  for (const entry of input.entries) {
    let score = 0;
    for (const kw of entry.keywords) {
      const kwLower = kw.toLowerCase();
      if (qLower.includes(kwLower)) score += 3;
    }
    const topicTokens = entry.topic
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter((t) => t.length >= 3);
    for (const tt of topicTokens) {
      if (qTokens.has(tt)) score += 2;
    }
    if (score > 0 && (!best || score > best.score)) {
      best = { entry, score };
    }
  }

  if (!best || best.score < 3) {
    return {
      grounded: false,
      requiresHumanHandoff: true,
      handoffReason: "No verified property knowledge-base entry matched",
      confidenceBps: best ? 4000 : 0,
      citedEntryIds: [] as string[],
      replyText: `I could not verify that detail in ${input.propertyName}'s published property guide, so I have handed this conversation to a team member.`,
    };
  }

  const confidenceBps = Math.min(9800, 7000 + best.score * 450);
  return {
    grounded: true,
    requiresHumanHandoff: false,
    handoffReason: null,
    confidenceBps,
    citedEntryIds: [best.entry.id],
    replyText: `${best.entry.answerText} (Source: ${best.entry.topic})`,
  };
}

// ─── PostgreSQL Domain Services ───────────────────────────────────────────────

export async function createGuestMessageTemplate(
  db: PoolClient,
  user: Actor,
  rawInput: unknown,
) {
  const d = templateSchema.parse(rawInput);
  const row = (
    await db.query(
      `INSERT INTO guest_message_templates(
         property_id, template_code, channel, locale, subject,
         body_template, approval_status, created_by
       )
       VALUES($1,$2,$3,$4,$5,$6,$7,$8)
       ON CONFLICT(property_id, template_code, channel, locale) DO UPDATE SET
         subject=EXCLUDED.subject,
         body_template=EXCLUDED.body_template,
         approval_status=EXCLUDED.approval_status
       RETURNING *`,
      [
        d.propertyId,
        d.templateCode,
        d.channel,
        d.locale,
        d.subject,
        d.bodyTemplate,
        d.approvalStatus,
        user.id,
      ],
    )
  ).rows[0];
  await audit(
    db,
    user.id,
    "guest_message_template.saved",
    "guest_message_templates",
    row.id,
  );
  return row;
}

export async function createGuestJourney(
  db: PoolClient,
  user: Actor,
  rawInput: unknown,
) {
  const d = journeySchema.parse(rawInput);
  const row = (
    await db.query(
      `INSERT INTO guest_journeys(
         property_id, journey_name, trigger_stage, offset_hours, channel,
         template_id, require_consent, is_active, created_by
       )
       VALUES($1,$2,$3,$4,$5,$6,true,$7,$8)
       RETURNING *`,
      [
        d.propertyId,
        d.journeyName,
        d.triggerStage,
        d.offsetHours,
        d.channel,
        d.templateId ?? null,
        d.isActive,
        user.id,
      ],
    )
  ).rows[0];
  await audit(db, user.id, "guest_journey.created", "guest_journeys", row.id);
  return row;
}

/**
 * Consent-gated sandbox message dispatcher (J-01, J-02, J-03).
 * Strictly verifies guest_consents before logging a sandbox_mock outbound message;
 * NEVER dispatches live external WhatsApp/SMS messages without approved provider activation.
 */
export async function dispatchConsentGatedGuestMessage(
  db: PoolClient,
  user: Actor,
  rawInput: unknown,
) {
  const d = dispatchMessageSchema.parse(rawInput);
  const guest = (
    await db.query<{ id: string }>(
      "SELECT g.id FROM guests g JOIN properties p ON p.organization_id=g.organization_id WHERE g.id=$1 AND p.id=$2",
      [d.guestId, d.propertyId],
    )
  ).rows[0];
  if (!guest) throw new HttpError(404, "Guest not found");

  // Strictly enforce consent & opt-out for WhatsApp, Email, and SMS marketing channels!
  if (d.consentChannel !== "service") {
    const guestDobRow = (
      await db.query<{ dob: string | null }>(
        `SELECT to_char(g.date_of_birth, 'YYYY-MM-DD') AS dob
         FROM guests g
         JOIN properties p ON p.organization_id = g.organization_id
         WHERE g.id=$1 AND p.id=$2`,
        [d.guestId, d.propertyId],
      )
    ).rows[0];
    const minorGuard = evaluateDpdpMinorProtection({
      dateOfBirthIso: guestDobRow?.dob ?? null,
    });
    if (minorGuard.isMinorUnder18 && minorGuard.marketingAndTrackingBlocked) {
      throw new HttpError(
        403,
        `DPDP Rules 2025 under-18 protection: promotional/marketing message (${d.consentChannel}) is blocked for minor guests`,
      );
    }

    const consents = await getEffectiveGuestConsents(
      db,
      d.propertyId,
      d.guestId,
    );
    const channelMap: Record<string, string> = {
      marketing_whatsapp: "whatsapp",
      marketing_email: "email",
      marketing_sms: "sms",
    };
    const key = channelMap[d.consentChannel] ?? d.consentChannel;
    const entry = consents[key] ?? consents[d.consentChannel];
    if (!entry || entry.granted !== true) {
      throw new HttpError(
        403,
        `Guest has not granted active opt-in consent for ${d.consentChannel}; outbound message blocked`,
      );
    }
  }

  let thread = (
    await db.query<{ id: string }>(
      `SELECT id FROM unified_inbox_threads
       WHERE property_id=$1 AND guest_id=$2 AND channel=$3
       ORDER BY last_message_at DESC LIMIT 1`,
      [d.propertyId, d.guestId, d.channel],
    )
  ).rows[0];
  if (!thread) {
    thread = (
      await db.query<{ id: string }>(
        `INSERT INTO unified_inbox_threads(
           property_id, guest_id, reservation_id, channel, subject, handoff_status
         )
         VALUES($1,$2,$3,$4,$5,'human_active')
         RETURNING id`,
        [
          d.propertyId,
          d.guestId,
          d.reservationId ?? null,
          d.channel,
          d.subject || `${d.channel} guest conversation`,
        ],
      )
    ).rows[0];
  } else {
    await db.query(
      "UPDATE unified_inbox_threads SET last_message_at=now() WHERE id=$1",
      [thread.id],
    );
  }

  const msg = (
    await db.query(
      `INSERT INTO unified_inbox_messages(
         property_id, thread_id, direction, sender_kind, delivery_mode,
         consent_verified, body, locale, created_by
       )
       VALUES($1,$2,'outbound','system_journey','sandbox_mock',true,$3,$4,$5)
       RETURNING *`,
      [d.propertyId, thread.id, d.body, d.locale, user.id],
    )
  ).rows[0];

  await audit(
    db,
    user.id,
    "guest_message.dispatched_sandbox",
    "unified_inbox_messages",
    String(msg.id),
  );
  return { threadId: thread.id, message: msg };
}

export async function recordGuestReviewSurvey(
  db: PoolClient,
  user: Actor,
  rawInput: unknown,
) {
  const d = reviewSurveySchema.parse(rawInput);
  const sentiment =
    d.overallRating >= 4
      ? "positive"
      : d.overallRating === 3
        ? "neutral"
        : "negative";
  const issueStatus = d.overallRating <= 3 ? "open" : "none";
  const row = (
    await db.query(
      `INSERT INTO guest_reviews_surveys(
         property_id, guest_id, reservation_id, source_channel, overall_rating,
         cleanliness_rating, service_rating, sentiment_band, comment, issue_status
       )
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       RETURNING *`,
      [
        d.propertyId,
        d.guestId ?? null,
        d.reservationId ?? null,
        d.sourceChannel,
        d.overallRating,
        d.cleanlinessRating ?? null,
        d.serviceRating ?? null,
        sentiment,
        d.comment,
        issueStatus,
      ],
    )
  ).rows[0];
  await audit(
    db,
    user.id,
    "guest_review.recorded",
    "guest_reviews_surveys",
    row.id,
  );
  return row;
}

export async function resolveGuestReviewIssue(
  db: PoolClient,
  user: Actor,
  rawInput: unknown,
) {
  const d = resolveReviewSchema.parse(rawInput);
  const row = (
    await db.query(
      `UPDATE guest_reviews_surveys
       SET issue_status=$3,
           resolution_notes=$4,
           resolved_by=CASE WHEN $3='resolved' THEN $5 ELSE resolved_by END,
           resolved_at=CASE WHEN $3='resolved' THEN now() ELSE resolved_at END
       WHERE id=$1 AND property_id=$2
       RETURNING *`,
      [d.reviewId, d.propertyId, d.issueStatus, d.resolutionNotes, user.id],
    )
  ).rows[0];
  if (!row) throw new HttpError(404, "Guest review not found");
  await audit(
    db,
    user.id,
    "guest_review.resolved",
    "guest_reviews_surveys",
    row.id,
  );
  return row;
}

export async function upsertLoyaltyProgram(
  db: PoolClient,
  user: Actor,
  rawInput: unknown,
) {
  const d = loyaltyProgramSchema.parse(rawInput);
  const row = (
    await db.query(
      `INSERT INTO loyalty_programs(
         property_id, program_name, currency_code, points_per_unit_minor,
         silver_threshold, gold_threshold, platinum_threshold,
         member_discount_bps, referral_bonus_points, created_by
       )
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       ON CONFLICT(property_id) DO UPDATE SET
         program_name=EXCLUDED.program_name,
         currency_code=EXCLUDED.currency_code,
         points_per_unit_minor=EXCLUDED.points_per_unit_minor,
         silver_threshold=EXCLUDED.silver_threshold,
         gold_threshold=EXCLUDED.gold_threshold,
         platinum_threshold=EXCLUDED.platinum_threshold,
         member_discount_bps=EXCLUDED.member_discount_bps,
         referral_bonus_points=EXCLUDED.referral_bonus_points
       RETURNING id, property_id, program_name, currency_code,
                 points_per_unit_minor::text, silver_threshold, gold_threshold,
                 platinum_threshold, member_discount_bps, referral_bonus_points, is_active`,
      [
        d.propertyId,
        d.programName,
        d.currencyCode,
        d.pointsPerUnitMinor.toString(),
        d.silverThreshold,
        d.goldThreshold,
        d.platinumThreshold,
        d.memberDiscountBps,
        d.referralBonusPoints,
        user.id,
      ],
    )
  ).rows[0];
  await audit(db, user.id, "loyalty_program.saved", "loyalty_programs", row.id);
  return row;
}

export async function enrollGuestLoyaltyAccount(
  db: PoolClient,
  user: Actor,
  rawInput: unknown,
) {
  const d = enrollLoyaltySchema.parse(rawInput);
  const guest = (
    await db.query<{ id: string }>(
      "SELECT g.id FROM guests g JOIN properties p ON p.organization_id=g.organization_id WHERE g.id=$1 AND p.id=$2",
      [d.guestId, d.propertyId],
    )
  ).rows[0];
  if (!guest) throw new HttpError(404, "Guest not found");

  const code = randomBytes(4).toString("hex").toUpperCase();
  const row = (
    await db.query(
      `INSERT INTO loyalty_accounts(
         property_id, guest_id, member_code, referral_code
       )
       VALUES($1,$2,$3,$4)
       ON CONFLICT(property_id, guest_id) DO UPDATE SET status='active'
       RETURNING *`,
      [d.propertyId, d.guestId, `SP-${code}`, `REF-${code}`],
    )
  ).rows[0];
  await audit(
    db,
    user.id,
    "loyalty_account.enrolled",
    "loyalty_accounts",
    row.id,
  );
  return row;
}

export async function recordLoyaltyPointsMovement(
  db: PoolClient,
  user: Actor,
  rawInput: unknown,
) {
  const d = loyaltyMovementSchema.parse(rawInput);
  const acct = (
    await db.query<{
      id: string;
      points_balance: number;
      lifetime_points: number;
    }>(
      "SELECT id, points_balance, lifetime_points FROM loyalty_accounts WHERE id=$1 AND property_id=$2 FOR UPDATE",
      [d.accountId, d.propertyId],
    )
  ).rows[0];
  if (!acct) throw new HttpError(404, "Loyalty account not found");

  const nextBalance = acct.points_balance + d.pointsDelta;
  if (nextBalance < 0) {
    throw new HttpError(
      400,
      `Insufficient loyalty points balance (${acct.points_balance})`,
    );
  }
  const nextLifetime =
    d.pointsDelta > 0
      ? acct.lifetime_points + d.pointsDelta
      : acct.lifetime_points;

  const program = (
    await db.query<{
      silver_threshold: number;
      gold_threshold: number;
      platinum_threshold: number;
    }>(
      "SELECT silver_threshold, gold_threshold, platinum_threshold FROM loyalty_programs WHERE property_id=$1",
      [d.propertyId],
    )
  ).rows[0];

  const nextTier = resolveLoyaltyTier(nextLifetime, {
    silver: program?.silver_threshold ?? 1000,
    gold: program?.gold_threshold ?? 5000,
    platinum: program?.platinum_threshold ?? 15000,
  });

  const updatedAccount = (
    await db.query(
      `UPDATE loyalty_accounts
       SET points_balance=$3, lifetime_points=$4, tier=$5
       WHERE id=$1 AND property_id=$2
       RETURNING *`,
      [d.accountId, d.propertyId, nextBalance, nextLifetime, nextTier],
    )
  ).rows[0];

  const ledgerEntry = (
    await db.query(
      `INSERT INTO loyalty_points_ledger(
         property_id, account_id, movement_kind, points_delta,
         balance_after, reference_code, notes, created_by
       )
       VALUES($1,$2,$3,$4,$5,$6,$7,$8)
       RETURNING *`,
      [
        d.propertyId,
        d.accountId,
        d.movementKind,
        d.pointsDelta,
        nextBalance,
        d.referenceCode,
        d.notes,
        user.id,
      ],
    )
  ).rows[0];

  await audit(
    db,
    user.id,
    "loyalty_points.recorded",
    "loyalty_points_ledger",
    String(ledgerEntry.id),
  );
  return { account: updatedAccount, ledgerEntry };
}

export async function upsertKnowledgeBaseEntry(
  db: PoolClient,
  user: Actor,
  rawInput: unknown,
) {
  const d = knowledgeBaseSchema.parse(rawInput);
  const row = (
    await db.query(
      `INSERT INTO property_knowledge_base(
         property_id, topic, locale, keywords, answer_text, created_by
       )
       VALUES($1,$2,$3,$4,$5,$6)
       RETURNING *`,
      [d.propertyId, d.topic, d.locale, d.keywords, d.answerText, user.id],
    )
  ).rows[0];
  await audit(
    db,
    user.id,
    "knowledge_base.created",
    "property_knowledge_base",
    row.id,
  );
  return row;
}

export async function askGroundedPropertyAssistant(
  db: PoolClient,
  user: Actor,
  rawInput: unknown,
) {
  const d = askAiSchema.parse(rawInput);
  const prop = (
    await db.query<{ name: string }>(
      "SELECT name FROM properties WHERE id=$1",
      [d.propertyId],
    )
  ).rows[0];
  if (!prop) throw new HttpError(404, "Property not found");

  const kbRows = (
    await db.query<{
      id: string;
      topic: string;
      locale: string;
      keywords: string[];
      answer_text: string;
    }>(
      `SELECT id, topic, locale, keywords, answer_text
       FROM property_knowledge_base
       WHERE property_id=$1 AND is_active=true
       ORDER BY CASE WHEN locale=$2 THEN 0 ELSE 1 END, updated_at DESC`,
      [d.propertyId, d.locale],
    )
  ).rows;

  const response = answerFromGroundedKnowledgeBase({
    question: d.question,
    propertyName: prop.name,
    entries: kbRows.map((r) => ({
      id: r.id,
      topic: r.topic,
      locale: r.locale,
      keywords: r.keywords,
      answerText: r.answer_text,
    })),
  });

  const thread = (
    await db.query<{ id: string; handoff_status: string }>(
      `INSERT INTO unified_inbox_threads(
         property_id, guest_id, reservation_id, channel, subject, handoff_status
       )
       VALUES($1,$2,$3,$4,$5,$6)
       RETURNING id, handoff_status`,
      [
        d.propertyId,
        d.guestId ?? null,
        d.reservationId ?? null,
        d.channel,
        d.question.slice(0, 100),
        response.requiresHumanHandoff ? "human_required" : "ai_assisted",
      ],
    )
  ).rows[0];

  await db.query(
    `INSERT INTO unified_inbox_messages(
       property_id, thread_id, direction, sender_kind, delivery_mode,
       consent_verified, body, locale, created_by
     )
     VALUES($1,$2,'inbound','guest','in_app_logged',true,$3,$4,$5)`,
    [d.propertyId, thread.id, d.question, d.locale, user.id],
  );

  const aiMsg = (
    await db.query(
      `INSERT INTO unified_inbox_messages(
         property_id, thread_id, direction, sender_kind, delivery_mode,
         consent_verified, body, locale, grounding_citations, created_by
       )
       VALUES($1,$2,'outbound','ai_draft','in_app_logged',true,$3,$4,$5,$6)
       RETURNING *`,
      [
        d.propertyId,
        thread.id,
        response.replyText,
        d.locale,
        JSON.stringify(response.citedEntryIds),
        user.id,
      ],
    )
  ).rows[0];

  await audit(
    db,
    user.id,
    response.requiresHumanHandoff
      ? "ai_concierge.human_handoff"
      : "ai_concierge.grounded_reply",
    "unified_inbox_threads",
    thread.id,
  );
  return { thread, aiMessage: aiMsg, ...response };
}

export async function submitDigitalCheckinKyc(
  db: PoolClient,
  user: Actor,
  rawInput: unknown,
) {
  const d = digitalCheckinSchema.parse(rawInput);
  const masked = maskKycDocumentNumber(d.rawDocumentNumber);
  const row = (
    await db.query(
      `INSERT INTO digital_checkin_submissions(
         property_id, reservation_id, guest_id, jurisdiction_country,
         document_type, masked_document_number, consent_recorded,
         estimated_arrival_time, special_requests
       )
       VALUES($1,$2,$3,$4,$5,$6,true,$7,$8)
       RETURNING *`,
      [
        d.propertyId,
        d.reservationId ?? null,
        d.guestId,
        d.jurisdictionCountry,
        d.documentType,
        masked,
        d.estimatedArrivalTime,
        d.specialRequests,
      ],
    )
  ).rows[0];
  await audit(
    db,
    user.id,
    "digital_checkin.submitted",
    "digital_checkin_submissions",
    row.id,
  );
  return row;
}

export async function getGuestGrowthOverview(
  db: PoolClient,
  propertyId: string,
) {
  const boundaries = (
    await db.query(
      "SELECT id, name, boundary_kind, sandbox_enabled, live_production_enabled, certification_status, notes FROM growth_provider_boundaries ORDER BY boundary_kind, name",
    )
  ).rows;
  const templates = (
    await db.query(
      "SELECT * FROM guest_message_templates WHERE property_id=$1 ORDER BY created_at DESC LIMIT 30",
      [propertyId],
    )
  ).rows;
  const journeys = (
    await db.query(
      "SELECT * FROM guest_journeys WHERE property_id=$1 ORDER BY trigger_stage, created_at DESC LIMIT 30",
      [propertyId],
    )
  ).rows;
  const threads = (
    await db.query(
      "SELECT * FROM unified_inbox_threads WHERE property_id=$1 ORDER BY last_message_at DESC LIMIT 30",
      [propertyId],
    )
  ).rows;
  const reviews = (
    await db.query(
      "SELECT * FROM guest_reviews_surveys WHERE property_id=$1 ORDER BY created_at DESC LIMIT 30",
      [propertyId],
    )
  ).rows;
  const loyaltyProgram =
    (
      await db.query(
        "SELECT id, property_id, program_name, currency_code, points_per_unit_minor::text, silver_threshold, gold_threshold, platinum_threshold, member_discount_bps, referral_bonus_points, is_active FROM loyalty_programs WHERE property_id=$1",
        [propertyId],
      )
    ).rows[0] ?? null;
  const loyaltyAccounts = (
    await db.query(
      `SELECT la.*, g.first_name, g.last_name, g.email
       FROM loyalty_accounts la
       JOIN guests g ON g.id = la.guest_id
       WHERE la.property_id=$1
       ORDER BY la.lifetime_points DESC LIMIT 30`,
      [propertyId],
    )
  ).rows;
  const knowledgeBase = (
    await db.query(
      "SELECT * FROM property_knowledge_base WHERE property_id=$1 ORDER BY topic ASC LIMIT 50",
      [propertyId],
    )
  ).rows;
  const digitalCheckins = (
    await db.query(
      `SELECT dc.*, g.first_name, g.last_name
       FROM digital_checkin_submissions dc
       JOIN guests g ON g.id = dc.guest_id
       WHERE dc.property_id=$1
       ORDER BY dc.created_at DESC LIMIT 30`,
      [propertyId],
    )
  ).rows;

  const avgRating =
    reviews.length > 0
      ? Number(
          (
            reviews.reduce((s, r) => s + Number(r.overall_rating), 0) /
            reviews.length
          ).toFixed(2),
        )
      : null;

  return {
    boundaries,
    templates,
    journeys,
    threads,
    reviews,
    reputationSummary: {
      totalReviews: reviews.length,
      averageRating: avgRating,
      openIssues: reviews.filter((r) => r.issue_status === "open").length,
    },
    loyaltyProgram,
    loyaltyAccounts,
    knowledgeBase,
    digitalCheckins,
  };
}
