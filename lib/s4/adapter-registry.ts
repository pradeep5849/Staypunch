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
