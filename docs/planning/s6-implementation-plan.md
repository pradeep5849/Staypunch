# Stage S6 Implementation Plan — F&B POS, Spa/Activities, Banquets, Enterprise Security (SSO/MFA) & Public API Foundations

- **Approved Master Roadmap Stage**: `S6` (Hospitality Revenue Extensions, Enterprise Security & Platform Ecosystem)
- **Prerequisite Verified**: Stage S5 production migration (`52478098779`, `138/138` RLS tables, `21` append-only ledgers, `18` applied migrations, `0` live external providers, `39` Coming Soon / `0` released) and live post-migration checks (`52478288867` admin readiness, `52478293509` mailer, `52478297752` SMTP) all green on `main` (`b65c5c5`).
- **Scope Preserved**: All **146 original requirement IDs** (`17` Stage S6 requirements: `I-01`–`I-09`, `N-01`–`N-08`, plus enterprise SSO, RFC 6238 TOTP MFA, granular RBAC, and public API foundations), all **39 planned modules** (`0/39` commercially released; all retain `Coming Soon` commercial locks), and all prior architectural decisions (`D-001`–`D-013`).

---

## Core Architectural Guardrails for Stage S6

1. **Global Currency & Timezone Safety (`D-010`)**: All POS menu prices, kitchen/bar taxes, room-charge postings, activity fees, banquet proposals/deposits/costs, and owner/timeshare statements use exact integer minor units per property ISO 4217 currency. Never sum monetary values across different currencies.
2. **Strict Tenant Isolation & Append-Only Auditability**: Every Stage S6 table enforces PostgreSQL Row-Level Security (`tenant_read` / `tenant_write` via `stay_private.has_property_access`), zero Data API (`anon`/`authenticated`/`service_role`) privileges, least-privilege `stay_app` grants, and database-enforced append-only immutability on financial/audit/stock/risk ledgers.
3. **Fail-Closed External Boundaries**: Enterprise SSO identity providers, outbound webhook deliveries, regional fiscalization connectors, IoT/smart-lock/kiosk hardware interfaces, and certified marketplace partner apps enforce `live_production_enabled = false CHECK(live_production_enabled = false)` at the database level until separate explicit owner approval and partner certification.
4. **Zero-Downtime Hostinger Auto-Deploy Safety**: All SSR queries for Stage S6 tables are guarded by `to_regclass(...)` with explicit `"Stage S6 Database Migration Pending"` notices until separate owner approval is granted for Stage S6 production database migration.

---

## Bounded 4-Slice Execution Sequence

### Slice `S6-1` — F&B Restaurant POS, Kitchen Order Tickets (KOT), QR In-Room Ordering, Meal Plans & Retail Stock (`I-01`–`I-04`, `I-09`)

- **Branch**: `feat/s6-fb-pos-kitchen-retail`
- **Forward-only migration**: `db/migrations/20261229090000_s6_fb_pos_kitchen_retail.sql` (**+9 RLS tables → `147` total; +2 append-only ledgers → `23` total**):
  1. `pos_outlets` (restaurant, bar, in_room_dining, cafe, retail_shop, spa_retail)
  2. `pos_tables` (dining tables/zones/seat capacity)
  3. `pos_menu_items` (F&B menu items & retail SKUs with price_minor, tax_bps, dietary tags, stock_on_hand)
  4. `pos_orders` (dine_in, room_service_qr, takeaway, retail orders with folio charge linkage & meal-plan entitlement linkage)
  5. `pos_order_items` (line items, quantities, taxes, modifiers)
  6. `kitchen_order_tickets` (KOT station routing: kitchen/bar/bakery/pantry + lifecycle state)
  7. `meal_plan_entitlements` (EP/CP/MAP/AP/buffet/package consumption rules & daily allowance tracking)
  8. `pos_stock_movements` (**append-only immutable ledger** for retail/F&B stock receive/sale/waste/adjust)
  9. `pos_audit_events` (**append-only immutable ledger** for KOT fire, discounts, voids, folio postings & reversals)
- **Domain Service (`lib/s6/pos-kitchen-service.ts`)**: POS order intake, menu tax calculation, KOT generation, room-charge posting to `folios`/`folio_line_items` + audited reversal (`I-02`), scoped QR in-room ordering verification (`I-03`), meal-plan consumption enforcement (`I-04`), retail stock movements & outlet-level reporting (`I-09`).

### Slice `S6-2` — Spa & Resort Activities, Resource Conflict Checks, Banquets/Events CRM, BEOs, Concierge & Owner/Timeshare Portal (`I-05`–`I-08`, `N-01`–`N-03`)

- **Branch**: `feat/s6-spa-activities-banquets-owner`
- **Forward-only migration**: `db/migrations/20261229100000_s6_spa_activities_banquets.sql` (**+8 RLS tables → `155` total; +1 append-only ledger → `24` total**):
  1. `activity_resources` (spa rooms, therapists, instructors, equipment, cabanas, transport vehicles)
  2. `activity_bookings` (capacity slots, time-overlap resource conflict prevention, mandatory waiver check, optional folio charge)
  3. `banquet_venues` (halls, lawns, ballrooms, capacity, base rental & per-head catering rates)
  4. `banquet_events` (wedding/event CRM, quotations, proposals, contracts, venue overlap protection, group block linkage, deposits, estimated cost & profitability)
  5. `banquet_event_orders` (BEO setup, AV, menu, timeline & approval)
  6. `concierge_itinerary_items` (parking, vehicle services, airport transfers, guest itinerary)
  7. `owner_portal_accounts` (villa/vacation-rental & timeshare/fractional ownership rules, management fee & owner split bps)
  8. `owner_statements_ledger` (**append-only immutable ledger** of periodic owner/timeshare statements per currency)
- **Domain Service (`lib/s6/activities-banquets-service.ts`)**: Full domain flows + deterministic conflict & profitability calculators + unit & PostgreSQL RLS/immutability integration tests.

### Slice `S6-3` — Enterprise SSO, RFC 6238 TOTP MFA, Custom Granular RBAC, Public API/Webhooks, Franchise Standards, Fiscalization, IoT/Kiosk, Fraud Risk & Marketplace (`N-04`–`N-08` + Enterprise Security & Public API)

- **Branch**: `feat/s6-enterprise-sso-mfa-public-api`
- **Forward-only migration**: `db/migrations/20261229110000_s6_enterprise_sso_mfa_api.sql` (**+9 RLS tables → `164` total; +1 append-only ledger → `25` total**):
  1. `enterprise_sso_providers` (SAML 2.0 / OIDC IdP boundaries with `live_production_enabled = false CHECK`)
  2. `custom_rbac_roles` (granular custom permission matrices per property/organization)
  3. `public_api_clients` (SHA-256 hashed scoped API keys / OAuth2 client boundaries with prefix & rate limits)
  4. `outbound_webhook_endpoints` (AES-256-GCM encrypted webhook signing secret + `live_production_enabled = false CHECK`)
  5. `franchise_brand_standards` (franchise hierarchy standards & central configuration policies, `N-05`)
  6. `regional_fiscalization_connectors` (regional e-invoicing/fiscalization connectors with `live_production_enabled = false CHECK`, `N-06`)
  7. `iot_smart_lock_boundaries` (kiosk/smart-lock/BLE access boundaries with `live_production_enabled = false CHECK`, `N-04`)
  8. `risk_fraud_assessments` (**append-only immutable ledger** of deterministic fraud risk scoring `0..100` & consented identity verification, `N-07`)
  9. `marketplace_partner_apps` (certified integration marketplace catalog & partner revenue-share bps with `live_production_enabled = false CHECK`, `N-08`)
- **Domain Service (`lib/s6/enterprise-security-api-service.ts`)**: Native Node `node:crypto` RFC 6238 TOTP MFA enrollment, verification & 8 single-use hashed recovery codes wired to existing `auth_factors` & `recovery_codes` tables (`003_security_architecture.sql`), plus SSO, custom RBAC, Public API key issuance/verification, HMAC webhooks, franchise standards, fiscalization, IoT/kiosk, fraud risk scoring, and marketplace registry.

### Slice `S6-4` — Stage S6 UI Workbenches, Complete 39-Module Visibility Hub, Screenshots, Progress Report & WCAG 2.1 AA E2E

- **Branch**: `feat/s6-ui-workbenches-visibility-e2e`
- Add zero-downtime `to_regclass`-guarded preview workbenches: `/app/pos`, `/app/activities`, `/app/banquets`, `/app/enterprise`.
- Update `lib/module-visibility.ts` so all **39/39 planned modules** have verified/internal-testing preview access (`0` Not Started) while keeping **0/39 commercially released (`Coming Soon`)**.
- Run full Playwright E2E + responsive (`1440px`/`768px`/`390px`) + WCAG 2.1 AA (`0` axe violations), capture screenshots, and publish an updated 39-module progress report.
- **Hard Stop**: Pause before Stage S6 production database migration for separate explicit owner approval.
