# Current task — agent entry point

## 39-module readiness reclassified (2027-01-02)

- **Development Complete:** **39 / 39** (`25` internal-only + `2` Channex staging verified + `12` local mock verified).
- **External activation / pending owner gates:** prod migration `20270102100000`, Channex PMS certification submission, credentials/commercial approvals for deferred providers, and D-015 CA/legal/FRRO sign-offs.

## 39-module internal completion checkpoint (2027-01-02)

- Merged on `main` (`3fa60c3`): PR #86 (`D-016` policy), PR #87 (32 email variants), PR #88 (branding migration `20270102100000` NOT applied to prod).
- Open PR #89 (`feat/d016-email-wiring-and-ui`): mounts `EmailBrandingPanel` (`/app/settings`), `CommunicationStatusBadge` (`/app/reservations`), `/api/workspace/email-branding`, `lib/email/events.ts` (`143/143` unit tests pass).
- Open PR (`docs/reconcile-39-modules`): reconciles all 96 stale `not_implemented` entries in `requirements-register.json` (zero IDs deleted).
- **Owner decisions needed before any pilot onboarding:** approve merging PR #89 & register PR, approve prod migration `20270102100000`, confirm external integration deferrals & CA/legal/FRRO sign-offs.

## D-016 Phase 1 — Awaiting design approval (2027-01-02)

- Branch: `docs/d016-communication-policy` (docs-only; no runtime changes, migrations, or merges).
- Completed: email/schema audit, official Channex docs alignment, `D-016` & `J-02` records, and interactive desktop/mobile template previews artifact.
- Gate: **STOP FOR OWNER DESIGN APPROVAL** before connecting new HTML templates to production events or opening Phase 2 implementation PR.

## J-02 · Five-mailbox cutover · 2027-01-01

Five-mailbox retirement. Preserve the private Hostinger cron and outbox. Database authentication remains blocked. See the testing register and handover.

## J-02 · Historical Hostinger email review

One bounded Hostinger cron replaces the web timer and manual GitHub dispatcher. Production scheduling and sending remain off pending review.

The dashboard merged in #78 after 189 tests and GitGuardian passed. Hostinger automatically completed commit d84a4b2. Review the separate email branch. Keep event capture and automatic sending off pending approval. [Setup and approval gates](hostinger-mail.md)

## A-08 · Owner operations dashboard

Review the operational dashboard on feat/owner-operations. Keep the PR unmerged. No schema changes or external channel activity. The illustration was unavailable, so the design follows the current workspace.

## S8b public website review · 2027-01-01

Review the public website on `feat/public-launch` from main after #75. The #78 owner calendar informed the synthetic example. Leave #77 and #78 independent. No merge, deployment or marketing until separately approved.

## Channex staging checkpoint · D-013 · BP-T15

[Section 1](https://github.com/pradeep5849/Staypunch/actions/runs/53006907988) matched 3,000 days across two rooms and four plans. Sections 2–10 retain their original evidence. [Three revision GETs](https://github.com/pradeep5849/Staypunch/actions/runs/53014679448) verified Booking ID `5fe8810b-254e-4c7d-87e9-86edca3f55fd` on the INR resort. [Availability-only probe](https://github.com/pradeep5849/Staypunch/actions/runs/53014798421) on November 25, 2027 showed Double BAR and BB both open at four, closed at zero (task `a61230dc-d808-4a3c-9de1-f9bd2ea0ce78`) and open again at four (task `2a3ece97-96b7-4170-9e41-a2a9a8b3da65`). Twin stayed open at eight. No stuck closure observed. Preserve explicit flags and investigate differences at positive inventory.

PR #76 serializes staging calendar edits and dispatches in route order. Independent audit receipts survive transaction rollback. Unknown outcomes require reconciliation before any resend. The Next.js Node worker drains one due item every 15 seconds while running with staging enabled, binding and verified actor configured. PostgreSQL coordinates rolling quotas and Retry-After across workers sharing the database. No production activation, new services or schema changes. Disposable PostgreSQL tests with mocked HTTP cover partial failure, retry ordering and independent revision ACK. The legacy booking list GET was removed.

Pradeep Raj M J is the authorized contact. Section 11 CRS acceptance and formal certification remain open. Channex confirmed the Section 14 scope on January 1, 2027, including discarding masked virtual metadata. See the testing register. No form submission. Do not repeat the full sync or create bookings. Hostinger is the production runtime. Actions is for testing only.

Release requires passing checks and verified Hostinger health. See [certification worksheet](channex-submission.md) and [demonstration checklist](channex-demo.md).

Pending SP-001 password visibility eye icon, SP-002 mobile expandable navigation for all 39 modules and submenus with desktop unchanged, SP-003 optional billing logo and optional Booking Engine property and room photos with no photo requirement for PMS or Channel Manager. Firebase OTP remains deferred.

### Earlier planning record

Updated 2026-12-30. Read this with [handover](handover.md), [decisions](decision-log.md), [roadmap](roadmap.md), [Stage S7 plan](s7-implementation-plan.md), [19-page Gemini Blueprint Gap Register](../audits/2026-12-30-gemini-blueprint/blueprint-technical-gap-register.md), [2026-12-29 S7 post-remediation traceability](../audits/2026-12-29-s7-post-remediation/api-to-ui-traceability-matrix.md), [credential encryption readiness](../security/credential-encryption-readiness.md), [incident breach runbook](../security/incident-breach-runbook.md), [source baseline](source-baseline.md), [requirements register](requirements-register.json) and [module roadmap](module-roadmap.json).

Current focus: **Commercial Hospitality SaaS Public Website Redesign COMPLETE (`feat/public-saas-website-redesign`, PR #75) — All Internal Dev Badges/Jargon Removed from Public Pages While Preserving All 39 Authenticated Modules, Security Controls, and External Locks — PAUSED for Owner hPanel Secret Action & Separate External/Commercial Approvals**.

Reconciled live GitHub & production status (PRs #19–#75; Issue #11 closed 2026-12-13):

- **Public Commercial Hospitality SaaS Website Redesign (`PR #75`, `feat/public-saas-website-redesign`)**:
  - Removed all internal development badges, `Available` / `External Sync Disabled` / `External Integration Disabled` / `Illustrative mockup` / `Product concept` / `PLATFORM DRAFT` / `staging environment` / `sandbox` / `technical release` jargon across every public-facing page (`/`, `/features`, `/integrations`, `/pricing`, `/channel-manager`, `/property-management-system`, `/booking-engine`, `/revenue-management`, `/hotel-operations`, `/about`, `/faq`, `/blog`, `/privacy-policy`, `/terms`, `/login`, `/register`).
  - Redesigned homepage and subpages as a commercial hospitality SaaS website showcasing all 14 core capabilities, all 39 modules cleanly grouped by department, accurate upcoming partner integration rollouts, clear `Log in` / `Register` / `Request demo` actions, monochrome SVG icons, `Manrope` + `DM Sans` typography, and balanced desktop/tablet/mobile layouts (`0` overflow, `0` WCAG 2.1 AA violations).
  - Strictly preserved zero backend, database, API, RBAC, MFA, environment-variable, or authenticated workspace/admin changes (`lib/modules.ts`, `lib/module-visibility.ts`, `/app/*`, `/admin/*`, `/api/*`, `db/*` untouched). Added permanent public zero-leak regression assertions to `tests/e2e/foundation.spec.ts`.

- **Hostinger Dependency Security Patch (`PR #74`, `70eb508`, `Validate` `52689717950` + `GitGuardian` PASS)**:
  - Upgraded Next.js `16.4.6 → 16.5.2`, Nodemailer `10.6.0 → 11.4.1`, `js-yaml` `4.3.3`, and `flatted` `3.5.0` with `M-07` SMTP evidence preserved.

- **Phase 1 — Stage S7 Production Readiness VERIFIED (`main` `51a589e`)**:
  - `manual-database-migrate.yml` (`52674870890`): **22 applied migrations** (`20261229140000_s7_pricing_policies_rbac_mfa.sql`), **`164/164` RLS tables (`0` unprotected)**, **`25` append-only ledgers**, **`0` live external providers**.
  - **Single Owner Action Required in Hostinger hPanel**: Hostinger MCP / hPanel API is not connected to this VM, so the owner must set `STAYPUNCH_CREDENTIAL_ENCRYPTION_KEY` (`openssl rand -hex 32`) in Hostinger hPanel → Node.js Environment Variables per [credential-encryption-readiness.md](../security/credential-encryption-readiness.md). Production TOTP MFA & encrypted OTA credential storage fail closed safely until set.

- **Phase 2 — Complete Regular Frontend Availability MERGED (`PR #69`, `dc6882a`, `Validate` `52678600937` + `GitGuardian` PASS)**:
  - Removed obsolete commercial `Coming Soon` and internal preview/dev-status clutter from regular hotel user views (`/app/*`, `/book/[propertyId]`, `/qr/[token]`, `/register`, public showcase).
  - Wired all 39 modules in the sidebar and `/app/modules` directly to working interfaces (`25` active core modules + `14` configuration/sandbox modules with fail-closed external locks). Fixed narrow mobile `390px` badge wrapping in `app/globals.css`.

- **Phases 3 & 4 — 19-Page Gemini Blueprint Audit & Master Register Update MERGED (`PR #70`, `ba22e07`, `Validate` `52680075458` + `GitGuardian` PASS)**:
  - Extracted 31 structured entries (`BP-001`–`BP-031`) covering every page (1–19) and all 50 citations into `docs/audits/2026-12-30-gemini-blueprint/blueprint-technical-gap-register.{json,md}`.
  - Preserved all **146 original requirement IDs** untouched and added **15 traceable blueprint technical requirements (`BP-T01`–`BP-T15`, total `161`)** in `docs/planning/requirements-register.json`; recorded **`D-014`** & **`D-015`** in `decision-log.md` and updated `roadmap.md`.

- **Phase 5 — Blueprint Technical Requirements Implementation MERGED (ZERO Additional DB Migrations or Secret Changes)**:
  - **PR #71 (`aaf3e7b`, `Validate` `52681640093` + `GitGuardian` PASS)**: Dirty-range ARI coalescer, rate-limit governor (`20 ARI/min/prop`, `1,800/org`, `600/key`, `900/route`, `300/booking`), `429`/`5xx` backoff, pre-activation `Rate=0` guard, chained `derived_option`, non-stacking warning, `2:00 AM` rollover validator, entity-cap preflight, Booking.com/Traveloka checklist (`lib/s4/ari-coalescer.ts`), optional `ChannexSandboxAdapter` (`lib/s4/channex-sandbox-adapter.ts`, 403 on production), 730-day horizon (`lib/s4/sync-engine.ts`), `collectedTaxesMinor` (`lib/s4/adapter-interface.ts`), fixed obsolete 12% GST default to 5% (`lib/s3/accounting-gst-service.ts`), India `₹7,500` GST-cliff & 2-slab guardrails (`lib/s1b/gst-guardrails.ts`), rate-parity `deviceSurface`/`taxBasis` classification (`lib/s5/revenue-intelligence.ts`), UI guardrails (`components/channel-blueprint-guardrails.tsx`, `/app/channels`, `/app/revenue`), and all 8 automated Channex PMS Certification Tests (`tests/s7-blueprint-connectivity-cert.test.ts`).
  - **PR #72 (`0764ba8`, `Validate` `52683853943` + `GitGuardian` PASS; `main` push `Validate` `52684642833` PASS)**: Form III (Rule 17) foreign/OCI readiness + dual 24h clocks (`lib/s2/form-iii-readiness.ts`, `/app/front-desk`), DPDP Rules 2025 under-18 minor protection enforced in both UI and backend `lib/s5/guest-growth-service.ts` + `<=90-day` grievance SLA (`lib/s2/dpdp-compliance.ts`, `/app/guests`), high-value `>₹1,00,000` NEFT/RTGS & SaaS AutoPay/e-NACH advisory (`/app/accounting`, `/app/banquets`), Specified Premises FY / turnover / Grievance Officer email in `properties.policies` JSONB (`/app/property`), dual 6h CERT-In + 72h DPDP runbook (`docs/security/incident-breach-runbook.md`), and permanent tests (`tests/s7-blueprint-gst-form3-dpdp.test.ts`).

- **Phase 6 & Phase 7 — Full Acceptance Audit & Live Post-Deploy Verification PASSED (`0764ba8`)**:
  - Local + CI `Validate` (`52684642833`): `format:check` PASS, `lint` 0 errors, `typecheck` PASS, **`100/100` unit tests PASS**, **`46/46` PostgreSQL integration tests PASS**, **164-table restore drill PASS**, **164/164 RLS + 25 ledgers + 22 migrations verified**, **`0` npm vulnerabilities (full & prod)**, **Next.js build PASS**, and **17/17 Playwright E2E suites PASS** (including 18-step hotel lifecycle, Booking Engine, mobile `390px`, WCAG 2.1 AA).
  - Live Hostinger post-deploy checks on `https://ivory-goat-945051.hostingersite.com` (`0764ba8`):
    - `manual-admin-readiness.yml` (`52686512718`): **PASS** (`desktop 1440x1000`, `tablet 768x1024`, `mobile 390x844`, `39 active/external-locked modules`, `Browser diagnostics: {"console":0,"javascript":0,"http":0,"network":0,"blockedWrites":0,"favicon":0}`).
    - `manual-mailer-check.yml` (`52686516139`): **PASS**.
    - `manual-smtp-check.yml` (`52686519102`): **PASS**.

- **Hard Boundaries & Pending Owner/External Decisions (DO NOT proceed without separate approval)**:
  1. Owner sets `STAYPUNCH_CREDENTIAL_ENCRYPTION_KEY` in Hostinger hPanel Node.js environment variables (enables live TOTP MFA & encrypted OTA credential storage).
  2. External credentials, staging certification, and separate approval required before enabling any live OTA (Channex, SU API, AxisRooms, Booking.com, etc.), live payment gateway (Razorpay/UPI AutoPay/e-NACH), WhatsApp BSP, Google Hotel Ads, GDS, external AI, or IoT integration.
  3. Authoritative CA tax sign-off (India 2-slab GST, Specified Premises FY, SAC codes), Indian legal counsel review (DPDP Rules 2025 before 12 May 2027), and FRRO portal field confirmation (`indianfrro.gov.in/formIII/`) prior to commercial launch.
  4. Keep running on temporary Hostinger domain `ivory-goat-945051.hostingersite.com`; do NOT move to permanent production domain, make commercial provider selection, or purchase external services without explicit owner approval.

**2026-12-30 security checkpoint** — Hostinger dependency fixes are tracked in the handover and M-07 evidence. Verify automatic deployment and the next scan after merge.

**2027-01-02 security checkpoint** — The js-yaml lockfile update and local verification are recorded in the [testing register](testing-register.md).
