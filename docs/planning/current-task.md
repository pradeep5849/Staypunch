# Current task — agent entry point

Updated 2026-12-14. Read this with [handover](handover.md), [decisions](decision-log.md), [roadmap](roadmap.md), [Stage S1B plan](s1b-implementation-plan.md), [source baseline](source-baseline.md), [requirements register](requirements-register.json) and [module roadmap](module-roadmap.json).

Current focus: **Stage S1B — Canonical Inventory & Rate Foundations** (owner approved `S1B-1`–`S1B-4`, `D-010`, `D-011`). Slices `S1B-1` (PR #25, `f46fd06`) and `S1B-2` (PR #26, `a2befdb`) are merged; Slice `S1B-3` (`feat/s1b-rates-restrictions-taxes`) is complete and undergoing PR validation; final slice is `S1B-4` (Global Onboarding Wizard, Multi-Property Workspace UI, Bulk Calendar & S1B Exit Gate). Hostinger SMTP production readiness Steps 1–6 remain **COMPLETE**.

Reconciled live GitHub & production status (`main` at `a2befdb`, PRs #19–#26 merged; Issue #11 closed 2026-12-13):

- **Verified on production (Foundation + Hostinger SMTP Steps 1–6 COMPLETE)**:
  - Super Admin & DB foundation: migrations 001–003 + `20261114053052_foundation_readiness.sql` (`43615001524`), one-time Super Admin bootstrap (`43616393604`), restricted `stay_app`/`stay_mailer` role provisioning (`43672387078`), `stay_app` password rotation (`43759478839`), and read-only deployed Chromium Super Admin validation (`43762057398`). Issue #11 closed.
  - **Step 1**: `STAYPUNCH_SMTP_PASSWORD` and `STAYPUNCH_SMTP_TEST_RECIPIENT` configured privately in `staypunch360-production`.
  - **Step 2 (TLS + Auth verify, no email sent)**: PASSED via `manual-smtp-check.yml` (`mode=verify`, `VERIFY-STAYPUNCH-SMTP`, run `49120579027`, 2026-12-13).
  - **Step 3 (Controlled single test email)**: PASSED via `manual-smtp-check.yml` (`mode=send-test`, `SEND-STAYPUNCH-SMTP-TEST`, run `49121573263`, 2026-12-13); owner confirmed real Gmail inbox receipt in 10s with **SPF PASS, DKIM PASS, DMARC PASS**.
  - **Step 4 (Additive safety migration)**: PASSED via `manual-database-migrate.yml` (`MIGRATE-STAYPUNCH360`, run `49132577577`, 2026-12-13), applying `20261115232412_smtp_delivery_safety.sql` over verified-CA TLS.
  - **Step 5 (Unified password-derived `stay_mailer` verification)**: PASSED via `manual-mailer-check.yml` (`VERIFY-STAYPUNCH-MAILER-DB`, run `49231490869`, 2026-12-14) using `STAYPUNCH_MAILER_DATABASE_PASSWORD` + non-secret `vars.SUPABASE_POOLER_HOST` (`aws-0-ap-south-1.pooler.supabase.com`) + `STAYPUNCH_DATABASE_CA_CERT` with zero dependency on obsolete `STAYPUNCH_EMAIL_DATABASE_URL`.
  - **Step 6 (Controlled end-to-end auth email delivery — COMPLETE)**: Enqueued 1 `password_reset` auth email to `sales.amjconsterior@gmail.com` via `POST /api/auth/reset-request` (HTTP 200; Super Admin password untouched) → verified sole queued message via `manual-mailer-check.yml` (`49236747646`: `readyQueued: 1`) → delivered via `manual-email-delivery.yml` (`DELIVER-STAYPUNCH-AUTH-EMAILS`, run `49236973555`: `Email batch processed: 1`) → owner confirmed real inbox receipt → post-delivery outbox verified via `manual-mailer-check.yml` (`49240591344`: `{"mode":"password_derived","role":"stay_mailer","outboxByStatus":{"sent":1},"readyQueued":0,"attemptedCount":1}`). Per owner decision `D-008`, `EMAIL_SENDING_ENABLED=true` remains enabled permanently in `staypunch360-production` for manual bounded batches; **no automatic schedule is configured yet** (requires separate approval).

Stage S1B execution ([s1b-implementation-plan.md](s1b-implementation-plan.md), decisions `D-010` & `D-011`):

- **Slice `S1B-1`** (MERGED PR #25, `f46fd06`): Global IANA/ISO 4217/DST/localization libraries, hierarchy, accommodation/non-room units, exclusivity links, OTA room mappings (`A-01`–`A-06`, `A-08`–`A-09`).
- **Slice `S1B-2`** (MERGED PR #26, `a2befdb`): Canonical date-level `inventory_calendar`, `inventory_unit_nights`, atomic `inventory_holds` (15-min default TTL), `inventory_blocks`, `inventory_allotments`, `overbooking_authorizations`, and append-only immutable `inventory_movements` ledger (`B-01`–`B-04`, `B-10`).
- **Slice `S1B-3`** (`feat/s1b-rates-restrictions-taxes`): Rate plans (base/derived/channel-scoped), rate rules, bulk copy, restrictions (min/max stay, CTA/CTD, stop sell, advance windows), worldwide configurable tax rules, packages, role-based override approvals, OTA rate mappings, and SHA-256 stale-quote revalidation (`B-05`–`B-09`, `B-11`–`B-12`).
- **Next**: Merge `S1B-3` PR on green CI + GitGuardian, then execute final Slice `S1B-4` (`feat/s1b-workspace-onboarding-ui`). Preserve all 39 Coming Soon modules and 146 requirement IDs.
