import { buildMfaEventKey, queueRoutedEvent } from "../email/events";
import {
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import type { PoolClient } from "pg";
import { z } from "zod";
import { audit } from "../db";
import {
  decryptProviderCredential,
  encryptProviderCredential,
} from "../s4/credential-vault";
import { HttpError, propertyAccess, type Actor } from "../security";

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function encodeBase32(buffer: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = "";
  for (const byte of buffer) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

export function decodeBase32(input: string): Buffer {
  const cleaned = input
    .toUpperCase()
    .replace(/=+$/g, "")
    .replace(/[^A-Z2-7]/g, "");
  if (cleaned.length < 16) {
    throw new HttpError(400, "Invalid Base32 TOTP secret");
  }
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const ch of cleaned) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) throw new HttpError(400, "Invalid Base32 character");
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

export function generateBase32Secret(byteLength = 20): string {
  return encodeBase32(randomBytes(byteLength));
}

export function computeTotpCode(
  base32Secret: string,
  timestampMs = Date.now(),
  periodSeconds = 30,
  digits = 6,
): string {
  const key = decodeBase32(base32Secret);
  const counter = BigInt(Math.floor(timestampMs / 1000 / periodSeconds));
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeBigUInt64BE(counter, 0);
  const hmac = createHmac("sha1", key).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  const mod = 10 ** digits;
  return String(binary % mod).padStart(digits, "0");
}

export function verifyTotpCode(
  base32Secret: string,
  code: string,
  timestampMs = Date.now(),
  windowSteps = 1,
): boolean {
  const normalized = code.trim().replace(/\s+/g, "");
  if (!/^\d{6}$/.test(normalized)) return false;
  const providedBuf = Buffer.from(normalized, "utf8");
  for (let offset = -windowSteps; offset <= windowSteps; offset += 1) {
    const expected = computeTotpCode(
      base32Secret,
      timestampMs + offset * 30_000,
    );
    const expectedBuf = Buffer.from(expected, "utf8");
    if (
      providedBuf.length === expectedBuf.length &&
      timingSafeEqual(providedBuf, expectedBuf)
    ) {
      return true;
    }
  }
  return false;
}

export function buildOtpAuthUri(
  issuer: string,
  accountEmail: string,
  base32Secret: string,
): string {
  const label = encodeURIComponent(`${issuer}:${accountEmail}`);
  return `otpauth://totp/${label}?secret=${encodeURIComponent(base32Secret)}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
}

export function hashPublicApiKey(rawKey: string): string {
  return createHash("sha256").update(rawKey, "utf8").digest("hex");
}

export function signOutboundWebhookPayload(
  payloadJson: string,
  signingSecret: string,
  timestampSec: number,
): string {
  return createHmac("sha256", signingSecret)
    .update(`${timestampSec}.${payloadJson}`, "utf8")
    .digest("hex");
}

export function scoreBookingFraudRisk(input: {
  amountMinor: number;
  leadTimeHours: number;
  isNewGuest: boolean;
  failedPaymentCount: number;
  countryMismatch: boolean;
  identityConsentVerified: boolean;
}): {
  riskScore: number;
  riskLevel: "low" | "medium" | "high" | "blocked";
  signals: string[];
  recommendedAction: string;
} {
  let score = 0;
  const signals: string[] = [];
  if (input.amountMinor >= 250_000) {
    score += 25;
    signals.push("high_value_transaction");
  } else if (input.amountMinor >= 100_000) {
    score += 12;
    signals.push("elevated_value_transaction");
  }
  if (input.leadTimeHours <= 6) {
    score += 20;
    signals.push("same_day_short_lead_booking");
  }
  if (input.isNewGuest) {
    score += 10;
    signals.push("first_time_guest_profile");
  }
  if (input.failedPaymentCount >= 2) {
    score += 30;
    signals.push("multiple_failed_payment_attempts");
  } else if (input.failedPaymentCount === 1) {
    score += 12;
    signals.push("prior_failed_payment_attempt");
  }
  if (input.countryMismatch) {
    score += 20;
    signals.push("billing_country_mismatch");
  }
  if (!input.identityConsentVerified) {
    score += 10;
    signals.push("identity_verification_pending");
  } else {
    score = Math.max(0, score - 10);
    signals.push("consented_identity_verified");
  }

  const riskScore = Math.max(0, Math.min(100, score));
  const riskLevel: "low" | "medium" | "high" | "blocked" =
    riskScore >= 80
      ? "blocked"
      : riskScore >= 55
        ? "high"
        : riskScore >= 30
          ? "medium"
          : "low";
  const recommendedAction =
    riskLevel === "blocked"
      ? "Block instant confirmation and require verified manual manager approval."
      : riskLevel === "high"
        ? "Require consented ID verification and deposit pre-authorization before check-in."
        : riskLevel === "medium"
          ? "Flag for front-desk ID check at arrival."
          : "Proceed with standard booking confirmation.";

  return { riskScore, riskLevel, signals, recommendedAction };
}

function generateRecoveryCode(): string {
  const raw = randomBytes(4).toString("hex").toUpperCase();
  return `STAY-${raw.slice(0, 4)}-${raw.slice(4, 8)}`;
}

function hashRecoveryCode(code: string): string {
  return createHash("sha256")
    .update(code.trim().toUpperCase(), "utf8")
    .digest("hex");
}

export async function enrollUserTotpMfa(
  db: PoolClient,
  actor: Actor,
  propertyId: string,
) {
  const secret = generateBase32Secret(20);
  const envelope = encryptProviderCredential({ totpSecret: secret });
  const encodedEnvelope = Buffer.from(JSON.stringify(envelope), "utf8");

  await db.query(
    `DELETE FROM auth_factors WHERE user_id=$1 AND verified_at IS NULL`,
    [actor.id],
  );
  const factorRes = await db.query<{
    id: string;
    key_version: string;
    created_at: string;
  }>(
    `INSERT INTO auth_factors(user_id, type, encrypted_secret, key_version)
     VALUES($1, 'totp', $2, $3)
     RETURNING id, key_version, created_at`,
    [actor.id, encodedEnvelope, envelope.keyVersion],
  );
  const factor = factorRes.rows[0];

  await db.query(`DELETE FROM recovery_codes WHERE user_id=$1`, [actor.id]);
  const recoveryCodes: string[] = [];
  for (let i = 0; i < 8; i += 1) {
    const code = generateRecoveryCode();
    recoveryCodes.push(code);
    await db.query(
      `INSERT INTO recovery_codes(user_id, code_hash) VALUES($1, $2)`,
      [actor.id, hashRecoveryCode(code)],
    );
  }

  await audit(db, actor.id, "s6.mfa.totp.enroll", "property", propertyId);
  return {
    factorId: factor.id,
    secret,
    otpauthUri: buildOtpAuthUri("StayPunch360", actor.email, secret),
    recoveryCodes,
  };
}

const verifyMfaSchema = z.object({
  propertyId: z.string().uuid(),
  factorId: z.string().uuid().optional(),
  code: z.string().trim().min(6).max(32),
});

export async function verifyUserTotpMfa(
  db: PoolClient,
  actor: Actor,
  rawInput: unknown,
) {
  const input = verifyMfaSchema.parse(rawInput);
  const factorRes = await db.query<{
    id: string;
    encrypted_secret: Buffer;
    verified_at: string | null;
  }>(
    input.factorId
      ? `SELECT id, encrypted_secret, verified_at FROM auth_factors WHERE id=$1 AND user_id=$2`
      : `SELECT id, encrypted_secret, verified_at FROM auth_factors WHERE user_id=$1 ORDER BY created_at DESC LIMIT 1`,
    input.factorId ? [input.factorId, actor.id] : [actor.id],
  );
  const factor = factorRes.rows[0];
  if (!factor) {
    throw new HttpError(404, "No TOTP MFA factor enrolled for this account");
  }

  const envelope = JSON.parse(factor.encrypted_secret.toString("utf8")) as {
    encryptedPayload: string;
    encryptionIv: string;
    encryptionTag: string;
  };
  const decrypted = decryptProviderCredential(envelope);
  const secret = decrypted.totpSecret ?? "";
  let method: "totp" | "recovery_code" | null = null;

  if (verifyTotpCode(secret, input.code)) {
    method = "totp";
  } else {
    const codeHash = hashRecoveryCode(input.code);
    const consumed = await db.query<{ code_hash: string }>(
      `UPDATE recovery_codes
       SET used_at = now()
       WHERE user_id = $1 AND code_hash = $2 AND used_at IS NULL
       RETURNING code_hash`,
      [actor.id, codeHash],
    );
    if (consumed.rowCount && consumed.rowCount > 0) {
      method = "recovery_code";
    }
  }

  if (!method) {
    throw new HttpError(400, "Invalid TOTP verification code or recovery code");
  }

  await db.query(
    `UPDATE auth_factors SET verified_at = COALESCE(verified_at, now()) WHERE id=$1`,
    [factor.id],
  );
  const remaining = (
    await db.query<{ c: string }>(
      `SELECT count(*) c FROM recovery_codes WHERE user_id=$1 AND used_at IS NULL`,
      [actor.id],
    )
  ).rows[0];

  if (!factor.verified_at && process.env.EMAIL_EVENTS_ENABLED === "true") {
    await queueRoutedEvent(db, {
      topic: "mfa_enabled",
      eventKey: buildMfaEventKey("mfa_enabled", actor.id, factor.id),
      sourceId: actor.id,
      propertyId: input.propertyId,
    });
  }

  await audit(db, actor.id, "s6.mfa.totp.verify", "property", input.propertyId);
  return {
    verified: true,
    method,
    factorId: factor.id,
    remainingRecoveryCodes: Number(remaining?.c ?? 0),
  };
}

export async function disableTotpFactor(
  db: PoolClient,
  actor: Actor,
  propertyId: string,
  factorId: string,
) {
  await propertyAccess(db, actor, propertyId, "modules.use");
  const removed = await db.query<{ id: string }>(
    `DELETE FROM auth_factors WHERE id=$1 AND user_id=$2 RETURNING id`,
    [factorId, actor.id],
  );
  if (!removed.rowCount) {
    throw new HttpError(404, "MFA factor not found");
  }
  if (process.env.EMAIL_EVENTS_ENABLED === "true") {
    await queueRoutedEvent(db, {
      topic: "mfa_disabled",
      eventKey: buildMfaEventKey("mfa_disabled", actor.id, factorId),
      sourceId: actor.id,
      propertyId,
    });
  }
  await audit(db, actor.id, "s6.mfa.totp.disable", "property", propertyId);
  return { disabled: true, factorId };
}

const ssoProviderSchema = z.object({
  propertyId: z.string().uuid(),
  protocol: z.enum(["saml2", "oidc"]),
  providerName: z.string().trim().min(2).max(120),
  domain: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9.-]+\.[a-z]{2,}$/),
  issuerUrl: z
    .string()
    .trim()
    .url()
    .refine((v) => v.startsWith("https://"), "HTTPS issuer URL required"),
  ssoEntrypoint: z
    .string()
    .trim()
    .url()
    .refine((v) => v.startsWith("https://"), "HTTPS SSO entrypoint required"),
  enforceSso: z.boolean().default(false),
  scimEnabled: z.boolean().default(false),
  liveProductionEnabled: z.boolean().optional(),
});

export async function upsertEnterpriseSsoProvider(
  db: PoolClient,
  actor: Actor,
  rawInput: unknown,
) {
  const input = ssoProviderSchema.parse(rawInput);
  if (input.liveProductionEnabled) {
    throw new HttpError(
      403,
      "Live production SSO activation is disabled until separate owner approval",
    );
  }
  const prop = (
    await db.query<{ organization_id: string }>(
      "SELECT organization_id FROM properties WHERE id=$1",
      [input.propertyId],
    )
  ).rows[0];
  if (!prop) throw new HttpError(404, "Property not found");

  const res = await db.query(
    `INSERT INTO enterprise_sso_providers(
       property_id, organization_id, protocol, provider_name, domain,
       issuer_url, sso_entrypoint, enforce_sso, scim_enabled,
       live_production_enabled, created_by
     ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,false,$10)
     ON CONFLICT (property_id, domain) DO UPDATE SET
       protocol = EXCLUDED.protocol,
       provider_name = EXCLUDED.provider_name,
       issuer_url = EXCLUDED.issuer_url,
       sso_entrypoint = EXCLUDED.sso_entrypoint,
       enforce_sso = EXCLUDED.enforce_sso,
       scim_enabled = EXCLUDED.scim_enabled
     RETURNING *`,
    [
      input.propertyId,
      prop.organization_id,
      input.protocol,
      input.providerName,
      input.domain,
      input.issuerUrl,
      input.ssoEntrypoint,
      input.enforceSso,
      input.scimEnabled,
      actor.id,
    ],
  );
  await audit(
    db,
    actor.id,
    "s6.enterprise_sso.upsert",
    "property",
    input.propertyId,
  );
  return res.rows[0];
}

const customRbacRoleSchema = z.object({
  propertyId: z.string().uuid(),
  roleCode: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9_-]{2,48}$/),
  roleName: z.string().trim().min(2).max(100),
  baseRole: z.enum(["owner", "manager", "staff"]),
  permissions: z.array(z.string().trim().min(2).max(80)).min(1).max(60),
  isActive: z.boolean().default(true),
});

export async function upsertCustomRbacRole(
  db: PoolClient,
  actor: Actor,
  rawInput: unknown,
) {
  const input = customRbacRoleSchema.parse(rawInput);
  const res = await db.query(
    `INSERT INTO custom_rbac_roles(
       property_id, role_code, role_name, base_role, permissions, is_active, created_by
     ) VALUES($1,$2,$3,$4,$5::jsonb,$6,$7)
     ON CONFLICT (property_id, role_code) DO UPDATE SET
       role_name = EXCLUDED.role_name,
       base_role = EXCLUDED.base_role,
       permissions = EXCLUDED.permissions,
       is_active = EXCLUDED.is_active
     RETURNING *`,
    [
      input.propertyId,
      input.roleCode,
      input.roleName,
      input.baseRole,
      JSON.stringify([...new Set(input.permissions)]),
      input.isActive,
      actor.id,
    ],
  );
  await audit(
    db,
    actor.id,
    "s6.custom_rbac.upsert",
    "property",
    input.propertyId,
  );
  return res.rows[0];
}

const publicApiClientSchema = z.object({
  propertyId: z.string().uuid(),
  clientName: z.string().trim().min(2).max(120),
  scopes: z.array(z.string().trim().min(2).max(80)).min(1).max(30),
  rateLimitRpm: z.coerce.number().int().min(1).max(10000).default(60),
});

export async function createPublicApiClient(
  db: PoolClient,
  actor: Actor,
  rawInput: unknown,
) {
  const input = publicApiClientSchema.parse(rawInput);
  const rawApiKey = `sp360_sbx_${randomBytes(20).toString("hex")}`;
  const keyPrefix = rawApiKey.slice(0, 16);
  const keyHash = hashPublicApiKey(rawApiKey);

  const res = await db.query(
    `INSERT INTO public_api_clients(
       property_id, client_name, key_prefix, key_hash, scopes, rate_limit_rpm, status, created_by
     ) VALUES($1,$2,$3,$4,$5::jsonb,$6,'active',$7)
     RETURNING id, property_id, client_name, key_prefix, scopes, rate_limit_rpm, status, created_at`,
    [
      input.propertyId,
      input.clientName,
      keyPrefix,
      keyHash,
      JSON.stringify([...new Set(input.scopes)]),
      input.rateLimitRpm,
      actor.id,
    ],
  );
  await audit(
    db,
    actor.id,
    "s6.public_api_client.create",
    "property",
    input.propertyId,
  );
  return {
    client: res.rows[0],
    oneTimeApiKey: rawApiKey,
  };
}

const revokeApiClientSchema = z.object({
  propertyId: z.string().uuid(),
  clientId: z.string().uuid(),
});

export async function revokePublicApiClient(
  db: PoolClient,
  actor: Actor,
  rawInput: unknown,
) {
  const input = revokeApiClientSchema.parse(rawInput);
  const res = await db.query(
    `UPDATE public_api_clients
     SET status = 'revoked'
     WHERE id = $1 AND property_id = $2
     RETURNING id, client_name, key_prefix, status`,
    [input.clientId, input.propertyId],
  );
  if (!res.rowCount) {
    throw new HttpError(404, "Public API client not found");
  }
  await audit(
    db,
    actor.id,
    "s6.public_api_client.revoke",
    "property",
    input.propertyId,
  );
  return res.rows[0];
}

const outboundWebhookSchema = z.object({
  propertyId: z.string().uuid(),
  endpointName: z.string().trim().min(2).max(120),
  targetUrl: z
    .string()
    .trim()
    .url()
    .refine((v) => v.startsWith("https://"), "HTTPS target URL required"),
  subscribedEvents: z.array(z.string().trim().min(2).max(80)).min(1).max(30),
  signingSecret: z.string().trim().min(16).max(200).optional(),
  liveProductionEnabled: z.boolean().optional(),
});

export async function upsertOutboundWebhookEndpoint(
  db: PoolClient,
  actor: Actor,
  rawInput: unknown,
) {
  const input = outboundWebhookSchema.parse(rawInput);
  if (input.liveProductionEnabled) {
    throw new HttpError(
      403,
      "Live outbound webhook dispatch is disabled until separate owner approval",
    );
  }
  const secretValue =
    input.signingSecret ?? `whsec_sbx_${randomBytes(20).toString("hex")}`;
  const envelope = encryptProviderCredential({ webhookSecret: secretValue });

  const res = await db.query(
    `INSERT INTO outbound_webhook_endpoints(
       property_id, endpoint_name, target_url, subscribed_events,
       encrypted_secret, encryption_iv, encryption_tag, secret_fingerprint,
       is_active, live_production_enabled, created_by
     ) VALUES($1,$2,$3,$4::jsonb,$5,$6,$7,$8,true,false,$9)
     ON CONFLICT (property_id, endpoint_name) DO UPDATE SET
       target_url = EXCLUDED.target_url,
       subscribed_events = EXCLUDED.subscribed_events,
       encrypted_secret = EXCLUDED.encrypted_secret,
       encryption_iv = EXCLUDED.encryption_iv,
       encryption_tag = EXCLUDED.encryption_tag,
       secret_fingerprint = EXCLUDED.secret_fingerprint,
       is_active = true
     RETURNING id, property_id, endpoint_name, target_url, subscribed_events,
               secret_fingerprint, is_active, live_production_enabled, created_at`,
    [
      input.propertyId,
      input.endpointName,
      input.targetUrl,
      JSON.stringify([...new Set(input.subscribedEvents)]),
      envelope.encryptedPayload,
      envelope.encryptionIv,
      envelope.encryptionTag,
      envelope.secretFingerprint,
      actor.id,
    ],
  );
  const sampleTimestamp = Math.floor(Date.now() / 1000);
  const sampleSignature = signOutboundWebhookPayload(
    JSON.stringify({ event: "webhook.ping", propertyId: input.propertyId }),
    secretValue,
    sampleTimestamp,
  );
  await audit(
    db,
    actor.id,
    "s6.outbound_webhook.upsert",
    "property",
    input.propertyId,
  );
  return {
    endpoint: res.rows[0],
    sampleSignature,
  };
}

const franchiseStandardSchema = z.object({
  propertyId: z.string().uuid(),
  standardCode: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9_-]{2,40}$/),
  brandName: z.string().trim().min(2).max(120),
  category: z.enum([
    "operations",
    "pricing",
    "branding",
    "sustainability",
    "security",
    "guest_experience",
  ]),
  policyRules: z.record(z.string(), z.unknown()).default({}),
  complianceStatus: z
    .enum(["draft", "compliant", "review_required", "non_compliant"])
    .default("compliant"),
});

export async function upsertFranchiseBrandStandard(
  db: PoolClient,
  actor: Actor,
  rawInput: unknown,
) {
  const input = franchiseStandardSchema.parse(rawInput);
  const prop = (
    await db.query<{ organization_id: string }>(
      "SELECT organization_id FROM properties WHERE id=$1",
      [input.propertyId],
    )
  ).rows[0];
  if (!prop) throw new HttpError(404, "Property not found");

  const res = await db.query(
    `INSERT INTO franchise_brand_standards(
       property_id, organization_id, standard_code, brand_name, category,
       policy_rules, compliance_status, created_by
     ) VALUES($1,$2,$3,$4,$5,$6::jsonb,$7,$8)
     ON CONFLICT (property_id, standard_code) DO UPDATE SET
       brand_name = EXCLUDED.brand_name,
       category = EXCLUDED.category,
       policy_rules = EXCLUDED.policy_rules,
       compliance_status = EXCLUDED.compliance_status
     RETURNING *`,
    [
      input.propertyId,
      prop.organization_id,
      input.standardCode,
      input.brandName,
      input.category,
      JSON.stringify(input.policyRules),
      input.complianceStatus,
      actor.id,
    ],
  );
  await audit(
    db,
    actor.id,
    "s6.franchise_standard.upsert",
    "property",
    input.propertyId,
  );
  return res.rows[0];
}

const fiscalizationSchema = z.object({
  propertyId: z.string().uuid(),
  countryCode: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2}$/),
  connectorCode: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9_-]{2,48}$/),
  regimeName: z.string().trim().min(2).max(140),
  sandboxEnabled: z.boolean().default(true),
  configurationNotes: z.string().trim().max(500).default(""),
  liveProductionEnabled: z.boolean().optional(),
});

export async function upsertRegionalFiscalizationConnector(
  db: PoolClient,
  actor: Actor,
  rawInput: unknown,
) {
  const input = fiscalizationSchema.parse(rawInput);
  if (input.liveProductionEnabled) {
    throw new HttpError(
      403,
      "Live regional fiscalization submission is disabled until regulatory certification and owner approval",
    );
  }
  const res = await db.query(
    `INSERT INTO regional_fiscalization_connectors(
       property_id, country_code, connector_code, regime_name,
       sandbox_enabled, live_production_enabled, configuration_notes, created_by
     ) VALUES($1,$2,$3,$4,$5,false,$6,$7)
     ON CONFLICT (property_id, connector_code) DO UPDATE SET
       country_code = EXCLUDED.country_code,
       regime_name = EXCLUDED.regime_name,
       sandbox_enabled = EXCLUDED.sandbox_enabled,
       configuration_notes = EXCLUDED.configuration_notes
     RETURNING *`,
    [
      input.propertyId,
      input.countryCode,
      input.connectorCode,
      input.regimeName,
      input.sandboxEnabled,
      input.configurationNotes,
      actor.id,
    ],
  );
  await audit(
    db,
    actor.id,
    "s6.fiscalization_connector.upsert",
    "property",
    input.propertyId,
  );
  return res.rows[0];
}

const iotBoundarySchema = z.object({
  propertyId: z.string().uuid(),
  vendorCode: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9_-]{2,48}$/),
  vendorName: z.string().trim().min(2).max(120),
  deviceKind: z.enum(["kiosk", "ble_lock", "rfid_encoder", "energy_iot"]),
  sandboxEnabled: z.boolean().default(true),
  status: z
    .enum(["sandbox_ready", "paused", "disabled"])
    .default("sandbox_ready"),
  liveProductionEnabled: z.boolean().optional(),
});

export async function upsertIotSmartLockBoundary(
  db: PoolClient,
  actor: Actor,
  rawInput: unknown,
) {
  const input = iotBoundarySchema.parse(rawInput);
  if (input.liveProductionEnabled) {
    throw new HttpError(
      403,
      "Live IoT/smart-lock hardware dispatch is disabled until vendor certification and owner approval",
    );
  }
  const res = await db.query(
    `INSERT INTO iot_smart_lock_boundaries(
       property_id, vendor_code, vendor_name, device_kind,
       sandbox_enabled, live_production_enabled, status, created_by
     ) VALUES($1,$2,$3,$4,$5,false,$6,$7)
     ON CONFLICT (property_id, vendor_code) DO UPDATE SET
       vendor_name = EXCLUDED.vendor_name,
       device_kind = EXCLUDED.device_kind,
       sandbox_enabled = EXCLUDED.sandbox_enabled,
       status = EXCLUDED.status
     RETURNING *`,
    [
      input.propertyId,
      input.vendorCode,
      input.vendorName,
      input.deviceKind,
      input.sandboxEnabled,
      input.status,
      actor.id,
    ],
  );
  await audit(
    db,
    actor.id,
    "s6.iot_smart_lock.upsert",
    "property",
    input.propertyId,
  );
  return res.rows[0];
}

const riskAssessmentSchema = z.object({
  propertyId: z.string().uuid(),
  subjectKind: z.enum(["reservation", "guest", "payment_link", "api_client"]),
  subjectRef: z.string().trim().min(2).max(120),
  amountMinor: z.coerce.number().int().min(0).default(0),
  leadTimeHours: z.coerce.number().int().min(0).default(72),
  isNewGuest: z.boolean().default(false),
  failedPaymentCount: z.coerce.number().int().min(0).max(20).default(0),
  countryMismatch: z.boolean().default(false),
  identityConsentVerified: z.boolean().default(false),
});

export async function recordRiskFraudAssessment(
  db: PoolClient,
  actor: Actor,
  rawInput: unknown,
) {
  const input = riskAssessmentSchema.parse(rawInput);
  const scored = scoreBookingFraudRisk({
    amountMinor: input.amountMinor,
    leadTimeHours: input.leadTimeHours,
    isNewGuest: input.isNewGuest,
    failedPaymentCount: input.failedPaymentCount,
    countryMismatch: input.countryMismatch,
    identityConsentVerified: input.identityConsentVerified,
  });

  const res = await db.query(
    `INSERT INTO risk_fraud_assessments(
       property_id, subject_kind, subject_ref, risk_score, risk_level,
       identity_consent_verified, signals, recommended_action, created_by
     ) VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9)
     RETURNING *`,
    [
      input.propertyId,
      input.subjectKind,
      input.subjectRef,
      scored.riskScore,
      scored.riskLevel,
      input.identityConsentVerified,
      JSON.stringify(scored.signals),
      scored.recommendedAction,
      actor.id,
    ],
  );
  await audit(
    db,
    actor.id,
    "s6.risk_fraud.assess",
    "property",
    input.propertyId,
  );
  return res.rows[0];
}

const marketplaceAppSchema = z.object({
  propertyId: z.string().uuid(),
  appCode: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9_-]{2,48}$/),
  partnerName: z.string().trim().min(2).max(120),
  category: z.enum([
    "pos",
    "accounting",
    "crm",
    "iot",
    "analytics",
    "concierge",
    "payments",
  ]),
  revenueShareBps: z.coerce.number().int().min(0).max(5000).default(1500),
  certificationStatus: z
    .enum([
      "sandbox_review",
      "security_reviewed",
      "certified_sandbox",
      "suspended",
    ])
    .default("sandbox_review"),
  liveProductionEnabled: z.boolean().optional(),
});

export async function upsertMarketplacePartnerApp(
  db: PoolClient,
  actor: Actor,
  rawInput: unknown,
) {
  const input = marketplaceAppSchema.parse(rawInput);
  if (input.liveProductionEnabled) {
    throw new HttpError(
      403,
      "Live marketplace partner activation is disabled until partner certification and owner approval",
    );
  }
  const res = await db.query(
    `INSERT INTO marketplace_partner_apps(
       property_id, app_code, partner_name, category,
       revenue_share_bps, certification_status, live_production_enabled, created_by
     ) VALUES($1,$2,$3,$4,$5,$6,false,$7)
     ON CONFLICT (property_id, app_code) DO UPDATE SET
       partner_name = EXCLUDED.partner_name,
       category = EXCLUDED.category,
       revenue_share_bps = EXCLUDED.revenue_share_bps,
       certification_status = EXCLUDED.certification_status
     RETURNING *`,
    [
      input.propertyId,
      input.appCode,
      input.partnerName,
      input.category,
      input.revenueShareBps,
      input.certificationStatus,
      actor.id,
    ],
  );
  await audit(
    db,
    actor.id,
    "s6.marketplace_app.upsert",
    "property",
    input.propertyId,
  );
  return res.rows[0];
}

export async function getEnterpriseSecurityApiOverview(
  db: PoolClient,
  actorId: string,
  propertyId: string,
) {
  const [
    mfaFactors,
    remainingCodes,
    ssoProviders,
    customRoles,
    apiClients,
    webhooks,
    franchiseStandards,
    fiscalConnectors,
    iotBoundaries,
    riskAssessments,
    marketplaceApps,
  ] = await Promise.all([
    db.query(
      `SELECT id, type, key_version, verified_at, created_at
       FROM auth_factors WHERE user_id=$1 ORDER BY created_at DESC LIMIT 5`,
      [actorId],
    ),
    db.query<{ c: string }>(
      `SELECT count(*) c FROM recovery_codes WHERE user_id=$1 AND used_at IS NULL`,
      [actorId],
    ),
    db.query(
      `SELECT id, protocol, provider_name, domain, issuer_url, sso_entrypoint,
              enforce_sso, scim_enabled, live_production_enabled, created_at
       FROM enterprise_sso_providers WHERE property_id=$1 ORDER BY created_at DESC LIMIT 30`,
      [propertyId],
    ),
    db.query(
      `SELECT id, role_code, role_name, base_role, permissions, is_active, created_at
       FROM custom_rbac_roles WHERE property_id=$1 ORDER BY role_code LIMIT 50`,
      [propertyId],
    ),
    db.query(
      `SELECT id, client_name, key_prefix, scopes, rate_limit_rpm, status, last_used_at, created_at
       FROM public_api_clients WHERE property_id=$1 ORDER BY created_at DESC LIMIT 40`,
      [propertyId],
    ),
    db.query(
      `SELECT id, endpoint_name, target_url, subscribed_events, secret_fingerprint,
              is_active, live_production_enabled, created_at
       FROM outbound_webhook_endpoints WHERE property_id=$1 ORDER BY created_at DESC LIMIT 30`,
      [propertyId],
    ),
    db.query(
      `SELECT id, standard_code, brand_name, category, policy_rules, compliance_status, created_at
       FROM franchise_brand_standards WHERE property_id=$1 ORDER BY standard_code LIMIT 50`,
      [propertyId],
    ),
    db.query(
      `SELECT id, country_code, connector_code, regime_name, sandbox_enabled,
              live_production_enabled, configuration_notes, created_at
       FROM regional_fiscalization_connectors WHERE property_id=$1 ORDER BY country_code, connector_code LIMIT 50`,
      [propertyId],
    ),
    db.query(
      `SELECT id, vendor_code, vendor_name, device_kind, sandbox_enabled,
              live_production_enabled, status, created_at
       FROM iot_smart_lock_boundaries WHERE property_id=$1 ORDER BY vendor_code LIMIT 50`,
      [propertyId],
    ),
    db.query(
      `SELECT id, subject_kind, subject_ref, risk_score, risk_level,
              identity_consent_verified, signals, recommended_action, created_at
       FROM risk_fraud_assessments WHERE property_id=$1 ORDER BY id DESC LIMIT 40`,
      [propertyId],
    ),
    db.query(
      `SELECT id, app_code, partner_name, category, revenue_share_bps,
              certification_status, live_production_enabled, created_at
       FROM marketplace_partner_apps WHERE property_id=$1 ORDER BY app_code LIMIT 50`,
      [propertyId],
    ),
  ]);

  return {
    mfaFactors: mfaFactors.rows,
    remainingRecoveryCodes: Number(remainingCodes.rows[0]?.c ?? 0),
    ssoProviders: ssoProviders.rows,
    customRoles: customRoles.rows,
    apiClients: apiClients.rows,
    webhooks: webhooks.rows,
    franchiseStandards: franchiseStandards.rows,
    fiscalConnectors: fiscalConnectors.rows,
    iotBoundaries: iotBoundaries.rows,
    riskAssessments: riskAssessments.rows,
    marketplaceApps: marketplaceApps.rows,
  };
}
