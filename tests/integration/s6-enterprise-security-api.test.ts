import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { databaseConfig } from "../../lib/database-config";
import { transaction } from "../../lib/db";
import type { Actor } from "../../lib/security";
import {
  computeTotpCode,
  createPublicApiClient,
  enrollUserTotpMfa,
  getEnterpriseSecurityApiOverview,
  hashPublicApiKey,
  recordRiskFraudAssessment,
  revokePublicApiClient,
  upsertCustomRbacRole,
  upsertEnterpriseSsoProvider,
  upsertFranchiseBrandStandard,
  upsertIotSmartLockBoundary,
  upsertMarketplacePartnerApp,
  upsertOutboundWebhookEndpoint,
  upsertRegionalFiscalizationConnector,
  verifyUserTotpMfa,
} from "../../lib/s6/enterprise-security-api-service";

const ownerPool = new Pool(databaseConfig("migration"));

test.after(async () => {
  await ownerPool.end();
});

async function seedTenant(label: string) {
  const suffix = randomUUID();
  const email = `s63-${label}-${suffix}@example.test`.toLowerCase();
  const client = await ownerPool.connect();
  try {
    const userId = (
      await client.query<{ id: string }>(
        "INSERT INTO users(email,name,password_hash,platform_role,email_verified_at) VALUES($1,$2,'hash','customer',now()) RETURNING id",
        [email, `S63 ${label}`],
      )
    ).rows[0].id;
    const orgId = (
      await client.query<{ id: string }>(
        "INSERT INTO organizations(name,owner_id) VALUES($1,$2) RETURNING id",
        [`S63 Org ${label} ${suffix}`, userId],
      )
    ).rows[0].id;
    const propertyId = (
      await client.query<{ id: string }>(
        "INSERT INTO properties(organization_id,name,type,email,city,country_code,currency_code,timezone,status) VALUES($1,$2,'hotel',$3,'Kochi','IN','INR','Asia/Kolkata','active') RETURNING id",
        [orgId, `S63 Hotel ${label}`, email],
      )
    ).rows[0].id;
    await client.query(
      "INSERT INTO memberships(user_id,property_id,role) VALUES($1,$2,'owner')",
      [userId, propertyId],
    );
    const actor: Actor = {
      id: userId,
      email,
      name: `S63 ${label}`,
      platform_role: "customer",
      status: "active",
      email_verified_at: new Date(),
    };
    return { actor, propertyId, orgId };
  } finally {
    client.release();
  }
}

test("Stage S6-3: TOTP MFA + single-use recovery codes, fail-closed SSO/webhook/fiscal/IoT/marketplace locks, immutable fraud risk ledger, and strict RLS", async () => {
  const a = await seedTenant("alpha");
  const b = await seedTenant("beta");

  // 1. Enroll TOTP MFA & verify both live TOTP code and single-use recovery code under stay_app self-only RLS.
  const enrolled = await transaction(a.actor.id, (db) =>
    enrollUserTotpMfa(db, a.actor, a.propertyId),
  );
  assert.ok(enrolled.secret.length >= 32);
  assert.equal(enrolled.recoveryCodes.length, 8);
  assert.ok(enrolled.otpauthUri.includes("otpauth://totp/"));

  const liveCode = computeTotpCode(enrolled.secret);
  const verifiedTotp = await transaction(a.actor.id, (db) =>
    verifyUserTotpMfa(db, a.actor, {
      propertyId: a.propertyId,
      factorId: enrolled.factorId,
      code: liveCode,
    }),
  );
  assert.equal(verifiedTotp.verified, true);
  assert.equal(verifiedTotp.method, "totp");
  assert.equal(verifiedTotp.remainingRecoveryCodes, 8);

  const recovery = enrolled.recoveryCodes[0];
  const verifiedRecovery = await transaction(a.actor.id, (db) =>
    verifyUserTotpMfa(db, a.actor, {
      propertyId: a.propertyId,
      code: recovery,
    }),
  );
  assert.equal(verifiedRecovery.method, "recovery_code");
  assert.equal(verifiedRecovery.remainingRecoveryCodes, 7);

  // Replay of already-consumed recovery code MUST fail.
  await assert.rejects(
    () =>
      transaction(a.actor.id, (db) =>
        verifyUserTotpMfa(db, a.actor, {
          propertyId: a.propertyId,
          code: recovery,
        }),
      ),
    /Invalid TOTP verification code or recovery code/,
  );

  // Tenant B cannot read User A's MFA factors (self-only RLS).
  const bFactors = await transaction(b.actor.id, (db) =>
    db.query("SELECT id FROM auth_factors"),
  );
  assert.equal(bFactors.rowCount, 0);

  // 2. Enterprise SSO fail-closed enforcement (service + DB CHECK), Custom RBAC, Public API + revoke, Outbound Webhooks.
  await assert.rejects(
    () =>
      transaction(a.actor.id, (db) =>
        upsertEnterpriseSsoProvider(db, a.actor, {
          propertyId: a.propertyId,
          protocol: "oidc",
          providerName: "Okta Enterprise",
          domain: "alpha-hotels.example",
          issuerUrl: "https://idp.alpha-hotels.example",
          ssoEntrypoint: "https://idp.alpha-hotels.example/oauth2/authorize",
          liveProductionEnabled: true,
        }),
      ),
    /Live production SSO activation is disabled/,
  );

  const sso = await transaction(a.actor.id, (db) =>
    upsertEnterpriseSsoProvider(db, a.actor, {
      propertyId: a.propertyId,
      protocol: "oidc",
      providerName: "Okta Enterprise",
      domain: "alpha-hotels.example",
      issuerUrl: "https://idp.alpha-hotels.example",
      ssoEntrypoint: "https://idp.alpha-hotels.example/oauth2/authorize",
      enforceSso: true,
      scimEnabled: true,
    }),
  );
  assert.equal(sso.live_production_enabled, false);

  await assert.rejects(
    () =>
      ownerPool.query(
        "UPDATE enterprise_sso_providers SET live_production_enabled = true WHERE id=$1",
        [sso.id],
      ),
    /check constraint/i,
  );

  const role = await transaction(a.actor.id, (db) =>
    upsertCustomRbacRole(db, a.actor, {
      propertyId: a.propertyId,
      roleCode: "revenue_analyst",
      roleName: "Revenue & Parity Analyst",
      baseRole: "manager",
      permissions: ["revenue.read", "rates.propose", "reports.export"],
    }),
  );
  assert.equal(role.role_code, "revenue_analyst");

  const apiCreated = await transaction(a.actor.id, (db) =>
    createPublicApiClient(db, a.actor, {
      propertyId: a.propertyId,
      clientName: "PMS BI Connector",
      scopes: ["reservations.read", "reports.read"],
      rateLimitRpm: 120,
    }),
  );
  assert.match(apiCreated.oneTimeApiKey, /^sp360_sbx_/);
  const storedHash = (
    await ownerPool.query<{ key_hash: string }>(
      "SELECT key_hash FROM public_api_clients WHERE id=$1",
      [apiCreated.client.id],
    )
  ).rows[0].key_hash;
  assert.equal(storedHash, hashPublicApiKey(apiCreated.oneTimeApiKey));

  const revoked = await transaction(a.actor.id, (db) =>
    revokePublicApiClient(db, a.actor, {
      propertyId: a.propertyId,
      clientId: apiCreated.client.id,
    }),
  );
  assert.equal(revoked.status, "revoked");

  const webhook = await transaction(a.actor.id, (db) =>
    upsertOutboundWebhookEndpoint(db, a.actor, {
      propertyId: a.propertyId,
      endpointName: "Accounting ERP Sink",
      targetUrl: "https://erp.alpha-hotels.example/webhooks/staypunch",
      subscribedEvents: ["folio.posted", "invoice.issued"],
    }),
  );
  assert.equal(webhook.endpoint.live_production_enabled, false);
  assert.equal(webhook.sampleSignature.length, 64);

  // 3. N-05 Franchise Standards, N-06 Fiscalization, N-04 IoT/Smart-Locks, N-07 Immutable Risk Ledger, N-08 Marketplace.
  const standard = await transaction(a.actor.id, (db) =>
    upsertFranchiseBrandStandard(db, a.actor, {
      propertyId: a.propertyId,
      standardCode: "BRAND-STD-01",
      brandName: "Canopy Signature Collection",
      category: "guest_experience",
      policyRules: { welcomeDrinkRequired: true, checkoutCutoff: "11:00" },
      complianceStatus: "compliant",
    }),
  );
  assert.equal(standard.compliance_status, "compliant");

  const fiscal = await transaction(a.actor.id, (db) =>
    upsertRegionalFiscalizationConnector(db, a.actor, {
      propertyId: a.propertyId,
      countryCode: "IN",
      connectorCode: "in_gst_irp_sandbox",
      regimeName: "India GST e-Invoice IRP (Sandbox)",
    }),
  );
  assert.equal(fiscal.live_production_enabled, false);

  const iot = await transaction(a.actor.id, (db) =>
    upsertIotSmartLockBoundary(db, a.actor, {
      propertyId: a.propertyId,
      vendorCode: "assa_abloy_ble_sbx",
      vendorName: "Vostio BLE Mobile Key (Sandbox)",
      deviceKind: "ble_lock",
    }),
  );
  assert.equal(iot.live_production_enabled, false);

  const risk = await transaction(a.actor.id, (db) =>
    recordRiskFraudAssessment(db, a.actor, {
      propertyId: a.propertyId,
      subjectKind: "reservation",
      subjectRef: "RES-2026-991",
      amountMinor: 300_000,
      leadTimeHours: 3,
      isNewGuest: true,
      failedPaymentCount: 2,
      countryMismatch: true,
      identityConsentVerified: false,
    }),
  );
  assert.equal(risk.risk_level, "blocked");
  assert.equal(risk.risk_score, 100);

  // Confirm append-only immutability trigger blocks UPDATE and DELETE even as table owner.
  await assert.rejects(
    () =>
      ownerPool.query(
        "UPDATE risk_fraud_assessments SET risk_score = 0 WHERE id=$1",
        [risk.id],
      ),
    /append-only and immutable/,
  );
  await assert.rejects(
    () =>
      ownerPool.query("DELETE FROM risk_fraud_assessments WHERE id=$1", [
        risk.id,
      ]),
    /append-only and immutable/,
  );

  const app = await transaction(a.actor.id, (db) =>
    upsertMarketplacePartnerApp(db, a.actor, {
      propertyId: a.propertyId,
      appCode: "tally_erp_bridge",
      partnerName: "Tally Accounting Bridge",
      category: "accounting",
      revenueShareBps: 1500,
      certificationStatus: "certified_sandbox",
    }),
  );
  assert.equal(app.live_production_enabled, false);

  // 4. Verify overview & strict cross-tenant RLS isolation.
  const overviewA = await transaction(a.actor.id, (db) =>
    getEnterpriseSecurityApiOverview(db, a.actor.id, a.propertyId),
  );
  assert.ok(overviewA.mfaFactors.length >= 1);
  assert.equal(overviewA.remainingRecoveryCodes, 7);
  assert.equal(overviewA.ssoProviders.length, 1);
  assert.equal(overviewA.customRoles.length, 1);
  assert.equal(overviewA.apiClients.length, 1);
  assert.equal(overviewA.webhooks.length, 1);
  assert.equal(overviewA.franchiseStandards.length, 1);
  assert.equal(overviewA.fiscalConnectors.length, 1);
  assert.equal(overviewA.iotBoundaries.length, 1);
  assert.equal(overviewA.riskAssessments.length, 1);
  assert.equal(overviewA.marketplaceApps.length, 1);

  const overviewB = await transaction(b.actor.id, (db) =>
    getEnterpriseSecurityApiOverview(db, b.actor.id, a.propertyId),
  );
  assert.equal(overviewB.ssoProviders.length, 0);
  assert.equal(overviewB.customRoles.length, 0);
  assert.equal(overviewB.apiClients.length, 0);
  assert.equal(overviewB.webhooks.length, 0);
  assert.equal(overviewB.franchiseStandards.length, 0);
  assert.equal(overviewB.fiscalConnectors.length, 0);
  assert.equal(overviewB.iotBoundaries.length, 0);
  assert.equal(overviewB.riskAssessments.length, 0);
  assert.equal(overviewB.marketplaceApps.length, 0);
});
