# Current task — agent entry point

Updated 2026-12-28. Read this with [handover](handover.md), [decisions](decision-log.md), [roadmap](roadmap.md), [Stage S1B plan](s1b-implementation-plan.md), [Stage S2 plan](s2-implementation-plan.md), [Stage S3 plan](s3-implementation-plan.md), [Stage S4 plan](s4-implementation-plan.md), [source baseline](source-baseline.md), [requirements register](requirements-register.json) and [module roadmap](module-roadmap.json).

Current focus: **Stage S3 Production Exit 100% VERIFIED (`52292738859`, `52293087921`, `52293092442`, `52293096757`) — Proceeding sequentially through Stage S4 Slices `S4-1` through `S4-4` (`D-013`)**.

Reconciled live GitHub & production status (`main` at `af2363f`, PRs #19–#41 merged; Issue #11 closed 2026-12-13):

- **Verified on production (Foundation + Hostinger SMTP Steps 1–6 + Stage S1B + Stage S2 + Stage S3 COMPLETE)**:
  - Super Admin & DB foundation: migrations 001–003 + `20261114053052_foundation_readiness.sql` (`43615001524`), one-time Super Admin bootstrap (`43616393604`), restricted `stay_app`/`stay_mailer` role provisioning (`43672387078`), `stay_app` password rotation (`43759478839`). Issue #11 closed.
  - **Hostinger SMTP Steps 1–6 COMPLETE**: TLS/auth verify (`49120579027`, re-verified `49292003963`, `51749560612`, `52293096757`), controlled Gmail test with SPF/DKIM/DMARC PASS (`49121573263`), safety migration (`49132577577`), unified password-derived `stay_mailer` check (`49231490869`, re-verified `49291999003`, `51749557782`, `52293092442`), controlled live auth email delivery (`49236747646`, `49236973555`, `49240591344`). `EMAIL_SENDING_ENABLED=true` remains active for manual bounded batches (`D-008`; no automatic schedule).
  - **Stage S1B Production Exit COMPLETE (2026-12-14)**: PRs #25–#32 merged; production migration (`49294420980`) & live admin readiness (`49294731061`) PASSED.
  - **Stage S2 Production Exit COMPLETE (2026-12-25)**: PRs #33–#37 merged; production migration & grants (`51749313797`, `76/76` RLS), live admin readiness (`51751250119`), `stay_mailer` (`51749557782`), SMTP (`51749560612`) all PASSED.
  - **Stage S3 Production Exit COMPLETE (2026-12-28)**: PRs #38–#41 merged; production migration & grants (`52292738859`, `100/100` public tables with RLS, `0` unprotected, `16` append-only ledgers, `14` migrations through `20261225092000_s3_reports_lineage.sql`, `39` Coming Soon / `0` released), live Hostinger Super Admin readiness (`52293087921`, 4 sections × 3 viewports, 0 errors), `stay_mailer` (`52293092442`), and SMTP (`52293096757`) all PASSED.

Stage S4 Execution ([s4-implementation-plan.md](s4-implementation-plan.md), owner-approved 2026-12-28, preserving `D-001`–`D-013`, all 146 requirement IDs, and all 39 Coming Soon modules):

- **Slice `S4-1`** (`feat/s4-ota-connectivity-schema`): Canonical provider-independent connectivity schema, single-active-route enforcement, encrypted credential vault boundary, mappings, and commercial rules.
- **Slice `S4-2`** (`feat/s4-adapter-interface-and-mocks`): Universal `OtaConnectivityAdapter` interface, capability discovery, deterministic `MockOtaConnectivityAdapter`, fail-closed `SuSandboxBoundaryAdapter` (zero unverified endpoints/contracts), and provider contract tests.
- **Slice `S4-3`** (`feat/s4-sync-migration-reconciliation`): 365-day ARI publisher, outbox retry/DLQ, webhook/polling intake with out-of-order revision reconciliation & booking deduplication, controlled provider migration state machine, extranet & payout reconciliation, and sync health alerts.
- **Slice `S4-4`** (`feat/s4-connectivity-ui-admin-e2e`): Property `/app/channels` workbench, Super Admin `/admin/integrations` provider governance, zero-downtime `to_regclass` guards, responsive (`1440px`/`768px`/`390px`) & WCAG 2.1 AA Playwright E2E.
- **Hard Boundaries**: Zero connectivity purchases, zero live OTA activation, zero live payments, zero module releases, zero edits to `farmerssonresort.com`, zero TravelPunch360 marketplace scope expansion. Separate owner approval required before production Stage S4 migrations.
