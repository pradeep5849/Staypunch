import type { PoolClient } from "pg";
import { z } from "zod";
import { audit } from "../db";
import { isValidIso4217Currency } from "../global/currency";
import {
  isValidBcp47Locale,
  isValidCountryCode,
  normalizeBcp47Locale,
  normalizeCountryCode,
} from "../global/localization";
import { assertIsoDate, computeBusinessDate } from "../global/time";
import { type Actor, HttpError } from "../security";

export const GUEST_VIP_TIERS = [
  "standard",
  "silver",
  "gold",
  "platinum",
  "vip",
  "blacklisted",
] as const;

export const CONSENT_TYPES = [
  "booking_terms",
  "privacy_policy",
  "marketing_email",
  "marketing_sms",
  "whatsapp",
  "analytics",
  "data_processing",
] as const;

export const GUEST_NOTE_CATEGORIES = [
  "preference",
  "allergy",
  "vip",
  "incident",
  "billing",
  "general",
] as const;

export const PROMO_KINDS = [
  "promo",
  "voucher",
  "gift_card",
  "referral",
  "member_rate",
] as const;

const optionalIsoDate = z
  .string()
  .trim()
  .nullable()
  .optional()
  .refine((v) => {
    if (!v) return true;
    try {
      assertIsoDate(v);
      return true;
    } catch {
      return false;
    }
  }, "Invalid ISO date (YYYY-MM-DD)");

const requiredIsoDate = z
  .string()
  .trim()
  .refine((v) => {
    try {
      assertIsoDate(v);
      return true;
    } catch {
      return false;
    }
  }, "Invalid ISO date (YYYY-MM-DD)");

export function normalizeGuestEmail(
  raw: string | null | undefined,
): string | null {
  if (!raw) return null;
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed || !trimmed.includes("@")) return null;
  return trimmed;
}

export function normalizeGuestPhone(
  raw: string | null | undefined,
): string | null {
  if (!raw) return null;
  const digits = raw.replace(/[^0-9+]/g, "");
  const canonical = digits.startsWith("+")
    ? "+" + digits.slice(1).replace(/\+/g, "")
    : digits.replace(/\+/g, "");
  return canonical.length >= 6 ? canonical : null;
}

export type DuplicateCandidateInput = {
  id: string;
  firstName: string;
  lastName: string;
  fullName: string;
  emailNormalized: string | null;
  phoneNormalized: string | null;
  dateOfBirth: string | null;
};

export type DuplicateScoreResult = {
  guestId: string;
  score: number;
  reasons: string[];
};

export function scoreGuestDuplicate(
  target: Omit<DuplicateCandidateInput, "id">,
  candidate: DuplicateCandidateInput,
): DuplicateScoreResult {
  let score = 0;
  const reasons: string[] = [];

  if (
    target.emailNormalized &&
    candidate.emailNormalized &&
    target.emailNormalized === candidate.emailNormalized
  ) {
    score += 70;
    reasons.push("exact_email");
  }
  if (
    target.phoneNormalized &&
    candidate.phoneNormalized &&
    target.phoneNormalized === candidate.phoneNormalized
  ) {
    score += 65;
    reasons.push("exact_phone");
  }
  const targetName = target.fullName.trim().toLowerCase().replace(/\s+/g, " ");
  const candName = candidate.fullName.trim().toLowerCase().replace(/\s+/g, " ");
  if (targetName && candName && targetName === candName) {
    score += 35;
    reasons.push("exact_name");
  } else if (
    target.lastName.trim().length >= 2 &&
    candidate.lastName.trim().toLowerCase() ===
      target.lastName.trim().toLowerCase() &&
    target.firstName.trim().charAt(0).toLowerCase() ===
      candidate.firstName.trim().charAt(0).toLowerCase()
  ) {
    score += 15;
    reasons.push("matching_surname_and_initial");
  }
  if (
    target.dateOfBirth &&
    candidate.dateOfBirth &&
    target.dateOfBirth === candidate.dateOfBirth
  ) {
    score += 30;
    reasons.push("exact_dob");
  }

  return {
    guestId: candidate.id,
    score: Math.min(100, score),
    reasons,
  };
}

export function calculatePromoDiscountMinor(params: {
  discountType: "percent_bps" | "fixed_minor";
  discountValue: bigint;
  subtotalMinor: bigint;
  remainingBalanceMinor: bigint | null;
}): bigint {
  if (params.subtotalMinor <= BigInt(0) || params.discountValue <= BigInt(0)) {
    return BigInt(0);
  }
  let rawDiscount: bigint;
  if (params.discountType === "percent_bps") {
    // Half-up rounding on basis points (10000 bps = 100%).
    rawDiscount =
      (params.subtotalMinor * params.discountValue + BigInt(5000)) /
      BigInt(10000);
  } else {
    rawDiscount = params.discountValue;
  }
  let capped =
    rawDiscount > params.subtotalMinor ? params.subtotalMinor : rawDiscount;
  if (
    params.remainingBalanceMinor !== null &&
    capped > params.remainingBalanceMinor
  ) {
    capped = params.remainingBalanceMinor;
  }
  return capped < BigInt(0) ? BigInt(0) : capped;
}

export function buildPrintableRegistrationSnapshot(params: {
  propertyName: string;
  propertyAddress: string;
  timezone: string;
  businessDate: string;
  guestFullName: string;
  guestEmail: string | null;
  guestPhone: string | null;
  countryCode: string | null;
  templateName: string;
  termsText: string;
  footerText: string;
  fields: Array<{ key: string; label: string; required?: boolean }>;
  formValues: Record<string, string | boolean | number | null>;
  reservationRef: string | null;
  signedByName: string | null;
  signedAtIso: string | null;
}) {
  return {
    schemaVersion: 1,
    property: {
      name: params.propertyName,
      address: params.propertyAddress,
      timezone: params.timezone,
      businessDate: params.businessDate,
    },
    guest: {
      fullName: params.guestFullName,
      email: params.guestEmail,
      phone: params.guestPhone,
      countryCode: params.countryCode,
    },
    reservationRef: params.reservationRef,
    templateName: params.templateName,
    entries: params.fields.map((f) => ({
      key: f.key,
      label: f.label,
      value: params.formValues[f.key] ?? "",
    })),
    termsText: params.termsText,
    footerText: params.footerText,
    signature: {
      signedByName: params.signedByName,
      signedAt: params.signedAtIso,
    },
  };
}

export const createGuestSchema = z.object({
  firstName: z.string().trim().min(1).max(120),
  lastName: z.string().trim().max(120).default(""),
  email: z.string().trim().email().max(254).nullable().optional(),
  phone: z.string().trim().max(40).nullable().optional(),
  countryCode: z.string().trim().max(4).nullable().optional(),
  preferredLanguage: z.string().trim().max(35).default("en"),
  dateOfBirth: optionalIsoDate,
  vipTier: z.enum(GUEST_VIP_TIERS).default("standard"),
  preferences: z.record(z.string(), z.unknown()).default({}),
  documentMetadata: z.record(z.string(), z.unknown()).default({}),
  retentionUntil: optionalIsoDate,
  consents: z
    .array(
      z.object({
        consentType: z.enum(CONSENT_TYPES),
        granted: z.boolean(),
        sourceChannel: z.string().trim().min(1).max(60).default("direct"),
        policyVersion: z.string().trim().min(1).max(40).default("1.0"),
        notes: z.string().trim().max(300).default(""),
      }),
    )
    .default([]),
});

export const updateGuestSchema = createGuestSchema
  .omit({ consents: true })
  .partial();

export const recordConsentSchema = z.object({
  guestId: z.string().uuid(),
  consentType: z.enum(CONSENT_TYPES),
  granted: z.boolean(),
  sourceChannel: z.string().trim().min(1).max(60).default("direct"),
  policyVersion: z.string().trim().min(1).max(40).default("1.0"),
  ipHash: z.string().trim().max(128).nullable().optional(),
  notes: z.string().trim().max(300).default(""),
});

export const addGuestNoteSchema = z.object({
  guestId: z.string().uuid(),
  category: z.enum(GUEST_NOTE_CATEGORIES).default("general"),
  body: z.string().trim().min(1).max(2000),
  isAlert: z.boolean().default(false),
});

export const mergeGuestsSchema = z.object({
  primaryGuestId: z.string().uuid(),
  duplicateGuestId: z.string().uuid(),
});

export const createRegTemplateSchema = z.object({
  name: z.string().trim().min(2).max(120),
  locale: z.string().trim().max(35).default("en"),
  isDefault: z.boolean().default(false),
  fields: z
    .array(
      z.object({
        key: z
          .string()
          .trim()
          .min(1)
          .max(60)
          .regex(/^[a-zA-Z0-9_]+$/),
        label: z.string().trim().min(1).max(120),
        type: z
          .enum(["text", "date", "select", "checkbox", "textarea"])
          .default("text"),
        required: z.boolean().default(false),
      }),
    )
    .min(1)
    .max(40),
  termsText: z.string().trim().max(4000).default(""),
  footerText: z.string().trim().max(1000).default(""),
});

export const captureRegCardSchema = z.object({
  guestId: z.string().uuid(),
  templateId: z.string().uuid().nullable().optional(),
  reservationRef: z.string().trim().max(80).nullable().optional(),
  formValues: z
    .record(
      z.string(),
      z.union([z.string(), z.boolean(), z.number(), z.null()]),
    )
    .default({}),
  signedByName: z.string().trim().max(160).nullable().optional(),
});

export const createPromoCodeSchema = z.object({
  code: z
    .string()
    .trim()
    .min(3)
    .max(40)
    .transform((s) => s.toUpperCase()),
  kind: z.enum(PROMO_KINDS).default("promo"),
  name: z.string().trim().min(2).max(140),
  discountType: z.enum(["percent_bps", "fixed_minor"]),
  discountValue: z.coerce.bigint().refine((v) => v > BigInt(0), "Must be > 0"),
  currencyCode: z
    .string()
    .trim()
    .transform((s) => s.toUpperCase()),
  initialBalanceMinor: z.coerce.bigint().nullable().optional(),
  minNights: z.coerce.number().int().min(1).max(365).default(1),
  minSpendMinor: z.coerce.bigint().default(BigInt(0)),
  maxUses: z.coerce.number().int().min(1).max(1_000_000).nullable().optional(),
  validFrom: requiredIsoDate,
  validTo: optionalIsoDate,
  active: z.boolean().default(true),
});

export const validatePromoSchema = z.object({
  code: z
    .string()
    .trim()
    .min(3)
    .max(40)
    .transform((s) => s.toUpperCase()),
  stayDate: requiredIsoDate,
  nights: z.coerce.number().int().min(1).max(365),
  subtotalMinor: z.coerce.bigint().refine((v) => v >= BigInt(0)),
  currencyCode: z
    .string()
    .trim()
    .transform((s) => s.toUpperCase()),
});

async function propertyOrgContext(db: PoolClient, propertyId: string) {
  const row = (
    await db.query(
      "SELECT id,organization_id,name,address,timezone,currency_code,night_audit_cutoff_time FROM properties WHERE id=$1",
      [propertyId],
    )
  ).rows[0];
  if (!row) throw new HttpError(404, "Property not found");
  return row as {
    id: string;
    organization_id: string;
    name: string;
    address: string;
    timezone: string | null;
    currency_code: string | null;
    night_audit_cutoff_time: string | null;
  };
}

export async function createGuestProfile(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  rawInput: unknown,
) {
  const d = createGuestSchema.parse(rawInput);
  const prop = await propertyOrgContext(db, propertyId);

  let countryCode: string | null = null;
  if (d.countryCode) {
    const normalized = normalizeCountryCode(d.countryCode);
    if (!isValidCountryCode(normalized)) {
      throw new HttpError(400, "Invalid ISO 3166-1 alpha-2 country code");
    }
    countryCode = normalized;
  }
  const preferredLanguage = normalizeBcp47Locale(d.preferredLanguage);
  if (!isValidBcp47Locale(preferredLanguage)) {
    throw new HttpError(400, "Invalid BCP 47 preferred language tag");
  }

  const fullName = [d.firstName, d.lastName].filter(Boolean).join(" ").trim();
  const emailNorm = normalizeGuestEmail(d.email);
  const phoneNorm = normalizeGuestPhone(d.phone);

  const guest = (
    await db.query(
      `INSERT INTO guests(
         organization_id,primary_property_id,first_name,last_name,full_name,
         email,email_normalized,phone,phone_normalized,country_code,preferred_language,
         date_of_birth,vip_tier,preferences,document_metadata,retention_until,created_by
       ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
       RETURNING *`,
      [
        prop.organization_id,
        propertyId,
        d.firstName,
        d.lastName,
        fullName,
        d.email ?? null,
        emailNorm,
        d.phone ?? null,
        phoneNorm,
        countryCode,
        preferredLanguage,
        d.dateOfBirth ?? null,
        d.vipTier,
        JSON.stringify(d.preferences),
        JSON.stringify(d.documentMetadata),
        d.retentionUntil ?? null,
        user.id,
      ],
    )
  ).rows[0];

  for (const consent of d.consents) {
    await db.query(
      `INSERT INTO guest_consents(
         organization_id,property_id,guest_id,consent_type,granted,
         source_channel,policy_version,notes,actor_id
       ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [
        prop.organization_id,
        propertyId,
        guest.id,
        consent.consentType,
        consent.granted,
        consent.sourceChannel,
        consent.policyVersion,
        consent.notes,
        user.id,
      ],
    );
  }

  await audit(db, user.id, "guest.create", "guest", guest.id);
  return guest;
}

export async function updateGuestProfile(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  guestId: string,
  rawInput: unknown,
) {
  const d = updateGuestSchema.parse(rawInput);
  const prop = await propertyOrgContext(db, propertyId);
  const current = (
    await db.query(
      "SELECT * FROM guests WHERE id=$1 AND organization_id=$2 FOR UPDATE",
      [guestId, prop.organization_id],
    )
  ).rows[0];
  if (!current) throw new HttpError(404, "Guest profile not found");
  if (current.merged_into_guest_id) {
    throw new HttpError(
      409,
      "Cannot update a guest profile that has been merged into another profile",
    );
  }

  const firstName = d.firstName ?? current.first_name;
  const lastName = d.lastName ?? current.last_name;
  const fullName = [firstName, lastName].filter(Boolean).join(" ").trim();
  const nextEmail = d.email !== undefined ? d.email : current.email;
  const nextPhone = d.phone !== undefined ? d.phone : current.phone;

  let countryCode = current.country_code as string | null;
  if (d.countryCode !== undefined) {
    if (!d.countryCode) {
      countryCode = null;
    } else {
      const normalized = normalizeCountryCode(d.countryCode);
      if (!isValidCountryCode(normalized)) {
        throw new HttpError(400, "Invalid ISO 3166-1 alpha-2 country code");
      }
      countryCode = normalized;
    }
  }
  let preferredLanguage = current.preferred_language as string;
  if (d.preferredLanguage !== undefined) {
    preferredLanguage = normalizeBcp47Locale(d.preferredLanguage);
    if (!isValidBcp47Locale(preferredLanguage)) {
      throw new HttpError(400, "Invalid BCP 47 preferred language tag");
    }
  }

  const updated = (
    await db.query(
      `UPDATE guests
       SET first_name=$1,last_name=$2,full_name=$3,
           email=$4,email_normalized=$5,phone=$6,phone_normalized=$7,
           country_code=$8,preferred_language=$9,date_of_birth=$10,
           vip_tier=$11,preferences=$12,document_metadata=$13,retention_until=$14
       WHERE id=$15 AND organization_id=$16
       RETURNING *`,
      [
        firstName,
        lastName,
        fullName,
        nextEmail ?? null,
        normalizeGuestEmail(nextEmail),
        nextPhone ?? null,
        normalizeGuestPhone(nextPhone),
        countryCode,
        preferredLanguage,
        d.dateOfBirth !== undefined ? d.dateOfBirth : current.date_of_birth,
        d.vipTier ?? current.vip_tier,
        JSON.stringify(d.preferences ?? current.preferences ?? {}),
        JSON.stringify(d.documentMetadata ?? current.document_metadata ?? {}),
        d.retentionUntil !== undefined
          ? d.retentionUntil
          : current.retention_until,
        guestId,
        prop.organization_id,
      ],
    )
  ).rows[0];

  await audit(db, user.id, "guest.update", "guest", guestId);
  return updated;
}

export async function findGuestDuplicates(
  db: PoolClient,
  propertyId: string,
  params: {
    guestId?: string;
    firstName?: string;
    lastName?: string;
    email?: string | null;
    phone?: string | null;
    dateOfBirth?: string | null;
    minScore?: number;
  },
) {
  const prop = await propertyOrgContext(db, propertyId);
  let target: Omit<DuplicateCandidateInput, "id">;
  let excludeId: string | null = params.guestId ?? null;

  if (params.guestId) {
    const existing = (
      await db.query(
        `SELECT id,first_name,last_name,full_name,email_normalized,phone_normalized,
                to_char(date_of_birth,'YYYY-MM-DD') AS dob
         FROM guests WHERE id=$1 AND organization_id=$2`,
        [params.guestId, prop.organization_id],
      )
    ).rows[0];
    if (!existing) throw new HttpError(404, "Guest profile not found");
    target = {
      firstName: existing.first_name,
      lastName: existing.last_name,
      fullName: existing.full_name,
      emailNormalized: existing.email_normalized,
      phoneNormalized: existing.phone_normalized,
      dateOfBirth: existing.dob,
    };
  } else {
    const first = (params.firstName ?? "").trim();
    const last = (params.lastName ?? "").trim();
    target = {
      firstName: first,
      lastName: last,
      fullName: [first, last].filter(Boolean).join(" ").trim(),
      emailNormalized: normalizeGuestEmail(params.email),
      phoneNormalized: normalizeGuestPhone(params.phone),
      dateOfBirth: params.dateOfBirth ?? null,
    };
    excludeId = null;
  }

  const candidates = (
    await db.query(
      `SELECT id,first_name,last_name,full_name,email_normalized,phone_normalized,
              to_char(date_of_birth,'YYYY-MM-DD') AS dob
       FROM guests
       WHERE organization_id=$1
         AND merged_into_guest_id IS NULL
         AND ($2::uuid IS NULL OR id <> $2)
         AND (
           ($3::text IS NOT NULL AND email_normalized = $3)
           OR ($4::text IS NOT NULL AND phone_normalized = $4)
           OR ($5::text <> '' AND lower(full_name) = lower($5))
           OR ($6::text <> '' AND lower(last_name) = lower($6))
         )
       LIMIT 100`,
      [
        prop.organization_id,
        excludeId,
        target.emailNormalized,
        target.phoneNormalized,
        target.fullName,
        target.lastName,
      ],
    )
  ).rows;

  const threshold = params.minScore ?? 30;
  return candidates
    .map((c) =>
      scoreGuestDuplicate(target, {
        id: c.id,
        firstName: c.first_name,
        lastName: c.last_name,
        fullName: c.full_name,
        emailNormalized: c.email_normalized,
        phoneNormalized: c.phone_normalized,
        dateOfBirth: c.dob,
      }),
    )
    .filter((r) => r.score >= threshold)
    .sort((a, b) => b.score - a.score);
}

export async function mergeGuestProfiles(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  rawInput: unknown,
) {
  const { primaryGuestId, duplicateGuestId } =
    mergeGuestsSchema.parse(rawInput);
  if (primaryGuestId === duplicateGuestId) {
    throw new HttpError(400, "Cannot merge a guest profile into itself");
  }
  const prop = await propertyOrgContext(db, propertyId);

  // Deterministic lock ordering by UUID to prevent merge deadlocks.
  const orderedIds = [primaryGuestId, duplicateGuestId].sort();
  const locked = (
    await db.query(
      "SELECT * FROM guests WHERE organization_id=$1 AND id = ANY($2::uuid[]) ORDER BY id FOR UPDATE",
      [prop.organization_id, orderedIds],
    )
  ).rows;

  const primary = locked.find((r) => r.id === primaryGuestId);
  const duplicate = locked.find((r) => r.id === duplicateGuestId);
  if (!primary || !duplicate) {
    throw new HttpError(404, "Both guest profiles must exist in organization");
  }
  if (primary.merged_into_guest_id) {
    throw new HttpError(409, "Primary guest profile is already merged");
  }
  if (duplicate.merged_into_guest_id) {
    if (duplicate.merged_into_guest_id === primaryGuestId) {
      return { primary, mergedGuestId: duplicateGuestId, alreadyMerged: true };
    }
    throw new HttpError(
      409,
      "Duplicate guest profile was already merged into another guest",
    );
  }

  // Fill missing contact/preference attributes on primary without losing primary's existing values.
  const mergedPrefs = {
    ...(duplicate.preferences ?? {}),
    ...(primary.preferences ?? {}),
  };
  const nextEmail = primary.email ?? duplicate.email;
  const nextPhone = primary.phone ?? duplicate.phone;
  const nextCountry = primary.country_code ?? duplicate.country_code;
  const nextDob = primary.date_of_birth ?? duplicate.date_of_birth;

  const updatedPrimary = (
    await db.query(
      `UPDATE guests
       SET email=$1,email_normalized=$2,phone=$3,phone_normalized=$4,
           country_code=$5,date_of_birth=$6,preferences=$7
       WHERE id=$8 AND organization_id=$9
       RETURNING *`,
      [
        nextEmail ?? null,
        normalizeGuestEmail(nextEmail),
        nextPhone ?? null,
        normalizeGuestPhone(nextPhone),
        nextCountry ?? null,
        nextDob ?? null,
        JSON.stringify(mergedPrefs),
        primaryGuestId,
        prop.organization_id,
      ],
    )
  ).rows[0];

  // Re-associate operational notes & registration cards to the surviving primary guest.
  await db.query(
    "UPDATE guest_notes SET guest_id=$1 WHERE guest_id=$2 AND organization_id=$3",
    [primaryGuestId, duplicateGuestId, prop.organization_id],
  );
  await db.query(
    "UPDATE guest_registration_cards SET guest_id=$1 WHERE guest_id=$2 AND organization_id=$3",
    [primaryGuestId, duplicateGuestId, prop.organization_id],
  );

  // Copy effective consents from duplicate to primary via append-only inserts (preserving full consent audit trail).
  const dupConsents = (
    await db.query(
      `SELECT DISTINCT ON (consent_type) consent_type,granted,source_channel,policy_version,property_id
       FROM guest_consents
       WHERE organization_id=$1 AND guest_id=$2
       ORDER BY consent_type,captured_at DESC,id DESC`,
      [prop.organization_id, duplicateGuestId],
    )
  ).rows;
  for (const c of dupConsents) {
    const primaryHas = (
      await db.query(
        "SELECT 1 FROM guest_consents WHERE organization_id=$1 AND guest_id=$2 AND consent_type=$3 LIMIT 1",
        [prop.organization_id, primaryGuestId, c.consent_type],
      )
    ).rowCount;
    if (!primaryHas) {
      await db.query(
        `INSERT INTO guest_consents(
           organization_id,property_id,guest_id,consent_type,granted,
           source_channel,policy_version,notes,actor_id
         ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [
          prop.organization_id,
          c.property_id ?? propertyId,
          primaryGuestId,
          c.consent_type,
          c.granted,
          c.source_channel,
          c.policy_version,
          `carried_from_merged_guest:${duplicateGuestId}`,
          user.id,
        ],
      );
    }
  }

  // Mark duplicate non-destructively as merged.
  await db.query(
    "UPDATE guests SET merged_into_guest_id=$1 WHERE id=$2 AND organization_id=$3",
    [primaryGuestId, duplicateGuestId, prop.organization_id],
  );

  await audit(db, user.id, "guest.merge", "guest", primaryGuestId);

  return {
    primary: updatedPrimary,
    mergedGuestId: duplicateGuestId,
    alreadyMerged: false,
  };
}

export async function recordGuestConsent(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  rawInput: unknown,
) {
  const d = recordConsentSchema.parse(rawInput);
  const prop = await propertyOrgContext(db, propertyId);
  const guest = (
    await db.query("SELECT id FROM guests WHERE id=$1 AND organization_id=$2", [
      d.guestId,
      prop.organization_id,
    ])
  ).rows[0];
  if (!guest) throw new HttpError(404, "Guest profile not found");

  const entry = (
    await db.query(
      `INSERT INTO guest_consents(
         organization_id,property_id,guest_id,consent_type,granted,
         source_channel,policy_version,ip_hash,notes,actor_id
       ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       RETURNING *`,
      [
        prop.organization_id,
        propertyId,
        d.guestId,
        d.consentType,
        d.granted,
        d.sourceChannel,
        d.policyVersion,
        d.ipHash ?? null,
        d.notes,
        user.id,
      ],
    )
  ).rows[0];

  await audit(db, user.id, "guest.consent.record", "guest", d.guestId);
  return entry;
}

export async function getEffectiveGuestConsents(
  db: PoolClient,
  propertyId: string,
  guestId: string,
) {
  const prop = await propertyOrgContext(db, propertyId);
  const rows = (
    await db.query(
      `SELECT DISTINCT ON (consent_type)
              id,consent_type,granted,source_channel,policy_version,captured_at
       FROM guest_consents
       WHERE organization_id=$1 AND guest_id=$2
       ORDER BY consent_type,captured_at DESC,id DESC`,
      [prop.organization_id, guestId],
    )
  ).rows;
  const effective: Record<
    string,
    { granted: boolean; policyVersion: string; capturedAt: string }
  > = {};
  for (const r of rows) {
    effective[r.consent_type] = {
      granted: Boolean(r.granted),
      policyVersion: r.policy_version,
      capturedAt: new Date(r.captured_at).toISOString(),
    };
  }
  return effective;
}

export async function addGuestNote(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  rawInput: unknown,
) {
  const d = addGuestNoteSchema.parse(rawInput);
  const prop = await propertyOrgContext(db, propertyId);
  const guest = (
    await db.query("SELECT id FROM guests WHERE id=$1 AND organization_id=$2", [
      d.guestId,
      prop.organization_id,
    ])
  ).rows[0];
  if (!guest) throw new HttpError(404, "Guest profile not found");

  const note = (
    await db.query(
      `INSERT INTO guest_notes(organization_id,property_id,guest_id,category,body,is_alert,created_by)
       VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
      [
        prop.organization_id,
        propertyId,
        d.guestId,
        d.category,
        d.body,
        d.isAlert,
        user.id,
      ],
    )
  ).rows[0];

  await audit(db, user.id, "guest.note.create", "guest_note", note.id);
  return note;
}

export async function anonymizeGuestProfile(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  guestId: string,
) {
  const prop = await propertyOrgContext(db, propertyId);
  const updated = (
    await db.query(
      `UPDATE guests
       SET first_name='Anonymized',last_name='Guest',full_name='Anonymized Guest',
           email=NULL,email_normalized=NULL,phone=NULL,phone_normalized=NULL,
           date_of_birth=NULL,preferences='{}'::jsonb,document_metadata='{}'::jsonb,
           anonymized_at=now()
       WHERE id=$1 AND organization_id=$2
       RETURNING *`,
      [guestId, prop.organization_id],
    )
  ).rows[0];
  if (!updated) throw new HttpError(404, "Guest profile not found");
  await audit(db, user.id, "guest.anonymize", "guest", guestId);
  return updated;
}

export async function createRegistrationCardTemplate(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  rawInput: unknown,
) {
  const d = createRegTemplateSchema.parse(rawInput);
  const locale = normalizeBcp47Locale(d.locale);
  if (!isValidBcp47Locale(locale)) {
    throw new HttpError(400, "Invalid BCP 47 locale");
  }
  if (d.isDefault) {
    await db.query(
      "UPDATE registration_card_templates SET is_default=false WHERE property_id=$1 AND is_default=true",
      [propertyId],
    );
  }
  const tpl = (
    await db.query(
      `INSERT INTO registration_card_templates(
         property_id,name,locale,is_default,fields,terms_text,footer_text,created_by
       ) VALUES($1,$2,$3,$4,$5,$6,$7,$8)
       RETURNING *`,
      [
        propertyId,
        d.name,
        locale,
        d.isDefault,
        JSON.stringify(d.fields),
        d.termsText,
        d.footerText,
        user.id,
      ],
    )
  ).rows[0];
  await audit(
    db,
    user.id,
    "registration_template.create",
    "registration_card_template",
    tpl.id,
  );
  return tpl;
}

export async function captureRegistrationCard(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  rawInput: unknown,
  nowUtc = new Date(),
) {
  const d = captureRegCardSchema.parse(rawInput);
  const prop = await propertyOrgContext(db, propertyId);
  const guest = (
    await db.query("SELECT * FROM guests WHERE id=$1 AND organization_id=$2", [
      d.guestId,
      prop.organization_id,
    ])
  ).rows[0];
  if (!guest) throw new HttpError(404, "Guest profile not found");

  let tpl: {
    id: string;
    name: string;
    fields: Array<{ key: string; label: string; required?: boolean }>;
    terms_text: string;
    footer_text: string;
  } | null = null;
  if (d.templateId) {
    tpl =
      (
        await db.query(
          "SELECT id,name,fields,terms_text,footer_text FROM registration_card_templates WHERE id=$1 AND property_id=$2",
          [d.templateId, propertyId],
        )
      ).rows[0] ?? null;
    if (!tpl) throw new HttpError(404, "Registration card template not found");
  } else {
    tpl =
      (
        await db.query(
          "SELECT id,name,fields,terms_text,footer_text FROM registration_card_templates WHERE property_id=$1 ORDER BY is_default DESC,created_at ASC LIMIT 1",
          [propertyId],
        )
      ).rows[0] ?? null;
  }

  const fields = tpl?.fields ?? [];
  for (const field of fields) {
    if (field.required) {
      const val = d.formValues[field.key];
      if (val === undefined || val === null || val === "") {
        throw new HttpError(
          400,
          `Required registration card field missing: ${field.label}`,
        );
      }
    }
  }

  const tz = prop.timezone || "UTC";
  const businessDate = computeBusinessDate(
    nowUtc,
    tz,
    String(prop.night_audit_cutoff_time ?? "04:00:00"),
  );
  const signedAt = d.signedByName ? nowUtc : null;

  const snapshot = buildPrintableRegistrationSnapshot({
    propertyName: prop.name,
    propertyAddress: prop.address,
    timezone: tz,
    businessDate,
    guestFullName: guest.full_name,
    guestEmail: guest.email,
    guestPhone: guest.phone,
    countryCode: guest.country_code,
    templateName: tpl?.name ?? "Standard Registration Card",
    termsText: tpl?.terms_text ?? "",
    footerText: tpl?.footer_text ?? "",
    fields,
    formValues: d.formValues,
    reservationRef: d.reservationRef ?? null,
    signedByName: d.signedByName ?? null,
    signedAtIso: signedAt ? signedAt.toISOString() : null,
  });

  const card = (
    await db.query(
      `INSERT INTO guest_registration_cards(
         organization_id,property_id,guest_id,template_id,reservation_ref,
         business_date,form_values,signed_at,signed_by_name,printable_snapshot,created_by
       ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
       RETURNING *`,
      [
        prop.organization_id,
        propertyId,
        d.guestId,
        tpl?.id ?? null,
        d.reservationRef ?? null,
        businessDate,
        JSON.stringify(d.formValues),
        signedAt,
        d.signedByName ?? null,
        JSON.stringify(snapshot),
        user.id,
      ],
    )
  ).rows[0];

  await audit(
    db,
    user.id,
    "registration_card.capture",
    "guest_registration_card",
    card.id,
  );
  return card;
}

export async function createPromoCode(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  rawInput: unknown,
) {
  const d = createPromoCodeSchema.parse(rawInput);
  const prop = await propertyOrgContext(db, propertyId);
  if (!isValidIso4217Currency(d.currencyCode)) {
    throw new HttpError(400, "Invalid ISO 4217 currency code");
  }
  if (prop.currency_code && prop.currency_code !== d.currencyCode) {
    throw new HttpError(
      400,
      `Promo currency ${d.currencyCode} must match property currency ${prop.currency_code}`,
    );
  }
  if (d.discountType === "percent_bps" && d.discountValue > BigInt(10000)) {
    throw new HttpError(
      400,
      "Percentage discount cannot exceed 100% (10000 bps)",
    );
  }
  if (d.validTo && d.validTo < d.validFrom) {
    throw new HttpError(400, "validTo must be on or after validFrom");
  }
  const initialBal =
    d.kind === "gift_card"
      ? (d.initialBalanceMinor ?? d.discountValue)
      : (d.initialBalanceMinor ?? null);

  const promo = (
    await db.query(
      `INSERT INTO promo_codes(
         property_id,code,kind,name,discount_type,discount_value,currency_code,
         initial_balance_minor,remaining_balance_minor,min_nights,min_spend_minor,
         max_uses,valid_from,valid_to,active,created_by
       ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
       RETURNING *`,
      [
        propertyId,
        d.code,
        d.kind,
        d.name,
        d.discountType,
        d.discountValue.toString(),
        d.currencyCode,
        initialBal !== null ? initialBal.toString() : null,
        initialBal !== null ? initialBal.toString() : null,
        d.minNights,
        d.minSpendMinor.toString(),
        d.maxUses ?? null,
        d.validFrom,
        d.validTo ?? null,
        d.active,
        user.id,
      ],
    )
  ).rows[0];

  await audit(db, user.id, "promo_code.create", "promo_code", promo.id);
  return promo;
}

export async function validatePromoCode(
  db: PoolClient,
  propertyId: string,
  rawInput: unknown,
) {
  const d = validatePromoSchema.parse(rawInput);
  const promo = (
    await db.query(
      `SELECT *,to_char(valid_from,'YYYY-MM-DD') AS vf,to_char(valid_to,'YYYY-MM-DD') AS vt
       FROM promo_codes
       WHERE property_id=$1 AND code=$2`,
      [propertyId, d.code],
    )
  ).rows[0];

  if (!promo) {
    return { valid: false, reason: "Promo code not found", discountMinor: "0" };
  }
  if (!promo.active) {
    return {
      valid: false,
      reason: "Promo code is inactive",
      discountMinor: "0",
    };
  }
  if (promo.currency_code !== d.currencyCode) {
    return {
      valid: false,
      reason: `Promo currency ${promo.currency_code} does not match ${d.currencyCode}`,
      discountMinor: "0",
    };
  }
  if (d.stayDate < promo.vf || (promo.vt && d.stayDate > promo.vt)) {
    return {
      valid: false,
      reason: "Promo code is outside its valid date window",
      discountMinor: "0",
    };
  }
  if (d.nights < Number(promo.min_nights)) {
    return {
      valid: false,
      reason: `Minimum stay of ${promo.min_nights} nights required`,
      discountMinor: "0",
    };
  }
  if (d.subtotalMinor < BigInt(promo.min_spend_minor)) {
    return {
      valid: false,
      reason: "Minimum spend requirement not met",
      discountMinor: "0",
    };
  }
  if (
    promo.max_uses !== null &&
    Number(promo.used_count) >= Number(promo.max_uses)
  ) {
    return {
      valid: false,
      reason: "Promo code redemption limit reached",
      discountMinor: "0",
    };
  }
  const remaining =
    promo.remaining_balance_minor !== null
      ? BigInt(promo.remaining_balance_minor)
      : null;
  if (remaining !== null && remaining <= BigInt(0)) {
    return {
      valid: false,
      reason: "Gift card / voucher balance exhausted",
      discountMinor: "0",
    };
  }

  const discountMinor = calculatePromoDiscountMinor({
    discountType: promo.discount_type,
    discountValue: BigInt(promo.discount_value),
    subtotalMinor: d.subtotalMinor,
    remainingBalanceMinor: remaining,
  });

  return {
    valid: true,
    promoId: promo.id as string,
    code: promo.code as string,
    kind: promo.kind as string,
    name: promo.name as string,
    currencyCode: promo.currency_code as string,
    discountMinor: discountMinor.toString(),
  };
}

export async function consumePromoCodeInTransaction(
  db: PoolClient,
  propertyId: string,
  code: string,
  stayDate: string,
  nights: number,
  subtotalMinor: bigint,
  currencyCode: string,
) {
  const promo = (
    await db.query(
      `SELECT *,to_char(valid_from,'YYYY-MM-DD') AS vf,to_char(valid_to,'YYYY-MM-DD') AS vt
       FROM promo_codes
       WHERE property_id=$1 AND code=$2
       FOR UPDATE`,
      [propertyId, code.trim().toUpperCase()],
    )
  ).rows[0];
  if (!promo || !promo.active) {
    throw new HttpError(400, "Promo code is invalid or inactive");
  }
  if (promo.currency_code !== currencyCode) {
    throw new HttpError(400, "Promo code currency mismatch");
  }
  if (stayDate < promo.vf || (promo.vt && stayDate > promo.vt)) {
    throw new HttpError(400, "Promo code is outside its valid date window");
  }
  if (nights < Number(promo.min_nights)) {
    throw new HttpError(400, "Promo code minimum nights not met");
  }
  if (subtotalMinor < BigInt(promo.min_spend_minor)) {
    throw new HttpError(400, "Promo code minimum spend not met");
  }
  if (
    promo.max_uses !== null &&
    Number(promo.used_count) >= Number(promo.max_uses)
  ) {
    throw new HttpError(409, "Promo code usage limit exceeded");
  }
  const remaining =
    promo.remaining_balance_minor !== null
      ? BigInt(promo.remaining_balance_minor)
      : null;
  if (remaining !== null && remaining <= BigInt(0)) {
    throw new HttpError(409, "Voucher / gift card balance exhausted");
  }

  const discountMinor = calculatePromoDiscountMinor({
    discountType: promo.discount_type,
    discountValue: BigInt(promo.discount_value),
    subtotalMinor,
    remainingBalanceMinor: remaining,
  });

  const nextRemaining = remaining !== null ? remaining - discountMinor : null;
  await db.query(
    `UPDATE promo_codes
     SET used_count=used_count+1,
         remaining_balance_minor=$1
     WHERE id=$2`,
    [nextRemaining !== null ? nextRemaining.toString() : null, promo.id],
  );

  return {
    promoId: promo.id as string,
    code: promo.code as string,
    kind: promo.kind as string,
    discountMinor,
  };
}
