# Hostinger transactional email · J-02

Review branch only. Keep live sending off. No paid service or extra host is required.

## Server configuration

Keep mailbox and mailer credentials out of the web app. Use only approved private Hostinger secret storage. The cron process reads a dedicated owner-only runtime file outside the repository and web root. Obtain approval for that location before provisioning any real secret. Preserve unrelated variables. Use the password for the corresponding full mailbox login. The worker pins SMTP login, envelope sender and From to that address and does not use legacy SMTP_USER, SMTP_FROM or SMTP_PASSWORD.

| Address                        | Secret                      | Events                                                                                             |
| ------------------------------ | --------------------------- | -------------------------------------------------------------------------------------------------- |
| demo@staypunch360.com          | SMTP_DEMO_PASSWORD          | Demo, contact and trial records with a protected lead link                                         |
| support@staypunch360.com       | SMTP_SUPPORT_PASSWORD       | New hotel support tickets with a protected ticket link                                             |
| notifications@staypunch360.com | SMTP_NOTIFICATIONS_PASSWORD | Verification, reset, invite, security notices and urgent maintenance                               |
| bookings@staypunch360.com      | SMTP_BOOKINGS_PASSWORD      | Direct confirmations, changes, cancellations, pre-arrival and post-stay                            |
| billing@staypunch360.com       | SMTP_BILLING_PASSWORD       | Subscription invoices, receipts, renewals, manual property payment receipts and successful refunds |

In the web application keep EMAIL_EVENTS_ENABLED=false during review and preserve APP_URL=https://staypunch360.com. The following settings belong to the separate cron environment.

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
```

Include the five password keys above and STAYPUNCH_MAILER_DATABASE_PASSWORD, SUPABASE_PROJECT_REF and SUPABASE_POOLER_HOST. Use the restricted stay_mailer login with the verified Supabase session pooler hostname on port 5432. Use DATABASE_CA_CERT_FILE with an absolute path to a trusted PEM if required. Never provide DATABASE_URL, MIGRATION_DATABASE_URL, EMAIL_DATABASE_URL, legacy SMTP credentials, Node options or NEXT_PUBLIC secrets to cron. Keep credentials out of source control, logs, hPanel command fields and shell history.

## One Hostinger custom cron job

1. Obtain review, merge and deployment approval. Separately approve and apply db/migrations/20270101130000_mail_events.sql and db/email-worker-grants.sql before enabling production. No backfill occurs. Confirm the queue-only grants and access to stay_private.mail_context. Confirm hPanel custom cron, GNU timeout, stat, a working Node 22 executable and access to the deployed repository with production dependencies including tsx. Do not use an alternate checkout or copy the app.
2. In the hosting account shell, set APP_ROOT to the absolute, stable deployed project directory containing package.json, scripts and node_modules. From that directory run the following once. Verify that the Node path works in a clean shell and both links still resolve after deployments.

```sh
umask 077
APP_ROOT="$PWD"
base="$HOME/.config/staypunch360"
mkdir -p "$base"
chmod 700 "$base"
ln -s "$APP_ROOT" "$base/app"
ln -s "$(command -v node)" "$base/node"
```

3. Provision `$HOME/.config/staypunch360/cron.env` through approved private storage, owned by the cron user with mode 600, no symlink. Use Node dotenv quoting for special characters. The wrapper clears inherited settings and forces production mode. Missing permissions or unavailable secure storage block activation. With both flags false run the command below once. It must report disabled without opening database or SMTP connections.
4. In hPanel for staypunch360.com, under Cron Jobs choose Custom. Check for previous dispatcher entries and remove any duplicate schedule before enabling this one. Use every five minutes (`*/5 * * * *`) and this exact command, without the schedule prefix.

```sh
/bin/sh "$HOME/.config/staypunch360/app/scripts/hostinger-mail.sh"
```

5. With sending still off check role permissions and mailbox authentication from the authorized runtime. From the hosting account shell use the following commands. They do not send messages.

```sh
base="$HOME/.config/staypunch360"
cd "$base/app" || exit 1
env -i HOME="$HOME" PATH=/usr/bin:/bin NODE_ENV=production "$base/node" --env-file="$base/cron.env" --import tsx scripts/check-mailer-database.ts
env -i HOME="$HOME" PATH=/usr/bin:/bin NODE_ENV=production "$base/node" --env-file="$base/cron.env" --import tsx scripts/verify-mailboxes.ts
```

6. Obtain separate approval for controlled delivery from all five identities and inspect actual From, envelope sender, hotel Reply-To, links, inbox receipt and SPF, DKIM and DMARC alignment. Reconcile pending legacy messages before activation. After approval enable EMAIL_EVENTS_ENABLED on the web app for new events. Enable EMAIL_CRON_ENABLED and EMAIL_SENDING_ENABLED together only in cron.env. To pause, set EMAIL_CRON_ENABLED=false before the next run. Review queue progress after a quiet period and an app restart. The web process has no mail timer and GitHub Actions has no dispatch workflow.

Each invocation exits on an empty queue, an overlapping session lock, the batch limit or rate limit. It stops taking work after 35 seconds. The wrapper sends TERM at 110 seconds and KILL five seconds later if necessary. Inspect ambiguous outcomes before replaying a timeout. A continuously due failed login halts the batch before spending a retry. Correct the affected mailbox credential and verify it before resuming. No public endpoint is involved.

## Delivery safeguards

Lead and support content remains in the authenticated admin application. Outbox references resolve at dispatch. Hotel guest messages require an active hotel, a property email matching a verified active owner, current booking terms and privacy consent, and a direct reservation without an external OTA reference. Post-stay also requires marketing email consent. Record opt-outs in the guest consent ledger. Pre-arrival is scheduled for 09:00 property time on the previous day when still in the future. Post-stay runs a day after actual checkout. Renewal reminders are scheduled up to seven days ahead. Review INELIGIBLE_MESSAGE failures for missing approvals or invalid context. No raw payment details enter templates.

Event keys deduplicate committed business events. The restricted worker serializes the minute limit, uses row locks, retries temporary failures with backoff up to five attempts and reuses the outbox Message-ID. An SMTP acceptance followed by a process crash before database commit can still cause redelivery. Reconcile ambiguous outcomes before replay. Keep request bodies, tokens, SMTP transcripts and recipient data out of logs.

## Evidence and limits

On January 1, 2027 the Hostinger zone showed two MX records, SPF including _spf.mail.hostinger.com, and three DKIM CNAMEs. Public lookup returned a key for hostingermail-a and empty keys for b and c. DMARC was p=none (monitoring). Verify the actual signing selector and authentication results on approved mail. No DNS changes made. Real mailbox authentication, recipient inboxes, sender alignment and Hostinger cron execution remain unverified.
