# Current task — agent entry point

Updated 2026-12-28. Read this with [handover](handover.md), [decisions](decision-log.md), [roadmap](roadmap.md), [Stage S1B plan](s1b-implementation-plan.md), [Stage S2 plan](s2-implementation-plan.md), [Stage S3 plan](s3-implementation-plan.md), [Stage S4 plan](s4-implementation-plan.md), [Stage S5 plan](s5-implementation-plan.md), [source baseline](source-baseline.md), [requirements register](requirements-register.json) and [module roadmap](module-roadmap.json).

Current focus: **Steps 1–5 Codebase Implementation COMPLETE — PAUSED BEFORE STAGE S5 PRODUCTION DATABASE MIGRATION (Awaiting Separate Explicit Owner Approval)**.

Reconciled live GitHub & production status (`main` through Stage S5 Slice `S5-4`, PRs #19–#54; Issue #11 closed 2026-12-13):

- **Verified live on production (Foundation + Hostinger SMTP Steps 1–6 + Stage S1B + Stage S2 + Stage S3 + Stage S4 COMPLETE)**:
  - Live Production Database: **15 migrations, 113/113 RLS tables (`0` unprotected), 18 append-only ledgers, 39 Coming Soon modules (`0` released), 0 live OTA providers** (`52351735485`).
  - Live Production Health (`https://ivory-goat-945051.hostingersite.com`): Admin readiness (`52351981388`, `0` console/JS/HTTP/network errors across desktop/tablet/mobile), `stay_mailer` (`52351985421`), and Hostinger SMTP (`52351989060`) all PASSED. `EMAIL_SENDING_ENABLED=true` remains active for manual bounded batches (`D-008`; no automatic schedule).
  - Pre-S4 Remediation & Hardening COMPLETE (2026-12-28):
    - **Step 1 (Approval A — PR #47, `e0373f4`, `Validate` `52344406383`)**: Lockfile-only remediation (`cross-spawn@7.1.2`, `typescript-eslint@8.77.0` / `minimatch@11.0.28`) → `0` vulnerabilities in both full and `--omit=dev` npm audits.
    - **Step 2 (Approval C — PR #48, `53480d3`, `Validate` `52347332564`)**: Server-stored webhook HMAC enforcement, upfront target `sandbox_enabled` check in provider migration, pre-migration notices, HSTS header, and public UI/a11y fixes.
    - **Step 3 (Approval B — PR #49, `d1840cd`, `Validate` `52350609484`)**: 39-module separated development/commercial hub (`lib/module-visibility.ts`), authorized internal preview links, and strictly read-only Super Admin workspace testing preview (`platform_inspector`, `403` on tenant write APIs, `0` auto-created records).
    - **Step 4 (Approval D)**: Stage S4 production migration (`52351735485`) + live admin readiness (`52351981388`) + mailer (`52351985421`) + SMTP (`52351989060`) all PASSED.
- **Step 5 (Approval E — Stage S5 Commercial Intelligence & Guest Growth Codebase COMPLETE on `main`, Pending Production DB Migration Approval)**:
  - **Plan PR #50** (`63b95cc`, `Validate` `52352830652`): Stage S4 exit evidence + `docs/planning/s5-implementation-plan.md`.
  - **Slice `S5-1` PR #51** (`a6198c9`, `Validate` `52355700994`): Revenue intelligence, TRevPAR/GOPPAR, demand events, competitor parity boundary, guardrailed dynamic pricing & immutable forecast backtest (`F-01`–`F-10`; +6 RLS tables → `119`, +1 ledger → `19`).
  - **Slice `S5-2` PR #52** (`e28fb82`, `Validate` `52357941616`): Fail-closed growth provider boundaries, consent-gated messaging, unified inbox, reviews, loyalty ledger, grounded AI concierge & masked digital KYC (`J-01`–`J-10`; +11 RLS tables → `130`, +2 ledgers → `21`).
  - **Slice `S5-3` PR #53** (`166371d`, `Validate` `52361309684`): Contracted partner rates, fail-closed Google Hotel Ads/GDS boundaries, price parity, campaigns/ROAS, consent-gated abandoned-cart recovery, Schema.org SEO builder, OTA localization health & group sales pipeline (`K-01`–`K-09`; +8 RLS tables → `138`, `21` immutable ledgers).
  - **Slice `S5-4` PR #54** (`feat/s5-ui-workbenches-and-e2e`): `/app/revenue`, `/app/messaging`, and `/app/growth` authorized internal preview workbenches with zero-downtime `to_regclass` pre-migration notices, separated module visibility updates (`lib/module-visibility.ts`, still `0/39` commercially released), and Playwright E2E + responsive (`1440px`/`768px`/`390px`) + WCAG 2.1 AA axe tests (`tests/e2e/s5-commercial-growth.spec.ts`).

**Hard Stop / Pending Separate Owner Approvals**:

1. Separate explicit owner approval to execute `manual-database-migrate.yml` on `main` to apply the 3 pending Stage S5 forward-only migrations (`113 → 138` RLS tables, `18 → 21` immutable ledgers, `0` live external providers, `39` Coming Soon / `0` released) and complete Stage S5 production exit verification.
2. Separate explicit owner approval before planning/starting **Stage S6** (F&B POS, Spa/Activities, Banquets, Enterprise SSO/MFA/Public API) or enabling any live commercial module, payment gateway, OTA/metasearch feed, or WhatsApp BSP.
