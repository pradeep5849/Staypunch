# Testing register

## Channex staging · BP-T15

| Evidence                                                                                                          | Outcome                                                                                                                                                                                                     |
| ----------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Actual GET https://staging.channex.io/api/v1/properties without authentication                                    | HTTP 401. Reachability only. No headers or response body retained.                                                                                                                                          |
| Authenticated check                                                                                               | GET /properties returned HTTP 200 with valid collection shape in [52786948987](https://github.com/pradeep5849/Staypunch/actions/runs/52786948987).                                                          |
| Local npm test                                                                                                    | 107 passed including seven offline staging contract tests and the existing simulator.                                                                                                                       |
| Provisioning, mapping, availability, occupancy rates, restrictions, stop sell, minimum stay and reconciliation    | Created and independently read back INR resort (1 category, 4 cottages, 2 occupancy plans) and USD hotel (2 categories, 4 plans). Resort calendar initialization failed before task receipts were reported. |
| Create, modify, cancel, signed webhook, revision feed, durable save before ACK, duplicates, retry and rate limits | No real staging evidence yet. No official approval.                                                                                                                                                         |

### Isolation and validation checkpoint

[Validate 52774211478](https://github.com/pradeep5849/Staypunch/actions/runs/52774211478) at e3a0837 passed 107 unit, 46 integration and 17 browser/API tests, plus build, lint, format, type checking and disposable database restore. GitGuardian passed. No authenticated external tests were part of this run.

No separate StayPunch360 preview was identified in Hostinger or GitHub environments. The Cloud smoke process inherited only PATH and HOME. It started no web server and had no database connection. The existing check exited 1 before HTTP because the staging key was unavailable there. Do not read the production secret into chat or run the production workflow. Await an isolated runtime with secure access to the existing key and a verified disposable data store before synchronization.

### Earlier branch workflow checkpoint

The GitHub integration returned HTTP 403 when attempting to configure the environment. Repository administrator action is required. The two offline workflow tests cover job isolation and the GET response and logging contract. No authenticated Channex readback or revision has been recorded yet. See [branch-only setup](integration-register.md).

### Certification run sheet

The [current procedure](https://docs.channex.io/api-v.1-documentation/pms-certification-tests) specifies Test Property - (Provider Name), USD, Twin and Double with two occupants and four plan combinations. The owner approved StayPunch360 Certification Hotel in USD alongside StayPunch360 Test Resort in INR. Record the difference from the suggested naming convention. The isolated read-only check must succeed before provisioning. The resort one-day calendar check is separate from certification.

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
