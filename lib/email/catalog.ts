// Complete D-016 / J-02 email template catalog across all five Hostinger mailboxes.
// Every template has distinct, purpose-specific copy, eyebrow, heading, policy box,
// CTA button(s), preheader, and rich plain-text fallback.

import type {
  EmailDetailRow,
  HotelBranding,
  RenderBrandedEmailInput,
} from "./templates";

export type TemplateCopy = Omit<
  RenderBrandedEmailInput,
  "rows" | "hotel" | "cta" | "secondaryCta"
> & {
  ctaLabel?: string;
  secondaryCtaLabel?: string;
};

export type CatalogContext = {
  brand: string;
  reference: string;
  hotel?: HotelBranding;
  roomCategory?: string;
  occupancy?: string;
  arrival?: string;
  departure?: string;
  date?: string;
  amountFormatted?: string;
  paymentMethod?: string;
  paymentStatus?: string;
  taxBreakdown?: string;
  otaChannel?: string;
  paymentCollect?: string;
  ticketStatus?: string;
  eventAction?: string;
  recipientRole?: string;
  arrivalsCount?: string;
  departuresCount?: string;
  actionUrl?: string;
  secondaryUrl?: string;
};

export function buildTemplateSpec(
  topic: string,
  ctx: CatalogContext,
): RenderBrandedEmailInput {
  const hotel = ctx.hotel;
  const rows: EmailDetailRow[] = [];
  if (ctx.reference) rows.push(["Reference", ctx.reference]);

  const stayRows = () => {
    if (ctx.roomCategory) rows.push(["Room Category", ctx.roomCategory]);
    if (ctx.occupancy) rows.push(["Occupancy", ctx.occupancy]);
    if (ctx.arrival)
      rows.push([
        "Check-in",
        `${ctx.arrival}${hotel?.checkInTime ? ` · from ${hotel.checkInTime}` : ""}`,
      ]);
    if (ctx.departure)
      rows.push([
        "Check-out",
        `${ctx.departure}${hotel?.checkOutTime ? ` · by ${hotel.checkOutTime}` : ""}`,
      ]);
  };

  switch (topic) {
    // ── DEMO@ (2) ───────────────────────────────────────────────────────
    case "enquiry":
      return {
        kind: "platform",
        eyebrow: "Internal Lead Alert",
        preheader: `New enquiry ${ctx.reference} received`,
        title: "New demo or sales enquiry",
        intro:
          "A prospective property submitted an enquiry. Personal contact details remain inside the authenticated admin workspace.",
        rows,
        policyBox:
          "Respond promptly from the Leads inbox to qualify the enquiry.",
        cta: ctx.actionUrl
          ? { label: "Review Lead in Admin", url: ctx.actionUrl }
          : undefined,
      };
    case "enquiry_ack":
      return {
        kind: "platform",
        eyebrow: "Enquiry Received",
        preheader: `We received your StayPunch360 enquiry (${ctx.reference})`,
        title: "Thank you for contacting StayPunch360",
        intro:
          "We have received your request and assigned it to our hospitality onboarding team. We will follow up with you shortly.",
        rows,
        policyBox:
          "For urgent questions, reply directly to demo@staypunch360.com quoting your reference number.",
        cta: ctx.actionUrl
          ? { label: "Explore StayPunch360", url: ctx.actionUrl }
          : undefined,
        tone: "success",
      };

    // ── SUPPORT@ (3) ────────────────────────────────────────────────────
    case "support":
      return {
        kind: "platform",
        eyebrow: "Support Queue",
        preheader: `New hotel support ticket ${ctx.reference}`,
        title: "New hotel support ticket opened",
        intro:
          "A property team member opened a new support ticket. Full ticket details remain inside the authenticated support portal.",
        rows,
        policyBox: "Review priority and SLA inside the Support dashboard.",
        cta: ctx.actionUrl
          ? { label: "Open Ticket in Admin", url: ctx.actionUrl }
          : undefined,
      };
    case "support_ack":
      return {
        kind: "platform",
        eyebrow: "Support Confirmation",
        preheader: `Support ticket ${ctx.reference} received`,
        title: "We have received your support request",
        intro: `Thank you for reaching out from ${ctx.brand}. Our support team has logged your request and will reply inside your portal.`,
        rows: [...rows, ["Property", ctx.brand], ["Status", "Open"]],
        policyBox:
          "Never share passwords or sensitive guest card details inside support tickets.",
        cta: ctx.actionUrl
          ? { label: "View Ticket Status", url: ctx.actionUrl }
          : undefined,
      };
    case "support_update":
      if (ctx.ticketStatus) rows.push(["Status", ctx.ticketStatus]);
      return {
        kind: "platform",
        eyebrow: "Support Update",
        preheader: `Update on support ticket ${ctx.reference}`,
        title: "Your support ticket has been updated",
        intro: `There is a new update on your support ticket for ${ctx.brand}. Sign in to read the full response.`,
        rows: [...rows, ["Property", ctx.brand]],
        policyBox:
          "Reply directly through your Support workspace to keep ticket history together.",
        cta: ctx.actionUrl
          ? { label: "Read Update in Portal", url: ctx.actionUrl }
          : undefined,
      };

    // ── NOTIFICATIONS@ · Platform Security & Internal Hotel Alerts ──────
    case "mfa_enabled":
      return {
        kind: "platform",
        eyebrow: "Security Confirmation",
        preheader: "Two-factor authentication enabled on your account",
        title: "Two-factor authentication (MFA) is now enabled",
        intro:
          "Authenticator-based verification has been activated on your StayPunch360 account, adding an extra layer of sign-in protection.",
        rows,
        policyBox:
          "Store your recovery codes safely offline. If you did not enable MFA, contact support@staypunch360.com immediately.",
        cta: ctx.actionUrl
          ? { label: "Review Security Settings", url: ctx.actionUrl }
          : undefined,
        tone: "success",
      };
    case "mfa_disabled":
      return {
        kind: "platform",
        eyebrow: "Security Warning",
        preheader: "Two-factor authentication was disabled",
        title: "Two-factor authentication (MFA) was disabled",
        intro:
          "MFA protection was turned off on your StayPunch360 account. We recommend keeping MFA enabled for all owner and staff accounts.",
        rows,
        policyBox:
          "If you did not make this change, reset your password immediately and contact support@staypunch360.com.",
        cta: ctx.actionUrl
          ? { label: "Re-enable MFA", url: ctx.actionUrl }
          : undefined,
        tone: "danger",
      };
    case "new_device_login":
      return {
        kind: "platform",
        eyebrow: "Sign-In Alert",
        preheader: "New sign-in detected on your StayPunch360 account",
        title: "New device sign-in detected",
        intro:
          "A new session was created for your StayPunch360 account. If this was you, no action is needed.",
        rows: ctx.date ? [...rows, ["Date", ctx.date]] : rows,
        policyBox:
          "If you do not recognise this sign-in, revoke your active sessions and change your password right away.",
        cta: ctx.actionUrl
          ? { label: "Review Active Sessions", url: ctx.actionUrl }
          : undefined,
        tone: "warning",
      };
    case "maintenance":
      return {
        kind: "internal_alert",
        eyebrow: "Priority Operations Alert",
        preheader: `Priority maintenance ticket ${ctx.reference}`,
        title: `Priority maintenance ticket · ${ctx.brand}`,
        intro:
          "A high or critical priority maintenance ticket requires attention from the property team.",
        rows: [...rows, ["Property", ctx.brand]],
        policyBox:
          "Update the ticket status once assigned so housekeeping and front desk stay aligned.",
        cta: ctx.actionUrl
          ? { label: "Open Maintenance Ticket", url: ctx.actionUrl }
          : undefined,
        tone: "warning",
      };
    case "ota_booking_alert": {
      rows.push(["Channel", ctx.otaChannel ?? "OTA"]);
      rows.push(["Action", ctx.eventAction ?? "New reservation"]);
      rows.push(["Guest Emails", "Managed by OTA (direct email suppressed)"]);
      stayRows();
      if (ctx.paymentCollect)
        rows.push(["Payment Collect", ctx.paymentCollect]);
      return {
        kind: "internal_alert",
        eyebrow: "Internal Reservation Alert",
        preheader: `[OTA] ${ctx.eventAction ?? "Booking"} · ${ctx.reference}`,
        title: `${ctx.eventAction ?? "New OTA reservation"} · ${ctx.otaChannel ?? "OTA"}`,
        intro: `An OTA reservation update has been recorded for ${ctx.brand}. Room inventory has been updated automatically.`,
        rows,
        policyBox:
          "Guest communication stays with the OTA by default to prevent duplicate messages. Check-in, checkout and housekeeping remain active in PMS.",
        cta: ctx.actionUrl
          ? { label: "Open Reservation in PMS", url: ctx.actionUrl }
          : undefined,
        tone: "warning",
      };
    }
    case "internal_payment_alert":
      if (ctx.amountFormatted)
        rows.push(["Amount Received", ctx.amountFormatted]);
      if (ctx.paymentMethod) rows.push(["Method", ctx.paymentMethod]);
      return {
        kind: "internal_alert",
        eyebrow: "Internal Finance Alert",
        preheader: `Payment recorded for ${ctx.reference}`,
        title: `Hotel payment recorded · ${ctx.brand}`,
        intro:
          "A verified hotel-collected payment has been recorded against a property reservation folio.",
        rows,
        policyBox:
          "StayPunch360 does not hold or settle guest funds. Verify bank/UPI settlement in your property account.",
        cta: ctx.actionUrl
          ? { label: "Open Folio in PMS", url: ctx.actionUrl }
          : undefined,
        tone: "success",
      };
    case "daily_digest":
      if (ctx.date) rows.push(["Business Date", ctx.date]);
      rows.push(["Arrivals", ctx.arrivalsCount ?? "0"]);
      rows.push(["Departures", ctx.departuresCount ?? "0"]);
      return {
        kind: "internal_alert",
        eyebrow: "Daily Operations Digest",
        preheader: `Today's arrivals & departures · ${ctx.brand}`,
        title: `Daily overview · ${ctx.brand}`,
        intro:
          "Here is your snapshot of upcoming arrivals and departures for the business date.",
        rows,
        policyBox:
          "Sign in to PMS to verify room allocations, housekeeping readiness, and special guest requests.",
        cta: ctx.actionUrl
          ? { label: "Open Front Desk", url: ctx.actionUrl }
          : undefined,
      };

    // ── BOOKINGS@ · Hotel-Branded Guest Emails (ZERO SaaS ads) ───────────
    case "confirmed":
      stayRows();
      if (ctx.amountFormatted)
        rows.push(["Booking Value", ctx.amountFormatted]);
      if (ctx.paymentStatus) rows.push(["Payment Status", ctx.paymentStatus]);
      return {
        kind: "hotel_guest",
        eyebrow: "Reservation Confirmed",
        preheader: `Your stay at ${ctx.brand} is confirmed (${ctx.reference})`,
        title: "We look forward to welcoming you",
        intro: `Thank you for booking directly with ${ctx.brand}. Your reservation is confirmed with the details below.`,
        rows,
        policyBox:
          hotel?.cancellationPolicy ??
          "Please reply directly to this email if you need to modify your arrival time or request special arrangements.",
        cta: hotel?.mapsUrl
          ? { label: "Open Directions on Google Maps", url: hotel.mapsUrl }
          : hotel?.websiteUrl
            ? { label: "Visit Our Website", url: hotel.websiteUrl }
            : undefined,
        hotel,
      };
    case "b2b_confirmation":
      if (ctx.recipientRole)
        rows.push(["Recipient Role", ctx.recipientRole.replaceAll("_", " ")]);
      stayRows();
      if (ctx.amountFormatted)
        rows.push(["Booking Value", ctx.amountFormatted]);
      return {
        kind: "hotel_guest",
        eyebrow: "Reservation Summary",
        preheader: `Booking summary ${ctx.reference} · ${ctx.brand}`,
        title: `Booking confirmed for your ${ctx.recipientRole ? ctx.recipientRole.replaceAll("_", " ") : "group"}`,
        intro: `Thank you for coordinating with ${ctx.brand}. Please review the confirmed reservation details below.`,
        rows,
        policyBox:
          hotel?.cancellationPolicy ??
          "For rooming lists, billing instructions, or date changes, reply directly to this email.",
        cta: hotel?.websiteUrl
          ? { label: "Property Information", url: hotel.websiteUrl }
          : undefined,
        hotel,
      };
    case "changed":
      stayRows();
      if (ctx.amountFormatted)
        rows.push(["Updated Total", ctx.amountFormatted]);
      return {
        kind: "hotel_guest",
        eyebrow: "Reservation Updated",
        preheader: `Your stay details at ${ctx.brand} were updated`,
        title: "Your reservation has been updated",
        intro: `We have updated your reservation at ${ctx.brand}. Please review your revised stay summary below.`,
        rows,
        policyBox:
          hotel?.cancellationPolicy ??
          "If anything looks incorrect, please reply directly to this email so our team can assist right away.",
        cta: hotel?.email
          ? { label: "Reply to Front Desk", url: `mailto:${hotel.email}` }
          : undefined,
        hotel,
      };
    case "cancelled":
      stayRows();
      if (ctx.amountFormatted) rows.push(["Fee / Refund", ctx.amountFormatted]);
      return {
        kind: "hotel_guest",
        eyebrow: "Cancellation Confirmed",
        preheader: `Reservation ${ctx.reference} at ${ctx.brand} cancelled`,
        title: "Your reservation has been cancelled",
        intro: `This email confirms the cancellation of your upcoming stay at ${ctx.brand}.`,
        rows,
        policyBox:
          "If you cancelled by mistake or would like to choose new dates, simply reply to this email and we will be happy to help.",
        cta: hotel?.websiteUrl
          ? { label: "Plan a Future Stay", url: hotel.websiteUrl }
          : undefined,
        hotel,
      };
    case "pre_arrival":
      stayRows();
      return {
        kind: "hotel_guest",
        eyebrow: "See You Tomorrow",
        preheader: `Arrival essentials for your stay at ${ctx.brand}`,
        title: "Everything you need for a smooth arrival",
        intro: `Our team at ${ctx.brand} is preparing for your arrival tomorrow. Here are your key check-in details.`,
        rows,
        policyBox:
          "Please carry valid government photo ID for all adult guests. Let us know your expected arrival time by replying to this email.",
        cta: hotel?.mapsUrl
          ? { label: "Open Google Maps Directions", url: hotel.mapsUrl }
          : hotel?.email
            ? { label: "Share Arrival Time", url: `mailto:${hotel.email}` }
            : undefined,
        hotel,
      };
    case "welcome":
      stayRows();
      return {
        kind: "hotel_guest",
        eyebrow: "Welcome",
        preheader: `Welcome to ${ctx.brand} — helpful details for your stay`,
        title: `Welcome to ${ctx.brand}`,
        intro:
          "We are delighted to have you with us. Please make yourself at home and reach out anytime our team can make your stay more comfortable.",
        rows,
        policyBox:
          "For housekeeping requests, dining timings, or local recommendations, reply directly to this email or contact the front desk.",
        cta: hotel?.websiteUrl
          ? { label: "Explore Property Guide", url: hotel.websiteUrl }
          : undefined,
        hotel,
      };
    case "post_stay":
      stayRows();
      return {
        kind: "hotel_guest",
        eyebrow: "Share Your Experience",
        preheader: `Thank you for staying with ${ctx.brand}`,
        title: "Thank you for staying with us",
        intro: `We hope you had a wonderful time at ${ctx.brand}. A quick note about your stay helps our team keep improving.`,
        rows,
        policyBox:
          "Reply directly to share feedback, or reply with UNSUBSCRIBE if you prefer not to receive follow-up emails.",
        cta: hotel?.email
          ? { label: "Share Feedback", url: `mailto:${hotel.email}` }
          : undefined,
        hotel,
        includeUnsubscribeNote: true,
      };

    // ── BILLING@ · SaaS Platform (5) & Hotel-Branded Guest (3) ──────────
    case "invoice":
      if (ctx.date) rows.push(["Invoice Due Date", ctx.date]);
      if (ctx.amountFormatted) rows.push(["Amount Due", ctx.amountFormatted]);
      return {
        kind: "platform",
        eyebrow: "Platform Billing",
        preheader: `StayPunch360 subscription invoice ${ctx.reference}`,
        title: "Your subscription invoice is ready",
        intro: `This invoice is for your StayPunch360 software subscription for ${ctx.brand}. It is completely separate from hotel guest billing.`,
        rows,
        policyBox:
          "Sign in to your Subscription page to review invoice details and payment status.",
        cta: ctx.actionUrl
          ? { label: "View Subscription Invoice", url: ctx.actionUrl }
          : undefined,
      };
    case "subscription_receipt":
      if (ctx.date) rows.push(["Payment Date", ctx.date]);
      if (ctx.amountFormatted) rows.push(["Amount Paid", ctx.amountFormatted]);
      return {
        kind: "platform",
        eyebrow: "Payment Received",
        preheader: `StayPunch360 subscription receipt ${ctx.reference}`,
        title: "Subscription payment received",
        intro: `Thank you. We have recorded your StayPunch360 software subscription payment for ${ctx.brand}.`,
        rows,
        policyBox:
          "This receipt covers platform software fees only — never guest stay charges.",
        cta: ctx.actionUrl
          ? { label: "View Billing History", url: ctx.actionUrl }
          : undefined,
        tone: "success",
      };
    case "renewal":
      if (ctx.date) rows.push(["Renewal Date", ctx.date]);
      return {
        kind: "platform",
        eyebrow: "Upcoming Renewal",
        preheader: `Your StayPunch360 plan renews on ${ctx.date ?? "soon"}`,
        title: "Upcoming subscription renewal",
        intro: `Your StayPunch360 subscription for ${ctx.brand} is scheduled to renew soon. Review your plan before the renewal date.`,
        rows,
        policyBox:
          "No action is required if you wish to continue on your current plan.",
        cta: ctx.actionUrl
          ? { label: "Review Subscription", url: ctx.actionUrl }
          : undefined,
        tone: "warning",
      };
    case "trial_expiring":
      if (ctx.date) rows.push(["Trial Ends", ctx.date]);
      return {
        kind: "platform",
        eyebrow: "Trial Reminder",
        preheader: `Your StayPunch360 trial for ${ctx.brand} ends soon`,
        title: "Your StayPunch360 trial is ending soon",
        intro: `Your free trial workspace for ${ctx.brand} is approaching its end date. Choose a plan to continue uninterrupted access.`,
        rows,
        policyBox:
          "Your property configuration and records are preserved when you upgrade.",
        cta: ctx.actionUrl
          ? { label: "Choose a Plan", url: ctx.actionUrl }
          : undefined,
        tone: "warning",
      };
    case "payment_failed":
      if (ctx.amountFormatted) rows.push(["Amount Due", ctx.amountFormatted]);
      return {
        kind: "platform",
        eyebrow: "Action Required",
        preheader: `Subscription payment failed for ${ctx.brand}`,
        title: "Subscription payment could not be completed",
        intro: `A recent StayPunch360 subscription payment for ${ctx.brand} did not succeed. Please review your billing details to avoid interruption.`,
        rows,
        policyBox:
          "For billing help, contact billing@staypunch360.com quoting your invoice reference.",
        cta: ctx.actionUrl
          ? { label: "Update Billing Details", url: ctx.actionUrl }
          : undefined,
        tone: "danger",
      };
    case "receipt":
      stayRows();
      if (ctx.amountFormatted)
        rows.push(["Amount Received", ctx.amountFormatted]);
      if (ctx.paymentMethod) rows.push(["Method", ctx.paymentMethod]);
      return {
        kind: "hotel_guest",
        eyebrow: "Payment Receipt",
        preheader: `Payment receipt from ${ctx.brand}`,
        title: "We have received your payment",
        intro: `Thank you. This receipt confirms a verified payment collected directly by ${ctx.brand}.`,
        rows,
        policyBox:
          "No raw payment card details are ever stored or displayed. Reply directly to the hotel for billing questions.",
        cta: hotel?.email
          ? { label: "Contact Hotel Billing", url: `mailto:${hotel.email}` }
          : undefined,
        hotel,
      };
    case "refund":
      stayRows();
      if (ctx.amountFormatted)
        rows.push(["Refund Amount", ctx.amountFormatted]);
      return {
        kind: "hotel_guest",
        eyebrow: "Refund Completed",
        preheader: `Refund completed by ${ctx.brand}`,
        title: "Your refund has been processed",
        intro: `${ctx.brand} has completed a refund for a payment collected directly by the property.`,
        rows,
        policyBox:
          "Depending on your bank or payment provider, funds may take 5–7 business days to reflect on your statement.",
        cta: hotel?.email
          ? { label: "Reply With Questions", url: `mailto:${hotel.email}` }
          : undefined,
        hotel,
      };
    case "checkout_invoice":
      stayRows();
      if (hotel?.gstin) rows.push(["Hotel GSTIN", hotel.gstin]);
      if (ctx.taxBreakdown) rows.push(["Tax Breakdown", ctx.taxBreakdown]);
      if (ctx.amountFormatted)
        rows.push(["Invoice Total", ctx.amountFormatted]);
      return {
        kind: "hotel_guest",
        eyebrow: "GST Tax Invoice",
        preheader: `Tax invoice ${ctx.reference} from ${ctx.brand}`,
        title: "Your stay tax invoice",
        intro: `Thank you for staying at ${ctx.brand}. Please find the summary of your checkout invoice below.`,
        rows,
        policyBox:
          "For OTA-collected bookings, OTA-settled funds are excluded from hotel payment receipts; tax invoices follow the applicable tax arrangement.",
        cta: hotel?.email
          ? { label: "Request GST Correction", url: `mailto:${hotel.email}` }
          : undefined,
        hotel,
      };

    default:
      throw new Error(`Unknown email template topic: ${topic}`);
  }
}
