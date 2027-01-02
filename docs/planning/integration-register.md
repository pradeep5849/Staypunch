# Integration register

## StayPunch360 Payments · Cashfree Phase 1 (BYOPG) + Phase 2 (Embedded) + SaaS Track · 2027-01-02

- **Phase 1 — Plug-and-play BYOPG (Cashfree adapter implemented, sandbox-ready):** `lib/payments/types.ts`, `lib/payments/cashfree-adapter.ts`, `lib/payments/gateway-service.ts`, `app/api/workspace/payment-gateways/route.ts`, `app/api/webhooks/payments/cashfree/[propertyId]/route.ts`, `components/payment-gateway-settings.tsx`, migration `db/migrations/20270102140000_payments_byopg_cashfree.sql` (not yet applied to production). Supports encrypted per-property credentials (`lib/s4/credential-vault.ts`), masked App ID, non-destructive `GET /pg/orders/sp_verify_probe_000` verification, rotation, disconnect wipe, orders, payment links, refunds, settlement tracking (`payment_settlements`), HMAC-SHA256 Base64 webhook verification (`x-webhook-timestamp` + `x-webhook-signature`), and duplicate prevention. Live production activation remains fail-closed behind `ALLOW_LIVE_PAYMENT_GATEWAYS=true` (D-012).
- **Phase 2 — Cashfree Embedded Payments Partner (architecture ready, awaiting external approval):** `EmbeddedPartnerOnboardingDriver` interface and `CashfreePaymentDriver` partner-header mode (`x-partner-apikey` + `x-partner-merchantid`), plus `property_payment_gateways.integration_mode`, `partner_merchant_id`, and `partner_kyc_status`. Preserves BYOPG permanently. External activation requires Cashfree Embedded Partner application (`partner@cashfree.com`), wholesale base rate confirmation, and owner approval.
- **Separate Track — StayPunch360 SaaS Subscriptions:** `lib/payments/saas-cashfree-subscriptions.ts` isolated from hotel guest payments using `CASHFREE_SAAS_*` env vars, plus `saas_subscription_invoices` gateway mapping columns. External activation requires confirming `https://staypunch360.com` whitelist eligibility on the SalesPunch360 account (or opening a separate merchant account).
- **Gap separation (adapters vs. commercial activation):** Cashfree BYOPG adapter is **implemented (awaiting sandbox credentials for live sandbox run)**; Razorpay/Stripe/Adyen adapters remain **planned future adapters**; Cashfree Embedded Partner agreement, domain whitelisting, and live production payment activation are **external commercial activation / owner approval gates**.

## D-016 · Channex messaging & booking alignment (Phase 1)

Aligned with official Channex docs (Messages, Bookings, Webhooks): Messages API covers Booking.com, Airbnb, and Expedia excluding Expedia Partner Solutions/EAN (422 `not_supported`); paid Messages App remains disabled and uninstalled. Booking revision PII must be stored before calling ACK (post-ACK masking). Webhooks require HMAC-SHA256 or shared-secret verification with FIFO retry (up to 11 attempts, ~24h). Respect `payment_collect` (`property` vs `ota`) and Booking.com `collected_taxes`. Direct SMTP guest emails remain suppressed for OTA bookings by default.

## J-02 · Five-mailbox cutover · 2027-01-01

Only the private Hostinger dispatcher handles production email. All five pinned identities authenticated and reached the internal demo inbox. GitHub SMTP verification uses local TLS fixtures. See hostinger-mail.md for the retirement inventory.

## J-02 · Historical Hostinger email review

One bounded Hostinger cron replaces the web timer and manual GitHub dispatcher. Production scheduling and sending remain off pending review.

Five pinned Hostinger SMTP identities share the restricted stay_mailer queue. Local TLS validation passed. Live sender authentication, alignment and inbox placement remain open. See the setup guide for DNS observations and credentials. [Setup and approval gates](hostinger-mail.md)

## A-08 · Owner operations dashboard

Dashboard reads the shared inventory-grid service, daily manager operations, channel health, cash/bank entries and current city-ledger receivables. Occupancy is committed units divided by capacity less blocked units. Zero denominator is unavailable. No outbound calls.

## S8b public website review · 2027-01-01

The public catalogue in `lib/catalogue.ts` covers 34 entries across seven groups including distribution, wholesale, hotel-owned payment gateways, metasearch and messaging. Names describe use cases and do not establish partnerships or certification. Keep existing activation locks. Verify required providers operationally before marketing.

## Channex staging · D-013 · BP-T15 · incomplete

[Section 1](https://github.com/pradeep5849/Staypunch/actions/runs/53006907988) matched 3,000 days across two rooms and four plans. Sections 2–10 retain their original evidence. [Three revision GETs](https://github.com/pradeep5849/Staypunch/actions/runs/53014679448) verified Booking ID `5fe8810b-254e-4c7d-87e9-86edca3f55fd` on the INR resort. [Availability-only probe](https://github.com/pradeep5849/Staypunch/actions/runs/53014798421) on November 25, 2027 showed Double BAR and BB both open at four, closed at zero (task `a61230dc-d808-4a3c-9de1-f9bd2ea0ce78`) and open again at four (task `2a3ece97-96b7-4170-9e41-a2a9a8b3da65`). Twin stayed open at eight. No stuck closure observed. Preserve explicit flags and investigate differences at positive inventory.

PR #76 serializes staging calendar edits and dispatches in route order. Independent audit receipts survive transaction rollback. Unknown outcomes require reconciliation before any resend. The Next.js Node worker drains one due item every 15 seconds while running with staging enabled, binding and verified actor configured. PostgreSQL coordinates rolling quotas and Retry-After across workers sharing the database. No production activation, new services or schema changes. Disposable PostgreSQL tests with mocked HTTP cover partial failure, retry ordering and independent revision ACK. The legacy booking list GET was removed.

Pradeep Raj M J is the authorized contact. Section 11 CRS acceptance and formal certification remain open. Channex confirmed the Section 14 scope on January 1, 2027, including discarding masked virtual metadata. See the testing register. No form submission. Do not repeat the full sync or create bookings. Hostinger is the production runtime. Actions is for testing only.

[Integration guide](https://docs.channex.io/guides/pms-integration-guide) · [Certification](https://docs.channex.io/api-v.1-documentation/pms-certification-tests) · [Test record](testing-register.md)

The simulator remains the default Channex test implementation. The staging adapter is separate. The PMS owns inventory, pricing and reservations. The S1B ledger feeds inventory_calendar. The S4 mapping services associate external room and rate UUIDs with PMS categories and plans. The existing outbox handles retries and dead letters. Revision IDs identify events and acknowledgements, booking IDs identify reservations. Ingestion queues acknowledgements inside the save transaction. Dispatch must run after commit in a separate transaction. Do not replay a partially accepted batch until checking remote state.

### Payment boundary · BP-T09

[Section 14](testing-register.md#section-14-payment-architecture-and-pci-evidence) records the [Channex no-card option](https://docs.channex.io/guides/guide-to-pci). Hotels use their own websites and gateway accounts, such as Cashfree, with direct settlement to the hotel. OTA arrangements remain with the OTA. StayPunch360 records business events without custody or movement of guest funds. SaaS invoices and dunning are separate. Disable raw card delivery, PCI proxy and VCC retrieval. Channex confirmed on January 1, 2027 that masked cards may arrive and this scope needs no Service Provider SAQ D AOC from its perspective. Prefer omission. The written follow-up confirms that masked virtual indicators and metadata may be ignored. Discard both documented masked guarantee forms before mapping. No certification or exemption claimed.

### Branch-only verification

[Read-only reconciliation](https://github.com/pradeep5849/Staypunch/actions/runs/52790709817) matched the exact titles, currencies, timezone and parent relationships. [Fixture IDs](../../scripts/channex-fixtures.json) were committed in 75c9fd7 before writing. Resort rooms[0] is Cottages. Hotel rooms[0] is Twin Room and rooms[1] is Double Room. Each entry includes the base and breakfast plan UUIDs. No replacement properties were created.

The owner authorized the repository Actions secret on the feature branch. The staging lifecycle uses a disposable PostgreSQL 17 tenant and a server-side vault reference. The staging-only Booking CRS application was installed on the synthetic resort after checking its unpriced listing. The synthetic booking was cancelled. Do not recreate or re-acknowledge it. A completed run deliberately blocks re-creation when booking history exists. CI is for testing only. Any eventual production connectivity runs on Hostinger after separate approval.

A clean receipt can omit warnings. Require a nonempty list of task UUIDs, reject errors or warnings even alongside accepted tasks and confirm resulting values by GET. Distinguish arrival minimum from through-stay minimum. See [testing register](testing-register.md).

### Section 1 verification

The [read-only preflight](testing-register.md#section-1-recovery-preflight) confirmed a 500-day inventory window and Asia/Kolkata. Use only the current hotel date through day 499 inclusive. Match the new outbox and both receipts before comparing all room and rate mappings. The zero-stock diagnostic is independent.

### Staff calendar

On the mapped staging route use Channels → Bulk edit channel calendar. Prices use the displayed currency, allotments cap ledger stock and blank fields preserve existing settings. The channel calendar stores dated overrides and enqueues mapped changes in the same transaction. The browser triggers the worker after commit. Check task IDs and provider readbacks separately. The USD per-room binding maps each plan to its own room and unit count. Booking ingestion remains scoped to the INR resort. [Section evidence and submission checklist](testing-register.md#certification-submission-checklist).

No additional migration or Hostinger deployment is required for disposable validation. Keep the real adapter disabled outside the isolated runtime. A long-running callback or worker on Hostinger, production schema changes, credential changes and OTA activation require separate approval.

### Subsequent PMS verification

1. In an isolated test tenant create the matching PMS property, four physical units under Cottages and the corresponding local plans. Use the existing provider administration service for channex-staging with sandbox_in_progress certification status and sandbox enabled, a booking-com test route in active_sandbox mode and the room/rate mapping services. Keep the production lock. Never attach a real listing.
2. Use storeProviderCredential on that route with label staging and vault_ref pointing to CHANNEX_STAGING_API_KEY, or an encrypted envelope containing apiKey. Set server CHANNEX_STAGING_BINDING to the returned JSON plus the local propertyId and routeId. The plans map holds supplements for three and four adults in paise. Set CHANNEX_STAGING_ENABLED=true only on the isolated staging server. Remove the switch to disable dispatch.
3. Use channel-ari-sync and channel-outbox-process through the PMS, then compare the extranet readback. Use channel-poll for the oldest unacknowledged revisions, commit, then process the outbox. Repeat until empty. Inspect pending reconciliation before continuing.

### Field review

- [Property](https://docs.channex.io/api-v.1-documentation/hotels-collection/create-property-api) requires title and currency. Set StayPunch360 Test Resort, INR, optional timezone Asia/Kolkata and property_type resort. Certification expects both optional fields.
- [Room](https://docs.channex.io/api-v.1-documentation/room-types-collection/create-room-type-api) requires property_id, title, count_of_rooms, occ_adults, occ_children and occ_infants. Use 4 units, 4 adults and zero children and infants, default occupancy 2.
- [Plan](https://docs.channex.io/api-v.1-documentation/rate-plans-collection/create-rate-plan-api) requires property_id, room_type_id, title and options. Each option requires occupancy and is_primary. Use manual per_person with 2 primary, 3 and 4. Synthetic base INR 4000, breakfast adds INR 600, additional adults INR 500 each. Seed local plans consistently. Half and full board are optional provisioning inputs. Photos omitted.
- [ARI](https://docs.channex.io/api-v.1-documentation/ari) uses integer minor units for occupancy updates. Readback currently compares primary rate, availability and stop sell only.
- [Revisions](https://docs.channex.io/api-v.1-documentation/bookings-collection) support one adult-only cottage per synthetic booking with full contact fields and zero commission. Confirm timestamp ordering and payload shape before expansion. [HMAC](https://docs.channex.io/api-v.1-documentation/webhook-collection/hmac-signing) verification passed on actual signed staging deliveries. For a signed booking webhook enable send_data and HMAC, set CHANNEX_STAGING_WEBHOOK_SECRET and CHANNEX_STAGING_ACTOR_ID (a dedicated verified staging account with channel-poll write access) and use POST /api/channex-staging/booking on the isolated staging origin. A valid notification triggers polling. [Delivery evidence](testing-register.md#signed-staging-callback) includes an unsigned 401, signed retry after 503, one pending ACK per saved revision and a verified empty feed. The temporary test bridge is gone. Process the outbox separately. The limiter is process-local. Verify distributed limits before scaling.
