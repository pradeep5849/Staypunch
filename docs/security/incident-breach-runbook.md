# StayPunch360 Dual Incident & Data-Breach Reporting Runbook (CERT-In 6-Hour + DPDP Rules 2025 72-Hour)

- **Effective Readiness Target**: Ahead of **12 May 2027** (Digital Personal Data Protection Rules, 2025 core Data Fiduciary commencement; no small-business exemption).
- **Legal Review Notice**: This operational runbook implements engineering controls and incident timelines aligned with CERT-In Directions (2022) and India's Digital Personal Data Protection Act, 2023 / DPDP Rules, 2025 (Rule 6 & Rule 7). Formal legal counsel sign-off is required before commercial launch.

## 1. Dual Statutory Reporting Clocks

| Trigger Event                                                                                                                       | Regulatory Body / Recipient                                                     | Statutory Clock                                                                  | Required Content & Action                                                                                                                                                |
| ----------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Any reportable cybersecurity incident (unauthorized access, credential compromise, ransomware, service disruption, data leak)       | **CERT-In** (`incident@cert-in.org.in` / portal)                                | **Within 6 hours** of noticing or being brought to notice                        | Incident type, affected systems, timestamp (UTC & IST), initial containment steps, preserved logs.                                                                       |
| Personal data breach (unauthorized processing, accidental disclosure, alteration, loss, **or loss of access including ransomware**) | **Affected Data Principals** & **Data Protection Board of India** (DPDP Rule 7) | **Without delay** (initial notice) + **within 72 hours** (detailed Board report) | Description of breach, nature/extent/timing, likely consequences, mitigation steps taken, safety recommendations for individuals, and Grievance Officer contact details. |
| Tenant guest PII breach (StayPunch acting as **Data Processor** for hotel Data Fiduciary)                                           | **Affected Hotel Property Owner(s)**                                            | **Immediate (target ≤ 2 hours)** to enable Fiduciary's 6h/72h notices            | Tenant-scoped impact list, affected record categories, containment confirmation, and audit trail extract.                                                                |

## 2. Mandatory Log Retention Alignment (≥ 1 Year Encrypted)

- **DPDP Rule 6(1)(e)**: Retain encrypted access logs, authentication logs, consent records, and security audit logs for **at least 1 year (365 days)**.
- **CERT-In (2022)**: Requires 180-day ICT log retention — StayPunch's **365-day minimum** exceeds CERT-In's 180-day requirement.
- **Form III (Immigration & Foreigners Rules, 2025, Rule 17)**: Requires **at least 1-year** electronic retention of foreign/OCI guest arrival & departure particulars producible to FRRO / District Magistrate / Head Constable+ police officer.
- **Statutory Hold Rule**: Data Principal erasure/anonymization requests (`≤ 90 days` SLA) MUST preserve statutory GST invoices (6+ years under GST law) and active 1-year Form III foreign-guest records while anonymizing non-statutory marketing/CRM profile fields.

## 3. Incident Response & Tabletop Drill Procedure

1. **T+0 min (Detect & Triage)**: Security lead isolates compromised sessions (`DELETE FROM sessions`), rotates compromised API/encryption keys, and snapshots append-only `audit_logs` and `risk_fraud_assessments`.
2. **T+2 hours (Tenant Notification)**: Notify impacted hotel Data Fiduciaries if guest PII is affected; confirm zero cross-tenant blast radius via RLS audit query.
3. **T+6 hours (CERT-In Filing)**: Submit mandatory 6-hour CERT-In report with UTC/IST timestamps and initial indicators of compromise.
4. **T+24 hours (Data Principal Notice)**: Issue plain-language notice without delay to affected individuals / coordinate with hotel Data Fiduciaries.
5. **T+72 hours (DPDP Board Report)**: File detailed DPDP Rule 7 report with updated facts, root cause, remediation measures, and preventive actions.
6. **Pre-Launch Tabletop Drill**: Conduct and log a simulated ransomware + credential-leak tabletop drill verifying both 6-hour CERT-In and 72-hour DPDP templates ahead of **12 May 2027**.
