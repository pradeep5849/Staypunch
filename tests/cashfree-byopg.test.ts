import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import {
  CashfreePaymentDriver,
  cashfreeBaseUrl,
  decimalToMinor,
  maskAppId,
  minorToDecimalNumber,
  verifyCashfreeWebhookSignature,
} from "../lib/payments/cashfree-adapter";
import {
  buildCashfreeSetupSteps,
  buildCashfreeWebhookUrl,
} from "../lib/payments/gateway-service";
import {
  CashfreeSaasSubscriptionClient,
  resolveSaasCashfreeConfig,
} from "../lib/payments/saas-cashfree-subscriptions";
import {
  decryptProviderCredential,
  encryptProviderCredential,
} from "../lib/s4/credential-vault";

function mockResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

test("Cashfree base URLs isolate sandbox from production", () => {
  assert.equal(cashfreeBaseUrl("sandbox"), "https://sandbox.cashfree.com/pg");
  assert.equal(cashfreeBaseUrl("production"), "https://api.cashfree.com/pg");
});

test("minorToDecimalNumber and decimalToMinor convert INR paise accurately", () => {
  assert.equal(minorToDecimalNumber(BigInt(450050), "INR"), 4500.5);
  assert.equal(decimalToMinor(4500.5, "INR"), BigInt(450050));
  assert.equal(decimalToMinor("1234.99", "INR"), BigInt(123499));
});

test("maskAppId reveals only the last 4 characters", () => {
  assert.equal(maskAppId("TEST1234567890ABCD"), "********ABCD");
  assert.equal(maskAppId("1234"), "****");
});

test("credential vault roundtrips Cashfree App ID and Secret Key encrypted", () => {
  const secret = "test-master-encryption-key-with-32-plus-bytes!";
  const envelope = encryptProviderCredential(
    { appId: "TEST_APP_001", secretKey: "cfsk_ma_test_secret_xyz" },
    secret,
  );
  assert.ok(!envelope.encryptedPayload.includes("cfsk_ma_test_secret_xyz"));
  const decrypted = decryptProviderCredential(envelope, secret);
  assert.equal(decrypted.appId, "TEST_APP_001");
  assert.equal(decrypted.secretKey, "cfsk_ma_test_secret_xyz");
});

test("verifyCredentials accepts 404 order_not_found and rejects 401/403", async () => {
  const validDriver = new CashfreePaymentDriver({
    environment: "sandbox",
    auth: {
      mode: "byopg",
      credentials: { appId: "APP1", secretKey: "SEC1" },
    },
    fetchImpl: async (url, init) => {
      assert.equal(
        String(url),
        "https://sandbox.cashfree.com/pg/orders/sp_verify_probe_000",
      );
      const headers = init?.headers as Record<string, string>;
      assert.equal(headers["x-client-id"], "APP1");
      assert.equal(headers["x-client-secret"], "SEC1");
      return mockResponse(404, { code: "order_not_found" });
    },
  });
  const ok = await validDriver.verifyCredentials();
  assert.equal(ok.valid, true);
  assert.equal(ok.httpStatus, 404);

  const badDriver = new CashfreePaymentDriver({
    environment: "sandbox",
    auth: {
      mode: "byopg",
      credentials: { appId: "APP1", secretKey: "WRONG" },
    },
    fetchImpl: async () =>
      mockResponse(401, { message: "authentication Failed" }),
  });
  const bad = await badDriver.verifyCredentials();
  assert.equal(bad.valid, false);
  assert.equal(bad.httpStatus, 401);
});

test("Phase 2 embedded_partner mode sends x-partner-apikey and x-partner-merchantid", async () => {
  let capturedHeaders: Record<string, string> = {};
  const partnerDriver = new CashfreePaymentDriver({
    environment: "sandbox",
    auth: {
      mode: "embedded_partner",
      credentials: {
        partnerApiKey: "pk_sandbox_123",
        partnerMerchantId: "hotel_mid_456",
      },
    },
    fetchImpl: async (_url, init) => {
      capturedHeaders = init?.headers as Record<string, string>;
      return mockResponse(200, {
        order_id: "ord_1",
        cf_order_id: "99",
        payment_session_id: "sess_abc",
        order_status: "ACTIVE",
      });
    },
  });

  const order = await partnerDriver.createOrder({
    orderId: "ord_1",
    amountMinor: BigInt(250000),
    currencyCode: "INR",
    customerId: "cust_1",
    customerEmail: "guest@example.com",
    customerPhone: "9999999999",
    notifyUrl: "https://staypunch360.com/api/webhooks/payments/cashfree/p1",
  });
  assert.equal(order.providerOrderId, "ord_1");
  assert.equal(order.paymentSessionId, "sess_abc");
  assert.equal(capturedHeaders["x-partner-apikey"], "pk_sandbox_123");
  assert.equal(capturedHeaders["x-partner-merchantid"], "hotel_mid_456");
  assert.equal(capturedHeaders["x-client-id"], undefined);
});

test("createOrder, createPaymentLink, createRefund, and getOrderSettlements work end-to-end", async () => {
  const calls: Array<{ method: string; url: string; body?: unknown }> = [];
  const driver = new CashfreePaymentDriver({
    environment: "sandbox",
    auth: {
      mode: "byopg",
      credentials: { appId: "TEST_ID", secretKey: "TEST_SEC" },
    },
    fetchImpl: async (url, init) => {
      const u = String(url);
      calls.push({
        method: init?.method ?? "GET",
        url: u,
        body: init?.body ? JSON.parse(String(init.body)) : undefined,
      });
      if (u.endsWith("/orders")) {
        return mockResponse(200, {
          order_id: "SP_ORD_1",
          cf_order_id: "1001",
          payment_session_id: "ps_1001",
          order_status: "ACTIVE",
        });
      }
      if (u.endsWith("/links")) {
        return mockResponse(200, {
          link_id: "SP_LINK_1",
          cf_link_id: "2001",
          link_url: "https://payments-test.cashfree.com/links/SP_LINK_1",
          link_status: "ACTIVE",
        });
      }
      if (u.endsWith("/refunds")) {
        return mockResponse(200, {
          refund_id: "SP_RF_1",
          cf_refund_id: "3001",
          refund_status: "SUCCESS",
        });
      }
      if (u.endsWith("/settlements")) {
        return mockResponse(200, {
          order_details: { order_id: "SP_ORD_1", order_amount: 5000 },
          settlement_details: {
            cf_settlement_id: "4001",
            settlement_currency: "INR",
            settlement_amount: 5000,
            service_charge: 100,
            service_tax: 18,
            transfer_amount: 4882,
            settlement_status: "SUCCESS",
            transfer_utr: "UTR123456",
          },
        });
      }
      return mockResponse(404, {});
    },
  });

  const order = await driver.createOrder({
    orderId: "SP_ORD_1",
    amountMinor: BigInt(500000),
    currencyCode: "INR",
    customerId: "guest_1",
    customerEmail: "g@example.com",
    customerPhone: "9876543210",
    notifyUrl: "https://example.com/wh",
  });
  assert.equal(order.cfOrderId, "1001");
  const ordBody = calls[0].body as Record<string, unknown>;
  assert.equal(ordBody.order_amount, 5000);
  assert.equal(
    (ordBody.order_meta as Record<string, string>).notify_url,
    "https://example.com/wh",
  );

  const link = await driver.createPaymentLink({
    linkId: "SP_LINK_1",
    amountMinor: BigInt(250000),
    currencyCode: "INR",
    purpose: "Advance deposit",
    customerEmail: "g@example.com",
    customerPhone: "9876543210",
  });
  assert.equal(
    link.linkUrl,
    "https://payments-test.cashfree.com/links/SP_LINK_1",
  );

  const refund = await driver.createRefund({
    orderId: "SP_ORD_1",
    refundId: "SP_RF_1",
    amountMinor: BigInt(100000),
    currencyCode: "INR",
    note: "Partial cancellation",
  });
  assert.equal(refund.status, "succeeded");

  const settlements = await driver.getOrderSettlements("SP_ORD_1");
  assert.equal(settlements.length, 1);
  assert.equal(settlements[0].utr, "UTR123456");
  assert.equal(settlements[0].netAmountMinor, BigInt(488200));
});

test("verifyCashfreeWebhookSignature verifies Base64 HMAC-SHA256 strictly", () => {
  const secret = "wh_secret_test";
  const timestamp = "1735812000000";
  const rawBody = JSON.stringify({
    type: "PAYMENT_SUCCESS_WEBHOOK",
    data: { order: { order_id: "SP_ORD_1" } },
  });
  const validSig = createHmac("sha256", secret)
    .update(`${timestamp}${rawBody}`, "utf8")
    .digest("base64");

  assert.equal(
    verifyCashfreeWebhookSignature(rawBody, timestamp, validSig, secret),
    true,
  );
  assert.equal(
    verifyCashfreeWebhookSignature(rawBody + " ", timestamp, validSig, secret),
    false,
  );
  assert.equal(
    verifyCashfreeWebhookSignature(rawBody, "1735812000001", validSig, secret),
    false,
  );
  assert.equal(
    verifyCashfreeWebhookSignature(rawBody, timestamp, validSig, "other"),
    false,
  );
});

test("guided setup URLs and SaaS Cashfree config are isolated from hotel BYOPG", () => {
  const whUrl = buildCashfreeWebhookUrl("prop-123", "https://app.example.com");
  assert.equal(
    whUrl,
    "https://app.example.com/api/webhooks/payments/cashfree/prop-123",
  );
  const steps = buildCashfreeSetupSteps(whUrl);
  assert.equal(steps.length, 3);
  assert.ok(steps[0].includes(whUrl));

  assert.equal(resolveSaasCashfreeConfig({}), null);
  const cfg = resolveSaasCashfreeConfig({
    CASHFREE_SAAS_APP_ID: "SAAS_ID",
    CASHFREE_SAAS_SECRET_KEY: "SAAS_SEC",
    CASHFREE_SAAS_ENV: "sandbox",
  });
  assert.ok(cfg);
  assert.equal(cfg.environment, "sandbox");
  const saasClient = new CashfreeSaasSubscriptionClient(cfg);
  const ts = "1700000000000";
  const body = '{"type":"SUBSCRIPTION_STATUS_CHANGED"}';
  const sig = createHmac("sha256", "SAAS_SEC")
    .update(`${ts}${body}`, "utf8")
    .digest("base64");
  assert.equal(saasClient.verifyWebhookSignature(body, ts, sig), true);
});
