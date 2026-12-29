# Current task — agent entry point

Updated 2026-12-29. Read this with [handover](handover.md), [decisions](decision-log.md), [roadmap](roadmap.md), [Stage S1B plan](s1b-implementation-plan.md), [Stage S2 plan](s2-implementation-plan.md), [Stage S3 plan](s3-implementation-plan.md), [Stage S4 plan](s4-implementation-plan.md), [Stage S5 plan](s5-implementation-plan.md), [Stage S6 plan](s6-implementation-plan.md), [source baseline](source-baseline.md), [requirements register](requirements-register.json) and [module roadmap](module-roadmap.json).

Current focus: **Stage S6 Production Exit 100% VERIFIED — Executing Read-Only Complete StayPunch360 Functional & Usability Audit (Proposed Stage S7)**.

Reconciled live GitHub & production status (`main` at `8b1554d`, PRs #19–#61 merged; Issue #11 closed 2026-12-13):

- **Verified live on production (Foundation + Hostinger SMTP Steps 1–6 + Stages S1B, S2, S3, S4, S5 & S6 DB/Infrastructure Exit COMPLETE)**:
  - Live Production Database (`manual-database-migrate.yml` `52495440812`): **21 applied migrations (`20261229110000_s6_enterprise_sso_mfa_api.sql`), `164/164` RLS tables (`0` unprotected), `25` append-only ledgers verified, `0` live external providers, `39` Coming Soon modules (`0/39` released)**.
  - Live Production Health (`https://ivory-goat-945051.hostingersite.com`): Admin readiness (`52495664085`, `0` console/JS/HTTP/network errors across desktop/tablet/mobile), `stay_mailer` (`52495668169`), Hostinger SMTP (`52495671980`), live `/app/pos`, `/app/activities`, `/app/banquets`, `/app/enterprise` HSTS/CSP/XFO/nosniff + auth redirects, and `0` npm dependency vulnerabilities (full & `--omit=dev`) all **PASSED**.
  - `EMAIL_SENDING_ENABLED=true` remains active for manual bounded batches (`D-008`; no automatic schedule).

- **Active Phase (Owner-Approved Read-Only Audit — Proposed S7)**:
  - Phase 2: Complete 18-step hotel lifecycle functional audit against an isolated disposable test PostgreSQL database and test hotel (zero production hotel writes).
  - Phase 3: Full frontend & usability audit across all 39 modules, public site, registration, property dashboard, and Super Admin dashboard (desktop/tablet/mobile) with screenshots of all 39 modules.
  - Phase 4: Consolidated pending-work register, bug/gap inventory, security findings, external API dependencies, and proposed S7 remediation & launch roadmap.
  - **Hard Stop**: Do NOT implement any S7 audit fixes, release commercial modules, or activate live external providers until separate explicit owner approval after reviewing the consolidated audit report.
