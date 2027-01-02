import { createHash } from "node:crypto";
import type { PoolClient } from "pg";
import { z } from "zod";
import { audit } from "../db";
import {
  decryptProviderCredential,
  encryptProviderCredential,
  sanitizeExternalPayload,
} from "../s4/credential-vault";
import { type Actor, HttpError } from "../security";
import {
  CashfreePaymentDriver,
  decimalToMinor,
  maskAppId,
  verifyCashfreeWebhookSignature,
} from "./cashfree-adapter";
import {
  GATEWAY_ENVIRONMENTS,
  GATEWAY_PROVIDERS,
  type GatewayEnvironment,
  type GatewayProvider,
} from "./types";

export const connectGatewaySchema = z.object({
  provider: z.enum(GATEWAY_PROVIDERS).default("cashfree"),
  environment: z.enum(GATEWAY_ENVIRONMENTS).default("sandbox"),
  appId: z.string().trim().min(4).max(200),
  secretKey: z.string().trim().min(4).max(300),
  webhookSecret: z.string().trim().min(4).max(300).optional().or(z.literal("")),
});

export interface PropertyGatewayView {
  id: string;
  propertyId: string;
  provider: GatewayProvider;
  integrationMode: "byopg" | "embedded_partner";
  environment: GatewayEnvironment;
  status: string;
  appIdMasked: string;
  partnerMerchantId: string | null;
  partnerKycStatus: string | null;
  lastVerifiedAt: string | null;
  lastVerificationError: string | null;
  rotatedAt: string | null;
  disconnectedAt: string | null;
  webhookUrl: string;
  setupSteps: string[];
}

export function buildCashfreeWebhookUrl(
  propertyId: string,
  origin?: string,
): string {
  const base = (
    origin ||
    process.env.NEXT_PUBLIC_APP_URL ||
    process.env.APP_URL ||
    "https://staypunch360.com"
  ).replace(/\/$/, "");
  return `${base}/api/webhooks/payments/cashfree/${propertyId}`;
}

export function buildCashfreeSetupSteps(webhookUrl: string): string[] {
  return [
    `In Cashfree Dashboard → Developers → Webhooks, add endpoint URL: ${webhookUrl}`,
    "Enable events: PAYMENT_SUCCESS_WEBHOOK, PAYMENT_FAILED_WEBHOOK, PAYMENT_USER_DROPPED_WEBHOOK, REFUND_STATUS_WEBHOOK, and SETTLEMENT_SUCCESS.",
    "For production go-live only: whitelist your hotel booking website HTTPS domain under Cashfree Dashboard → Developers → Whitelisting (sandbox needs no whitelisting).",
  ];
}

function assertLiveActivationAllowed(
  environment: GatewayEnvironment,
  env: Record<string, string | undefined> = process.env,
) {
  if (
    environment === "production" &&
    env.ALLOW_LIVE_PAYMENT_GATEWAYS !== "true"
  ) {
    throw new HttpError(
      403,
      "Live production payment gateway activation is currently gated pending owner approval (D-012). Use sandbox to verify and test.",
    );
  }
}

function rowToGatewayView(
  row: Record<string, unknown>,
  origin?: string,
): PropertyGatewayView {
  const propertyId = String(row.property_id);
  const webhookUrl = buildCashfreeWebhookUrl(propertyId, origin);
  return {
    id: String(row.id),
    propertyId,
    provider: row.provider as GatewayProvider,
    integrationMode:
      (row.integration_mode as "byopg" | "embedded_partner") ?? "byopg",
    environment: row.environment as GatewayEnvironment,
    status: String(row.status),
    appIdMasked: String(row.app_id_masked),
    partnerMerchantId: row.partner_merchant_id
      ? String(row.partner_merchant_id)
      : null,
    partnerKycStatus: row.partner_kyc_status
      ? String(row.partner_kyc_status)
      : null,
    lastVerifiedAt: row.last_verified_at
      ? new Date(String(row.last_verified_at)).toISOString()
      : null,
    lastVerificationError: row.last_verification_error
      ? String(row.last_verification_error)
      : null,
    rotatedAt: row.rotated_at
      ? new Date(String(row.rotated_at)).toISOString()
      : null,
    disconnectedAt: row.disconnected_at
      ? new Date(String(row.disconnected_at)).toISOString()
      : null,
    webhookUrl,
    setupSteps: buildCashfreeSetupSteps(webhookUrl),
  };
}

export async function listPropertyGateways(
  db: PoolClient,
  propertyId: string,
  origin?: string,
): Promise<PropertyGatewayView[]> {
  const res = await db.query(
    `SELECT id, property_id, provider, integration_mode, environment, status,
            app_id_masked, partner_merchant_id, partner_kyc_status,
            last_verified_at, last_verification_error, rotated_at, disconnected_at
     FROM property_payment_gateways
     WHERE property_id = $1
     ORDER BY provider ASC, environment ASC`,
    [propertyId],
  );
  return res.rows.map((r) => rowToGatewayView(r, origin));
}

export async function listPropertySettlements(
  db: PoolClient,
  propertyId: string,
  limit = 50,
) {
  const res = await db.query(
    `SELECT id, payment_intent_id, provider, provider_settlement_id, provider_order_id,
            utr, settlement_status, currency_code,
            gross_amount_minor::text, service_charge_minor::text,
            service_tax_minor::text, net_amount_minor::text,
            settled_at, created_at
     FROM payment_settlements
     WHERE property_id = $1
     ORDER BY created_at DESC
     LIMIT $2`,
    [propertyId, Math.min(Math.max(limit, 1), 200)],
  );
  return res.rows;
}

export async function connectOrRotatePropertyGateway(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  rawInput: unknown,
  options: {
    origin?: string;
    fetchImpl?: typeof fetch;
    isRotation?: boolean;
    env?: Record<string, string | undefined>;
  } = {},
): Promise<{
  gateway: PropertyGatewayView;
  verification: { valid: boolean; message: string; httpStatus?: number };
}> {
  const input = connectGatewaySchema.parse(rawInput);
  assertLiveActivationAllowed(input.environment, options.env);

  if (input.provider !== "cashfree") {
    throw new HttpError(
      501,
      `Provider '${input.provider}' adapter is planned. Cashfree is currently the supported plug-and-play provider.`,
    );
  }

  // Verify credentials non-destructively before saving as connected.
  const driver = new CashfreePaymentDriver({
    environment: input.environment,
    auth: {
      mode: "byopg",
      credentials: {
        appId: input.appId,
        secretKey: input.secretKey,
        webhookSecret: input.webhookSecret || undefined,
      },
    },
    fetchImpl: options.fetchImpl,
  });
  const verification = await driver.verifyCredentials();
  if (!verification.valid) {
    throw new HttpError(400, verification.message);
  }

  const envelope = encryptProviderCredential({
    appId: input.appId,
    secretKey: input.secretKey,
  });
  const webhookEnvelope =
    input.webhookSecret && input.webhookSecret.trim().length > 0
      ? encryptProviderCredential({ webhookSecret: input.webhookSecret.trim() })
      : null;

  const row = (
    await db.query(
      `INSERT INTO property_payment_gateways(
         property_id, provider, integration_mode, environment, status,
         app_id_masked, encrypted_payload, encryption_iv, encryption_tag,
         key_version, secret_fingerprint,
         webhook_secret_encrypted_payload, webhook_secret_iv, webhook_secret_tag,
         last_verified_at, last_verification_error, rotated_at, disconnected_at, created_by
       )
       VALUES($1,$2,'byopg',$3,'connected',$4,$5,$6,$7,$8,$9,$10,$11,$12,now(),NULL,CASE WHEN $13 THEN now() ELSE NULL END,NULL,$14)
       ON CONFLICT (property_id, provider, environment)
       DO UPDATE SET
         status = 'connected',
         app_id_masked = EXCLUDED.app_id_masked,
         encrypted_payload = EXCLUDED.encrypted_payload,
         encryption_iv = EXCLUDED.encryption_iv,
         encryption_tag = EXCLUDED.encryption_tag,
         key_version = EXCLUDED.key_version,
         secret_fingerprint = EXCLUDED.secret_fingerprint,
         webhook_secret_encrypted_payload = EXCLUDED.webhook_secret_encrypted_payload,
         webhook_secret_iv = EXCLUDED.webhook_secret_iv,
         webhook_secret_tag = EXCLUDED.webhook_secret_tag,
         last_verified_at = now(),
         last_verification_error = NULL,
         rotated_at = now(),
         disconnected_at = NULL
       RETURNING id, property_id, provider, integration_mode, environment, status,
                 app_id_masked, partner_merchant_id, partner_kyc_status,
                 last_verified_at, last_verification_error, rotated_at, disconnected_at`,
      [
        propertyId,
        input.provider,
        input.environment,
        maskAppId(input.appId),
        envelope.encryptedPayload,
        envelope.encryptionIv,
        envelope.encryptionTag,
        envelope.keyVersion,
        envelope.secretFingerprint,
        webhookEnvelope?.encryptedPayload ?? null,
        webhookEnvelope?.encryptionIv ?? null,
        webhookEnvelope?.encryptionTag ?? null,
        Boolean(options.isRotation),
        user.id,
      ],
    )
  ).rows[0];

  await audit(
    db,
    user.id,
    options.isRotation ? "payment_gateway.rotate" : "payment_gateway.connect",
    "property_payment_gateways",
    String(row.id),
  );

  return {
    gateway: rowToGatewayView(row, options.origin),
    verification: {
      valid: verification.valid,
      message: verification.message,
      httpStatus: verification.httpStatus,
    },
  };
}

export async function disconnectPropertyGateway(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  provider: GatewayProvider,
  environment: GatewayEnvironment,
  origin?: string,
): Promise<PropertyGatewayView> {
  const row = (
    await db.query(
      `UPDATE property_payment_gateways
       SET status = 'disconnected',
           encrypted_payload = NULL,
           encryption_iv = NULL,
           encryption_tag = NULL,
           secret_fingerprint = NULL,
           webhook_secret_encrypted_payload = NULL,
           webhook_secret_iv = NULL,
           webhook_secret_tag = NULL,
           disconnected_at = now()
       WHERE property_id = $1 AND provider = $2 AND environment = $3
       RETURNING id, property_id, provider, integration_mode, environment, status,
                 app_id_masked, partner_merchant_id, partner_kyc_status,
                 last_verified_at, last_verification_error, rotated_at, disconnected_at`,
      [propertyId, provider, environment],
    )
  ).rows[0];
  if (!row) {
    throw new HttpError(404, "Payment gateway configuration not found");
  }
  await audit(
    db,
    user.id,
    "payment_gateway.disconnect",
    "property_payment_gateways",
    String(row.id),
  );
  return rowToGatewayView(row, origin);
}

export async function resolveConnectedCashfreeDriver(
  db: PoolClient,
  propertyId: string,
  environment: GatewayEnvironment = "sandbox",
  fetchImpl?: typeof fetch,
): Promise<{
  driver: CashfreePaymentDriver;
  webhookSecret: string;
  gatewayId: string;
}> {
  const row = (
    await db.query(
      `SELECT id, integration_mode, encrypted_payload, encryption_iv, encryption_tag,
              webhook_secret_encrypted_payload, webhook_secret_iv, webhook_secret_tag,
              partner_merchant_id
       FROM property_payment_gateways
       WHERE property_id = $1 AND provider = 'cashfree' AND environment = $2 AND status = 'connected'`,
      [propertyId, environment],
    )
  ).rows[0];
  if (
    !row ||
    !row.encrypted_payload ||
    !row.encryption_iv ||
    !row.encryption_tag
  ) {
    throw new HttpError(
      404,
      `No connected Cashfree ${environment} gateway configured for this property.`,
    );
  }
  const creds = decryptProviderCredential({
    encryptedPayload: String(row.encrypted_payload),
    encryptionIv: String(row.encryption_iv),
    encryptionTag: String(row.encryption_tag),
  });
  let webhookSecret = creds.secretKey;
  if (
    row.webhook_secret_encrypted_payload &&
    row.webhook_secret_iv &&
    row.webhook_secret_tag
  ) {
    const wh = decryptProviderCredential({
      encryptedPayload: String(row.webhook_secret_encrypted_payload),
      encryptionIv: String(row.webhook_secret_iv),
      encryptionTag: String(row.webhook_secret_tag),
    });
    if (wh.webhookSecret) webhookSecret = wh.webhookSecret;
  }

  const driver =
    row.integration_mode === "embedded_partner" && row.partner_merchant_id
      ? new CashfreePaymentDriver({
          environment,
          auth: {
            mode: "embedded_partner",
            credentials: {
              partnerApiKey: creds.secretKey,
              partnerMerchantId: String(row.partner_merchant_id),
            },
          },
          fetchImpl,
        })
      : new CashfreePaymentDriver({
          environment,
          auth: {
            mode: "byopg",
            credentials: {
              appId: creds.appId,
              secretKey: creds.secretKey,
              webhookSecret,
            },
          },
          fetchImpl,
        });

  return {
    driver,
    webhookSecret,
    gatewayId: String(row.id),
  };
}

export async function reverifyPropertyGateway(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  provider: GatewayProvider,
  environment: GatewayEnvironment,
  origin?: string,
  fetchImpl?: typeof fetch,
) {
  if (provider !== "cashfree") {
    throw new HttpError(501, `Provider '${provider}' not yet implemented.`);
  }
  const { driver, gatewayId } = await resolveConnectedCashfreeDriver(
    db,
    propertyId,
    environment,
    fetchImpl,
  );
  const result = await driver.verifyCredentials();
  const row = (
    await db.query(
      `UPDATE property_payment_gateways
       SET status = $1,
           last_verified_at = now(),
           last_verification_error = $2
       WHERE id = $3 AND property_id = $4
       RETURNING id, property_id, provider, integration_mode, environment, status,
                 app_id_masked, partner_merchant_id, partner_kyc_status,
                 last_verified_at, last_verification_error, rotated_at, disconnected_at`,
      [
        result.valid ? "connected" : "verification_failed",
        result.valid ? null : result.message,
        gatewayId,
        propertyId,
      ],
    )
  ).rows[0];
  await audit(
    db,
    user.id,
    "payment_gateway.reverify",
    "property_payment_gateways",
    gatewayId,
  );
  return {
    gateway: rowToGatewayView(row, origin),
    verification: result,
  };
}

/**
 * Processes an inbound Cashfree webhook for a specific property.
 * - Loads encrypted webhook secret server-side (never trusts caller-supplied secrets).
 * - Verifies HMAC-SHA256 Base64 signature strictly with timingSafeEqual.
 * - Deduplicates via payment_events unique constraint (property_id, provider, provider_event_id).
 * - Records settlement events in payment_settlements for accounting reconciliation.
 */
export async function processCashfreeWebhook(
  db: PoolClient,
  propertyId: string,
  rawBody: string,
  timestamp: string,
  signature: string,
  environment?: GatewayEnvironment,
): Promise<{
  outcome: "processed" | "duplicate" | "ignored";
  eventType: string;
}> {
  // Try requested environment, or whichever Cashfree gateway is connected for this property.
  let gwRow: Record<string, unknown> | undefined;
  const envs: GatewayEnvironment[] = environment
    ? [environment]
    : ["sandbox", "production"];
  for (const envName of envs) {
    const res = await db.query(
      `SELECT id, environment, encrypted_payload, encryption_iv, encryption_tag,
              webhook_secret_encrypted_payload, webhook_secret_iv, webhook_secret_tag
       FROM property_payment_gateways
       WHERE property_id = $1 AND provider = 'cashfree' AND environment = $2 AND status = 'connected'`,
      [propertyId, envName],
    );
    if (res.rows[0]) {
      gwRow = res.rows[0];
      break;
    }
  }
  if (!gwRow || !gwRow.encrypted_payload) {
    throw new HttpError(404, "No active Cashfree gateway for property");
  }

  let secret = "";
  if (
    gwRow.webhook_secret_encrypted_payload &&
    gwRow.webhook_secret_iv &&
    gwRow.webhook_secret_tag
  ) {
    const wh = decryptProviderCredential({
      encryptedPayload: String(gwRow.webhook_secret_encrypted_payload),
      encryptionIv: String(gwRow.webhook_secret_iv),
      encryptionTag: String(gwRow.webhook_secret_tag),
    });
    secret = wh.webhookSecret ?? "";
  }
  if (!secret) {
    const creds = decryptProviderCredential({
      encryptedPayload: String(gwRow.encrypted_payload),
      encryptionIv: String(gwRow.encryption_iv),
      encryptionTag: String(gwRow.encryption_tag),
    });
    secret = creds.secretKey ?? "";
  }

  if (!verifyCashfreeWebhookSignature(rawBody, timestamp, signature, secret)) {
    throw new HttpError(401, "Invalid Cashfree webhook signature");
  }

  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(rawBody) as Record<string, unknown>;
  } catch {
    throw new HttpError(400, "Invalid JSON webhook payload");
  }

  const eventType = String(payload.type ?? "UNKNOWN").toUpperCase();
  const data = (payload.data as Record<string, unknown>) ?? {};
  const payloadHash = createHash("sha256")
    .update(rawBody, "utf8")
    .digest("hex");

  // Settlement webhook reconciliation
  if (eventType.startsWith("SETTLEMENT_")) {
    const sd = (data.settlement as Record<string, unknown>) ?? data;
    const settlementId = String(
      sd.cf_settlement_id ?? sd.settlement_id ?? payloadHash.slice(0, 24),
    );
    const currency = String(sd.settlement_currency ?? "INR");
    const statusMap: Record<string, string> = {
      SETTLEMENT_INITIATED: "initiated",
      SETTLEMENT_SUCCESS: "settled",
      SETTLEMENT_FAILED: "failed",
      SETTLEMENT_REVERSED: "reversed",
    };
    const grossMinor = decimalToMinor(
      sd.payment_amount ?? sd.settlement_amount ?? 0,
      currency,
    );
    const chargeMinor = decimalToMinor(sd.service_charge ?? 0, currency);
    const taxMinor = decimalToMinor(sd.service_tax ?? 0, currency);
    const netMinor = decimalToMinor(
      sd.settlement_amount ?? sd.net_settlement_amount ?? 0,
      currency,
    );

    await db.query(
      `INSERT INTO payment_settlements(
         property_id, provider, provider_settlement_id, utr, settlement_status,
         currency_code, gross_amount_minor, service_charge_minor, service_tax_minor,
         net_amount_minor, settled_at, raw_payload_sanitized
       )
       VALUES($1,'cashfree',$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb)
       ON CONFLICT (property_id, provider, provider_settlement_id)
       DO UPDATE SET
         utr = COALESCE(EXCLUDED.utr, payment_settlements.utr),
         settlement_status = EXCLUDED.settlement_status,
         settled_at = COALESCE(EXCLUDED.settled_at, payment_settlements.settled_at),
         raw_payload_sanitized = EXCLUDED.raw_payload_sanitized`,
      [
        propertyId,
        settlementId,
        sd.transfer_utr ? String(sd.transfer_utr) : null,
        statusMap[eventType] ?? "pending",
        currency,
        grossMinor.toString(),
        chargeMinor.toString(),
        taxMinor.toString(),
        netMinor.toString(),
        sd.transfer_time ? String(sd.transfer_time) : null,
        JSON.stringify(sanitizeExternalPayload(payload)),
      ],
    );
    return { outcome: "processed", eventType };
  }

  // Payment / Refund webhooks linked to payment_intents by provider_intent_id (order_id)
  const order = (data.order as Record<string, unknown>) ?? {};
  const payment = (data.payment as Record<string, unknown>) ?? {};
  const refund = (data.refund as Record<string, unknown>) ?? {};
  const providerOrderId = String(order.order_id ?? refund.order_id ?? "");
  if (!providerOrderId) {
    return { outcome: "ignored", eventType };
  }

  const intentRow = (
    await db.query(
      `SELECT id, folio_id, reservation_id, currency_code, amount_minor::text, status, captured_minor::text
       FROM payment_intents
       WHERE property_id = $1 AND provider_intent_id = $2
       FOR UPDATE`,
      [propertyId, providerOrderId],
    )
  ).rows[0];
  if (!intentRow) {
    return { outcome: "ignored", eventType };
  }

  const providerEventId = String(
    payment.cf_payment_id ??
      refund.cf_refund_id ??
      `${eventType}:${timestamp}:${payloadHash.slice(0, 12)}`,
  );

  const mappedEventType =
    eventType === "PAYMENT_SUCCESS_WEBHOOK"
      ? "payment.captured"
      : eventType === "PAYMENT_FAILED_WEBHOOK" ||
          eventType === "PAYMENT_USER_DROPPED_WEBHOOK"
        ? "payment.failed"
        : eventType === "REFUND_STATUS_WEBHOOK"
          ? String(refund.refund_status ?? "").toUpperCase() === "SUCCESS"
            ? "refund.succeeded"
            : "refund.failed"
          : null;

  if (!mappedEventType) {
    return { outcome: "ignored", eventType };
  }

  const existingEvent = (
    await db.query(
      `SELECT id FROM payment_events
       WHERE property_id = $1 AND provider = 'cashfree' AND provider_event_id = $2`,
      [propertyId, providerEventId],
    )
  ).rows[0];
  if (existingEvent) {
    return { outcome: "duplicate", eventType };
  }

  const currency = String(
    payment.payment_currency ?? order.order_currency ?? intentRow.currency_code,
  );
  const amountMinor = decimalToMinor(
    payment.payment_amount ?? refund.refund_amount ?? order.order_amount ?? 0,
    currency,
  );

  await db.query(
    `INSERT INTO payment_events(
       property_id, payment_intent_id, provider, provider_event_id,
       event_type, signature_verified, payload_sha256,
       amount_minor, currency_code, processing_status
     )
     VALUES($1,$2,'cashfree',$3,$4,true,$5,$6,$7,'processed')`,
    [
      propertyId,
      intentRow.id,
      providerEventId,
      mappedEventType,
      payloadHash,
      amountMinor.toString(),
      currency,
    ],
  );

  if (
    mappedEventType === "payment.captured" &&
    intentRow.status !== "captured"
  ) {
    await db.query(
      `UPDATE payment_intents
       SET status = 'captured', captured_minor = captured_minor + $2, last_error_code = NULL
       WHERE id = $1 AND property_id = $3`,
      [intentRow.id, amountMinor.toString(), propertyId],
    );
  } else if (
    mappedEventType === "payment.failed" &&
    intentRow.status !== "captured"
  ) {
    await db.query(
      `UPDATE payment_intents
       SET status = 'failed', last_error_code = $2
       WHERE id = $1 AND property_id = $3`,
      [intentRow.id, eventType.toLowerCase(), propertyId],
    );
  }

  return { outcome: "processed", eventType };
}
