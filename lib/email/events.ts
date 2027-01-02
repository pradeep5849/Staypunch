import type { PoolClient } from "pg";

/**
 * Queues a deduplicated routed_event row in public.email_outbox for security,
 * invoice, or digest emails. Always uses ON CONFLICT(event_key) DO NOTHING so
 * retries or repeated triggers never produce duplicate emails.
 */
export async function queueRoutedEvent(
  db: PoolClient,
  input: {
    topic:
      | "mfa_enabled"
      | "mfa_disabled"
      | "new_device_login"
      | "checkout_invoice"
      | "daily_digest";
    eventKey: string;
    sourceId: string;
    propertyId?: string;
    extra?: Record<string, string>;
    nextAttemptAt?: Date;
  },
): Promise<boolean> {
  const payload = {
    source: input.sourceId,
    ...(input.propertyId ? { property: input.propertyId } : {}),
    generation: input.eventKey,
    ...(input.extra ?? {}),
  };
  const res = await db.query(
    `INSERT INTO public.email_outbox(recipient,subject,body,kind,event_key,event_data,next_attempt_at)
     VALUES('pending@example.invalid',$1,'','routed_event',$2,$3,$4)
     ON CONFLICT(event_key) DO NOTHING`,
    [
      input.topic,
      input.eventKey,
      JSON.stringify(payload),
      (input.nextAttemptAt ?? new Date()).toISOString(),
    ],
  );
  return (res.rowCount ?? 0) > 0;
}

export function buildMfaEventKey(
  kind: "mfa_enabled" | "mfa_disabled",
  userId: string,
  factorId: string,
) {
  return `${kind}:${userId}:${factorId}`;
}

export function buildNewDeviceEventKey(userId: string, sessionId: string) {
  return `new_device_login:${userId}:${sessionId}`;
}

export function buildCheckoutInvoiceEventKey(invoiceId: string) {
  return `checkout_invoice:${invoiceId}`;
}

export function buildDailyDigestEventKey(
  propertyId: string,
  businessDateIso: string,
) {
  return `daily_digest:${propertyId}:${businessDateIso}`;
}
