# Stage S3 — PMS Operations, Accounting/GST & Reconciled Reporting Implementation Plan

Updated 2026-12-25. Follows the approved [roadmap](roadmap.md), [module roadmap](module-roadmap.json), [requirements register](requirements-register.json), [decision log](decision-log.md) (`D-001`–`D-013`), [Stage S1B plan](s1b-implementation-plan.md), [Stage S2 plan](s2-implementation-plan.md), and [release gates](../release-gates.md).

## 1. Scope & Hard Boundaries

- **Target stage**: Stage S3 — PMS Operations, Accounting & India/Global Tax Billing, and Reconciled Reporting & Analytics (built directly on verified Stage S1B canonical inventory/rates/taxes and verified Stage S2 reservations/folios/night-audit foundations).
- **First-stage modules in S3 scope** (all **39 modules remain `coming_soon`** with zero modules released until individual exit gates and explicit owner release approval pass):
  1. `housekeeping` (#19 — Operations)
  2. `maintenance` (#20 — Operations)
  3. `qr-guest-services` (#24 — Operations)
  4. `accounting-gst` (#26 — Finance)
  5. `reports-analytics` (#4 — Overview)
  - Plus foundation extensions aligned to `dashboard` (#1 real-data rollups), `payments-refunds` (#25 payment links & disputes), `corporate-ledger` (#28 city ledger/split billing foundation), and `subscription-billing` (#38 SaaS billing foundation) without altering their module release state.
- **All 27 preserved Stage S3 requirement IDs**:
  - **Housekeeping, Maintenance & QR Guest Services (`H-01`–`H-07`)**:
    - `H-01`: Housekeeping board, assignments, shifts, inspections and checklists
    - `H-02`: Room clean/dirty/inspected/out-of-service state transitions
    - `H-03`: Guest requests with SLA, priority, escalation and internal comments
    - `H-04`: Maintenance tickets, preventive schedules, asset register and downtime
    - `H-05`: Linen/laundry stock, minibar consumption and replenishment
    - `H-06`: Lost-and-found, incident logs, staff task chat and handover
    - `H-07`: Mobile task execution, photo evidence and offline queue safeguards
  - **Unified Folios, India GST / Global Tax Invoicing, Ledgers & SaaS Billing (`G-01`–`G-12`)**:
    - `G-01`: Unified folio: room, F&B, activity, tax, fees, discounts, adjustments
    - `G-02`: Split bills, multiple payers, corporate billing and city ledger
    - `G-03`: Deposits, pre-authorizations where PSP supports, refunds and partial refunds
    - `G-04`: Payment links, payment reminders, reconciliation and settlement status
    - `G-05`: Chargebacks/disputes with evidence and audit records
    - `G-06`: India GST invoices, credit/debit notes and configurable tax rules
    - `G-07`: GSTIN capture, B2B/B2C distinctions, place-of-supply review and exports
    - `G-08`: Tax rate effective dates, exemptions and tax-on-tax handling where relevant
    - `G-09`: Cash/bank/UPI/card ledger, petty cash, expense and vendor bills
    - `G-10`: AR/AP, receivables aging, agent commissions and payout reconciliation
    - `G-11`: Night audit, accounting journal export and later full accounting module
    - `G-12`: Subscription billing, plan entitlements, trial, invoice and dunning for StayPunch SaaS
  - **Reconciled Dashboards, KPIs, Reports & Lineage (`L-01`–`L-08`)**:
    - `L-01`: Daily manager dashboard and owner multi-property rollups
    - `L-02`: Occupancy, ARR/ADR, RevPAR, net ADR, pickup, pace and forecast
    - `L-03`: Booking sources, cancellations, no-shows, lead time and LOS
    - `L-04`: Channel commissions, payout delays, taxes, payment failures
    - `L-05`: Housekeeping productivity, maintenance SLA, F&B/experience sales
    - `L-06`: Revenue by room type, rate plan, segment, property and date
    - `L-07`: Custom reports, CSV/XLSX export, scheduled email and permission filtering
    - `L-08`: Source-of-truth definitions, reconciled business date and data lineage
- **Explicit Safety Guardrails (`D-003`, `D-010`, `D-011`, `D-012`, `D-013`)**:
  - **Zero live PSP charges or live OTA activation**: Payment links, disputes, and SaaS billing stay strictly behind the provider-agnostic `disabled`/`simulator`/`manual_property` boundary until separate owner approval.
  - **Zero SU or external provider coupling**: Continue Stage S3 autonomously without waiting for SU sandbox credentials; never purchase connectivity services or modify `farmerssonresort.com`.
  - **Global hospitality invariants preserved (`D-010`, `D-011`)**: India GST invoices (GSTIN, CGST+SGST vs IGST place-of-supply, HSN/SAC, credit/debit notes) work cleanly for Indian properties while preserving worldwide per-property tax jurisdictions, IANA timezones, DST-safe business dates, and ISO 4217 integer minor-unit (`bigint`) arithmetic across 0/2/3/4-decimal currencies. Multi-property owner rollups never blindly sum heterogeneous currencies.
  - **Zero fabricated analytics**: Every dashboard metric, KPI, and report derives strictly from real persisted PostgreSQL records with explicit data-lineage metadata and SHA-256 export checksums.
  - **Zero-downtime Hostinger auto-deploy safety**: All SSR reads of new Stage S3 tables guard with `to_regclass('public.<table>') IS NOT NULL` until production S3 migrations are explicitly approved and applied.
  - **All-table RLS & least-privilege grants**: Every new Stage S3 table enables RLS, revokes `PUBLIC`/`anon`/`authenticated`/`service_role`, adds explicit `stay_app` grants in `db/runtime-grants.sql`, registers append-only immutability triggers in `scripts/verify-migration-security.ts`, and passes the full disposable PostgreSQL restore drill.

## 2. S1B & S2 Compatibility Audit for Provider-Independent OTA Connectivity Architecture (`D-013`)

Completed 2026-12-25 across `001_foundation.sql`, `db/migrations/20261214101500_s1b_property_inventory_model.sql`, `20261214102500_s1b_inventory_ledger_holds.sql`, `20261214103500_s1b_rates_restrictions_taxes.sql`, `20261214140000_s2_guest_crm_consent.sql`, `20261214141000_s2_reservations_pms_core.sql`, `20261214142000_s2_folios_payments_refunds.sql`, `lib/s1b/*`, and `lib/s2/*`:

1. **Zero Architectural Blockers in S1B or S2**:
   - Core PMS (`properties`, `room_types`, `inventory_units`, `inventory_unit_links`, `inventory_calendar`, `inventory_holds`, `inventory_movements`, `rate_plans`, `rate_rules`, `rate_restrictions`, `tax_rules`, `guests`, `reservations`, `reservation_rooms`, `folios`, `payment_intents`, `booking_outbox_events`) contains **zero SU-specific or connectivity-vendor-specific coupling**.
   - Canonical reservation identity (`reservations.id` UUID + property-scoped `confirmation_code`), immutable `booking_source` trigger (`prevent_booking_source_mutation`), strict separation of `status` / `payment_status` / `channel_sync_status`, and `UNIQUE(property_id, idempotency_key)` directly satisfy `D-013` items 8 & 9.
   - Row-locked multi-category shared-inventory exclusivity (`lib/s1b/inventory-ledger.ts`, `inventory_unit_links`) and append-only `inventory_movements` already prevent cross-channel double-booking across simultaneous Direct, aggregator, and direct OTA bookings without rebuilding any S1B/S2 logic.
   - Transactional `booking_outbox_events` (`idempotency_key`, `status IN ('pending','dispatched','dead_letter')`, `attempts`) is already provider-agnostic.
2. **Additive Stage S4 Extensions Prepared (Zero Rebuilds Required)**:
   - Foundation `ota_providers` currently lists 4 channels (`booking-com`, `expedia`, `airbnb`, `agoda`) with `CHECK(enabled=false)` safety lock, and `ota_room_mappings` / `ota_rate_mappings` reference `provider_id`. In Stage S4, additive tables will cleanly separate **distribution channel** (`ota_channels`: Booking.com, Agoda, Expedia, Airbnb, MakeMyTrip, Goibibo, TravelPunch360, etc.) from **connectivity provider** (`connectivity_providers`: `direct`, `su_api`, `axisrooms`, `mock`, future providers) and enforce a property-wise + channel-wise routing table (`property_channel_routes` with partial `UNIQUE(property_id, channel_id) WHERE routing_state='active'`) so two providers can never actively sync the same property/OTA pair simultaneously (`D-013` items 5, 7, 8).
   - Stage S4 will add an additive `external_reservation_refs(property_id, channel_id, connectivity_provider_id, external_reservation_id, reservation_id, revision_hash)` mapping table with `UNIQUE(property_id, channel_id, external_reservation_id)` so migrating a property's OTA connection from SU API or AxisRooms to a Direct OTA adapter preserves canonical reservation identity without duplicate reservations (`D-013` items 7, 8, 9).
   - Stage S4 will additively widen outbox coverage for ARI (availability/rates/restrictions) events alongside `booking_outbox_events` while keeping all safety locks (`enabled=false`, `Coming Soon`) intact until provider sandbox certification and explicit owner approval (`D-013` items 11, 12).

## 3. Dependency-Ordered Stage S3 Delivery Slices (4 Bounded PRs)

### Slice S3-1 — Housekeeping Operations, Maintenance Assets/Downtime & Scoped QR Guest Services (`H-01`–`H-07`)

- **Branch**: `feat/s3-housekeeping-maintenance-qr`
- **Database (forward migration `20261225090000_s3_housekeeping_maintenance_qr.sql`)**:
  - Widen `inventory_units.housekeeping_status` CHECK additively to `('clean','dirty','inspected','out_of_service')` (`H-02`).
  - `housekeeping_tasks`: board/shift/staff assignments, checklists (`jsonb`), inspection sign-off, photo evidence metadata (`jsonb`), offline queue idempotency key (`client_operation_id`).
  - `housekeeping_state_history`: **append-only** immutable trigger-enforced room state transition audit (`H-02`).
  - `maintenance_assets`: asset register, serial/category/unit linkage, preventive maintenance interval & next due date (`H-04`).
  - `maintenance_tickets`: reactive & preventive tickets, SLA deadlines, escalation tracking, downtime date range, automatic `inventory_blocks` (`block_id`) creation & release propagating sellability blocks into S1B inventory (`H-04`).
  - `linen_minibar_items` & **append-only** `linen_minibar_movements` (linen/laundry stock, minibar consumption with optional folio charge posting, replenishment, `H-05`).
  - `guest_service_tokens` (SHA-256 token hash scoped strictly to an active `in_house` reservation + single assigned unit) & `guest_service_requests` (SLA, priority, escalation, internal staff comments, task chat/handover, `H-03`, `H-06`, `H-07`).
- **Domain Service**: `lib/s3/operations-service.ts` + workspace API routes + unit (`tests/s3-operations.test.ts`) & PostgreSQL RLS/sellability-propagation/cross-room-isolation tests (`tests/integration/s3-operations.test.ts`).

### Slice S3-2 — Unified Folios, Split Bills, India GST / Global Tax Invoicing, Ledgers & SaaS Billing (`G-01`–`G-12`)

- **Branch**: `feat/s3-accounting-gst-ledgers`
- **Database (forward migration `20261225091000_s3_accounting_gst_ledgers.sql`)**:
  - `corporate_accounts` & `city_ledger_entries` (corporate billing, GSTIN, credit limits, split-payer routing, AR aging, `G-02`, `G-07`, `G-10`).
  - `tax_invoices` & **append-only** `tax_invoice_lines` (sequential fiscal-year invoice numbering, B2B/B2C distinction, GSTIN capture, place-of-supply CGST+SGST vs IGST split alongside global tax jurisdictions, HSN/SAC, exemptions, credit/debit notes referencing original invoice, exact integer minor-unit rounding, `G-01`, `G-06`, `G-07`, `G-08`).
  - `payment_links` (reminder/settlement tracking with live PSP disabled per `D-012`, `G-03`, `G-04`) & `payment_disputes` (chargeback/dispute lifecycle + evidence audit, `G-05`).
  - **Append-only** `cash_bank_ledger_entries` (cash/bank/UPI/card/petty cash, `G-09`), `vendor_expenses` (vendor bills/AP aging, `G-09`, `G-10`), `agent_commissions` (commission accrual & payout reconciliation, `G-10`), and **append-only** `accounting_journal_batches` / `accounting_journal_lines` (double-entry balanced `debit_minor == credit_minor` linked to `night_audit_runs`, `G-11`).
  - `saas_subscription_invoices` & `saas_dunning_events` (StayPunch SaaS plan entitlements, trial, invoice & dunning state machine foundation without live payment collection, `G-12`).
- **Domain Service**: `lib/s3/accounting-gst-service.ts` + workspace API routes + unit (`tests/s3-accounting-gst.test.ts`) & PostgreSQL integration tests (`tests/integration/s3-accounting-gst.test.ts`).

### Slice S3-3 — Reconciled Manager Dashboard, Multi-Property Owner Rollups, KPIs & Lineage Exports (`L-01`–`L-08`)

- **Branch**: `feat/s3-reports-analytics-lineage`
- **Database (forward migration `20261225092000_s3_reports_lineage.sql`)**:
  - `report_definitions` (custom saved reports, permission-filtered presets, schedule metadata without unapproved background mail sending) & **append-only** `report_export_runs` (reconciled business-date window, source-of-truth lineage manifest, row count, SHA-256 export checksum).
- **Domain Service**: `lib/s3/reports-service.ts` (real-data Occupancy/ADR/ARR/RevPAR/Net ADR/pickup/pace, source/cancellation/no-show/lead-time/LOS, commission/tax/payment-failure, housekeeping productivity & maintenance SLA, revenue breakdowns, multi-currency-safe owner rollups, formula-injection-safe CSV & XLSX export builders).
- **Mandatory Tests**: Unit (`tests/s3-reports-kpi.test.ts`) + PostgreSQL integration tests (`tests/integration/s3-reports.test.ts`).

### Slice S3-4 — Operations, Accounting/GST & Reports Workspace UI, Scoped QR Preview & Stage S3 Exit Verification (`H-01`–`H-07`, `G-01`–`G-12`, `L-01`–`L-08`)

- **Branch**: `feat/s3-operations-finance-reports-ui`
- **UI & Routes**:
  - `/app/housekeeping`, `/app/maintenance`, `/app/accounting`, `/app/reports` workspace screens in non-admin sidebar (admin sidebar unchanged) guarded by `to_regclass(...)` for zero-downtime Hostinger auto-deploys.
  - Scoped QR guest service preview `/qr/[token]` (explicit Coming Soon preview, strict active-stay + single-room verification, zero cross-room exposure).
- **Mandatory Tests**: Playwright E2E + responsive (`1440px`, `768px`, `390px`) + axe WCAG 2.1 AA (`tests/e2e/s3-operations-accounting-reports.spec.ts`), full PostgreSQL integration + restore drill, `next build`, and updated `requirements-register.json` / `current-task.md` / `handover.md`.

## 4. Stage S3 Exit Gate Checklist

- [ ] Housekeeping state transitions (`dirty`/`clean`/`inspected`/`out_of_service`), checklists, linen/minibar stock, and offline idempotency verified on PostgreSQL with immutable state history.
- [ ] Maintenance asset downtime automatically blocks & releases S1B inventory sellability with SLA & escalation tracking.
- [ ] QR guest service portal verifies active in-house stay + room scope and exposes zero cross-room data.
- [ ] Split bills, city ledger, India GST B2B/B2C invoices (GSTIN, CGST+SGST vs IGST, credit/debit notes, rounding), cash/bank/expense/AR-AP/commission ledgers, balanced double-entry night-audit journals, disputes, and SaaS billing foundation pass integration & immutability tests.
- [ ] All dashboard KPIs and CSV/XLSX reports reconcile exactly against persisted business-date records with verifiable lineage and multi-currency safety (zero fabricated metrics).
- [ ] All 27 Stage S3 requirements (`G-01`–`G-12`, `H-01`–`H-07`, `L-01`–`L-08`) updated in `requirements-register.json`; all 146 requirement IDs and 39 Coming Soon modules preserved (`release_state='released'` count `0`).
