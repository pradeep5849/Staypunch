# StayPunch360 — Complete API-to-UI Traceability Matrix (Baseline 2026-12-29)

- **Baseline Commit**: `403c700` (Stage S6 Production Exit verified: `164/164` RLS tables, `25` append-only ledgers, `21` migrations, `0/39` released)
- **Workspace API Resources Audited**: **197** | **Super Admin API Resources**: **10**
- **Classification Breakdown**: `internal_automation`: **7** · `user_facing`: **160** · `integration_only`: **26** · `intentionally_restricted`: **4**
- **Baseline UI Coverage Breakdown**: `backend_or_read_helper`: **29** · `missing_ui_planned_s7`: **61** · `wired_in_ui`: **103** · `restricted_owner_only_planned_s7`: **4**

## Workspace API Resources (`/api/workspace/[resource]`)

|   # | Resource                        | Methods   | Classification             | Baseline UI Status                 | Stage S7 Target |
| --: | ------------------------------- | --------- | -------------------------- | ---------------------------------- | --------------- |
|   1 | `abandoned-carts`               | POST      | `internal_automation`      | `backend_or_read_helper`           | already_covered |
|   2 | `abandoned-carts-recover`       | POST      | `user_facing`              | `missing_ui_planned_s7`            | S7-3            |
|   3 | `accounting`                    | GET       | `user_facing`              | `wired_in_ui`                      | already_covered |
|   4 | `accounting-journals`           | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
|   5 | `activities-banquets-overview`  | GET       | `integration_only`         | `backend_or_read_helper`           | already_covered |
|   6 | `activity-bookings`             | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
|   7 | `activity-resources`            | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
|   8 | `agent-commissions`             | POST      | `user_facing`              | `missing_ui_planned_s7`            | S7-3            |
|   9 | `agent-commissions-reconcile`   | POST      | `user_facing`              | `missing_ui_planned_s7`            | S7-3            |
|  10 | `ai-concierge-ask`              | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
|  11 | `apply-template`                | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
|  12 | `banquet-event-orders`          | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
|  13 | `banquet-events`                | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
|  14 | `banquet-venues`                | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
|  15 | `brands`                        | POST      | `user_facing`              | `missing_ui_planned_s7`            | S7-1            |
|  16 | `buildings`                     | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
|  17 | `cash-bank-ledger`              | POST      | `user_facing`              | `missing_ui_planned_s7`            | S7-3            |
|  18 | `channel-ari-sync`              | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
|  19 | `channel-commercial-rules`      | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
|  20 | `channel-content-sync`          | POST      | `user_facing`              | `missing_ui_planned_s7`            | S7-3            |
|  21 | `channel-dlq-replay`            | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
|  22 | `channel-inbound-event`         | POST      | `integration_only`         | `backend_or_read_helper`           | already_covered |
|  23 | `channel-outbox-process`        | POST      | `internal_automation`      | `wired_in_ui`                      | already_covered |
|  24 | `channel-payout-reconcile`      | POST      | `user_facing`              | `missing_ui_planned_s7`            | S7-3            |
|  25 | `channel-poll`                  | POST      | `integration_only`         | `backend_or_read_helper`           | already_covered |
|  26 | `channel-rate-mappings`         | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
|  27 | `channel-reconcile`             | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
|  28 | `channel-room-mappings`         | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
|  29 | `channel-route-migrate`         | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
|  30 | `channel-routes`                | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
|  31 | `channel-sync-health`           | GET       | `integration_only`         | `backend_or_read_helper`           | already_covered |
|  32 | `channels-overview`             | GET       | `integration_only`         | `backend_or_read_helper`           | already_covered |
|  33 | `city-ledger-payment`           | POST      | `user_facing`              | `missing_ui_planned_s7`            | S7-3            |
|  34 | `competitor-rates`              | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
|  35 | `concierge-itinerary`           | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
|  36 | `contracted-partner-rates`      | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
|  37 | `corporate-accounts`            | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
|  38 | `custom-rbac-roles`             | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
|  39 | `demand-events`                 | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
|  40 | `digital-checkin`               | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
|  41 | `distribution-growth-overview`  | GET       | `integration_only`         | `backend_or_read_helper`           | already_covered |
|  42 | `dynamic-pricing-rules`         | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
|  43 | `enterprise-security-overview`  | GET       | `integration_only`         | `backend_or_read_helper`           | already_covered |
|  44 | `enterprise-sso`                | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
|  45 | `fiscalization-connectors`      | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
|  46 | `floors`                        | POST      | `user_facing`              | `missing_ui_planned_s7`            | S7-1            |
|  47 | `folio-detail`                  | GET       | `integration_only`         | `backend_or_read_helper`           | already_covered |
|  48 | `folio-line-items`              | POST      | `user_facing`              | `missing_ui_planned_s7`            | S7-3            |
|  49 | `folio-reverse`                 | POST      | `user_facing`              | `missing_ui_planned_s7`            | S7-3            |
|  50 | `folio-split`                   | POST      | `user_facing`              | `missing_ui_planned_s7`            | S7-3            |
|  51 | `folios`                        | GET       | `integration_only`         | `backend_or_read_helper`           | already_covered |
|  52 | `folios-open`                   | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
|  53 | `forecast-backtest`             | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
|  54 | `franchise-standards`           | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
|  55 | `front-desk`                    | GET       | `user_facing`              | `wired_in_ui`                      | already_covered |
|  56 | `front-desk-incidents`          | POST      | `user_facing`              | `missing_ui_planned_s7`            | S7-3            |
|  57 | `front-desk-shift-close`        | POST      | `user_facing`              | `missing_ui_planned_s7`            | S7-3            |
|  58 | `front-desk-shift-open`         | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
|  59 | `group-bookings`                | GET, POST | `user_facing`              | `wired_in_ui`                      | already_covered |
|  60 | `group-bookings-bulk`           | POST      | `user_facing`              | `missing_ui_planned_s7`            | S7-3            |
|  61 | `group-sales-leads`             | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
|  62 | `guest-anonymize`               | POST      | `intentionally_restricted` | `restricted_owner_only_planned_s7` | S7-3            |
|  63 | `guest-consents`                | GET, POST | `user_facing`              | `missing_ui_planned_s7`            | S7-3            |
|  64 | `guest-duplicates`              | GET       | `integration_only`         | `backend_or_read_helper`           | already_covered |
|  65 | `guest-growth-overview`         | GET       | `integration_only`         | `backend_or_read_helper`           | already_covered |
|  66 | `guest-journeys`                | POST      | `user_facing`              | `missing_ui_planned_s7`            | S7-3            |
|  67 | `guest-merge`                   | POST      | `user_facing`              | `missing_ui_planned_s7`            | S7-3            |
|  68 | `guest-messages-dispatch`       | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
|  69 | `guest-notes`                   | POST      | `user_facing`              | `missing_ui_planned_s7`            | S7-3            |
|  70 | `guest-requests`                | GET, POST | `user_facing`              | `missing_ui_planned_s7`            | S7-3            |
|  71 | `guest-requests-update`         | POST      | `user_facing`              | `missing_ui_planned_s7`            | S7-3            |
|  72 | `guest-reviews`                 | POST      | `user_facing`              | `missing_ui_planned_s7`            | S7-3            |
|  73 | `guest-reviews-resolve`         | POST      | `user_facing`              | `missing_ui_planned_s7`            | S7-3            |
|  74 | `guests`                        | GET, POST | `user_facing`              | `wired_in_ui`                      | already_covered |
|  75 | `guests-update`                 | POST      | `user_facing`              | `missing_ui_planned_s7`            | S7-3            |
|  76 | `hierarchy`                     | GET       | `integration_only`         | `backend_or_read_helper`           | already_covered |
|  77 | `housekeeping`                  | GET       | `user_facing`              | `wired_in_ui`                      | already_covered |
|  78 | `housekeeping-tasks`            | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
|  79 | `housekeeping-tasks-update`     | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
|  80 | `housekeeping-transition`       | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
|  81 | `images`                        | POST      | `user_facing`              | `missing_ui_planned_s7`            | S7-1            |
|  82 | `import-csv`                    | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
|  83 | `inventory-allotments`          | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
|  84 | `inventory-allotments-release`  | POST      | `user_facing`              | `missing_ui_planned_s7`            | S7-1            |
|  85 | `inventory-availability`        | GET       | `integration_only`         | `backend_or_read_helper`           | already_covered |
|  86 | `inventory-blocks`              | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
|  87 | `inventory-blocks-release`      | POST      | `user_facing`              | `missing_ui_planned_s7`            | S7-1            |
|  88 | `inventory-capacity`            | POST      | `user_facing`              | `missing_ui_planned_s7`            | S7-1            |
|  89 | `inventory-holds`               | POST      | `user_facing`              | `missing_ui_planned_s7`            | S7-2            |
|  90 | `inventory-holds-commit`        | POST      | `user_facing`              | `missing_ui_planned_s7`            | S7-2            |
|  91 | `inventory-holds-expire`        | POST      | `internal_automation`      | `backend_or_read_helper`           | already_covered |
|  92 | `inventory-holds-release`       | POST      | `user_facing`              | `missing_ui_planned_s7`            | S7-2            |
|  93 | `inventory-movements`           | GET       | `internal_automation`      | `backend_or_read_helper`           | already_covered |
|  94 | `inventory-overbooking`         | POST      | `intentionally_restricted` | `restricted_owner_only_planned_s7` | S7-1            |
|  95 | `iot-boundaries`                | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
|  96 | `knowledge-base`                | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
|  97 | `linen-minibar-items`           | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
|  98 | `linen-minibar-movements`       | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
|  99 | `location-suggestions`          | GET       | `integration_only`         | `wired_in_ui`                      | already_covered |
| 100 | `lost-and-found`                | POST      | `user_facing`              | `missing_ui_planned_s7`            | S7-3            |
| 101 | `loyalty-enroll`                | POST      | `user_facing`              | `missing_ui_planned_s7`            | S7-3            |
| 102 | `loyalty-points`                | POST      | `user_facing`              | `missing_ui_planned_s7`            | S7-3            |
| 103 | `loyalty-program`               | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
| 104 | `maintenance`                   | GET       | `user_facing`              | `wired_in_ui`                      | already_covered |
| 105 | `maintenance-assets`            | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
| 106 | `maintenance-pm-generate`       | POST      | `internal_automation`      | `wired_in_ui`                      | already_covered |
| 107 | `maintenance-tickets`           | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
| 108 | `maintenance-tickets-update`    | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
| 109 | `marketing-campaigns`           | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
| 110 | `marketplace-apps`              | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
| 111 | `meal-plan-entitlements`        | POST      | `user_facing`              | `missing_ui_planned_s7`            | S7-3            |
| 112 | `message-templates`             | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
| 113 | `metasearch-feed-profiles`      | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
| 114 | `mfa-totp-enroll`               | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
| 115 | `mfa-totp-verify`               | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
| 116 | `night-audit-close`             | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
| 117 | `operations-sla-sweep`          | POST      | `internal_automation`      | `backend_or_read_helper`           | already_covered |
| 118 | `ota-content-localizations`     | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
| 119 | `ota-rate-mappings`             | POST      | `integration_only`         | `backend_or_read_helper`           | already_covered |
| 120 | `ota-room-mappings`             | POST      | `integration_only`         | `backend_or_read_helper`           | already_covered |
| 121 | `outbound-webhooks`             | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
| 122 | `owner-portal-accounts`         | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
| 123 | `owner-rollup`                  | GET       | `integration_only`         | `backend_or_read_helper`           | already_covered |
| 124 | `owner-statements`              | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
| 125 | `packages`                      | POST      | `user_facing`              | `missing_ui_planned_s7`            | S7-1            |
| 126 | `payment-disputes`              | POST      | `user_facing`              | `missing_ui_planned_s7`            | S7-3            |
| 127 | `payment-disputes-update`       | POST      | `user_facing`              | `missing_ui_planned_s7`            | S7-3            |
| 128 | `payment-intents`               | POST      | `user_facing`              | `missing_ui_planned_s7`            | S7-3            |
| 129 | `payment-links`                 | POST      | `user_facing`              | `missing_ui_planned_s7`            | S7-3            |
| 130 | `payment-links-action`          | POST      | `user_facing`              | `missing_ui_planned_s7`            | S7-3            |
| 131 | `payment-reconcile`             | POST      | `integration_only`         | `backend_or_read_helper`           | already_covered |
| 132 | `pos-folio-post`                | POST      | `user_facing`              | `missing_ui_planned_s7`            | S7-3            |
| 133 | `pos-folio-reverse`             | POST      | `user_facing`              | `missing_ui_planned_s7`            | S7-3            |
| 134 | `pos-kitchen-overview`          | GET       | `integration_only`         | `backend_or_read_helper`           | already_covered |
| 135 | `pos-kot-status`                | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
| 136 | `pos-menu-items`                | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
| 137 | `pos-orders`                    | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
| 138 | `pos-outlets`                   | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
| 139 | `pos-stock-adjust`              | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
| 140 | `pos-tables`                    | POST      | `user_facing`              | `missing_ui_planned_s7`            | S7-3            |
| 141 | `price-parity-checks`           | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
| 142 | `promo-codes`                   | GET, POST | `user_facing`              | `wired_in_ui`                      | already_covered |
| 143 | `promo-validate`                | POST      | `integration_only`         | `backend_or_read_helper`           | already_covered |
| 144 | `property`                      | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
| 145 | `provider-credentials`          | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
| 146 | `public-api-clients`            | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
| 147 | `public-api-clients-revoke`     | POST      | `user_facing`              | `missing_ui_planned_s7`            | S7-4            |
| 148 | `qr-tokens`                     | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
| 149 | `quote-preview`                 | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
| 150 | `quote-revalidate`              | POST      | `integration_only`         | `backend_or_read_helper`           | already_covered |
| 151 | `rate-overrides`                | POST      | `user_facing`              | `missing_ui_planned_s7`            | S7-1            |
| 152 | `rate-overrides-review`         | POST      | `user_facing`              | `missing_ui_planned_s7`            | S7-1            |
| 153 | `rate-plans`                    | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
| 154 | `rate-recommendations-generate` | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
| 155 | `rate-recommendations-review`   | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
| 156 | `rate-restrictions`             | POST      | `user_facing`              | `missing_ui_planned_s7`            | S7-1            |
| 157 | `rate-rules`                    | POST      | `user_facing`              | `missing_ui_planned_s7`            | S7-1            |
| 158 | `rate-rules-copy`               | POST      | `user_facing`              | `missing_ui_planned_s7`            | S7-1            |
| 159 | `rates-overview`                | GET       | `integration_only`         | `backend_or_read_helper`           | already_covered |
| 160 | `refunds`                       | POST      | `user_facing`              | `missing_ui_planned_s7`            | S7-3            |
| 161 | `registration-cards`            | GET, POST | `user_facing`              | `wired_in_ui`                      | already_covered |
| 162 | `registration-templates`        | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
| 163 | `reply`                         | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
| 164 | `report-definitions`            | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
| 165 | `reports-export`                | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
| 166 | `reports-overview`              | GET       | `integration_only`         | `backend_or_read_helper`           | already_covered |
| 167 | `reservations`                  | GET, POST | `user_facing`              | `wired_in_ui`                      | already_covered |
| 168 | `reservations-cancel`           | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
| 169 | `reservations-check-in`         | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
| 170 | `reservations-check-out`        | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
| 171 | `reservations-confirm`          | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
| 172 | `reservations-crs-transfer`     | POST      | `user_facing`              | `missing_ui_planned_s7`            | S7-3            |
| 173 | `reservations-modify`           | POST      | `user_facing`              | `missing_ui_planned_s7`            | S7-3            |
| 174 | `reservations-no-show`          | POST      | `user_facing`              | `missing_ui_planned_s7`            | S7-3            |
| 175 | `reservations-reinstate`        | POST      | `user_facing`              | `missing_ui_planned_s7`            | S7-3            |
| 176 | `reservations-room-move`        | POST      | `user_facing`              | `missing_ui_planned_s7`            | S7-3            |
| 177 | `reservations-sweep-deposits`   | POST      | `internal_automation`      | `backend_or_read_helper`           | already_covered |
| 178 | `revenue-budgets`               | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
| 179 | `revenue-intelligence`          | GET       | `integration_only`         | `wired_in_ui`                      | already_covered |
| 180 | `risk-assessments`              | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
| 181 | `room-suggestions`              | GET       | `integration_only`         | `backend_or_read_helper`           | already_covered |
| 182 | `rooms`                         | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
| 183 | `saas-dunning`                  | POST      | `intentionally_restricted` | `restricted_owner_only_planned_s7` | S7-3            |
| 184 | `saas-invoices`                 | POST      | `intentionally_restricted` | `restricted_owner_only_planned_s7` | S7-3            |
| 185 | `staff`                         | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
| 186 | `staff-comments`                | POST      | `user_facing`              | `missing_ui_planned_s7`            | S7-3            |
| 187 | `support`                       | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
| 188 | `tax-invoices`                  | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
| 189 | `tax-rules`                     | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
| 190 | `templates`                     | GET       | `integration_only`         | `backend_or_read_helper`           | already_covered |
| 191 | `unit-housekeeping`             | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
| 192 | `unit-links`                    | POST      | `user_facing`              | `missing_ui_planned_s7`            | S7-1            |
| 193 | `units`                         | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |
| 194 | `vendor-expenses`               | POST      | `user_facing`              | `missing_ui_planned_s7`            | S7-3            |
| 195 | `vendor-expenses-pay`           | POST      | `user_facing`              | `missing_ui_planned_s7`            | S7-3            |
| 196 | `waitlist`                      | POST      | `user_facing`              | `missing_ui_planned_s7`            | S7-3            |
| 197 | `website-pages`                 | POST      | `user_facing`              | `wired_in_ui`                      | already_covered |

## Super Admin API Resources (`/api/admin/[resource]`)

|   # | Resource                 | Classification | Baseline UI Status  |
| --: | ------------------------ | -------------- | ------------------- |
|   1 | `connectivity-providers` | `admin_only`   | `wired_in_admin_ui` |
|   2 | `customers`              | `admin_only`   | `wired_in_admin_ui` |
|   3 | `entitlements`           | `admin_only`   | `wired_in_admin_ui` |
|   4 | `leads`                  | `admin_only`   | `wired_in_admin_ui` |
|   5 | `modules`                | `admin_only`   | `wired_in_admin_ui` |
|   6 | `plans`                  | `admin_only`   | `wired_in_admin_ui` |
|   7 | `properties`             | `admin_only`   | `wired_in_admin_ui` |
|   8 | `settings`               | `admin_only`   | `wired_in_admin_ui` |
|   9 | `subscriptions`          | `admin_only`   | `wired_in_admin_ui` |
|  10 | `support`                | `admin_only`   | `wired_in_admin_ui` |
