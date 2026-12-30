# Testing register

## Channex staging · BP-T15

| Evidence                                                                                                          | Outcome                                                                                |
| ----------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Actual GET https://staging.channex.io/api/v1/properties without authentication                                    | HTTP 401. Reachability only. No headers or response body retained.                     |
| Authenticated check                                                                                               | Stopped locally because CHANNEX_STAGING_API_KEY was absent. No authenticated response. |
| Local npm test                                                                                                    | 107 passed including seven offline staging contract tests and the existing simulator.  |
| Provisioning, mapping, availability, occupancy rates, restrictions, stop sell, minimum stay and reconciliation    | Awaiting authenticated staging execution.                                              |
| Create, modify, cancel, signed webhook, revision feed, durable save before ACK, duplicates, retry and rate limits | No real staging evidence yet. No official approval.                                    |

### Certification run sheet

The [current procedure](https://docs.channex.io/api-v.1-documentation/pms-certification-tests) specifies Test Property - (Provider Name), USD, Twin and Double with two occupants and four plan combinations. The owner approved StayPunch360 Certification Hotel in USD alongside StayPunch360 Test Resort in INR. Record the difference from the suggested naming convention. The protected deployed check must precede provisioning. The resort one-day calendar check is separate from certification.

Trigger from the PMS UI. For each operation record the UTC time, scenario, sanitized method/path, changed dates and values, status, task IDs, warning count and readback. Exclude keys, headers, guest details and raw payloads. Preserve failures and distinguish partial acceptance. All sections below remain open.

1. Full data update.
2. Single date and single rate.
3. Single date and multiple rates.
4. Multiple dates and rates.
5. Minimum stay.
6. Stop sell.
7. Multiple restrictions.
8. Half-year update.
9. Single-date availability.
10. Multiple-date availability.
11. Synthetic booking creation, modification and cancellation. Confirm commit before ACK, duplicate replay and inventory release. Use only a free isolated staging facility.
12. Rate limits and retry behavior.
13. Update logic including UI-triggered dirty ranges.
14. Extra notes and unsupported cases.

Submit evidence only after review. A successful internal run does not grant certification. Channex reviews the live PMS UI and decides approval.
