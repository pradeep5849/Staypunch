# Current task — agent entry point

Updated 2026-12-28. Read this with [handover](handover.md), [decisions](decision-log.md), [roadmap](roadmap.md), [Stage S1B plan](s1b-implementation-plan.md), [Stage S2 plan](s2-implementation-plan.md), [Stage S3 plan](s3-implementation-plan.md), [Stage S4 plan](s4-implementation-plan.md), [source baseline](source-baseline.md), [requirements register](requirements-register.json) and [module roadmap](module-roadmap.json).

Current focus: **Stage S4 COMPLETE across all 4 slices (`S4-1` PR #43, `S4-2` PR #44, `S4-3` PR #45, `S4-4` `feat/s4-connectivity-ui-admin-e2e`) — Pending separate owner approval for Stage S4 production database migration & Stage S5 planning**.

Reconciled live GitHub & production status (`main` at `bc96d2f` prior to `S4-4` merge, PRs #19–#45 merged; Issue #11 closed 2026-12-13):

- **Verified on production (Foundation + Hostinger SMTP Steps 1–6 + Stage S1B + Stage S2 + Stage S3 COMPLETE)**:
  - Super Admin & DB foundation: migrations 001–003 + `20261114053052_foundation_readiness.sql` (`43615001524`), one-time Super Admin bootstrap (`43616393604`), restricted `stay_app`/`stay_mailer` role provisioning (`43672387078`), `stay_app` password rotation (`43759478839`). Issue #11 closed.
  - **Hostinger SMTP Steps 1–6 COMPLETE**: TLS/auth verify (`49120579027`, re-verified `49292003963`, `51749560612`, `52293096757`), controlled Gmail test with SPF/DKIM/DMARC PASS (`49121573263`), safety migration (`49132577577`), unified password-derived `stay_mailer` check (`49231490869`, re-verified `49291999003`, `51749557782`, `52293092442`), controlled live auth email delivery (`49236747646`, `49236973555`, `49240591344`). `EMAIL_SENDING_ENABLED=true` remains active for manual bounded batches (`D-008`; no automatic schedule).
  - **Stage S1B Production Exit COMPLETE (2026-12-14)**: PRs #25–#32 merged; production migration (`49294420980`) & live admin readiness (`49294731061`) PASSED.
  - **Stage S2 Production Exit COMPLETE (2026-12-25)**: PRs #33–#37 merged; production migration (`51749313797`, `76/76` RLS), live admin readiness (`51751250119`), `stay_mailer` (`51749557782`), SMTP (`51749560612`) all PASSED.
  - **Stage S3 Production Exit COMPLETE (2026-12-28)**: PRs #38–#42 merged; production migration (`52292738859`, `100/100` RLS, `16` append-only ledgers, `14` migrations), live admin readiness (`52293087921`), `stay_mailer` (`52293092442`), SMTP (`52293096757`) all PASSED.

Stage S4 Execution ([s4-implementation-plan.md](s4-implementation-plan.md), preserving `D-001`–`D-013`, all 146 requirement IDs, and all 39 Coming Soon modules):

- **Slice `S4-1`** (MERGED PR #43, `19ac1f1`, `Validate` `52297778363` + `GitGuardian` PASS): 13 RLS tables (`113` total, `18` append-only immutable ledgers), single-active-route partial unique index per `(property_id, channel_id)`, `live_production_enabled=false` DB lock, AES-256-GCM credential vault, room/rate mappings, and commercial rules.
- **Slice `S4-2`** (MERGED PR #44, `9d069fa`, `Validate` `52299404450` + `GitGuardian` PASS): Universal `OtaConnectivityAdapter` interface, adapter registry with capability discovery & production lock, deterministic `MockOtaConnectivityAdapter`, fail-closed SU API/AxisRooms/Direct OTA/GDS/TravelPunch360 boundaries (zero hardcoded unverified URLs/contracts), and adapter contract tests.
- **Slice `S4-3`** (MERGED PR #45, `bc96d2f`, `Validate` `52302315214` + `GitGuardian` PASS): 365-day ARI publisher, capability-gated content sync, retry/DLQ outbox, HMAC webhook & polling cursor intake with out-of-order protection & provider-independent booking deduplication, controlled provider migration state machine, extranet drift reconciliation & auto-replay, commission payout variance reconciliation, and health alerts.
- **Slice `S4-4`** (`feat/s4-connectivity-ui-admin-e2e`, ready for PR & merge): Property `/app/channels` workbench (`S4ChannelManagerWorkbench`), Super Admin `/admin/integrations` provider governance (`S4AdminConnectivityGovernance`), zero-downtime `to_regclass` guards, and Playwright responsive (`1440px`/`768px`/`390px`) + axe WCAG 2.1 AA E2E (`tests/e2e/s4-connectivity-channels.spec.ts`).
- **Next (awaiting separate explicit owner approval)**:
  1. Run `manual-database-migrate.yml` on `main` to apply Stage S4 migration `20261228090000_s4_ota_connectivity_schema.sql` + updated `db/runtime-grants.sql` (`100` -> `113` RLS tables, `18` append-only ledgers, `0` live production providers, `39` Coming Soon / `0` released) and run post-migration read-only health verification (`manual-admin-readiness.yml`, `manual-mailer-check.yml`, `manual-smtp-check.yml`).
  2. When official SU API / AxisRooms / direct OTA documentation and sandbox credentials are available, implement the specific partner adapter separately against `OtaConnectivityAdapter`.
  3. Approve **Stage S5 (Commercial Intelligence & Guest Growth)** planning per the approved master roadmap.
