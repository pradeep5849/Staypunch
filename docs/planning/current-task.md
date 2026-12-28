# Current task — agent entry point

Updated 2026-12-28. Read this with [handover](handover.md), [decisions](decision-log.md), [roadmap](roadmap.md), [Stage S1B plan](s1b-implementation-plan.md), [Stage S2 plan](s2-implementation-plan.md), [Stage S3 plan](s3-implementation-plan.md), [Stage S4 plan](s4-implementation-plan.md), [Stage S5 plan](s5-implementation-plan.md), [source baseline](source-baseline.md), [requirements register](requirements-register.json) and [module roadmap](module-roadmap.json).

Current focus: **Steps 1–4 COMPLETE (Dependency Remediation PR #47, Security Hardening PR #48, Internal Testing Visibility PR #49, Stage S4 Production Migration & Exit Verification PASSED) — Proceeding into Step 5: Stage S5 Commercial Intelligence & Guest Growth (`S5-1` → `S5-4`)**.

Reconciled live GitHub & production status (`main` at `d1840cd`, PRs #19–#49 merged; Issue #11 closed 2026-12-13):

- **Verified on production (Foundation + Hostinger SMTP Steps 1–6 + Stage S1B + Stage S2 + Stage S3 + Stage S4 COMPLETE)**:
  - Super Admin & DB foundation: migrations 001–003 + `20261114053052_foundation_readiness.sql` (`43615001524`), one-time Super Admin bootstrap (`43616393604`), restricted `stay_app`/`stay_mailer` role provisioning (`43672387078`), `stay_app` password rotation (`43759478839`). Issue #11 closed.
  - **Hostinger SMTP Steps 1–6 COMPLETE**: TLS/auth verify (`49120579027`, re-verified `49292003963`, `51749560612`, `52293096757`, `52351989060`), controlled Gmail test with SPF/DKIM/DMARC PASS (`49121573263`), safety migration (`49132577577`), unified password-derived `stay_mailer` check (`49231490869`, re-verified `49291999003`, `51749557782`, `52293092442`, `52351985421`), controlled live auth email delivery (`49236747646`, `49236973555`, `49240591344`). `EMAIL_SENDING_ENABLED=true` remains active for manual bounded batches (`D-008`; no automatic schedule).
  - **Stage S1B Production Exit COMPLETE (2026-12-14)**: PRs #25–#32 merged; production migration (`49294420980`) & live admin readiness (`49294731061`) PASSED.
  - **Stage S2 Production Exit COMPLETE (2026-12-25)**: PRs #33–#37 merged; production migration (`51749313797`, `76/76` RLS), live admin readiness (`51751250119`), `stay_mailer` (`51749557782`), SMTP (`51749560612`) all PASSED.
  - **Stage S3 Production Exit COMPLETE (2026-12-28)**: PRs #38–#42 merged; production migration (`52292738859`, `100/100` RLS, `16` append-only ledgers, `14` migrations), live admin readiness (`52293087921`), `stay_mailer` (`52293092442`), SMTP (`52293096757`) all PASSED.
  - **Pre-S4 Remediation & Hardening COMPLETE (2026-12-28)**:
    - **PR #47** (`e0373f4`, `Validate` `52344406383`): Dependency remediation (`package-lock.json` only: `cross-spawn@7.1.2`, `typescript-eslint@8.77.0` / `minimatch@11.0.28`) → `0` vulnerabilities in both full and `--omit=dev` npm audits.
    - **PR #48** (`53480d3`, `Validate` `52347332564`): Server-stored webhook HMAC enforcement, upfront target `sandbox_enabled` check in provider migration, pre-migration notices, HSTS (`Strict-Transport-Security: max-age=31536000; includeSubDomains`), and public UI/a11y fixes.
    - **PR #49** (`d1840cd`, `Validate` `52350609484`): 39-module separated development/commercial hub (`lib/module-visibility.ts`), authorized internal preview links, and strictly read-only Super Admin workspace testing preview (`platform_inspector`, `403` on tenant write APIs, `0` auto-created records).
  - **Stage S4 Production Exit COMPLETE (2026-12-28)**: PRs #43–#46 merged; production migration (`52351735485`, `113/113` RLS, `18` append-only ledgers, `15` migrations, `39` Coming Soon / `0` released, `0` live OTA providers), live admin readiness (`52351981388`, `0` console/JS/HTTP/network errors across desktop/tablet/mobile), `stay_mailer` (`52351985421`), and SMTP (`52351989060`) all PASSED.

Stage S5 Execution ([s5-implementation-plan.md](s5-implementation-plan.md), preserving `D-001`–`D-013`, all 146 requirement IDs, and all 39 Coming Soon modules):

- **Slice `S5-1`**: Revenue intelligence, forecasting, competitor rate-shopping boundary & guardrailed dynamic pricing (`F-01`–`F-10`).
- **Slice `S5-2`**: Guest messaging hub, consent-gated journeys, unified inbox, reviews, loyalty & grounded AI concierge (`J-01`–`J-10`).
- **Slice `S5-3`**: Corporate/agent contracted rates, metasearch/GDS parity, ROAS campaigns, abandoned-cart recovery, website/SEO builder & group sales pipeline (`K-01`–`K-09`).
- **Slice `S5-4`**: Authorized internal preview UI workbenches, zero-downtime `to_regclass` guards, responsive & WCAG 2.1 AA Playwright E2E, pausing before Stage S5 production database migration for separate owner approval.
