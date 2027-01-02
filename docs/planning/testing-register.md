# Testing register

## StayPunch360 Payments · Cashfree BYOPG (Phase 1) · 2027-01-02

- **Automated unit & contract suite (`tests/cashfree-byopg.test.ts`):** Verifies Cashfree BYOPG & Phase 2 Embedded Partner header modes, non-destructive credential verification probe (`200`/`404` valid vs `401`/`403` invalid vs timeout), minor-unit conversion, order creation with `order_meta.notify_url`, payment link creation/fetch/cancel, refund mapping, settlement parsing, `Base64(HMAC_SHA256(timestamp + rawBody, secret))` webhook verification (valid/tampered/wrong-secret), `maskAppId`, and isolated SaaS subscription client signature/header checks.
- **Live Cashfree sandbox verification:** **Awaiting owner Cashfree sandbox App ID & Secret Key** (never committed or logged). Production activation remains gated behind `ALLOW_LIVE_PAYMENT_GATEWAYS=true` (D-012). Migration `20270102140000_payments_byopg_cashfree.sql` is not yet applied to production.

## Reclassified 39-module readiness (evidence-verified) · 2027-01-02

Verified against `docs/planning/channex-submission.md` and `docs/planning/testing-register.md` Section 1–14 evidence:

- **Channel Manager & OTA Mapping:** Development = **Complete** · Real Channex staging sandbox = **Verified** (property `419fbecc-2539-480f-886a-bbec1088dd6e`, Twin/Double + BAR/BB, §1 replacement task IDs `0f5481b8` / `d61d7f8f` matching 1,000 room-days & 2,000 plan-days with zero discrepancies, §2–10 verified, booking revision `5fe8810b-254e-4c7d-87e9-86edca3f55fd`, signed callback) · Certification = **Pending** · Commercial activation = **Deferred by owner** · Live production connectivity = **Awaiting activation**.
- **Remaining 12 external-activation modules:** Development = **Complete** · Local mock/contract tests = **Verified** · Manual/independent hotel operations (pay-at-property, offline payments, cash/bank, receipts, invoices, refunds, manual snapshots, reconciliation, consent ledger) = **Operational** · External provider credentials/certification/commercial activation = **Deferred / Awaiting activation**.
- **Total Development Complete:** **39 / 39** (`25` internal-only + `2` real remote sandbox verified + `12` local mock verified, external activation deferred).

## 39-module reconciliation & full unit verification · 2027-01-02

Full unit suite (`npm test`) passed **143/143** (`0` failed, `0` skipped) including all D-016 email templates, Outlook/Gmail compatibility, source policy, wiring guards, SMTP TLS, launcher allowlist, and `stay_mailer` rotation tests. Reconciled all 96 stale `not_implemented` entries in `requirements-register.json` (72 `implemented_internally_verified`, 24 `external_dependency_internal_ready`; all 161 IDs preserved with `previousAuditStatus`). Exact 39-module status: 11 Complete, 13 Partial (internally built; awaiting prod migration `20270102100000` / CA sign-off / final walkthrough), 14 External Dependency (deferred pending credentials/certification/approval), 1 Not Verified (`Security & Audit`), 0 Pending.

## D-016 · Phase 1 audit & preview drafts · 2027-01-02

Read-only audit of `lib/email/*`, `db/migrations/20270101130000_mail_events.sql`, `properties`, and `reservations` completed. No code, schema, secret, or cron changes made. No experimental emails sent to guests. Interactive desktop/mobile HTML preview artifact prepared for all proposed hotel-branded and StayPunch360 templates using synthetic data. Awaiting owner design approval before Phase 2 implementation and full regression testing.

## J-02 · Five-mailbox cutover · 2027-01-01

127 unit tests passed locally, including five-account TLS, legacy credential rejection and registration/MFA guards. Type checking passed. Hostinger authenticated all five logins. A token-free internal probe per identity through the deployed SMTP provider returned five acceptances. Read-only IMAP counts for unique subjects went from 0/0/0/0/0 to 1/1/1/1/1 in the demo inbox. This bypassed the queue and does not establish external deliverability.

Direct and pooled login previously returned 28P01 with verified TLS. After reported reconciliation the private readiness check and [GitHub read-only check](https://github.com/pradeep5849/Staypunch/actions/runs/53182344257) still failed authentication. One Dec 30 verification queued with zero attempts.

On 2027-01-02 (UTC), [PR #84](https://github.com/pradeep5849/Staypunch/pull/84) (`41af792`) added the protected `stay_mailer` rotation script and workflow sharing the `staypunch360-production-database` concurrency group. [Rotation run 53238434138](https://github.com/pradeep5849/Staypunch/actions/runs/53238434138) succeeded in 29s: `stay_mailer` password rotation committed with grants and role attributes retained, and a fresh connection verified with no other role or application record changed. Immediately after, [read-only session pooler check 53238517882](https://github.com/pradeep5849/Staypunch/actions/runs/53238517882) passed in 27s (`mode: password_derived`, `role: stay_mailer`, `outboxByStatus: { queued: 1, sent: 1 }`, `readyQueued: 1`, `attemptedCount: 1`). Hostinger hPanel verification (`--check-database`, `--verify-mailboxes`), live cron dispatch, and the fresh Farmers Son Resort owner verification email still require owner-side Hostinger/account access.

## J-02 · Historical Hostinger email review

Four focused cron checks passed. Separate CLI processes verified idle exit, overlap exclusion, failed authentication without consuming an attempt, temporary rejection, retry with a stable Message-ID and one local TLS acceptance. The wrapper rejected mode 0644 and the disabled command exited without connections.

32 local checks passed across email, SMTP and readiness tests on disposable PostgreSQL and isolated TLS. The mobile demo flow returned HTTP 201, retained one linked lead and delivered one message to the local SMTP sink. Its decoded admin link matched the lead and redirected an unauthenticated visitor to login. No live SMTP delivery or production migration. [Setup and approval gates](hostinger-mail.md)

## A-08 · Owner operations dashboard

Disposable PostgreSQL checks cover a four-adult pooled cottage, exclusive villa and suite, checkout, cancellation, holds, blocks, recorded receipts and expenses, staff visibility and tenant isolation. Chromium at 1440 and 390 CSS pixels exercised 7, 14 and 30 days, date change and category navigation without page overflow. Mobile was emulated. No physical Android or production testing. The existing outbox test uses the database clock instead of a fixed January 1 timestamp.

## S8b public website review · 2027-01-01

On disposable PostgreSQL, a Chromium Pixel 5 registration returned 200 and reached `/app/property`. The demo form returned 201 and one lead in the admin inbox table. Honeypot and cross-origin submissions returned 400 and 403. The foundation suite checks the desktop and mobile layouts, synthetic availability by category, 39 module cards, 34 integration entries and admin follow-up. The offline outbox regression uses database time so newly committed test rows are due even after 1 January 2027. No production traffic or provider testing.

## Channex staging · BP-T15

[Section 1](https://github.com/pradeep5849/Staypunch/actions/runs/53006907988) matched 3,000 days across two rooms and four plans. Sections 2–10 retain their original evidence. [Three revision GETs](https://github.com/pradeep5849/Staypunch/actions/runs/53014679448) verified Booking ID `5fe8810b-254e-4c7d-87e9-86edca3f55fd` on the INR resort. [Availability-only probe](https://github.com/pradeep5849/Staypunch/actions/runs/53014798421) on November 25, 2027 showed Double BAR and BB both open at four, closed at zero (task `a61230dc-d808-4a3c-9de1-f9bd2ea0ce78`) and open again at four (task `2a3ece97-96b7-4170-9e41-a2a9a8b3da65`). Twin stayed open at eight. No stuck closure observed. Preserve explicit flags and investigate differences at positive inventory.

PR #76 serializes staging calendar edits and dispatches in route order. Independent audit receipts survive transaction rollback. Unknown outcomes require reconciliation before any resend. The Next.js Node worker drains one due item every 15 seconds while running with staging enabled, binding and verified actor configured. PostgreSQL coordinates rolling quotas and Retry-After across workers sharing the database. No production activation, new services or schema changes. Disposable PostgreSQL tests with mocked HTTP cover partial failure, retry ordering and independent revision ACK. The legacy booking list GET was removed.

Pradeep Raj M J is the authorized contact. Section 11 CRS acceptance and formal certification remain open. Channex confirmed the Section 14 scope on January 1, 2027, including discarding masked virtual metadata. See the testing register. No form submission. Do not repeat the full sync or create bookings. Hostinger is the production runtime. Actions is for testing only.

### Real staging evidence

[Original catalogue run](https://github.com/pradeep5849/Staypunch/actions/runs/52786948987) and [initial readback](https://github.com/pradeep5849/Staypunch/actions/runs/52787452232) established the INR resort and USD hotel. Neither was recreated. [Reconciliation](https://github.com/pradeep5849/Staypunch/actions/runs/52790709817) resolved two properties, three rooms and six plans. IDs are pinned in scripts/channex-fixtures.json.

| Run                                                                                              | Actual result                                                                                                                                                                                                                                                                                                                                                     |
| ------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Receipt diagnosis](https://github.com/pradeep5849/Staypunch/actions/runs/52790896716)           | Availability task 14d780c8-9191-467d-b260-3afb3068b96d omitted meta.warnings. The old required-array parser stopped before restrictions. Original restriction payload returned task a9209e52-4cb6-4ad2-b79e-796fe28d6068. GET for 2027-02-13 showed INR 4000 and 4600, arrival minimum 2 on both, through minimum unchanged at 1, base open and breakfast closed. |
| [Fixed receipt and lifecycle](https://github.com/pradeep5849/Staypunch/actions/runs/52791373835) | Task bffa39e1-8be2-4c99-a870-f544e546ad07 accepted with no reported row errors. GET verified both plans. Booking CRS POST and two PUTs each returned 200. Feed and individual revision IDs matched.                                                                                                                                                               |
| [Mixed-row negative test](https://github.com/pradeep5849/Staypunch/actions/runs/52791705050)     | Valid base minimum 2 and invalid breakfast minimum -2 returned HTTP 200, one task 621d2f21-1185-4bf8-a202-c6fa966abd5f and one breakfast min_stay_arrival warning. GET before and after confirmed both correct values and stop-sell states.                                                                                                                       |

| Revision                             | Saved PMS result               |
| ------------------------------------ | ------------------------------ |
| 8df20294-34b8-46fc-a0a3-3d00808b7077 | New, confirmed Feb 20–22, 2027 |
| 94b5013a-a8a7-456b-b7f4-3e492c872a1b | Modified, checkout Feb 23      |
| a985cbd0-0363-436e-9afb-7ba4ad5829f8 | Cancelled                      |

Each replay returned duplicate_ignored. A separate transaction found exactly one reservation and the expected pending ACKs. All three revisions remained in the feed before outbox processing. Three ACKs succeeded with matching revision UUIDs, then the feed was empty. Disposable PostgreSQL was removed. No real webhook delivery, rate-limit stress test or formal certification was claimed.

### Internal regression

The earlier 18 targeted tests passed across the staging adapter, workflow, S4 foundation and offline certification suite. These are separate from remote evidence.

### Certification submission checklist

Use the [official PMS procedure](https://docs.channex.io/api-v.1-documentation/pms-certification-tests) and [submission form](https://forms.gle/xA8F3eSYBPBd8apYA). No submission or approval yet. All times below are UTC on 2026-12-30.

[UI run 52799125777](https://github.com/pradeep5849/Staypunch/actions/runs/52799125777) signed into a disposable PMS tenant as a verified property owner. Chromium used the normal Channels screen, its full sync control and bulk calendar editor. Changes went through channel-ari-sync, the commercial rules and inventory snapshot, transactional outbox and channel-outbox-process. The browser did not receive the provider key. See [browser inputs](../../scripts/channel-ui-check.mjs) for exact dates and field combinations. All ten saves received PMS HTTP 200. The adapter required successful provider HTTP responses, task UUIDs and no row errors or warnings. These are sanitized receipt fields, not raw response bodies. The run failed its section 1 comparison.

| Section | UTC      | UI operation and staging readback                                                                                                                 | Channex task IDs                                                           |
| ------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| 1       | 17:10:07 | Jan 1 2027 through May 14 2028. POST availability then restrictions for both rooms and four plans. Two accepted tasks. Incomplete readback below. | 377c36c6-8874-4349-9f0b-cf4e47c045c1, 7e18969c-4db5-4ff6-ac8d-99c683a921f6 |
| 2       | 17:10:24 | Twin BAR Nov 22 USD 333. One rate-day matched.                                                                                                    | d0d1df99-d581-4051-815a-c35061f80ae2                                       |
| 3       | 17:10:30 | Nov 21, 25, 29 prices 333, 444 and 456.23. Three matched.                                                                                         | 64287ddc-d562-473a-b95a-06cf66cfa538                                       |
| 4       | 17:10:36 | Three November ranges at 241, 312.66 and 111. All 37 matched.                                                                                     | 54cee5bc-a860-4fa9-992a-550d64c249b6                                       |
| 5       | 17:10:41 | Arrival minimum 3, 2 and 5. Three matched.                                                                                                        | 9e2fcd16-3b5e-4972-b0b7-9cfad66f8314                                       |
| 6       | 17:10:47 | Stop sell Nov 14, 16 and 20. Three matched.                                                                                                       | 45f0299e-d765-40ac-8168-43860f8f2d6f                                       |
| 7       | 17:10:54 | Four ranges with CTA, CTD, maximum and minimum stays. All 42 matched.                                                                             | 911c05ab-6b0c-4d72-963d-52eaaf6c5c6a                                       |
| 8       | 17:10:59 | May 1 through Dec 1. BAR 432 and 342 plus restrictions. All 430 matched.                                                                          | 13608861-b91c-4fb9-bb8b-8af5d48ec898                                       |
| 9       | 17:11:05 | Twin Nov 21 seven rooms, Double Nov 25 zero. Both stock values matched.                                                                           | f9487c5d-60ea-454c-ae7c-c2c89b6f17e8                                       |
| 10      | 17:11:11 | Twin Nov 10–16 three rooms, Double Nov 17–24 four. All 15 room-days matched.                                                                      | b123a71e-c448-493a-8bc0-d7ef909d4c1d                                       |

Sections 2–8 each used one restrictions task. Sections 9–10 each used one availability task. [GET-only reconciliation](https://github.com/pradeep5849/Staypunch/actions/runs/52799712025) checked five 100-day windows against the [compacted final PMS outbox](../../scripts/hotel-calendar-expected.csv) from equivalent local browser saves. All ten GETs returned 200. 1,990 of 2,000 plan-days matched all fields. Both rooms and all plans lacked May 13–14, 2028. Both Double plans returned stop sell true on Nov 25 at zero stock where PMS had false. Do not silently discard those differences or overwrite the zero allotment. Check the provider's effective stop sell convention and visible window. The next recovery run starts on the property date instead of two days ahead. Respect the 24-hour full-sync interval. Preserve the original receipts.

11. Booking receipt. See the three CRS revision IDs above. This was a real API lifecycle on the resort. Confirm acceptance of the CRS API alternative with Channex. PMS reservation creation, check-in and checkout are separately exercised by tests/e2e/s2-booking-pms.spec.ts. This does not establish staff editing of OTA bookings.
12. Rate limits. The original single-process governor allows 10 availability and 10 restriction calls per property per minute with two slots reserved in each bucket. The UI run used 3 and 8 respectively across 65 seconds. Retryable 429 and 5xx responses use queued exponential backoff starting at 30 seconds and capped at one hour. Tests cover the classification. No deliberate provider flooding. Coordinate limits across processes before scaling.
13. Update logic. Bulk saves queue only affected plan-days and route them through the worker. No periodic full sync. Use off-peak recovery at most once per 24 hours. Verify worker scheduling and recovery in the intended runtime before launch.
14. Extra notes. Arrival minimum only. Stop sell, CTA, CTD, maximum stay and multiple plans per room are supported on the tested calendar. The USD route is ARI-only. The INR booking importer is limited to a single adult-only cottage. No card details requested. Hotels collect directly through their own websites and gateway accounts. No platform custody, OTA VCC retrieval or claim of PCI DSS certification or exemption. See [Section 14 evidence](#section-14-payment-architecture-and-pci-evidence).

- [x] Reuse pinned synthetic IDs. Disclose the approved name StayPunch360 Certification Hotel instead of Test Property - (Provider Name). USD, hotel, Asia/Kolkata, Twin and Double with two occupants and four mapped plans.
- [x] Verify the entire Section 1 recovery horizon.
- [ ] Confirm the naming and booking evidence with Channex.
- [x] Verify real signed delivery and retries on a temporary endpoint.
- [x] Record owner payment policy and Channex published PCI requirements.
- [x] Record Channex no-card scope confirmation.
- [ ] Owner reviews the evidence and submits the form. Arrange the live screenshare with Channex for ad-hoc PMS changes, queue, retry and mapping review. Record their decision separately.

### Section 1 recovery preflight

[Original UI receipts](https://github.com/pradeep5849/Staypunch/actions/runs/52799125777) appeared together on December 30 at 17:10:07.3705553 UTC. The runner timestamp is the latest recorded evidence of acceptance in this branch. No later full-sync attempt appeared in workflow history at the December 31 check. Never trigger before December 31 at 17:10:08 UTC (22:40:08 IST). Recheck history before execution. A provider-side task outside the branch would require a new cutoff.

[Read-only diagnostic](https://github.com/pradeep5849/Staypunch/actions/runs/52956469896) confirmed Asia/Kolkata and state_length 500 for the existing USD hotel. The previous window began two days after the hotel date. Its missing final two days fell beyond the 500-day window starting on the hotel date. This is consistent with a horizon mismatch. No corrective write was made during preflight.

**Separate stock observation.** On November 25, 2027 Double inventory was zero with both BAR and breakfast stop-sells true. Both were false on November 24 and 26 at stock four. Twin stock was eight and both plans were open on all three dates. The earlier section 9 operation updated availability only. The readback establishes correlation only. Do not normalize away a stop-sell difference or use these dates as expected Section 1 data.

**Single recovery procedure.** Use the feature branch marker `Verify Channex Section 1 only` once after the interval. The browser performs a single normal PMS full sync. Match both validated task receipts to the exact newly inserted outbox ID, idempotency key and payload hash. Use the saved batch and its hotel-local dates for five 100-day GET windows. Require all 1,000 room-days and 2,000 plan-days, with no missing rows or mismatches. Only GET retries are permitted. No historical CSV, catalogue mutations or later staff scenarios. Retain [earlier regression evidence](https://github.com/pradeep5849/Staypunch/actions/runs/52902581839).

### Section 1 staging verification passed on December 31, 2026

[Run 53006907988](https://github.com/pradeep5849/Staypunch/actions/runs/53006907988) on `bb03bb3` passed the cooldown check and performed one staff UI full sync. The runner recorded acceptance at `2026-12-31T17:19:04.121Z` (22:49:04.121 IST), over 24 hours after the previous receipt pair. The existing USD certification hotel reported Asia/Kolkata and `state_length=500`. The inclusive window was 2026-12-31 through 2028-05-13.

- Task receipts were `0f5481b8-100a-47c9-a91a-4104c48ecbfa` and `d61d7f8f-5b5c-4e1a-8b62-b9eff0a709ce`.
- The verifier matched exactly one successful first-attempt outbox row (disposable ID `1`) by property, route, key, receipts, dates and payload SHA-256 `851806ad26680745b1c437e690b94ac3c3acd8fb850413bfd92a8f1e1241954d`.
- Five consecutive 100-day availability and restriction readbacks each matched 200 room-days and 400 plan-days on the first comparison. Both rooms and all four plans matched the fresh batch across 1,000 room-days and 2,000 plan-days. Zero discrepancies. No CSV or Sections 2–10 reruns.
- The earlier two zero-stock stop-sell differences remain a separate historical observation. This run does not establish their cause. PostgreSQL cleanup passed. Channex approval remains pending.

### Signed staging callback

[Run 52800614909](https://github.com/pradeep5849/Staypunch/actions/runs/52800614909) on December 30, 2026 used the existing synthetic resort and a new synthetic booking strictly for event delivery. A short-lived HTTPS tunnel forwarded only a random POST path to the actual application handler. No PMS pages or database ports were exposed. Earlier addresses failed validation or reachability and produced no certification evidence.

| UTC         | Provider or application evidence                                                                                                                                                                                           |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 17:17:49    | Channex test API HTTP 200 reported delivery HTTP 401 for the unsigned request.                                                                                                                                             |
| 17:17:50    | Created property webhook and signing key, both HTTP 201. Activated signed booking events HTTP 200. CRS booking POST HTTP 200.                                                                                              |
| 17:17:52    | HMAC passed on the raw request. Revision 4f82a176-da56-45e8-be76-d908115da7a9 persisted. The test bridge deliberately returned 503 after the handler committed.                                                            |
| 17:19:29    | Provider redelivery of the same revision passed HMAC and returned 200. A separate database transaction found exactly one confirmed reservation and one pending ACK with that revision ID.                                  |
| 17:19:33    | The revision was still in the provider feed before the ACK. Worker returned the matching revision ID and GET confirmed an empty feed. CRS cancellation PUT returned HTTP 200.                                              |
| 17:19:34–38 | Signed cancellation 2e6933ff-cb43-41fa-8ee9-96b8070d1fb9 returned 200. Confirmed one cancelled reservation and one pending ACK, then matching ACK and empty feed. DELETE webhook and DELETE signing key both returned 200. |

The tunnel and disposable database were removed. No production deployment or migration was needed. Do not replay these bookings. Offline checks separately cover tampered bodies, expired signatures and key rollover. The targeted Channex and blueprint suites passed 17 tests including new coverage of room-specific USD pricing, mapping isolation and validation of bulk edits.

### Section 14 payment architecture and PCI evidence

On January 1, 2027 Evan Davies at Channex confirmed in writing to StayPunch360 that partners without PCI certification receive no full card details in bookings, revisions, raw_message, webhooks, emails or logs before or after ACK. In his January 1 follow-up at 08:48 UTC, Davies confirmed that masked booking revision guarantees can include is_virtual and virtual card metadata. Channex advises ignoring these fields when processing reservations. Channex requires a Service Provider SAQ D Attestation of Compliance only for full card access, so it does not require one for this scope. This is neither PCI certification nor a general exemption. Prefer upstream omission. VCC retrieval remains disabled.

Offline regression on main baseline 5b4c791 reproduced a generic 422 before mapping. The [booking collection](https://docs.channex.io/api-v.1-documentation/bookings-collection) shows a masked VI guarantee without a virtual flag, a fully masked placeholder, and a separate virtual example. Only validated masked nonvirtual and virtual revision guarantees are discarded before scanning the remaining response. Unexpected guarantees, usable tokens, raw PAN, CVV and misplaced card fields remain blocked. The mixed-feed regression uses mocked HTTP and disposable PostgreSQL to check three committed confirmations (ordinary, masked and virtual masked), pending revision ACKs, duplicate replay, subsequent ACKs and marker absence in seven tables and console output. No production logs or provider calls are part of this verification.

Owner confirmation recorded December 31, 2026. This supersedes the earlier description of Cashfree as a platform gateway. Proposed Section 14 response follows.

> StayPunch360 provides PMS, Channel Manager and Booking Engine software only. Hotels collect direct booking payments on their own websites through their own gateway accounts, such as Cashfree. The gateway settles directly to the hotel's bank account. Each OTA follows its own payment arrangements. StayPunch360 does not collect, hold, transfer or settle guest funds. We record booking information and payment references, amounts and statuses. SaaS subscription billing is separate.
>
> We require no payment card details with bookings. Please keep card data, PCI proxy access and virtual card retrieval disabled. StayPunch360 must not receive, process, transmit or store raw card details or CVV. We claim neither PCI DSS certification nor exemption.

**Provider requirements.** The [Channex Guide to PCI](https://docs.channex.io/guides/guide-to-pci) permits use without card details. For direct card access it specifies an SAQ D service-provider Attestation of Compliance, Level 1 or 2, no older than 12 months. For third-party tokenization Channex asks for that provider's AOC. Neither path is requested. [Cashfree hosted checkout](https://www.cashfree.com/docs/payments/online/web/redirect) is one possible hotel arrangement. A hotel’s gateway compliance does not establish StayPunch360’s PCI scope. Confirm applicable obligations with the relevant acquirer or qualified assessor. No AOC or formal approval was supplied.

**Verification scope.** Reviewed application code and migrations at cd3fd40 alongside [178 passing checks](https://github.com/pradeep5849/Staypunch/actions/runs/52889527343). No live guest charge, transfer, bank settlement or gateway client was found in the reviewed payment paths. External hotel websites, merchant accounts, bank settlement destinations, historical records and production logs were outside this review. See January 1 provider response above.

- **Guest funds.** In lib/s2/payments-folio.ts the disabled adapter refuses charges and refunds. The simulator and manual-property adapter produce local references. Booking Engine records an intent for a manual deposit. This does not establish that money changed hands.
- **Hotel accounting.** In lib/s3/accounting-gst-service.ts recording settlement updates payment_links and an audit record. The cash and bank ledger records accounting entries. These operations do not instruct a bank or PSP. Hotel contact data, currency, timestamps, event digests and reconciliation records are also retained. The database therefore contains operational metadata beyond the four business fields described above.
- **Subscription separation.** issueSaasSubscriptionInvoice and the dunning flow use subscriptions, saas_subscription_invoices and saas_dunning_events. They do not draw from guest balances or create guest payment intents. The accounting integration suite exercises both simulated link settlement and separate SaaS invoicing.

| Surface             | Evidence and controls                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Frontend and server | No payment card entry controls found. The booking test rejects a synthetic CVV in special requests before guest submission. The S2 workbench checks sensitive input before forwarding selected guest, reservation and payment forms. Workspace and service guards reject recognizable PAN-like text and structured credential fields with generic errors. Free-text detection is defense in depth. Unsolicited inbound bytes can reach a server before rejection.                  |
| OTA                 | Staging client restricts endpoints and discards strictly validated masked revision guarantees and rejects other card-bearing responses before mapping. Signed notifications are checked before polling. The adapter only maps required reservation fields. No PCI proxy, token redemption or VCC retrieval. Durable webhook JSON contains event, reservation and revision identifiers and event type only. A blocked revision must remain unacknowledged for provider remediation. |
| Payment storage     | S2 payment events store references, event type, amount, currency, verification status, processing state, digest and timestamps. Raw signed body is transient. Folio metadata is restricted to operational fields and server-managed. No dedicated raw card columns found in the reviewed schema. Refund and reconciliation reasons must exclude credentials.                                                                                                                       |
| Logging             | New guards return fixed errors without rejected values. Do not enable request or response body logging, checkout traces or session replay for payment routes. Production log and tracing configuration requires verification before activation.                                                                                                                                                                                                                                    |
| Tests               | 21 targeted tests passed locally including tests/card-boundary.test.ts. The database assertion in tests/integration/s2-payments-folios.test.ts checks that an otherwise signed prohibited payment event creates no row. The browser and database assertions passed in CI.                                                                                                                                                                                                          |

**Operational follow-up**

- [ ] Review operational metadata retention and logging with the operator. Keep VCC retrieval disabled. Any proposed change requires separate owner approval and compliance review.

## 2027-01-02 · Hostinger js-yaml advisories

[GHSA-g2q5-q47w-mgwf](https://github.com/nodeca/js-yaml/security/advisories/GHSA-g2q5-q47w-mgwf) and [GHSA-crgq-37j7-w85h](https://github.com/nodeca/js-yaml/security/advisories/GHSA-crgq-37j7-w85h) affect 4.3.3. Both are fixed in 4.4.0 within the existing `^4.3.2` range.

A clean install and `npm ls js-yaml --all` confirmed one development path through ESLint 9.39.5 and @eslint/eslintrc 3.3.7. Local checks passed for numeric keys, alias round-trip, multiple documents, malformed input rejection and loading a YAML rules file through ESLint's ConfigArrayFactory.
