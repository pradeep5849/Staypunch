# Dependency-based implementation roadmap

## StayPunch360 Payments — Phased Rollout · 2027-01-02

- **Phase 1 — BYOPG Cashfree (sandbox-ready, live gated D-012):** Real Cashfree PG API adapter, AES-256-GCM encrypted per-property credentials, plug-and-play **Verify & Connect** UI in Settings, guided webhook/domain setup, orders, payment links, refunds, settlement reconciliation, and idempotent webhooks. **Next gate:** owner sandbox credentials for live Cashfree sandbox verification + production migration approval for `20270102140000_payments_byopg_cashfree.sql`.
- **Phase 2 — Embedded Payments Partner (architecture prepared):** `EmbeddedPartnerOnboardingDriver` contract and `property_payment_gateways` columns ready (`integration_mode='embedded_partner'`, `partner_merchant_id`, `partner_kyc_status`) so embedded onboarding activates cleanly after Cashfree partnership approval **without redeveloping Phase 1**. BYOPG stays permanently supported.
- **Separate Track — StayPunch360 SaaS Subscriptions:** Isolated `CashfreeSaasSubscriptionClient` (`CASHFREE_SAAS_*`) with `saas_subscription_invoices` gateway columns, independent of hotel guest payment processing.

## Revised 39-module readiness (Development vs. External Activation) · 2027-01-02

Separating internal development readiness from certification, credentials, commercial activation, and live connectivity:

- **Development Complete — Purely Internal (25 / 39):** Dashboard, Property Setup, Staff & Roles, Reports & Analytics, PMS & Front Desk, Central Reservations, Group Bookings, Guest CRM, Inventory Management, Revenue Management, Rate Management, Dynamic Pricing, Housekeeping, Maintenance, Restaurant POS, Resort Activities, Events & Banquets, QR Guest Services, Accounting & GST, Corporate Ledger, Loyalty & Promotions, Marketing & Reviews, Multi-property, Security & Audit, Settings.
- **Development Complete — Real Remote Sandbox Verified (2 / 39):** **Channel Manager**, **OTA Mapping** _(Channex staging verified: property/room/rate mapping, 500-day availability & restrictions Sections 1–10 with 1,000 room-days / 2,000 plan-days matched, booking revisions/mod/cancel/ACKs, signed staging webhook; Certification: Pending; Commercial activation: Deferred by owner; Live production connectivity: Awaiting activation)_.
- **Development Complete — Local Mock/Sandbox Verified, No Live Provider Yet (12 / 39):** Booking Engine _(pay-at-property & sandbox checkout operational)_, Rate Shopping _(manual snapshots operational)_, Google Hotel Ads, GDS & Wholesalers, Payments & Refunds _(folios, manual cash/bank payments, receipts, invoices & refunds operational)_, OTA Reconciliation _(manual reconciliation operational)_, WhatsApp & Messaging _(consent ledger & templates operational)_, WhatsApp Automation, AI & Automation _(human-in-the-loop drafting operational)_, AI Chatbot _(FAQ concierge operational)_, Integrations & API _(API keys/webhooks/SSO ready)_, Subscription Billing _(plans & SaaS invoices operational)_.
- **Unfinished Development:** **0 / 39**.

## 39-module status reconciliation · 2027-01-02

- **Complete (11):** Dashboard, Property Setup, Staff & Roles, Guest CRM, Inventory Management, Rate Management, Housekeeping, Maintenance, Resort Activities, Events & Banquets, Multi-property.
- **Partial / Internally Built (13):** Reports & Analytics, PMS & Front Desk, Central Reservations, Group Bookings, Revenue Management, Dynamic Pricing, Restaurant POS, QR Guest Services, Accounting & GST, Corporate Ledger, Loyalty & Promotions, Marketing & Reviews, Settings (PR #89 mounts `EmailBrandingPanel` & `CommunicationStatusBadge`).
- **External Dependency / Deferred (14):** Booking Engine (live PSP), Channel Manager, OTA Mapping, Rate Shopping, Google Hotel Ads, GDS & Wholesalers, Payments & Refunds (live PSP), OTA Reconciliation, WhatsApp & Messaging, WhatsApp Automation, AI & Automation, AI Chatbot, Integrations & API, Subscription Billing.
- **Not Verified (1):** Security & Audit (final cross-module prod smoke after PR #89 merge).
- **Pending (0):** All internal code across the 39 modules is implemented.

## D-016 · Hotel-branded email & source-based communication (Phase 1)

Phase 1 audit, D-016 decision record, J-02 amendment, Channex official documentation alignment, and desktop/mobile email template drafts completed. Paused for owner design approval before Phase 2 implementation (template engine, branding settings, missing event producers, reservation communication badges, and internal OTA alerts).

## J-02 · Five-mailbox cutover · 2027-01-01

Five internal inbox deliveries confirmed. Release gate remains restricted queue access, authenticated owner verification and duplicate checks. SMS and WhatsApp remain separate.

## J-02 · Historical Hostinger email review

One bounded Hostinger cron replaces the web timer and manual GitHub dispatcher. Production scheduling and sending remain off pending review.

After code review, validate five authenticated senders, approve the database change, check test inbox headers and verify background processing on Hostinger. Keep production dispatch disabled until approved. [Setup and approval gates](hostinger-mail.md)

## A-08 · Owner operations dashboard

Operational property dashboard in review. Retain separate configuration and portfolio access. No consolidated FX totals, external bank balance claims or native Android work.

## S8b public website review · 2027-01-01

The public site follows #75. Owner review, working connections and provider approval precede marketing. No activation, infrastructure or schema change accompanies the website.

## Channex staging checkpoint · D-013 · BP-T15

[Section 1](https://github.com/pradeep5849/Staypunch/actions/runs/53006907988) matched 3,000 days across two rooms and four plans. Sections 2–10 retain their original evidence. [Three revision GETs](https://github.com/pradeep5849/Staypunch/actions/runs/53014679448) verified Booking ID `5fe8810b-254e-4c7d-87e9-86edca3f55fd` on the INR resort. [Availability-only probe](https://github.com/pradeep5849/Staypunch/actions/runs/53014798421) on November 25, 2027 showed Double BAR and BB both open at four, closed at zero (task `a61230dc-d808-4a3c-9de1-f9bd2ea0ce78`) and open again at four (task `2a3ece97-96b7-4170-9e41-a2a9a8b3da65`). Twin stayed open at eight. No stuck closure observed. Preserve explicit flags and investigate differences at positive inventory.

PR #76 serializes staging calendar edits and dispatches in route order. Independent audit receipts survive transaction rollback. Unknown outcomes require reconciliation before any resend. The Next.js Node worker drains one due item every 15 seconds while running with staging enabled, binding and verified actor configured. PostgreSQL coordinates rolling quotas and Retry-After across workers sharing the database. No production activation, new services or schema changes. Disposable PostgreSQL tests with mocked HTTP cover partial failure, retry ordering and independent revision ACK. The legacy booking list GET was removed.

Pradeep Raj M J is the authorized contact. Section 11 CRS acceptance and formal certification remain open. Channex confirmed the Section 14 scope on January 1, 2027, including discarding masked virtual metadata. See the testing register. No form submission. Do not repeat the full sync or create bookings. Hostinger is the production runtime. Actions is for testing only.

Release requires passing checks and verified Hostinger health. See [certification worksheet](channex-submission.md) and [demonstration checklist](channex-demo.md).

Pending SP-001 password visibility eye icon, SP-002 mobile expandable navigation for all 39 modules and submenus with desktop unchanged, SP-003 optional billing logo and optional Booking Engine property and room photos with no photo requirement for PMS or Channel Manager. Firebase OTP remains deferred.

### Earlier planning record

The consolidated PDF is the primary product baseline. Its stages 0–6 are preserved; Stage 1 is split into S1A (readiness/security/account services) and S1B (inventory/rate correctness). The pasted suggested sequence is guidance, not a replacement for the PDF's operational dependencies. Some modules span several stages: the table marks their first substantive delivery stage, and full acceptance remains in the machine-readable roadmap/register.

| Stage                                                    | Dependency and milestone                                                                                                                   | Acceptance / exit gate                                                                                                                                                                                                                         |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| S0 — Audit and design                                    | Current foundation + source baseline; 39 module / 146 requirement traceability; ADRs and pilot questions                                   | Evidence-based audit, explicit gaps, full mapping, owner/pilot decisions documented; no invented pilot inputs                                                                                                                                  |
| S1A — Foundation readiness (this PR)                     | Existing identity/tenancy/UI; Supabase-compatible PostgreSQL access; email provider boundary; verification/session controls                | Existing suites preserved; Data API/privilege denials tested; token reuse/expiry/isolation tests; provider failure/retry/idempotency tests; restore exercised on disposable DB                                                                 |
| S1B — Inventory and rate foundations                     | S1A + pilot inventory model; distinct room types/units/beds/resources; canonical movement ledger, holds, rate plans/restrictions/precision | Parallel last-room requests yield exactly one hold; expiry/cancel release once; tenant denials; deterministic rates/taxes and stale quote invalidation; pilot review                                                                           |
| S2 — Direct booking and PMS core                         | S1B; guest/consent model; hosted/widget journey; reservation state machine; PSP boundary and folios                                        | Quote → hold → verified payment → confirmation; replay produces one booking/posting; uncertain payments reconcile; modify/cancel/refund tests; Farmers Son Resort integration design only until separately authorized                          |
| S3 — PMS operations and India billing                    | S2; business date/immutable day-close; housekeeping/maintenance; guest service and operational reports                                     | Pilot full stay lifecycle, room move history, clean/dirty states, tax/invoice review and reconciled reports; no fabricated analytics                                                                                                           |
| S4 — Distribution                                        | S1B/S2; OTA mapping; event outbox/dedupe/retries/DLQ; versioned integration contracts                                                      | Each provider approval + sandbox certification; out-of-order/duplicate/cancel tests; outage alert/replay/reconciliation; no unauthorized live connectivity                                                                                     |
| S5 — Commercial intelligence and guest growth            | Reliable S2–S4 data, licensed market sources, consent and partner approvals                                                                | Accurate/backtested forecasts, guardrails, Google feed parity, opt-out/consent tests and loyalty/attribution reconciliation                                                                                                                    |
| S6 — Expansion and enterprise                            | Stabilized operations/finance/integration contracts; resource scheduling; chain access and localization                                    | Separate UAT per module; folio/ledger reconciliation; AI evaluation/human handoff; privacy/legal/hardware/provider sign-off where applicable                                                                                                   |
| S7 — Functional audit remediation & security             | S1A–S6 live in production; 18-step hotel lifecycle audit; 207-resource API-to-UI coverage; mandatory TOTP MFA & custom RBAC                | Zero occupancy double-charging; full interactive Booking Engine; printable GST invoices; custom RBAC & MFA enforced; S7 production DB migration (`52674870890`) verified at 164/164 RLS tables & 22 migrations                                 |
| S8 (Phases 2–7) — Regular frontend & Blueprint hardening | S7 production verified; Phase 2 regular availability (PR #69); 19-page Gemini Technical Blueprint gap register (`BP-T01`–`BP-T15`)         | All 39 modules accessible in regular workspace with 14 external integrations strictly fail-closed; coalesced 500–730d ARI outbox + 8 Channex cert tests; India GST-cliff & Specified Premises; Form III; DPDP 2025 readiness                   |
| S8b — Commercial Hospitality SaaS Public Website         | S8 complete; zero backend/DB/auth changes; customer-facing public catalogue (`lib/catalogue.ts`) & visual refresh (PR #75)                 | Zero internal dev/sandbox/disabled badges on all 19 public routes; all 14 capabilities & 39 modules cleanly presented; honest upcoming partner integration copy; responsive `1440/768/390px` & WCAG 2.1 AA; all auth/RBAC/MFA suites preserved |

Per **D-014**, all 25 core internal hospitality modules are available in the regular workspace on the temporary staging domain, and all 14 external-integration-bound modules provide full configuration and sandbox management while keeping live external operations disabled until contracted, certified and explicitly approved.

## All 39 modules

Full module-specific acceptance criteria are in `module-roadmap.json`. Original 146 requirements plus 15 traceable technical blueprint requirements (`BP-T01`–`BP-T15`, 161 total) are in `requirements-register.json`.

| #   | Approved module      | First stage | Depends on                                                         | Workspace Availability |
| --- | -------------------- | ----------- | ------------------------------------------------------------------ | ---------------------- |
| 1   | Dashboard            | S1A         | Existing foundation                                                | Available              |
| 2   | Property Setup       | S1B         | foundation-identity                                                | Available              |
| 3   | Staff & Roles        | S1A         | foundation-tenancy                                                 | Available              |
| 4   | Reports & Analytics  | S3          | pms-front-desk, accounting-gst                                     | Available              |
| 5   | Booking Engine       | S2          | inventory-management, rate-management, property-setup              | Partial (Live PSP Off) |
| 6   | PMS & Front Desk     | S2          | inventory-management, rate-management                              | Available              |
| 7   | Central Reservations | S2          | pms-front-desk                                                     | Available              |
| 8   | Group Bookings       | S2          | inventory-management, pms-front-desk                               | Available              |
| 9   | Guest CRM            | S2          | pms-front-desk                                                     | Available              |
| 10  | Inventory Management | S1B         | property-setup, staff-roles                                        | Available              |
| 11  | Channel Manager      | S4          | inventory-management, rate-management, pms-front-desk, ota-mapping | Partial (Live OTA Off) |
| 12  | OTA Mapping          | S4          | property-setup, inventory-management, rate-management              | Partial (Live OTA Off) |
| 13  | Revenue Management   | S5          | reports-analytics, rate-management                                 | Available              |
| 14  | Rate Shopping        | S5          | integrations-api                                                   | Partial (Feed Off)     |
| 15  | Rate Management      | S1B         | inventory-management, property-setup                               | Available              |
| 16  | Dynamic Pricing      | S5          | revenue-management, rate-management                                | Available              |
| 17  | Google Hotel Ads     | S5          | booking-engine, rate-management                                    | Partial (Feed Off)     |
| 18  | GDS & Wholesalers    | S4          | channel-manager                                                    | Partial (Live GDS Off) |
| 19  | Housekeeping         | S3          | pms-front-desk                                                     | Available              |
| 20  | Maintenance          | S3          | inventory-management                                               | Available              |
| 21  | Restaurant POS       | S6          | payments-refunds, accounting-gst                                   | Available              |
| 22  | Resort Activities    | S6          | inventory-management, payments-refunds                             | Available              |
| 23  | Events & Banquets    | S6          | group-bookings, payments-refunds                                   | Available              |
| 24  | QR Guest Services    | S3          | guest-crm, pms-front-desk                                          | Available              |
| 25  | Payments & Refunds   | S2          | inventory-management, pms-front-desk                               | Partial (Live PSP Off) |
| 26  | Accounting & GST     | S3          | payments-refunds, pms-front-desk                                   | Available              |
| 27  | OTA Reconciliation   | S4          | channel-manager, payments-refunds                                  | Partial (Feed Off)     |
| 28  | Corporate Ledger     | S6          | accounting-gst                                                     | Available              |
| 29  | WhatsApp & Messaging | S5          | guest-crm, integrations-api                                        | Partial (Live BSP Off) |
| 30  | WhatsApp Automation  | S5          | whatsapp-messaging                                                 | Partial (Live BSP Off) |
| 31  | AI & Automation      | S6          | integrations-api, reports-analytics                                | Partial (Ext AI Off)   |
| 32  | AI Chatbot           | S6          | guest-crm, integrations-api                                        | Partial (Ext AI Off)   |
| 33  | Loyalty & Promotions | S5          | guest-crm, rate-management                                         | Available              |
| 34  | Marketing & Reviews  | S5          | guest-crm, booking-engine                                          | Available              |
| 35  | Multi-property       | S6          | property-setup, staff-roles, reports-analytics                     | Available              |
| 36  | Integrations & API   | S4          | foundation-security                                                | Partial (Ext IoT Off)  |
| 37  | Security & Audit     | S1A         | Existing foundation                                                | Available              |
| 38  | Subscription Billing | S6          | payments-refunds, security-audit                                   | Partial (Checkout Off) |
| 39  | Settings             | S1A         | Existing foundation                                                | Available              |

## External & regulatory dependencies before commercial production launch

1. **Hostinger hPanel runtime secret**: Owner to set `STAYPUNCH_CREDENTIAL_ENCRYPTION_KEY` (`openssl rand -hex 32`) in Hostinger hPanel Node.js environment variables (Hostinger MCP is not connected in VM).
2. **External provider contracts & certifications**: Channex / Su by STAAH / direct OTA sandbox certification, Razorpay/Cashfree written tariffs & India data residency, WhatsApp BSP onboarding, Google Travel Partner Program, GDS contracts.
3. **Authoritative legal & CA sign-off**: Indian Chartered Accountant verification of Notification No. 15/2025-CT(R), Notification No. 06/2026-CT(R), IGST Section 12(3), B2B 5% ITC handling, and >₹5 crore e-invoicing; Indian legal counsel verification of DPDP Rules 2025 notices, processor DPAs, and 6h/72h breach runbook ahead of 12 May 2027; live FRRO `indianfrro.gov.in/formIII/` screen verification & Nepal/Bhutan local FRRO guidance.
4. **Pilot property discovery**: Farmers Son Resort real room count, room types, prior-FY peak tariff (Specified Premises check), GSTIN, turnover band, live OTA mix, and cancellation policies.

Booking lifecycle design remains SEARCH → QUOTE → HOLD → PAYMENT INTENT (if required) → VERIFIED PROVIDER EVENT → CONFIRM/INVENTORY COMMIT → OUTBOX → CHANNEL RECONCILIATION. Separate reservation, payment and sync states; immutable booking source, audit transitions and pending-reconciliation for uncertainty.
