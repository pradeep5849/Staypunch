# Hostinger transactional email · J-02

Review branch only. Keep live sending off. No paid service or extra host is required.

## Server configuration

Store passwords only as private Hostinger Node.js application secrets. Preserve unrelated variables. Use the password for the corresponding full mailbox login. The worker pins SMTP login, envelope sender and From to that address and does not use legacy SMTP_USER, SMTP_FROM or SMTP_PASSWORD.

| Address                        | Secret                      | Events                                                                                             |
| ------------------------------ | --------------------------- | -------------------------------------------------------------------------------------------------- |
| demo@staypunch360.com          | SMTP_DEMO_PASSWORD          | Demo, contact and trial records with a protected lead link                                         |
| support@staypunch360.com       | SMTP_SUPPORT_PASSWORD       | New hotel support tickets with a protected ticket link                                             |
| notifications@staypunch360.com | SMTP_NOTIFICATIONS_PASSWORD | Verification, reset, invite, security notices and urgent maintenance                               |
| bookings@staypunch360.com      | SMTP_BOOKINGS_PASSWORD      | Direct confirmations, changes, cancellations, pre-arrival and post-stay                            |
| billing@staypunch360.com       | SMTP_BILLING_PASSWORD       | Subscription invoices, receipts, renewals, manual property payment receipts and successful refunds |

Use these server settings during review. The existing APP_URL must match the canonical HTTPS origin.

```dotenv
APP_URL=https://staypunch360.com
EMAIL_PROVIDER=smtp
SMTP_HOST=smtp.hostinger.com
SMTP_PORT=465
SMTP_SECURE=true
EMAIL_BATCH_SIZE=10
EMAIL_MAX_PER_MINUTE=5
EMAIL_EVENTS_ENABLED=false
EMAIL_WORKER_ENABLED=false
EMAIL_SENDING_ENABLED=false
```

Use the restricted stay_mailer login through either EMAIL_DATABASE_URL (private connection string) or STAYPUNCH_MAILER_DATABASE_PASSWORD with SUPABASE_PROJECT_REF and SUPABASE_POOLER_HOST (verified Supabase session pooler on 5432). Never use web or migration-owner credentials for dispatch. No NEXT_PUBLIC secrets. Do not copy masked values between environments.

## Release gates

1. Review and approve the code and the database change separately. Apply db/migrations/20270101130000_mail_events.sql and db/email-worker-grants.sql using the approved migration workflow before enabling producers or the worker. Confirm stay_mailer has only the required queue permissions and access to the scoped mail_context function. Run npm run db:check:mailer. No backfill is performed.
2. With sending off, run npm run email:verify-mailboxes inside the authorized runtime. Each login must authenticate over verified TLS. This opens no queue and sends no message. The script requires the repository's tsx tooling. Do not publish output containing SMTP replies.
3. Obtain separate approval for controlled deliveries from all five identities. Inspect actual From, envelope, hotel Reply-To, SPF, DKIM, DMARC alignment, inbox receipt and destination links. SMTP authentication alone cannot prove inbox delivery. Review pending legacy messages and suppress stale content before activation. Avoid running the old manual workflow alongside automatic dispatch.
4. After approval, enable EMAIL_EVENTS_ENABLED for new events. Enable EMAIL_WORKER_ENABLED and EMAIL_SENDING_ENABLED together only after delivery review. Restart the Hostinger Node process and verify queue progress after a restart and an idle period. Automatic polling requires a running Node process. To pause dispatch turn off EMAIL_WORKER_ENABLED and restart. Pause event creation separately if necessary.

## Delivery safeguards

Lead and support content remains in the authenticated admin application. Outbox references resolve at dispatch. Hotel guest messages require an active hotel, a property email matching a verified active owner, current booking terms and privacy consent, and a direct reservation without an external OTA reference. Post-stay also requires marketing email consent. Record opt-outs in the guest consent ledger. Pre-arrival is scheduled for 09:00 property time on the previous day when still in the future. Post-stay runs a day after actual checkout. Renewal reminders are scheduled up to seven days ahead. Review INELIGIBLE_MESSAGE failures for missing approvals or invalid context. No raw payment details enter templates.

Event keys deduplicate committed business events. The restricted worker serializes the minute limit, uses row locks, retries temporary failures with backoff up to five attempts and reuses the outbox Message-ID. An SMTP acceptance followed by a process crash before database commit can still cause redelivery. Reconcile ambiguous outcomes before replay. Keep request bodies, tokens, SMTP transcripts and recipient data out of logs.

## Evidence and limits

On January 1, 2027 the Hostinger zone showed two MX records, SPF including _spf.mail.hostinger.com, and three DKIM CNAMEs. Public lookup returned a key for hostingermail-a and empty keys for b and c. DMARC was p=none (monitoring). Verify the actual signing selector and authentication results on approved mail. No DNS changes made. Real mailbox authentication, recipient inboxes, sender alignment and continuous worker operation remain unverified.
