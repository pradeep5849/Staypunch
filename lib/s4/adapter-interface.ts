import type { ProviderCapabilities } from "./connectivity-foundation";

export type AdapterEnvironment = "mock" | "sandbox";

export interface AdapterRouteContext {
  propertyId: string;
  routeId: string;
  channelId: string;
  connectivityProviderId: string;
  externalPropertyId: string;
  environmentMode: AdapterEnvironment;
  currencyCode: string;
  timezone: string;
}

export interface AriDayInstruction {
  stayDate: string; // YYYY-MM-DD (property-local date per D-010)
  externalRoomId: string;
  externalRateId?: string;
  availableUnits: number;
  rateMinor?: string; // BigInt serialized as string for precision
  currencyCode: string;
  minLos?: number | null;
  maxLos?: number | null;
  closedToArrival?: boolean;
  closedToDeparture?: boolean;
  stopSell?: boolean;
}

export interface AriPushBatch {
  scope?: "availability" | "restrictions" | "full";
  idempotencyKey: string;
  horizonStart: string;
  horizonEnd: string;
  instructions: AriDayInstruction[];
}

export interface ContentSyncPayload {
  idempotencyKey: string;
  propertyName: string;
  description: string;
  amenities: string[];
  photoUrls: string[];
}

export interface AdapterDispatchResult {
  accepted: boolean;
  providerMessageId: string | null;
  httpStatus: number;
  latencyMs: number;
  retryable: boolean;
  retryAfterSeconds?: number;
  errorCode?: string;
  errorMessage?: string;
}

export interface CanonicalInboundReservationEvent {
  externalEventId: string;
  externalReservationId: string;
  externalRevisionSeq: number;
  eventType: "reservation_create" | "reservation_modify" | "reservation_cancel";
  channelId: string;
  externalRoomId: string;
  externalRateId?: string;
  checkInDate: string; // YYYY-MM-DD
  checkOutDate: string; // YYYY-MM-DD
  adults: number;
  childrenAges: number[];
  guest: {
    firstName: string;
    lastName: string;
    email: string;
    phone: string;
  };
  currencyCode: string;
  grossAmountMinor: string;
  commissionMinor: string;
  collectedTaxesMinor?: string;
  netPayoutMinor: string;
  notes?: string;
  occurredAtIso: string;
}

export interface PollReservationsResult {
  events: CanonicalInboundReservationEvent[];
  nextCursor: string | null;
  latencyMs: number;
  httpStatus: number;
}

export interface ExtranetAriRecord {
  stayDate: string;
  externalRoomId: string;
  externalRateId?: string;
  availableUnits: number;
  rateMinor?: string;
  stopSell: boolean;
}

export interface ExtranetSnapshotResult {
  records: ExtranetAriRecord[];
  reservationIds: string[];
  latencyMs: number;
  httpStatus: number;
}

export interface CredentialValidationResult {
  valid: boolean;
  checkedFields: string[];
  missingFields: string[];
  diagnosticCode: string;
}

/**
 * Universal provider-independent OTA connectivity adapter interface (D-013, E-03.1).
 * StayPunch360 core PMS, inventory, rates, and reservations talk ONLY to this contract.
 */
export interface OtaConnectivityAdapter {
  readonly revisionAcknowledgements?: boolean;
  readonly supportsCalendarEdits?: boolean;
  readonly providerId: string;
  readonly displayName: string;
  readonly providerKind:
    | "third_party_aggregator"
    | "direct_ota"
    | "internal_marketplace"
    | "gds_wholesaler"
    | "mock_sandbox";
  readonly supportedChannels: readonly string[];

  discoverCapabilities(): ProviderCapabilities;

  validateCredentials(
    ctx: AdapterRouteContext,
    credentialFields: Record<string, string>,
  ): Promise<CredentialValidationResult>;

  pushAriUpdate(
    ctx: AdapterRouteContext,
    batch: AriPushBatch,
  ): Promise<AdapterDispatchResult>;

  pushContentUpdate(
    ctx: AdapterRouteContext,
    payload: ContentSyncPayload,
  ): Promise<AdapterDispatchResult>;

  pollReservations(
    ctx: AdapterRouteContext,
    cursor: string | null,
  ): Promise<PollReservationsResult>;

  verifyWebhookSignature(
    rawBody: string,
    signatureHeader: string | null,
    signingSecret: string,
  ): boolean;

  parseInboundWebhook(
    ctx: AdapterRouteContext,
    rawPayload: unknown,
  ): CanonicalInboundReservationEvent;

  acknowledgeReservation(
    ctx: AdapterRouteContext,
    externalReservationId: string,
    canonicalConfirmationCode: string,
    revisionId?: string,
  ): Promise<AdapterDispatchResult>;

  fetchExtranetSnapshot(
    ctx: AdapterRouteContext,
    horizonStart: string,
    horizonEnd: string,
  ): Promise<ExtranetSnapshotResult>;
}
