# Current task — agent entry point

Updated 2026-12-29. Read this with [handover](handover.md), [decisions](decision-log.md), [roadmap](roadmap.md), [Stage S1B plan](s1b-implementation-plan.md), [Stage S2 plan](s2-implementation-plan.md), [Stage S3 plan](s3-implementation-plan.md), [Stage S4 plan](s4-implementation-plan.md), [Stage S5 plan](s5-implementation-plan.md), [Stage S6 plan](s6-implementation-plan.md), [source baseline](source-baseline.md), [requirements register](requirements-register.json) and [module roadmap](module-roadmap.json).

Current focus: **Stage S5 Production Exit 100% VERIFIED — Proceeding into Stage S6 Implementation (`S6-1` → `S6-4`), Pausing Before Stage S6 Production Database Migration**.

Reconciled live GitHub & production status (`main` at `b65c5c5`, PRs #19–#55 merged; Issue #11 closed 2026-12-13):

- **Verified live on production (Foundation + Hostinger SMTP Steps 1–6 + Stages S1B, S2, S3, S4 & S5 COMPLETE)**:
  - Live Production Database (`manual-database-migrate.yml` `52478098779`): **18 applied migrations (`20261228190000_s5_distribution_growth_sales.sql`), `138/138` RLS tables (`0` unprotected), `21` append-only ledgers verified, `0` live external providers, `39` Coming Soon modules (`0` released)**.
  - Live Production Health (`https://ivory-goat-945051.hostingersite.com`): Admin readiness (`52478288867`, `0` console/JS/HTTP/network errors across desktop/tablet/mobile), `stay_mailer` (`52478293509`), Hostinger SMTP (`52478297752`), live `/app/revenue`, `/app/messaging`, `/app/growth` auth redirects + HSTS, and `0` npm dependency vulnerabilities (both full and `--omit=dev`) all PASSED.
  - `EMAIL_SENDING_ENABLED=true` remains active for manual bounded batches (`D-008`; no automatic schedule).

- **Approved Stage S6 Execution ([s6-implementation-plan.md](s6-implementation-plan.md), preserving `D-001`–`D-013`, all 146 requirement IDs, and all 39 Coming Soon modules)**:
  - **Slice `S6-1`**: F&B Restaurant POS, Kitchen Order Tickets (KOT), QR in-room ordering, meal plans & retail stock (`I-01`–`I-04`, `I-09`).
  - **Slice `S6-2`**: Spa & resort activities, resource/capacity conflicts, waivers, banquets/events CRM & BEOs, concierge parking/transfers & owner/timeshare portal (`I-05`–`I-08`, `N-01`–`N-03`).
  - **Slice `S6-3`**: Enterprise SSO/SAML/OIDC, RFC 6238 TOTP MFA & recovery codes, custom granular RBAC, Public API/webhooks, franchise standards, regional fiscalization, IoT/kiosk, fraud risk & integration marketplace (`N-04`–`N-08` + Enterprise Security & Public API).
  - **Slice `S6-4`**: Authorized internal preview UI workbenches (`/app/pos`, `/app/activities`, `/app/banquets`, `/app/enterprise`) with zero-downtime `to_regclass` guards, complete 39-module visibility hub (`0` Not Started, `0/39` commercially released), responsive & WCAG 2.1 AA Playwright E2E, screenshots, and updated 39-module progress report.
  - **Hard Stop**: Pause before Stage S6 production database migration for separate explicit owner approval.
