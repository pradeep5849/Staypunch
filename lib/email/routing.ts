import { z } from "zod";
import { mailboxProvider, mailboxes, type Mailbox } from "./smtp";
import {
  DeliveryError,
  type DeliveryMessage,
  type EmailProvider,
} from "./provider";
import { renderBrandedEmail, type HotelBranding } from "./templates";
import { buildTemplateSpec } from "./catalog";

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

export const topics = {
  // demo@
  enquiry: ["demo", "New sales enquiry", "/admin/leads"],
  enquiry_ack: ["demo", "We received your StayPunch360 enquiry", "/"],
  // support@
  support: ["support", "New hotel support ticket", "/admin/support"],
  support_ack: ["support", "Support request received", "/app/support"],
  support_update: ["support", "Support ticket update", "/app/support"],
  // notifications@ (platform security + internal hotel alerts)
  mfa_enabled: ["notifications", "MFA enabled", "/app/settings"],
  mfa_disabled: ["notifications", "MFA disabled", "/app/settings"],
  new_device_login: ["notifications", "New device sign-in", "/app/settings"],
  maintenance: [
    "notifications",
    "Priority maintenance ticket",
    "/app/maintenance",
  ],
  ota_booking_alert: [
    "notifications",
    "OTA reservation alert",
    "/app/reservations",
  ],
  internal_payment_alert: [
    "notifications",
    "Hotel payment recorded",
    "/app/reservations",
  ],
  daily_digest: [
    "notifications",
    "Daily arrivals & departures",
    "/app/front-desk",
  ],
  // bookings@ (hotel-branded guest emails)
  confirmed: ["bookings", "Reservation confirmed"],
  b2b_confirmation: ["bookings", "Reservation summary"],
  changed: ["bookings", "Reservation updated"],
  cancelled: ["bookings", "Reservation cancelled"],
  pre_arrival: ["bookings", "Your arrival tomorrow"],
  welcome: ["bookings", "Welcome to your stay"],
  post_stay: ["bookings", "Thank you for staying with us"],
  // billing@ (SaaS platform + hotel-branded guest)
  invoice: ["billing", "Subscription invoice", "/app/subscription"],
  subscription_receipt: [
    "billing",
    "Subscription payment received",
    "/app/subscription",
  ],
  renewal: ["billing", "Upcoming subscription renewal", "/app/subscription"],
  trial_expiring: ["billing", "Trial ending soon", "/app/subscription"],
  payment_failed: [
    "billing",
    "Subscription payment failed",
    "/app/subscription",
  ],
  receipt: ["billing", "Payment received"],
  refund: ["billing", "Refund completed"],
  checkout_invoice: ["billing", "Tax invoice"],
} as const;

const clean = z
  .string()
  .trim()
  .min(1)
  .max(150)
  .regex(/^[\p{L}\p{M}\p{N} &’'(),+_#\/-]+$/u);
const address = z.string().email().max(254);

const brandingFields = z.object({
  brandColor: z.string().max(16).optional(),
  logoUrl: z.string().max(500).optional(),
  coverPhotoUrl: z.string().max(500).optional(),
  tagline: z.string().max(160).optional(),
  phone: z.string().max(40).optional(),
  address: z.string().max(300).optional(),
  mapsUrl: z.string().max(500).optional(),
  websiteUrl: z.string().max(500).optional(),
  socialLinks: z
    .array(z.object({ label: z.string().max(40), url: z.string().max(500) }))
    .max(6)
    .optional(),
  checkInTime: z.string().max(32).optional(),
  checkOutTime: z.string().max(32).optional(),
  cancellationPolicy: z.string().max(500).optional(),
  gstin: z.string().max(32).optional(),
  signature: z.string().max(400).optional(),
});

function formatMinorAmount(amount: string, currency: string): string {
  const digits =
    new Intl.NumberFormat("en", {
      style: "currency",
      currency,
    }).resolvedOptions().maximumFractionDigits ?? 2;
  const padded = amount.padStart(digits + 1, "0");
  return (
    currency +
    " " +
    (digits ? padded.slice(0, -digits) + "." + padded.slice(-digits) : padded)
  );
}

const INTERNAL_FIXED_RECIPIENT = new Set(["enquiry", "support"]);

export function eventMessage(
  id: string,
  topic: string,
  data: unknown,
  origin: string,
): DeliveryMessage {
  if (!Object.hasOwn(topics, topic)) throw new Error("Unknown event");
  const entry = topics[topic as keyof typeof topics];
  const mailbox = entry[0];
  const title = entry[1];
  const path = entry.length === 3 ? entry[2] : undefined;

  const x = brandingFields
    .extend({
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
      roomCategory: z.string().max(120).optional(),
      occupancy: z.string().max(100).optional(),
      paymentStatus: z.string().max(100).optional(),
      paymentMethod: z.string().max(80).optional(),
      taxBreakdown: z.string().max(160).optional(),
      otaChannel: z.string().max(80).optional(),
      paymentCollect: z.string().max(40).optional(),
      ticketStatus: z.string().max(40).optional(),
      eventAction: z.string().max(80).optional(),
      recipientRole: z.string().max(40).optional(),
      arrivalsCount: z.string().max(12).optional(),
      departuresCount: z.string().max(12).optional(),
    })
    .parse(data);

  const internalFixed = INTERNAL_FIXED_RECIPIENT.has(topic);
  const to = internalFixed
    ? mailbox + "@staypunch360.com"
    : address.parse(x.recipient);
  const brand =
    internalFixed || topic === "enquiry_ack"
      ? "StayPunch360"
      : clean.parse(x.hotel?.replaceAll(".", " "));

  const isGuestEmail = !path;
  if (isGuestEmail) {
    address.parse(x.reply);
    if (!x.arrival || !x.departure) throw new Error("Stay dates required");
  }

  const amountFormatted =
    x.amount && x.currency
      ? formatMinorAmount(x.amount, x.currency)
      : undefined;

  let actionUrl: string | undefined;
  if (path) {
    const url = new URL(path, origin);
    if (internalFixed) url.searchParams.set("q", x.reference);
    actionUrl = url.href;
  }

  const hotelBranding: HotelBranding | undefined = isGuestEmail
    ? {
        name: brand,
        email: x.reply!,
        brandColor: x.brandColor,
        logoUrl: x.logoUrl,
        coverPhotoUrl: x.coverPhotoUrl,
        tagline: x.tagline,
        phone: x.phone,
        address: x.address,
        mapsUrl: x.mapsUrl,
        websiteUrl: x.websiteUrl,
        socialLinks: x.socialLinks,
        checkInTime: x.checkInTime,
        checkOutTime: x.checkOutTime,
        cancellationPolicy: x.cancellationPolicy,
        gstin: x.gstin,
        signature: x.signature,
      }
    : undefined;

  const spec = buildTemplateSpec(topic, {
    brand,
    reference: x.reference,
    hotel: hotelBranding,
    roomCategory: x.roomCategory,
    occupancy: x.occupancy,
    arrival: x.arrival,
    departure: x.departure,
    date: x.date,
    amountFormatted,
    paymentMethod: x.paymentMethod,
    paymentStatus: x.paymentStatus,
    taxBreakdown: x.taxBreakdown,
    otaChannel: x.otaChannel,
    paymentCollect: x.paymentCollect,
    ticketStatus: x.ticketStatus,
    eventAction: x.eventAction,
    recipientRole: x.recipientRole,
    arrivalsCount: x.arrivalsCount,
    departuresCount: x.departuresCount,
    actionUrl,
  });

  const rendered = renderBrandedEmail(spec);

  return {
    id,
    mailbox,
    to,
    subject: title + " · " + brand,
    text: rendered.text,
    html: rendered.html,
    ...(isGuestEmail ? { brand, replyTo: x.reply } : {}),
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
  const copy: Record<
    string,
    {
      eyebrow: string;
      title: string;
      intro: string;
      ctaLabel: string;
      expiry: string;
      policy: string;
      tone?: "default" | "warning" | "success" | "danger";
    }
  > = {
    verification: {
      eyebrow: "Account Verification",
      title: "Confirm your email address",
      intro:
        "Please verify your email address to activate your StayPunch360 workspace. This link is single-use and valid for 24 hours.",
      ctaLabel: "Verify Email Address",
      expiry: "24 hours",
      policy:
        "If you did not create a StayPunch360 account, you can safely ignore this email.",
    },
    password_reset: {
      eyebrow: "Password Reset",
      title: "Reset your StayPunch360 password",
      intro:
        "We received a request to reset your StayPunch360 password. This single-use link expires in 30 minutes.",
      ctaLabel: "Reset Password",
      expiry: "30 minutes",
      policy:
        "If you did not request a password reset, ignore this email. Your current password remains unchanged.",
      tone: "warning",
    },
    staff_invitation: {
      eyebrow: "Team Invitation",
      title: "You are invited to StayPunch360",
      intro:
        "You have been invited to join a property workspace on StayPunch360. Accept the invitation below to set your password and activate access.",
      ctaLabel: "Accept Invitation",
      expiry: "72 hours",
      policy: "Do not forward or share your invitation link with anyone else.",
    },
  };

  let cta: { label: string; url: string } | undefined;
  let rendered: { html: string; text: string };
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
    const c = copy[mail.kind];
    cta = { label: c.ctaLabel, url: mail.body };
    rendered = renderBrandedEmail({
      kind: "platform",
      preheader: `${c.title} · expires in ${c.expiry}`,
      eyebrow: c.eyebrow,
      title: c.title,
      intro: c.intro,
      rows: [
        ["Account", mail.recipient],
        ["Link Expires In", c.expiry],
      ],
      policyBox: c.policy,
      cta,
      tone: c.tone,
    });
  } else {
    rendered = renderBrandedEmail({
      kind: "platform",
      preheader: mail.subject,
      eyebrow: "Account Security",
      title: mail.subject,
      intro: mail.body,
      rows: [["Account", mail.recipient]],
      policyBox:
        "If this activity was not authorised by you, reset your password immediately and contact support@staypunch360.com.",
      cta: {
        label: "Sign In to Review Security",
        url: new URL("/login", origin).href,
      },
      tone: "warning",
    });
  }

  return {
    id: mail.id,
    to: mail.recipient,
    text: rendered.text,
    html: rendered.html,
    subject: mail.subject,
    mailbox: "notifications",
  };
}
