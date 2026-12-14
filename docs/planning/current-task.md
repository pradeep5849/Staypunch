# Current task — agent entry point

Updated 2026-12-14. Read this with [handover](handover.md), [decisions](decision-log.md), [roadmap](roadmap.md), [source baseline](source-baseline.md), [requirements register](requirements-register.json) and [module roadmap](module-roadmap.json).

Current focus: Hostinger SMTP Step 6 (separate owner approval for bounded live auth email batch), followed by Stage S1B canonical inventory/rates planning.

Reconciled live GitHub & production status (`main` at `174a86a`, PRs #19–#22 merged; Issue #11 closed 2026-12-13):

- **Verified on production (Steps 1–5 COMPLETE)**:
  - Super Admin & DB foundation: migrations 001–003 + `20261114053052_foundation_readiness.sql` (`43615001524`), one-time Super Admin bootstrap (`43616393604`), restricted `stay_app`/`stay_mailer` role provisioning (`43672387078`), `stay_app` password rotation (`43759478839`), and read-only deployed Chromium Super Admin validation (`43762057398`). Issue #11 closed.
  - **Step 1**: `STAYPUNCH_SMTP_PASSWORD` and `STAYPUNCH_SMTP_TEST_RECIPIENT` configured privately in `staypunch360-production` with `EMAIL_SENDING_ENABLED=false`.
  - **Step 2 (TLS + Auth verify, no email sent)**: PASSED via `manual-smtp-check.yml` (`mode=verify`, `VERIFY-STAYPUNCH-SMTP`, run `49120579027`, 2026-12-13).
  - **Step 3 (Controlled single test email)**: PASSED via `manual-smtp-check.yml` (`mode=send-test`, `SEND-STAYPUNCH-SMTP-TEST`, run `49121573263`, 2026-12-13); owner confirmed real Gmail inbox receipt in 10s with **SPF PASS, DKIM PASS, DMARC PASS**.
  - **Step 4 (Additive safety migration)**: PASSED via `manual-database-migrate.yml` (`MIGRATE-STAYPUNCH360`, run `49132577577`, 2026-12-13), applying `20261115232412_smtp_delivery_safety.sql` over verified-CA TLS.
  - **Step 5 (Unified password-derived `stay_mailer` verification — COMPLETE)**: PASSED via `manual-mailer-check.yml` (`VERIFY-STAYPUNCH-MAILER-DB`, run `49231490869`, 2026-12-14) on `main` (`174a86a`) using `STAYPUNCH_MAILER_DATABASE_PASSWORD` + non-secret `vars.SUPABASE_POOLER_HOST` (`aws-0-ap-south-1.pooler.supabase.com`) + verified CA TLS (`STAYPUNCH_DATABASE_CA_CERT`) with zero dependency on obsolete `STAYPUNCH_EMAIL_DATABASE_URL`: `{"mode":"password_derived","role":"stay_mailer","outboxByStatus":{},"readyQueued":0,"attemptedCount":0}`. Both verification and `manual-email-delivery.yml` use the identical `resolveMailerDatabaseConfig` path.
- **Pending Step 6 (prepared, awaiting separate owner approval)**:
  - `EMAIL_SENDING_ENABLED` remains `false`.
  - Because `email_outbox` is currently empty (`readyQueued: 0`), Step 6 requires separate explicit approval to: (a) confirm Hostinger sending rate limits match conservative defaults (`EMAIL_BATCH_SIZE=10`, `EMAIL_MAX_PER_MINUTE=5`), (b) set Environment variable `EMAIL_SENDING_ENABLED=true` in `staypunch360-production`, (c) optionally enqueue one controlled auth email (e.g. account verification or password reset) so a real queued row is processed, (d) dispatch `manual-email-delivery.yml` on `main` with `DELIVER-STAYPUNCH-AUTH-EMAILS`, and (e) confirm real inbox receipt. No automatic schedule is enabled.

Next engineering phase: Stage S1B canonical inventory/rates implementation plan (once SMTP readiness completes), subject to explicit owner approval and pilot property decisions. Preserve all 39 Coming Soon modules and 146 requirement IDs.

Active documentation branch: `docs/smtp-step5-complete` (docs-only checkpoint PR; zero code changes). Active implementation branch: none assigned. Next action: obtain separate owner approval for Step 6 (and merge of the docs checkpoint PR), then prepare the Stage S1B implementation plan.
