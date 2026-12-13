# Current task — agent entry point

Updated 2026-12-13. Read this with [handover](handover.md), [decisions](decision-log.md), [roadmap](roadmap.md), [source baseline](source-baseline.md), [requirements register](requirements-register.json) and [module roadmap](module-roadmap.json).

Current focus: S1A readiness reconciliation and Hostinger SMTP approval gates.

Reconciled live GitHub status (`main` at `69839b9`, PR #18 merged 2026-11-15 with green `Validate` run `43776729612`):

- Verified on production via protected manual workflows: Supabase migrations 001–003 and `20261114053052_foundation_readiness.sql` (`manual-database-migrate.yml` run `43615001524`, 2026-11-14), one-time Super Admin bootstrap (`manual-superadmin-bootstrap.yml` run `43616393604`, 2026-11-14), restricted `stay_app` / `stay_mailer` role provisioning (`manual-database-role-provision.yml` run `43672387078`, 2026-11-15), `stay_app` password rotation (`manual-app-password-rotate.yml` run `43759478839`, 2026-11-15), and read-only deployed Chromium Super Admin validation (`manual-admin-readiness.yml` run `43762057398`, 2026-11-15). Issue #11 remains open for owner review/closure.
- Unverified / pending Hostinger SMTP production gates: PR #18 added the Hostinger SMTP adapter, `20261115232412_smtp_delivery_safety.sql`, `manual-smtp-check.yml`, and `manual-email-delivery.yml` with `EMAIL_SENDING_ENABLED=false` by default. `manual-smtp-check.yml` has 0 runs, `manual-email-delivery.yml` has 0 runs, and `manual-database-migrate.yml` has not been run since 2026-11-14 (so `20261115232412_smtp_delivery_safety.sql` is not yet applied in production). Follow [SMTP instructions](../hostinger-smtp.md) in order, with separate owner approvals. Do not enable sending or run production workflows autonomously.

Next engineering phase: S1B canonical inventory/rates, subject to explicit owner approval, pilot property decisions (room types, physical units vs pooled/beds/resources, timezone/currency, occupancy/child rules, hold TTL, overbooking policy, taxes, deposits, cancellation policies), and reconciliation of S1A gates. Do not infer that all S1A requirements are complete (MFA, expanded RBAC, retention/offboarding, public APIs, observability/SLOs, and live SMTP/PITR remain open). Preserve all 39 modules and 146 requirements. All operational modules remain Coming Soon until their gates pass.

Active documentation branch: `docs/agent-handover` (PR #19, documentation + register reconciliation only; no application code changes). Active implementation branch: none assigned. Next action: obtain owner approval to (1) merge PR #19 once CI is green, (2) proceed through ordered Hostinger SMTP approval gates and/or close Issue #11, and/or (3) approve S1B canonical inventory/rates kickoff with pilot decisions.
