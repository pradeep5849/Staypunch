import type { PoolClient } from "pg";
import type { AdapterRouteContext } from "./adapter-interface";
import { decryptProviderCredential } from "./credential-vault";
import {
  bindingSchema,
  ChannexStagingAdapter,
  StagingClient,
} from "./channex-staging";
import { HttpError } from "../security";
import type { OtaConnectivityAdapter } from "./adapter-interface";
import { ChannexSandboxAdapter } from "./channex-sandbox-adapter";
import { MockOtaConnectivityAdapter } from "./mock-adapter";
import { createAllFailClosedPartnerBoundaries } from "./provider-boundaries";

const defaultMockAdapter = new MockOtaConnectivityAdapter();
const defaultChannexSandboxAdapter = new ChannexSandboxAdapter();

const adapterMap = new Map<string, OtaConnectivityAdapter>();

function initializeDefaultRegistry() {
  adapterMap.clear();
  adapterMap.set(defaultMockAdapter.providerId, defaultMockAdapter);
  adapterMap.set(
    defaultChannexSandboxAdapter.providerId,
    defaultChannexSandboxAdapter,
  );
  for (const boundary of createAllFailClosedPartnerBoundaries()) {
    adapterMap.set(boundary.providerId, boundary);
  }
}

initializeDefaultRegistry();

export function getDefaultMockOtaAdapter(): MockOtaConnectivityAdapter {
  return defaultMockAdapter;
}

export function getDefaultChannexSandboxAdapter(): ChannexSandboxAdapter {
  return defaultChannexSandboxAdapter;
}

/**
 * Allows registering custom test/sandbox adapters (e.g. a second mock direct OTA adapter
 * during migration or contract testing) without modifying core PMS code.
 */
export function registerConnectivityAdapter(adapter: OtaConnectivityAdapter) {
  adapterMap.set(adapter.providerId, adapter);
}

export function resetConnectivityAdapterRegistry() {
  defaultMockAdapter.reset();
  defaultChannexSandboxAdapter.reset();
  initializeDefaultRegistry();
}

export function resolveConnectivityAdapter(
  providerId: string,
  channelId?: string,
  environmentMode?: string,
): OtaConnectivityAdapter {
  if (environmentMode === "production") {
    throw new HttpError(
      403,
      "Live production OTA transmission is disabled until separate owner approval and per-connection certification (E-14)",
    );
  }
  const adapter = adapterMap.get(providerId);
  if (!adapter) {
    throw new HttpError(
      404,
      `No connectivity adapter registered for provider '${providerId}'`,
    );
  }
  if (channelId && !adapter.supportedChannels.includes(channelId)) {
    throw new HttpError(
      400,
      `Connectivity adapter '${providerId}' does not support channel '${channelId}'`,
    );
  }
  return adapter;
}

export function listRegisteredAdapterCapabilities() {
  return Array.from(adapterMap.values()).map((a) => ({
    providerId: a.providerId,
    displayName: a.displayName,
    providerKind: a.providerKind,
    supportedChannels: [...a.supportedChannels],
    capabilities: a.discoverCapabilities(),
  }));
}

// Never cache tenant credentials or register the real transport as a default.
export async function resolveRouteAdapter(
  db: PoolClient,
  ctx: AdapterRouteContext,
): Promise<OtaConnectivityAdapter> {
  if (ctx.connectivityProviderId !== "channex-staging")
    return resolveConnectivityAdapter(
      ctx.connectivityProviderId,
      ctx.channelId,
      ctx.environmentMode,
    );
  const disabled = () => new HttpError(403, "Staging route unavailable");
  if (
    process.env.CHANNEX_STAGING_ENABLED !== "true" ||
    ctx.environmentMode !== "sandbox"
  )
    throw disabled();
  const binding = bindingSchema.parse(
    JSON.parse(process.env.CHANNEX_STAGING_BINDING || "null"),
  );
  if (
    binding.propertyId !== ctx.propertyId ||
    binding.routeId !== ctx.routeId ||
    binding.externalPropertyId !== ctx.externalPropertyId
  )
    throw disabled();
  const { rows } = await db.query(
    `SELECT c.* FROM provider_credentials c JOIN property_channel_routes r ON r.id=c.route_id AND r.property_id=c.property_id
 JOIN properties p ON p.id=r.property_id AND p.name=$4
 WHERE c.property_id=$1 AND c.route_id=$2 AND c.connectivity_provider_id=$3 AND c.credential_label='staging'
 AND c.status='active' AND (c.expires_at IS NULL OR c.expires_at>now()) AND r.route_status='active_sandbox'
 AND r.environment_mode='sandbox' AND r.connectivity_provider_id=c.connectivity_provider_id`,
    [
      ctx.propertyId,
      ctx.routeId,
      ctx.connectivityProviderId,
      binding.hotelRates
        ? "StayPunch360 Certification Hotel"
        : "StayPunch360 Test Resort",
    ],
  );
  const cred = rows[0];
  if (rows.length !== 1) throw disabled();
  return new ChannexStagingAdapter(
    new StagingClient(() => {
      if (
        cred.storage_mode === "vault_ref" &&
        cred.vault_reference === "CHANNEX_STAGING_API_KEY"
      )
        return process.env.CHANNEX_STAGING_API_KEY || "";
      if (cred.storage_mode === "encrypted_envelope")
        return decryptProviderCredential({
          encryptedPayload: cred.encrypted_payload,
          encryptionIv: cred.encryption_iv,
          encryptionTag: cred.encryption_tag,
        }).apiKey;
      throw disabled();
    }, true),
    binding,
  );
}
