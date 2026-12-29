# Current task — agent entry point

Updated 2026-12-29. Read this with [handover](handover.md), [decisions](decision-log.md), [roadmap](roadmap.md), [Stage S1B plan](s1b-implementation-plan.md), [Stage S2 plan](s2-implementation-plan.md), [Stage S3 plan](s3-implementation-plan.md), [Stage S4 plan](s4-implementation-plan.md), [Stage S5 plan](s5-implementation-plan.md), [Stage S6 plan](s6-implementation-plan.md), [Stage S7 plan](s7-implementation-plan.md), [2026-12-29 S7 baseline audit](../audits/2026-12-29-s7-baseline/functional-audit-report.md), [source baseline](source-baseline.md), [requirements register](requirements-register.json) and [module roadmap](module-roadmap.json).

Current focus: **Executing Owner-Approved Stage S7 (`S7-0` → `S7-4`) — P0/P1 Functional Audit Remediation, Interactive Booking Engine, Full User-Facing API-to-UI Coverage, MFA Login & Custom RBAC Enforcement, Pausing Before Stage S7 Production Database Migration**.

Reconciled live GitHub & production status (`main` at `403c700`, PRs #19–#62 merged; Issue #11 closed 2026-12-13):

- **Verified live on production (Foundation + SMTP + Stages S1B–S6 Production Exit COMPLETE)**:
  - Live Production DB (`manual-database-migrate.yml` `52495440812`): **21 applied migrations, `164/164` RLS tables (`0` unprotected), `25` append-only ledgers, `0` live external providers, `39/39` Coming Soon (`0` released)**.
  - Live Production Health (`https://ivory-goat-945051.hostingersite.com`): Admin readiness (`52495664085`), `stay_mailer` (`52495668169`), Hostinger SMTP (`52495671980`), live S6 routes, and `0` npm vulnerabilities all PASSED.

- **Approved Stage S7 Execution Sequence ([s7-implementation-plan.md](s7-implementation-plan.md))**:
  - `S7-0`: Durable baseline evidence register (82 screenshots, raw results, 197-resource API-to-UI traceability matrix).
  - `S7-1`: Pricing engine double-charge fix, per-room/per-person & 1–5+ occupancy pricing, multi-property/photos/policies, availability calendar, shared inventory & full rates/rules/restrictions/packages UI.
  - `S7-2`: Complete interactive guest-facing Booking Engine (`/book/[propertyId]`) + mobile & hotel website embed mode (sandbox/mock payments only).
  - `S7-3`: Complete PMS operations (modify, room allocation, check-in/out, payments, refunds, folio), POS room charges/reversals, QR guest dining, printable GST invoices, accounting, guest/growth UI, and staff role/removal management.
  - `S7-4`: Login MFA enforcement, runtime custom RBAC enforcement, credential encryption preflight, final 18-step/39-module/146-requirement acceptance & before/after comparison report.
  - **Hard Stop**: Pause before any new Stage S7 production database migration or production secret changes for separate explicit owner approval. Never commercially release modules or enable live external integrations.
