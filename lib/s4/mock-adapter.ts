import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import type { ProviderCapabilities } from "./connectivity-foundation";
import type {
  AdapterDispatchResult,
  AdapterRouteContext,
  AriPushBatch,
  CanonicalInboundReservationEvent,
  ContentSyncPayload,
  CredentialValidationResult,
  ExtranetAriRecord,
  ExtranetSnapshotResult,
  OtaConnectivityAdapter,
  PollReservationsResult,
} from "./adapter-interface";

export interface MockFaultProfile {
  failAriMode?: "none" | "transient_503" | "permanent_422";
  failAckMode?: "none" | "transient_503";
  simulatedLatencyMs?: number;
  extranetDriftOverride?: ExtranetAriRecord[];
}

const ALL_MOCK_CHANNELS = [
  "booking-com",
  "agoda",
  "expedia",
  "airbnb",
  "makemytrip",
  "goibibo",
  "gds-amadeus",
  "b2b-wholesaler",
  "travelpunch360",
] as const;

const inboundWebhookSchema = z.object({
  externalEventId: z.string().trim().min(1).max(160),
  externalReservationId: z.string().trim().min(1).max(140),
  externalRevisionSeq: z.coerce.number().int().min(1).default(1),
  eventType: z.enum([
    "reservation_create",
    "reservation_modify",
    "reservation_cancel",
  ]),
  channelId: z
    .string()
    .regex(/^[a-z0-9-]{2,48}$/)
    .optional(),
  externalRoomId: z.string().trim().min(1).max(120),
  externalRateId: z.string().trim().max(120).optional(),
  checkInDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  checkOutDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  adults: z.coerce.number().int().min(1).max(50).default(2),
  childrenAges: z.array(z.coerce.number().int().min(0).max(17)).default([]),
  guest: z.object({
    firstName: z.string().trim().min(1).max(80),
    lastName: z.string().trim().min(1).max(80).default("Guest"),
    email: z.string().trim().email().or(z.literal("")).default(""),
    phone: z.string().trim().max(40).default(""),
  }),
  currencyCode: z.string().regex(/^[A-Z]{3}$/),
  grossAmountMinor: z.union([z.string(), z.number()]).transform(String),
  commissionMinor: z
    .union([z.string(), z.number()])
    .default("0")
    .transform(String),
  netPayoutMinor: z
    .union([z.string(), z.number()])
    .optional()
    .transform((v) => (v === undefined ? undefined : String(v))),
  notes: z.string().max(1000).optional(),
  occurredAtIso: z.string().datetime().optional(),
});

export function signMockWebhookPayload(
  rawBody: string,
  signingSecret: string,
): string {
  return createHmac("sha256", signingSecret)
    .update(rawBody, "utf8")
    .digest("hex");
}

/**
 * Deterministic credential-free mock OTA connectivity adapter (E-03.11).
 * Tracks pushed ARI state, queued polling events, and idempotency keys in memory
 * so full sync, retry, DLQ, migration, and extranet reconciliation flows can be
 * thoroughly tested without external API credentials or live OTA transmission.
 */
export class MockOtaConnectivityAdapter implements OtaConnectivityAdapter {
  readonly providerId: string;
  readonly displayName: string;
  readonly providerKind: OtaConnectivityAdapter["providerKind"];
  readonly supportedChannels: readonly string[];

  private readonly pushedAriByKey = new Map<string, AdapterDispatchResult>();
  private readonly extranetAriByRoute = new Map<
    string,
    Map<string, ExtranetAriRecord>
  >();
  private readonly extranetReservationsByRoute = new Map<string, Set<string>>();
  private readonly pollingQueueByRoute = new Map<
    string,
    CanonicalInboundReservationEvent[]
  >();
  private readonly faultByRoute = new Map<string, MockFaultProfile>();
  private readonly capabilitiesOverride: Partial<ProviderCapabilities>;

  constructor(options?: {
    providerId?: string;
    displayName?: string;
    providerKind?: OtaConnectivityAdapter["providerKind"];
    supportedChannels?: readonly string[];
    capabilitiesOverride?: Partial<ProviderCapabilities>;
  }) {
    this.providerId = options?.providerId ?? "mock-ota-provider";
    this.displayName =
      options?.displayName ?? "StayPunch Mock OTA Sandbox Provider";
    this.providerKind = options?.providerKind ?? "mock_sandbox";
    this.supportedChannels = options?.supportedChannels ?? ALL_MOCK_CHANNELS;
    this.capabilitiesOverride = options?.capabilitiesOverride ?? {};
  }

  setFaultProfile(routeId: string, profile: MockFaultProfile) {
    this.faultByRoute.set(routeId, profile);
  }

  enqueuePollEvents(
    routeId: string,
    events: CanonicalInboundReservationEvent[],
  ) {
    const existing = this.pollingQueueByRoute.get(routeId) ?? [];
    this.pollingQueueByRoute.set(routeId, [...existing, ...events]);
  }

  registerExtranetReservation(routeId: string, externalReservationId: string) {
    const set = this.extranetReservationsByRoute.get(routeId) ?? new Set();
    set.add(externalReservationId);
    this.extranetReservationsByRoute.set(routeId, set);
  }

  reset() {
    this.pushedAriByKey.clear();
    this.extranetAriByRoute.clear();
    this.extranetReservationsByRoute.clear();
    this.pollingQueueByRoute.clear();
    this.faultByRoute.clear();
  }

  discoverCapabilities(): ProviderCapabilities {
    return {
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
      specVerified: true,
      ...this.capabilitiesOverride,
    };
  }

  async validateCredentials(
    _ctx: AdapterRouteContext,
    credentialFields: Record<string, string>,
  ): Promise<CredentialValidationResult> {
    const checkedFields = Object.keys(credentialFields).sort();
    const required = ["hotelCode"];
    const missingFields = required.filter(
      (k) => !credentialFields[k] || credentialFields[k].trim().length === 0,
    );
    return {
      valid: missingFields.length === 0,
      checkedFields,
      missingFields,
      diagnosticCode:
        missingFields.length === 0 ? "MOCK_CREDENTIALS_OK" : "MISSING_FIELDS",
    };
  }

  async pushAriUpdate(
    ctx: AdapterRouteContext,
    batch: AriPushBatch,
  ): Promise<AdapterDispatchResult> {
    const fault = this.faultByRoute.get(ctx.routeId);
    const latencyMs = fault?.simulatedLatencyMs ?? 12;

    if (fault?.failAriMode === "transient_503") {
      return {
        accepted: false,
        providerMessageId: null,
        httpStatus: 503,
        latencyMs,
        retryable: true,
        errorCode: "MOCK_TRANSIENT_OUTAGE",
        errorMessage: "Simulated temporary OTA endpoint outage (503)",
      };
    }
    if (fault?.failAriMode === "permanent_422") {
      return {
        accepted: false,
        providerMessageId: null,
        httpStatus: 422,
        latencyMs,
        retryable: false,
        errorCode: "MOCK_INVALID_MAPPING",
        errorMessage: "Simulated unmapped room/rate rejection (422)",
      };
    }

    const dedupeKey = `${ctx.routeId}:${batch.idempotencyKey}`;
    const existing = this.pushedAriByKey.get(dedupeKey);
    if (existing) return existing;

    const store =
      this.extranetAriByRoute.get(ctx.routeId) ??
      new Map<string, ExtranetAriRecord>();
    for (const item of batch.instructions) {
      const slotKey = `${item.stayDate}:${item.externalRoomId}:${item.externalRateId ?? "*"}`;
      store.set(slotKey, {
        stayDate: item.stayDate,
        externalRoomId: item.externalRoomId,
        externalRateId: item.externalRateId,
        availableUnits: item.availableUnits,
        rateMinor: item.rateMinor,
        stopSell: Boolean(item.stopSell),
      });
    }
    this.extranetAriByRoute.set(ctx.routeId, store);

    const res: AdapterDispatchResult = {
      accepted: true,
      providerMessageId: `mock-ari-${batch.idempotencyKey.slice(0, 24)}`,
      httpStatus: 200,
      latencyMs,
      retryable: false,
    };
    this.pushedAriByKey.set(dedupeKey, res);
    return res;
  }

  async pushContentUpdate(
    ctx: AdapterRouteContext,
    payload: ContentSyncPayload,
  ): Promise<AdapterDispatchResult> {
    const caps = this.discoverCapabilities();
    if (!caps.supportsContentSync) {
      return {
        accepted: false,
        providerMessageId: null,
        httpStatus: 501,
        latencyMs: 1,
        retryable: false,
        errorCode: "UNSUPPORTED_CAPABILITY",
        errorMessage: `Provider ${this.providerId} does not support content/photos/amenities sync (E-10)`,
      };
    }
    return {
      accepted: true,
      providerMessageId: `mock-content-${ctx.channelId}-${payload.idempotencyKey.slice(0, 16)}`,
      httpStatus: 200,
      latencyMs: 15,
      retryable: false,
    };
  }

  async pollReservations(
    ctx: AdapterRouteContext,
    cursor: string | null,
  ): Promise<PollReservationsResult> {
    const queue = this.pollingQueueByRoute.get(ctx.routeId) ?? [];
    const offset = cursor ? Math.max(0, Number.parseInt(cursor, 10) || 0) : 0;
    const page = queue.slice(offset, offset + 25);
    const nextCursor =
      offset + page.length < queue.length
        ? String(offset + page.length)
        : String(queue.length);
    return {
      events: page,
      nextCursor,
      latencyMs: 10,
      httpStatus: 200,
    };
  }

  verifyWebhookSignature(
    rawBody: string,
    signatureHeader: string | null,
    signingSecret: string,
  ): boolean {
    if (!signatureHeader || !signingSecret) return false;
    const expectedHex = signMockWebhookPayload(rawBody, signingSecret);
    const actualHex = signatureHeader.replace(/^sha256=/i, "").trim();
    if (expectedHex.length !== actualHex.length) return false;
    return timingSafeEqual(
      Buffer.from(expectedHex, "utf8"),
      Buffer.from(actualHex, "utf8"),
    );
  }

  parseInboundWebhook(
    ctx: AdapterRouteContext,
    rawPayload: unknown,
  ): CanonicalInboundReservationEvent {
    const parsed = inboundWebhookSchema.parse(rawPayload);
    const gross = BigInt(parsed.grossAmountMinor);
    const comm = BigInt(parsed.commissionMinor);
    const net =
      parsed.netPayoutMinor !== undefined
        ? parsed.netPayoutMinor
        : (gross - comm).toString();
    return {
      externalEventId: parsed.externalEventId,
      externalReservationId: parsed.externalReservationId,
      externalRevisionSeq: parsed.externalRevisionSeq,
      eventType: parsed.eventType,
      channelId: parsed.channelId ?? ctx.channelId,
      externalRoomId: parsed.externalRoomId,
      externalRateId: parsed.externalRateId,
      checkInDate: parsed.checkInDate,
      checkOutDate: parsed.checkOutDate,
      adults: parsed.adults,
      childrenAges: parsed.childrenAges,
      guest: parsed.guest,
      currencyCode: parsed.currencyCode,
      grossAmountMinor: parsed.grossAmountMinor,
      commissionMinor: parsed.commissionMinor,
      netPayoutMinor: net,
      notes: parsed.notes,
      occurredAtIso: parsed.occurredAtIso ?? new Date().toISOString(),
    };
  }

  async acknowledgeReservation(
    ctx: AdapterRouteContext,
    externalReservationId: string,
    canonicalConfirmationCode: string,
  ): Promise<AdapterDispatchResult> {
    const fault = this.faultByRoute.get(ctx.routeId);
    if (fault?.failAckMode === "transient_503") {
      return {
        accepted: false,
        providerMessageId: null,
        httpStatus: 503,
        latencyMs: 15,
        retryable: true,
        errorCode: "MOCK_ACK_UNAVAILABLE",
        errorMessage: "Simulated reservation ACK timeout",
      };
    }
    this.registerExtranetReservation(ctx.routeId, externalReservationId);
    return {
      accepted: true,
      providerMessageId: `mock-ack-${externalReservationId}-${canonicalConfirmationCode}`,
      httpStatus: 200,
      latencyMs: 8,
      retryable: false,
    };
  }

  async fetchExtranetSnapshot(
    ctx: AdapterRouteContext,
    horizonStart: string,
    horizonEnd: string,
  ): Promise<ExtranetSnapshotResult> {
    const fault = this.faultByRoute.get(ctx.routeId);
    if (fault?.extranetDriftOverride) {
      return {
        records: fault.extranetDriftOverride.filter(
          (r) => r.stayDate >= horizonStart && r.stayDate <= horizonEnd,
        ),
        reservationIds: Array.from(
          this.extranetReservationsByRoute.get(ctx.routeId) ?? [],
        ),
        latencyMs: 14,
        httpStatus: 200,
      };
    }
    const store = this.extranetAriByRoute.get(ctx.routeId);
    const records = store
      ? Array.from(store.values()).filter(
          (r) => r.stayDate >= horizonStart && r.stayDate <= horizonEnd,
        )
      : [];
    return {
      records,
      reservationIds: Array.from(
        this.extranetReservationsByRoute.get(ctx.routeId) ?? [],
      ),
      latencyMs: 10,
      httpStatus: 200,
    };
  }
}
