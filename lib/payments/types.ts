export const GATEWAY_PROVIDERS = [
  "cashfree",
  "razorpay",
  "stripe",
  "adyen",
] as const;
export type GatewayProvider = (typeof GATEWAY_PROVIDERS)[number];

export const GATEWAY_ENVIRONMENTS = ["sandbox", "production"] as const;
export type GatewayEnvironment = (typeof GATEWAY_ENVIRONMENTS)[number];

export const INTEGRATION_MODES = ["byopg", "embedded_partner"] as const;
export type IntegrationMode = (typeof INTEGRATION_MODES)[number];

export const GATEWAY_STATUSES = [
  "pending_verification",
  "connected",
  "verification_failed",
  "disconnected",
  "kyc_pending",
  "kyc_approved",
] as const;
export type GatewayStatus = (typeof GATEWAY_STATUSES)[number];

export interface GatewayCredentials {
  appId: string;
  secretKey: string;
  webhookSecret?: string;
}

export interface EmbeddedPartnerCredentials {
  partnerApiKey: string;
  partnerMerchantId: string;
}

export interface CredentialVerificationResult {
  valid: boolean;
  provider: GatewayProvider;
  environment: GatewayEnvironment;
  httpStatus?: number;
  message: string;
  checkedAt: string;
}

export interface CreateGatewayOrderInput {
  orderId: string;
  amountMinor: bigint;
  currencyCode: string;
  customerId: string;
  customerEmail: string;
  customerPhone: string;
  customerName?: string;
  orderNote?: string;
  returnUrl?: string;
  notifyUrl?: string;
  tags?: Record<string, string>;
}

export interface GatewayOrderResult {
  providerOrderId: string;
  cfOrderId?: string;
  paymentSessionId?: string;
  status: string;
  rawSanitized: Record<string, unknown>;
}

export interface CreateGatewayPaymentLinkInput {
  linkId: string;
  amountMinor: bigint;
  currencyCode: string;
  purpose: string;
  customerEmail: string;
  customerPhone: string;
  customerName?: string;
  allowPartial?: boolean;
  minimumPartialMinor?: bigint;
  expiryIso?: string;
  returnUrl?: string;
  notifyUrl?: string;
  sendEmail?: boolean;
  sendSms?: boolean;
  notes?: Record<string, string>;
}

export interface GatewayPaymentLinkResult {
  providerLinkId: string;
  cfLinkId?: string;
  linkUrl: string;
  status: string;
  rawSanitized: Record<string, unknown>;
}

export interface CreateGatewayRefundInput {
  orderId: string;
  refundId: string;
  amountMinor: bigint;
  currencyCode: string;
  note?: string;
}

export interface GatewayRefundResult {
  providerRefundId: string;
  cfRefundId?: string;
  status: "succeeded" | "pending" | "failed" | "pending_reconciliation";
  rawSanitized: Record<string, unknown>;
}

export interface GatewaySettlementRecord {
  providerSettlementId: string;
  providerOrderId?: string;
  utr?: string;
  status: "initiated" | "pending" | "settled" | "failed" | "reversed";
  currencyCode: string;
  grossAmountMinor: bigint;
  serviceChargeMinor: bigint;
  serviceTaxMinor: bigint;
  netAmountMinor: bigint;
  settledAt?: string;
  rawSanitized: Record<string, unknown>;
}

/**
 * Provider-independent payment gateway driver interface.
 * Phase 1 implements Cashfree BYOPG; future providers (Razorpay, Stripe, Adyen)
 * and Phase 2 Cashfree Embedded Payments plug in behind this exact contract.
 */
export interface PaymentGatewayDriver {
  readonly provider: GatewayProvider;
  readonly mode: IntegrationMode;
  verifyCredentials(): Promise<CredentialVerificationResult>;
  createOrder(input: CreateGatewayOrderInput): Promise<GatewayOrderResult>;
  getOrder(orderId: string): Promise<GatewayOrderResult>;
  getOrderPayments(orderId: string): Promise<Array<Record<string, unknown>>>;
  createPaymentLink(
    input: CreateGatewayPaymentLinkInput,
  ): Promise<GatewayPaymentLinkResult>;
  getPaymentLink(linkId: string): Promise<GatewayPaymentLinkResult>;
  cancelPaymentLink(linkId: string): Promise<{ status: string }>;
  createRefund(input: CreateGatewayRefundInput): Promise<GatewayRefundResult>;
  getRefund(orderId: string, refundId: string): Promise<GatewayRefundResult>;
  getOrderSettlements(orderId: string): Promise<GatewaySettlementRecord[]>;
}

/**
 * Phase 2 Embedded Payments partner contract (prepared without activating yet).
 * Preserves Phase 1 BYOPG permanently; activates only after Cashfree partnership approval.
 */
export interface EmbeddedPartnerOnboardingDriver {
  readonly provider: GatewayProvider;
  createSubMerchant(input: {
    merchantId: string;
    email: string;
    name: string;
    phone: string;
    siteUrl: string;
    businessDetails: Record<string, unknown>;
    bankDetails: Record<string, unknown>;
    signatoryDetails: Record<string, unknown>;
  }): Promise<{
    partnerMerchantId: string;
    onboardingStatus: string;
    kycStatus: string;
  }>;
  createEmbeddableOnboardingLink(input: {
    partnerMerchantId: string;
    returnUrl: string;
  }): Promise<{
    onboardingLink: string;
    expiresInSeconds: number;
  }>;
  getSubMerchantStatus(partnerMerchantId: string): Promise<{
    partnerMerchantId: string;
    onboardingStatus: string;
    kycStatus: string;
  }>;
}
