# Current task — agent entry point

Updated 2026-12-14. Read this with [handover](handover.md), [decisions](decision-log.md), [roadmap](roadmap.md), [Stage S1B plan](s1b-implementation-plan.md), [Stage S2 plan](s2-implementation-plan.md), [source baseline](source-baseline.md), [requirements register](requirements-register.json) and [module roadmap](module-roadmap.json).

Current focus: **Stage S1B EXIT VERIFIED IN PRODUCTION — Starting Stage S2 (Direct Booking & PMS Core, Slices `S2-1`–`S2-4`)**.

Reconciled live GitHub & production status (`main` at `f1232b3`, PRs #19–#31 merged; Issue #11 closed 2026-12-13):

- **Verified on production (Foundation + Hostinger SMTP Steps 1–6 + Stage S1B COMPLETE)**:
  - Super Admin & DB foundation: migrations 001–003 + `20261114053052_foundation_readiness.sql` (`43615001524`), one-time Super Admin bootstrap (`43616393604`), restricted `stay_app`/`stay_mailer` role provisioning (`43672387078`), `stay_app` password rotation (`43759478839`). Issue #11 closed.
  - **Hostinger SMTP Steps 1–6 COMPLETE**: TLS/auth verify (`49120579027`, re-verified `49292003963`), controlled Gmail test with SPF/DKIM/DMARC PASS (`49121573263`), safety migration (`49132577577`), unified password-derived `stay_mailer` check (`49231490869`, re-verified `49291999003`), controlled live auth email delivery (`49236747646`, `49236973555`, `49240591344`). `EMAIL_SENDING_ENABLED=true` remains active for manual bounded batches (`D-008`; no automatic schedule).
  - **Stage S1B Production Migrations, Grants & Exit Verification COMPLETE (2026-12-14)**:
    - PR #25 (`S1B-1`), PR #26 (`S1B-2`), PR #27 (`S1B-3`), PR #29 (`S1B-4`), PR #30 (cross-category multi-OTA shared-inventory exclusivity hardening), and PR #31 (migration workflow grants + post-migration security verification) all merged on green `Validate` + `GitGuardian`.
    - Production migration & grants (`manual-database-migrate.yml`, run `49294420980`): **PASSED** — applied all 3 Stage S1B migrations (`20261214101500`, `20261214102500`, `20261214103500`), applied `db/runtime-grants.sql` + `db/email-worker-grants.sql`, and verified `{"ok":true,"publicTablesWithRls":54,"unprotectedPublicTables":0,"featureRegistryTotal":39,"featureRegistryReleased":0,"appliedMigrationsCount":8,"latestMigration":"20261214103500_s1b_rates_restrictions_taxes.sql"}`.
    - Post-migration live Hostinger Super Admin & app readiness (`manual-admin-readiness.yml`, run `49294731061`): **PASSED** on `https://ivory-goat-945051.hostingersite.com` (`4` sections, `3` viewports, `39` Coming Soon modules, `0` errors).
    - Production `stay_mailer` read-only check (`49291999003`) & Hostinger SMTP TLS/auth check (`49292003963`): **PASSED**.

Stage S2 execution ([s2-implementation-plan.md](s2-implementation-plan.md), decisions `D-010`, `D-011`, `D-012` — 26 requirements `C-01`–`C-12`, `D-01`–`D-14`):

- **Slice `S2-1`** (MERGED PR #33, `b77c78b`): Guest CRM (`guests`), append-only consent ledger (`guest_consents`), duplicate detection & non-destructive merge, anonymization, `guest_notes`, configurable `registration_card_templates` & `guest_registration_cards`, and `promo_codes` (`D-07`, `D-12`, `C-04`, `C-12` foundation).
- **Slice `S2-2`** (MERGED PR #34, `82696a7`): Canonical reservation state machine, stay lifecycle, atomic room move/upgrade, housekeeping readiness, group bookings/rooming/bulk check-in-out, waitlist, deposit deadline sweep, front-desk shifts/incidents/lost-and-found, immutable night-audit day-close, and permission-checked CRS transfers (`D-01`–`D-06`, `D-08`–`D-11`, `D-13`–`D-14`, `C-03`, `C-07`, `C-08`).
- **Slice `S2-3`** (`feat/s2-folios-payments-refunds`): Folios, append-only `folio_line_items`, provider-agnostic PSP boundary (`disabled` in production, `simulator`/`manual_property` for testing/offline), HMAC-SHA256 webhook verification & replay idempotency (`payment_events`), `pending_reconciliation`, partial/full/over-refund guards (`refunds`), multi-currency settlement disclosure, and durable `booking_outbox_events` (`C-05`, `C-06`, `C-08`, `C-10`).
- **Slice `S2-4`** (Next): Hosted booking preview (`/book/[slug]`, Coming Soon / live payments disabled), embeddable widget contract, PMS Front Desk / Reservations / Guests / CRS workspace UI (with `to_regclass` zero-downtime guards), Farmers Son Resort integration design doc only, and responsive + WCAG 2.1 AA Playwright acceptance (`C-01`, `C-02`, `C-09`–`C-12`, `D-01`, `D-12`).
- **Scope & release guardrails**: All **39 modules remain `coming_soon`** (`release_state='released'` count `0`) and all **146 requirement IDs** are preserved. No manual deployment; no live PSP charges or live OTA activation.
