import { mailboxes, routedProvider } from "../lib/email/routing";
import { smtpFailure } from "../lib/email/smtp";
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  renderEmail,
  accountLink,
  type MessageInput,
} from "../lib/email/messages";
import { TestEmailProvider } from "../lib/email/provider";
const recipient = "mail@example.test";
const message = {
  id: randomUUID(),
  to: recipient,
  subject: "Test message",
  text: "Disposable test content",
};
test("all six email responsibilities have templates without enabling booking operations", () => {
  const kinds = [
    "verification",
    "password_reset",
    "staff_invitation",
    "account_notification",
    "booking_confirmation",
    "reservation_cancellation",
  ] as const;
  for (const kind of kinds) {
    const input = (
      ["verification", "password_reset", "staff_invitation"].includes(kind)
        ? {
            kind,
            recipient,
            link: "https://app.example.test/verify-email?token=example",
          }
        : kind === "account_notification"
          ? { kind, recipient, event: "sessions_revoked" }
          : {
              kind,
              recipient,
              reference: "TEST-ONLY",
              propertyName: "Test property",
            }
    ) as MessageInput;
    const rendered = renderEmail(input);
    assert.equal(rendered.kind, kind);
    assert.ok(rendered.subject);
    assert.ok(rendered.text);
  }
  assert.throws(() =>
    accountLink("/verify-email", "token", {
      APP_URL: "http://remote.example.test",
    }),
  );
  assert.equal(
    new URL(
      accountLink("/verify-email", "token", {
        APP_URL: "http://localhost:3100",
      }),
    ).hostname,
    "localhost",
  );
});
test("unconfigured provider fails closed and test provider reports simulated acceptance only", async () => {
  assert.throws(() => routedProvider({}), /Invalid secure SMTP configuration/);
  const provider = new TestEmailProvider();
  assert.equal((await provider.send(message)).outcome, "simulated");
  await provider.send(message);
  assert.equal(provider.messages.size, 1);
});
test("legacy webhook and shared password cannot fill any missing mailbox", () => {
  const env = {
    SMTP_HOST: "smtp.hostinger.com",
    SMTP_PORT: "465",
    SMTP_SECURE: "true",
    SMTP_PASSWORD: "synthetic",
    EMAIL_DELIVERY_WEBHOOK: "https://example.test",
    EMAIL_DELIVERY_TOKEN: "synthetic",
    ...Object.fromEntries(
      mailboxes.map((box) => [
        "SMTP_" + box.toUpperCase() + "_PASSWORD",
        "synthetic",
      ]),
    ),
  };
  for (const box of mailboxes)
    assert.throws(
      () =>
        routedProvider({
          ...env,
          ["SMTP_" + box.toUpperCase() + "_PASSWORD"]: undefined,
        }),
      /Invalid secure SMTP/,
    );
});
test("SMTP classifications omit raw transport details", () => {
  for (const [responseCode, permanent] of [
    [450, false],
    [550, true],
  ] as const) {
    const err = smtpFailure({ responseCode, message: "sensitive-marker" });
    assert.equal(err.permanent, permanent);
    assert.ok(!String(err).includes("sensitive-marker"));
  }
});
