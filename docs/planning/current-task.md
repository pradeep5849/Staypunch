# Current task — agent entry point

Updated 2026-12-30. Read this with [handover](handover.md), [decisions](decision-log.md), [roadmap](roadmap.md), [Stage S7 plan](s7-implementation-plan.md), [19-page Gemini Blueprint Gap Register](../audits/2026-12-30-gemini-blueprint/blueprint-technical-gap-register.md), [2026-12-29 S7 post-remediation traceability](../audits/2026-12-29-s7-post-remediation/api-to-ui-traceability-matrix.md), [credential encryption readiness](../security/credential-encryption-readiness.md), [source baseline](source-baseline.md), [requirements register](requirements-register.json) and [module roadmap](module-roadmap.json).

Current focus: **Phases 1–4 COMPLETE (S7 Production DB Migrated & Verified, Phase 2 Regular Frontend Availability Merged in PR #69, 19-Page Gemini Blueprint Gap Register & Master Requirements Register Updated to 161 IDs) — Proceeding Immediately to Phase 5 Blueprint Technical Implementation (`BP-T01`–`BP-T15`)**.

Reconciled live GitHub & production status (PRs #19–#69; Issue #11 closed 2026-12-13):

- **Phase 1 — Stage S7 Production Readiness VERIFIED on `main` (`51a589e`)**:
  - `manual-database-migrate.yml` (`52674870890`): **22 applied migrations** (`20261229140000_s7_pricing_policies_rbac_mfa.sql`), **`164/164` RLS tables (`0` unprotected)**, **`25` append-only ledgers**, **`0` live external providers**.
  - `manual-admin-readiness.yml` (`52675445591`), `manual-mailer-check.yml` (`52675449144`), `manual-smtp-check.yml` (`52675452548`): ALL PASSED on live `https://ivory-goat-945051.hostingersite.com`; `npm audit` & `npm audit --omit=dev` = `0` vulnerabilities.
  - **Owner Action Required in Hostinger hPanel**: Hostinger MCP / hPanel API is not connected to this VM, so the owner must set `STAYPUNCH_CREDENTIAL_ENCRYPTION_KEY` (`openssl rand -hex 32`) in Hostinger hPanel → Node.js Environment Variables per [credential-encryption-readiness.md](../security/credential-encryption-readiness.md). Production TOTP MFA & encrypted OTA credential storage fail closed safely until set.

- **Phase 2 — Complete Regular Frontend Availability MERGED (`PR #69`, `dc6882a`, `Validate` `52678600937` + `GitGuardian` PASS)**:
  - Removed obsolete commercial `Coming Soon` and internal preview/dev-status labels across all regular hotel user views (`/app/*`, `/book/[propertyId]`, `/qr/[token]`, `/register`, public showcase).
  - Wired all 39 modules in the sidebar and `/app/modules` directly to their working interfaces (`25` fully active core modules + `14` configuration/sandbox modules with explicit fail-closed external locks).
  - Fixed narrow mobile `390px` badge wrapping in `app/globals.css`. Preserved strict RBAC, custom roles, TOTP MFA, tenant RLS, and `live_production_enabled = false`.

- **Phases 3 & 4 — Complete 19-Page Gemini Technical Blueprint Audit & Master Register Update (`PR #70`)**:
  - Archived verbatim 19-page audit (`BP-001`–`BP-031`, Works Cited 1–50, explicit conflict & commercial register) in `docs/audits/2026-12-30-gemini-blueprint/blueprint-technical-gap-register.{json,md}`.
  - Updated `docs/planning/requirements-register.json` preserving all **146 original requirement IDs** and adding **15 new traceable technical requirements (`BP-T01`–`BP-T15`, total `161`)**; recorded `D-014` & `D-015` in `decision-log.md` and updated `roadmap.md`.

- **Next Autonomous Steps**:
  1. **Phase 5 (`PR #71` & `PR #72`)**: Implement all verified missing/incomplete technical requirements (`BP-T01`–`BP-T15`) cleanly with **ZERO additional production DB migrations or secret changes**: dirty-range coalescing ARI outbox + rate-limit governor + optional `ChannexSandboxAdapter` + 8 PMS certification tests, India `₹7,500` GST-cliff guardrails & Specified Premises FY + obsolete 12% default fix, rate-parity device-surface/tax-basis tags, Form III foreign/OCI readiness workflow, DPDP Rules 2025 minor/grievance/6h-72h breach runbook, and `>₹1,00,000` NEFT/RTGS deposit rail advisory.
  2. **Phase 6 & Phase 7**: Full platform regression & acceptance audit, post-deploy live Hostinger verification workflows, and all 14 final deliverables.
