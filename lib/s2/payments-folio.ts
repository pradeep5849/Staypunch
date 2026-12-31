import { containsCardData } from "../card-boundary";
import {
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import type { PoolClient } from "pg";
import { z } from "zod";
import { audit } from "../db";
import { currencyMinorUnits, isValidIso4217Currency } from "../global/currency";
import { assertIsoDate, computeBusinessDate } from "../global/time";
import { type Actor, HttpError } from "../security";
import { confirmHeldReservation } from "./reservation-service";

export const PAYMENT_PROVIDERS = [
  "disabled",
  "simulator",
  "manual_property",
] as const;
export type PaymentProviderName = (typeof PAYMENT_PROVIDERS)[number];

export const PAYMENT_METHOD_TYPES = [
  "card",
  "upi",
  "netbanking",
  "bank_transfer",
  "cash",
  "pay_at_property",
] as const;

export const FOLIO_ENTRY_TYPES = [
  "room_charge",
  "fb_charge",
  "activity_charge",
  "tax",
  "package",
  "extra_fee",
  "early_checkin",
  "late_checkout",
  "discount",
  "payment",
  "refund",
  "adjustment",
  "reversal",
] as const;

export const PAYMENT_EVENT_TYPES = [
  "payment.authorized",
  "payment.captured",
  "payment.failed",
  "payment.timed_out",
  "payment.uncertain",
  "payment.reconciled",
  "refund.succeeded",
  "refund.failed",
] as const;

export type PaymentEventType = (typeof PAYMENT_EVENT_TYPES)[number];

export type PaymentProviderAdapter = {
  readonly name: PaymentProviderName;
  createIntent(input: {
    propertyId: string;
    reservationId: string;
    amountMinor: bigint;
    currencyCode: string;
    paymentMethodType: string;
    idempotencyKey: string;
  }): {
    providerIntentId: string;
    initialStatus: "created" | "pending" | "requires_action";
  };
  createRefund(input: {
    providerIntentId: string;
    amountMinor: bigint;
    currencyCode: string;
    idempotencyKey: string;
  }): {
    providerRefundId: string;
    status: "succeeded" | "pending_reconciliation";
  };
};

export function resolvePaymentAdapter(
  provider: PaymentProviderName,
  env: Record<string, string | undefined> = process.env,
): PaymentProviderAdapter {
  if (provider === "disabled") {
    return {
      name: "disabled",
      createIntent() {
        throw new HttpError(
          503,
          "Live external PSP integration is disabled until separate provider approval (D-012)",
        );
      },
      createRefund() {
        throw new HttpError(
          503,
          "Live external PSP refunds are disabled until separate provider approval (D-012)",
        );
      },
    };
  }
  if (provider === "simulator") {
    if (
      env.NODE_ENV === "production" &&
      env.ALLOW_SIMULATED_PAYMENTS !== "true"
    ) {
      throw new HttpError(
        403,
        "Simulated payment adapter is disabled in production",
      );
    }
    return {
      name: "simulator",
      createIntent(input) {
        return {
          providerIntentId: `sim_pi_${createHash("sha256")
            .update(`${input.propertyId}:${input.idempotencyKey}`)
            .digest("hex")
            .slice(0, 20)}`,
          initialStatus: "requires_action",
        };
      },
      createRefund(input) {
        return {
          providerRefundId: `sim_rf_${createHash("sha256")
            .update(`${input.providerIntentId}:${input.idempotencyKey}`)
            .digest("hex")
            .slice(0, 20)}`,
          status: "succeeded",
        };
      },
    };
  }
  // manual_property: pay-at-property, cash, or offline bank transfer recorded by property staff.
  return {
    name: "manual_property",
    createIntent(input) {
      return {
        providerIntentId: `man_pi_${createHash("sha256")
          .update(`${input.propertyId}:${input.idempotencyKey}`)
          .digest("hex")
          .slice(0, 20)}`,
        initialStatus: "pending",
      };
    },
    createRefund(input) {
      return {
        providerRefundId: `man_rf_${createHash("sha256")
          .update(`${input.providerIntentId}:${input.idempotencyKey}`)
          .digest("hex")
          .slice(0, 20)}`,
        status: "succeeded",
      };
    },
  };
}

export function signWebhookPayload(
  payload: string,
  signingKey: string,
): string {
  return createHmac("sha256", signingKey).update(payload, "utf8").digest("hex");
}

export function verifyWebhookSignature(
  payload: string,
  signatureHex: string,
  signingKey: string,
): boolean {
  if (!signingKey || !signatureHex || !/^[0-9a-f]{64}$/i.test(signatureHex)) {
    return false;
  }
  const expected = signWebhookPayload(payload, signingKey);
  const a = Buffer.from(expected, "hex");
  const b = Buffer.from(signatureHex.toLowerCase(), "hex");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export function computeFolioBalanceSummary(
  items: Array<{
    entryType: string;
    direction: "debit" | "credit";
    amountMinor: bigint;
  }>,
) {
  let totalChargesMinor = BigInt(0);
  let totalTaxesMinor = BigInt(0);
  let totalPaymentsMinor = BigInt(0);
  let totalRefundsMinor = BigInt(0);
  let balanceMinor = BigInt(0);

  for (const item of items) {
    if (item.direction === "debit") {
      balanceMinor += item.amountMinor;
      if (item.entryType === "tax") totalTaxesMinor += item.amountMinor;
      else if (item.entryType === "refund")
        totalRefundsMinor += item.amountMinor;
      else totalChargesMinor += item.amountMinor;
    } else {
      balanceMinor -= item.amountMinor;
      if (item.entryType === "payment") totalPaymentsMinor += item.amountMinor;
    }
  }

  return {
    totalChargesMinor,
    totalTaxesMinor,
    totalPaymentsMinor,
    totalRefundsMinor,
    balanceMinor,
  };
}

export function formatSettlementDisclosure(params: {
  settlementCurrencyCode: string;
  settlementAmountMinor: bigint;
  displayCurrencyCode: string;
  displayAmountMinor: bigint;
  fxRateSnapshot: string;
}) {
  const isCrossCurrency =
    params.settlementCurrencyCode !== params.displayCurrencyCode;
  return {
    settlementCurrencyCode: params.settlementCurrencyCode,
    settlementAmountMinor: params.settlementAmountMinor.toString(),
    displayCurrencyCode: params.displayCurrencyCode,
    displayAmountMinor: params.displayAmountMinor.toString(),
    fxRateSnapshot: params.fxRateSnapshot,
    isCrossCurrency,
    disclosureText: isCrossCurrency
      ? `Display amount is an indicative estimate in ${params.displayCurrencyCode} (FX ${params.fxRateSnapshot}). Authoritative charge and settlement occur in ${params.settlementCurrencyCode}.`
      : `Charged and settled in ${params.settlementCurrencyCode}.`,
  };
}

const optionalIsoDate = z
  .string()
  .trim()
  .nullable()
  .optional()
  .refine((v) => {
    if (!v) return true;
    try {
      assertIsoDate(v);
      return true;
    } catch {
      return false;
    }
  }, "Invalid ISO date (YYYY-MM-DD)");

function rejectCardData(value: unknown) {
  if (containsCardData(value))
    throw new HttpError(400, "Card data is not accepted");
}

export const postLineItemSchema = z.object({
  folioId: z.string().uuid(),
  entryType: z.enum(FOLIO_ENTRY_TYPES),
  direction: z.enum(["debit", "credit"]),
  description: z.string().trim().min(2).max(240),
  amountMinor: z.coerce.bigint().refine((v) => v > BigInt(0), "Must be > 0"),
  stayDate: optionalIsoDate,
  idempotencyKey: z.string().trim().min(4).max(140),
  paymentIntentId: z.string().uuid().nullable().optional(),
  refundId: z.string().uuid().nullable().optional(),
  reversesLineItemId: z.coerce.bigint().nullable().optional(),
  metadata: z
    .strictObject({
      reason: z.string().max(400).optional(),
      reversedEntryType: z.enum(FOLIO_ENTRY_TYPES).optional(),
      providerEventId: z.string().max(160).optional(),
      providerReference: z.string().max(140).optional(),
      splitTargetFolioId: z.string().uuid().optional(),
      splitSourceFolioId: z.string().uuid().optional(),
      source: z.literal("minibar").optional(),
      sku: z.string().optional(),
      quantity: z.number().optional(),
      unitId: z.string().uuid().nullish(),
      resourceId: z.string().uuid().optional(),
      bookingCode: z.string().optional(),
      posOrderId: z.string().uuid().optional(),
      orderNumber: z.string().optional(),
    })
    .default({}),
});

export const createPaymentIntentSchema = z.object({
  reservationId: z.string().uuid(),
  provider: z.enum(PAYMENT_PROVIDERS).default("disabled"),
  paymentMethodType: z.enum(PAYMENT_METHOD_TYPES).default("pay_at_property"),
  intentType: z
    .enum(["deposit", "full_payment", "balance", "incidental"])
    .default("full_payment"),
  amountMinor: z.coerce.bigint().refine((v) => v > BigInt(0), "Must be > 0"),
  displayCurrencyCode: z
    .string()
    .trim()
    .transform((s) => s.toUpperCase())
    .optional(),
  displayAmountMinor: z.coerce.bigint().optional(),
  fxRateSnapshot: z.string().trim().max(32).default("1.000000"),
  idempotencyKey: z.string().trim().min(4).max(140),
  expiresInMinutes: z.coerce.number().int().min(1).max(1440).default(30),
});

export const processPaymentEventSchema = z.object({
  paymentIntentId: z.string().uuid(),
  provider: z.enum(PAYMENT_PROVIDERS),
  providerEventId: z.string().trim().min(4).max(160),
  eventType: z.enum(PAYMENT_EVENT_TYPES),
  amountMinor: z.coerce
    .bigint()
    .refine((v) => v >= BigInt(0))
    .default(BigInt(0)),
  currencyCode: z
    .string()
    .trim()
    .transform((s) => s.toUpperCase()),
  rawPayload: z.string().min(2).max(32000),
  signatureHex: z.string().trim().min(16).max(256),
});

export const reconcilePaymentSchema = z.object({
  paymentIntentId: z.string().uuid(),
  outcome: z.enum(["captured", "failed"]),
  capturedAmountMinor: z.coerce.bigint().optional(),
  providerReference: z.string().trim().min(2).max(140),
  reason: z.string().trim().min(3).max(400),
});

export const refundRequestSchema = z.object({
  paymentIntentId: z.string().uuid(),
  amountMinor: z.coerce.bigint().refine((v) => v > BigInt(0), "Must be > 0"),
  reason: z.string().trim().min(3).max(400),
  idempotencyKey: z.string().trim().min(4).max(140),
});

async function loadPropertyBusinessDate(
  db: PoolClient,
  propertyId: string,
  nowUtc: Date,
) {
  const prop = (
    await db.query(
      `SELECT id,organization_id,timezone,currency_code,currency_minor_units,
              night_audit_cutoff_time,to_char(current_business_date,'YYYY-MM-DD') AS cur_bdate
       FROM properties WHERE id=$1`,
      [propertyId],
    )
  ).rows[0];
  if (!prop) throw new HttpError(404, "Property not found");
  const tz = prop.timezone || "UTC";
  const currencyCode = (prop.currency_code || "USD").toUpperCase();
  const minorUnits =
    prop.currency_minor_units !== null &&
    prop.currency_minor_units !== undefined
      ? Number(prop.currency_minor_units)
      : currencyMinorUnits(currencyCode);
  const businessDate =
    prop.cur_bdate ||
    computeBusinessDate(
      nowUtc,
      tz,
      String(prop.night_audit_cutoff_time ?? "04:00:00"),
    );
  return {
    organizationId: prop.organization_id as string,
    currencyCode,
    minorUnits,
    businessDate,
  };
}

async function enqueueBookingOutbox(
  db: PoolClient,
  input: {
    propertyId: string;
    aggregateType: "reservation" | "payment" | "refund" | "folio";
    aggregateId: string;
    eventType: string;
    payload: Record<string, unknown>;
    idempotencyKey: string;
  },
) {
  await db.query(
    `INSERT INTO booking_outbox_events(
       property_id,aggregate_type,aggregate_id,event_type,payload,idempotency_key
     ) VALUES($1,$2,$3,$4,$5,$6)
     ON CONFLICT(property_id, idempotency_key) DO NOTHING`,
    [
      input.propertyId,
      input.aggregateType,
      input.aggregateId,
      input.eventType,
      JSON.stringify(input.payload),
      input.idempotencyKey,
    ],
  );
}

async function recalculateFolioBalances(
  db: PoolClient,
  propertyId: string,
  folioId: string,
) {
  const rows = (
    await db.query(
      "SELECT entry_type,direction,amount_minor FROM folio_line_items WHERE property_id=$1 AND folio_id=$2",
      [propertyId, folioId],
    )
  ).rows;
  const summary = computeFolioBalanceSummary(
    rows.map((r) => ({
      entryType: String(r.entry_type),
      direction: r.direction as "debit" | "credit",
      amountMinor: BigInt(r.amount_minor),
    })),
  );
  const nextStatus =
    summary.balanceMinor <= BigInt(0) && summary.totalPaymentsMinor > BigInt(0)
      ? "settled"
      : "open";
  const updated = (
    await db.query(
      `UPDATE folios
       SET total_charges_minor=$1,total_taxes_minor=$2,total_payments_minor=$3,
           total_refunds_minor=$4,balance_minor=$5,
           status=CASE WHEN status IN ('closed','void') THEN status ELSE $6 END
       WHERE id=$7 AND property_id=$8 RETURNING *`,
      [
        summary.totalChargesMinor.toString(),
        summary.totalTaxesMinor.toString(),
        summary.totalPaymentsMinor.toString(),
        summary.totalRefundsMinor.toString(),
        summary.balanceMinor.toString(),
        nextStatus,
        folioId,
        propertyId,
      ],
    )
  ).rows[0];
  return updated;
}

export async function openOrGetReservationFolio(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  reservationId: string,
  nowUtc = new Date(),
) {
  const existing = (
    await db.query(
      "SELECT * FROM folios WHERE property_id=$1 AND reservation_id=$2 ORDER BY created_at ASC LIMIT 1",
      [propertyId, reservationId],
    )
  ).rows[0];
  if (existing) {
    const items = (
      await db.query(
        "SELECT * FROM folio_line_items WHERE property_id=$1 AND folio_id=$2 ORDER BY id ASC",
        [propertyId, existing.id],
      )
    ).rows;
    return { folio: existing, items, created: false };
  }

  const res = (
    await db.query(
      "SELECT * FROM reservations WHERE id=$1 AND property_id=$2 FOR UPDATE",
      [reservationId, propertyId],
    )
  ).rows[0];
  if (!res) throw new HttpError(404, "Reservation not found");
  const prop = await loadPropertyBusinessDate(db, propertyId, nowUtc);

  const folioNumber = `FOL-${res.confirmation_code}-${randomBytes(2).toString("hex").toUpperCase()}`;
  const folio = (
    await db.query(
      `INSERT INTO folios(
         organization_id,property_id,reservation_id,group_booking_id,folio_number,
         currency_code,currency_minor_units,settlement_currency_code,created_by
       ) VALUES($1,$2,$3,$4,$5,$6,$7,$6,$8) RETURNING *`,
      [
        prop.organizationId,
        propertyId,
        reservationId,
        res.group_booking_id ?? null,
        folioNumber,
        res.currency_code,
        res.currency_minor_units,
        user.id,
      ],
    )
  ).rows[0];

  const sub = BigInt(res.quoted_subtotal_minor);
  const tax = BigInt(res.quoted_tax_minor);
  const disc = BigInt(res.quoted_discount_minor);

  if (sub > BigInt(0)) {
    await postFolioLineItem(
      db,
      user,
      propertyId,
      {
        folioId: folio.id,
        entryType: "room_charge",
        direction: "debit",
        description: `Room charges for ${res.confirmation_code}`,
        amountMinor: sub,
        idempotencyKey: `folio-init:${folio.id}:room`,
      },
      nowUtc,
    );
  }
  if (tax > BigInt(0)) {
    await postFolioLineItem(
      db,
      user,
      propertyId,
      {
        folioId: folio.id,
        entryType: "tax",
        direction: "debit",
        description: `Taxes for ${res.confirmation_code}`,
        amountMinor: tax,
        idempotencyKey: `folio-init:${folio.id}:tax`,
      },
      nowUtc,
    );
  }
  if (disc > BigInt(0)) {
    await postFolioLineItem(
      db,
      user,
      propertyId,
      {
        folioId: folio.id,
        entryType: "discount",
        direction: "credit",
        description: `Promo discount (${res.promo_code_applied ?? "applied"})`,
        amountMinor: disc,
        idempotencyKey: `folio-init:${folio.id}:discount`,
      },
      nowUtc,
    );
  }

  const finalFolio = await recalculateFolioBalances(db, propertyId, folio.id);
  const items = (
    await db.query(
      "SELECT * FROM folio_line_items WHERE property_id=$1 AND folio_id=$2 ORDER BY id ASC",
      [propertyId, folio.id],
    )
  ).rows;
  await audit(db, user.id, "folio.open", "folio", folio.id);
  return { folio: finalFolio, items, created: true };
}

export async function postFolioLineItem(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  rawInput: unknown,
  nowUtc = new Date(),
) {
  rejectCardData(rawInput);
  const d = postLineItemSchema.parse(rawInput);

  // Strict idempotent replay check: return existing immutable posting without double-posting.
  const existing = (
    await db.query(
      "SELECT * FROM folio_line_items WHERE property_id=$1 AND idempotency_key=$2",
      [propertyId, d.idempotencyKey],
    )
  ).rows[0];
  if (existing) {
    const folio = (
      await db.query("SELECT * FROM folios WHERE id=$1 AND property_id=$2", [
        existing.folio_id,
        propertyId,
      ])
    ).rows[0];
    return { lineItem: existing, folio, idempotentReplay: true };
  }

  const folio = (
    await db.query(
      "SELECT * FROM folios WHERE id=$1 AND property_id=$2 FOR UPDATE",
      [d.folioId, propertyId],
    )
  ).rows[0];
  if (!folio) throw new HttpError(404, "Folio not found");
  if (folio.status === "closed" || folio.status === "void") {
    throw new HttpError(409, `Cannot post to ${folio.status} folio`);
  }

  const prop = await loadPropertyBusinessDate(db, propertyId, nowUtc);
  const lineItem = (
    await db.query(
      `INSERT INTO folio_line_items(
         property_id,folio_id,entry_type,direction,description,amount_minor,
         currency_code,business_date,stay_date,idempotency_key,
         reverses_line_item_id,payment_intent_id,refund_id,metadata,created_by
       ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
       RETURNING *`,
      [
        propertyId,
        d.folioId,
        d.entryType,
        d.direction,
        d.description,
        d.amountMinor.toString(),
        folio.currency_code,
        prop.businessDate,
        d.stayDate ?? null,
        d.idempotencyKey,
        d.reversesLineItemId !== undefined && d.reversesLineItemId !== null
          ? d.reversesLineItemId.toString()
          : null,
        d.paymentIntentId ?? null,
        d.refundId ?? null,
        JSON.stringify(d.metadata),
        user.id,
      ],
    )
  ).rows[0];

  const updatedFolio = await recalculateFolioBalances(
    db,
    propertyId,
    d.folioId,
  );
  return { lineItem, folio: updatedFolio, idempotentReplay: false };
}

export async function reverseFolioLineItem(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  lineItemId: bigint,
  reason: string,
  idempotencyKey: string,
  nowUtc = new Date(),
) {
  const orig = (
    await db.query(
      "SELECT * FROM folio_line_items WHERE id=$1 AND property_id=$2",
      [lineItemId.toString(), propertyId],
    )
  ).rows[0];
  if (!orig) throw new HttpError(404, "Folio line item not found");
  const oppositeDirection = orig.direction === "debit" ? "credit" : "debit";
  return postFolioLineItem(
    db,
    user,
    propertyId,
    {
      folioId: orig.folio_id,
      entryType: "reversal",
      direction: oppositeDirection,
      description: `Reversal of #${orig.id}: ${reason}`,
      amountMinor: BigInt(orig.amount_minor),
      idempotencyKey,
      reversesLineItemId: BigInt(orig.id),
      metadata: { reason, reversedEntryType: orig.entry_type },
    },
    nowUtc,
  );
}

export async function createPaymentIntent(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  rawInput: unknown,
  nowUtc = new Date(),
) {
  rejectCardData(rawInput);
  const d = createPaymentIntentSchema.parse(rawInput);

  const existing = (
    await db.query(
      "SELECT * FROM payment_intents WHERE property_id=$1 AND idempotency_key=$2",
      [propertyId, d.idempotencyKey],
    )
  ).rows[0];
  if (existing) {
    return {
      intent: existing,
      disclosure: formatSettlementDisclosure({
        settlementCurrencyCode: existing.currency_code,
        settlementAmountMinor: BigInt(existing.amount_minor),
        displayCurrencyCode: existing.display_currency_code,
        displayAmountMinor: BigInt(existing.display_amount_minor),
        fxRateSnapshot: existing.fx_rate_snapshot,
      }),
      idempotentReplay: true,
    };
  }

  const res = (
    await db.query(
      "SELECT * FROM reservations WHERE id=$1 AND property_id=$2 FOR UPDATE",
      [d.reservationId, propertyId],
    )
  ).rows[0];
  if (!res) throw new HttpError(404, "Reservation not found");
  if (res.status === "cancelled" || res.status === "no_show") {
    throw new HttpError(
      409,
      `Cannot create payment intent for ${res.status} reservation`,
    );
  }

  const { folio } = await openOrGetReservationFolio(
    db,
    user,
    propertyId,
    d.reservationId,
    nowUtc,
  );

  const displayCurrency = (
    d.displayCurrencyCode ?? res.currency_code
  ).toUpperCase();
  if (!isValidIso4217Currency(displayCurrency)) {
    throw new HttpError(400, "Invalid ISO 4217 display currency code");
  }
  const displayAmount = d.displayAmountMinor ?? d.amountMinor;

  const adapter = resolvePaymentAdapter(d.provider);
  const created = adapter.createIntent({
    propertyId,
    reservationId: d.reservationId,
    amountMinor: d.amountMinor,
    currencyCode: res.currency_code,
    paymentMethodType: d.paymentMethodType,
    idempotencyKey: d.idempotencyKey,
  });

  const expiresAt = new Date(nowUtc.getTime() + d.expiresInMinutes * 60_000);
  const intent = (
    await db.query(
      `INSERT INTO payment_intents(
         property_id,reservation_id,folio_id,provider,payment_method_type,
         intent_type,amount_minor,currency_code,currency_minor_units,
         display_currency_code,display_amount_minor,fx_rate_snapshot,
         status,provider_intent_id,idempotency_key,expires_at,created_by
       ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
       RETURNING *`,
      [
        propertyId,
        d.reservationId,
        folio.id,
        d.provider,
        d.paymentMethodType,
        d.intentType,
        d.amountMinor.toString(),
        res.currency_code,
        res.currency_minor_units,
        displayCurrency,
        displayAmount.toString(),
        d.fxRateSnapshot,
        created.initialStatus,
        created.providerIntentId,
        d.idempotencyKey,
        expiresAt,
        user.id,
      ],
    )
  ).rows[0];

  await db.query(
    "UPDATE reservations SET payment_status='pending' WHERE id=$1 AND property_id=$2 AND payment_status='unpaid'",
    [d.reservationId, propertyId],
  );
  await audit(
    db,
    user.id,
    "payment_intent.create",
    "payment_intent",
    intent.id,
  );

  return {
    intent,
    disclosure: formatSettlementDisclosure({
      settlementCurrencyCode: intent.currency_code,
      settlementAmountMinor: BigInt(intent.amount_minor),
      displayCurrencyCode: intent.display_currency_code,
      displayAmountMinor: BigInt(intent.display_amount_minor),
      fxRateSnapshot: intent.fx_rate_snapshot,
    }),
    idempotentReplay: false,
  };
}

export async function processVerifiedPaymentEvent(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  rawInput: unknown,
  webhookSigningKey: string,
  nowUtc = new Date(),
) {
  const d = processPaymentEventSchema.parse(rawInput);

  // Constant-time HMAC verification BEFORE any state change.
  const sigValid = verifyWebhookSignature(
    d.rawPayload,
    d.signatureHex,
    webhookSigningKey,
  );
  if (!sigValid) {
    throw new HttpError(401, "Invalid payment webhook signature");
  }

  rejectCardData({ ...d, signatureHex: undefined });
  rejectCardData(JSON.parse(d.rawPayload));
  const payloadHash = createHash("sha256")
    .update(d.rawPayload, "utf8")
    .digest("hex");
  const intent = (
    await db.query(
      "SELECT * FROM payment_intents WHERE id=$1 AND property_id=$2 FOR UPDATE",
      [d.paymentIntentId, propertyId],
    )
  ).rows[0];
  if (!intent) throw new HttpError(404, "Payment intent not found");
  if (intent.currency_code !== d.currencyCode) {
    throw new HttpError(
      409,
      `Event currency ${d.currencyCode} does not match settlement currency ${intent.currency_code}`,
    );
  }

  // Exact duplicate-callback idempotency via UNIQUE(property_id, provider, provider_event_id).
  const insertedEvent = (
    await db.query(
      `INSERT INTO payment_events(
         property_id,payment_intent_id,provider,provider_event_id,event_type,
         signature_verified,payload_sha256,amount_minor,currency_code,processing_status
       ) VALUES($1,$2,$3,$4,$5,true,$6,$7,$8,$9)
       ON CONFLICT(property_id, provider, provider_event_id) DO NOTHING
       RETURNING *`,
      [
        propertyId,
        d.paymentIntentId,
        d.provider,
        d.providerEventId,
        d.eventType,
        payloadHash,
        d.amountMinor.toString(),
        d.currencyCode,
        d.eventType === "payment.timed_out" ||
        d.eventType === "payment.uncertain"
          ? "pending_reconciliation"
          : "processed",
      ],
    )
  ).rows[0];

  if (!insertedEvent) {
    // Duplicate webhook callback: zero duplicate postings, zero duplicate confirmations!
    const currentRes = (
      await db.query(
        "SELECT * FROM reservations WHERE id=$1 AND property_id=$2",
        [intent.reservation_id, propertyId],
      )
    ).rows[0];
    return {
      duplicateCallback: true,
      intent,
      reservation: currentRes,
    };
  }

  if (d.eventType === "payment.authorized") {
    const updatedIntent = (
      await db.query(
        "UPDATE payment_intents SET status='authorized' WHERE id=$1 RETURNING *",
        [intent.id],
      )
    ).rows[0];
    await db.query(
      "UPDATE reservations SET payment_status='authorized' WHERE id=$1 AND payment_status IN ('unpaid','pending')",
      [intent.reservation_id],
    );
    return {
      duplicateCallback: false,
      intent: updatedIntent,
      event: insertedEvent,
    };
  }

  if (d.eventType === "payment.captured") {
    const captureAmount =
      d.amountMinor > BigInt(0) ? d.amountMinor : BigInt(intent.amount_minor);
    const updatedIntent = (
      await db.query(
        "UPDATE payment_intents SET status='captured',captured_minor=captured_minor+$2 WHERE id=$1 RETURNING *",
        [intent.id, captureAmount.toString()],
      )
    ).rows[0];

    const posting = await postFolioLineItem(
      db,
      user,
      propertyId,
      {
        folioId: intent.folio_id,
        entryType: "payment",
        direction: "credit",
        description: `Verified payment (${intent.provider}/${intent.payment_method_type})`,
        amountMinor: captureAmount,
        idempotencyKey: `pay-event:${d.provider}:${d.providerEventId}`,
        paymentIntentId: intent.id,
        metadata: { providerEventId: d.providerEventId },
      },
      nowUtc,
    );

    const nextPaymentStatus =
      BigInt(posting.folio.balance_minor) <= BigInt(0)
        ? "paid"
        : "partially_paid";
    await db.query(
      "UPDATE reservations SET payment_status=$2 WHERE id=$1 AND property_id=$3",
      [intent.reservation_id, nextPaymentStatus, propertyId],
    );

    // Confirm held reservation & commit canonical S1B inventory atomically on verified payment!
    const resRow = (
      await db.query(
        "SELECT status FROM reservations WHERE id=$1 AND property_id=$2",
        [intent.reservation_id, propertyId],
      )
    ).rows[0];
    let finalRes = resRow;
    if (resRow?.status === "held" || resRow?.status === "tentative") {
      const conf = await confirmHeldReservation(
        db,
        user,
        propertyId,
        intent.reservation_id,
        `Confirmed on verified payment ${d.providerEventId}`,
        nowUtc,
      );
      finalRes = conf.reservation;
    } else {
      finalRes = (
        await db.query("SELECT * FROM reservations WHERE id=$1", [
          intent.reservation_id,
        ])
      ).rows[0];
    }

    await enqueueBookingOutbox(db, {
      propertyId,
      aggregateType: "reservation",
      aggregateId: intent.reservation_id,
      eventType: "reservation.confirmed_and_paid",
      payload: {
        reservationId: intent.reservation_id,
        paymentIntentId: intent.id,
        capturedMinor: captureAmount.toString(),
        currencyCode: intent.currency_code,
        folioBalanceMinor: String(posting.folio.balance_minor),
      },
      idempotencyKey: `outbox:pay-capture:${d.provider}:${d.providerEventId}`,
    });

    await audit(db, user.id, "payment.captured", "payment_intent", intent.id);
    return {
      duplicateCallback: false,
      intent: updatedIntent,
      folio: posting.folio,
      reservation: finalRes,
      event: insertedEvent,
    };
  }

  if (d.eventType === "payment.failed") {
    const updatedIntent = (
      await db.query(
        "UPDATE payment_intents SET status='failed',last_error_code='provider_failed' WHERE id=$1 RETURNING *",
        [intent.id],
      )
    ).rows[0];
    await db.query(
      "UPDATE reservations SET payment_status='failed' WHERE id=$1 AND payment_status IN ('unpaid','pending','authorized')",
      [intent.reservation_id],
    );
    return {
      duplicateCallback: false,
      intent: updatedIntent,
      event: insertedEvent,
    };
  }

  if (
    d.eventType === "payment.timed_out" ||
    d.eventType === "payment.uncertain"
  ) {
    const updatedIntent = (
      await db.query(
        "UPDATE payment_intents SET status='pending_reconciliation',last_error_code=$2 WHERE id=$1 RETURNING *",
        [intent.id, d.eventType],
      )
    ).rows[0];
    await db.query(
      "UPDATE reservations SET payment_status='pending_reconciliation' WHERE id=$1 AND property_id=$2",
      [intent.reservation_id, propertyId],
    );
    await enqueueBookingOutbox(db, {
      propertyId,
      aggregateType: "payment",
      aggregateId: intent.id,
      eventType: "payment.pending_reconciliation",
      payload: {
        paymentIntentId: intent.id,
        reservationId: intent.reservation_id,
        reason: d.eventType,
      },
      idempotencyKey: `outbox:reconcile:${d.provider}:${d.providerEventId}`,
    });
    return {
      duplicateCallback: false,
      intent: updatedIntent,
      event: insertedEvent,
    };
  }

  return { duplicateCallback: false, intent, event: insertedEvent };
}

export async function reconcilePendingPayment(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  rawInput: unknown,
  nowUtc = new Date(),
) {
  rejectCardData(rawInput);
  const d = reconcilePaymentSchema.parse(rawInput);
  const intent = (
    await db.query(
      "SELECT * FROM payment_intents WHERE id=$1 AND property_id=$2 FOR UPDATE",
      [d.paymentIntentId, propertyId],
    )
  ).rows[0];
  if (!intent) throw new HttpError(404, "Payment intent not found");
  if (
    intent.status !== "pending_reconciliation" &&
    intent.status !== "timed_out"
  ) {
    throw new HttpError(
      409,
      `Payment intent is in status ${intent.status} and does not require reconciliation`,
    );
  }

  const eventId = `reconcile:${intent.id}:${d.providerReference}`;
  const payload = JSON.stringify({
    paymentIntentId: intent.id,
    outcome: d.outcome,
    providerReference: d.providerReference,
    reason: d.reason,
  });
  const payloadHash = createHash("sha256").update(payload).digest("hex");

  await db.query(
    `INSERT INTO payment_events(
       property_id,payment_intent_id,provider,provider_event_id,event_type,
       signature_verified,payload_sha256,amount_minor,currency_code,processing_status
     ) VALUES($1,$2,$3,$4,'payment.reconciled',true,$5,$6,$7,'processed')
     ON CONFLICT(property_id, provider, provider_event_id) DO NOTHING`,
    [
      propertyId,
      intent.id,
      intent.provider,
      eventId,
      payloadHash,
      (d.capturedAmountMinor ?? BigInt(intent.amount_minor)).toString(),
      intent.currency_code,
    ],
  );

  if (d.outcome === "captured") {
    const captureAmount = d.capturedAmountMinor ?? BigInt(intent.amount_minor);
    const updatedIntent = (
      await db.query(
        "UPDATE payment_intents SET status='captured',captured_minor=captured_minor+$2,last_error_code=NULL WHERE id=$1 RETURNING *",
        [intent.id, captureAmount.toString()],
      )
    ).rows[0];
    const posting = await postFolioLineItem(
      db,
      user,
      propertyId,
      {
        folioId: intent.folio_id,
        entryType: "payment",
        direction: "credit",
        description: `Reconciled payment (${d.providerReference})`,
        amountMinor: captureAmount,
        idempotencyKey: `pay-reconcile:${intent.id}:${d.providerReference}`,
        paymentIntentId: intent.id,
        metadata: { reason: d.reason, providerReference: d.providerReference },
      },
      nowUtc,
    );
    const nextPayStatus =
      BigInt(posting.folio.balance_minor) <= BigInt(0)
        ? "paid"
        : "partially_paid";
    await db.query(
      "UPDATE reservations SET payment_status=$2 WHERE id=$1 AND property_id=$3",
      [intent.reservation_id, nextPayStatus, propertyId],
    );
    const resRow = (
      await db.query("SELECT status FROM reservations WHERE id=$1", [
        intent.reservation_id,
      ])
    ).rows[0];
    if (resRow?.status === "held" || resRow?.status === "tentative") {
      await confirmHeldReservation(
        db,
        user,
        propertyId,
        intent.reservation_id,
        `Confirmed via reconciliation (${d.providerReference})`,
        nowUtc,
      );
    }
    await enqueueBookingOutbox(db, {
      propertyId,
      aggregateType: "payment",
      aggregateId: intent.id,
      eventType: "payment.reconciled_captured",
      payload: {
        paymentIntentId: intent.id,
        reservationId: intent.reservation_id,
        capturedMinor: captureAmount.toString(),
      },
      idempotencyKey: `outbox:reconcile-ok:${intent.id}:${d.providerReference}`,
    });
    await audit(db, user.id, "payment.reconcile", "payment_intent", intent.id);
    return { intent: updatedIntent, folio: posting.folio };
  }

  const failedIntent = (
    await db.query(
      "UPDATE payment_intents SET status='failed',last_error_code='reconciled_failed' WHERE id=$1 RETURNING *",
      [intent.id],
    )
  ).rows[0];
  await db.query(
    "UPDATE reservations SET payment_status='failed' WHERE id=$1 AND property_id=$2",
    [intent.reservation_id, propertyId],
  );
  await audit(
    db,
    user.id,
    "payment.reconcile_failed",
    "payment_intent",
    intent.id,
  );
  return { intent: failedIntent };
}

export async function requestAndProcessRefund(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  rawInput: unknown,
  nowUtc = new Date(),
) {
  rejectCardData(rawInput);
  const d = refundRequestSchema.parse(rawInput);

  const existing = (
    await db.query(
      "SELECT * FROM refunds WHERE property_id=$1 AND idempotency_key=$2",
      [propertyId, d.idempotencyKey],
    )
  ).rows[0];
  if (existing) {
    return { refund: existing, idempotentReplay: true };
  }

  const intent = (
    await db.query(
      "SELECT * FROM payment_intents WHERE id=$1 AND property_id=$2 FOR UPDATE",
      [d.paymentIntentId, propertyId],
    )
  ).rows[0];
  if (!intent) throw new HttpError(404, "Payment intent not found");
  if (intent.status !== "captured") {
    throw new HttpError(
      409,
      `Cannot refund payment intent in status ${intent.status}`,
    );
  }

  const refundable =
    BigInt(intent.captured_minor) - BigInt(intent.refunded_minor);
  if (d.amountMinor > refundable) {
    throw new HttpError(
      409,
      `Refund amount (${d.amountMinor.toString()}) exceeds remaining captured balance (${refundable.toString()})`,
    );
  }

  const adapter = resolvePaymentAdapter(intent.provider as PaymentProviderName);
  const providerResult = adapter.createRefund({
    providerIntentId: intent.provider_intent_id ?? intent.id,
    amountMinor: d.amountMinor,
    currencyCode: intent.currency_code,
    idempotencyKey: d.idempotencyKey,
  });

  const refund = (
    await db.query(
      `INSERT INTO refunds(
         property_id,reservation_id,folio_id,payment_intent_id,amount_minor,
         currency_code,reason,status,provider_refund_id,idempotency_key,
         requested_by,approved_by
       ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$11) RETURNING *`,
      [
        propertyId,
        intent.reservation_id,
        intent.folio_id,
        intent.id,
        d.amountMinor.toString(),
        intent.currency_code,
        d.reason,
        providerResult.status,
        providerResult.providerRefundId,
        d.idempotencyKey,
        user.id,
      ],
    )
  ).rows[0];

  if (providerResult.status === "succeeded") {
    const updatedIntent = (
      await db.query(
        "UPDATE payment_intents SET refunded_minor=refunded_minor+$2 WHERE id=$1 RETURNING *",
        [intent.id, d.amountMinor.toString()],
      )
    ).rows[0];

    const posting = await postFolioLineItem(
      db,
      user,
      propertyId,
      {
        folioId: intent.folio_id,
        entryType: "refund",
        direction: "debit",
        description: `Refund (${d.reason})`,
        amountMinor: d.amountMinor,
        idempotencyKey: `refund-post:${refund.id}`,
        paymentIntentId: intent.id,
        refundId: refund.id,
      },
      nowUtc,
    );

    if (
      BigInt(updatedIntent.refunded_minor) >=
      BigInt(updatedIntent.captured_minor)
    ) {
      await db.query(
        "UPDATE reservations SET payment_status='refunded' WHERE id=$1 AND property_id=$2",
        [intent.reservation_id, propertyId],
      );
    }

    await enqueueBookingOutbox(db, {
      propertyId,
      aggregateType: "refund",
      aggregateId: refund.id,
      eventType: "refund.succeeded",
      payload: {
        refundId: refund.id,
        reservationId: intent.reservation_id,
        amountMinor: d.amountMinor.toString(),
        currencyCode: intent.currency_code,
      },
      idempotencyKey: `outbox:refund:${refund.id}`,
    });

    await audit(db, user.id, "refund.process", "refund", refund.id);
    return {
      refund,
      intent: updatedIntent,
      folio: posting.folio,
      idempotentReplay: false,
    };
  }

  return { refund, intent, idempotentReplay: false };
}
