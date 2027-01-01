import {
  legJournal,
  pauseStaging,
  reserveStaging,
  retryAfterSeconds,
} from "./staging-coordination";
import { containsCardData } from "../card-boundary";
import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import type {
  AdapterRouteContext,
  AriPushBatch,
  CanonicalInboundReservationEvent,
  OtaConnectivityAdapter,
  ExtranetAriRecord,
} from "./adapter-interface";
import {
  ProviderRateLimitGovernor,
  coalesceAvailabilityRanges,
  coalesceRestrictionRanges,
} from "./ari-coalescer";

const uuid = z.string().uuid();
const date = z.iso.date();
const governor = new ProviderRateLimitGovernor();
export const resort = {
  title: "StayPunch360 Test Resort",
  currency: "INR",
  timezone: "Asia/Kolkata",
  property_type: "resort",
} as const;
const identity = z.object({
  title: z.literal(resort.title),
  currency: z.literal(resort.currency),
  timezone: z.literal(resort.timezone),
  property_type: z.literal(resort.property_type),
});
export const hotelTitle = "StayPunch360 Certification Hotel";
const hotelIdentity = identity.extend({
  title: z.literal(hotelTitle),
  currency: z.literal("USD"),
  property_type: z.literal("hotel"),
});
export const bindingSchema = z.object({
  propertyId: uuid,
  routeId: uuid,
  externalPropertyId: uuid,
  room: uuid,
  hotelRates: z
    .record(uuid, z.object({ room: uuid, units: z.number().int().positive() }))
    .optional(),
  // Supplements to the PMS two-person price, in paise.
  plans: z.record(
    uuid,
    z.tuple([z.number().int().nonnegative(), z.number().int().nonnegative()]),
  ),
});
type Binding = z.infer<typeof bindingSchema>;
export class Failure extends Error {
  constructor(
    readonly status: number,
    readonly retryAfter = 0,
    readonly uncertain = false,
  ) {
    super("Channex staging request failed");
  }
}
function ensure(condition: unknown): asserts condition {
  if (!condition) throw new Failure(422);
}
const money = z
  .string()
  .regex(/^\d+(\.\d{1,2})?$/)
  .transform((v) => {
    const [whole, fraction = ""] = v.split(".");
    return (
      BigInt(whole) * BigInt(100) +
      BigInt(fraction.padEnd(2, "0"))
    ).toString();
  });
const resource = z.object({
  id: uuid,
  attributes: z.record(z.string(), z.unknown()),
});
const page = z.object({
  data: z.array(resource),
  meta: z.object({ total: z.number() }),
});
// Only feed/detail guarantee metadata from the non-PCI revision contract.
// Never relax the common payment, webhook or workspace boundary.
const virtualMeta = z
  .strictObject({
    virtual_card_currency_code: z.string().regex(/^[A-Z]{3}$/),
    virtual_card_current_balance: z.string().regex(/^\d{1,11}$/),
    virtual_card_decimal_places: z.string().regex(/^[0-4]$/),
    virtual_card_effective_date: date,
    virtual_card_expiration_date: date,
  })
  .partial();
const maskedCard = z.strictObject({
  card_number: z.string().regex(/^\d{6}\*{6}\d{4}$/),
  card_type: z.enum([
    "unknown",
    "AX",
    "BC",
    "BL",
    "CU",
    "DN",
    "DS",
    "EL",
    "JC",
    "MA",
    "MC",
    "MI",
    "VI",
  ]),
  cardholder_name: z
    .string()
    .max(128)
    .regex(/^[\p{L}\p{M} .’'-]+$/u)
    .refine((v) => !containsCardData(v)),
  cvv: z.literal("***").nullish(),
  expiration_date: z.string().regex(/^(0[1-9]|1[0-2])\/\d{4}$/),
  token: z.null().optional(),
});
const placeholder = z.strictObject({
  token: z.null(),
  card_number: z.literal("***"),
  card_type: z.literal("***"),
  cardholder_name: z.literal("***"),
  cvv: z.null(),
  expiration_date: z.literal("***"),
});
const ordinaryFields = {
  is_virtual: z.literal(false).optional(),
  meta: z.strictObject({}).nullish(),
};
const virtualFields = {
  is_virtual: z.literal(true),
  meta: virtualMeta.nullish(),
};
const maskedGuarantee = z.union([
  maskedCard.extend(ordinaryFields),
  maskedCard.extend(virtualFields),
  placeholder.extend({ ...ordinaryFields, is_virtual: z.literal(false) }),
  placeholder.extend(virtualFields),
]);
// A token or misplaced card field outside the discarded guarantee is never a reservation input.
function unexpectedRevisionFields(value: unknown, depth = 0): boolean {
  if (depth > 64) return true;
  if (!value || typeof value !== "object") return false;
  return Object.entries(value).some(([key, item]) => {
    const field = key.toLowerCase().replace(/[^a-z0-9]/g, "");
    return (
      (item != null &&
        /^(?:.*token|guarantee|(?:virtual|credit|debit)?card.*|vcc.*)$/.test(
          field,
        )) ||
      unexpectedRevisionFields(item, depth + 1)
    );
  });
}
function discardMaskedGuarantees(value: unknown) {
  if (!value || typeof value !== "object" || !("data" in value)) return;
  for (const row of Array.isArray(value.data) ? value.data : [value.data]) {
    if (row?.type !== "booking_revision" || row.attributes?.guarantee == null)
      continue;
    if (!maskedGuarantee.safeParse(row.attributes.guarantee).success)
      throw new Failure(422);
    delete row.attributes.guarantee;
  }
}
export class StagingClient {
  #key: () => string;
  constructor(
    key: () => string,
    readonly coordinated = false,
  ) {
    this.#key = key;
  }
  async request(path: string, body?: unknown, property = "setup") {
    // No PCI proxy, card retrieval, virtual card or arbitrary subresource.
    const endpoint = path.split("?")[0];
    if (
      !/^(?:properties(?:\/[0-9a-f-]{36})?|room_types|rate_plans|availability|restrictions|applications(?:\/(?:installed|install))?|booking_revisions\/(?:feed|[0-9a-f-]{36}(?:\/ack)?))$/i.test(
        endpoint,
      ) ||
      /card|guarantee|pci|vcc|%/i.test(path)
    )
      throw new Failure(403);
    if (body && containsCardData(body)) throw new Failure(422);
    const bucket = path.startsWith("booking_revisions")
      ? "booking_or_msg"
      : body && path === "availability"
        ? "ari_availability"
        : body && path === "restrictions"
          ? "ari_restrictions"
          : "standard_rest";
    if (
      !governor.tryAcquire({
        orgId: "staging",
        apiKeyId: "staging",
        propertyId: property,
        bucket,
        routeName: path.split(/[/?]/)[0],
      }).allowed
    )
      throw new Failure(429);
    if (this.coordinated) {
      const wait = await reserveStaging(bucket, property);
      if (wait) throw new Failure(429, wait);
    }
    const key = this.#key();
    if (!key?.trim()) throw new Failure(401);
    try {
      const r = await fetch("https://staging.channex.io/api/v1/" + path, {
        method: body ? "POST" : "GET",
        redirect: "error",
        cache: "no-store",
        signal: AbortSignal.timeout(12000),
        headers: { "user-api-key": key, "Content-Type": "application/json" },
        body: body ? JSON.stringify(body) : undefined,
      });
      if (!r.ok) {
        const seconds =
          retryAfterSeconds(r.headers.get("retry-after")) ||
          (r.status === 429 ? 30 : 0);
        if (seconds && this.coordinated) await pauseStaging(seconds);
        throw new Failure(r.status, seconds);
      }
      const result: unknown = await r.json();
      if (
        !body &&
        endpoint.startsWith("booking_revisions/") &&
        !endpoint.endsWith("/ack")
      ) {
        discardMaskedGuarantees(result);
        if (unexpectedRevisionFields(result)) throw new Failure(422);
      }
      if (endpoint.startsWith("booking") && containsCardData(result))
        throw new Failure(422);
      return result;
    } catch (e) {
      throw e instanceof Failure ? e : new Failure(503, 0, !!body);
    }
  }
  async verify(id: string, hotel = false) {
    const { data } = z
      .object({ data: resource })
      .parse(await this.request("properties/" + uuid.parse(id)));
    ensure(data.id === id);
    (hotel ? hotelIdentity : identity).parse(data.attributes);
  }
  async provision(
    meals: ("room_only" | "breakfast" | "half_board" | "full_board")[] = [
      "room_only",
      "breakfast",
    ],
  ) {
    ensure(meals.length && new Set(meals).size === meals.length);
    const list = page.parse(
      await this.request("properties?pagination[limit]=100"),
    );
    ensure(
      list.meta.total === list.data.length &&
        !list.data.some((p) => p.attributes.title === resort.title),
    );
    const create = async (path: string, input: unknown) =>
      z.object({ data: resource }).parse(await this.request(path, input)).data
        .id;
    const property_id = await create("properties", { property: resort });
    await this.verify(property_id);
    const room_type_id = await create("room_types", {
      room_type: {
        property_id,
        title: "Cottages",
        count_of_rooms: 4,
        occ_adults: 4,
        occ_children: 0,
        occ_infants: 0,
        default_occupancy: 2,
      },
    });
    const plans: Binding["plans"] = {};
    for (const meal_type of meals) {
      const id = await create("rate_plans", {
        rate_plan: {
          property_id,
          room_type_id,
          title: "Cottage " + meal_type,
          currency: "INR",
          meal_type,
          sell_mode: "per_person",
          rate_mode: "manual",
          options: [2, 3, 4].map((occupancy) => ({
            occupancy,
            is_primary: occupancy === 2,
            rate:
              400000 +
              (occupancy - 2) * 50000 +
              (meal_type === "room_only" ? 0 : 60000),
          })),
        },
      });
      plans[id] = [50000, 100000];
    }
    return { externalPropertyId: property_id, room: room_type_id, plans };
  }
}

const revision = z.object({
  type: z.literal("booking_revision"),
  id: uuid,
  attributes: z.object({
    property_id: uuid,
    booking_id: uuid,
    status: z.enum(["new", "modified", "cancelled"]),
    currency: z.literal("INR"),
    amount: money,
    inserted_at: z
      .string()
      .regex(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?Z?$/),
    rooms: z.tuple([
      z.object({
        room_type_id: uuid,
        rate_plan_id: uuid,
        checkin_date: date,
        checkout_date: date,
        occupancy: z.object({
          adults: z.number().int().min(2).max(4),
          children: z.literal(0),
          infants: z.literal(0),
        }),
      }),
    ]),
    customer: z.object({
      name: z.string(),
      surname: z.string(),
      mail: z.string(),
      phone: z.string(),
    }),
  }),
});
// Staging omits warnings on clean receipts. Never accept ambiguous or
// partially rejected batches, even if a sibling task was queued.
const noErrors = z.object({
  errors: z.array(z.unknown()).max(0).optional(),
  warnings: z.array(z.unknown()).max(0).optional(),
  error: z.never().optional(),
  warning: z.never().optional(),
});
export const stagingReceipt = noErrors.extend({
  data: z
    .array(
      noErrors.extend({
        type: z.literal("task"),
        id: uuid,
        attributes: noErrors.optional(),
      }),
    )
    .min(1),
  meta: noErrors.optional(),
});
const trusted = new WeakSet<object>();
export class ChannexStagingAdapter implements OtaConnectivityAdapter {
  readonly providerId = "channex-staging";
  readonly providerKind = "third_party_aggregator" as const;
  readonly displayName = "Channex staging only";
  readonly supportedChannels = ["booking-com"];
  readonly revisionAcknowledgements = true;
  readonly supportsCalendarEdits = true;
  private readonly binding: Binding;
  constructor(
    private readonly client: StagingClient,
    binding: Binding,
  ) {
    this.binding = bindingSchema.parse(binding);
  }
  discoverCapabilities() {
    return {
      supportsAri: true,
      supportsReservations: !this.binding.hotelRates,
      supportsModifications: !this.binding.hotelRates,
      supportsCancellations: !this.binding.hotelRates,
      supportsWebhooks: Boolean(
        !this.binding.hotelRates &&
        process.env.CHANNEX_STAGING_WEBHOOK_SECRET &&
        process.env.CHANNEX_STAGING_ACTOR_ID,
      ),
      supportsPolling: !this.binding.hotelRates,
      supportsContentSync: false,
      supportsMessaging: false,
      supportsPayouts: false,
      maxHorizonDays: 730,
      specVerified: false,
    };
  }
  private scope(c: AdapterRouteContext) {
    const b = this.binding;
    ensure(
      c.environmentMode === "sandbox" &&
        c.connectivityProviderId === this.providerId &&
        c.propertyId === b.propertyId &&
        c.routeId === b.routeId &&
        c.externalPropertyId === b.externalPropertyId &&
        c.currencyCode === (b.hotelRates ? "USD" : "INR") &&
        c.timezone === resort.timezone &&
        this.supportedChannels.includes(c.channelId),
    );
    return b;
  }
  async validateCredentials(c: AdapterRouteContext) {
    let valid = false;
    try {
      await this.client.verify(
        this.scope(c).externalPropertyId,
        !!this.binding.hotelRates,
      );
      valid = true;
    } catch {}
    return {
      valid,
      checkedFields: ["stagingProperty"],
      missingFields: [],
      diagnosticCode: valid ? "OK" : "STAGING_CHECK_FAILED",
    };
  }
  private async dispatch(send: () => Promise<string>) {
    const start = Date.now();
    try {
      const providerMessageId = await send();
      return {
        providerMessageId,
        accepted: true,
        httpStatus: 200,
        retryable: false,
        latencyMs: Date.now() - start,
      };
    } catch (e) {
      const httpStatus = e instanceof Failure ? e.status : 422;
      return {
        accepted: false,
        providerMessageId: null,
        httpStatus,
        retryable: httpStatus === 429 || httpStatus >= 500,
        retryAfterSeconds: e instanceof Failure ? e.retryAfter : 0,
        errorCode: "STAGING_REJECTED",
        latencyMs: Date.now() - start,
      };
    }
  }
  async pushContentUpdate() {
    return this.dispatch(async () => {
      throw new Failure(403);
    });
  }
  async pushAriUpdate(c: AdapterRouteContext, batch: AriPushBatch) {
    return this.dispatch(async () => {
      const {
        externalPropertyId: property_id,
        room,
        plans,
        hotelRates,
      } = this.scope(c);
      ensure(batch.instructions.length);
      const seen = new Map<string, number>();
      const rows = batch.instructions.map((i) => {
        const externalRateId = uuid.parse(i.externalRateId);
        ensure(
          i.externalRoomId ===
            (hotelRates ? hotelRates[externalRateId]?.room : room) &&
            plans[externalRateId] &&
            i.currencyCode === (hotelRates ? "USD" : "INR") &&
            i.rateMinor &&
            /^\d+$/.test(i.rateMinor) &&
            Number(i.rateMinor) > 0 &&
            Number.isSafeInteger(
              Number(i.rateMinor) + Math.max(...plans[externalRateId]),
            ),
        );
        const day = date.parse(i.stayDate);
        const slot = i.externalRoomId + day;
        ensure(
          day >= batch.horizonStart &&
            day <= batch.horizonEnd &&
            Number.isInteger(i.availableUnits) &&
            i.availableUnits >= 0 &&
            i.availableUnits <=
              (hotelRates ? hotelRates[externalRateId].units : 4) &&
            (!seen.has(slot) || seen.get(slot) === i.availableUnits),
        );
        seen.set(slot, i.availableUnits);
        return {
          ...i,
          externalRateId,
          rateMinor: i.rateMinor,
          minStayArrival: i.minLos,
          maxStay: i.maxLos,
        };
      });
      const availability = coalesceAvailabilityRanges(rows).map((v) => ({
        ...v,
        property_id,
      }));
      const restrictions = coalesceRestrictionRanges(rows).map(
        ({ rate_minor, currency_code, ...r }) => {
          ensure(currency_code === (hotelRates ? "USD" : "INR"));
          return {
            ...r,
            stop_sell: r.stop_sell ?? false,
            closed_to_arrival: r.closed_to_arrival ?? false,
            closed_to_departure: r.closed_to_departure ?? false,
            min_stay_arrival: r.min_stay_arrival ?? 1,
            max_stay: r.max_stay ?? 0,
            property_id,
            ...(hotelRates
              ? { rate: Number(rate_minor) }
              : {
                  rates: [0, ...plans[r.rate_plan_id]].map((offset, n) => ({
                    occupancy: n + 2,
                    rate: Number(rate_minor) + offset,
                  })),
                }),
          };
        },
      );
      await this.client.verify(property_id, !!hotelRates);
      const ids: string[] = [];
      for (const [path, values] of [
        ["availability", availability],
        ["restrictions", restrictions],
      ] as const) {
        if (
          (batch.scope === "availability" && path !== "availability") ||
          (batch.scope === "restrictions" && path !== "restrictions")
        )
          continue;
        const journal = this.client.coordinated
          ? legJournal(c.routeId, batch.idempotencyKey, path)
          : null;
        const prior = await journal?.last();
        if (prior) {
          ids.push(prior);
          continue;
        }
        await journal?.record("started");
        try {
          const result = stagingReceipt.parse(
            await this.client.request(path, { values }, property_id),
          );
          const receipt = result.data.map((t) => t.id).join(",");
          await journal?.record("accepted", receipt);
          ids.push(receipt);
        } catch (error) {
          if (journal && error instanceof Failure) {
            if (error.uncertain) throw new Failure(409);
            await journal.record("rejected");
          }
          throw error;
        }
      }
      return ids.join(",");
    });
  }
  verifyWebhookSignature = verifyStagingSignature;
  parseInboundWebhook(c: AdapterRouteContext, payload: unknown) {
    this.scope(c);
    // Only feed results can enter the PMS. A webhook is a wake-up signal only.
    ensure(payload instanceof Object && trusted.has(payload));
    return payload as CanonicalInboundReservationEvent;
  }
  async pollReservations(c: AdapterRouteContext) {
    const start = Date.now(),
      b = this.scope(c);
    await this.client.verify(b.externalPropertyId);
    const feed = z
      .object({ data: z.array(revision) })
      .parse(
        await this.client.request(
          "booking_revisions/feed?filter[property_id]=" +
            b.externalPropertyId +
            "&order[inserted_at]=asc",
        ),
      );
    const events = feed.data.map(({ id, attributes: a }) => {
      const r = a.rooms[0];
      ensure(
        a.property_id === b.externalPropertyId &&
          r.room_type_id === b.room &&
          b.plans[r.rate_plan_id],
      );
      const iso = a.inserted_at.replace(/Z$/, "") + "Z";
      const seq =
        Date.parse(iso) * 1000 +
        Number(
          (iso.split(".")[1] ?? "").replace("Z", "").padEnd(6, "0").slice(3),
        );
      ensure(Number.isSafeInteger(seq));
      const evt: CanonicalInboundReservationEvent = {
        externalEventId: id,
        externalReservationId: a.booking_id,
        externalRevisionSeq: seq,
        eventType: (
          {
            new: "reservation_create",
            modified: "reservation_modify",
            cancelled: "reservation_cancel",
          } as const
        )[a.status],
        channelId: c.channelId,
        externalRoomId: r.room_type_id,
        externalRateId: r.rate_plan_id,
        checkInDate: r.checkin_date,
        checkOutDate: r.checkout_date,
        adults: r.occupancy.adults,
        childrenAges: [],
        guest: {
          firstName: a.customer.name,
          lastName: a.customer.surname,
          email: a.customer.mail,
          phone: a.customer.phone,
        },
        currencyCode: a.currency,
        grossAmountMinor: a.amount,
        commissionMinor: "0",
        netPayoutMinor: a.amount,
        occurredAtIso: iso,
      };
      trusted.add(evt);
      return evt;
    });
    return {
      events,
      nextCursor: null,
      latencyMs: Date.now() - start,
      httpStatus: 200,
    };
  }
  async acknowledgeReservation(
    c: AdapterRouteContext,
    booking: string,
    _confirmation: string,
    revisionId?: string,
  ) {
    return this.dispatch(async () => {
      const b = this.scope(c);
      const path = "booking_revisions/" + uuid.parse(revisionId);
      await this.client.verify(b.externalPropertyId);
      const { data } = z
        .object({ data: revision })
        .parse(await this.client.request(path));
      ensure(
        data.id === revisionId &&
          data.attributes.property_id === b.externalPropertyId &&
          data.attributes.booking_id === booking,
      );
      z.object({ meta: z.object({ message: z.literal("Success") }) }).parse(
        await this.client.request(path + "/ack", {}),
      );
      return data.id;
    });
  }
  async fetchExtranetSnapshot(
    c: AdapterRouteContext,
    start: string,
    end: string,
  ) {
    const now = Date.now(),
      b = this.scope(c);
    const query =
      "?filter[property_id]=" +
      b.externalPropertyId +
      "&filter[date][gte]=" +
      date.parse(start) +
      "&filter[date][lte]=" +
      date.parse(end);
    const matrix = <T extends z.ZodType>(cell: T) =>
      z.object({ data: z.record(uuid, z.record(date, cell)) });
    const byRoom = matrix(z.number().int()).parse(
      await this.client.request("availability" + query),
    ).data;
    const restrictions = matrix(
      z.object({ rate: money, stop_sell: z.boolean() }),
    ).parse(
      await this.client.request(
        "restrictions" + query + "&filter[restrictions]=rate,stop_sell",
      ),
    ).data;
    const records: ExtranetAriRecord[] = [];
    for (const externalRateId of Object.keys(b.plans)) {
      const externalRoomId = b.hotelRates?.[externalRateId]?.room ?? b.room;
      const availability = byRoom[externalRoomId];
      for (const [stayDate, v] of Object.entries(
        restrictions[externalRateId] ?? {},
      )) {
        ensure(availability?.[stayDate] !== undefined);
        records.push({
          externalRoomId,
          externalRateId,
          stayDate,
          availableUnits: availability[stayDate],
          rateMinor: v.rate,
          stopSell: v.stop_sell,
        });
      }
    }
    return {
      records,
      reservationIds: [],
      httpStatus: 200,
      latencyMs: Date.now() - now,
    };
  }
}

export function verifyStagingSignature(
  body: string | Buffer,
  header: string | null,
  secret: string,
) {
  // Internal representation: x-hmac-timestamp followed by ":" and x-hmac-signature-256.
  const match = /^(\d{10}):([a-f0-9]{64}(?:,\s*[a-f0-9]{64})?)$/.exec(
    header ?? "",
  );
  if (!match || !secret || Math.abs(Date.now() / 1000 - Number(match[1])) > 300)
    return false;
  const expected = createHmac("sha256", secret)
    .update(match[1] + ".")
    .update(body)
    .digest();
  return match[2]
    .split(",")
    .some((sig) => timingSafeEqual(expected, Buffer.from(sig.trim(), "hex")));
}
