# Hostinger transactional email · J-02

The web app queues events with EMAIL_EVENTS_ENABLED. Only the existing five-minute Hostinger job dispatches. Its private release is separate from the website deployment. Keep the owner-only ~/.config/staypunch360/cron.env and the existing hostinger-mail.sh job. Do not schedule the alternative Node launcher in parallel. Never copy privileged database URLs, sessions or SMTP passwords into workflow logs or commands.

| Address                        | Secret                      | Events                                                                                             |
| ------------------------------ | --------------------------- | -------------------------------------------------------------------------------------------------- |
| demo@staypunch360.com          | SMTP_DEMO_PASSWORD          | Demo, contact and trial records with a protected lead link                                         |
| support@staypunch360.com       | SMTP_SUPPORT_PASSWORD       | New hotel support tickets with a protected ticket link                                             |
| notifications@staypunch360.com | SMTP_NOTIFICATIONS_PASSWORD | Verification, reset, invite, security notices and urgent maintenance                               |
| bookings@staypunch360.com      | SMTP_BOOKINGS_PASSWORD      | Direct confirmations, changes, cancellations, pre-arrival and post-stay                            |
| billing@staypunch360.com       | SMTP_BILLING_PASSWORD       | Subscription invoices, receipts, renewals, manual property payment receipts and successful refunds |

## Private worker configuration

Use the five existing passwords above with the corresponding full email identity pinned for authentication, From and envelope sender. The worker uses the following non-secret settings and private keys. Defaults below disable delivery for a new installation.

```dotenv
APP_URL=https://staypunch360.com
EMAIL_PROVIDER=smtp
SMTP_HOST=smtp.hostinger.com
SMTP_PORT=465
SMTP_SECURE=true
EMAIL_BATCH_SIZE=10
EMAIL_MAX_PER_MINUTE=5
EMAIL_CRON_ENABLED=false
EMAIL_SENDING_ENABLED=false
SMTP_DEMO_PASSWORD=<private>
SMTP_SUPPORT_PASSWORD=<private>
SMTP_NOTIFICATIONS_PASSWORD=<private>
SMTP_BOOKINGS_PASSWORD=<private>
SMTP_BILLING_PASSWORD=<private>
STAYPUNCH_MAILER_DATABASE_PASSWORD=<private>
SUPABASE_PROJECT_REF=<project ref>
SUPABASE_POOLER_HOST=<verified aws-*.pooler.supabase.com host>
```

Use DATABASE_CA_CERT_FILE for the verified private CA file. Direct login uses stay_mailer. Session pooling uses stay_mailer followed by a dot and the project reference on port 5432. Keep verified TLS. The web app uses its own CA and stay_app login.

## Verification and retirement

Run scripts/check-mailer-database.ts and scripts/verify-mailboxes.ts under the existing private Node 22 runtime with the private environment loaded. Both are read-only checks. The manual GitHub SMTP check runs isolated five-account TLS tests without production secrets. Production SMTP testing stays on Hostinger. The manual database workflow remains read-only. Do not rerun provisioning or migrations.

After merge and retirement of any older workflow refs, review STAYPUNCH_SMTP_PASSWORD and STAYPUNCH_SMTP_TEST_RECIPIENT in GitHub. No active workflow on this branch uses them. Secret inventory access returned 403. Confirm external consumers before removal. Legacy SMTP_USER, SMTP_FROM, SMTP_PASSWORD, SMTP_TEST_CONFIRMATION, EMAIL_TEST_RECIPIENT, EMAIL_DELIVERY_WEBHOOK and EMAIL_DELIVERY_TOKEN were absent from both active Hostinger environments. Keep the five mailbox credentials, restricted database secret, CA and shared SMTP settings. No secret deletion or mailbox removal.

## Delivery safeguards

Lead and support content remains in the authenticated admin application. Outbox references resolve at dispatch. Hotel guest messages require an active hotel, a property email matching a verified active owner, current booking terms and privacy consent, and a direct reservation without an external OTA reference. Post-stay also requires marketing email consent. Record opt-outs in the guest consent ledger. Pre-arrival is scheduled for 09:00 property time on the previous day when still in the future. Post-stay runs a day after actual checkout. Renewal reminders are scheduled up to seven days ahead. Review INELIGIBLE_MESSAGE failures for missing approvals or invalid context. No raw payment details enter templates.

Event keys deduplicate committed business events. The restricted worker serializes the minute limit, uses row locks, retries temporary failures with backoff up to five attempts and reuses the outbox Message-ID. An SMTP acceptance followed by a process crash before database commit can still cause redelivery. Reconcile ambiguous outcomes before replay. Keep request bodies, tokens, SMTP transcripts and recipient data out of logs.

## Evidence and limits

On January 1, 2027 the Hostinger zone showed two MX records, SPF including _spf.mail.hostinger.com, and three DKIM CNAMEs. Public lookup returned a key for hostingermail-a and empty keys for b and c. DMARC was p=none (monitoring). Verify the actual signing selector and authentication results on approved mail. No DNS changes made. See testing-register.md for current delivery evidence. External alignment and queued delivery still need confirmation.
