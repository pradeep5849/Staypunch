# Current task — agent entry point

Updated 2026-12-25. Read this with [handover](handover.md), [decisions](decision-log.md), [roadmap](roadmap.md), [Stage S1B plan](s1b-implementation-plan.md), [Stage S2 plan](s2-implementation-plan.md), [Stage S3 plan](s3-implementation-plan.md), [source baseline](source-baseline.md), [requirements register](requirements-register.json) and [module roadmap](module-roadmap.json).

Current focus: **Stage S3 Slices `S3-1` (PR #38) & `S3-2` (PR #39) MERGED; Slice `S3-3` (`feat/s3-reports-analytics-lineage`, ready for PR) — Proceeding to final Slice `S3-4`**.

Reconciled live GitHub & production status (`main` at `9a4e92f`, PRs #19–#39 merged; Issue #11 closed 2026-12-13):

- **Verified on production (Foundation + Hostinger SMTP Steps 1–6 + Stage S1B + Stage S2 COMPLETE)**:
  - Super Admin & DB foundation: migrations 001–003 + `20261114053052_foundation_readiness.sql` (`43615001524`), one-time Super Admin bootstrap (`43616393604`), restricted `stay_app`/`stay_mailer` role provisioning (`43672387078`), `stay_app` password rotation (`43759478839`). Issue #11 closed.
  - **Hostinger SMTP Steps 1–6 COMPLETE**: TLS/auth verify (`49120579027`, re-verified `49292003963` & `51749560612`), controlled Gmail test with SPF/DKIM/DMARC PASS (`49121573263`), safety migration (`49132577577`), unified password-derived `stay_mailer` check (`49231490869`, re-verified `49291999003` & `51749557782`), controlled live auth email delivery (`49236747646`, `49236973555`, `49240591344`). `EMAIL_SENDING_ENABLED=true` remains active for manual bounded batches (`D-008`; no automatic schedule).
  - **Stage S1B Production Exit COMPLETE (2026-12-14)**: PRs #25–#32 merged; production migration (`49294420980`) & post-migration live admin readiness (`49294731061`) PASSED.
  - **Stage S2 Production Exit COMPLETE (2026-12-25)**: PRs #33–#37 merged; production migration & grants (`51749313797`, `76/76` RLS, `0` unprotected, `39` Coming Soon / `0` released), live Hostinger Super Admin readiness (`51751250119`, desktop/tablet/mobile 0 errors), `stay_mailer` (`51749557782`), and SMTP (`51749560612`) all PASSED.

Stage S3 Execution ([s3-implementation-plan.md](s3-implementation-plan.md), preserving `D-001`–`D-013`, all 146 requirement IDs, and all 39 Coming Soon modules):

- **Slice `S3-1`** (MERGED PR #38, `d5118ba`, `Validate` `52236658748` + `GitGuardian` PASS): Housekeeping board/transitions, maintenance assets/downtime sellability propagation, linen/minibar folio ledger, scoped QR guest services, and staff task chat (`H-01`–`H-07`).
- **Slice `S3-2`** (MERGED PR #39, `9a4e92f`, `Validate` `52238925845` + `GitGuardian` PASS): Unified folios, split bills & corporate city ledger, sequential India GST & global tax invoices/credit notes, payment links (`D-012`) & disputes, cash/bank/expense/AR-AP/commission ledgers, double-entry night-audit journals, and SaaS subscription billing/dunning (`G-01`–`G-12`).
- **Slice `S3-3`** (`feat/s3-reports-analytics-lineage`, ready for PR): Forward migration `20261225092000_s3_reports_lineage.sql` (`report_definitions` + append-only `report_export_runs` -> 100 RLS tables, 16 append-only immutable ledgers), `lib/s3/reports-service.ts`, workspace routes, unit tests (61/61), PostgreSQL integration tests (35/35), and 100-table restore drill verifying reconciled Occupancy/ADR/Net ADR/RevPAR, multi-currency INR+JPY owner rollups, permission-filtered CSV/SpreadsheetML XLSX lineage exports (`L-01`–`L-08`).
- **Next**: Merge `S3-3` PR after green `Validate` + `GitGuardian`, then execute final Slice `S3-4` (`feat/s3-operations-finance-reports-ui`) with zero-downtime `to_regclass` guards, `/qr/[token]` preview, and Playwright WCAG 2.1 AA E2E. Zero live PSP charges, zero live OTA activation, zero connectivity purchases, and zero edits to `farmerssonresort.com`.
