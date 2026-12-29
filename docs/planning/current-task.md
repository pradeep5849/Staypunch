# Current task — agent entry point

Updated 2026-12-29. Read this with [handover](handover.md), [decisions](decision-log.md), [roadmap](roadmap.md), [Stage S1B plan](s1b-implementation-plan.md), [Stage S2 plan](s2-implementation-plan.md), [Stage S3 plan](s3-implementation-plan.md), [Stage S4 plan](s4-implementation-plan.md), [Stage S5 plan](s5-implementation-plan.md), [Stage S6 plan](s6-implementation-plan.md), [source baseline](source-baseline.md), [requirements register](requirements-register.json) and [module roadmap](module-roadmap.json).

Current focus: **Stage S6 COMPLETE in Code (`S6-1` → `S6-4`, all 39/39 Planned Modules Implemented & Previewable, `0/39` Commercially Released) — PAUSED Before Stage S6 Production Database Migration Pending Separate Explicit Owner Approval**.

Reconciled live GitHub & production status (`main` through PR #60 `90c00b0` + `S6-4` PR #61; Issue #11 closed 2026-12-13):

- **Verified live on production (Foundation + Hostinger SMTP Steps 1–6 + Stages S1B, S2, S3, S4 & S5 COMPLETE)**:
  - Live Production Database (`manual-database-migrate.yml` `52478098779`): **18 applied migrations (`20261228190000_s5_distribution_growth_sales.sql`), `138/138` RLS tables (`0` unprotected), `21` append-only ledgers verified, `0` live external providers, `39` Coming Soon modules (`0` released)**.
  - Live Production Health (`https://ivory-goat-945051.hostingersite.com`): Admin readiness (`52478288867`, `0` console/JS/HTTP/network errors across desktop/tablet/mobile), `stay_mailer` (`52478293509`), Hostinger SMTP (`52478297752`), live `/app/revenue`, `/app/messaging`, `/app/growth` auth redirects + HSTS, and `0` npm dependency vulnerabilities (both full and `--omit=dev`) all PASSED.
  - `EMAIL_SENDING_ENABLED=true` remains active for manual bounded batches (`D-008`; no automatic schedule).

- **Completed Stage S6 Implementation in Code ([s6-implementation-plan.md](s6-implementation-plan.md), preserving `D-001`–`D-013`, all 146 requirement IDs, and all 39 Coming Soon modules)**:
  - **PR #57 (`S6-1`, `d7dfc4e`, `Validate` `52481572712` + `GitGuardian` PASS)**: F&B Restaurant POS, Kitchen Order Tickets (KOT), QR in-room ordering, meal plans & retail stock (`I-01`–`I-04`, `I-09`; `+9` RLS tables → `147`, `+2` append-only ledgers → `23`).
  - **PR #58 (`S6-2`, `b13ff71`, `Validate` `52485572319` + `GitGuardian` PASS)**: Spa & resort activities, atomic resource/capacity conflict checks, mandatory waivers, banquets/events CRM & BEOs, concierge parking/transfers & owner/timeshare portal (`I-05`–`I-08`, `N-01`–`N-03`; `+8` RLS tables → `155`, `+1` append-only ledger → `24`).
  - **PR #60 (`S6-3`, `90c00b0`, `Validate` `52490412874` + `GitGuardian` PASS)**: Self-only RLS RFC 6238 TOTP MFA & 8 single-use recovery codes, fail-closed Enterprise SSO, custom granular RBAC, SHA-256 Public API clients, AES-256-GCM outbound webhooks, franchise brand standards (`N-05`), regional fiscalization (`N-06`), IoT/smart-lock boundaries (`N-04`), immutable fraud risk ledger #25 (`N-07`), and certified integration marketplace (`N-08`) (`+9` RLS tables → `164`, `+1` append-only ledger → `25`, 164-table restore drill verified).
  - **Slice `S6-4` (`feat/s6-ui-workbenches-visibility-e2e`)**: Zero-downtime `to_regclass`-guarded workbenches (`/app/pos`, `/app/activities`, `/app/banquets`, `/app/enterprise`), `39/39` modules previewable (`30` Verified in production + `9` Ready for Internal Testing; `0` Not Started; `0/39` commercially released), responsive (`1440px`/`768px`/`390px`) & WCAG 2.1 AA Playwright E2E (`tests/e2e/s6-hospitality-enterprise.spec.ts`), and updated 39-module progress report with screenshots.

- **HARD STOP — Separate Explicit Owner Approval Required Before**:
  1. Executing `manual-database-migrate.yml` on `main` to apply the 3 Stage S6 forward-only migrations (`138 → 164` RLS tables, `21 → 25` append-only ledgers, `18 → 21` applied migrations, `0` live external providers, `0/39` released) + post-migration read-only verification (`manual-admin-readiness.yml`, `manual-mailer-check.yml`, `manual-smtp-check.yml`).
  2. Activating any commercial module release (`approvedReleases` remains `{}`), live OTA, live payment gateway, live SSO/webhook/fiscalization/IoT/marketplace integration, or external service purchase.
