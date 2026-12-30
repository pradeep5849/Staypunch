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

18 targeted tests passed across the staging adapter, workflow, S4 foundation and offline certification suite. These are separate from remote evidence.

### Certification run sheet

The [current procedure](https://docs.channex.io/api-v.1-documentation/pms-certification-tests) specifies Test Property - (Provider Name), USD, Twin and Double with two occupants and four plan combinations. The owner approved StayPunch360 Certification Hotel in USD alongside StayPunch360 Test Resort in INR. Record the difference from the suggested naming convention. The isolated read-only check must succeed before provisioning. The resort one-day calendar check is separate from certification.

Trigger from the PMS UI. For each operation record the UTC time, scenario, sanitized method/path, changed dates and values, status, task IDs, warning count and readback. Exclude keys, headers, guest details and raw payloads. Preserve failures and distinguish partial acceptance. Sections 5, 6 and 11 have staging evidence above. Full certification requires PMS UI reproduction and Channex review.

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
