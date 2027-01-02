import { z } from "zod";
import { mailboxProvider, mailboxes, type Mailbox } from "./smtp";
import {
  DeliveryError,
  type DeliveryMessage,
  type EmailProvider,
} from "./provider";

import { renderBrandedEmail, type EmailDetailRow } from "./templates";

export { mailboxProvider, mailboxes, type Mailbox };
export function routedProvider(
  env: Record<string, string | undefined> = process.env,
  ca?: string,
): EmailProvider {
  const providers = new Map(
    mailboxes.map((box) => [box, mailboxProvider(box, env, ca)]),
  );
  const verified = new Set<Mailbox>();
  return {
    async prepare({ mailbox }) {
      if (!mailbox) throw new DeliveryError("INVALID_MESSAGE", true);
      if (verified.has(mailbox)) return;
      const provider = providers.get(mailbox);
      if (!provider) throw new DeliveryError("INVALID_MESSAGE", true);
      await provider.verify?.();
      verified.add(mailbox);
    },
    async verify() {
      for (const provider of providers.values()) await provider.verify?.();
    },
    async send(message) {
      const provider = message.mailbox && providers.get(message.mailbox);
      if (!provider) throw new DeliveryError("INVALID_MESSAGE", true);
      return provider.send(message);
    },
    close() {
      for (const provider of providers.values()) provider.close?.();
    },
  };
}

const topics = {
  enquiry: ["demo", "New sales enquiry", "/admin/leads"],
  support: ["support", "New hotel support ticket", "/admin/support"],
  maintenance: [
    "notifications",
    "Priority maintenance ticket",
    "/app/maintenance",
  ],
  invoice: ["billing", "Subscription invoice", "/app/subscription"],
  subscription_receipt: [
    "billing",
    "Subscription payment received",
    "/app/subscription",
  ],
  renewal: ["billing", "Upcoming subscription renewal", "/app/subscription"],
  confirmed: ["bookings", "Reservation confirmed"],
  changed: ["bookings", "Reservation updated"],
  cancelled: ["bookings", "Reservation cancelled"],
  pre_arrival: ["bookings", "Your arrival tomorrow"],
  welcome: ["bookings", "Welcome to your stay"],
  checkout_invoice: ["billing", "Tax invoice"],
  post_stay: ["bookings", "Thank you for staying with us"],
  receipt: ["billing", "Payment received"],
  refund: ["billing", "Refund completed"],
} as const;
const clean = z
  .string()
  .trim()
  .min(1)
  .max(150)
  .regex(/^[\p{L}\p{M}\p{N} &’'(),+_#\/-]+$/u);
const address = z.string().email().max(254);
export function eventMessage(
  id: string,
  topic: string,
  data: unknown,
  origin: string,
): DeliveryMessage {
  if (!Object.hasOwn(topics, topic)) throw new Error("Unknown event");
  const [mailbox, title, path] = topics[topic as keyof typeof topics];
  const x = z
    .object({
      reference: clean,
      hotel: z.string().max(160).optional(),
      recipient: address.optional(),
      reply: address.optional(),
      arrival: z.iso.date().optional(),
      departure: z.iso.date().optional(),
      date: z.iso.date().optional(),
      currency: z
        .string()
        .regex(/^[A-Z]{3}$/)
        .optional(),
      amount: z
        .string()
        .regex(/^\d{1,19}$/)
        .optional(),
    })
    .parse(data);
  const internal = mailbox === "demo" || mailbox === "support";
  const to = internal
    ? mailbox + "@staypunch360.com"
    : address.parse(x.recipient);
  const brand = internal
    ? "StayPunch360"
    : clean.parse(x.hotel?.replaceAll(".", " "));
  const lines = [brand, title, "Reference: " + x.reference];
  const rows: EmailDetailRow[] = [["Reference", x.reference]];
  if (!path) {
    address.parse(x.reply);
    if (!x.arrival || !x.departure) throw new Error("Stay dates required");
    lines.push("Arrival: " + x.arrival, "Departure: " + x.departure);
    rows.push(["Arrival", x.arrival], ["Departure", x.departure]);
    if (topic === "post_stay")
      lines.push(
        "Reply to the hotel to share feedback or opt out of follow-ups.",
      );
  }
  if (x.date) {
    const label = (topic === "renewal" ? "Renewal" : "Invoice due") + " date";
    lines.push(label + ": " + x.date);
    rows.push([label, x.date]);
  }
  if (x.amount && x.currency) {
    const digits =
      new Intl.NumberFormat("en", {
        style: "currency",
        currency: x.currency,
      }).resolvedOptions().maximumFractionDigits ?? 2;
    const amount = x.amount.padStart(digits + 1, "0");
    const formatted =
      x.currency +
      " " +
      (digits
        ? amount.slice(0, -digits) + "." + amount.slice(-digits)
        : amount);
    lines.push("Amount: " + formatted);
    rows.push(["Amount", formatted]);
  }
  let cta: { label: string; url: string } | undefined;
  if (path) {
    const url = new URL(path, origin);
    if (internal) url.searchParams.set("q", x.reference);
    lines.push("Sign in to review details: " + url.href);
    cta = { label: "Sign In to Review Details", url: url.href };
  }
  const rendered = renderBrandedEmail({
    kind: path ? (internal ? "platform" : "internal_alert") : "hotel_guest",
    eyebrow: title,
    title: !path ? title : `${title} · ${brand}`,
    intro: !path
      ? `Thank you for choosing ${brand}. Your reservation summary is below.`
      : "Sign in to your StayPunch360 workspace to review full details securely.",
    rows,
    policyBox:
      topic === "post_stay"
        ? "Reply to the hotel to share feedback or opt out of follow-ups."
        : undefined,
    cta,
    includeUnsubscribeNote: topic === "post_stay",
    ...(!path ? { hotel: { name: brand, email: x.reply! } } : {}),
  });
  return {
    id,
    mailbox,
    to,
    subject: title + " · " + brand,
    text: lines.join("\n"),
    html: rendered.html,
    ...(!path ? { brand, replyTo: x.reply } : {}),
  };
}

export function accountMessage(
  mail: {
    id: string;
    kind: string;
    recipient: string;
    subject: string;
    body: string;
  },
  origin: string,
): DeliveryMessage {
  const paths: Record<string, string> = {
    password_reset: "/reset-password",
    verification: "/verify-email",
    staff_invitation: "/invite",
  };
  let cta: { label: string; url: string } | undefined;
  if (mail.kind !== "account_notification") {
    const link = new URL(mail.body);
    if (
      !Object.hasOwn(paths, mail.kind) ||
      !/^([a-f0-9]{64})$/.test(link.searchParams.get("token") ?? "") ||
      mail.body !==
        new URL(
          paths[mail.kind] + "?token=" + link.searchParams.get("token"),
          origin,
        ).href
    )
      throw new Error("Invalid account URL");
    const labels: Record<string, string> = {
      verification: "Verify Email Address",
      password_reset: "Reset Password",
      staff_invitation: "Accept Invitation",
    };
    cta = { label: labels[mail.kind], url: mail.body };
  }
  const rendered = renderBrandedEmail({
    kind: "platform",
    eyebrow: "Account Security",
    title: mail.subject,
    intro:
      mail.kind === "account_notification"
        ? mail.body
        : "Use the button below to complete this single-use action. If you did not request this, you can safely ignore this email.",
    rows: [],
    cta,
  });
  return {
    id: mail.id,
    to: mail.recipient,
    text: mail.body,
    html: rendered.html,
    subject: mail.subject,
    mailbox: "notifications",
  };
}
