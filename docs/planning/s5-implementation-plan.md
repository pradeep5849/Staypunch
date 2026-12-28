# Stage S5 Implementation Plan — Commercial Intelligence & Guest Growth

- **Approved Master Roadmap Stage**: `S5` (Commercial Intelligence & Guest Growth)
- **Prerequisite Verified**: Stage S4 production migration (`52351735485`, `113/113` RLS tables, `18` append-only ledgers) and live post-migration health checks (`52351981388` admin readiness, `52351985421` mailer, `52351989060` SMTP) all green on `main` (`d1840cd`).
- **Scope Preserved**: All **146 original requirement IDs** (`29` Stage S5 requirements: `F-01`–`F-10`, `J-01`–`J-10`, `K-01`–`K-09`), all **39 planned modules** (`0/39` commercially released; all retain `Coming Soon` commercial locks), and all prior architecture decisions (`D-001`–`D-013`).

---

## Core Architectural Guardrails for Stage S5

1. **Global Currency & Timezone Integrity (`D-010`)**: All revenue KPIs (`ADR`, `RevPAR`, `TRevPAR`, `GOPPAR`, `ROAS`), dynamic pricing caps, loyalty point values, contracted net rates, and campaign metrics operate strictly in integer minor units per property ISO 4217 currency and property-local business date. Never sum monetary values across different currencies.
2. **Fail-Closed External Partner Boundaries**:
   - External WhatsApp Business Solution Providers (BSP), SMS gateways, competitor rate-shopping data vendors, Google Hotel Ads / metasearch partners, GDS contracts, and smart-lock/kiosk hardware vendors are modeled with explicit `live_production_enabled = false CHECK(live_production_enabled = false)` DB locks.
   - Zero unverified external URLs, zero live external sends/purchases, and zero unapproved scraper dependencies. Deterministic sandbox/mock adapters support full end-to-end testing without credentials.
3. **Human-in-the-Loop & Consent Governance**:
   - Dynamic pricing recommendations always carry confidence scores, explainable rationale, hard min/max price guardrails, and explicit approval/override audit trails (never bypassing S1B inventory safety or tenant RLS).
   - Marketing/WhatsApp/SMS/email journeys strictly verify append-only guest consent & opt-out status (`guest_consents`) before enqueuing even sandbox messages.
   - AI chatbot/assistant drafts remain grounded in property-authored `property_knowledge_base` entries with mandatory human handoff triggers and zero hallucinated pricing or unapproved commitments.
4. **Zero-Downtime Hostinger Auto-Deploy Safety**: All SSR workspace queries for Stage S5 tables are guarded by `to_regclass(...)` with explicit pre-migration notices until separate explicit owner approval is granted for Stage S5 production database migration.

---

## Bounded 4-Slice Execution Sequence

### Slice `S5-1` — Revenue Intelligence, Forecasting, Rate Shopping Boundary & Dynamic Pricing (`F-01`–`F-10`)

- **Branch**: `feat/s5-revenue-intelligence-and-dynamic-pricing`
- **Forward-only migration**: `db/migrations/20261228180000_s5_revenue_intelligence.sql`
  - Tables (all tenant RLS, composite FKs, zero Data API privileges):
    1. `revenue_budgets` (monthly/daily budgeted occupancy, ADR, RevPAR, room/non-room revenue, operating expense inputs for TRevPAR/GOPPAR)
    2. `local_demand_events` (holidays, local events, demand multiplier impact overlays for heatmaps)
    3. `competitor_rate_snapshots` (licensed/manual competitor rate parity & shopping records; external scraping disabled)
    4. `dynamic_pricing_rules` (min/max minor-unit caps, occupancy/lead-time/DOW triggers, rate fences, corporate/promo/package guardrails)
    5. `rate_recommendations` (confidence score, explainable AI factor breakdown JSON, recommended vs current rate, approval/rejection/override audit history)
    6. `forecast_backtest_runs` (**append-only immutable ledger** recording forecast accuracy MAE/MAPE, drift alerts, and model lineage)
- **Domain Service (`lib/s5/revenue-intelligence.ts`)**:
  - Reconciled `Occupancy`, `ADR`, `RevPAR`, `TRevPAR`, and `GOPPAR` (when expense/budget inputs exist) from canonical S1B/S2/S3 ledgers (`F-01`).
  - Pickup, booking pace, lead-time, LOS, cancellation & no-show trend analytics (`F-02`).
  - Deterministic demand forecast by date, room type, segment, channel & property (`F-03`) + backtesting & variance alerts (`F-09`).
  - Competitor rate shopping & parity gap monitor (`F-04`) + revenue heatmap with event overlays & budget vs actual (`F-07`).
  - Channel mix, net revenue after commission & acquisition cost (`F-08`) + rate fences, corporate/promo/package profitability (`F-10`).
  - Guardrailed dynamic pricing engine & explainable rate recommendation generator enforcing hard min/max caps and role-based approvals (`F-05`, `F-06`).
- **Tests**: Unit tests (`tests/s5-revenue-intelligence.test.ts`), PostgreSQL RLS & immutability integration tests (`tests/integration/s5-revenue-intelligence.test.ts`), updated `db/runtime-grants.sql` + `scripts/verify-migration-security.ts` + restore drill.

### Slice `S5-2` — Guest Messaging Hub, Consent-Gated Journeys, Reviews, Loyalty & Guardrailed AI Concierge (`J-01`–`J-10`)

- **Branch**: `feat/s5-guest-messaging-loyalty-ai`
- **Forward-only migration**: `db/migrations/20261228183000_s5_guest_growth_messaging_ai.sql`
  - Tables (all tenant RLS, zero Data API privileges, `live_production_enabled = false` DB locks):
    1. `growth_provider_boundaries` (WhatsApp BSP, SMS gateway, AI model provider, kiosk/smart-lock hardware registries with `live_production_enabled = false CHECK`)
    2. `guest_message_templates` (approved WhatsApp/Email/SMS templates with locale & variable schemas)
    3. `guest_journeys` (booking, pre-arrival, during-stay, post-stay trigger rules with strict consent requirement)
    4. `unified_inbox_threads` (permitted OTA, email, WhatsApp, QR/portal thread container with human-handoff state)
    5. `unified_inbox_messages` (**append-only immutable ledger** of inbound/outbound messages & AI drafts)
    6. `guest_reviews_surveys` (post-stay feedback, ratings, sentiment/reputation insights, issue resolution workflow)
    7. `loyalty_programs` & `loyalty_accounts` (tiers, points rules, referral codes, vouchers, member-only rate eligibility)
    8. `loyalty_points_ledger` (**append-only immutable ledger** of earn/redeem/adjust/expire entries)
    9. `property_knowledge_base` (grounded property FAQs, policies, amenities for AI chatbot & reply assistant)
    10. `digital_checkin_submissions` (lawful guest self-service check-in/KYC intake & verification status)
- **Domain Service (`lib/s5/guest-growth-service.ts`)**:
  - Consent-gated template messaging & lifecycle journey execution (sandbox-only; rejects opted-out guests) (`J-01`, `J-02`).
  - Unified inbox threading, guest segmentation, repeat-stay preferences & marketing attribution (`J-03`, `J-04`).
  - Review/survey capture, issue resolution & reputation scorecards (`J-05`).
  - Loyalty points ledger, tier upgrades, referral vouchers & member-only rate quotes (`J-06`).
  - Grounded property-FAQ AI chatbot + AI-assisted reply/translation drafter with deterministic keyword/policy grounding, confidence threshold, and automatic human handoff (`J-07`, `J-08`).
  - Lawful digital check-in/KYC self-service workflow & fail-closed kiosk/smart-lock boundary (`J-09`, `J-10`).
- **Tests**: Unit tests (`tests/s5-guest-growth.test.ts`) & PostgreSQL RLS/immutability/consent integration tests (`tests/integration/s5-guest-growth.test.ts`).

### Slice `S5-3` — Corporate/Agent Contracts, Metasearch/GDS Parity, Campaigns, Website/SEO Builder & Group Sales Pipeline (`K-01`–`K-09`)

- **Branch**: `feat/s5-distribution-growth-seo-sales`
- **Forward-only migration**: `db/migrations/20261228190000_s5_distribution_growth_sales.sql`
  - Tables (all tenant RLS, zero Data API privileges, `live_production_enabled = false` DB locks):
    1. `contracted_partner_rates` (corporate & travel-agent contracted net rates & commission schedules)
    2. `metasearch_feed_profiles` (Google Hotel Ads / free booking links & GDS commercial feed configs with `live_production_enabled = false CHECK`)
    3. `price_parity_checks` (feed accuracy, landing-page price parity & eligibility monitoring)
    4. `marketing_campaigns` (email/coupon campaigns, UTM/Google Ads attribution, ROAS & conversion funnel metrics)
    5. `abandoned_booking_carts` (consent-gated recovery queue & conversion tracking)
    6. `property_website_pages` (hotel website builder, landing pages, JSON-LD `Hotel`/`LodgingBusiness` SEO & AI-search metadata)
    7. `ota_content_localizations` (multi-language room/property copy, channel promotions & content health score)
    8. `group_sales_leads` (group/event sales pipeline stages, projected revenue & sales-team performance)
- **Domain Service (`lib/s5/distribution-growth-service.ts`)**: Full domain services for `K-01`–`K-09` with unit & PostgreSQL integration tests.

### Slice `S5-4` — Commercial Intelligence & Guest Growth UI Workbenches, Visibility Update & WCAG 2.1 AA E2E

- **Branch**: `feat/s5-ui-workbenches-and-e2e`
- New authorized internal preview workbenches (`/app/revenue`, `/app/messaging`, `/app/growth`) wired into `components/workspace.tsx`, `app/app/[[...section]]/page.tsx`, and `lib/module-visibility.ts` (updating all completed S5 modules to `Ready for Internal Testing` while keeping `0/39` commercially released!).
- Zero-downtime `to_regclass(...)` guards + explicit pre-migration notices on all S5 workbenches.
- Full Playwright E2E + responsive (`1440px`, `768px`, `390px`) + WCAG 2.1 AA axe tests (`tests/e2e/s5-commercial-growth.spec.ts`).
- **Exit Gate**: Stop before executing Stage S5 production database migration and present complete Stage S5 verification evidence for separate explicit owner approval.
