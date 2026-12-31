import { containsCardData } from "../card-boundary";
import { createHmac, timingSafeEqual } from "node:crypto";
import { HttpError } from "../security";
import type { ProviderCapabilities } from "./connectivity-foundation";
import type {
  AdapterDispatchResult,
  AdapterRouteContext,
  AriPushBatch,
  CanonicalInboundReservationEvent,
  CredentialValidationResult,
  ExtranetAriRecord,
  ExtranetSnapshotResult,
  OtaConnectivityAdapter,
  PollReservationsResult,
} from "./adapter-interface";
import {
  assertPreActivationRatesReady,
  coalesceAvailabilityRanges,
  coalesceRestrictionRanges,
  computeProviderHttpBackoffMs,
  ProviderRateLimitGovernor,
  type CoalescedAvailabilityRange,
  type CoalescedRestrictionRange,
  type RateMappingSeedState,
} from "./ari-coalescer";

// ─── Optional Channex Sandbox Adapter (BP-T01, BP-T05, BP-T06, BP-T09, BP-T15) ───
// Preserves provider-independent D-013 architecture. Live production transmission
// remains strictly fail-closed until staging certification & separate owner approval.

const CHANNEX_SUPPORTED_CHANNELS = [
  "booking-com",
  "airbnb",
  "agoda",
  "expedia",
  "makemytrip",
  "goibibo",
  "trip-com",
  "yatra",
  "tbo",
  "webbeds",
  "hyperguest",
  "travelgatex",
  "opengds",
] as const;

export interface ChannexWebhookWakeupPing {
  event: "booking_new" | "booking_modification" | "booking_cancellation";
  property_id: string;
  revision_id: string;
  booking_id: string;
  timestamp: string;
}

export interface ChannexBookingRevisionRecord {
  revision_id: string;
  booking_id: string;
  revision_seq: number;
  status: "new" | "modified" | "cancelled";
  ota_name: string;
  channel_id: string;
  room_type_id: string;
  rate_plan_id?: string;
  arrival_date: string;
  departure_date: string;
  adults: number;
  children_ages: number[];
  guest: {
    first_name: string;
    last_name: string;
    email: string;
    phone: string;
  };
  currency: string;
  gross_amount_minor: string;
  commission_minor: string;
  collected_taxes_minor?: string; // OTA-withheld taxes (e.g. Booking.com collected_taxes)
  net_payout_minor?: string;
  pci_card_token_ref?: string | null; // Never raw PAN/CVV!
  raw_card_number?: string; // Rejected by PCI boundary guard!
  inserted_at: string;
  acknowledged?: boolean;
}

export interface ChannexApiCallRecord {
  endpoint:
    | "POST /api/v1/availability"
    | "POST /api/v1/restrictions"
    | "GET /api/v1/booking_revisions/feed"
    | "POST /api/v1/booking_revisions/ack";
  propertyId: string;
  payloadRangeCount: number;
  httpStatus: number;
  timestampMs: number;
  payload: unknown;
}

/**
 * Optional Channex-compatible sandbox adapter implementing StayPunch's universal
 * OtaConnectivityAdapter interface. Supports full automated execution of all 8
 * Channex PMS Certification Tests offline without hardcoding live credentials
 * or enabling production transmission (E-14).
 */
export class ChannexSandboxAdapter implements OtaConnectivityAdapter {
  readonly providerId = "channex-sandbox";
  readonly displayName = "Channex Wholesale Aggregator (Optional Sandbox)";
  readonly providerKind = "third_party_aggregator" as const;
  readonly supportedChannels = CHANNEX_SUPPORTED_CHANNELS;

  private readonly governor: ProviderRateLimitGovernor;
  private readonly callLog: ChannexApiCallRecord[] = [];
  private readonly blockedRevisionIds = new Set<string>();
  private readonly revisionStore = new Map<
    string,
    ChannexBookingRevisionRecord
  >();
  private readonly acknowledgedRevisionIds = new Set<string>();
  private readonly uuidMap = new Map<string, string>(); // internal UUID -> external Channex UUID
  private readonly seededRatesByRoute = new Map<
    string,
    RateMappingSeedState[]
  >();
  private readonly extranetAri = new Map<
    string,
    Map<string, ExtranetAriRecord>
  >();
  private faultQueue: Array<{
    httpStatus: number;
    retryAfterSeconds?: number;
  }> = [];

  constructor(governor = new ProviderRateLimitGovernor()) {
    this.governor = governor;
  }

  reset() {
    this.callLog.length = 0;
    this.blockedRevisionIds.clear();
    this.revisionStore.clear();
    this.acknowledgedRevisionIds.clear();
    this.uuidMap.clear();
    this.seededRatesByRoute.clear();
    this.extranetAri.clear();
    this.faultQueue = [];
  }

  registerUuidMapping(internalId: string, channexUuid: string) {
    this.uuidMap.set(internalId, channexUuid);
  }

  resolveExternalUuid(internalId: string): string {
    return this.uuidMap.get(internalId) ?? internalId;
  }

  queueSimulatedHttpFaults(
    faults: Array<{ httpStatus: number; retryAfterSeconds?: number }>,
  ) {
    this.faultQueue.push(...faults);
  }

  seedInitialRates(routeId: string, mappings: RateMappingSeedState[]) {
    this.seededRatesByRoute.set(routeId, mappings);
  }

  assertRouteReadyForActivation(routeId: string, minHorizonDays = 365) {
    return assertPreActivationRatesReady(
      this.seededRatesByRoute.get(routeId) ?? [],
      minHorizonDays,
    );
  }

  stageRevisionForSandbox(revision: ChannexBookingRevisionRecord) {
    if (containsCardData(revision)) {
      if (containsCardData(revision.revision_id))
        throw new HttpError(400, "PCI DSS boundary violation");
      this.blockedRevisionIds.add(revision.revision_id);
      return;
    }
    this.blockedRevisionIds.delete(revision.revision_id);
    this.revisionStore.set(revision.revision_id, structuredClone(revision));
  }

  getApiCallLog(): readonly ChannexApiCallRecord[] {
    return this.callLog;
  }

  isRevisionAcknowledged(revisionId: string): boolean {
    return this.acknowledgedRevisionIds.has(revisionId);
  }

  discoverCapabilities(): ProviderCapabilities {
    return {
      supportsAri: true,
      supportsReservations: true,
      supportsModifications: true,
      supportsCancellations: true,
      supportsWebhooks: true,
      supportsPolling: true,
      supportsContentSync: false,
      supportsMessaging: false,
      supportsPayouts: true,
      maxHorizonDays: 730, // 500d default, expandable to 730d
      specVerified: true,
    };
  }

  async validateCredentials(
    _ctx: AdapterRouteContext,
    credentialFields: Record<string, string>,
  ): Promise<CredentialValidationResult> {
    const required = ["userApiKey", "externalPropertyId"];
    const checkedFields = Object.keys(credentialFields).sort();
    const missingFields = required.filter(
      (k) => !credentialFields[k] || credentialFields[k].trim().length === 0,
    );
    return {
      valid: missingFields.length === 0,
      checkedFields,
      missingFields,
      diagnosticCode:
        missingFields.length === 0
          ? "SANDBOX_CREDENTIALS_VALID"
          : "MISSING_REQUIRED_FIELDS",
    };
  }

  /**
   * Splits and coalesces a full or incremental ARI batch into strictly separated:
   * - 1 batched call to POST /api/v1/availability (Room Type level)
   * - 1 batched call to POST /api/v1/restrictions (Rate Plan level)
   * respecting per-property 10/min availability & 10/min restrictions rate limits.
   */
  async pushAriUpdate(
    ctx: AdapterRouteContext,
    batch: AriPushBatch,
    options?: {
      orgId?: string;
      apiKeyId?: string;
      urgentFlash?: boolean;
      nowMs?: number;
      availabilityOnly?: boolean;
      restrictionsOnly?: boolean;
    },
  ): Promise<
    AdapterDispatchResult & {
      availabilityRanges: CoalescedAvailabilityRange[];
      restrictionRanges: CoalescedRestrictionRange[];
      apiCallsMade: number;
      retryAfterMs?: number;
    }
  > {
    const nowMs = options?.nowMs ?? Date.now();
    const orgId = options?.orgId ?? "org-default";
    const apiKeyId = options?.apiKeyId ?? "org-key-primary";

    if (this.faultQueue.length > 0) {
      const fault = this.faultQueue.shift()!;
      const backoff = computeProviderHttpBackoffMs(
        fault.httpStatus,
        1,
        fault.retryAfterSeconds,
      );
      return {
        accepted: false,
        providerMessageId: null,
        httpStatus: fault.httpStatus,
        latencyMs: 5,
        retryable: backoff.retryable,
        errorCode: `HTTP_${fault.httpStatus}`,
        errorMessage: `Simulated provider HTTP ${fault.httpStatus}`,
        availabilityRanges: [],
        restrictionRanges: [],
        apiCallsMade: 0,
        retryAfterMs: backoff.delayMs,
      };
    }

    const availRows = options?.restrictionsOnly
      ? []
      : batch.instructions.map((i) => ({
          externalRoomId: this.resolveExternalUuid(i.externalRoomId),
          stayDate: i.stayDate,
          availableUnits: i.availableUnits,
        }));

    const restrRows = options?.availabilityOnly
      ? []
      : batch.instructions
          .filter((i) => Boolean(i.externalRateId))
          .map((i) => ({
            externalRateId: this.resolveExternalUuid(i.externalRateId!),
            stayDate: i.stayDate,
            rateMinor: i.rateMinor ?? "0",
            currencyCode: i.currencyCode,
            minStayArrival: i.minLos ?? null,
            minStayThrough: null,
            maxStay: i.maxLos ?? null,
            closedToArrival: i.closedToArrival,
            closedToDeparture: i.closedToDeparture,
            stopSell: i.stopSell,
          }));

    const availabilityRanges = coalesceAvailabilityRanges(availRows);
    const restrictionRanges = coalesceRestrictionRanges(restrRows);
    let apiCallsMade = 0;

    if (availabilityRanges.length > 0) {
      const limit = this.governor.tryAcquire({
        orgId,
        apiKeyId,
        propertyId: ctx.propertyId,
        bucket: "ari_availability",
        routeName: "POST /api/v1/availability",
        urgentFlash:
          options?.urgentFlash ??
          availabilityRanges.some((r) => r.availability === 0),
        nowMs,
      });
      if (!limit.allowed) {
        return {
          accepted: false,
          providerMessageId: null,
          httpStatus: 429,
          latencyMs: 1,
          retryable: true,
          errorCode: "RATE_LIMIT_EXCEEDED",
          errorMessage: limit.reason,
          availabilityRanges,
          restrictionRanges,
          apiCallsMade,
          retryAfterMs: limit.retryAfterMs,
        };
      }
      this.callLog.push({
        endpoint: "POST /api/v1/availability",
        propertyId: ctx.propertyId,
        payloadRangeCount: availabilityRanges.length,
        httpStatus: 200,
        timestampMs: nowMs,
        payload: { values: availabilityRanges },
      });
      apiCallsMade += 1;
    }

    if (restrictionRanges.length > 0) {
      const limit = this.governor.tryAcquire({
        orgId,
        apiKeyId,
        propertyId: ctx.propertyId,
        bucket: "ari_restrictions",
        routeName: "POST /api/v1/restrictions",
        urgentFlash:
          options?.urgentFlash ??
          restrictionRanges.some((r) => r.stop_sell === true),
        nowMs,
      });
      if (!limit.allowed) {
        return {
          accepted: false,
          providerMessageId: null,
          httpStatus: 429,
          latencyMs: 1,
          retryable: true,
          errorCode: "RATE_LIMIT_EXCEEDED",
          errorMessage: limit.reason,
          availabilityRanges,
          restrictionRanges,
          apiCallsMade,
          retryAfterMs: limit.retryAfterMs,
        };
      }
      this.callLog.push({
        endpoint: "POST /api/v1/restrictions",
        propertyId: ctx.propertyId,
        payloadRangeCount: restrictionRanges.length,
        httpStatus: 200,
        timestampMs: nowMs,
        payload: { values: restrictionRanges },
      });
      apiCallsMade += 1;
    }

    // Persist extranet state snapshot for reconciliation tests.
    const routeMap = this.extranetAri.get(ctx.routeId) ?? new Map();
    for (const i of batch.instructions) {
      const k = `${i.stayDate}::${i.externalRoomId}::${i.externalRateId ?? ""}`;
      routeMap.set(k, {
        stayDate: i.stayDate,
        externalRoomId: i.externalRoomId,
        externalRateId: i.externalRateId,
        availableUnits: i.availableUnits,
        rateMinor: i.rateMinor,
        stopSell: Boolean(i.stopSell),
      });
    }
    this.extranetAri.set(ctx.routeId, routeMap);

    return {
      accepted: true,
      providerMessageId: `chx_sbx_${batch.idempotencyKey}`,
      httpStatus: 200,
      latencyMs: 6,
      retryable: false,
      availabilityRanges,
      restrictionRanges,
      apiCallsMade,
    };
  }

  async pushContentUpdate(): Promise<AdapterDispatchResult> {
    return {
      accepted: false,
      providerMessageId: null,
      httpStatus: 501,
      latencyMs: 0,
      retryable: false,
      errorCode: "UNSUPPORTED_CAPABILITY",
      errorMessage:
        "Channex sandbox adapter handles ARI & reservations; content sync is not enabled.",
    };
  }

  private mapRevisionToCanonical(
    ctx: AdapterRouteContext,
    rev: ChannexBookingRevisionRecord,
  ): CanonicalInboundReservationEvent & {
    collectedTaxesMinor: string;
    pciCardTokenRef: string | null;
  } {
    // Enforce strict PCI DSS boundary: reject any payload carrying raw PAN/CVV!
    if (containsCardData(rev)) {
      throw new HttpError(
        400,
        "PCI DSS boundary violation: raw payment card PAN/CVV payloads are strictly prohibited on StayPunch servers; no card access is enabled.",
      );
    }

    const gross = BigInt(rev.gross_amount_minor);
    const comm = BigInt(rev.commission_minor);
    const collectedTaxes = BigInt(rev.collected_taxes_minor ?? "0");
    const net =
      rev.net_payout_minor !== undefined
        ? BigInt(rev.net_payout_minor)
        : gross - comm - collectedTaxes;

    const eventType =
      rev.status === "cancelled"
        ? "reservation_cancel"
        : rev.status === "modified"
          ? "reservation_modify"
          : "reservation_create";

    return {
      externalEventId: rev.revision_id,
      externalReservationId: rev.booking_id,
      externalRevisionSeq: rev.revision_seq,
      eventType,
      channelId: rev.channel_id || ctx.channelId,
      externalRoomId: rev.room_type_id,
      externalRateId: rev.rate_plan_id,
      checkInDate: rev.arrival_date,
      checkOutDate: rev.departure_date,
      adults: rev.adults,
      childrenAges: rev.children_ages,
      guest: {
        firstName: rev.guest.first_name,
        lastName: rev.guest.last_name,
        email: rev.guest.email,
        phone: rev.guest.phone,
      },
      currencyCode: rev.currency,
      grossAmountMinor: gross.toString(),
      commissionMinor: comm.toString(),
      netPayoutMinor: net.toString(),
      collectedTaxesMinor: collectedTaxes.toString(),
      pciCardTokenRef: null,
      notes:
        collectedTaxes > BigInt(0)
          ? `OTA-withheld collected_taxes=${collectedTaxes.toString()} minor units (excluded from property GST remittance)`
          : undefined,
      occurredAtIso: rev.inserted_at,
    };
  }

  /**
   * 15–20 minute fallback poller calling GET /api/v1/booking_revisions/feed?order[inserted_at]=asc
   * returning up to 10 un-acknowledged revisions per page in ascending inserted_at order.
   */
  async pollReservations(
    ctx: AdapterRouteContext,
    cursor: string | null,
  ): Promise<PollReservationsResult> {
    const nowMs = Date.now();
    const unacked = Array.from(this.revisionStore.values())
      .filter((r) => !this.acknowledgedRevisionIds.has(r.revision_id))
      .sort((a, b) => a.inserted_at.localeCompare(b.inserted_at));

    const startIdx = cursor
      ? Math.max(0, unacked.findIndex((r) => r.revision_id === cursor) + 1)
      : 0;
    const page = unacked.slice(startIdx, startIdx + 10);

    this.callLog.push({
      endpoint: "GET /api/v1/booking_revisions/feed",
      propertyId: ctx.propertyId,
      payloadRangeCount: page.length,
      httpStatus: 200,
      timestampMs: nowMs,
      payload: { order: { inserted_at: "asc" }, cursor },
    });

    return {
      events: page.map((r) => this.mapRevisionToCanonical(ctx, r)),
      nextCursor: page.length > 0 ? page[page.length - 1].revision_id : cursor,
      latencyMs: 4,
      httpStatus: 200,
    };
  }

  verifyWebhookSignature(
    rawBody: string,
    signatureHeader: string | null,
    signingSecret: string,
  ): boolean {
    if (!signatureHeader || !signingSecret) return false;
    const expected = createHmac("sha256", signingSecret)
      .update(rawBody, "utf8")
      .digest("hex");
    const provided = signatureHeader.replace(/^sha256=/i, "").trim();
    if (provided.length !== expected.length) return false;
    return timingSafeEqual(
      Buffer.from(provided, "utf8"),
      Buffer.from(expected, "utf8"),
    );
  }

  /**
   * Treats inbound webhook strictly as a wake-up ping: resolves the authoritative
   * revision record by revision_id from the staged revision store (or direct revision body)
   * and maps it idempotently to StayPunch's canonical event.
   */
  parseInboundWebhook(
    ctx: AdapterRouteContext,
    rawPayload: unknown,
  ): CanonicalInboundReservationEvent & {
    collectedTaxesMinor: string;
    pciCardTokenRef: string | null;
  } {
    const obj = rawPayload as Partial<
      ChannexWebhookWakeupPing & ChannexBookingRevisionRecord
    >;
    if (!obj || typeof obj !== "object" || !obj.revision_id) {
      throw new HttpError(
        400,
        "Invalid Channex webhook payload: missing revision_id",
      );
    }
    if (
      containsCardData(rawPayload) ||
      this.blockedRevisionIds.has(obj.revision_id)
    )
      throw new HttpError(400, "PCI DSS boundary violation");
    const fetched =
      this.revisionStore.get(obj.revision_id) ??
      (obj.arrival_date ? (obj as ChannexBookingRevisionRecord) : null);
    if (!fetched) {
      throw new HttpError(
        404,
        `Revision '${obj.revision_id}' not found when fetching wake-up ping`,
      );
    }
    return this.mapRevisionToCanonical(ctx, fetched);
  }

  /**
   * Explicit ACK call stopping Channex's 30-minute un-ACKed webhook retry loop.
   */
  async acknowledgeReservation(
    ctx: AdapterRouteContext,
    revisionOrExternalId: string,
    canonicalConfirmationCode: string,
  ): Promise<AdapterDispatchResult> {
    this.acknowledgedRevisionIds.add(revisionOrExternalId);
    this.callLog.push({
      endpoint: "POST /api/v1/booking_revisions/ack",
      propertyId: ctx.propertyId,
      payloadRangeCount: 1,
      httpStatus: 200,
      timestampMs: Date.now(),
      payload: {
        revision_id: revisionOrExternalId,
        pms_confirmation_code: canonicalConfirmationCode,
      },
    });
    return {
      accepted: true,
      providerMessageId: `chx_ack_${revisionOrExternalId}`,
      httpStatus: 200,
      latencyMs: 3,
      retryable: false,
    };
  }

  async fetchExtranetSnapshot(
    ctx: AdapterRouteContext,
    horizonStart: string,
    horizonEnd: string,
  ): Promise<ExtranetSnapshotResult> {
    const records = Array.from(
      (this.extranetAri.get(ctx.routeId) ?? new Map()).values(),
    ).filter((r) => r.stayDate >= horizonStart && r.stayDate <= horizonEnd);
    return {
      records,
      reservationIds: Array.from(this.revisionStore.values()).map(
        (r) => r.booking_id,
      ),
      latencyMs: 4,
      httpStatus: 200,
    };
  }
}
