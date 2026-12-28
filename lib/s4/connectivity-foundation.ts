import type { PoolClient } from "pg";
import { z } from "zod";
import { audit } from "../db";
import { HttpError, type Actor } from "../security";
import {
  encryptProviderCredential,
  fingerprintCredentialMaterial,
} from "./credential-vault";
import { listRegisteredAdapterCapabilities } from "./adapter-registry";

export const PROVIDER_KINDS = [
  "third_party_aggregator",
  "direct_ota",
  "internal_marketplace",
  "gds_wholesaler",
  "mock_sandbox",
] as const;

export const CERTIFICATION_STATUSES = [
  "unverified",
  "sandbox_in_progress",
  "sandbox_certified",
  "production_approved",
  "suspended",
] as const;

export const ROUTE_STATUSES = [
  "draft",
  "configuring",
  "sandbox_testing",
  "active_sandbox",
  "migrating_out",
  "paused",
  "disconnected",
] as const;

export const CHANNEL_ENVIRONMENTS = ["mock", "sandbox"] as const;

export interface ProviderCapabilities {
  supportsAri: boolean;
  supportsReservations: boolean;
  supportsModifications: boolean;
  supportsCancellations: boolean;
  supportsWebhooks: boolean;
  supportsPolling: boolean;
  supportsContentSync: boolean;
  supportsMessaging: boolean;
  supportsPayouts: boolean;
  maxHorizonDays: number;
  specVerified: boolean;
}

const providerCapabilitiesSchema = z.object({
  supportsAri: z.boolean().default(true),
  supportsReservations: z.boolean().default(true),
  supportsModifications: z.boolean().default(true),
  supportsCancellations: z.boolean().default(true),
  supportsWebhooks: z.boolean().default(true),
  supportsPolling: z.boolean().default(true),
  supportsContentSync: z.boolean().default(false),
  supportsMessaging: z.boolean().default(false),
  supportsPayouts: z.boolean().default(false),
  maxHorizonDays: z.coerce.number().int().min(1).max(730).default(365),
  specVerified: z.boolean().default(false),
});

const upsertConnectivityProviderSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]{2,48}$/),
  name: z.string().trim().min(2).max(120),
  providerKind: z.enum(PROVIDER_KINDS),
  supportedChannels: z.array(z.string().regex(/^[a-z0-9-]{2,48}$/)).min(1),
  capabilities: providerCapabilitiesSchema.optional(),
  certificationStatus: z.enum(CERTIFICATION_STATUSES).default("unverified"),
  certificationEvidence: z.record(z.string(), z.unknown()).default({}),
  sandboxEnabled: z.boolean().default(false),
  notes: z.string().max(1000).default(""),
});

const createOrUpdateRouteSchema = z.object({
  propertyId: z.string().uuid(),
  channelId: z.string().regex(/^[a-z0-9-]{2,48}$/),
  connectivityProviderId: z.string().regex(/^[a-z0-9-]{2,48}$/),
  environmentMode: z.enum(CHANNEL_ENVIRONMENTS).default("mock"),
  routeStatus: z
    .enum([
      "draft",
      "configuring",
      "sandbox_testing",
      "active_sandbox",
      "paused",
      "disconnected",
    ])
    .default("draft"),
  externalPropertyId: z.string().trim().max(120).default(""),
  syncMode: z.enum(["webhook", "polling", "hybrid"]).default("webhook"),
});

const storeCredentialSchema = z
  .object({
    propertyId: z.string().uuid(),
    routeId: z.string().uuid(),
    storageMode: z
      .enum(["encrypted_envelope", "vault_ref"])
      .default("encrypted_envelope"),
    credentialLabel: z.string().trim().min(1).max(60).default("default"),
    vaultReference: z.string().trim().min(4).max(200).optional(),
    credentialFields: z
      .record(z.string(), z.string().min(1).max(500))
      .optional(),
    expiresAt: z.string().datetime().nullable().optional(),
  })
  .refine(
    (d) =>
      (d.storageMode === "vault_ref" && Boolean(d.vaultReference)) ||
      (d.storageMode === "encrypted_envelope" &&
        Boolean(
          d.credentialFields && Object.keys(d.credentialFields).length > 0,
        )),
    "Provide vaultReference for vault_ref mode or credentialFields for encrypted_envelope mode",
  );

const upsertRoomMappingSchema = z.object({
  propertyId: z.string().uuid(),
  routeId: z.string().uuid(),
  roomTypeId: z.string().uuid(),
  externalRoomId: z.string().trim().min(1).max(120),
  externalRoomName: z.string().trim().max(160).default(""),
  maxOccupancyOverride: z.coerce
    .number()
    .int()
    .min(1)
    .max(100)
    .nullable()
    .optional(),
  defaultAllotment: z.coerce
    .number()
    .int()
    .min(0)
    .max(10000)
    .nullable()
    .optional(),
  mappingStatus: z.enum(["draft", "mapped", "paused"]).default("mapped"),
});

const upsertRateMappingSchema = z.object({
  propertyId: z.string().uuid(),
  routeId: z.string().uuid(),
  ratePlanId: z.string().uuid(),
  externalRateId: z.string().trim().min(1).max(120),
  externalRateName: z.string().trim().max(160).default(""),
  currencyCode: z.string().regex(/^[A-Z]{3}$/),
  taxBasis: z
    .enum(["exclusive", "inclusive", "net_of_commission"])
    .default("exclusive"),
  occupancyBasis: z
    .enum(["per_room", "per_person", "tiered"])
    .default("per_room"),
  mappingStatus: z.enum(["draft", "mapped", "paused"]).default("mapped"),
});

const upsertCommercialRuleSchema = z
  .object({
    propertyId: z.string().uuid(),
    routeId: z.string().uuid(),
    roomTypeId: z.string().uuid().nullable().optional(),
    ratePlanId: z.string().uuid().nullable().optional(),
    ruleName: z.string().trim().min(2).max(120),
    markupBps: z.coerce.number().int().min(-9000).max(50000).default(0),
    fixedAdjustmentMinor: z.coerce.number().int().default(0),
    commissionDeductionBps: z.coerce.number().int().min(0).max(9000).default(0),
    minLosOverride: z.coerce
      .number()
      .int()
      .min(1)
      .max(365)
      .nullable()
      .optional(),
    maxLosOverride: z.coerce
      .number()
      .int()
      .min(1)
      .max(365)
      .nullable()
      .optional(),
    closedToArrival: z.boolean().default(false),
    closedToDeparture: z.boolean().default(false),
    stopSell: z.boolean().default(false),
    wholesaleAllocationCap: z.coerce
      .number()
      .int()
      .min(0)
      .max(10000)
      .nullable()
      .optional(),
    promoCodeTag: z.string().trim().max(64).default(""),
    startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    priority: z.coerce.number().int().min(1).max(1000).default(100),
    isActive: z.boolean().default(true),
  })
  .refine(
    (d) => d.endDate >= d.startDate,
    "endDate must be on or after startDate",
  )
  .refine(
    (d) =>
      d.minLosOverride == null ||
      d.maxLosOverride == null ||
      d.maxLosOverride >= d.minLosOverride,
    "maxLosOverride must be >= minLosOverride",
  );

/**
 * Pure deterministic commercial rule rate calculator (integer minor units, zero floating point drift).
 */
export function applyChannelCommercialRule(
  canonicalBaseMinor: bigint,
  rule: {
    markupBps: number;
    fixedAdjustmentMinor: bigint | number;
    commissionDeductionBps: number;
  },
): bigint {
  const afterMarkup =
    (canonicalBaseMinor * BigInt(10000 + rule.markupBps)) / BigInt(10000);
  const afterFixed = afterMarkup + BigInt(rule.fixedAdjustmentMinor);
  const afterNetDeduction =
    rule.commissionDeductionBps > 0
      ? (afterFixed * BigInt(10000 - rule.commissionDeductionBps)) /
        BigInt(10000)
      : afterFixed;
  return afterNetDeduction < BigInt(0) ? BigInt(0) : afterNetDeduction;
}

// ─── Super Admin Connectivity Provider Governance (E-03.6, E-13, E-14) ────────

export async function listConnectivityCatalogue(db: PoolClient) {
  const channels = (
    await db.query(
      "SELECT id, name, channel_kind, is_active, supports_content_sync, metadata FROM ota_channels ORDER BY channel_kind, name",
    )
  ).rows;
  const providers = (
    await db.query(
      `SELECT id, name, provider_kind, supported_channels, capabilities,
              certification_status, certification_evidence,
              sandbox_enabled, live_production_enabled, notes, updated_at
       FROM connectivity_providers
       ORDER BY provider_kind, name`,
    )
  ).rows;
  return {
    channels,
    providers,
    adapterCapabilities: listRegisteredAdapterCapabilities(),
  };
}

export async function upsertConnectivityProviderAdmin(
  db: PoolClient,
  adminUser: Actor,
  rawInput: unknown,
) {
  if (adminUser.platform_role !== "super_admin") {
    throw new HttpError(403, "Super Admin privileges required");
  }
  const d = upsertConnectivityProviderSchema.parse(rawInput);

  // Validate all referenced channels exist in ota_channels.
  const existingChannels = (
    await db.query<{ id: string }>(
      "SELECT id FROM ota_channels WHERE id = ANY($1::text[])",
      [d.supportedChannels],
    )
  ).rows;
  if (existingChannels.length !== new Set(d.supportedChannels).size) {
    throw new HttpError(
      400,
      "One or more supportedChannels are not registered",
    );
  }

  // Enforce certification gate: sandbox cannot be enabled on unverified external third-party/direct providers unless explicitly marked sandbox_in_progress/sandbox_certified or mock_sandbox.
  if (
    d.sandboxEnabled &&
    d.providerKind !== "mock_sandbox" &&
    d.certificationStatus === "unverified"
  ) {
    throw new HttpError(
      400,
      "Cannot enable sandbox mode for an unverified provider; record sandbox_in_progress or sandbox_certified status first",
    );
  }

  const capabilities = d.capabilities ?? providerCapabilitiesSchema.parse({});

  const row = (
    await db.query(
      `INSERT INTO connectivity_providers(
         id, name, provider_kind, supported_channels, capabilities,
         certification_status, certification_evidence, sandbox_enabled,
         live_production_enabled, notes, updated_by
       )
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,false,$9,$10)
       ON CONFLICT(id) DO UPDATE SET
         name=EXCLUDED.name,
         provider_kind=EXCLUDED.provider_kind,
         supported_channels=EXCLUDED.supported_channels,
         capabilities=EXCLUDED.capabilities,
         certification_status=EXCLUDED.certification_status,
         certification_evidence=EXCLUDED.certification_evidence,
         sandbox_enabled=EXCLUDED.sandbox_enabled,
         notes=EXCLUDED.notes,
         updated_by=EXCLUDED.updated_by
       RETURNING id, name, provider_kind, supported_channels, capabilities,
                 certification_status, certification_evidence,
                 sandbox_enabled, live_production_enabled, notes, updated_at`,
      [
        d.id,
        d.name,
        d.providerKind,
        d.supportedChannels,
        JSON.stringify(capabilities),
        d.certificationStatus,
        JSON.stringify(d.certificationEvidence),
        d.sandboxEnabled,
        d.notes,
        adminUser.id,
      ],
    )
  ).rows[0];

  await audit(
    db,
    adminUser.id,
    "connectivity_provider.upserted",
    "connectivity_providers",
    d.id,
  );
  return row;
}

// ─── Property-Level Route Selection, Credentials, Mappings & Rules ────────────

export async function createOrUpdatePropertyChannelRoute(
  db: PoolClient,
  user: Actor,
  rawInput: unknown,
) {
  const d = createOrUpdateRouteSchema.parse(rawInput);

  const channel = (
    await db.query("SELECT id, is_active FROM ota_channels WHERE id=$1", [
      d.channelId,
    ])
  ).rows[0];
  if (!channel || !channel.is_active) {
    throw new HttpError(404, "OTA channel not found or inactive");
  }

  const provider = (
    await db.query(
      `SELECT id, provider_kind, supported_channels, certification_status, sandbox_enabled, capabilities
       FROM connectivity_providers WHERE id=$1`,
      [d.connectivityProviderId],
    )
  ).rows[0];
  if (!provider) {
    throw new HttpError(404, "Connectivity provider not found");
  }
  if (!provider.supported_channels.includes(d.channelId)) {
    throw new HttpError(
      400,
      `Provider ${d.connectivityProviderId} does not support channel ${d.channelId}`,
    );
  }
  if (
    d.routeStatus === "active_sandbox" &&
    !provider.sandbox_enabled &&
    provider.provider_kind !== "mock_sandbox"
  ) {
    throw new HttpError(
      409,
      `Provider ${d.connectivityProviderId} is not sandbox-enabled (${provider.certification_status}); complete provider specification & sandbox certification first`,
    );
  }
  if (
    d.environmentMode === "sandbox" &&
    provider.provider_kind !== "mock_sandbox" &&
    !provider.sandbox_enabled
  ) {
    throw new HttpError(
      409,
      `Provider ${d.connectivityProviderId} cannot enter sandbox mode until Super Admin enables sandbox certification`,
    );
  }

  // Explicitly check single active route invariant before upsert so we return a clean 409 error.
  if (d.routeStatus === "active_sandbox") {
    const activeConflict = (
      await db.query(
        `SELECT id, connectivity_provider_id, route_status
         FROM property_channel_routes
         WHERE property_id=$1
           AND channel_id=$2
           AND connectivity_provider_id <> $3
           AND route_status IN ('active_sandbox','migrating_out')`,
        [d.propertyId, d.channelId, d.connectivityProviderId],
      )
    ).rows[0];
    if (activeConflict) {
      throw new HttpError(
        409,
        `Channel ${d.channelId} already has active provider route ${activeConflict.connectivity_provider_id} (${activeConflict.route_status}); use controlled migration workflow to switch providers without duplicate sync`,
      );
    }
  }

  try {
    const row = (
      await db.query(
        `INSERT INTO property_channel_routes(
           property_id, channel_id, connectivity_provider_id, environment_mode,
           route_status, external_property_id, sync_mode,
           authorized_by, authorized_at, created_by
         )
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,CASE WHEN $5 IN ('sandbox_testing','active_sandbox') THEN now() ELSE NULL END,$8)
         ON CONFLICT(property_id, channel_id, connectivity_provider_id) DO UPDATE SET
           environment_mode=EXCLUDED.environment_mode,
           route_status=EXCLUDED.route_status,
           external_property_id=EXCLUDED.external_property_id,
           sync_mode=EXCLUDED.sync_mode,
           authorized_by=CASE WHEN EXCLUDED.route_status IN ('sandbox_testing','active_sandbox') THEN $8 ELSE property_channel_routes.authorized_by END,
           authorized_at=CASE WHEN EXCLUDED.route_status IN ('sandbox_testing','active_sandbox') THEN now() ELSE property_channel_routes.authorized_at END
         RETURNING *`,
        [
          d.propertyId,
          d.channelId,
          d.connectivityProviderId,
          d.environmentMode,
          d.routeStatus,
          d.externalPropertyId,
          d.syncMode,
          user.id,
        ],
      )
    ).rows[0];

    await audit(
      db,
      user.id,
      "channel_route.saved",
      "property_channel_routes",
      row.id,
    );
    return row;
  } catch (error: unknown) {
    const pgErr = error as { code?: string; constraint?: string };
    if (
      pgErr?.code === "23505" &&
      pgErr?.constraint === "property_channel_routes_single_active_idx"
    ) {
      throw new HttpError(
        409,
        `Single-active-route invariant violation: channel ${d.channelId} already has an active provider route`,
      );
    }
    throw error;
  }
}

export async function storeProviderCredential(
  db: PoolClient,
  user: Actor,
  rawInput: unknown,
) {
  const d = storeCredentialSchema.parse(rawInput);

  const route = (
    await db.query(
      "SELECT id, connectivity_provider_id FROM property_channel_routes WHERE id=$1 AND property_id=$2",
      [d.routeId, d.propertyId],
    )
  ).rows[0];
  if (!route) throw new HttpError(404, "Property channel route not found");

  // Revoke any existing active credential for this route & label before inserting the rotated one.
  await db.query(
    `UPDATE provider_credentials
     SET status='revoked', rotated_at=now()
     WHERE property_id=$1 AND route_id=$2 AND credential_label=$3 AND status='active'`,
    [d.propertyId, d.routeId, d.credentialLabel],
  );

  let encryptedPayload: string | null = null;
  let encryptionIv: string | null = null;
  let encryptionTag: string | null = null;
  let keyVersion = "v1";
  let secretFingerprint: string;

  if (d.storageMode === "vault_ref") {
    secretFingerprint = fingerprintCredentialMaterial(d.vaultReference!);
  } else {
    const enc = encryptProviderCredential(d.credentialFields!);
    encryptedPayload = enc.encryptedPayload;
    encryptionIv = enc.encryptionIv;
    encryptionTag = enc.encryptionTag;
    keyVersion = enc.keyVersion;
    secretFingerprint = enc.secretFingerprint;
  }

  const row = (
    await db.query(
      `INSERT INTO provider_credentials(
         property_id, route_id, connectivity_provider_id, storage_mode,
         credential_label, vault_reference, encrypted_payload, encryption_iv,
         encryption_tag, key_version, secret_fingerprint, status, expires_at, created_by
       )
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'active',$12,$13)
       RETURNING id, property_id, route_id, connectivity_provider_id, storage_mode,
                 credential_label, vault_reference, key_version, secret_fingerprint,
                 status, rotated_at, expires_at, created_at`,
      [
        d.propertyId,
        d.routeId,
        route.connectivity_provider_id,
        d.storageMode,
        d.credentialLabel,
        d.vaultReference ?? null,
        encryptedPayload,
        encryptionIv,
        encryptionTag,
        keyVersion,
        secretFingerprint,
        d.expiresAt ?? null,
        user.id,
      ],
    )
  ).rows[0];

  await audit(
    db,
    user.id,
    "provider_credential.stored",
    "provider_credentials",
    row.id,
  );
  // NEVER return encrypted_payload, iv, tag, or plaintext credential fields!
  return row;
}

export async function upsertChannelRoomMapping(
  db: PoolClient,
  user: Actor,
  rawInput: unknown,
) {
  const d = upsertRoomMappingSchema.parse(rawInput);
  const route = (
    await db.query(
      "SELECT id, channel_id FROM property_channel_routes WHERE id=$1 AND property_id=$2",
      [d.routeId, d.propertyId],
    )
  ).rows[0];
  if (!route) throw new HttpError(404, "Property channel route not found");

  const roomType = (
    await db.query("SELECT id FROM room_types WHERE id=$1 AND property_id=$2", [
      d.roomTypeId,
      d.propertyId,
    ])
  ).rows[0];
  if (!roomType) throw new HttpError(404, "Room category not found");

  const row = (
    await db.query(
      `INSERT INTO channel_room_mappings(
         property_id, route_id, channel_id, room_type_id,
         external_room_id, external_room_name, max_occupancy_override,
         default_allotment, mapping_status
       )
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)
       ON CONFLICT(route_id, room_type_id) DO UPDATE SET
         external_room_id=EXCLUDED.external_room_id,
         external_room_name=EXCLUDED.external_room_name,
         max_occupancy_override=EXCLUDED.max_occupancy_override,
         default_allotment=EXCLUDED.default_allotment,
         mapping_status=EXCLUDED.mapping_status
       RETURNING *`,
      [
        d.propertyId,
        d.routeId,
        route.channel_id,
        d.roomTypeId,
        d.externalRoomId,
        d.externalRoomName,
        d.maxOccupancyOverride ?? null,
        d.defaultAllotment ?? null,
        d.mappingStatus,
      ],
    )
  ).rows[0];

  await audit(
    db,
    user.id,
    "channel_room_mapping.saved",
    "channel_room_mappings",
    row.id,
  );
  return row;
}

export async function upsertChannelRateMapping(
  db: PoolClient,
  user: Actor,
  rawInput: unknown,
) {
  const d = upsertRateMappingSchema.parse(rawInput);
  const route = (
    await db.query(
      "SELECT id, channel_id FROM property_channel_routes WHERE id=$1 AND property_id=$2",
      [d.routeId, d.propertyId],
    )
  ).rows[0];
  if (!route) throw new HttpError(404, "Property channel route not found");

  const ratePlan = (
    await db.query("SELECT id FROM rate_plans WHERE id=$1 AND property_id=$2", [
      d.ratePlanId,
      d.propertyId,
    ])
  ).rows[0];
  if (!ratePlan) throw new HttpError(404, "Rate plan not found");

  const row = (
    await db.query(
      `INSERT INTO channel_rate_mappings(
         property_id, route_id, channel_id, rate_plan_id,
         external_rate_id, external_rate_name, currency_code,
         tax_basis, occupancy_basis, mapping_status
       )
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       ON CONFLICT(route_id, rate_plan_id) DO UPDATE SET
         external_rate_id=EXCLUDED.external_rate_id,
         external_rate_name=EXCLUDED.external_rate_name,
         currency_code=EXCLUDED.currency_code,
         tax_basis=EXCLUDED.tax_basis,
         occupancy_basis=EXCLUDED.occupancy_basis,
         mapping_status=EXCLUDED.mapping_status
       RETURNING *`,
      [
        d.propertyId,
        d.routeId,
        route.channel_id,
        d.ratePlanId,
        d.externalRateId,
        d.externalRateName,
        d.currencyCode,
        d.taxBasis,
        d.occupancyBasis,
        d.mappingStatus,
      ],
    )
  ).rows[0];

  await audit(
    db,
    user.id,
    "channel_rate_mapping.saved",
    "channel_rate_mappings",
    row.id,
  );
  return row;
}

export async function createChannelCommercialRule(
  db: PoolClient,
  user: Actor,
  rawInput: unknown,
) {
  const d = upsertCommercialRuleSchema.parse(rawInput);
  const route = (
    await db.query(
      "SELECT id, channel_id FROM property_channel_routes WHERE id=$1 AND property_id=$2",
      [d.routeId, d.propertyId],
    )
  ).rows[0];
  if (!route) throw new HttpError(404, "Property channel route not found");

  const row = (
    await db.query(
      `INSERT INTO channel_commercial_rules(
         property_id, route_id, channel_id, room_type_id, rate_plan_id,
         rule_name, markup_bps, fixed_adjustment_minor, commission_deduction_bps,
         min_los_override, max_los_override, closed_to_arrival, closed_to_departure,
         stop_sell, wholesale_allocation_cap, promo_code_tag,
         start_date, end_date, priority, is_active, created_by
       )
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21)
       RETURNING *`,
      [
        d.propertyId,
        d.routeId,
        route.channel_id,
        d.roomTypeId ?? null,
        d.ratePlanId ?? null,
        d.ruleName,
        d.markupBps,
        d.fixedAdjustmentMinor,
        d.commissionDeductionBps,
        d.minLosOverride ?? null,
        d.maxLosOverride ?? null,
        d.closedToArrival,
        d.closedToDeparture,
        d.stopSell,
        d.wholesaleAllocationCap ?? null,
        d.promoCodeTag,
        d.startDate,
        d.endDate,
        d.priority,
        d.isActive,
        user.id,
      ],
    )
  ).rows[0];

  await audit(
    db,
    user.id,
    "channel_commercial_rule.created",
    "channel_commercial_rules",
    row.id,
  );
  return row;
}

/**
 * Identifies room categories & rate plans not yet mapped on a property route (E-08 unmapped-room warnings).
 */
export async function getRouteMappingWarnings(
  db: PoolClient,
  propertyId: string,
  routeId: string,
) {
  const unmappedRooms = (
    await db.query<{ id: string; name: string }>(
      `SELECT rt.id, rt.name
       FROM room_types rt
       LEFT JOIN channel_room_mappings m
         ON m.room_type_id = rt.id AND m.route_id = $2 AND m.mapping_status = 'mapped'
       WHERE rt.property_id = $1 AND m.id IS NULL
       ORDER BY rt.name`,
      [propertyId, routeId],
    )
  ).rows;
  const unmappedRatePlans = (
    await db.query<{ id: string; code: string; name: string }>(
      `SELECT rp.id, rp.code, rp.name
       FROM rate_plans rp
       LEFT JOIN channel_rate_mappings m
         ON m.rate_plan_id = rp.id AND m.route_id = $2 AND m.mapping_status = 'mapped'
       WHERE rp.property_id = $1 AND rp.is_active = true AND m.id IS NULL
       ORDER BY rp.code`,
      [propertyId, routeId],
    )
  ).rows;
  return {
    unmappedRoomCount: unmappedRooms.length,
    unmappedRatePlanCount: unmappedRatePlans.length,
    unmappedRooms,
    unmappedRatePlans,
  };
}
