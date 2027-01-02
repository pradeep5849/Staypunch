# Email provider and account boundaries

The application records queue intent separately from SMTP acceptance and inbox delivery. See the [Hostinger guide](planning/hostinger-mail.md).

Verification requests require the signed-in owner and issue a 24-hour token. Confirm delivery before requesting another link. Never include the token in diagnostics or manually mark a user verified. Retain the existing reset and invitation expiry rules, MFA, consent checks, verified hotel Reply-To, event deduplication and retry safeguards.

Existing accounts remain unverified until proof is supplied; there is no blanket verification backfill. Unverified users can sign in and configure their property/rooms. Staff invitations and any future operational module access require a verified address. Operator admin provisioning remains separate. GET verification links do not consume tokens, so email link scanners cannot confirm them accidentally.
