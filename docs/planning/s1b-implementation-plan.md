# Stage S1B — Canonical Inventory & Rate Foundations Implementation Plan

Updated 2026-12-14. Follows the approved [roadmap](roadmap.md), [module roadmap](module-roadmap.json), [requirements register](requirements-register.json), [decision log](decision-log.md) (including global hospitality directive `D-010`), and [release gates](../release-gates.md).

## 1. Scope & Hard Boundaries

- **Target stage**: Stage S1B — Canonical Inventory & Rate Foundations (prerequisite to Stage S2 Direct Booking / PMS Core and Stage S4 OTA Distribution).
- **Modules in S1B scope** (all **39 modules remain `coming_soon`** with zero modules released until every exit gate and explicit module release approval pass):
  1. `property-setup` (#2 — Overview)
  2. `inventory-management` (#10 — Reservations)
  3. `rate-management` (#15 — Distribution)
- **All 21 preserved Stage S1B requirement IDs**:
  - **Property & Inventory Model (`A-01`–`A-09`)**:
    - `A-01`: Organization/tenant isolation; chain, brand, property, building, floor and room hierarchy
    - `A-02`: Hotel/resort/homestay/hostel/villa/serviced apartment property templates
    - `A-03`: Property profile, policies, address, amenities, images, contacts, timezone and currency
    - `A-04`: Physical room, pooled room type, bed, villa and bookable non-room space inventories
    - `A-05`: Room combinations, connecting rooms, dormitory beds and whole-property exclusivity
    - `A-06`: Room attributes, accessible rooms, occupancy limits, extra beds, child/infant policies
    - `A-07`: Property onboarding wizard, sample data, guided setup and import from CSV/legacy PMS
    - `A-08`: Central owner dashboard and per-property operational access
    - `A-09`: Multi-language labels, property-specific custom fields, templates and forms
  - **Canonical Inventory & Rate Engine (`B-01`–`B-12`)**:
    - `B-01`: Single canonical inventory ledger with date-level sellable capacity and allocations
    - `B-02`: Availability holds with expiry, atomic confirmation, cancellation and release
    - `B-03`: Overbooking protection, controlled authorized overbooking and conflict workflow
    - `B-04`: Out-of-order/out-of-service blocks, maintenance blocks and owner blocks
    - `B-05`: Rate plans, base rates, occupancy pricing, child/extra-person fees, meal plans
    - `B-06`: Derived rates, linked plans, seasonal/weekend/holiday/event pricing
    - `B-07`: Min/max stay, CTA/CTD, stop sell, advance booking windows, closed dates
    - `B-08`: Bulk calendar, copy rates, rule precedence, rate override approvals
    - `B-09`: Packages combining rooms, meals, experiences, transport and activities
    - `B-10`: Inventory allotments, corporate blocks, wholesaler allocations and release dates
    - `B-11`: Tax-inclusive/exclusive price breakdown, rounding and currency precision
    - `B-12`: Availability cache invalidation, stale-quote prevention and price revalidation
- **Explicit non-goals in Stage S1B**:
  - No live direct bookings, guest check-in/out, folios, PSP payments/refunds, fiscal/tax invoicing, or OTA/channel sync handlers (Stage S2/S3/S4).
  - No modifications to `farmerssonresort.com`, no module activation (`approvedReleases` stays empty), no weakening of existing auth, RLS, or restricted `stay_app` / `stay_mailer` roles.
  - Existing migrations `001`–`003`, `20261114053052_foundation_readiness.sql`, and `20261115232412_smtp_delivery_safety.sql` remain immutable; all schema additions are forward-only SQL migrations with all-table RLS and explicit `stay_app` column/table grants.

## 2. Global Multi-Country, Timezone, Currency & Business-Date Architecture (`D-010`)

StayPunch360 is a global hospitality platform from the foundation stage. No single-country defaults (such as hardcoded India/INR/IST/GST defaults) are allowed in global schemas, domain logic, or UI.

1. **Full IANA Timezone & ISO 4217 Currency Support**:
   - Validate property timezones against the full canonical IANA timezone database (e.g., `America/New_York`, `Europe/London`, `Asia/Tokyo`, `Asia/Kolkata`, `Asia/Kathmandu`, `Pacific/Auckland`, `UTC`) with zero country restrictions.
   - Support all active ISO 4217 currencies with **currency-specific minor-unit precision** (`0` decimals such as `JPY`/`KRW`, `2` decimals such as `USD`/`EUR`/`GBP`/`INR`, `3` decimals such as `KWD`/`BHD`/`OMR`/`JOD`). Store monetary values as integer minor units (`bigint`) paired with the property/plan `currency_code` and `minor_unit_exponent` — never floating-point numbers and never an assumed global 2-decimal precision.
2. **Location-Assisted Onboarding With Mandatory Confirmation & Override**:
   - During property onboarding (`A-07`), suggest candidate IANA timezone, ISO 4217 currency, BCP 47 locale, and tax-jurisdiction preset based on the property's selected country/region/location.
   - Suggestions are strictly advisory: onboarding requires explicit user confirmation and supports full manual override to any valid IANA timezone, ISO 4217 currency, BCP 47 locale, or tax jurisdiction before the property becomes operationally active.
3. **Independent Per-Property Configuration**:
   - Every property independently configures and persists:
     - `country_code` (ISO 3166-1 alpha-2) & structured location metadata
     - `timezone` (canonical IANA timezone identifier)
     - `currency_code` (ISO 4217 3-letter uppercase) & `currency_minor_units` (`0`, `2`, `3`, or `4`)
     - `locale` (BCP 47 language/region tag for formatting, labels, and templates)
     - `tax_jurisdiction` (country/subdivision/municipality identifier + configurable jurisdiction-agnostic tax profile: VAT, GST, sales/occupancy/city/resort taxes, flat/percentage/tiered-band, compound or simple, tax-inclusive or tax-exclusive display)
     - `business_date` settings (`current_business_date` `date`, `night_audit_cutoff_time` `time`, `check_in_time` `time`, `check_out_time` `time`, rollover policy)
4. **UTC Instant Storage + DST-Safe Property-Local Operations**:
   - Store all absolute instants (`created_at`, `updated_at`, `expires_at`, audit timestamps, hold deadlines, inventory movement timestamps) as UTC `timestamptz`.
   - Store stay dates, availability calendars, rate/restriction applicability dates, allotments, and night-audit business dates as property-local calendar `date` values (never derived by truncating UTC timestamps).
   - Perform all conversions between UTC instants and property-local wall times/dates using DST-aware IANA timezone arithmetic (handling spring-forward skipped local times, fall-back repeated local times, and non-hour offsets such as `+05:30` / `+05:45`) for booking cutoffs, advance-booking windows, hold deadlines, reporting boundaries, and night-audit rollover.
5. **Heterogeneous Multi-Property Organizations**:
   - A single organization (`organizations`) can own and manage properties across different countries, currencies, tax jurisdictions, locales, and timezones concurrently (`A-01`, `A-08`).
   - All inventory dates, rate plans, packages, taxes, and quotes are strictly scoped to a single property's timezone and currency (cross-currency rate/package composition is rejected).
   - Organization-level owner dashboards display each property's local business date, timezone, and native currency clearly and never aggregate heterogeneous currencies without explicit FX conversion (Stage S3+).

## 3. Remaining Policy Decisions Needed Before Writing Code

Timezone, currency, locale, tax-jurisdiction, and business-date architecture are locked globally by `D-010`. Confirm these remaining domain policy defaults before Slice `S1B-1`/`S1B-3` so no operational rules are silently assumed:

1. **Initial inventory classes to prioritize in `S1B-1`**: Confirm whether Slice `S1B-1` should model all five classes from `A-04`/`A-05` immediately — physical rooms, pooled room types, dormitory beds, whole-villa/whole-property exclusivity, and bookable non-room spaces (banquet/activity slots) — or stage non-room spaces last within `S1B-1`.
2. **Occupancy & child/extra-bed schema**: Confirm configurable per-property age bands (e.g., infant / child / adult cutoffs), max extra beds per room type, and support for both flat and age-tiered child/extra-person fees (`A-06`, `B-05`).
3. **Availability hold TTL & overbooking policy**: Confirm per-property configurable hold expiry (e.g., 10–15 min default) and whether overbooking defaults to strictly `0` unless explicitly authorized per room type + role (`B-02`, `B-03`).
4. **Tax & rounding rules**: Confirm jurisdiction-agnostic tax engine capabilities needed in `S1B-3` (tax-inclusive vs tax-exclusive display, percentage + flat per-night/per-person + tiered tariff-band rules, compound tax support, and per-property configurable rounding mode such as half-up / half-even in currency minor units) (`B-11`).
5. **Restriction precedence & rate override approval**: Confirm default precedence order (e.g., Stop Sell / Closed Date > Property/Allotment block > Approved Rate Override > Seasonal/Event/Weekend rule > Derived plan > Base rate) and which roles (`owner`, `manager`) can approve overrides (`B-07`, `B-08`).

_(Slice `S1B-1` can begin immediately upon explicit task/branch approval using configurable per-property schema defaults for #1–#3, while #4–#5 are finalized before Slice `S1B-3`.)_

## 4. Dependency-Ordered Delivery Slices (4 Bounded PRs)

Each slice ships on its own feature branch with forward migration, RLS + `stay_app` grant updates, unit + real PostgreSQL integration tests (plus Playwright acceptance where UI is added), green `Validate` + `GitGuardian Security Checks`, and explicit owner merge approval.

### Slice S1B-1 — Global Property Configuration, Hierarchy & Distinct Inventory Units (`A-01`–`A-06`, `A-08`–`A-09`)

- **Database (forward migration)**:
  - Add canonical reference/validation support and extend `properties` with `country_code` (ISO 3166-1 alpha-2, nullable until onboarding confirms), `timezone` (validated IANA identifier, nullable until confirmed; no hardcoded single-country default), `currency_code` (validated ISO 4217 3-char uppercase), `currency_minor_units` (`smallint` `0..4`), `locale` (BCP 47), `tax_jurisdiction` (`text`), `tax_config` (`jsonb`), `business_date_settings` (`current_business_date` `date`, `night_audit_cutoff_time` `time`, `check_in_time` `time`, `check_out_time` `time`), `location_confirmed_at` (`timestamptz`), expanded property `type` (`hotel`, `resort`, `homestay`, `hostel`, `villa`, `serviced_apartment`, `other`), `policies` (`jsonb`), `property_images`, and localized/custom field metadata (`A-02`, `A-03`, `A-09`, `D-010`).
  - Add tenant-scoped hierarchy tables: `brands`, `buildings`, `floors`, linked to `organizations` / `properties` with composite `(id, property_id)` foreign keys (`A-01`).
  - Extend `room_types` & `rooms` and add distinct `inventory_units` / `inventory_resources` + `inventory_unit_links` (physical rooms, pooled categories, dorm beds, villas, bookable non-room spaces, connecting/combination/whole-property exclusivity links) plus occupancy/accessibility/extra-bed/child attributes (`A-04`, `A-05`, `A-06`).
  - Enable RLS on every new table using `stay_private.has_property_access(property_id)` / `stay_private.is_platform_admin()`, revoke Data API (`anon`/`authenticated`/`service_role`) access, and update `db/runtime-grants.sql` + `scripts/check-database.ts` + `scripts/restore-drill.ts` table reconciliation.
- **Global Domain Libraries & API**:
  - Canonical IANA timezone validator, ISO 4217 currency + minor-unit registry (`0`/`2`/`3` decimals), BCP 47 locale validator, DST-safe property-local date/business-date utilities, and advisory location-to-(timezone, currency, locale, tax-jurisdiction) suggestion helper requiring explicit confirmation/override.
  - Zod-validated domain services and `/api/workspace/*` handlers for hierarchy, global property configuration, and unit/resource setup with verified-email & role enforcement.
- **Mandatory Tests**:
  - Unit tests covering full IANA timezone validation, DST transitions (spring-forward / fall-back / half-hour & 45-min offsets), 0/2/3-decimal ISO 4217 currencies, and advisory suggestion + manual override.
  - Real PostgreSQL multi-country organization test (e.g., properties in `US`/`America/New_York`/`USD`, `JP`/`Asia/Tokyo`/`JPY`, `KW`/`Asia/Kuwait`/`KWD`, and `GB`/`Europe/London`/`GBP` under one org), cross-tenant RLS denial tests, composite-FK cross-property rejection tests, and populated-baseline upgrade coverage.

### Slice S1B-2 — Canonical Append-Only Inventory Ledger, Blocks & Atomic Holds (`B-01`–`B-04`, `B-10`)

- **Database (forward migration)**:
  - Add `inventory_calendar` (property-local `stay_date` `date`, authoritative sellable capacity & version counter per `(property_id, unit_or_pool_id, stay_date)`), `inventory_movements` (immutable append-only ledger with UTC `created_at` `timestamptz` and property-local `business_date` `date`), `inventory_holds` (idempotency key, UTC `expires_at` `timestamptz`, property-local `check_in_date`/`check_out_date` `date`, status state machine, actor/source), `inventory_blocks` (OOO/OOS/maintenance/owner blocks), and `inventory_allotments` (corporate/wholesaler allocations with property-local release dates & timezone-aware cutoffs).
  - Add DB triggers/grants enforcing append-only `inventory_movements` (no `UPDATE`/`DELETE` for `stay_app`) and conflict prevention for exclusivity/combination units (`A-05`, `B-01`–`B-04`, `B-10`).
- **Domain Engine & Concurrency Guarantees**:
  - Atomic PostgreSQL transactions acquiring deterministic ordered row locks on `(property_id, unit_id, stay_date)` across all nights + exclusive parent/child units to prevent deadlocks and overselling.
  - Idempotent hold creation, atomic hold-to-commit transition (interface ready for Stage S2, without enabling live bookings), single-release expiry sweep using UTC timestamps, property-local business-date night-audit boundary handling, and explicit overbooking authorization guardrails.
- **Mandatory Concurrency & Timezone Tests**:
  - Parallel last-room contention test (`Promise.all` N concurrent hold requests against 1 remaining unit) proving **exactly 1 hold succeeds** and N−1 fail cleanly.
  - Exclusive whole-villa vs individual-room conflict concurrency test.
  - Expiry & cancellation idempotency tests proving capacity is released **exactly once** (no double-release inflation).
  - DST spring-forward / fall-back and multi-timezone business-date cutoff tests + OOO/OOS/allotment + cross-tenant RLS denials.

### Slice S1B-3 — Global Rate Plans, Restrictions, Packages, Configurable Taxes & Deterministic Pricing (`B-05`–`B-09`, `B-11`–`B-12`)

- **Database (forward migration)**:
  - Add `rate_plans` (property-scoped ISO 4217 `currency_code`, base vs derived/linked parent + minor-unit offset or basis-point multiplier, meal plan, cancellation/deposit policy references), `rate_rules` (property-local `start_date`/`end_date` `date`, occupancy/extra-adult/child/infant integer minor-unit pricing, weekend/seasonal/holiday/event rules), `rate_restrictions` (min/max stay, CTA/CTD, stop sell, min/max advance booking window evaluated in property-local timezone, closed dates), `tax_rules` (jurisdiction-agnostic per-property rules: percentage, flat per-night/per-guest/per-stay, tiered tariff bands, compound tax ordering, inclusive vs exclusive mode), `packages` & `package_components`, and `rate_override_requests` (approval audit trail).
  - Add deterministic quote fingerprinting (`version` / hash over inventory calendar version + rate rule version + tax rule version + property currency/timezone) to support stale-quote invalidation and price revalidation (`B-12`).
- **Deterministic Pricing Service**:
  - Pure integer minor-unit (`bigint`/safe-integer) pricing calculator parameterized by ISO 4217 `currency_minor_units` (`0`, `2`, `3` decimals) with explicit rule precedence, jurisdiction-agnostic tax-inclusive vs tax-exclusive breakdown, deterministic rounding, and zero floating-point drift (`B-05`–`B-08`, `B-11`, `D-010`).
  - Reject cross-currency composition between rate plans, packages, overrides, and property currency.
  - Stale-quote revalidation check proving any concurrent rate, restriction, tax, or inventory mutation invalidates a prior quote cleanly (`B-12`).
- **Mandatory Tests**:
  - Unit & integration tests across `0`-decimal (`JPY`), `2`-decimal (`USD`, `EUR`, `INR`), and `3`-decimal (`KWD`) currencies, multiple tax regimes (inclusive VAT, exclusive sales + flat city tax, tiered tariff-band tax, compound taxes), occupancy/child/extra-bed/meal combinations, derived-plan propagation, seasonal/weekend precedence, DST-aware advance-booking windows, CTA/CTD/stop-sell denials, and stale-quote invalidation.

### Slice S1B-4 — Global Property Onboarding Wizard, Multi-Property Workspace UI & Acceptance (`A-07`, `A-08`, `B-08`, S1B Exit Gate)

- **UI (preserving shared olive/forest/ivory design system & Coming Soon gates)**:
  - Extend `/app` Property Setup workspace and guided onboarding wizard (`A-07`): country/location picker that suggests IANA timezone, ISO 4217 currency, BCP 47 locale, and tax-jurisdiction preset, requires explicit manual confirmation, and provides searchable full-catalog overrides plus business-date / night-audit cutoff configuration and CSV import validation preview.
  - Central multi-property owner dashboard (`A-08`) displaying each property's local business date, IANA timezone, and native ISO 4217 currency formatting cleanly across heterogeneous countries (never mixing currencies).
  - Internal read/configure screens (gated under property owner/manager permissions; operational booking/OTA modules remain `Coming Soon`) for inventory calendar, OOO/OOS/owner blocks, allotments, rate plans, restrictions, bulk calendar/copy-rates, and deterministic rate-quote preview simulator.
- **Validation & Exit Gate**:
  - Full `Validate` suite: `typecheck`, `lint`, `format:check`, unit tests, PostgreSQL integration + concurrency + DST + multi-currency tests, populated-baseline upgrade test, updated backup/restore drill reconciling all new tables, production build, and Playwright desktop/tablet/mobile + axe accessibility tests.
  - Pilot review & sign-off checklist before starting Stage S2 (Direct Booking Engine & PMS Core).

## 5. Stage S1B Exit Criteria

Stage S1B is complete only when:

1. All 4 slices (`S1B-1` through `S1B-4`) pass mandatory `Validate` CI and `GitGuardian Security Checks` and are explicitly approved & merged.
2. All IANA timezones and ISO 4217 currencies (`0`/`2`/`3` minor-unit precision) are supported with zero hardcoded single-country global defaults; onboarding suggests from location and requires explicit manual confirmation/override; multi-country organizations operate heterogeneous properties independently.
3. All instants are stored in UTC while booking dates, availability calendars, reporting boundaries, and night-audit dates operate in DST-safe property-local time.
4. Parallel last-room holds yield exactly 1 winner; expiry and cancellation release capacity exactly once; cross-tenant RLS and non-owner role denials pass on every new table.
5. Pricing, configurable multi-jurisdiction tax, and restriction outputs are deterministic in currency-specific minor units and stale quotes fail revalidation.
6. Existing foundation auth, Super Admin, Hostinger SMTP, migrations `001`–`005`, restore drill, and all 39 `Coming Soon` module release gates remain intact.
