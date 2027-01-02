import { createHmac, timingSafeEqual } from "node:crypto";
import { currencyMinorUnits } from "../global/currency";
import { sanitizeExternalPayload } from "../s4/credential-vault";
import { HttpError } from "../security";
import type {
  CreateGatewayOrderInput,
  CreateGatewayPaymentLinkInput,
  CreateGatewayRefundInput,
  CredentialVerificationResult,
  EmbeddedPartnerCredentials,
  GatewayCredentials,
  GatewayEnvironment,
  GatewayOrderResult,
  GatewayPaymentLinkResult,
  GatewayRefundResult,
  GatewaySettlementRecord,
  IntegrationMode,
  PaymentGatewayDriver,
} from "./types";

export const CASHFREE_DEFAULT_API_VERSION = "2025-01-01";
const REQUEST_TIMEOUT_MS = 15_000;

export function cashfreeBaseUrl(environment: GatewayEnvironment): string {
  return environment === "production"
    ? "https://api.cashfree.com/pg"
    : "https://sandbox.cashfree.com/pg";
}

export function minorToDecimalNumber(
  amountMinor: bigint,
  currencyCode: string,
): number {
  const decimals = currencyMinorUnits(currencyCode);
  const divisor = 10 ** decimals;
  return Number(amountMinor) / divisor;
}

export function decimalToMinor(value: unknown, currencyCode: string): bigint {
  const num = typeof value === "number" ? value : Number(value ?? 0);
  if (!Number.isFinite(num)) return BigInt(0);
  const decimals = currencyMinorUnits(currencyCode);
  return BigInt(Math.round(num * 10 ** decimals));
}

export function maskAppId(appId: string): string {
  const trimmed = appId.trim();
  if (trimmed.length <= 4) return "****";
  return `${"*".repeat(Math.min(8, trimmed.length - 4))}${trimmed.slice(-4)}`;
}

/**
 * Official Cashfree PG & Subscriptions webhook signature verification:
 * expected = Base64(HMAC_SHA256(timestamp + rawBody, secretKey))
 */
export function verifyCashfreeWebhookSignature(
  rawBody: string,
  timestamp: string,
  signature: string,
  secretKey: string,
): boolean {
  if (!rawBody || !timestamp || !signature || !secretKey) {
    return false;
  }
  const signedPayload = `${timestamp}${rawBody}`;
  const expected = createHmac("sha256", secretKey)
    .update(signedPayload, "utf8")
    .digest("base64");
  const expectedBuf = Buffer.from(expected, "utf8");
  const receivedBuf = Buffer.from(signature.trim(), "utf8");
  if (expectedBuf.length !== receivedBuf.length) {
    return false;
  }
  return timingSafeEqual(expectedBuf, receivedBuf);
}

type CashfreeAuthConfig =
  | {
      mode: "byopg";
      credentials: GatewayCredentials;
    }
  | {
      mode: "embedded_partner";
      credentials: EmbeddedPartnerCredentials;
    };

export interface CashfreeAdapterOptions {
  environment: GatewayEnvironment;
  auth: CashfreeAuthConfig;
  apiVersion?: string;
  fetchImpl?: typeof fetch;
}

export class CashfreePaymentDriver implements PaymentGatewayDriver {
  readonly provider = "cashfree" as const;
  readonly mode: IntegrationMode;
  private readonly environment: GatewayEnvironment;
  private readonly auth: CashfreeAuthConfig;
  private readonly apiVersion: string;
  private readonly fetchImpl: typeof fetch;
  private readonly baseUrl: string;

  constructor(options: CashfreeAdapterOptions) {
    this.environment = options.environment;
    this.auth = options.auth;
    this.mode = options.auth.mode;
    this.apiVersion = options.apiVersion ?? CASHFREE_DEFAULT_API_VERSION;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.baseUrl = cashfreeBaseUrl(options.environment);
  }

  private headers(idempotencyKey?: string): Record<string, string> {
    const base: Record<string, string> = {
      "Content-Type": "application/json",
      "x-api-version": this.apiVersion,
    };
    if (this.auth.mode === "byopg") {
      base["x-client-id"] = this.auth.credentials.appId.trim();
      base["x-client-secret"] = this.auth.credentials.secretKey.trim();
    } else {
      base["x-partner-apikey"] = this.auth.credentials.partnerApiKey.trim();
      base["x-partner-merchantid"] =
        this.auth.credentials.partnerMerchantId.trim();
    }
    if (idempotencyKey) {
      base["x-idempotency-key"] = idempotencyKey;
    }
    return base;
  }

  private async request<T>(
    method: "GET" | "POST",
    path: string,
    body?: Record<string, unknown>,
    idempotencyKey?: string,
  ): Promise<{ status: number; ok: boolean; data: T }> {
    const response = await this.fetchImpl(`${this.baseUrl}${path}`, {
      method,
      headers: this.headers(idempotencyKey),
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    const text = await response.text();
    let parsed: unknown = {};
    if (text) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = { message: text.slice(0, 200) };
      }
    }
    return {
      status: response.status,
      ok: response.ok,
      data: parsed as T,
    };
  }

  /**
   * Non-destructive credential validation probe:
   * GET /pg/orders/sp_verify_probe_000
   * - 401/403 => invalid App ID / Secret Key
   * - 404 (order_not_found) or 200 => credentials accepted by Cashfree
   */
  async verifyCredentials(): Promise<CredentialVerificationResult> {
    const checkedAt = new Date().toISOString();
    try {
      const res = await this.request<{ message?: string; code?: string }>(
        "GET",
        "/orders/sp_verify_probe_000",
      );
      if (res.status === 401 || res.status === 403) {
        return {
          valid: false,
          provider: "cashfree",
          environment: this.environment,
          httpStatus: res.status,
          message:
            res.data?.message ||
            "Cashfree rejected these credentials. Check your App ID, Secret Key, and selected environment.",
          checkedAt,
        };
      }
      if (res.status === 404 || res.ok) {
        return {
          valid: true,
          provider: "cashfree",
          environment: this.environment,
          httpStatus: res.status,
          message: `Cashfree ${this.environment} credentials verified successfully.`,
          checkedAt,
        };
      }
      return {
        valid: false,
        provider: "cashfree",
        environment: this.environment,
        httpStatus: res.status,
        message:
          res.data?.message ||
          `Cashfree returned unexpected status ${res.status} during verification.`,
        checkedAt,
      };
    } catch (err) {
      return {
        valid: false,
        provider: "cashfree",
        environment: this.environment,
        message:
          err instanceof Error && err.name === "TimeoutError"
            ? "Cashfree API request timed out. Please retry."
            : "Could not reach Cashfree API. Check network connectivity and retry.",
        checkedAt,
      };
    }
  }

  async createOrder(
    input: CreateGatewayOrderInput,
  ): Promise<GatewayOrderResult> {
    const payload: Record<string, unknown> = {
      order_id: input.orderId,
      order_amount: minorToDecimalNumber(input.amountMinor, input.currencyCode),
      order_currency: input.currencyCode,
      customer_details: {
        customer_id: input.customerId,
        customer_email: input.customerEmail,
        customer_phone: input.customerPhone,
        ...(input.customerName ? { customer_name: input.customerName } : {}),
      },
      ...(input.orderNote ? { order_note: input.orderNote.slice(0, 250) } : {}),
      ...(input.returnUrl || input.notifyUrl
        ? {
            order_meta: {
              ...(input.returnUrl ? { return_url: input.returnUrl } : {}),
              ...(input.notifyUrl ? { notify_url: input.notifyUrl } : {}),
            },
          }
        : {}),
      ...(input.tags ? { order_tags: input.tags } : {}),
    };

    const res = await this.request<Record<string, unknown>>(
      "POST",
      "/orders",
      payload,
      input.orderId,
    );
    if (!res.ok) {
      throw new HttpError(
        res.status >= 400 && res.status < 600 ? res.status : 502,
        String(res.data?.message || "Cashfree create order failed"),
      );
    }
    return {
      providerOrderId: String(res.data.order_id ?? input.orderId),
      cfOrderId: res.data.cf_order_id
        ? String(res.data.cf_order_id)
        : undefined,
      paymentSessionId: res.data.payment_session_id
        ? String(res.data.payment_session_id)
        : undefined,
      status: String(res.data.order_status ?? "ACTIVE"),
      rawSanitized: sanitizeExternalPayload(res.data) as Record<
        string,
        unknown
      >,
    };
  }

  async getOrder(orderId: string): Promise<GatewayOrderResult> {
    const res = await this.request<Record<string, unknown>>(
      "GET",
      `/orders/${encodeURIComponent(orderId)}`,
    );
    if (!res.ok) {
      throw new HttpError(
        res.status >= 400 && res.status < 600 ? res.status : 502,
        String(res.data?.message || "Cashfree get order failed"),
      );
    }
    return {
      providerOrderId: String(res.data.order_id ?? orderId),
      cfOrderId: res.data.cf_order_id
        ? String(res.data.cf_order_id)
        : undefined,
      paymentSessionId: res.data.payment_session_id
        ? String(res.data.payment_session_id)
        : undefined,
      status: String(res.data.order_status ?? "UNKNOWN"),
      rawSanitized: sanitizeExternalPayload(res.data) as Record<
        string,
        unknown
      >,
    };
  }

  async getOrderPayments(
    orderId: string,
  ): Promise<Array<Record<string, unknown>>> {
    const res = await this.request<Array<Record<string, unknown>>>(
      "GET",
      `/orders/${encodeURIComponent(orderId)}/payments`,
    );
    if (!res.ok) {
      throw new HttpError(
        res.status >= 400 && res.status < 600 ? res.status : 502,
        "Cashfree get order payments failed",
      );
    }
    return Array.isArray(res.data)
      ? (sanitizeExternalPayload(res.data) as Array<Record<string, unknown>>)
      : [];
  }

  async createPaymentLink(
    input: CreateGatewayPaymentLinkInput,
  ): Promise<GatewayPaymentLinkResult> {
    const payload: Record<string, unknown> = {
      link_id: input.linkId,
      link_amount: minorToDecimalNumber(input.amountMinor, input.currencyCode),
      link_currency: input.currencyCode,
      link_purpose: input.purpose.slice(0, 250),
      customer_details: {
        customer_email: input.customerEmail,
        customer_phone: input.customerPhone,
        ...(input.customerName ? { customer_name: input.customerName } : {}),
      },
      link_partial_payments: Boolean(input.allowPartial),
      ...(input.allowPartial && input.minimumPartialMinor
        ? {
            link_minimum_partial_amount: minorToDecimalNumber(
              input.minimumPartialMinor,
              input.currencyCode,
            ),
          }
        : {}),
      ...(input.expiryIso ? { link_expiry_time: input.expiryIso } : {}),
      link_notify: {
        send_email: Boolean(input.sendEmail),
        send_sms: Boolean(input.sendSms),
        send_whatsapp: false,
      },
      ...(input.returnUrl || input.notifyUrl
        ? {
            link_meta: {
              ...(input.returnUrl ? { return_url: input.returnUrl } : {}),
              ...(input.notifyUrl ? { notify_url: input.notifyUrl } : {}),
            },
          }
        : {}),
      ...(input.notes ? { link_notes: input.notes } : {}),
    };

    const res = await this.request<Record<string, unknown>>(
      "POST",
      "/links",
      payload,
      input.linkId,
    );
    if (!res.ok) {
      throw new HttpError(
        res.status >= 400 && res.status < 600 ? res.status : 502,
        String(res.data?.message || "Cashfree create payment link failed"),
      );
    }
    return {
      providerLinkId: String(res.data.link_id ?? input.linkId),
      cfLinkId: res.data.cf_link_id ? String(res.data.cf_link_id) : undefined,
      linkUrl: String(res.data.link_url ?? ""),
      status: String(res.data.link_status ?? "ACTIVE"),
      rawSanitized: sanitizeExternalPayload(res.data) as Record<
        string,
        unknown
      >,
    };
  }

  async getPaymentLink(linkId: string): Promise<GatewayPaymentLinkResult> {
    const res = await this.request<Record<string, unknown>>(
      "GET",
      `/links/${encodeURIComponent(linkId)}`,
    );
    if (!res.ok) {
      throw new HttpError(
        res.status >= 400 && res.status < 600 ? res.status : 502,
        String(res.data?.message || "Cashfree get payment link failed"),
      );
    }
    return {
      providerLinkId: String(res.data.link_id ?? linkId),
      cfLinkId: res.data.cf_link_id ? String(res.data.cf_link_id) : undefined,
      linkUrl: String(res.data.link_url ?? ""),
      status: String(res.data.link_status ?? "UNKNOWN"),
      rawSanitized: sanitizeExternalPayload(res.data) as Record<
        string,
        unknown
      >,
    };
  }

  async cancelPaymentLink(linkId: string): Promise<{ status: string }> {
    const res = await this.request<Record<string, unknown>>(
      "POST",
      `/links/${encodeURIComponent(linkId)}/cancel`,
    );
    if (!res.ok) {
      throw new HttpError(
        res.status >= 400 && res.status < 600 ? res.status : 502,
        String(res.data?.message || "Cashfree cancel payment link failed"),
      );
    }
    return { status: String(res.data.link_status ?? "CANCELLED") };
  }

  async createRefund(
    input: CreateGatewayRefundInput,
  ): Promise<GatewayRefundResult> {
    const payload: Record<string, unknown> = {
      refund_amount: minorToDecimalNumber(
        input.amountMinor,
        input.currencyCode,
      ),
      refund_id: input.refundId,
      ...(input.note ? { refund_note: input.note.slice(0, 200) } : {}),
    };
    const res = await this.request<Record<string, unknown>>(
      "POST",
      `/orders/${encodeURIComponent(input.orderId)}/refunds`,
      payload,
      input.refundId,
    );
    if (!res.ok) {
      throw new HttpError(
        res.status >= 400 && res.status < 600 ? res.status : 502,
        String(res.data?.message || "Cashfree create refund failed"),
      );
    }
    return this.mapRefundResponse(res.data, input.refundId);
  }

  async getRefund(
    orderId: string,
    refundId: string,
  ): Promise<GatewayRefundResult> {
    const res = await this.request<Record<string, unknown>>(
      "GET",
      `/orders/${encodeURIComponent(orderId)}/refunds/${encodeURIComponent(refundId)}`,
    );
    if (!res.ok) {
      throw new HttpError(
        res.status >= 400 && res.status < 600 ? res.status : 502,
        String(res.data?.message || "Cashfree get refund failed"),
      );
    }
    return this.mapRefundResponse(res.data, refundId);
  }

  private mapRefundResponse(
    data: Record<string, unknown>,
    fallbackRefundId: string,
  ): GatewayRefundResult {
    const rawStatus = String(data.refund_status ?? "PENDING").toUpperCase();
    const status =
      rawStatus === "SUCCESS"
        ? "succeeded"
        : rawStatus === "CANCELLED" || rawStatus === "FAILED"
          ? "failed"
          : rawStatus === "ONHOLD"
            ? "pending_reconciliation"
            : "pending";
    return {
      providerRefundId: String(data.refund_id ?? fallbackRefundId),
      cfRefundId: data.cf_refund_id ? String(data.cf_refund_id) : undefined,
      status,
      rawSanitized: sanitizeExternalPayload(data) as Record<string, unknown>,
    };
  }

  async getOrderSettlements(
    orderId: string,
  ): Promise<GatewaySettlementRecord[]> {
    const res = await this.request<
      Record<string, unknown> | Array<Record<string, unknown>>
    >("GET", `/orders/${encodeURIComponent(orderId)}/settlements`);
    if (!res.ok) {
      if (res.status === 404) return [];
      throw new HttpError(
        res.status >= 400 && res.status < 600 ? res.status : 502,
        "Cashfree get order settlements failed",
      );
    }
    const items = Array.isArray(res.data)
      ? res.data
      : res.data && Object.keys(res.data).length > 0
        ? [res.data]
        : [];

    return items.map((item) => {
      const currency = String(
        (item.settlement_details as Record<string, unknown> | undefined)
          ?.settlement_currency ??
          item.order_currency ??
          "INR",
      );
      const sd = (item.settlement_details as Record<string, unknown>) ?? item;
      const od = (item.order_details as Record<string, unknown>) ?? item;
      const rawStatus = String(
        sd.settlement_status ?? item.status ?? "PENDING",
      ).toUpperCase();
      const status =
        rawStatus === "SUCCESS" || rawStatus === "SETTLED"
          ? "settled"
          : rawStatus === "INITIATED"
            ? "initiated"
            : rawStatus === "FAILED"
              ? "failed"
              : rawStatus === "REVERSED"
                ? "reversed"
                : "pending";
      const grossMinor = decimalToMinor(
        sd.settlement_amount ?? od.order_amount ?? 0,
        currency,
      );
      const chargeMinor = decimalToMinor(sd.service_charge ?? 0, currency);
      const taxMinor = decimalToMinor(sd.service_tax ?? 0, currency);
      const netMinor = sd.transfer_amount
        ? decimalToMinor(sd.transfer_amount, currency)
        : grossMinor - chargeMinor - taxMinor;

      return {
        providerSettlementId: String(
          sd.cf_settlement_id ?? sd.settlement_id ?? `cf_settle_${orderId}`,
        ),
        providerOrderId: String(od.order_id ?? orderId),
        utr: sd.transfer_utr ? String(sd.transfer_utr) : undefined,
        status,
        currencyCode: currency,
        grossAmountMinor: grossMinor,
        serviceChargeMinor: chargeMinor,
        serviceTaxMinor: taxMinor,
        netAmountMinor: netMinor,
        settledAt: sd.transfer_time ? String(sd.transfer_time) : undefined,
        rawSanitized: sanitizeExternalPayload(item) as Record<string, unknown>,
      };
    });
  }
}
