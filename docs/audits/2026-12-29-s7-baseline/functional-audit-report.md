# StayPunch360 — Stage S6 Production Exit & Complete Functional / Usability Audit (Proposed Stage S7)

**Audit Date**: 2026-12-29  
**Audited Baseline**: `main` at `403c700` (PR #62 merged; `0` open PRs; StayPunch360 exclusively)  
**Production Environment**: `https://ivory-goat-945051.hostingersite.com` (read-only verification only; zero production hotel/guest records created)  
**Isolated Test Environment**: Disposable Docker PostgreSQL 17 + `next start` production build on `http://localhost:3100` (`Malabar Heritage Resort & Villas` + `Rival Isolated Inn`)  
**Commercial Release Status**: **0 / 39 Released** (`approvedReleases = {}`; all 39 `Coming Soon` locks verified intact)  
**Dependency Audit**: **0 vulnerabilities** (`npm audit --json` and `npm audit --omit=dev --json`)

> [!IMPORTANT]
> **Read-Only Audit Boundary Enforced**: After completing the owner-approved Phase 1 Stage S6 production exit, **zero production writes and zero repository code changes** were made during Phases 2–4. No requirement has been marked complete merely because schema or UI exists. No audit fixes will be implemented until explicit owner approval.

---

## 1. Phase 1 — Stage S6 Production Exit (100% Verified Live)

| Check                                 | Workflow / Evidence                                             | Measured Result                                                                                                                                                                                                                                                                                     |
| ------------------------------------- | --------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Backup & Restore Readiness**        | `npm run db:restore-drill` (PR #60 CI `52490412874`)            | **PASS** — `164` tables dumped, restored into fresh DB, row-count reconciled, RLS retained, runtime isolation verified, `0` released modules.                                                                                                                                                       |
| **Production S6 Migrations**          | `manual-database-migrate.yml` (`52495440812`)                   | **PASS** — `publicTablesWithRls: 164`, `unprotectedPublicTables: 0`, `appendOnlyLedgersVerified: 25`, `appliedMigrationsCount: 21` (`20261229110000_s6_enterprise_sso_mfa_api.sql`), `liveExternalProvidersCount: 0`, `featureRegistryTotal: 39`, `featureRegistryReleased: 0`.                     |
| **Live Admin Readiness**              | `manual-admin-readiness.yml` (`52495664085`)                    | **PASS** — Desktop (`1440x1000`), Tablet (`768x1024`), Mobile (`390x844`), `39 Coming Soon`, `Browser diagnostics: {"console":0,"javascript":0,"http":0,"network":0,"blockedWrites":0,"favicon":0}`.                                                                                                |
| **Live Mailer DB Role**               | `manual-mailer-check.yml` (`52495668169`)                       | **PASS** — Restricted `stay_mailer` role verified read-only.                                                                                                                                                                                                                                        |
| **Live Hostinger SMTP**               | `manual-smtp-check.yml` (`52495671980`)                         | **PASS** — Implicit TLS & authentication verified without sending mail.                                                                                                                                                                                                                             |
| **Live S6 Routes & Security Headers** | `curl` against `https://ivory-goat-945051.hostingersite.com`    | **PASS** — `/app/pos`, `/app/activities`, `/app/banquets`, `/app/enterprise` all live with `NEXT_REDIRECT;replace;/login;307;`, `Strict-Transport-Security: max-age=31536000; includeSubDomains`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, and strict `Content-Security-Policy`. |
| **Dependency Vulnerabilities**        | `npm audit --json` & `npm audit --omit=dev --json`              | **PASS** — `0` critical, `0` high, `0` moderate, `0` low (`total: 0`).                                                                                                                                                                                                                              |
| **Checkpoint PR**                     | PR #62 (`403c700`, `Validate` `52496210196` + GitGuardian PASS) | **MERGED** — Stage S6 module statuses kept at `Ready for Internal Testing` pending this audit (no inflated statuses).                                                                                                                                                                               |

---

## 2. Phase 2 — Complete 18-Step Hotel Lifecycle Audit (Isolated Disposable DB)

Every step below was executed live against an isolated PostgreSQL 17 container and local production Next.js server (`scratch/run-s7-audit.ts` + `scratch/verify-18-steps-exact.ts`).

> **Rating Key**:
>
> - **PASS (UI + API)**: End-to-end hotelier workflow works in both browser UI and API with no material gaps.
> - **PARTIAL (Backend Works, UI/Flow Gaps)**: Database & API succeed (`HTTP 200`), but key hotelier controls are missing from the UI, or a real bug/external dependency limits real-world use.
> - **GAP / BUG**: Confirmed defect or missing core capability blocking commercial hotel operation.

|   # | Hotel Lifecycle Step                                         | Rating                                            | Verified Working (Measured)                                                                                                                                                                                                                                                       | Confirmed Bugs, Missing UI & Gaps                                                                                                                                                                                                                                                                                                      |
| --: | ------------------------------------------------------------ | ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
|   1 | **Hotel owner registration & verification**                  | **PASS (with D-008 note)**                        | `/register` creates user, org, `pending` property, `owner` membership, trial subscription; `email_outbox` queues verification mail (`kind=verification`); single-use `auth_tokens` created; unverified banner renders on `/app`.                                                  | Verification email delivery still requires manual `manual-email-delivery.yml` dispatch (`D-008`; no automatic cron scheduler yet).                                                                                                                                                                                                     |
|   2 | **Super Admin hotel approval**                               | **PASS**                                          | `/admin/properties` displays pending hotels; `POST /api/admin/properties` (`200`) transitions `pending → active`; read-only testing preview link works even beyond 50 properties.                                                                                                 | None for core approval flow.                                                                                                                                                                                                                                                                                                           |
|   3 | **Subscription plans & module permissions**                  | **PASS (Commercial Lock) / PARTIAL (Billing UI)** | 3 plans seeded; `POST /api/admin/modules` rejects `releaseState="released"` (`400`); `POST /api/modules/booking-engine` blocked (`400`/`403`); `0/39` commercially released.                                                                                                      | Per-property entitlement overrides and SaaS invoices/dunning (`saas-invoices`, `saas-dunning`) have no self-service upgrade/invoice UI on `/app/subscription`.                                                                                                                                                                         |
|   4 | **Property config, photos, amenities & policies**            | **PARTIAL**                                       | `POST /api/workspace/property` (`200`) saves global country/IANA timezone/ISO 4217 currency/locale/check-in/check-out/night-audit cutoff & amenities; `POST /api/workspace/images` (`200`) stores photos.                                                                         | **UI GAP**: `/app/property` has **no photo gallery/upload UI**, **no property policy editor** (cancellation, child, pet, smoking, house rules), and **no brand/floor creation UI** (`brands` & `floors` are API-only).                                                                                                                 |
|   5 | **Room category creation & individual room setup**           | **PARTIAL**                                       | `POST /api/workspace/rooms` (`200`) creates all 8 accommodation kinds (rooms, villas, cottages, tents, dorms, entire property, spaces); `POST /api/workspace/units` (`200`) creates individual rooms (`VILLA-101`, `ESTATE-FULL`).                                                | **UI GAP**: `/app/rooms` has **no Edit or Deactivate/Delete controls** for existing room categories or physical units.                                                                                                                                                                                                                 |
|   6 | **Occupancy configuration (adults, children, age bands)**    | **PARTIAL**                                       | Backend `room_types` persists `base_occupancy=2`, `max_adults=5`, `max_children=3`, `max_infants=2`, `max_extra_beds=2`, `infant_max_age=2`, `child_max_age=11`.                                                                                                                  | **UI GAP**: `/app/rooms` form only exposes total `Guest capacity` and `Number of units` — **none** of the occupancy/age-band fields exist in the UI.                                                                                                                                                                                   |
|   7 | **Per-room & per-person pricing**                            | **PARTIAL — CONFIRMED BUG**                       | Per-room `baseRateMinor` + `extraAdultFeeMinor` works; per-person package components (`per_person_per_night`, `per_person_per_stay`) work.                                                                                                                                        | **P0 BUG (Double-Charge)**: In `lib/s1b/pricing-engine.ts`, when BOTH `occupancyPricing["3"]=750000` AND `extraAdultFeeMinor=150000` are set (`baseOccupancy=2`), 3 adults is billed `750000 + 150000 = 900000` (double-charging the 3rd adult by INR 1,500!). Also no explicit `per_person` room-rate pricing mode (`rate × guests`). |
|   8 | **Different rates for 2, 3, 4 & 5 guests**                   | **PARTIAL**                                       | Backend `quote-preview` (`200`) accurately prices 2 (`₹7,392` @ 12% GST), 3 (`₹9,735` @ **18% GST** auto-slab!), 4 (`₹11,682` @ 18%), and 5 (`₹13,629` @ 18%) adults via `occupancyPricing`.                                                                                      | **UI GAP**: `/app/rates` Create Rate Plan form has **zero inputs** for 2/3/4/5-guest `occupancyPricing`, `extraAdultFeeMinor`, `childFeeMinor`, `infantFeeMinor`, or `ageBandFees`. Edge case: keys strictly on `String(adults)`, not total billable guests.                                                                           |
|   9 | **Weekend, seasonal, meal package & extra-bed pricing**      | **PARTIAL**                                       | Backend `rate-rules` (`200` seasonal +10%, weekend +20%), `packages` (`200`), and `quote-preview` (`200`) verified: Friday `2027-01-01` applied `rule:weekend:Weekend +20%` (`₹7,200`) + child age-8 (`₹1,200`) + extra bed (`₹1,500`) = `₹9,900` + 12% GST `₹1,188` = `₹11,088`. | **UI GAP**: `/app/rates` has **zero UI forms** for weekend/seasonal/holiday rules (`rate-rules`), restrictions (`rate-restrictions`: MinLOS/CTA/CTD/StopSell), meal/experience packages (`packages`), extra-bed fees, or rate override requests/approvals. Quote simulator lacks child-age, extra-bed & package selectors.             |
|  10 | **Inventory availability, shared inventory & blocking**      | **PARTIAL**                                       | `unit-links` (`200`, `exclusive_parent` linking `ESTATE-FULL → VILLA-101`), `inventory-blocks` (`200`, reduced `3 → 2` sellable on `2027-01-03..04`), and `inventory-availability` (`200`) all work atomically.                                                                   | **UI GAP**: `/app/inventory` has **no date-grid availability calendar** (`inventory-capacity` is API-only), **no Release Block / Release Allotment buttons**, **no Shared-Inventory Unit Linking UI**, and **no Overbooking Authorization UI**.                                                                                        |
|  11 | **Booking Engine guest-facing experience**                   | **PARTIAL — MAJOR LAUNCH GAP**                    | `/book/[propertyId]` renders (`HTTP 200`, `0` errors/overflow) with settlement disclosure, UTM attribution, room/rate comparison, and packages; anonymous access strictly blocked (`→ /login`).                                                                                   | **P0 LAUNCH GAP**: `/book/[propertyId]` is currently a **static read-only table** — no date-range picker, no guest/child/age selector, no live quote/tax calculator, no promo code box, no add-on cart, no 15-min hold timer, and no guest checkout flow.                                                                              |
|  12 | **Direct reservations, advance payments & confirmations**    | **PARTIAL**                                       | `POST /api/workspace/reservations` (`200`), `folios-open` (`200`) succeed atomically. `provider="simulator"` correctly fails closed (`403`) in `NODE_ENV=production` (`next start`), enforcing live payment safety.                                                               | **UI GAP**: `/app/reservations` has **no payment capture UI** (`payment-intents`, `manual_property`), **no folio line-item/statement viewer**, and **no confirmation voucher/email preview**.                                                                                                                                          |
|  13 | **Booking modification, cancellation & refunds**             | **PARTIAL**                                       | `reservations-modify` (`200`, extended stay & changed adults), `reservations-cancel` (`200`, released inventory) work cleanly in API; `refunds` verified in S2 integration tests.                                                                                                 | **UI GAP**: `/app/reservations` has a Cancel button, but **no UI** for Modifying dates/room/guests, Reinstating cancelled bookings, Marking No-Show, or Processing Refunds.                                                                                                                                                            |
|  14 | **Guest check-in, room allocation & checkout**               | **PARTIAL**                                       | `reservations-check-in` (`200`, assigned `VILLA-101`) and `reservations-check-out` (`200`) succeed cleanly; `/app/front-desk` supports housekeeping state, group blocks, open shift, and night audit.                                                                             | **UI GAP**: Check-in button in `/app/reservations` does not prompt to pick a specific room/unit (`room-suggestions` & `reservations-room-move` are API-only); `/app/front-desk` lacks Close Shift, Incident Log, and Lost & Found UI forms.                                                                                            |
|  15 | **Restaurant POS, activities, banquets & guest services**    | **PARTIAL**                                       | QR-token-verified room-service POS order (`200`), waiver-verified Spa booking posted to room folio (`200`), Banquet venue/event/profitability (`200`), and Guest QR portal `/qr/[token]` (`HTTP 200`) all work.                                                                   | **UI GAP**: `/app/pos` lacks UI buttons for Post to Room Folio, Reverse Room Charge, Dining Table Floor Map, and Meal Plan Entitlements (all work via API). Guest `/qr/[token]` portal lacks an interactive in-room dining menu cart.                                                                                                  |
|  16 | **GST invoices, accounting & financial reports**             | **PARTIAL**                                       | India B2B GST tax invoice with valid checksum GSTIN & SAC `996311` (`200`), double-entry night-audit journal (`200`), and reconciled Daily Manager / Owner Rollup reports work cleanly.                                                                                           | **UI GAP**: No printable/PDF GST invoice template; vendor expenses, agent commissions, cash/bank ledger, city-ledger payment settlement, payment links, and payment disputes are API-only (no UI forms on `/app/accounting`).                                                                                                          |
|  17 | **Channel Manager mapping, sync & reconciliation (mock)**    | **PARTIAL (Mock Only)**                           | Mock route (`200`), AES-256-GCM credentials (`200`), room/rate mappings (`200`), outbox processing (`200`), and reconciliation work on `mock-ota-provider`.                                                                                                                       | **EXTERNAL DEPENDENCY**: SU API, AxisRooms, and all direct OTAs (Booking.com, Agoda, Expedia, Airbnb, MakeMyTrip, Goibibo) are fail-closed stubs awaiting official specs & sandbox credentials. Payout reconciliation & manual reservation poll are API-only.                                                                          |
|  18 | **Multi-property, staff permissions & hotel data isolation** | **PARTIAL (Security PASS)**                       | Cross-tenant read (`403`), cross-tenant write (`403`), and Super Admin non-member write (`403`) strictly blocked; staff invite (`200`) works cleanly.                                                                                                                             | **FUNCTIONAL GAP**: Existing organization owners have **no UI or workspace API** to add a 2nd/3rd property under their org (`hasAddSecondPropertyUi=false`). `/app/staff` lacks Edit Role, Assign Custom RBAC Role, Revoke Invite, and Remove Member UI.                                                                               |

---

## 3. Phase 3 — Frontend, Responsive & Usability Audit (43 Routes + All 39 Modules)

### 3.1 Automated Browser Health Across All 43 Routes (`1440px` / `768px` / `390px`)

- **Public Website (`5` routes)**: `/`, `/login`, `/register`, `/reset-password`, `/booking-engine` — all `HTTP 200`, `0` console/JS/network errors, `0` horizontal overflow at `1440px`, `768px`, and `390px`.
- **Super Admin Dashboard (`12` routes)**: `/admin`, `/admin/properties`, `/admin/customers`, `/admin/subscriptions`, `/admin/plans`, `/admin/modules`, `/admin/integrations`, `/admin/leads`, `/admin/support`, `/admin/analytics`, `/admin/settings`, `/admin/audit` — all `HTTP 200`, `0` errors, `0` overflow across all 3 viewports.
- **Guest Preview Portals (`2` routes)**: `/book/[propertyId]`, `/qr/[token]` — both `HTTP 200`, `0` errors, `0` overflow.
- **Property Workspace (`25` routes)**: `/app` through `/app/settings` (including all S1B, S2, S3, S4, S5, and S6 routes) — all `HTTP 200`, `0` errors, `0` overflow across all 3 viewports.
- **API-vs-UI Surface Audit**: Out of **197** workspace API resources in `app/api/workspace/[resource]/route.ts`, **102** are wired to browser UI controls and **~70+ POST mutations** exist only in the backend API with no browser UI yet (detailed in Section 5).

### 3.2 Screenshots — Public Website, Guest Portals & Super Admin Dashboard

```carousel
![Public Marketing Home Page (/, 1440px)](./screenshots/pub-home-1440.png)
<!-- slide -->
![Property Owner Registration (/register, 1440px)](./screenshots/pub-register-1440.png)
<!-- slide -->
![Guest-Facing Booking Engine Preview — Static Table Only (/book/[propertyId], 1440px)](./screenshots/book-engine-preview-1440.png)
<!-- slide -->
![Scoped In-House Guest QR Services Portal (/qr/[token], 1440px)](./screenshots/guest-qr-portal-1440.png)
<!-- slide -->
![Super Admin Platform Dashboard (/admin, 1440px)](./screenshots/admin-dashboard-1440.png)
<!-- slide -->
![Super Admin Properties & Read-Only Inspection (/admin/properties, 1440px)](./screenshots/admin-properties-1440.png)
<!-- slide -->
![Super Admin 39-Module Technical Release Gate (/admin/modules, 1440px)](./screenshots/admin-modules-1440.png)
<!-- slide -->
![Super Admin Connectivity Governance (/admin/integrations, 1440px)](./screenshots/admin-integrations-1440.png)
```

### 3.3 Screenshots — Property Workspace Workbenches (Core through Stage S6)

```carousel
![Property Dashboard (/app, 1440px)](./screenshots/app-dashboard-1440.png)
<!-- slide -->
![Property Global Onboarding & Profile (/app/property, 1440px)](./screenshots/app-property-1440.png)
<!-- slide -->
![Rooms & Individual Units (/app/rooms, 1440px)](./screenshots/app-rooms-1440.png)
<!-- slide -->
![Inventory Blocks & Allotments (/app/inventory, 1440px)](./screenshots/app-inventory-1440.png)
<!-- slide -->
![Rates, Worldwide Taxes & Quote Simulator (/app/rates, 1440px)](./screenshots/app-rates-1440.png)
<!-- slide -->
![Channel Manager & D-013 Connectivity (/app/channels, 1440px)](./screenshots/app-channels-1440.png)
<!-- slide -->
![Reservations & Folios (/app/reservations, 1440px)](./screenshots/app-reservations-1440.png)
<!-- slide -->
![Guest CRM, Consents & Promos (/app/guests, 1440px)](./screenshots/app-guests-1440.png)
<!-- slide -->
![Front Desk, Groups & Night Audit (/app/front-desk, 1440px)](./screenshots/app-front-desk-1440.png)
<!-- slide -->
![Housekeeping, Linen & QR Tokens (/app/housekeeping, 1440px)](./screenshots/app-housekeeping-1440.png)
<!-- slide -->
![Maintenance Assets & Tickets (/app/maintenance, 1440px)](./screenshots/app-maintenance-1440.png)
<!-- slide -->
![Accounting, GST Invoicing & Journals (/app/accounting, 1440px)](./screenshots/app-accounting-1440.png)
<!-- slide -->
![Reports, KPIs & Multi-Currency Rollup (/app/reports, 1440px)](./screenshots/app-reports-1440.png)
<!-- slide -->
![Revenue Intelligence & Dynamic Pricing (/app/revenue, 1440px)](./screenshots/app-revenue-1440.png)
<!-- slide -->
![Guest Messaging, Loyalty, Grounded AI & KYC (/app/messaging, 1440px)](./screenshots/app-messaging-1440.png)
<!-- slide -->
![Distribution, Metasearch, SEO & Group Sales (/app/growth, 1440px)](./screenshots/app-growth-1440.png)
<!-- slide -->
![F&B POS, KOT & Retail Stock (/app/pos, 1440px)](./screenshots/app-pos-1440.png)
<!-- slide -->
![Spa, Activities, Concierge & Owner Portal (/app/activities, 1440px)](./screenshots/app-activities-1440.png)
<!-- slide -->
![Banquets, Weddings & BEOs (/app/banquets, 1440px)](./screenshots/app-banquets-1440.png)
<!-- slide -->
![Enterprise SSO, TOTP MFA, Custom RBAC & Public API (/app/enterprise, 1440px)](./screenshots/app-enterprise-1440.png)
```

### 3.4 Individual Captured Screenshots Across All 39 Planned Modules

All **39 individual module captures** (`mod-01-dashboard.png` through `mod-39-settings.png`) were captured from live `/app/modules` on the isolated test hotel (`audit_s7_screenshots/`). Shown in 3 grouped carousels (Modules 1–13, 14–26, 27–39):

```carousel
![01 Dashboard](./screenshots/mod-01-dashboard.png)
<!-- slide -->
![02 Property Setup](./screenshots/mod-02-property-setup.png)
<!-- slide -->
![03 Staff & Roles](./screenshots/mod-03-staff-roles.png)
<!-- slide -->
![04 Reports & Analytics](./screenshots/mod-04-reports-analytics.png)
<!-- slide -->
![05 Booking Engine](./screenshots/mod-05-booking-engine.png)
<!-- slide -->
![06 PMS & Front Desk](./screenshots/mod-06-pms-front-desk.png)
<!-- slide -->
![07 Central Reservations](./screenshots/mod-07-central-reservations.png)
<!-- slide -->
![08 Group Bookings](./screenshots/mod-08-group-bookings.png)
<!-- slide -->
![09 Guest CRM](./screenshots/mod-09-guest-crm.png)
<!-- slide -->
![10 Inventory Management](./screenshots/mod-10-inventory-management.png)
<!-- slide -->
![11 Channel Manager](./screenshots/mod-11-channel-manager.png)
<!-- slide -->
![12 OTA Mapping](./screenshots/mod-12-ota-mapping.png)
<!-- slide -->
![13 Revenue Management](./screenshots/mod-13-revenue-management.png)
```

```carousel
![14 Rate Shopping](./screenshots/mod-14-rate-shopping.png)
<!-- slide -->
![15 Rate Management](./screenshots/mod-15-rate-management.png)
<!-- slide -->
![16 Dynamic Pricing](./screenshots/mod-16-dynamic-pricing.png)
<!-- slide -->
![17 Google Hotel Ads](./screenshots/mod-17-google-hotel-ads.png)
<!-- slide -->
![18 GDS & Wholesalers](./screenshots/mod-18-gds-wholesalers.png)
<!-- slide -->
![19 Housekeeping](./screenshots/mod-19-housekeeping.png)
<!-- slide -->
![20 Maintenance](./screenshots/mod-20-maintenance.png)
<!-- slide -->
![21 Restaurant POS](./screenshots/mod-21-restaurant-pos.png)
<!-- slide -->
![22 Resort Activities](./screenshots/mod-22-resort-activities.png)
<!-- slide -->
![23 Events & Banquets](./screenshots/mod-23-events-banquets.png)
<!-- slide -->
![24 QR Guest Services](./screenshots/mod-24-qr-guest-services.png)
<!-- slide -->
![25 Payments & Refunds](./screenshots/mod-25-payments-refunds.png)
<!-- slide -->
![26 Accounting & GST](./screenshots/mod-26-accounting-gst.png)
```

```carousel
![27 OTA Reconciliation](./screenshots/mod-27-ota-reconciliation.png)
<!-- slide -->
![28 Corporate Ledger](./screenshots/mod-28-corporate-ledger.png)
<!-- slide -->
![29 WhatsApp & Messaging](./screenshots/mod-29-whatsapp-messaging.png)
<!-- slide -->
![30 WhatsApp Automation](./screenshots/mod-30-whatsapp-automation.png)
<!-- slide -->
![31 AI & Automation](./screenshots/mod-31-ai-automation.png)
<!-- slide -->
![32 AI Chatbot](./screenshots/mod-32-ai-chatbot.png)
<!-- slide -->
![33 Loyalty & Promotions](./screenshots/mod-33-loyalty-promotions.png)
<!-- slide -->
![34 Marketing & Reviews](./screenshots/mod-34-marketing-reviews.png)
<!-- slide -->
![35 Multi-property](./screenshots/mod-35-multi-property.png)
<!-- slide -->
![36 Integrations & API](./screenshots/mod-36-integrations-api.png)
<!-- slide -->
![37 Security & Audit](./screenshots/mod-37-security-audit.png)
<!-- slide -->
![38 Subscription Billing](./screenshots/mod-38-subscription-billing.png)
<!-- slide -->
![39 Settings](./screenshots/mod-39-settings.png)
```

---

## 4. Phase 4 — Honest Module-Wise & Requirement-Wise Implementation Audit

### 4.1 All 39 Modules — Functional Reality vs Current Label

|   # | Module                 | Current UI Label           | Honest Functional Audit Verdict        | What Actually Works End-to-End (UI + API)                                                                                    | Pending Functional / UI / External Gaps                                                                                                                                                            |
| --: | ---------------------- | -------------------------- | -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
|   1 | `dashboard`            | Verified                   | **Operational (Core)**                 | Property KPIs, multi-property summary table, Super Admin KPIs                                                                | Missing live arrivals/departures/in-house operational widgets                                                                                                                                      |
|   2 | `property-setup`       | Verified                   | **Partial (UI Gaps)**                  | Global country/timezone/currency/locale/business-date setup, amenities, templates, CSV import, buildings                     | No photo gallery UI (`images` API-only), no policy editor, no brands/floors UI                                                                                                                     |
|   3 | `staff-roles`          | Ready for Internal Testing | **Partial (Auth & UI Gaps)**           | Invite staff/manager, base RBAC (`owner`/`manager`/`staff`), custom RBAC definition & SSO config tables                      | Custom RBAC not yet bound to users or enforced in `propertyAccess()`; no edit/remove member UI; live SSO disabled                                                                                  |
|   4 | `reports-analytics`    | Verified                   | **Operational (Core)**                 | Daily Manager KPIs, multi-currency Owner Rollup, custom report defs, CSV/XLSX export with SHA-256 lineage                    | No scheduled email report delivery worker                                                                                                                                                          |
|   5 | `booking-engine`       | Verified                   | **Partial — Static Preview Only**      | `/book/[propertyId]` renders settlement disclosure, UTM tags, room/rate table, packages                                      | **No interactive guest date/guest picker, live quote, promo box, hold timer, or checkout flow**; anonymous access locked                                                                           |
|   6 | `pms-front-desk`       | Verified                   | **Partial (UI Gaps)**                  | Check-in/out, housekeeping state, group blocks, open shift, night audit day-close                                            | No room assignment picker on check-in, no room-move UI, no close-shift/incidents/lost-and-found UI (all API-only)                                                                                  |
|   7 | `central-reservations` | Verified                   | **Partial (UI Gaps)**                  | Create reservation, open folio, confirm/cancel in UI; modify/waitlist/CRS-transfer/deposit-sweep in API                      | No UI for modify, reinstate, no-show, waitlist, or cross-property CRS transfer                                                                                                                     |
|   8 | `group-bookings`       | Verified                   | **Partial (UI Gaps)**                  | Create group blocks (`/app/front-desk`) and group sales pipeline (`/app/growth`)                                             | Bulk group check-in/out (`group-bookings-bulk`) and rooming-list import are API-only                                                                                                               |
|   9 | `guest-crm`            | Verified                   | **Partial (UI Gaps)**                  | Create guest, reg card templates & capture, promo codes                                                                      | Edit guest, duplicate merge, guest notes, explicit consent toggle, GDPR anonymization are API-only                                                                                                 |
|  10 | `inventory-management` | Verified                   | **Partial (UI Gaps)**                  | Create OOO/OOS/maintenance/owner blocks & allotments; atomic ledger & concurrency locks verified                             | No interactive date-grid calendar UI, no release block/allotment buttons, no shared-inventory `unit-links` UI, no overbooking UI                                                                   |
|  11 | `channel-manager`      | Verified                   | **Sandbox/Mock Only**                  | Full D-013 single-active-route, encrypted credentials, ARI sync, outbox/DLQ, migration on `mock-ota-provider`                | **External Dependency**: SU API, AxisRooms & direct OTAs require official specs + sandbox certification                                                                                            |
|  12 | `ota-mapping`          | Verified                   | **Operational (Mock)**                 | Room mappings, rate mappings, commercial markup/stop-sell rules & unmapped warnings in `/app/channels`                       | Live partner extranet mapping pull awaits real OTA adapters                                                                                                                                        |
|  13 | `revenue-management`   | Verified                   | **Operational (Internal)**             | TRevPAR/GOPPAR KPIs, budgets, demand events, channel mix, immutable forecast backtests                                       | Needs automated daily scheduled backtest runner                                                                                                                                                    |
|  14 | `rate-shopping`        | Verified                   | **Manual / Licensed Boundary**         | Manual/licensed competitor rate parity snapshots (zero scraping) & parity gap tracking                                       | External licensed rate-shopper feed requires commercial contract                                                                                                                                   |
|  15 | `rate-management`      | Verified                   | **Partial — P0 Bug + Major UI Gaps**   | Basic rate plan creation, worldwide taxes, basic quote simulator                                                             | **P0 double-charge bug** (`occupancyPricing` + `extraAdultFeeMinor`); **no UI** for 2/3/4/5-guest rates, child age bands, extra beds, weekend/seasonal rules, restrictions, packages, or overrides |
|  16 | `dynamic-pricing`      | Verified                   | **Operational (Internal)**             | Guardrailed min/max minor-unit rules, recommendations, approve/override audit trail                                          | Auto-publish to live channels awaits certified OTA adapters                                                                                                                                        |
|  17 | `google-hotel-ads`     | Verified                   | **Sandbox/Fail-Closed**                | Feed profile configuration, price parity checks, ROAS attribution (`live_production_enabled=false` DB lock)                  | Google Hotel Center partner feed certification required                                                                                                                                            |
|  18 | `gds-wholesalers`      | Verified                   | **Sandbox/Fail-Closed**                | Contracted partner net rates & GDS/wholesaler feed profiles (`live_production_enabled=false` DB lock)                        | Commercial GDS (Amadeus/Sabre/Travelport) / wholesaler contracts required                                                                                                                          |
|  19 | `housekeeping`         | Verified                   | **Partial (UI Gaps)**                  | Unit housekeeping state machine, task dispatch/update, linen/minibar stock, QR token issuance                                | SLA escalation sweep & staff task comments are API-only                                                                                                                                            |
|  20 | `maintenance`          | Verified                   | **Operational (Core)**                 | Assets, preventive ticket generation, tickets with automatic OOO/OOS block linkage                                           | No recurring cron scheduler for preventive maintenance                                                                                                                                             |
|  21 | `restaurant-pos`       | Ready for Internal Testing | **Partial (UI Gaps)**                  | Outlets, menu/retail SKUs, orders, KOT station queue, mark served, append-only stock receipts                                | Dining tables, meal-plan entitlements, Post-to-Room-Folio & Reverse-Room-Charge buttons missing from UI (all work in API)                                                                          |
|  22 | `resort-activities`    | Ready for Internal Testing | **Operational (Internal)**             | Spa/activity resources, mandatory waiver enforcement, overlap/capacity locks, concierge transfers, owner portal & statements | Activity booking UI lacks guest/folio picker to auto-post `activity_charge` (works in API)                                                                                                         |
|  23 | `events-banquets`      | Ready for Internal Testing | **Operational (Internal)**             | Banquet venues, overlap protection, wedding/event CRM, exact profitability margins, BEOs                                     | No printable BEO sheet or event invoice link button                                                                                                                                                |
|  24 | `qr-guest-services`    | Ready for Internal Testing | **Partial (UI Gaps)**                  | Scoped stay-bound `/qr/[token]` portal with live housekeeping/concierge requests                                             | Guest `/qr/[token]` page lacks an interactive in-room dining POS ordering menu (QR POS order works in API only)                                                                                    |
|  25 | `payments-refunds`     | Verified                   | **Sandbox/Fail-Closed + UI Gaps**      | Append-only folios, PSP boundary (`simulator` blocked in prod), payment intents/reconcile/refunds in API                     | No UI for payments, refunds, payment links, or disputes; live PSP (Razorpay/Stripe) adapters not yet implemented                                                                                   |
|  26 | `accounting-gst`       | Verified                   | **Partial (UI Gaps)**                  | India GST/global tax invoices, corporate accounts, double-entry night-audit journals                                         | No printable/PDF GST invoice; vendor expenses, agent commissions, cash/bank ledger, city-ledger settlement are API-only                                                                            |
|  27 | `ota-reconciliation`   | Verified                   | **Partial (Mock + UI Gap)**            | Extranet ARI drift reconciliation & auto-replay in `/app/channels`                                                           | Commission/payout variance reconciliation (`channel-payout-reconcile`) is API-only; live OTA statements await adapters                                                                             |
|  28 | `corporate-ledger`     | Ready for Internal Testing | **Partial (UI Gaps)**                  | Corporate accounts, AR/AP aging display, contracted rates, villa/owner split statements                                      | Folio split to city ledger & city-ledger payment settlement are API-only; no corporate self-service booking portal                                                                                 |
|  29 | `whatsapp-messaging`   | Verified                   | **Sandbox/Fail-Closed**                | Templates, strict consent enforcement, sandbox dispatch, immutable unified inbox                                             | Official WhatsApp BSP contract/certification required (`live_production_enabled=false`)                                                                                                            |
|  30 | `whatsapp-automation`  | Verified                   | **Sandbox/Fail-Closed + UI Gap**       | `guest_journeys` with DB-enforced `require_consent=true`                                                                     | Journey builder form (`guest-journeys`) is API-only; live dispatch awaits BSP                                                                                                                      |
|  31 | `ai-automation`        | Verified                   | **Operational (Internal)**             | Dynamic pricing rationales & forecast backtest drift alerts                                                                  | Automated AI reply drafting queue awaits licensed LLM provider config                                                                                                                              |
|  32 | `ai-chatbot`           | Verified                   | **Operational (Internal)**             | Grounded property FAQ KB + deterministic citation + sensitive-topic human handoff                                            | Internal preview only; public guest chat widget not yet embedded on `/book/[propertyId]`                                                                                                           |
|  33 | `loyalty-promotions`   | Verified                   | **Partial (UI Gaps)**                  | Promo codes (`/app/guests`) and loyalty program setup (`/app/messaging`)                                                     | Member enrollment (`loyalty-enroll`) & manual points earn/redeem (`loyalty-points`) are API-only                                                                                                   |
|  34 | `marketing-reviews`    | Verified                   | **Partial (UI Gaps)**                  | ROAS campaigns, SEO JSON-LD page builder, OTA localization & health score                                                    | Review/survey intake & resolution (`guest-reviews`) and abandoned-cart recovery (`abandoned-carts`) are API-only                                                                                   |
|  35 | `multi-property`       | Ready for Internal Testing | **Partial (Missing Core Flow)**        | Portfolio switcher, multi-currency Owner Rollup, cross-property CRS transfer API, franchise standards                        | **No self-service "Add Another Property" UI/API** for existing org owners                                                                                                                          |
|  36 | `integrations-api`     | Ready for Internal Testing | **Foundation Only (Sandbox)**          | SHA-256 Public API client creation, encrypted outbound webhooks, IoT/fiscalization/marketplace registries                    | No `/api/v1/*` bearer-auth runtime endpoints yet; no UI Revoke Key button; live webhooks/IoT/fiscal/marketplace fail-closed                                                                        |
|  37 | `security-audit`       | Ready for Internal Testing | **Strong DB/Headers; MFA Login Gap**   | 164/164 RLS, 25 immutable ledgers, TOTP enroll/verify + 8 recovery codes, immutable fraud risk ledger, HSTS/CSP              | **TOTP MFA is not yet enforced during `/api/auth/login`**; `STAYPUNCH_CREDENTIAL_ENCRYPTION_KEY` needed in Hostinger prod before storing prod secrets                                              |
|  38 | `subscription-billing` | Verified                   | **Foundation Only (Billing Disabled)** | Plan catalog, trial subscriptions, SaaS invoice/dunning schema & API                                                         | No self-service plan upgrade/invoice UI; live billing gateway intentionally disabled                                                                                                               |
|  39 | `settings`             | Verified                   | **Operational (Core)**                 | Password reset, email verification notice, active session listing & revocation                                               | No link/panel for TOTP MFA inside `/app/settings` (currently only on `/app/enterprise`)                                                                                                            |

### 4.2 All 146 Original Requirements + Amendments (`E-03.1`–`E-03.12`, `D-010`–`D-013`)

| Group                                    | IDs           |    Count | Stage      | Honest Audit Classification                                                                                                                                                                                  |
| ---------------------------------------- | ------------- | -------: | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **A — Onboarding & Property**            | `A-01`–`A-09` |        9 | S1A/S1B    | Backend schema/API complete; **4 UI gaps** (photos, policies, brands/floors, add 2nd property).                                                                                                              |
| **B — Inventory, Rates & Taxes**         | `B-01`–`B-12` |       12 | S1B        | Backend strong; **1 P0 pricing bug** (double-charge on combined `occupancyPricing` + `extraAdultFeeMinor`) + **major UI gaps** (2/3/4/5-guest UI, rules, restrictions, packages, calendar grid, unit-links). |
| **C — Direct Booking Engine**            | `C-01`–`C-12` |       12 | S2         | Backend quote/hold/reservation/promo engine works; **guest-facing `/book/[propertyId]` UI is static preview only** (no interactive checkout/payment flow yet).                                               |
| **D — PMS & Front Desk**                 | `D-01`–`D-14` |       14 | S2         | Core reservation lifecycle + night audit work; **UI gaps** for modify, room allocation/move, no-show, reinstate, waitlist, shift close, incidents, lost & found, detailed folio/payments/refunds.            |
| **E — Channel Manager (`+ E-03.1..12`)** | `E-01`–`E-14` | 14 (+12) | S4         | Universal D-013 framework & mock sync/migration/reconciliation verified; **blocked commercially** by external SU API / AxisRooms / direct OTA specs & sandbox credentials.                                   |
| **F — Revenue Intelligence**             | `F-01`–`F-10` |       10 | S5         | Reconciled KPIs, budgets, events, guardrailed pricing & immutable backtests verified in UI+API; external licensed rate-shopper feed pending.                                                                 |
| **G — Accounting, GST & Payments**       | `G-01`–`G-12` |       12 | S2/S3      | Core GST invoicing & double-entry journals verified; **UI gaps** (printable PDF invoice, expenses, commissions, cash/bank, city-ledger settlement, payment links/disputes) + **live PSP adapters** pending.  |
| **H — Housekeeping, Maint. & QR**        | `H-01`–`H-07` |        7 | S3         | Core housekeeping/maintenance/QR portal verified; SLA sweep, task comments & QR dining cart pending UI.                                                                                                      |
| **I — POS, Spa, Activities & Banquets**  | `I-01`–`I-09` |        9 | S6         | Core POS/KOT, Spa waivers, Banquets/BEOs verified in UI+API; POS room-charge/reversal buttons, dining table floor map & meal-plan UI missing from `/app/pos`.                                                |
| **J — Messaging, Loyalty, AI & KYC**     | `J-01`–`J-10` |       10 | S5         | Sandbox messaging, consent gates, grounded AI concierge & masked KYC verified; journey/review/loyalty-member UI gaps + live WhatsApp BSP pending.                                                            |
| **K — Distribution, SEO & Group Sales**  | `K-01`–`K-09` |        9 | S5         | Contracted rates, metasearch/GDS sandbox profiles, parity, ROAS, SEO JSON-LD, OTA localization & group sales verified; abandoned-cart UI + Google/GDS partner certification pending.                         |
| **L — Reports & Analytics**              | `L-01`–`L-08` |        8 | S3         | Reconciled Daily Manager, multi-currency Owner Rollup, custom report definitions & formula-safe CSV/XLSX with SHA-256 lineage verified; scheduled report emails pending.                                     |
| **M — Platform, Security & SaaS**        | `M-01`–`M-12` |       12 | S1A/S3/S6  | 164/164 RLS, 25 ledgers, SMTP, Super Admin & audit trail verified; **TOTP MFA login-flow enforcement**, **custom RBAC runtime enforcement**, `/api/v1/*` bearer runtime & scheduled jobs pending.            |
| **N — Ecosystem & Enterprise**           | `N-01`–`N-08` |        8 | S6         | Owner statements, concierge, franchise standards, fraud risk ledger & fail-closed IoT/fiscalization/marketplace registries verified; external hardware/regulatory/marketplace certifications pending.        |
| **Total**                                | **146 IDs**   |  **146** | **S1A–S6** | **0 requirements marked commercially complete** (`0/39` released); clear actionable backlog below.                                                                                                           |

---

## 5. Consolidated Pending-Work Register (Prioritized)

### Priority `P0` — Real Bugs & Commercial Launch Blockers

| ID          | Area                                                   | Finding / Required Fix                                                                                                                                                                                                                                                                                                                                                                                   |
| ----------- | ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **S7-P0-1** | Pricing Engine (`lib/s1b/pricing-engine.ts`)           | **Fix Double-Charge Bug**: When `plan.occupancyPricing[String(adults)]` matches, do NOT also add `(adults - baseOccupancy) * extraAdultFeeMinor`. Add explicit `pricingBasis: "per_room"                                                                                                                                                                                                                 | "per_person"` mode and configurable total-guest vs adult-only occupancy pricing. |
| **S7-P0-2** | Rates & Occupancy UI (`/app/rooms`, `/app/rates`)      | **Build Full Rate & Occupancy UI**: Expose `baseOccupancy`, `maxAdults`, `maxChildren`, `maxInfants`, `maxExtraBeds`, `infantMaxAge`, `childMaxAge` + Edit/Delete on `/app/rooms`; expose **2/3/4/5-guest occupancy matrix**, extra-adult/child/infant/extra-bed/age-band fees, weekend/seasonal/holiday rules, MinLOS/CTA/CTD/StopSell restrictions, meal packages, and rate overrides on `/app/rates`. |
| **S7-P0-3** | Booking Engine (`/book/[propertyId]`)                  | **Build Interactive Guest Booking Flow**: Replace static preview table with interactive date-range picker, adults/children/age-band/extra-bed selector, live quote & GST/tax breakdown, promo code input, package upsells, 15-min atomic hold timer, and test/sandbox guest checkout confirmation (gated by commercial release flag).                                                                    |
| **S7-P0-4** | Security / Auth (`lib/security.ts`, `/api/auth/login`) | **Enforce Enrolled TOTP MFA During Login & Custom RBAC at Runtime**: Require 6-digit TOTP or single-use recovery code step during sign-in when `auth_factors.verified_at IS NOT NULL`; wire `memberships.custom_role_id` into `propertyAccess()`; surface MFA settings directly in `/app/settings`.                                                                                                      |
| **S7-P0-5** | Production Secret Readiness                            | Provision `STAYPUNCH_CREDENTIAL_ENCRYPTION_KEY` (32+ random bytes) in Hostinger production runtime env before storing any real encrypted OTA credentials, webhook secrets, or MFA secrets in production.                                                                                                                                                                                                 |

### Priority `P1` — High-Impact Hotelier UI & Operational Workflow Gaps

| ID          | Area                                                                                     | Required Fix                                                                                                                                                                                                                                                                                                                                                    |
| ----------- | ---------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **S7-P1-1** | Property & Multi-Property (`/app/property`)                                              | Add **Property Photo Gallery UI** (`/api/workspace/images`), **Property Policies Editor** (cancellation, child, pet, smoking, house rules), Brands/Floors UI, and **Self-Service "Add Another Property"** flow for existing organization owners.                                                                                                                |
| **S7-P1-2** | Inventory Calendar (`/app/inventory`)                                                    | Build visual **14/30-day Availability & Capacity Calendar Grid**, Release Block / Release Allotment buttons, **Shared-Inventory / Whole-Property Exclusivity Linking UI** (`unit-links`), and Overbooking Authorization modal.                                                                                                                                  |
| **S7-P1-3** | Reservations, Folios & Front Desk (`/app/reservations`, `/app/front-desk`)               | Wire UI for **Modify Reservation**, **Room Allocation Picker on Check-In**, **Room Move/Upgrade**, **No-Show / Reinstate / Waitlist / CRS Transfer**, **Manual/Advance Payment Capture & Refunds**, **Itemized Folio Statement + Split/Reversal**, and **Shift Close / Incidents / Lost & Found**.                                                              |
| **S7-P1-4** | POS, Guest QR & Accounting (`/app/pos`, `/qr/[token]`, `/app/accounting`)                | Wire **Post to Room Folio**, **Reverse Room Charge**, **Dining Tables** & **Meal Plan Entitlements** buttons into `/app/pos`; add interactive **In-Room Dining Menu Cart** to `/qr/[token]`; add **Printable/PDF GST Invoice**, Vendor Expenses, Agent Commissions, Cash/Bank Ledger, City-Ledger Settlement, Payment Links & Disputes UI to `/app/accounting`. |
| **S7-P1-5** | Guest CRM, Growth & Staff (`/app/guests`, `/app/messaging`, `/app/growth`, `/app/staff`) | Wire Edit Guest, Duplicate Merge, GDPR Anonymize, Guest Journeys, Reviews, Loyalty Member Enroll/Points, Abandoned Carts, Staff Role Edit/Remove/Revoke Invite, and Public API Key Revoke UI.                                                                                                                                                                   |

### Priority `P2` — Platform Automation, Developer API & Hygiene

| ID          | Area                  | Required Fix                                                                                                                                                                                                                             |
| ----------- | --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **S7-P2-1** | Scheduled Workers     | Add owner-approved scheduled background jobs for auth email delivery (`D-008`), 15-min booking hold expiry sweep, OTA sync outbox worker, housekeeping SLA escalation, preventive maintenance generation, and scheduled report delivery. |
| **S7-P2-2** | Public API v1 Runtime | Expose `/api/v1/*` endpoints authenticating `Authorization: Bearer sp360_*` against `public_api_clients.key_hash` with per-client RPM rate limiting and OpenAPI 3.1 documentation.                                                       |
| **S7-P2-3** | Lint Hygiene          | Remove 3 unused state setters in `components/s6-workspace-tools.tsx` and 6 unused parameter warnings in `lib/s4/provider-boundaries.ts` for `0` ESLint warnings.                                                                         |

### Priority `P3` — External Third-Party APIs & Commercial Certifications (Blocked on Commercial Approval)

1. **Payments & Billing**: Razorpay / Stripe live PSP adapter implementation, webhook signature verification, and PCI-scoped checkout (requires merchant accounts + owner approval).
2. **OTA Connectivity (`D-013`)**: SU API, AxisRooms, and direct OTA adapters (Booking.com, Agoda, Expedia, Airbnb, MakeMyTrip, Goibibo) once official API specifications and sandbox credentials are obtained.
3. **Messaging, Metasearch & GDS**: Official WhatsApp Business API BSP, Google Hotel Center / Free Booking Links certification, and GDS (Amadeus/Sabre/Travelport) / licensed rate-shopping contracts.
4. **Enterprise Ecosystem**: Real SAML 2.0 / OIDC IdP handshake certification, regional fiscalization (India IRP/E-Invoice, EU/GCC e-invoicing), physical IoT/BLE smart-lock vendor SDKs, and partner marketplace billing.

---

## 6. Proposed Stage S7 Remediation & Launch Roadmap

| Proposed Slice                                              | Scope                                                                                                                                                                                                                                                                                                                 | Exit Gate                                                                                                                                     |
| ----------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| **S7-1 (Pricing & Rate/Room UX)**                           | Fix P0 double-charge bug (`S7-P0-1`), add per-person rate mode, complete `/app/property` (photos/policies/add-property), `/app/rooms` (occupancy/age-bands/edit), `/app/inventory` (calendar/release/unit-links), and `/app/rates` (2/3/4/5-guest matrix, weekend/seasonal rules, restrictions, packages, overrides). | Unit + integration + full Playwright E2E proving 2/3/4/5-guest, weekend/seasonal/meal/extra-bed & shared-inventory flows strictly through UI. |
| **S7-2 (Interactive Booking Engine & PMS Lifecycle UX)**    | Build interactive guest booking experience on `/book/[propertyId]` (still release-gated until commercial launch), wire modify/room-allocation/payment/refund/folio/shift-close/POS-folio/QR-dining/printable-GST-invoice UIs.                                                                                         | Complete 18-step hotel lifecycle passes **18/18 strictly through Browser UI** (`0` API-only workarounds).                                     |
| **S7-3 (Security Enforcement, Staff/CRM Polish & Workers)** | Enforce TOTP MFA during `/api/auth/login`, bind & enforce `custom_rbac_roles`, complete Staff/CRM/Growth UI gaps, expose `/api/v1/*` bearer auth, clean ESLint warnings, and prepare opt-in scheduled workers.                                                                                                        | Full security penetration/RLS/MFA tests + `0` lint warnings + `0` npm vulnerabilities.                                                        |
| **S7-4 (Controlled Pilot Readiness)**                       | Provision `STAYPUNCH_CREDENTIAL_ENCRYPTION_KEY`, certify first real PSP + OTA sandbox adapter (per separate owner approval), run staged pilot checklist before unlocking any module in `approvedReleases`.                                                                                                            | Separate explicit owner approval required for each live integration and each commercial module release.                                       |
