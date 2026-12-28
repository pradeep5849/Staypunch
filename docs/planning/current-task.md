# Current task — agent entry point

Updated 2026-12-25. Read this with [handover](handover.md), [decisions](decision-log.md), [roadmap](roadmap.md), [Stage S1B plan](s1b-implementation-plan.md), [Stage S2 plan](s2-implementation-plan.md), [Stage S3 plan](s3-implementation-plan.md), [source baseline](source-baseline.md), [requirements register](requirements-register.json) and [module roadmap](module-roadmap.json).

Current focus: **Stage S2 Production Exit 100% Verified (`51751250119`), `D-013` Recorded, Stage S3 Slice `S3-1` Complete (`feat/s3-housekeeping-maintenance-qr`) — Proceeding to `S3-2`**.

Reconciled live GitHub & production status (`main` at `c1b2e70`, PRs #19–#37 merged; Issue #11 closed 2026-12-13):

- **Verified on production (Foundation + Hostinger SMTP Steps 1–6 + Stage S1B + Stage S2 COMPLETE)**:
  - Super Admin & DB foundation: migrations 001–003 + `20261114053052_foundation_readiness.sql` (`43615001524`), one-time Super Admin bootstrap (`43616393604`), restricted `stay_app`/`stay_mailer` role provisioning (`43672387078`), `stay_app` password rotation (`43759478839`). Issue #11 closed.
  - **Hostinger SMTP Steps 1–6 COMPLETE**: TLS/auth verify (`49120579027`, re-verified `49292003963` & `51749560612`), controlled Gmail test with SPF/DKIM/DMARC PASS (`49121573263`), safety migration (`49132577577`), unified password-derived `stay_mailer` check (`49231490869`, re-verified `49291999003` & `51749557782`), controlled live auth email delivery (`49236747646`, `49236973555`, `49240591344`). `EMAIL_SENDING_ENABLED=true` remains active for manual bounded batches (`D-008`; no automatic schedule).
  - **Stage S1B Production Exit COMPLETE (2026-12-14)**: PRs #25–#32 merged; production migration (`49294420980`) & post-migration live admin readiness (`49294731061`) PASSED.
  - **Stage S2 Production Exit COMPLETE (2026-12-25)**:
    - PR #33 (`S2-1`), PR #34 (`S2-2`), PR #35 (`S2-3`), PR #36 (`S2-4`), and PR #37 (`D-013`, S1B/S2 OTA audit, S3 plan & admin readiness telemetry) merged.
    - Production migration & grants (`manual-database-migrate.yml`, run `51749313797`): **PASSED** (`76/76` public tables with RLS, `0` unprotected, `39` Coming Soon modules with `0` released, `11` applied migrations).
    - Post-migration live Hostinger Super Admin browser readiness (`manual-admin-readiness.yml`, run `51751250119`): **PASSED** across desktop (`1440x1000`), tablet (`768x1024`), and mobile (`390x844`) with 0 errors and all 39 Coming Soon modules verified.
    - Post-migration read-only `stay_mailer` DB check (`51749557782`) and Hostinger SMTP TLS/auth verify (`51749560612`): **PASSED**.

Stage S3 Execution ([s3-implementation-plan.md](s3-implementation-plan.md), preserving `D-001`–`D-013`, all 146 requirement IDs, and all 39 Coming Soon modules):

- **Slice `S3-1`** (`feat/s3-housekeeping-maintenance-qr`, ready for PR): Forward migration `20261225090000_s3_housekeeping_maintenance_qr.sql` (9 new RLS tables -> 85 total, 3 new append-only immutable ledgers -> 10 total, scoped `stay_private` QR token helpers), `lib/s3/operations-service.ts`, workspace + `/api/qr/[token]` APIs, unit tests, and PostgreSQL integration tests verifying housekeeping transitions, maintenance downtime sellability propagation, minibar folio posting, zero-cross-room QR isolation, and 85-table restore drill (`H-01`–`H-07`).
- **Next**: Merge `S3-1` PR after green `Validate` + `GitGuardian`, then execute `S3-2` (`feat/s3-accounting-gst-ledgers`), `S3-3` (`feat/s3-reports-analytics-lineage`), and `S3-4` (`feat/s3-operations-finance-reports-ui`). Zero live PSP charges, zero live OTA activation, zero connectivity purchases, and zero edits to `farmerssonresort.com`.
