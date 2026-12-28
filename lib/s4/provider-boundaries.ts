import { HttpError } from "../security";
import type { ProviderCapabilities } from "./connectivity-foundation";
import type {
  AdapterDispatchResult,
  AdapterRouteContext,
  AriPushBatch,
  CanonicalInboundReservationEvent,
  ContentSyncPayload,
  CredentialValidationResult,
  ExtranetSnapshotResult,
  OtaConnectivityAdapter,
  PollReservationsResult,
} from "./adapter-interface";

interface PartnerBoundaryConfig {
  providerId: string;
  displayName: string;
  providerKind: OtaConnectivityAdapter["providerKind"];
  supportedChannels: readonly string[];
  requiredCredentialKeys: readonly string[];
  capabilities: ProviderCapabilities;
  unverifiedReason: string;
}

/**
 * Fail-closed adapter boundary for external third-party aggregators (including SU API and AxisRooms),
 * direct OTA adapters, GDS/wholesalers, and the future TravelPunch360 direct slot.
 *
 * CRITICAL (D-013, E-03.2, E-03.12, E-14):
 * - ZERO unverified external URLs, endpoints, or invented wire contracts are hardcoded here.
 * - All outbound transport calls fail closed with HTTP 503 + UNVERIFIED_EXTERNAL_SPEC until
 *   official provider API documentation, sandbox credentials, and certification tests are integrated
 *   in a dedicated provider PR.
 */
export class FailClosedPartnerBoundaryAdapter implements OtaConnectivityAdapter {
  readonly providerId: string;
  readonly displayName: string;
  readonly providerKind: OtaConnectivityAdapter["providerKind"];
  readonly supportedChannels: readonly string[];
  private readonly requiredCredentialKeys: readonly string[];
  private readonly capabilities: ProviderCapabilities;
  private readonly unverifiedReason: string;

  constructor(cfg: PartnerBoundaryConfig) {
    this.providerId = cfg.providerId;
    this.displayName = cfg.displayName;
    this.providerKind = cfg.providerKind;
    this.supportedChannels = cfg.supportedChannels;
    this.requiredCredentialKeys = cfg.requiredCredentialKeys;
    this.capabilities = { ...cfg.capabilities, specVerified: false };
    this.unverifiedReason = cfg.unverifiedReason;
  }

  discoverCapabilities(): ProviderCapabilities {
    return { ...this.capabilities };
  }

  async validateCredentials(
    _ctx: AdapterRouteContext,
    credentialFields: Record<string, string>,
  ): Promise<CredentialValidationResult> {
    const checkedFields = Object.keys(credentialFields).sort();
    const missingFields = this.requiredCredentialKeys.filter(
      (k) => !credentialFields[k] || credentialFields[k].trim().length === 0,
    );
    return {
      valid: false,
      checkedFields,
      missingFields,
      diagnosticCode:
        missingFields.length > 0
          ? "MISSING_REQUIRED_FIELDS"
          : "UNVERIFIED_EXTERNAL_SPEC",
    };
  }

  async pushAriUpdate(
    _ctx: AdapterRouteContext,
    _batch: AriPushBatch,
  ): Promise<AdapterDispatchResult> {
    return {
      accepted: false,
      providerMessageId: null,
      httpStatus: 503,
      latencyMs: 0,
      retryable: false,
      errorCode: "UNVERIFIED_EXTERNAL_SPEC",
      errorMessage: this.unverifiedReason,
    };
  }

  async pushContentUpdate(
    _ctx: AdapterRouteContext,
    _payload: ContentSyncPayload,
  ): Promise<AdapterDispatchResult> {
    if (!this.capabilities.supportsContentSync) {
      return {
        accepted: false,
        providerMessageId: null,
        httpStatus: 501,
        latencyMs: 0,
        retryable: false,
        errorCode: "UNSUPPORTED_CAPABILITY",
        errorMessage: `${this.displayName} does not support content sync (E-10)`,
      };
    }
    return {
      accepted: false,
      providerMessageId: null,
      httpStatus: 503,
      latencyMs: 0,
      retryable: false,
      errorCode: "UNVERIFIED_EXTERNAL_SPEC",
      errorMessage: this.unverifiedReason,
    };
  }

  async pollReservations(
    _ctx: AdapterRouteContext,
    _cursor: string | null,
  ): Promise<PollReservationsResult> {
    throw new HttpError(503, this.unverifiedReason);
  }

  verifyWebhookSignature(): boolean {
    return false;
  }

  parseInboundWebhook(): CanonicalInboundReservationEvent {
    throw new HttpError(503, this.unverifiedReason);
  }

  async acknowledgeReservation(): Promise<AdapterDispatchResult> {
    return {
      accepted: false,
      providerMessageId: null,
      httpStatus: 503,
      latencyMs: 0,
      retryable: false,
      errorCode: "UNVERIFIED_EXTERNAL_SPEC",
      errorMessage: this.unverifiedReason,
    };
  }

  async fetchExtranetSnapshot(): Promise<ExtranetSnapshotResult> {
    throw new HttpError(503, this.unverifiedReason);
  }
}

/**
 * Optional SU API sandbox adapter boundary (D-013, E-03.2, Owner Req #9).
 * Deliberately contains ZERO unverified SU API URLs or invented payload contracts.
 */
export function createSuSandboxBoundaryAdapter(): OtaConnectivityAdapter {
  return new FailClosedPartnerBoundaryAdapter({
    providerId: "su-api",
    displayName: "SU API Connectivity Aggregator (Optional Boundary)",
    providerKind: "third_party_aggregator",
    supportedChannels: [
      "booking-com",
      "agoda",
      "expedia",
      "airbnb",
      "makemytrip",
      "goibibo",
    ],
    requiredCredentialKeys: ["clientId", "hotelCode"],
    capabilities: {
      supportsAri: true,
      supportsReservations: true,
      supportsModifications: true,
      supportsCancellations: true,
      supportsWebhooks: true,
      supportsPolling: true,
      supportsContentSync: false,
      supportsMessaging: false,
      supportsPayouts: false,
      maxHorizonDays: 365,
      specVerified: false,
    },
    unverifiedReason:
      "SU API sandbox adapter is a fail-closed boundary awaiting official SU API documentation, verified sandbox endpoints, and sandbox credentials (E-03.2, E-03.12).",
  });
}

export function createAllFailClosedPartnerBoundaries(): OtaConnectivityAdapter[] {
  return [
    createSuSandboxBoundaryAdapter(),
    new FailClosedPartnerBoundaryAdapter({
      providerId: "axisrooms",
      displayName: "AxisRooms Connectivity Aggregator (Optional)",
      providerKind: "third_party_aggregator",
      supportedChannels: [
        "booking-com",
        "agoda",
        "expedia",
        "makemytrip",
        "goibibo",
      ],
      requiredCredentialKeys: ["propertyKey", "accessCredential"],
      capabilities: {
        supportsAri: true,
        supportsReservations: true,
        supportsModifications: true,
        supportsCancellations: true,
        supportsWebhooks: true,
        supportsPolling: true,
        supportsContentSync: false,
        supportsMessaging: false,
        supportsPayouts: false,
        maxHorizonDays: 365,
        specVerified: false,
      },
      unverifiedReason:
        "AxisRooms adapter boundary awaits commercial approval, official API documentation, and sandbox certification (E-03.3).",
    }),
    new FailClosedPartnerBoundaryAdapter({
      providerId: "direct-booking-com",
      displayName: "Booking.com Direct OTA Adapter",
      providerKind: "direct_ota",
      supportedChannels: ["booking-com"],
      requiredCredentialKeys: ["hotelId", "machineAccount"],
      capabilities: {
        supportsAri: true,
        supportsReservations: true,
        supportsModifications: true,
        supportsCancellations: true,
        supportsWebhooks: true,
        supportsPolling: true,
        supportsContentSync: true,
        supportsMessaging: false,
        supportsPayouts: true,
        maxHorizonDays: 365,
        specVerified: false,
      },
      unverifiedReason:
        "Booking.com Direct OTA adapter awaits Connectivity Partner approval and sandbox certification (E-03.4, E-14).",
    }),
    new FailClosedPartnerBoundaryAdapter({
      providerId: "direct-agoda",
      displayName: "Agoda Direct OTA Adapter",
      providerKind: "direct_ota",
      supportedChannels: ["agoda"],
      requiredCredentialKeys: ["hotelId", "partnerKey"],
      capabilities: {
        supportsAri: true,
        supportsReservations: true,
        supportsModifications: true,
        supportsCancellations: true,
        supportsWebhooks: true,
        supportsPolling: true,
        supportsContentSync: true,
        supportsMessaging: false,
        supportsPayouts: true,
        maxHorizonDays: 365,
        specVerified: false,
      },
      unverifiedReason:
        "Agoda Direct OTA adapter awaits partner approval and sandbox certification (E-03.4, E-14).",
    }),
    new FailClosedPartnerBoundaryAdapter({
      providerId: "direct-expedia",
      displayName: "Expedia Group Direct OTA Adapter",
      providerKind: "direct_ota",
      supportedChannels: ["expedia"],
      requiredCredentialKeys: ["eqcHotelId", "eqcUsername"],
      capabilities: {
        supportsAri: true,
        supportsReservations: true,
        supportsModifications: true,
        supportsCancellations: true,
        supportsWebhooks: true,
        supportsPolling: true,
        supportsContentSync: true,
        supportsMessaging: false,
        supportsPayouts: true,
        maxHorizonDays: 365,
        specVerified: false,
      },
      unverifiedReason:
        "Expedia Direct OTA adapter awaits partner approval and sandbox certification (E-03.4, E-14).",
    }),
    new FailClosedPartnerBoundaryAdapter({
      providerId: "direct-airbnb",
      displayName: "Airbnb Direct OTA Adapter",
      providerKind: "direct_ota",
      supportedChannels: ["airbnb"],
      requiredCredentialKeys: ["listingHostId", "oauthClient"],
      capabilities: {
        supportsAri: true,
        supportsReservations: true,
        supportsModifications: true,
        supportsCancellations: true,
        supportsWebhooks: true,
        supportsPolling: true,
        supportsContentSync: true,
        supportsMessaging: true,
        supportsPayouts: true,
        maxHorizonDays: 365,
        specVerified: false,
      },
      unverifiedReason:
        "Airbnb Direct OTA adapter awaits official software partner approval and certification (E-03.4, E-14).",
    }),
    new FailClosedPartnerBoundaryAdapter({
      providerId: "direct-makemytrip",
      displayName: "MakeMyTrip Direct OTA Adapter",
      providerKind: "direct_ota",
      supportedChannels: ["makemytrip"],
      requiredCredentialKeys: ["hotelCode", "partnerCode"],
      capabilities: {
        supportsAri: true,
        supportsReservations: true,
        supportsModifications: true,
        supportsCancellations: true,
        supportsWebhooks: true,
        supportsPolling: true,
        supportsContentSync: false,
        supportsMessaging: false,
        supportsPayouts: true,
        maxHorizonDays: 365,
        specVerified: false,
      },
      unverifiedReason:
        "MakeMyTrip Direct OTA adapter awaits partner API approval and certification (E-03.4, E-14).",
    }),
    new FailClosedPartnerBoundaryAdapter({
      providerId: "direct-goibibo",
      displayName: "Goibibo Direct OTA Adapter",
      providerKind: "direct_ota",
      supportedChannels: ["goibibo"],
      requiredCredentialKeys: ["hotelCode", "partnerCode"],
      capabilities: {
        supportsAri: true,
        supportsReservations: true,
        supportsModifications: true,
        supportsCancellations: true,
        supportsWebhooks: true,
        supportsPolling: true,
        supportsContentSync: false,
        supportsMessaging: false,
        supportsPayouts: true,
        maxHorizonDays: 365,
        specVerified: false,
      },
      unverifiedReason:
        "Goibibo Direct OTA adapter awaits partner API approval and certification (E-03.4, E-14).",
    }),
    new FailClosedPartnerBoundaryAdapter({
      providerId: "gds-wholesaler-direct",
      displayName: "GDS & B2B Wholesaler Contract Adapter",
      providerKind: "gds_wholesaler",
      supportedChannels: ["gds-amadeus", "b2b-wholesaler"],
      requiredCredentialKeys: ["contractCode", "propertyChainCode"],
      capabilities: {
        supportsAri: true,
        supportsReservations: true,
        supportsModifications: true,
        supportsCancellations: true,
        supportsWebhooks: false,
        supportsPolling: true,
        supportsContentSync: false,
        supportsMessaging: false,
        supportsPayouts: true,
        maxHorizonDays: 365,
        specVerified: false,
      },
      unverifiedReason:
        "GDS / B2B Wholesaler adapter awaits commercial contract and sandbox certification (E-11, E-14).",
    }),
    new FailClosedPartnerBoundaryAdapter({
      providerId: "direct-travelpunch360",
      displayName: "TravelPunch360 Direct Connectivity Slot (Future)",
      providerKind: "internal_marketplace",
      supportedChannels: ["travelpunch360"],
      requiredCredentialKeys: ["propertyNodeId"],
      capabilities: {
        supportsAri: true,
        supportsReservations: true,
        supportsModifications: true,
        supportsCancellations: true,
        supportsWebhooks: true,
        supportsPolling: true,
        supportsContentSync: true,
        supportsMessaging: false,
        supportsPayouts: true,
        maxHorizonDays: 365,
        specVerified: false,
      },
      unverifiedReason:
        "TravelPunch360 direct connectivity slot is reserved for future marketplace integration without expanding current scope (E-03.10).",
    }),
  ];
}
