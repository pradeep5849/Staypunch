# Stage S1B — Canonical Inventory & Rate Foundations Implementation Plan

Updated 2026-12-14. Follows the approved [roadmap](roadmap.md), [module roadmap](module-roadmap.json), [requirements register](requirements-register.json), [decision log](decision-log.md), and [release gates](../release-gates.md).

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
  - No live direct bookings, guest check-in/out, folios, PSP payments/refunds, GST invoicing, or OTA/channel sync handlers (Stage S2/S3/S4).
  - No modifications to `farmerssonresort.com`, no module activation (`approvedReleases` stays empty), no weakening of existing auth, RLS, or restricted `stay_app` / `stay_mailer` roles.
  - Existing migrations `001`–`003`, `20261114053052_foundation_readiness.sql`, and `20261115232412_smtp_delivery_safety.sql` remain immutable; all schema additions are forward-only SQL migrations with all-table RLS and explicit `stay_app` column/table grants.

## 2. Pilot Property Decisions Needed Before Writing Code

Per [roadmap.md](roadmap.md) and [stage-report.md](stage-report.md), confirm these defaults before implementation so no pilot rules are silently assumed:

1. **Property timezone & currency**: e.g. `Asia/Kolkata` and `INR` (minor-unit integer paise, 2 decimal places).
2. **Inventory unit mix**: Which inventory classes must the pilot support first — physical rooms, pooled room types, dorm beds, whole-villa/whole-property exclusivity, and/or non-room bookable spaces (banquet/activity slots)?
3. **Occupancy & child/extra-bed rules**: Age cutoffs for infant vs child vs adult, max extra beds per room type, and whether child fees are flat or tiered.
4. **Availability hold TTL & overbooking policy**: Default hold expiry (e.g. 10–15 minutes) and whether overbooking defaults to strictly `0` (disallowed unless explicitly authorized per room type + role).
5. **Tax & pricing mode**: Tax-exclusive vs tax-inclusive display, India GST slab behavior for room tariffs (e.g. tariff-band thresholds), and deterministic half-up minor-unit rounding.
6. **Restriction precedence & rate override approval**: Exact precedence order (e.g. Stop Sell / Closed Date > Property/Allotment block > Rate-Plan override > Derived/Seasonal rule > Base rate) and which roles can approve overrides.

_(If you want to start Slice `S1B-1` immediately while finalizing commercial policies #5–#6, `S1B-1` can proceed once #1–#3 are confirmed or approved with standard configurable per-property defaults.)_

## 3. Dependency-Ordered Delivery Slices (4 Bounded PRs)

Each slice ships on its own feature branch with forward migration, RLS + `stay_app` grant updates, unit + real PostgreSQL integration tests (plus Playwright acceptance where UI is added), green `Validate` + `GitGuardian Security Checks`, and explicit owner merge approval.

### Slice S1B-1 — Property Hierarchy, Extended Profile & Distinct Inventory Units (`A-01`–`A-06`, `A-08`–`A-09`)

- **Database (forward migration)**:
  - Extend `properties` with `timezone` (IANA text), `currency` (ISO 4217 3-char), expanded property `type` (`hotel`, `resort`, `homestay`, `hostel`, `villa`, `serviced_apartment`, `other`), `policies` (structured JSONB), `images` metadata table, and localized/custom field metadata (`A-02`, `A-03`, `A-09`).
  - Add tenant-scoped hierarchy tables: `brands`, `buildings`, `floors`, linked to `organizations` / `properties` with composite `(id, property_id)` foreign keys (`A-01`).
  - Extend `room_types` & `rooms` and add distinct `inventory_units` / `inventory_resources` + `inventory_unit_links` (physical rooms, pooled categories, dorm beds, villas, bookable non-room spaces, connecting/combination/whole-property exclusivity links) plus occupancy/accessibility/extra-bed/child attributes (`A-04`, `A-05`, `A-06`).
  - Enable RLS on every new table using `stay_private.has_property_access(property_id)` / `stay_private.is_platform_admin()`, revoke Data API (`anon`/`authenticated`/`service_role`) access, and update `db/runtime-grants.sql` + `scripts/check-database.ts` + `scripts/restore-drill.ts` table reconciliation.
- **Backend & Tests**:
  - Zod-validated domain services and `/api/workspace/*` handlers for hierarchy, property profile/policies/timezone/currency, and unit/resource configuration with verified-email & role enforcement.
  - Real PostgreSQL cross-tenant RLS denial tests, composite-FK cross-property attachment rejection tests, and populated-baseline upgrade test coverage.

### Slice S1B-2 — Canonical Append-Only Inventory Ledger, Blocks & Atomic Holds (`B-01`–`B-04`, `B-10`)

- **Database (forward migration)**:
  - Add `inventory_calendar` (date-level authoritative sellable capacity & version counter per `(property_id, unit_or_pool_id, stay_date)`), `inventory_movements` (immutable append-only ledger: allocation, hold, hold_commit, hold_release, block_ooo, block_oos, block_owner, allotment_set, allotment_release, overbooking_auth), `inventory_holds` (idempotency key, `expires_at`, status state machine, actor/source), `inventory_blocks` (OOO/OOS/maintenance/owner blocks), and `inventory_allotments` (corporate/wholesaler allocations with release dates).
  - Add DB triggers/grants enforcing append-only `inventory_movements` (no `UPDATE`/`DELETE` for `stay_app`) and conflict prevention for exclusivity/combination units (`A-05`, `B-01`–`B-04`, `B-10`).
- **Domain Engine & Concurrency Guarantees**:
  - Atomic PostgreSQL transactions acquiring deterministic ordered row locks on `(property_id, unit_id, stay_date)` across all nights + exclusive parent/child units to prevent deadlocks and overselling.
  - Idempotent hold creation, atomic hold-to-commit transition (interface ready for Stage S2, without enabling live bookings), single-release expiry sweep and explicit cancellation release, and explicit overbooking authorization guardrails.
- **Mandatory Concurrency & Correctness Tests**:
  - Parallel last-room contention test (`Promise.all` N concurrent hold requests against 1 remaining unit) proving **exactly 1 hold succeeds** and N−1 fail cleanly.
  - Exclusive whole-villa vs individual-room conflict concurrency test.
  - Expiry & cancellation idempotency tests proving capacity is released **exactly once** (no double-release inflation).
  - OOO/OOS/maintenance block and allotment release-date tests + cross-tenant RLS denials.

### Slice S1B-3 — Rate Plans, Restrictions, Packages, Taxes & Deterministic Pricing (`B-05`–`B-09`, `B-11`–`B-12`)

- **Database (forward migration)**:
  - Add `rate_plans` (base vs derived/linked parent + offset/multiplier, meal plan, cancellation/deposit policy references, currency), `rate_rules` (date-range base rates, occupancy/extra-adult/child/infant minor-unit integer pricing, weekend/seasonal/holiday/event rules), `rate_restrictions` (min/max stay, CTA/CTD, stop sell, min/max advance booking window, closed dates), `packages` & `package_components`, and `rate_override_requests` (approval audit trail).
  - Add deterministic quote fingerprinting (`version` / hash over inventory calendar version + rate rule version + tax rule version) to support stale-quote invalidation and price revalidation (`B-12`).
- **Deterministic Pricing Service**:
  - Pure, integer minor-unit (`bigint`/safe-integer) pricing calculator with explicit rule precedence, tax-inclusive vs tax-exclusive breakdown, deterministic rounding, and zero floating-point drift (`B-05`–`B-08`, `B-11`).
  - Stale-quote revalidation check proving any concurrent rate, restriction, tax, or inventory mutation invalidates a prior quote cleanly (`B-12`).
- **Mandatory Tests**:
  - Unit & integration property tests covering occupancy/child/extra-bed/meal combinations, derived-plan propagation, seasonal/weekend overlap precedence, min/max stay + CTA/CTD + stop-sell + advance-window denials, tax-inclusive/exclusive minor-unit rounding invariants, and stale-quote invalidation.

### Slice S1B-4 — Property Workspace UI, Onboarding Wizard, Bulk Calendar & Acceptance (`A-07`, `B-08`, S1B Exit Gate)

- **UI (preserving shared olive/forest/ivory design system & Coming Soon gates)**:
  - Extend `/app` Property Setup workspace for hierarchy, timezone/currency, policies, physical units/beds/resources, and guided onboarding wizard + CSV import validation preview (`A-07`).
  - Internal read/configure screens (gated under property owner/manager permissions; operational booking/OTA modules remain `Coming Soon`) for inventory calendar, OOO/OOS/owner blocks, allotments, rate plans, restrictions, bulk calendar/copy-rates, and deterministic rate-quote preview simulator.
- **Validation & Exit Gate**:
  - Full `Validate` suite: `typecheck`, `lint`, `format:check`, unit tests, PostgreSQL integration + concurrency tests, populated-baseline upgrade test, updated backup/restore drill reconciling all new tables, production build, and Playwright desktop/tablet/mobile + axe accessibility tests.
  - Pilot review & sign-off checklist before starting Stage S2 (Direct Booking Engine & PMS Core).

## 4. Stage S1B Exit Criteria

Stage S1B is complete only when:

1. All 4 slices (`S1B-1` through `S1B-4`) pass mandatory `Validate` CI and `GitGuardian Security Checks` and are explicitly approved & merged.
2. Parallel last-room holds yield exactly 1 winner; expiry and cancellation release capacity exactly once; cross-tenant RLS and non-owner role denials pass on every new table.
3. Pricing/tax/restriction outputs are deterministic in minor currency units and stale quotes fail revalidation.
4. Existing foundation auth, Super Admin, Hostinger SMTP, migrations `001`–`005`, restore drill, and all 39 `Coming Soon` module release gates remain intact.
