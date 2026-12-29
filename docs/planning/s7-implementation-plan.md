# Stage S7 Implementation Plan — Complete Functional Remediation, Interactive Booking Engine, Full API-to-UI Coverage & MFA/RBAC Security Enforcement

- **Approved Scope**: Complete Stage S7 remediation covering all confirmed `P0` and `P1` findings from the [2026-12-29 Functional Audit](../audits/2026-12-29-s7-baseline/functional-audit-report.md), preserving all **146 original requirement IDs**, all **39 planned modules (`0/39` commercially released)**, and architectural decisions `D-001`–`D-013`.
- **Durable Baseline Evidence**: Preserved under [docs/audits/2026-12-29-s7-baseline/](../audits/2026-12-29-s7-baseline/evidence-manifest.json) (baseline audit report, raw JSON test outputs, 82 SHA-256-indexed screenshots across all 39 modules, and the 197-resource [API-to-UI Traceability Matrix](../audits/2026-12-29-s7-baseline/api-to-ui-traceability-matrix.md)).
- **Hard Guardrails**:
  - Do **not** activate live OTA, payment, WhatsApp, or external integrations.
  - Do **not** commercially release any module (`approvedReleases = {}`, `0/39` released).
  - Do **not** change production secrets without separate explicit approval.
  - **STOP before any new Stage S7 production database migration** for separate explicit owner approval (all new S7 DB columns are guarded for zero-downtime Hostinger auto-deploy safety).

---

## Bounded Sequential PR Plan

### PR `S7-0` — Durable Evidence Register & Complete 197-Resource API-to-UI Matrix (`docs/s7-evidence-register-and-plan`)

- Archive baseline functional audit report, raw 18-step JSON outputs, 82 SHA-256-indexed screenshots, and 197-resource API-to-UI traceability matrix (`user_facing`, `admin_only`, `internal_automation`, `integration_only`, `intentionally_restricted`).
- Publish this Stage S7 plan and update handover checkpoints.

### PR `S7-1` — Pricing Engine Fixes, Per-Person/Occupancy Pricing, Multi-Property/Photos/Policies & Complete Setup UI (`feat/s7-1-pricing-inventory-property-ux`)

- **Forward-only migration** (`db/migrations/20261229140000_s7_pricing_policies_rbac_mfa.sql`):
  - `rate_plans`: add `pricing_basis` (`per_room` | `per_person`) and `occupancy_guest_basis` (`adults_only` | `total_guests`).
  - `properties`: add `policies jsonb NOT NULL DEFAULT '{}'::jsonb`.
  - `memberships`: add `custom_role_id uuid REFERENCES custom_rbac_roles(id) ON DELETE SET NULL`.
  - `sessions`: add `mfa_verified_at timestamptz`.
  - Preserves `164/164` RLS tables and `25` append-only ledgers (`22` applied migrations).
- **Pricing Engine (`lib/s1b/pricing-engine.ts`, `lib/s1b/rate-service.ts`)**:
  - Fix confirmed `P0` double-charge bug when both `occupancyPricing` and `extraAdultFeeMinor` are configured.
  - Support explicit `per_room` and `per_person` pricing modes, distinct occupancy rates (`1`, `2`, `3`, `4`, `5`, `6+` within room capacity), adult/child age bands, infants, extra beds, meal packages, weekday/weekend/seasonal rules, restrictions, and OTA markups.
  - Permanent regression test suite (`tests/s7-pricing-regression.test.ts`).
- **Complete Property, Multi-Property, Rooms, Inventory & Rates UI (`components/s7-setup-tools.tsx`)**:
  - `/app/property`: Property Photos gallery (`/api/workspace/images` + delete), Property Policies editor (cancellation/child/pet/smoking/house rules), Brands & Floors UI, and self-service **Add Another Property** (`/api/workspace/properties-create`) for existing organization owners.
  - `/app/rooms`: Full occupancy & age-band inputs (`baseOccupancy`, `maxAdults`, `maxChildren`, `maxInfants`, `maxExtraBeds`, `infantMaxAge`, `childMaxAge`), Edit/Deactivate room categories (`rooms-update`), and **Shared Inventory / Whole-Property Exclusivity Unit Linking UI** (`unit-links`).
  - `/app/inventory`: Interactive **14-day Availability & Capacity Calendar Grid** (`inventory-capacity`), Release Block & Release Allotment buttons, and Owner Overbooking Authorization modal.
  - `/app/rates`: Full **1–5+ Guest Occupancy Matrix**, per-room/per-person toggle, extra-adult/child/infant/extra-bed/age-band fees, Weekend/Seasonal/Holiday Rate Rules (`rate-rules`, `rate-rules-copy`), Restrictions (`rate-restrictions`), Meal/Experience Packages (`packages`), Rate Override Request & Approval (`rate-overrides`, `rate-overrides-review`), and upgraded Quote Simulator.

### PR `S7-2` — Complete Interactive Guest-Facing Booking Engine & Website Embed (`feat/s7-2-interactive-booking-engine`)

- Replace static `/book/[propertyId]` table with a complete interactive guest booking journey (`components/booking-engine-client.tsx`):
  - Check-in / check-out date picker, adults (`1–10`), children count + individual child ages, infants, extra beds, room count.
  - Live availability, deterministic occupancy/package/tax breakdown, cancellation policies, and advance payment requirements.
  - Promo code validation (`promo-validate`), 15-minute atomic inventory hold with countdown (`inventory-holds`), guest details & privacy consent, sandbox/mock payment checkout (live PSPs strictly disabled), and printable booking confirmation.
  - Mobile-responsive (`390px`/`768px`/`1440px`) + Hotel Website Embed Mode (`?embed=1`) & embed snippet generator.

### PR `S7-3` — Complete PMS Operations, POS Room Charges, Printable GST Invoices, Accounting, Guest/Growth & Staff Management UI (`feat/s7-3-pms-pos-accounting-staff-ux`)

- `/app/reservations` & `/app/front-desk`: Modify Reservation, Room Allocation Picker on Check-in (`room-suggestions`), Room Move/Upgrade, No-Show, Reinstate, Waitlist, CRS Transfer, Itemized Folio Viewer + Charge/Reverse/Split, Manual/Sandbox Payment Capture & Refunds, Close Shift, Incidents, Lost & Found, Group Bulk Check-in/out.
- `/app/pos` & `/qr/[token]`: Post POS Order to Room Folio, Reverse Room Charge, Dining Tables, Meal Plan Entitlements, interactive **Guest QR In-Room Dining Cart**, Activity Folio Charge Picker (`/app/activities`), and Printable BEO View (`/app/banquets`).
- `/app/accounting`: **Printable GST Tax Invoice** (GSTIN, SAC/HSN, CGST/SGST/IGST split), City-Ledger Payment Settlement, Vendor Expenses & Pay, Agent Commissions & Reconcile, Cash/Bank Ledger, Payment Links, and Disputes.
- `/app/guests`, `/app/housekeeping`, `/app/messaging`, `/app/growth`, `/app/channels`, `/app/enterprise`: Edit Guest, Notes, Consents, Duplicate Merge, GDPR Anonymize (owner-only), Task Comments, Guest Request Updates, Guest Journeys, Reviews, Loyalty Member Enroll & Points, Abandoned Cart Recovery, Channel Payout Reconciliation & Content Sync, and Revoke Public API Key.
- `/app/staff`: Complete team management — create/invite staff, edit base role & assign `custom_rbac_roles`, revoke pending invitations, and remove members (last-owner protection).

### PR `S7-4` — Security Enforcement (Login MFA, Custom RBAC, Encryption Preflight) & Final 18-Step / 39-Module Acceptance (`feat/s7-4-mfa-rbac-security-and-acceptance`)

- **Enforce TOTP MFA During Login**: `/api/auth/login` issues short-lived `auth_challenges` (max 5 attempts, 5 min TTL) when user has a verified `auth_factors` row; `/api/auth/mfa-verify` validates RFC 6238 TOTP or single-use recovery code, marks `sessions.mfa_verified_at`, and sets the session cookie. Surface MFA controls in `/app/settings` as well as `/app/enterprise`.
- **Enforce Custom RBAC Consistently**: Wire `memberships.custom_role_id` into `propertyAccess()` across API, backend services, and UI without allowing privilege escalation above `base_role` or tenant-isolation bypass.
- **Credential Encryption Preflight**: Add `scripts/check-credential-encryption.ts` and `docs/security/credential-encryption-readiness.md` (zero production secret modifications; separate owner approval documented).
- **Final Acceptance & Regression**: Permanent Playwright E2E 18-step hotel lifecycle suite (`tests/e2e/s7-complete-hotel-lifecycle.spec.ts`), security/privilege-escalation integration suite (`tests/integration/s7-mfa-rbac-security.test.ts`), updated API-to-UI traceability matrix (`100%` of user-facing resources wired), refreshed screenshots comparing before vs after S7, 164-table restore drill, and **HARD STOP before Stage S7 production DB migration**.
