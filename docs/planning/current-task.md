# Current task — agent entry point

Updated 2026-12-25. Read this with [handover](handover.md), [decisions](decision-log.md), [roadmap](roadmap.md), [Stage S1B plan](s1b-implementation-plan.md), [Stage S2 plan](s2-implementation-plan.md), [Stage S3 plan](s3-implementation-plan.md), [source baseline](source-baseline.md), [requirements register](requirements-register.json) and [module roadmap](module-roadmap.json).

Current focus: **Stage S2 Production Migration Verified (76/76 RLS tables), `D-013` Provider-Independent OTA Architecture Recorded, Live Admin Browser Re-Check + Stage S3 (`S3-1`–`S3-4`) Ready**.

Reconciled live GitHub & production status (`main` at `98ea503`, PRs #19–#36 merged; Issue #11 closed 2026-12-13):

- **Verified on production (Foundation + Hostinger SMTP Steps 1–6 + Stage S1B + Stage S2 DB COMPLETE)**:
  - Super Admin & DB foundation: migrations 001–003 + `20261114053052_foundation_readiness.sql` (`43615001524`), one-time Super Admin bootstrap (`43616393604`), restricted `stay_app`/`stay_mailer` role provisioning (`43672387078`), `stay_app` password rotation (`43759478839`). Issue #11 closed.
  - **Hostinger SMTP Steps 1–6 COMPLETE**: TLS/auth verify (`49120579027`, re-verified `49292003963` & `51749560612`), controlled Gmail test with SPF/DKIM/DMARC PASS (`49121573263`), safety migration (`49132577577`), unified password-derived `stay_mailer` check (`49231490869`, re-verified `49291999003` & `51749557782`), controlled live auth email delivery (`49236747646`, `49236973555`, `49240591344`). `EMAIL_SENDING_ENABLED=true` remains active for manual bounded batches (`D-008`; no automatic schedule).
  - **Stage S1B Production Migrations, Grants & Exit Verification COMPLETE (2026-12-14)**: PRs #25–#32 merged; production migration (`49294420980`) & post-migration live admin readiness (`49294731061`) PASSED.
  - **Stage S2 Production Migrations & Security Verification COMPLETE (2026-12-25)**:
    - PR #33 (`S2-1`, `b77c78b`), PR #34 (`S2-2`, `82696a7`), PR #35 (`S2-3`, `29831f0`), and PR #36 (`S2-4`, `98ea503`, `Validate` `51748312003` + `GitGuardian` PASS) all merged.
    - Production migration & grants (`manual-database-migrate.yml`, run `51749313797`): **PASSED** (`{"ok":true,"publicTablesWithRls":76,"unprotectedPublicTables":0,"featureRegistryTotal":39,"featureRegistryReleased":0,"appliedMigrationsCount":11,"latestMigration":"20261214142000_s2_folios_payments_refunds.sql"}`).
    - Post-migration read-only `stay_mailer` DB check (`51749557782`) and Hostinger SMTP TLS/auth verify (`51749560612`): **PASSED**.
    - Post-migration live Hostinger admin browser readiness (`51749554994`, `51749874425`): failed at `browser login and secure cookie` (17–19s; `/login` HTTP 200 and `/api/auth/login` DB health confirmed HTTP 401 on synthetic email). Hardening `scripts/lib/admin-browser-validation.ts` with 15s `expect` timeouts + secret-free numeric/pathname failure telemetry before immediately re-running `manual-admin-readiness.yml` on `main`.

Stage S4 Architecture & Stage S3 Execution Plan:

- **Decision `D-013` (2026-12-25)**: Recorded Provider-Independent OTA Connectivity Architecture in [decision-log.md](decision-log.md) and expanded `E-03` (`E-03.1`–`E-03.12`) + `E-01`–`E-14` in [requirements-register.json](requirements-register.json). S1B/S2 schema audit confirmed **zero architectural blockers** and zero SU-specific coupling in core PMS.
- **Stage S3 ([s3-implementation-plan.md](s3-implementation-plan.md))**: Owner approved autonomous sequential execution across 4 bounded PRs (`S3-1` Housekeeping/Maintenance/QR -> `S3-2` Accounting/GST/Ledgers -> `S3-3` Reconciled Reports/Lineage -> `S3-4` Workspace UI/QR Preview/WCAG E2E) without waiting for SU sandbox credentials. All **39 modules remain `coming_soon`** (`0` released) and all **146 requirement IDs** remain preserved. Zero live PSP charges, zero live OTA activation, zero connectivity purchases, and zero modifications to `farmerssonresort.com`.
