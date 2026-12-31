# Integration register

## Channex staging · D-013 · BP-T15 · incomplete

[Integration guide](https://docs.channex.io/guides/pms-integration-guide) · [Certification](https://docs.channex.io/api-v.1-documentation/pms-certification-tests) · [Test record](testing-register.md)

The simulator remains the default Channex test implementation. The staging adapter is separate. The PMS owns inventory, pricing and reservations. The S1B ledger feeds inventory_calendar. The S4 mapping services associate external room and rate UUIDs with PMS categories and plans. The existing outbox handles retries and dead letters. Revision IDs identify events and acknowledgements, booking IDs identify reservations. Ingestion queues acknowledgements inside the save transaction. Dispatch must run after commit in a separate transaction. Do not replay a partially accepted batch until checking remote state.

### Payment boundary · BP-T09

[Section 14](testing-register.md#section-14-payment-architecture-and-pci-evidence) records the [Channex no-card option](https://docs.channex.io/guides/guide-to-pci). Hotels use their own websites and gateway accounts, such as Cashfree, with direct settlement to the hotel. OTA arrangements remain with the OTA. StayPunch360 records business events without custody or movement of guest funds. SaaS invoices and dunning are separate. Disable raw card delivery, PCI proxy and VCC retrieval. Written Channex confirmation remains pending. No certification or exemption claimed.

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
