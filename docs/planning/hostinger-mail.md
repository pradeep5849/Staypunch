# Hostinger transactional email · J-02

Review branch only. Keep live sending off. No paid service or extra host is required.

## Server configuration

Mailer settings are hPanel environment variables for the staypunch360.com Node.js website. Hostinger writes them to the documented file `/home/u239006360/domains/staypunch360.com/hbuilds/config/.env`. The owner enters real values directly in hPanel (Node.js website, Settings and redeploy, Environment variables). Never paste credentials in chat, GitHub, logs or cron command fields. The cron launcher does not rely on `--env-file`. It reads that file itself, keeps only the allowlisted names below and starts the worker with nothing else, so DATABASE_URL, MIGRATION_DATABASE_URL, EMAIL_DATABASE_URL, session keys and every unlisted variable never reach the email worker. The worker additionally refuses to run if any database URL is present. Use the password for the corresponding full mailbox login. The worker pins SMTP login, envelope sender and From to that address and does not use legacy SMTP_USER, SMTP_FROM or SMTP_PASSWORD.

| Address                        | Secret                      | Events                                                                                             |
| ------------------------------ | --------------------------- | -------------------------------------------------------------------------------------------------- |
| demo@staypunch360.com          | SMTP_DEMO_PASSWORD          | Demo, contact and trial records with a protected lead link                                         |
| support@staypunch360.com       | SMTP_SUPPORT_PASSWORD       | New hotel support tickets with a protected ticket link                                             |
| notifications@staypunch360.com | SMTP_NOTIFICATIONS_PASSWORD | Verification, reset, invite, security notices and urgent maintenance                               |
| bookings@staypunch360.com      | SMTP_BOOKINGS_PASSWORD      | Direct confirmations, changes, cancellations, pre-arrival and post-stay                            |
| billing@staypunch360.com       | SMTP_BILLING_PASSWORD       | Subscription invoices, receipts, renewals, manual property payment receipts and successful refunds |

Because hPanel shares one environment between the website and cron, the website process also holds these mailer values. It does not read them for sending: the web app only queues messages. Keep the file owner-only as Hostinger provisions it.

Variables read by the launcher (all others are ignored):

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
SMTP_DEMO_PASSWORD=<owner enters in hPanel>
SMTP_SUPPORT_PASSWORD=<owner enters in hPanel>
SMTP_NOTIFICATIONS_PASSWORD=<owner enters in hPanel>
SMTP_BOOKINGS_PASSWORD=<owner enters in hPanel>
SMTP_BILLING_PASSWORD=<owner enters in hPanel>
STAYPUNCH_MAILER_DATABASE_PASSWORD=<owner enters in hPanel>
SUPABASE_PROJECT_REF=<project ref>
SUPABASE_POOLER_HOST=<verified aws-*.pooler.supabase.com host>
```

Optional: DATABASE_CA_CERT_FILE (absolute PEM path). The stay_mailer login uses the Supabase session pooler on port 5432. SMTP TLS verification stays mandatory (SMTP_SECURE=true).

The website also needs `EMAIL_EVENTS_ENABLED` (false until activation, then true for new events only). Preserve every existing variable when editing.

## One Hostinger custom cron job

1. Separately approve and apply db/migrations/20270101130000_mail_events.sql and db/email-worker-grants.sql before enabling production (already done for production). No backfill occurs. Redeploy once after changing variables so hbuilds/config/.env is refreshed. Confirm node_modules (including tsx) exists under hbuilds/current/nodejs; if the deployment prunes it, stop and report.
2. Until the hPanel variables are set, leave EMAIL_CRON_ENABLED=false and EMAIL_SENDING_ENABLED=false.
3. In hPanel under Advanced, Cron Jobs, keep exactly one entry (remove any older dispatcher, create none new). Schedule `*/5 * * * *` (UTC). Command (under 255 characters, no percent sign):

```sh
/opt/alt/alt-nodejs22/root/bin/node /home/u239006360/domains/staypunch360.com/hbuilds/current/nodejs/scripts/hostinger-mail.mjs
```

Use the Node version selected for the website (22 assumed). If the layout differs, append the absolute env file path as the last argument.

4. With sending still off, run the disabled path once. It must print `Email sending disabled. No database or SMTP connection opened.` Then check role permissions and mailbox authentication. These do not send messages and can be run as a temporary output-only cron entry or shell, then removed:

```sh
/opt/alt/alt-nodejs22/root/bin/node /home/u239006360/domains/staypunch360.com/hbuilds/current/nodejs/scripts/hostinger-mail.mjs --check-database
/opt/alt/alt-nodejs22/root/bin/node /home/u239006360/domains/staypunch360.com/hbuilds/current/nodejs/scripts/hostinger-mail.mjs --verify-mailboxes
```

5. Obtain approval for controlled delivery from all five identities and inspect actual From, envelope sender, hotel Reply-To, links, inbox receipt and SPF, DKIM and DMARC alignment. Reconcile pending legacy messages before activation. Then set EMAIL_EVENTS_ENABLED=true on the website, and set EMAIL_CRON_ENABLED=true and EMAIL_SENDING_ENABLED=true together, then redeploy. To pause, set EMAIL_CRON_ENABLED=false and redeploy. The web process has no mail timer and GitHub Actions has no dispatch workflow.

Launcher rules: the env file must be a regular file owned by the cron user and not group or world writable. The launcher sends TERM at 110 seconds and KILL five seconds later.

Each invocation exits on an empty queue, an overlapping session lock, the batch limit or rate limit. It stops taking work after 35 seconds. The wrapper sends TERM at 110 seconds and KILL five seconds later if necessary. Inspect ambiguous outcomes before replaying a timeout. A continuously due failed login halts the batch before spending a retry. Correct the affected mailbox credential and verify it before resuming. No public endpoint is involved.

## Delivery safeguards

Lead and support content remains in the authenticated admin application. Outbox references resolve at dispatch. Hotel guest messages require an active hotel, a property email matching a verified active owner, current booking terms and privacy consent, and a direct reservation without an external OTA reference. Post-stay also requires marketing email consent. Record opt-outs in the guest consent ledger. Pre-arrival is scheduled for 09:00 property time on the previous day when still in the future. Post-stay runs a day after actual checkout. Renewal reminders are scheduled up to seven days ahead. Review INELIGIBLE_MESSAGE failures for missing approvals or invalid context. No raw payment details enter templates.

Event keys deduplicate committed business events. The restricted worker serializes the minute limit, uses row locks, retries temporary failures with backoff up to five attempts and reuses the outbox Message-ID. An SMTP acceptance followed by a process crash before database commit can still cause redelivery. Reconcile ambiguous outcomes before replay. Keep request bodies, tokens, SMTP transcripts and recipient data out of logs.

## Evidence and limits

On January 1, 2027 the Hostinger zone showed two MX records, SPF including _spf.mail.hostinger.com, and three DKIM CNAMEs. Public lookup returned a key for hostingermail-a and empty keys for b and c. DMARC was p=none (monitoring). Verify the actual signing selector and authentication results on approved mail. No DNS changes made. Real mailbox authentication, recipient inboxes, sender alignment and Hostinger cron execution remain unverified.
