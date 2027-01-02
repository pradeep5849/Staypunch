// D-016 / J-02 source-based guest communication policy, payment receipt boundary,
// reservation status badges, and capability-based Channex messaging eligibility.

export type CommunicationStatusLabel =
  | "Managed by OTA"
  | "Managed by StayPunch360"
  | "Guest email unavailable"
  | "Sending disabled"
  | "Awaiting verified Reply-To"
  | "Consent required";

export type RecipientRole =
  "guest" | "agent" | "corporate_contact" | "group_organiser";

export type SourceClassification = "direct" | "manual" | "b2b" | "ota";

const DIRECT_SOURCES = new Set(["direct_web", "direct_widget"]);
const MANUAL_SOURCES = new Set(["phone", "walk_in", "whatsapp"]);
const B2B_SOURCES = new Set(["corporate", "travel_agent", "group"]);
const KNOWN_OTA_CHANNELS = new Set([
  "ota",
  "booking_com",
  "bookingcom",
  "booking.com",
  "airbnb",
  "expedia",
  "agoda",
  "makemytrip",
  "goibibo",
  "tripadvisor",
  "vrbo",
  "hostelworld",
  "klook",
  "trip_com",
  "trip.com",
  "ctrip",
  "yatra",
  "cleartrip",
  "easemytrip",
  "despegar",
  "hotelbeds",
  "hrs",
]);

function norm(value: string | null | undefined): string {
  return (value ?? "").trim().toLowerCase();
}

/**
 * Classifies reservation communication ownership using reliable source/channel
 * metadata — NEVER by assuming every external_reference is an OTA booking.
 */
export function classifyBookingSource(input: {
  bookingSource: string | null | undefined;
  sourceChannel?: string | null;
}): SourceClassification {
  const source = norm(input.bookingSource);
  const channel = norm(input.sourceChannel);

  if (source === "ota" || KNOWN_OTA_CHANNELS.has(channel)) {
    return "ota";
  }
  if (DIRECT_SOURCES.has(source)) return "direct";
  if (MANUAL_SOURCES.has(source) || channel === "whatsapp") return "manual";
  if (B2B_SOURCES.has(source)) return "b2b";
  // Conservative fallback: unknown external channel values never auto-send as direct.
  if (channel && channel !== "direct" && channel !== "manual") return "ota";
  return "manual";
}

export type CommunicationDecisionInput = {
  bookingSource: string | null | undefined;
  sourceChannel?: string | null;
  sendingEnabled: boolean;
  guestEmail?: string | null;
  replyToVerified: boolean;
  isMarketingOrFeedback?: boolean;
  hasBookingConsent: boolean;
  hasMarketingConsent?: boolean;
  isMinor?: boolean;
  otaMessagingApproved?: boolean;
  manualStaffOverride?: boolean;
  b2bRecipientRole?: RecipientRole;
};

export type CommunicationDecision = {
  classification: SourceClassification;
  statusLabel: CommunicationStatusLabel;
  allowGuestEmail: boolean;
  allowInternalHotelNotification: boolean;
  recipientRole: RecipientRole;
  reason: string;
};

export function evaluateCommunicationPolicy(
  input: CommunicationDecisionInput,
): CommunicationDecision {
  const classification = classifyBookingSource({
    bookingSource: input.bookingSource,
    sourceChannel: input.sourceChannel,
  });

  // D-016 invariant: internal hotel staff notifications are NEVER suppressed by OTA rules.
  const allowInternalHotelNotification = true;
  const recipientRole: RecipientRole =
    classification === "b2b" ? (input.b2bRecipientRole ?? "guest") : "guest";

  if (classification === "ota") {
    return {
      classification,
      statusLabel: "Managed by OTA",
      allowGuestEmail: false,
      allowInternalHotelNotification,
      recipientRole,
      reason:
        "OTA handles guest communication by default to prevent duplicates.",
    };
  }

  if (!input.sendingEnabled) {
    return {
      classification,
      statusLabel: "Sending disabled",
      allowGuestEmail: false,
      allowInternalHotelNotification,
      recipientRole,
      reason: "Outbound sending is disabled for this environment or property.",
    };
  }

  if (!input.replyToVerified) {
    return {
      classification,
      statusLabel: "Awaiting verified Reply-To",
      allowGuestEmail: false,
      allowInternalHotelNotification,
      recipientRole,
      reason:
        "Property Reply-To email must be verified before sending guest emails.",
    };
  }

  if (!input.guestEmail || !input.guestEmail.includes("@")) {
    return {
      classification,
      statusLabel: "Guest email unavailable",
      allowGuestEmail: false,
      allowInternalHotelNotification,
      recipientRole,
      reason: "No valid recipient email address is recorded.",
    };
  }

  // D-015 minor protection: never send marketing/feedback emails to under-18 guests.
  if (input.isMarketingOrFeedback && input.isMinor) {
    return {
      classification,
      statusLabel: "Consent required",
      allowGuestEmail: false,
      allowInternalHotelNotification,
      recipientRole,
      reason: "Marketing and feedback emails are blocked for guests under 18.",
    };
  }

  if (
    !input.hasBookingConsent ||
    (input.isMarketingOrFeedback && !input.hasMarketingConsent)
  ) {
    return {
      classification,
      statusLabel: "Consent required",
      allowGuestEmail: false,
      allowInternalHotelNotification,
      recipientRole,
      reason: input.isMarketingOrFeedback
        ? "Explicit marketing email consent is required."
        : "Booking terms and privacy consent are required.",
    };
  }

  return {
    classification,
    statusLabel: "Managed by StayPunch360",
    allowGuestEmail: true,
    allowInternalHotelNotification,
    recipientRole,
    reason:
      classification === "direct"
        ? "Direct booking managed with hotel-branded email."
        : classification === "b2b"
          ? `Recipient configured as ${recipientRole.replaceAll("_", " ")}.`
          : input.manualStaffOverride
            ? "Staff-triggered email for manual booking."
            : "Manual booking eligible under hotel communication preferences.",
  };
}

/**
 * D-016 payment receipt rule:
 * Never treat booking value as money received.
 * Never issue receipts for amounts collected by an OTA.
 */
export function paymentReceiptAllowed(input: {
  paymentCollect: "property" | "ota" | null | undefined;
  provider: string;
  status: string;
  capturedMinor: bigint | number;
}): boolean {
  if (input.paymentCollect === "ota") return false;
  if (input.status !== "captured") return false;
  if (BigInt(input.capturedMinor) <= BigInt(0)) return false;
  return input.provider === "manual_property" || input.provider === "hotel_psp";
}

export type ChannexMessagingEligibility = {
  supportedByProvider: boolean;
  liveEnabled: false;
  requiresPaidMessagesApp: boolean;
  reason: string;
};

/**
 * Aligned with official Channex Messages API docs:
 * Only Booking.com, Airbnb, and Expedia (excluding Expedia Partner Solutions / EAN)
 * are supported; always disabled until commercially approved and installed.
 */
export function channexMessagingEligibility(input: {
  channel: string;
  isExpediaPartnerSolutions?: boolean;
}): ChannexMessagingEligibility {
  const ch = norm(input.channel);
  if (ch === "bookingcom" || ch === "booking.com" || ch === "booking_com") {
    return {
      supportedByProvider: true,
      liveEnabled: false,
      requiresPaidMessagesApp: true,
      reason:
        "Supported by Channex Messages API (BookingCom); disabled until paid app approval.",
    };
  }
  if (ch === "airbnb") {
    return {
      supportedByProvider: true,
      liveEnabled: false,
      requiresPaidMessagesApp: true,
      reason:
        "Supported by Channex Messages API (Airbnb); disabled until paid app approval.",
    };
  }
  if (ch === "expedia") {
    if (input.isExpediaPartnerSolutions) {
      return {
        supportedByProvider: false,
        liveEnabled: false,
        requiresPaidMessagesApp: true,
        reason:
          "Expedia Partner Solutions (EAN) does not support the Channex Messages API (422 not_supported).",
      };
    }
    return {
      supportedByProvider: true,
      liveEnabled: false,
      requiresPaidMessagesApp: true,
      reason:
        "Supported by Channex Messages API (Expedia, non-EPS only); disabled until paid app approval.",
    };
  }
  return {
    supportedByProvider: false,
    liveEnabled: false,
    requiresPaidMessagesApp: true,
    reason:
      "Channel does not currently support the Channex Messages API; subject to documented provider capabilities.",
  };
}
