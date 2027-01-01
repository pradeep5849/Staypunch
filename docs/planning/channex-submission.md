# StayPunch360 | Channex PMS certification worksheet

**Draft for owner review · Staging only · 31 December 2026**
[Official procedure](https://docs.channex.io/api-v.1-documentation/pms-certification-tests) · [Certification form](https://forms.gle/xA8F3eSYBPBd8apYA) · [Rate limits](https://docs.channex.io/api-v.1-documentation/rate-limits) · [PCI guide](https://docs.channex.io/guides/guide-to-pci)

## Submission order

1. Authorized contact **Pradeep Raj M J**. Suggested submission and contact address is salespunch360@gmail.com. Use product name StayPunch360. Do not submit until the booking ID below is verified and Channex confirms how to present the two properties.
2. Select multiple room types and multiple plans per room. Select Availability, Rate, Min Stay Arrival, Max Stay, Closed To Arrival, Closed To Departure and Stop Sell. Leave Min Stay Through unchecked. See §14 for card answers.
3. Use the USD identifiers below for property setup. Ask Channex to accept the existing name in place of “Test Property - (Provider Name)”. Do not create another hotel. Both rooms have occupancy two. BAR and Bed & Breakfast (BB) default to USD 100 and 120. The calendar includes seasonal prices and varying capacity.
4. Mark 2–10 applicable. Paste the returned task IDs in the corresponding result fields, both IDs for 1 in availability then restrictions order. Supply §11 identifiers separately. Disclose the CRS variation and limitations in the existing correspondence if the form has no space. Confirm §12–13 commitments before answering. Never include passwords, raw logs, guest data, signing material or API keys.
5. After engineering sign-off and owner approval, submit once. Retain the form receipt, submission date and subsequent written feedback. Wait for Channex’s review before scheduling the screenshare. Production access is a separate decision.

## Setup identifiers

StayPunch360 Certification Hotel · USD · hotel · Asia/Kolkata · property `419fbecc-2539-480f-886a-bbec1088dd6e`

| Room        | Room ID                              | BAR ID                               | BB ID                                |
| ----------- | ------------------------------------ | ------------------------------------ | ------------------------------------ |
| Twin Room   | 8d5fae1d-e15a-483f-9ac5-62ae71ffdf14 | 940ec030-cdc4-450c-a006-b958dc703ffc | 91dbfeff-0c55-4b06-b0fb-683fde3c44f2 |
| Double Room | 537f0ae4-68e5-4d03-9d46-ca559c11ae34 | 1bc139bc-a12f-4d3c-bb1a-ac65b0eadbc6 | d2a9992e-89cc-4774-8bde-a354f24c5ff5 |

## Sections 1–10 | Real staging results

Section 1 used the staff UI on 31 December 2026 at 17:19:04 UTC. Sections 2–10 used the staff UI on 30 December 2026, 17:10:24–17:11:11 UTC. The earlier run failed its original full-window comparison. Only the replacement §1 receipts below are proposed. The later full sync superseded calendar values, so the delta evidence refers to the time of each save. All dates in 2–10 are in 2027. T and D mean Twin and Double. Unqualified rates are BAR. All date ranges are inclusive.

| §   | Action and verified result                                                                                                                         | Task IDs                                                                   |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| 1   | 500 days from 2026-12-31 to 2028-05-13. Two POSTs. Five 100-day GET comparisons matched 1,000 room-days and 2,000 plan-days without discrepancies. | 0f5481b8-100a-47c9-a91a-4104c48ecbfa, d61d7f8f-5b5c-4e1a-8b62-b9eff0a709ce |
| 2   | T Nov 22 USD 333. One match.                                                                                                                       | d0d1df99-d581-4051-815a-c35061f80ae2                                       |
| 3   | Nov 21 T 333, Nov 25 D 444, Nov 29 D BB 456.23. Three matches.                                                                                     | 64287ddc-d562-473a-b95a-06cf66cfa538                                       |
| 4   | Nov 1–10 T 241, Nov 10–16 D 312.66, Nov 1–20 D BB 111. All 37 matched.                                                                             | 54cee5bc-a860-4fa9-992a-550d64c249b6                                       |
| 5   | Arrival minimum T Nov 23 three nights, D Nov 25 two, D BB Nov 15 five. All three matched.                                                          | 9e2fcd16-3b5e-4972-b0b7-9cfad66f8314                                       |
| 6   | Stop sell T Nov 14, D Nov 16, D BB Nov 20. All three matched.                                                                                      | 45f0299e-d765-40ac-8168-43860f8f2d6f                                       |
| 7   | November T 1–10 CTA on, CTD off, max 4, min 1. T BB 12–16 CTA off, CTD on, min 6. D 10–16 CTA on, min 2. D BB 1–20 min 10. All 42 matched.         | 911c05ab-6b0c-4d72-963d-52eaaf6c5c6a                                       |
| 8   | May 1–Dec 1 T 432, CTA and CTD off, min 2. D 342, min 3. All 430 matched.                                                                          | 13608861-b91c-4fb9-bb8b-8af5d48ec898                                       |
| 9   | Nov 21 T seven, Nov 25 D zero. Both inventory values matched. See separate stop-sell question below.                                               | f9487c5d-60ea-454c-ae7c-c2c89b6f17e8                                       |
| 10  | Nov 10–16 T three, Nov 17–24 D four. All 15 matched.                                                                                               | b123a71e-c448-493a-8bc0-d7ef909d4c1d                                       |

Each of 2–8 used one restrictions task. Each of 9–10 used one availability task. **Clarification requested** — On Nov 25, 2027, when Double inventory was zero, both Double plans read stop sell true despite an expected false. The adjacent dates at four units were open. An availability-only 4 → 0 → 4 test reproduced closure and reopening on both plans. Please confirm effective closure semantics. How should we distinguish explicit closure and verify reopening?

## 11 | Booking receiving

StayPunch360 Test Resort · INR · property `d50af917-f918-4f75-aa00-d76deced2764` · adult-only single cottage. The USD hotel is ARI-only. **Verified Booking ID 5fe8810b-254e-4c7d-87e9-86edca3f55fd.** Do not substitute a task, PMS confirmation or revision ID.

| Form field | Revision UUID                        | Persisted outcome          |
| ---------- | ------------------------------------ | -------------------------- |
| New        | 8df20294-34b8-46fc-a0a3-3d00808b7077 | Confirmed Feb 20–22, 2027  |
| Modified   | 94b5013a-a8a7-456b-b7f4-3e492c872a1b | Checkout moved to Feb 23   |
| Cancelled  | a985cbd0-0363-436e-9afb-7ba4ad5829f8 | Same reservation cancelled |

**Request to Channex** — Will you accept the staging Booking CRS API lifecycle on this second property in place of manual Booking CRS UI entry? The synthetic source used a POST and two PUTs. A setup check used a bookings-list GET to establish an empty fixture. Reservation ingestion used booking_revisions feed and detail only. Each revision was applied once. Duplicate imports were ignored. A separate transaction verified one reservation and three queued acknowledgements. The revisions remained visible before ACK. All three revision-specific ACKs succeeded and the feed was empty afterward. Please advise whether a manual demonstration on the same mapped property is required.

**Separate signed delivery evidence** — Unsigned test returned 401. Signed revision 4f82a176-da56-45e8-be76-d908115da7a9 committed before a deliberate 503. Channex retried after 97 seconds. HTTP 200, one reservation and one pending ACK were verified. Signed cancellation 2e6933ff-cb43-41fa-8ee9-96b8070d1fb9 also persisted before ACK. Both feeds cleared after ACK. This pair does not replace the three form revisions. Signed modification delivery was not demonstrated.

## 12 | Rate limits

The tested single process uses separate per-property limits of 10 availability and 10 restriction calls per minute with two slots reserved in each. The original UI sequence used three and eight respectively over 65 seconds. Retryable 429 and 5xx responses enter exponential backoff from 30 seconds to one hour. Shared database quotas and Retry-After support added. No provider stress test. Answer Yes only for the controlled single-process scope after confirming the retry controls and runtime. Confirm shared quotas before scaling.

## 13 | Update logic

We agree to send changes only. A staff calendar save persists changes and queues affected dates, then requests outbox processing. No periodic full sync. Reserve full sync for initial setup or necessary off-peak recovery, at most once in 24 hours, staggering properties. Confirm automatic recovery and all relevant inventory change paths before representing this as a deployment guarantee.

## 14 | Extra notes and payment clarification

We support multiple rooms and plans, arrival minimum only, maximum stay, stop sell, closed to arrival and closed to departure. We do not require card details. Select **No** for card details and **No** for PCI certification based on current evidence. No PCI proxy or tokenization service is requested.

StayPunch360 supplies PMS, Channel Manager and Booking Engine software. Hotels collect direct payments on their own websites through their own gateway accounts, such as Cashfree. The hosted gateway handles card entry and processing and settles directly to the hotel’s bank account. OTAs follow their own arrangements. StayPunch360 does not collect, hold, transfer or settle guest funds. It records booking details, payment references, amounts and statuses with necessary operational metadata. SaaS subscriptions are separate.

On January 1, 2027 Evan Davies at Channex confirmed in writing to StayPunch360 that partners without PCI certification receive no full card details in bookings, revisions, raw_message, webhooks, emails or logs before or after ACK. In his January 1 follow-up at 08:48 UTC, Davies confirmed that masked booking revision guarantees can include is_virtual and virtual card metadata. Channex advises ignoring these fields when processing reservations. Channex requires a Service Provider SAQ D Attestation of Compliance only for full card access, so it does not require one for this scope. This is neither PCI certification nor a general exemption. Prefer upstream omission. VCC retrieval remains disabled.
