# Current task — agent entry point

Updated 2026-12-14. Read this with [handover](handover.md), [decisions](decision-log.md), [roadmap](roadmap.md), [source baseline](source-baseline.md), [requirements register](requirements-register.json) and [module roadmap](module-roadmap.json).

Current focus: Complete Step 5 (`stay_mailer` read-only verification using single-source-of-truth `STAYPUNCH_MAILER_DATABASE_PASSWORD` + `vars.SUPABASE_POOLER_HOST`) and prepare Step 6 (owner-approved bounded auth email delivery), followed by Stage S1B planning.

Reconciled live GitHub & production status (`main` at `2946d2f`, PRs #19–#21 merged; Issue #11 closed 2026-12-13):

- **Verified on production**:
  - Super Admin & DB foundation: migrations 001–003 + `20261114053052_foundation_readiness.sql` (`43615001524`), one-time Super Admin bootstrap (`43616393604`), restricted `stay_app`/`stay_mailer` role provisioning (`43672387078`), `stay_app` password rotation (`43759478839`), and read-only deployed Chromium Super Admin validation (`43762057398`). Issue #11 closed.
  - **Hostinger SMTP Step 1**: `STAYPUNCH_SMTP_PASSWORD` and `STAYPUNCH_SMTP_TEST_RECIPIENT` configured privately in `staypunch360-production` with `EMAIL_SENDING_ENABLED=false`.
  - **Hostinger SMTP Step 2 (TLS + Auth verify, no email sent)**: PASSED via `manual-smtp-check.yml` (`mode=verify`, `VERIFY-STAYPUNCH-SMTP`, run `49120579027`, 2026-12-13).
  - **Hostinger SMTP Step 3 (Controlled single test email)**: PASSED via `manual-smtp-check.yml` (`mode=send-test`, `SEND-STAYPUNCH-SMTP-TEST`, run `49121573263`, 2026-12-13); owner confirmed real Gmail inbox receipt in 10s with **SPF PASS, DKIM PASS, DMARC PASS**.
  - **Hostinger SMTP Step 4 (Additive safety migration)**: PASSED via `manual-database-migrate.yml` (`MIGRATE-STAYPUNCH360`, run `49132577577`, 2026-12-13), applying `20261115232412_smtp_delivery_safety.sql` over verified-CA TLS.
- **Pending Step 5 & Step 6**:
  - **Step 5 (in progress on branch `feat/email-delivery-derived-config`)**: Prior read-only checks (`49144068633`, `49147582235`, `49152005035`) proved `STAYPUNCH_MAILER_DATABASE_PASSWORD` authenticates cleanly as restricted `stay_mailer` (all 10 SELECT + 7 UPDATE column grants, RLS, non-outbox denials, empty outbox `{}`). This PR aligns both `manual-mailer-check.yml` and `manual-email-delivery.yml` to derive the connection exclusively from `STAYPUNCH_MAILER_DATABASE_PASSWORD` + non-secret `vars.SUPABASE_POOLER_HOST`, removing production dependency on `STAYPUNCH_EMAIL_DATABASE_URL`. Step 5 will be marked complete only after configuring `vars.SUPABASE_POOLER_HOST`, merging this PR, and passing `manual-mailer-check.yml` (`VERIFY-STAYPUNCH-MAILER-DB`) on `main`.
  - **Step 6 (prepared, awaiting separate approval)**: Keep `EMAIL_SENDING_ENABLED=false` until Step 5 passes on `main`. Because `email_outbox` is empty (`readyQueued: 0`), Step 6 requires separate explicit approval to set `EMAIL_SENDING_ENABLED=true`, enqueue one controlled auth email (e.g. verification or reset), and dispatch bounded `manual-email-delivery.yml` (`DELIVER-STAYPUNCH-AUTH-EMAILS`), then confirm inbox receipt.

Next engineering phase: Stage S1B canonical inventory/rates planning (after SMTP readiness completes), subject to explicit owner approval and pilot property decisions. Preserve all 39 Coming Soon modules and 146 requirement IDs.

Active implementation branch: `feat/email-delivery-derived-config` (PR pending CI + owner merge approval; no force-push). Next action: configure non-secret Environment variable `SUPABASE_POOLER_HOST` in `staypunch360-production`, approve merging the PR once CI + GitGuardian pass, run `manual-mailer-check.yml` (`VERIFY-STAYPUNCH-MAILER-DB`) on `main` to formally complete Step 5, then request separate Step 6 approval.
