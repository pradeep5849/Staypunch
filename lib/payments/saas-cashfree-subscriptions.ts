import {
  CASHFREE_DEFAULT_API_VERSION,
  cashfreeBaseUrl,
  minorToDecimalNumber,
  verifyCashfreeWebhookSignature,
} from "./cashfree-adapter";
import type { GatewayEnvironment } from "./types";
import { HttpError } from "../security";

/**
 * SEPARATE TRACK: StayPunch360 SaaS Subscription Billing via Cashfree Subscriptions.
 * Completely isolated from hotel guest payment processing (never uses hotel BYOPG credentials).
 * Uses dedicated env vars: CASHFREE_SAAS_APP_ID, CASHFREE_SAAS_SECRET_KEY, CASHFREE_SAAS_ENV.
 */
export interface SaasCashfreeConfig {
  appId: string;
  secretKey: string;
  webhookSecret: string;
  environment: GatewayEnvironment;
  apiVersion?: string;
}

export function resolveSaasCashfreeConfig(
  env: Record<string, string | undefined> = process.env,
): SaasCashfreeConfig | null {
  const appId = env.CASHFREE_SAAS_APP_ID?.trim();
  const secretKey = env.CASHFREE_SAAS_SECRET_KEY?.trim();
  if (!appId || !secretKey) return null;
  const environment: GatewayEnvironment =
    env.CASHFREE_SAAS_ENV === "production" ? "production" : "sandbox";
  return {
    appId,
    secretKey,
    webhookSecret: env.CASHFREE_SAAS_WEBHOOK_SECRET?.trim() || secretKey,
    environment,
    apiVersion:
      env.CASHFREE_SAAS_API_VERSION?.trim() || CASHFREE_DEFAULT_API_VERSION,
  };
}

export class CashfreeSaasSubscriptionClient {
  private readonly config: SaasCashfreeConfig;
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;

  constructor(config: SaasCashfreeConfig, fetchImpl: typeof fetch = fetch) {
    this.config = config;
    this.baseUrl = cashfreeBaseUrl(config.environment);
    this.fetchImpl = fetchImpl;
  }

  private headers(idempotencyKey?: string): Record<string, string> {
    return {
      "Content-Type": "application/json",
      "x-api-version": this.config.apiVersion ?? CASHFREE_DEFAULT_API_VERSION,
      "x-client-id": this.config.appId,
      "x-client-secret": this.config.secretKey,
      ...(idempotencyKey ? { "x-idempotency-key": idempotencyKey } : {}),
    };
  }

  verifyWebhookSignature(
    rawBody: string,
    timestamp: string,
    signature: string,
  ): boolean {
    return verifyCashfreeWebhookSignature(
      rawBody,
      timestamp,
      signature,
      this.config.webhookSecret,
    );
  }

  async createSaasSubscription(input: {
    subscriptionId: string;
    planId: string;
    customerName: string;
    customerEmail: string;
    customerPhone: string;
    amountMinor: bigint;
    currencyCode?: string;
    returnUrl: string;
    notifyUrl?: string;
  }) {
    const currency = input.currencyCode ?? "INR";
    const res = await this.fetchImpl(`${this.baseUrl}/subscriptions`, {
      method: "POST",
      headers: this.headers(input.subscriptionId),
      body: JSON.stringify({
        subscription_id: input.subscriptionId,
        customer_details: {
          customer_name: input.customerName,
          customer_email: input.customerEmail,
          customer_phone: input.customerPhone,
        },
        plan_details: {
          plan_id: input.planId,
          plan_amount: minorToDecimalNumber(input.amountMinor, currency),
          plan_currency: currency,
        },
        subscription_meta: {
          return_url: input.returnUrl,
          ...(input.notifyUrl ? { notification_channel: ["EMAIL"] } : {}),
        },
        subscription_tags: {
          product: "staypunch360_saas",
        },
      }),
      signal: AbortSignal.timeout(15_000),
    });
    const data = (await res.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;
    if (!res.ok) {
      throw new HttpError(
        res.status >= 400 && res.status < 600 ? res.status : 502,
        String(data.message || "Cashfree SaaS subscription creation failed"),
      );
    }
    return data;
  }

  async getSaasSubscription(subscriptionId: string) {
    const res = await this.fetchImpl(
      `${this.baseUrl}/subscriptions/${encodeURIComponent(subscriptionId)}`,
      {
        method: "GET",
        headers: this.headers(),
        signal: AbortSignal.timeout(15_000),
      },
    );
    const data = (await res.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;
    if (!res.ok) {
      throw new HttpError(
        res.status >= 400 && res.status < 600 ? res.status : 502,
        String(data.message || "Cashfree SaaS subscription fetch failed"),
      );
    }
    return data;
  }
}
