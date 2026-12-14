# Stage S2 — Direct Booking and PMS Core Implementation Plan

Updated 2026-12-14. Follows the approved [roadmap](roadmap.md), [module roadmap](module-roadmap.json), [requirements register](requirements-register.json), [decision log](decision-log.md) (`D-001`–`D-012`), [Stage S1B plan](s1b-implementation-plan.md), and [release gates](../release-gates.md).

## 1. Scope & Hard Boundaries

- **Target stage**: Stage S2 — Direct Booking and PMS Core (built directly on verified Stage S1B canonical inventory, exclusivity locking, and deterministic rate/tax foundations).
- **First-stage modules in S2 scope** (all **39 modules remain `coming_soon`** with zero modules released until individual exit gates and explicit release approval pass):
  1. `booking-engine` (#5 — Reservations)
  2. `pms-front-desk` (#6 — Reservations)
  3. `central-reservations` (#7 — Reservations)
  4. `group-bookings` (#8 — Reservations)
  5. `guest-crm` (#9 — Reservations)
  6. `payments-refunds` (#25 — Finance)
- **All 26 preserved Stage S2 requirement IDs**:
  - **Direct Booking Engine & Payments (`C-01`–`C-12`)**:
    - `C-01`: Embeddable booking widget and hosted white-label property booking page
    - `C-02`: Responsive search: dates, rooms, guests, room/rate comparison and upsells
    - `C-03`: Real-time availability/price recheck before payment and booking commit
    - `C-04`: Guest details, policies, consent, promo codes, vouchers, gift cards
    - `C-05`: Partial/full deposits, pay-at-property, UPI/cards/netbanking via PSP
    - `C-06`: Payment success, failure, timeout, webhook and duplicate-callback handling
    - `C-07`: Booking confirmation with reference, invoice/receipt, cancellation terms
    - `C-08`: Self-service modify/cancel requests and refund eligibility calculations
    - `C-09`: Google Analytics/Ads conversion events, campaign UTM and attribution
    - `C-10`: Multi-language/multi-currency display with actual settlement currency clarity
    - `C-11`: Website builder, social booking links, SEO and mobile speed fundamentals
    - `C-12`: Member rates, loyalty redemption, referral codes and abandoned booking recovery
  - **PMS Core, Front Desk, CRS, Group Bookings & Guest CRM (`D-01`–`D-14`)**:
    - `D-01`: Reservation calendar/room diary, drag-and-drop with validation
    - `D-02`: Walk-in, phone, agent, group, corporate, OTA and direct reservations
    - `D-03`: Booking lifecycle: tentative, held, confirmed, in-house, checked-out, cancelled, no-show
    - `D-04`: Check-in/check-out, early/late charges, room move, upgrade and extension
    - `D-05`: Room assignment suggestions, housekeeping status, clean/dirty/inspected
    - `D-06`: Multi-room, shared-room, linked and split-stay reservations
    - `D-07`: Guest profiles, duplicate detection, preferences, consent and stay history
    - `D-08`: Group check-in/out, rooming lists, room blocks, pickup and attrition
    - `D-09`: Waitlist, cancellation reinstatement and deposit deadline auto-release
    - `D-10`: Day-use/hourly stay, long stay, complimentary and house-use bookings
    - `D-11`: Front-desk shift handover, cash drawer, lost-and-found and guest incidents
    - `D-12`: Guest registration cards, configurable forms and document printing
    - `D-13`: Night audit, business date, cashier close and immutable day-close history
    - `D-14`: Central reservations across properties with permission-based transfers
- **Canonical Lifecycle Invariant (`roadmap.md`)**:
  - `SEARCH → QUOTE → HOLD → PAYMENT INTENT (if required) → VERIFIED PROVIDER EVENT → CONFIRM/INVENTORY COMMIT → OUTBOX → CHANNEL RECONCILIATION`
  - Reservation status, payment status, and channel sync status remain strictly separated.
  - `booking_source` is immutable after creation; every state change, room move, and financial posting is recorded in append-only immutable audit/ledger tables.
  - Uncertain payment/provider states transition explicitly to `pending_reconciliation` (never silently confirmed or silently discarded).
- **Explicit Non-Goals & Safety Guardrails (`D-003`, `D-010`, `D-011`, `D-012`)**:
  - **No live PSP charges or live PSP secrets**: Payment integration uses a strict provider-agnostic adapter boundary defaulting to `disabled` in production and deterministic `simulator` only in tests/non-production preview. Live Razorpay/Stripe/Adyen credentials require separate owner provider approval.
  - **No modifications to `farmerssonresort.com`**: Farmers Son Resort booking integration is documented as architecture/design only until separately authorized.
  - **No live OTA/channel activation**: Outbox events (`booking_outbox_events`) are persisted durably for Stage S4 Channel Manager consumption, with zero live OTA sync enabled.
  - **Global hospitality invariants preserved (`D-010`, `D-011`)**: Full IANA timezone + DST-safe property-local stay/business dates, UTC `timestamptz` instants, all ISO 4217 currencies with 0/2/3/4 minor-unit integer (`bigint`) arithmetic, cross-category shared-inventory exclusivity, and heterogeneous multi-country organizations.
  - **Zero-downtime Hostinger auto-deploy safety**: All SSR reads of new Stage S2 tables guard with `to_regclass('public.<table>') IS NOT NULL` until production migrations are applied.
  - **All-table RLS & least-privilege grants**: Every new Stage S2 table enables RLS, revokes `PUBLIC`/`anon`/`authenticated`/`service_role`, adds explicit `stay_app` grants in `db/runtime-grants.sql`, and registers in `scripts/check-database.ts` and `scripts/verify-migration-security.ts`.

## 2. Dependency-Ordered Delivery Slices (4 Bounded PRs)

### Slice S2-1 — Guest CRM, Privacy/Consent Ledger, Deduplication, Registration Cards & Promo Codes (`D-07`, `D-12`, `C-04`, `C-12` foundation)

- **Branch**: `feat/s2-guest-crm-consent`
- **Database (forward migration `20261214140000_s2_guest_crm_consent.sql`)**:
  - `guests`: organization-scoped guest profile with normalized email/phone lookup columns, preferences (`jsonb`), VIP tier, retention metadata, anonymization timestamp, and non-destructive merge pointer (`merged_into_guest_id`).
  - `guest_consents`: immutable append-only consent audit table (`prevent_consent_mutation()` trigger + revoked `UPDATE`/`DELETE` for `stay_app`) capturing policy version, channel, grant/revocation state, and UTC timestamp.
  - `guest_notes`: scoped operational/VIP/allergy/incident notes.
  - `registration_card_templates` & `guest_registration_cards`: configurable per-property registration forms and printable snapshots (`D-12`).
  - `promo_codes`: property-scoped promotional codes, vouchers, gift cards, referral codes, and member-rate codes (`C-04`, `C-12`) with ISO 4217 minor-unit balances/discounts and validity dates.
- **Domain Service**: `lib/s2/guest-crm.ts` (profile CRUD, duplicate candidate scoring, transactional non-destructive merge, append-only consent capture/query, registration card generation, promo/voucher validation).
- **Mandatory Tests**: Unit tests (`tests/s2-guest-crm.test.ts`) + PostgreSQL integration tests (`tests/integration/s2-guest-crm.test.ts`: duplicate detection, merge lineage, append-only consent immutability, multi-property org isolation, cross-tenant RLS denial, promo/voucher boundaries).

### Slice S2-2 — Canonical Reservation State Machine, Stay Lifecycle, Groups, Waitlist, Front Desk & CRS (`D-01`–`D-06`, `D-08`–`D-11`, `D-13`–`D-14`, `C-03`, `C-07`, `C-08`)

- **Branch**: `feat/s2-reservations-pms-core`
- **Database (forward migration `20261214141000_s2_reservations_pms_core.sql`)**:
  - Extend `inventory_movements` movement/reference constraints additively for reservation lifecycle & room moves while keeping append-only immutability intact.
  - Add `housekeeping_status` (`clean | dirty | inspected`) to `inventory_units` (`D-05`).
  - `group_bookings`, `reservations` (with immutable `booking_source` trigger, separate `status` / `payment_status` / `channel_sync_status`, idempotency key, quote fingerprint, attribution metadata, policy snapshot), `reservation_rooms`, `reservation_guests`, append-only `reservation_status_history` (trigger-enforced), `waitlist_entries`, `front_desk_shifts`, `front_desk_incidents`, `lost_and_found_items`, and append-only `night_audit_runs` (`D-13`).
- **Domain Engine**: `lib/s2/reservation-service.ts`
  - Quote revalidation (`C-03`) + atomic S1B inventory hold/commit respecting cross-category exclusivity (`D-011`).
  - Full lifecycle transitions (`tentative`, `held`, `confirmed`, `in_house`, `checked_out`, `cancelled`, `no_show`), modification/extension with repricing, deterministic cancellation-policy refund eligibility (`C-08`), reinstatement (`D-09`), deposit-deadline expiry sweep, room assignment suggestions (`D-05`), atomic room move/upgrade with immutable history (`D-04`), multi-room/split-stay/day-use/complimentary/house-use support (`D-06`, `D-10`), group blocks/rooming lists/pickup/attrition (`D-08`), shift handover (`D-11`), immutable night-audit day-close rolling `properties.current_business_date` (`D-13`, `D-010`), and permission-checked cross-property CRS transfers (`D-14`).
- **Mandatory Tests**: Unit tests + PostgreSQL integration & concurrency tests (`tests/integration/s2-reservations-pms.test.ts`: 10-way parallel last-room booking contention, shared-villa vs suite reservation race, idempotent replay, single-release cancel/modify inventory conservation, CRS transfer permission denials, immutable booking source & status history, night audit rollover, tenant RLS).

### Slice S2-3 — Folios, Append-Only Financial Postings, Provider-Agnostic PSP Boundary & Reconciliation (`C-05`, `C-06`, `C-08`, `C-10`, `payments-refunds` #25)

- **Branch**: `feat/s2-folios-payments-refunds`
- **Database (forward migration `20261214142000_s2_folios_payments_refunds.sql`)**:
  - `folios`, append-only `folio_line_items` (trigger-enforced immutability + revoked `UPDATE`/`DELETE` for `stay_app`), `payment_intents` (display-vs-settlement currency clarity `C-10`, idempotency key), append-only `payment_events` (`UNIQUE(property_id, provider, provider_event_id)`), `refunds`, and `booking_outbox_events`.
- **Domain Engine**: `lib/s2/payments-folio.ts`
  - Provider-agnostic `PaymentProviderAdapter` interface (`disabled` default in production; `simulator` for automated testing/staging only — zero live charges).
  - Constant-time HMAC-SHA256 webhook verification, replay-safe event ingestion (duplicate callbacks produce exactly 1 folio posting + 1 confirmation), timeout/uncertainty transition to `pending_reconciliation`, explicit reconciliation resolution, partial/full refunds with over-refund prevention, and durable outbox emission.
- **Mandatory Tests**: Unit tests + PostgreSQL integration tests (`tests/integration/s2-payments-folios.test.ts`: full `Quote → Hold → Payment Intent → Verified Event → Confirm/Commit → Outbox`, 10x duplicate webhook replay, bad signature denial, timeout → `pending_reconciliation` → reconciliation, partial/full/over-refund boundaries, append-only folio immutability, 0/2/3-decimal currencies, tenant RLS).

### Slice S2-4 — Direct Booking Preview/Widget, PMS Front Desk / CRS / Guest CRM UI & Stage S2 Exit Verification (`C-01`, `C-02`, `C-09`–`C-12`, `D-01`, `D-12`, S2 Exit Gate)

- **Branch**: `feat/s2-booking-pms-ui`
- **UI & API**:
  - Hosted white-label booking preview route `/book/[slug]` (explicitly labeled Preview / Coming Soon with live payments disabled) + embeddable widget snippet generator (`C-01`, `C-11`), responsive search/comparison/upsells (`C-02`), multi-currency display with settlement currency disclosure (`C-10`), UTM/referral/promo capture (`C-04`, `C-09`, `C-12`), and self-service confirmation/modify/cancel eligibility flow (`C-07`, `C-08`).
  - `/app/reservations`, `/app/guests`, `/app/front-desk` workspace foundation screens guarded by `to_regclass(...)`: room diary/calendar (`D-01`), lifecycle actions, guest CRM + dedupe + registration card print view (`D-07`, `D-12`), group blocks & shift handover & night-audit close (`D-08`, `D-11`, `D-13`), folio & payment reconciliation panel, and CRS multi-property reservation view (`D-14`).
  - Design-only documentation for Farmers Son Resort integration (`docs/planning/farmers-son-resort-integration-design.md`; zero changes to `farmerssonresort.com`).
- **Mandatory Tests**: Playwright E2E + responsive (`1440px`, `768px`, `390px`) + axe WCAG 2.1 AA (`tests/e2e/s2-booking-pms.spec.ts`), full PostgreSQL integration + concurrency suite, full `db:restore-drill`, `next build`, and updated `requirements-register.json` / `current-task.md` / `handover.md`.

## 3. Stage S2 Exit Gate Checklist

- [ ] `Quote → Hold → Verified Payment Event → Confirmation/Inventory Commit → Outbox` verified end-to-end on real PostgreSQL.
- [ ] Duplicate callback/webhook replay produces exactly 1 booking and 1 folio posting; uncertain/timed-out payments enter `pending_reconciliation` and reconcile cleanly.
- [ ] Parallel last-room & cross-category exclusive booking races yield exactly 1 confirmed reservation; modify/cancel/refund/reinstatement conserve inventory and folio balances with integer minor-unit precision across 0/2/3-decimal currencies.
- [ ] All 26 Stage S2 requirements (`C-01`–`C-12`, `D-01`–`D-14`) updated with concrete test evidence in `requirements-register.json`; all 146 requirement IDs and 39 Coming Soon modules preserved (`release_state='released'` count `0`).
- [ ] Responsive (`1440px`, `768px`, `390px`) + WCAG 2.1 AA Playwright acceptance, full `db:restore-drill`, `Validate`, and `GitGuardian Security Checks` green on `main`.
