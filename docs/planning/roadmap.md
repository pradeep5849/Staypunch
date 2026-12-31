# Dependency-based implementation roadmap

## Channex staging checkpoint · D-013 · BP-T15

Keep PR #76 in draft. [Staging lifecycle](https://github.com/pradeep5849/Staypunch/actions/runs/52791373835) verified arrival minimum 2, breakfast stop-sell, synthetic booking creation, modification, cancellation, duplicate rejection, commit before acknowledgement and three revision acknowledgements. [Partial acceptance](https://github.com/pradeep5849/Staypunch/actions/runs/52791705050) verified an HTTP 200 response with a rejected row. Reuse the [pinned UUIDs](../../scripts/channex-fixtures.json). Do not provision again or replay the cancelled booking. No formal approval. The [staff calendar run](https://github.com/pradeep5849/Staypunch/actions/runs/52799125777) returned 11 tasks. Sections 2–10 matched. Section 1 remains open after [GET reconciliation](https://github.com/pradeep5849/Staypunch/actions/runs/52799712025) found eight missing plan-days and two stop-sell differences at zero availability. Use the [Section 1 recovery preflight](testing-register.md#section-1-recovery-preflight) only after 2026-12-31 17:10:08 UTC. Do not replay sections 2–10. Signed webhook delivery, retry, deduplication and revision ACK passed in [52800614909](https://github.com/pradeep5849/Staypunch/actions/runs/52800614909). The temporary webhook and signing key were removed. Follow the [submission checklist](testing-register.md#certification-submission-checklist) for callback evidence and provider review. [Section 14](testing-register.md#section-14-payment-architecture-and-pci-evidence) records hotel-owned direct collection and settlement, OTA-specific arrangements, no platform custody, separate SaaS billing and no card or VCC access. Cashfree is an example hotel gateway. No PCI certification or exemption claimed. Confirm no-card settings with Channex and applicable obligations with the acquirer. Actions is for testing only. Production belongs on Hostinger and remains disabled. See [testing evidence](testing-register.md).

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
