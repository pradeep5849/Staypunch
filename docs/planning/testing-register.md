# Testing register

## Channex staging · BP-T15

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
12. Rate limits. The single-process governor allows 10 availability and 10 restriction calls per property per minute with two slots reserved in each bucket. The UI run used 3 and 8 respectively across 65 seconds. Retryable 429 and 5xx responses use queued exponential backoff starting at 30 seconds and capped at one hour. Tests cover the classification. No deliberate provider flooding. Coordinate limits across processes before scaling.
13. Update logic. Bulk saves queue only affected plan-days and route them through the worker. No periodic full sync. Use off-peak recovery at most once per 24 hours. Verify worker scheduling and recovery in the intended runtime before launch.
14. Extra notes. Arrival minimum only. Stop sell, CTA, CTD, maximum stay and multiple plans per room are supported on the tested calendar. The USD route is ARI-only. The INR booking importer is limited to a single adult-only cottage. No card details requested. Cashfree hosted checkout only for direct card payments. No VCC access or PCI DSS certification claim. See [Section 14 evidence](#section-14-payment-architecture-and-pci-evidence).

- [x] Reuse pinned synthetic IDs. Disclose the approved name StayPunch360 Certification Hotel instead of Test Property - (Provider Name). USD, hotel, Asia/Kolkata, Twin and Double with two occupants and four mapped plans.
- [ ] Resolve section 1 exceptions and verify the entire recovery horizon. Confirm the naming and booking evidence with Channex.
- [x] Verify real signed delivery and retries on a temporary endpoint.
- [x] Record owner payment policy and Channex published PCI requirements.
- [ ] Obtain account-specific no-card confirmation from Channex.
- [ ] Owner reviews the evidence and submits the form. Arrange the live screenshare with Channex for ad-hoc PMS changes, queue, retry and mapping review. Record their decision separately.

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

Owner clarification recorded December 31, 2026. Use this wording for Channex review.

> StayPunch360 does not request payment card details with bookings. Please keep card delivery, PCI proxy access and virtual card access disabled for all mapped properties. Cashfree is our chosen gateway for direct payment collection. Card entry and processing must occur entirely on Cashfree's hosted checkout. StayPunch360 does not require PAN, CVV, track data, PINs or OTA virtual card credentials. We make no PCI DSS certification claim and do not use Cashfree to retrieve or tokenize OTA cards.

**Provider requirements.** The [Channex Guide to PCI](https://docs.channex.io/guides/guide-to-pci) permits use without card details. For direct card access it specifies an SAQ D service-provider Attestation of Compliance, Level 1 or 2, no older than 12 months. For third-party tokenization Channex asks for that provider's AOC. Neither path is requested. [Cashfree hosted checkout](https://www.cashfree.com/docs/payments/online/web/redirect) covers direct payments only. Using it does not certify StayPunch360. Confirm applicable merchant or service-provider obligations with Cashfree and the acquirer or qualified assessor. No AOC or formal approval was supplied.

**Verified scope.** The branch implements disabled, simulator and manual-property payment providers only. Booking Engine offers pay-at-property and sandbox checkout. No active Cashfree client, checkout, keys or callback integration was found in the application. This review covers tracked source, schema, automated tests and disposable data. It cannot attest to historical production records, logs, unsolicited request bytes or an external deployment.

| Surface             | Evidence and controls                                                                                                                                                                                                                                                                                                                                                                                                     |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Frontend and server | No payment card entry controls found. The S2 workbench checks sensitive input before forwarding selected guest, reservation and payment forms. Workspace and service guards reject recognizable PAN-like text and structured credential fields with generic errors. Free-text detection is defense in depth. Unsolicited inbound bytes can reach a server before rejection.                                               |
| OTA                 | Staging client restricts endpoints and rejects card-bearing booking responses before mapping. Signed notifications are checked before polling. The adapter only maps required reservation fields. No PCI proxy, token redemption or VCC retrieval. Durable webhook JSON contains event, reservation and revision identifiers and event type only. A blocked revision must remain unacknowledged for provider remediation. |
| Payment storage     | S2 payment events store references, event type, amount, currency, verification status, processing state, digest and timestamps. Raw signed body is transient. Folio metadata is restricted to operational fields and server-managed. No dedicated raw card columns found in the reviewed schema. Refund and reconciliation reasons must exclude credentials.                                                              |
| Logging             | New guards return fixed errors without rejected values. Do not enable request or response body logging, checkout traces or session replay for payment routes. Production log and tracing configuration requires verification before activation.                                                                                                                                                                           |
| Tests               | 21 targeted tests passed locally including tests/card-boundary.test.ts. The database assertion in tests/integration/s2-payments-folios.test.ts checks that an otherwise signed prohibited payment event creates no row. These tests do not establish a live Cashfree transaction.                                                                                                                                         |

**Before activation**

- [ ] Obtain account-specific Channex confirmation that card and virtual-card data are suppressed upstream for revisions, notifications and OTA channels. Ask whether any additional paperwork applies to this no-card integration. Published policy is the current evidence.
- [ ] Verify a separately authorized Cashfree sandbox redirect, server-side order and amount verification, signed callbacks, idempotency and allowlisted payment references. Never accept payment success from a browser redirect alone. Use synthetic data and inspect redacted browser, application, database and log evidence before enabling collection.
- [ ] Verify data minimization and retention with the operator and confirm PCI scope with the acquirer. Any future VCC access needs separate owner approval, provider enablement and compliance review.
