# Live screenshare | Operator checklist

## Before requesting the call

- [ ] Owner confirms contact details, property naming exception and Channex acceptance of the separate INR resort and CRS API method. Section 14 response recorded January 1, 2027. No formal approval assumed.
- [x] Verified parent Booking ID 5fe8810b-254e-4c7d-87e9-86edca3f55fd. Only if requested, recheck it as follows. In the authorized staging account locate the cancelled INR cottage stay by the three §11 revision IDs. If needed use an approved read-only, server-side GET /api/v1/booking_revisions/{revision_id} for each ID after confirming card suppression. Compare data.attributes.booking_id across all three and verify the property. Copy only the common ID. If archived, ask Channex to resolve those revisions. Never recreate, re-ACK or substitute the webhook booking.
- [ ] Engineering closes the retry, cooldown, endpoint and worker findings in Review.md. Run targeted offline regressions and CI on any revised head. Verify role access and an ordinary staff session. No production credentials.
- [ ] Arrange an isolated interactive PMS with disposable PostgreSQL and the existing mapped fixtures. Previous CI databases and callback are gone. Arrange a temporary signed HTTPS callback limited to the booking route if requested. Verify the staging host and property before every action. Disable recording of secrets, guest data and network headers.
- [ ] Confirm the submission review passed and agree which actions the reviewer wants live. Check the latest accepted sync again before any new full sync. If under 24 hours, show the previous receipt and defer the write. Use off-peak slots and one operator.

## On screen

1. Open the real PMS Channels screen. Show USD hotel, timezone, mapped Twin and Double, occupancy two and both plans per room. Show varied inventory, seasonal prices and the registered horizon. Hide account settings and secrets.
2. Show §1 evidence first. If eligible and requested, use the standard full-sync control for the current local 500-day window. Match both task IDs with the committed outbox and provider calendar. Stop on a warning, partial result or ambiguous timeout.
3. For §§2–4 accept a reviewer-selected price, then several plans and date ranges. For §§5–8 demonstrate arrival minimum, explicit closure, CTA, CTD, maximum stay and bulk seasonal prices. Use Submission.md for the historical values. Show one restrictions task per save, matching changed rows and an unchanged control date.
4. For §§9–10 demonstrate single and ranged room inventory changes. Compare inventory and explicit closure separately. Never overwrite a zero allotment merely to clear a warning.
5. For §11 switch to the approved resort binding. Show the saved lifecycle evidence first. Only if requested and authorized, have the reviewer create, modify and cancel a synthetic booking in Booking CRS. Show one PMS reservation, revision history, commit before ACK, revision-specific ACK and feed clearance. Explain signature validation and the recorded retry. Do not claim staff can edit OTA bookings directly.
6. For §§12–13 trace the staff save to channel-ari-sync, channel_sync_outbox and channel-outbox-process. Show lib/s4/channex-staging.ts lines 412–427 for POST dispatch. Show a safe offline retry example, duplicate handling and recovery after the browser closes. Demonstrate a reviewer-selected PMS inventory change without scripts. Do not force a real 429.
7. For §14 explain the hotel-owned hosted gateway, OTA arrangements and separate subscription billing. Explain that masked virtual metadata is discarded before mapping. Show no card entry or VCC access. Never display credentials, raw payloads or real payment records.
8. Record UTC times, task IDs, readbacks, deviations and examiner decision. Remove temporary callback, signing key and disposable data. Record any required follow-up. Keep live channels disabled pending separate release approval.
