# Farmers Son Resort — Direct Booking Integration Design (Design Only)

Updated 2026-12-25. Status: **DESIGN ONLY — NO LIVE CHANGES TO `farmerssonresort.com` ARE AUTHORIZED.**

Follows [roadmap.md](roadmap.md), [s2-implementation-plan.md](s2-implementation-plan.md), [decision-log.md](decision-log.md) (`D-003`, `D-010`, `D-011`, `D-012`), and [release-gates.md](../release-gates.md).

## 1. Integration Options & Recommended Architecture

1. **Hosted White-Label Booking Subdomain (Primary Recommended Path)**:
   - Future URL pattern: `book.farmerssonresort.com` (CNAME / reverse proxy pointing to StayPunch360 hosted booking route `/book/<property-slug>` once `booking-engine` passes release gates).
   - Preserves clean SEO canonical metadata, fast mobile-first SSR rendering (`C-11`), zero third-party cookie dependency, and strict SameSite session / CSRF hygiene.
2. **Embeddable Availability & Booking Widget (`C-01`)**:
   - Lightweight iframe/script snippet placed on `farmerssonresort.com` rooms/stay pages passing `propertyId`, optional `roomTypeId`, `lang`, `displayCurrency`, and `utm_*` / `ref` query parameters.
   - Strict Content-Security-Policy `frame-ancestors` allowlist limited solely to explicitly approved property domains (never wildcard `*`).
   - PostMessage events emitted by the widget are strictly non-sensitive UI lifecycle events (`staypunch:resize`, `staypunch:step_change`, `staypunch:quote_viewed`, `staypunch:booking_confirmed`) for host-page Google Analytics 4 / Google Ads conversion tracking (`C-09`).

## 2. Canonical Booking Flow & Safety Boundaries

- **Lifecycle**: `SEARCH → QUOTE (S1B live quote + SHA-256 fingerprint) → HOLD (15-min default TTL, cross-category exclusivity safe) → PAYMENT INTENT (provider-agnostic PSP) → VERIFIED WEBHOOK (HMAC-SHA256 + duplicate replay idempotency) → CONFIRM/INVENTORY COMMIT → BOOKING OUTBOX → CHANNEL RECONCILIATION`.
- **Currency & Timezone (`D-010`)**: All stay dates, advance-booking cutoffs, and cancellation windows evaluate strictly in the property's confirmed IANA timezone; multi-currency display estimates always display the authoritative settlement currency disclosure (`C-10`).
- **Exclusivity Safety (`D-011`)**: Whole-resort / villa-vs-suite inventory links lock atomically in PostgreSQL so simultaneous direct web, front-desk, and future OTA requests never double-book.
- **No Live Activation Here**: No DNS changes, no `farmerssonresort.com` code edits, no live PSP keys, and no public unauthenticated booking endpoint activation are permitted until separate pilot UAT, PSP provider approval, security review, and explicit `booking-engine` + `payments-refunds` module release approvals complete.
