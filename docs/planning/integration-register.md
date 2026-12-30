# Integration register

## Channex staging · D-013 · BP-T15 · incomplete

[Integration guide](https://docs.channex.io/guides/pms-integration-guide) · [Certification](https://docs.channex.io/api-v.1-documentation/pms-certification-tests) · [Test record](testing-register.md)

The simulator remains the default Channex test implementation. The staging adapter is separate. The PMS owns inventory, pricing and reservations. The S1B ledger feeds inventory_calendar. The S4 mapping services associate external room and rate UUIDs with PMS categories and plans. The existing outbox handles retries and dead letters. Revision IDs identify events and acknowledgements, booking IDs identify reservations. Ingestion queues acknowledgements inside the save transaction. Dispatch must run after commit in a separate transaction. Do not replay a partially accepted batch until checking remote state.

### Branch-only verification

The owner authorized the existing repository Actions secret for the feature branch. No production credentials or deployment. [Run 52786948987](https://github.com/pradeep5849/Staypunch/actions/runs/52786948987) created both approved staging properties and verified their catalogues. The disposable PostgreSQL database was removed. Do not recreate the properties. The workflow marker `Verify Channex synthetic properties` now performs GET-only reconciliation after authentication, scoped to the two unique test profiles and the original initialization day. Empty feeds cannot prove revision handling. Production Channex operations remain disabled and belong on Hostinger only after approval.

### Subsequent PMS verification

1. In an isolated test tenant create the matching PMS property, four physical units under Cottages and the corresponding local plans. Use the existing provider administration service for channex-staging with sandbox_in_progress certification status and sandbox enabled, a booking-com test route in active_sandbox mode and the room/rate mapping services. Keep the production lock. Never attach a real listing.
2. Use storeProviderCredential on that route with label staging and vault_ref pointing to CHANNEX_STAGING_API_KEY, or an encrypted envelope containing apiKey. Set server CHANNEX_STAGING_BINDING to the returned JSON plus the local propertyId and routeId. The plans map holds supplements for three and four adults in paise. Set CHANNEX_STAGING_ENABLED=true only on the isolated staging server. Remove the switch to disable dispatch.
3. Use channel-ari-sync and channel-outbox-process through the PMS, then compare the extranet readback. Use channel-poll for the oldest unacknowledged revisions, commit, then process the outbox. Repeat until empty. Inspect pending reconciliation before continuing.

### Field review

- [Property](https://docs.channex.io/api-v.1-documentation/hotels-collection/create-property-api) requires title and currency. Set StayPunch360 Test Resort, INR, optional timezone Asia/Kolkata and property_type resort. Certification expects both optional fields.
- [Room](https://docs.channex.io/api-v.1-documentation/room-types-collection/create-room-type-api) requires property_id, title, count_of_rooms, occ_adults, occ_children and occ_infants. Use 4 units, 4 adults and zero children and infants, default occupancy 2.
- [Plan](https://docs.channex.io/api-v.1-documentation/rate-plans-collection/create-rate-plan-api) requires property_id, room_type_id, title and options. Each option requires occupancy and is_primary. Use manual per_person with 2 primary, 3 and 4. Synthetic base INR 4000, breakfast adds INR 600, additional adults INR 500 each. Seed local plans consistently. Half and full board are optional provisioning inputs. Photos omitted.
- [ARI](https://docs.channex.io/api-v.1-documentation/ari) uses integer minor units for occupancy updates. Readback currently compares primary rate, availability and stop sell only.
- [Revisions](https://docs.channex.io/api-v.1-documentation/bookings-collection) support one adult-only cottage per synthetic booking with full contact fields and zero commission. Confirm timestamp ordering and payload shape before expansion. [HMAC](https://docs.channex.io/api-v.1-documentation/webhook-collection/hmac-signing) verification is implemented offline. For a signed booking webhook enable send_data and HMAC, set CHANNEX_STAGING_WEBHOOK_SECRET and CHANNEX_STAGING_ACTOR_ID (a dedicated verified staging account with channel-poll write access) and use POST /api/channex-staging/booking on the isolated staging origin. A valid notification triggers polling. Actual delivery remains unverified. Process the outbox separately. The limiter is process-local. Verify distributed limits before scaling.
