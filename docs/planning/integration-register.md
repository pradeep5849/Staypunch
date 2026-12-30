# Integration register

## Channex staging · D-013 · BP-T15 · incomplete

[Integration guide](https://docs.channex.io/guides/pms-integration-guide) · [Certification](https://docs.channex.io/api-v.1-documentation/pms-certification-tests) · [Test record](testing-register.md)

The simulator remains the default Channex test implementation. The staging adapter is separate. The PMS owns inventory, pricing and reservations. The S1B ledger feeds inventory_calendar. The S4 mapping services associate external room and rate UUIDs with PMS categories and plans. The existing outbox handles retries and dead letters. Revision IDs identify events and acknowledgements, booking IDs identify reservations. Ingestion queues acknowledgements inside the save transaction. Dispatch must run after commit in a separate transaction. Do not replay a partially accepted batch until checking remote state.

### Branch-only verification

1. Review .github/workflows/manual-channex-staging.yml and its scripts on feat/channex-real-staging. Under GitHub Environments create channex-staging with Selected branches and tags. Allow only the exact branch feat/channex-real-staging and no tags. Confirm this rule before adding CHANNEX_STAGING_API_KEY under Environment secrets. Never use a repository-wide key or production credentials.
2. Push an empty commit titled exactly `Verify Channex authentication` on the reviewed branch. Only the dependency-free GET probe runs in the staging workflow. It checks HTTP 200 and the properties collection shape without a database. Ordinary commits skip staging. This push trigger works before the workflow exists on main.
3. After a confirmed pass, push an empty commit titled exactly `Verify Channex synthetic properties`. A fresh GET gates a separate disposable PostgreSQL 17 job. Only the verification steps see the key. The job checks remote rooms, plan relationships and default prices for both approved properties. It checks one resort day and compares the revision feed with individual revision responses. An empty feed leaves verification incomplete. No remote ACK is sent from a disposable database.
4. PostgreSQL is removed on exit. Remote resources persist. Do not rerun provisioning blindly. A matching title without the original creation receipt blocks adoption. Reconcile existing test UUIDs before retrying. No Hostinger deployment, external channel activation or paid service.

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
