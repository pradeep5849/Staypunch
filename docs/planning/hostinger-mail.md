# Hostinger transactional email · J-02

The web app queues events with `EMAIL_EVENTS_ENABLED`. Only the single five-minute Hostinger cron job dispatches, using the single active launcher `scripts/hostinger-mail.mjs` (which replaced the retired `scripts/hostinger-mail.sh` in PR #82). Never schedule a second dispatcher or cron job in parallel.

Mailer settings are configured in Hostinger hPanel for the `staypunch360.com` Node.js website and written to `/home/u239006360/domains/staypunch360.com/hbuilds/config/.env`. The launcher reads that file itself, passes only the 18 allowlisted mailer variables to the worker, and drops `DATABASE_URL`, `MIGRATION_DATABASE_URL`, `EMAIL_DATABASE_URL`, session keys and every other unrelated variable. Never copy privileged database URLs, sessions or SMTP passwords into workflow logs or cron command fields.

| Address                        | Secret                      | Events                                                                                             |
| ------------------------------ | --------------------------- | -------------------------------------------------------------------------------------------------- |
| demo@staypunch360.com          | SMTP_DEMO_PASSWORD          | Demo, contact and trial records with a protected lead link                                         |
| support@staypunch360.com       | SMTP_SUPPORT_PASSWORD       | New hotel support tickets with a protected ticket link                                             |
| notifications@staypunch360.com | SMTP_NOTIFICATIONS_PASSWORD | Verification, reset, invite, security notices and urgent maintenance                               |
| bookings@staypunch360.com      | SMTP_BOOKINGS_PASSWORD      | Direct confirmations, changes, cancellations, pre-arrival and post-stay                            |
| billing@staypunch360.com       | SMTP_BILLING_PASSWORD       | Subscription invoices, receipts, renewals, manual property payment receipts and successful refunds |

## Worker configuration

Use the five existing passwords above with the corresponding full email identity pinned for authentication, From and envelope sender. The launcher allowlists only these variables (all others are ignored):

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

Optional: `DATABASE_CA_CERT_FILE` (absolute path to the verified private CA file). Direct login uses `stay_mailer`. Session pooling uses `stay_mailer.<project_ref>` on port `5432`. Keep verified TLS (`SMTP_SECURE=true`). The web app uses its own CA and `stay_app` login.

The website also uses `EMAIL_EVENTS_ENABLED` (`false` until activation, then `true` for new events only). Preserve every existing environment variable when editing.

## Single Hostinger cron job

Keep exactly one entry under **hPanel → Advanced → Cron Jobs** (`*/5 * * * *`, UTC; remove any older dispatcher before updating):

```sh
/opt/alt/alt-nodejs22/root/bin/node /home/u239006360/domains/staypunch360.com/hbuilds/current/nodejs/scripts/hostinger-mail.mjs
```

The env file must be a regular file owned by the cron user and not group or world writable. The launcher sends `SIGTERM` at 110 seconds and `SIGKILL` five seconds later.

## Verification, rotation and retirement

With sending off, verify database access and SMTP authentication (read-only, no messages sent):

```sh
/opt/alt/alt-nodejs22/root/bin/node /home/u239006360/domains/staypunch360.com/hbuilds/current/nodejs/scripts/hostinger-mail.mjs --check-database
/opt/alt/alt-nodejs22/root/bin/node /home/u239006360/domains/staypunch360.com/hbuilds/current/nodejs/scripts/hostinger-mail.mjs --verify-mailboxes
```

The manual GitHub SMTP check runs isolated five-account TLS tests without production secrets. Production SMTP testing stays on Hostinger. The manual mailer database workflow remains read-only. Do not rerun provisioning or migrations.

To rotate **only** `stay_mailer` safely (never touching `stay_app`), use `.github/workflows/manual-mailer-password-rotate.yml` after coordinating with any Codex recovery procedure. It shares the `staypunch360-production-database` concurrency group (`cancel-in-progress: false`) so password rotations and database operations cannot overlap.

After merge and retirement of any older workflow refs, review `STAYPUNCH_SMTP_PASSWORD` and `STAYPUNCH_SMTP_TEST_RECIPIENT` in GitHub. No active workflow uses them. Secret inventory access returned 403; confirm external consumers before removal. Legacy `SMTP_USER`, `SMTP_FROM`, `SMTP_PASSWORD`, `SMTP_TEST_CONFIRMATION`, `EMAIL_TEST_RECIPIENT`, `EMAIL_DELIVERY_WEBHOOK` and `EMAIL_DELIVERY_TOKEN` were absent from both active Hostinger environments. Keep the five mailbox credentials, restricted database secret, CA and shared SMTP settings.

## Delivery safeguards

Lead and support content remains in the authenticated admin application. Outbox references resolve at dispatch. Hotel guest messages require an active hotel, a property email matching a verified active owner, current booking terms and privacy consent, and a direct reservation without an external OTA reference. Post-stay also requires marketing email consent. Record opt-outs in the guest consent ledger. Pre-arrival is scheduled for 09:00 property time on the previous day when still in the future. Post-stay runs a day after actual checkout. Renewal reminders are scheduled up to seven days ahead. Review `INELIGIBLE_MESSAGE` failures for missing approvals or invalid context. No raw payment details enter templates.

Event keys deduplicate committed business events. The restricted worker serializes the minute limit, uses row locks, retries temporary failures with backoff up to five attempts and reuses the outbox `Message-ID`. An SMTP acceptance followed by a process crash before database commit can still cause redelivery. Reconcile ambiguous outcomes before replay. Keep request bodies, tokens, SMTP transcripts and recipient data out of logs.

## Evidence and limits

On January 1, 2027 the Hostinger zone showed two MX records, SPF including `_spf.mail.hostinger.com`, and three DKIM CNAMEs. Public lookup returned a key for `hostingermail-a` and empty keys for `b` and `c`. DMARC was `p=none` (monitoring). Verify the actual signing selector and authentication results on approved mail. No DNS changes made. See `testing-register.md` for current delivery evidence. External alignment and queued delivery still need confirmation.
