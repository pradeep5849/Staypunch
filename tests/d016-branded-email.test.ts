import { test } from "node:test";
import assert from "node:assert/strict";
import {
  channexMessagingEligibility,
  classifyBookingSource,
  evaluateCommunicationPolicy,
  paymentReceiptAllowed,
} from "../lib/email/source-policy";
import {
  escapeHtml,
  renderBrandedEmail,
  safeColor,
  safeUrl,
} from "../lib/email/templates";
import { eventMessage, accountMessage } from "../lib/email/routing";

test("source classification distinguishes direct, manual, B2B, and OTA without treating every external reference as OTA", () => {
  assert.equal(
    classifyBookingSource({
      bookingSource: "direct_web",
      sourceChannel: "direct",
    }),
    "direct",
  );
  assert.equal(
    classifyBookingSource({ bookingSource: "phone", sourceChannel: "direct" }),
    "manual",
  );
  assert.equal(
    classifyBookingSource({
      bookingSource: "walk_in",
      sourceChannel: "whatsapp",
    }),
    "manual",
  );
  assert.equal(
    classifyBookingSource({
      bookingSource: "corporate",
      sourceChannel: "direct",
    }),
    "b2b",
  );
  assert.equal(
    classifyBookingSource({
      bookingSource: "travel_agent",
      sourceChannel: "direct",
    }),
    "b2b",
  );
  assert.equal(
    classifyBookingSource({ bookingSource: "group", sourceChannel: "direct" }),
    "b2b",
  );
  // Manually entered OTA booking MUST be classified as OTA even if staff picked "phone".
  assert.equal(
    classifyBookingSource({
      bookingSource: "phone",
      sourceChannel: "Booking.com",
    }),
    "ota",
  );
  assert.equal(
    classifyBookingSource({ bookingSource: "ota", sourceChannel: "direct" }),
    "ota",
  );
});

test("OTA suppresses guest emails while NEVER suppressing internal hotel notifications", () => {
  const decision = evaluateCommunicationPolicy({
    bookingSource: "ota",
    sourceChannel: "BookingCom",
    sendingEnabled: true,
    guestEmail: "guest@example.test",
    replyToVerified: true,
    hasBookingConsent: true,
    hasMarketingConsent: true,
  });
  assert.equal(decision.statusLabel, "Managed by OTA");
  assert.equal(decision.allowGuestEmail, false);
  assert.equal(decision.allowInternalHotelNotification, true);
});

test("status badges enforce sending disabled, unverified Reply-To, missing email, consent, and under-18 minor protection", () => {
  const base = {
    bookingSource: "direct_web",
    sourceChannel: "direct",
    sendingEnabled: true,
    guestEmail: "guest@example.test",
    replyToVerified: true,
    hasBookingConsent: true,
    hasMarketingConsent: true,
    isMinor: false,
  };
  assert.equal(
    evaluateCommunicationPolicy(base).statusLabel,
    "Managed by StayPunch360",
  );
  assert.equal(
    evaluateCommunicationPolicy({ ...base, sendingEnabled: false }).statusLabel,
    "Sending disabled",
  );
  assert.equal(
    evaluateCommunicationPolicy({ ...base, replyToVerified: false })
      .statusLabel,
    "Awaiting verified Reply-To",
  );
  assert.equal(
    evaluateCommunicationPolicy({ ...base, guestEmail: "" }).statusLabel,
    "Guest email unavailable",
  );
  assert.equal(
    evaluateCommunicationPolicy({
      ...base,
      isMarketingOrFeedback: true,
      hasMarketingConsent: false,
    }).statusLabel,
    "Consent required",
  );
  assert.equal(
    evaluateCommunicationPolicy({
      ...base,
      isMarketingOrFeedback: true,
      isMinor: true,
    }).statusLabel,
    "Consent required",
  );
});

test("B2B bookings preserve configured recipient role", () => {
  const decision = evaluateCommunicationPolicy({
    bookingSource: "corporate",
    sourceChannel: "direct",
    sendingEnabled: true,
    guestEmail: "travel@corp.example",
    replyToVerified: true,
    hasBookingConsent: true,
    b2bRecipientRole: "corporate_contact",
  });
  assert.equal(decision.allowGuestEmail, true);
  assert.equal(decision.recipientRole, "corporate_contact");
});

test("payment receipts reject OTA-collected funds and zero/uncaptured booking values", () => {
  assert.equal(
    paymentReceiptAllowed({
      paymentCollect: "ota",
      provider: "manual_property",
      status: "captured",
      capturedMinor: 50000,
    }),
    false,
  );
  assert.equal(
    paymentReceiptAllowed({
      paymentCollect: "property",
      provider: "manual_property",
      status: "pending",
      capturedMinor: 50000,
    }),
    false,
  );
  assert.equal(
    paymentReceiptAllowed({
      paymentCollect: "property",
      provider: "manual_property",
      status: "captured",
      capturedMinor: 0,
    }),
    false,
  );
  assert.equal(
    paymentReceiptAllowed({
      paymentCollect: "property",
      provider: "manual_property",
      status: "captured",
      capturedMinor: 50000,
    }),
    true,
  );
});

test("Channex messaging eligibility matches official docs and stays disabled", () => {
  assert.equal(
    channexMessagingEligibility({ channel: "Booking.com" }).supportedByProvider,
    true,
  );
  assert.equal(
    channexMessagingEligibility({ channel: "Airbnb" }).supportedByProvider,
    true,
  );
  assert.equal(
    channexMessagingEligibility({ channel: "Expedia" }).supportedByProvider,
    true,
  );
  assert.equal(
    channexMessagingEligibility({
      channel: "Expedia",
      isExpediaPartnerSolutions: true,
    }).supportedByProvider,
    false,
  );
  assert.equal(
    channexMessagingEligibility({ channel: "Agoda" }).supportedByProvider,
    false,
  );
  for (const ch of ["Booking.com", "Airbnb", "Expedia", "Agoda"]) {
    assert.equal(
      channexMessagingEligibility({ channel: ch }).liveEnabled,
      false,
    );
  }
});

test("hotel-branded HTML templates escape untrusted content, reject unsafe URLs, support fallback branding, and contain zero SaaS ads", () => {
  assert.equal(
    escapeHtml("<script>\"a\"&'b'</script>"),
    "&lt;script&gt;&quot;a&quot;&amp;&#39;b&#39;&lt;/script&gt;",
  );
  assert.equal(safeUrl("javascript:alert(1)"), undefined);
  assert.equal(safeUrl("data:text/html,hi"), undefined);
  assert.equal(
    safeUrl("https://hotel.example/maps"),
    "https://hotel.example/maps",
  );
  assert.equal(safeColor("red;background:url(x)"), "#1b4d3e");
  assert.equal(safeColor("#1b4d3e"), "#1b4d3e");

  const fallback = renderBrandedEmail({
    kind: "hotel_guest",
    eyebrow: "Reservation Confirmed",
    title: "Welcome <script>bad()</script>",
    intro: "Confirmed.",
    rows: [["Ref", "CCR-1"]],
    cta: { label: "Bad", url: "javascript:alert(1)" },
    hotel: { name: "Cedar Crest Retreat", email: "stay@cedarcrest.example" },
    includeUnsubscribeNote: true,
  });
  assert.ok(!fallback.html.includes("<script>"));
  assert.ok(fallback.html.includes("&lt;script&gt;"));
  assert.ok(!fallback.html.includes("javascript:"));
  assert.ok(!/staypunch360/i.test(fallback.html));
  assert.ok(!/staypunch360/i.test(fallback.text));
  assert.ok(fallback.html.includes("CC")); // monogram fallback
  assert.ok(fallback.html.includes("UNSUBSCRIBE"));
});

test("eventMessage and accountMessage emit both HTML and plain text", () => {
  const guest = eventMessage(
    "00000000-0000-4000-8000-000000000001",
    "confirmed",
    {
      reference: "CCR-1048",
      hotel: "Cedar Crest Retreat",
      recipient: "guest@example.test",
      reply: "stay@cedarcrest.example",
      arrival: "2027-02-14",
      departure: "2027-02-16",
    },
    "https://staypunch360.com",
  );
  assert.ok(guest.html && guest.text);
  assert.ok(!/staypunch360/i.test(guest.html));
  assert.equal(guest.replyTo, "stay@cedarcrest.example");

  const acct = accountMessage(
    {
      id: "00000000-0000-4000-8000-000000000002",
      kind: "verification",
      recipient: "owner@example.test",
      subject: "Verify your StayPunch360 email",
      body: `https://staypunch360.com/verify-email?token=${"a".repeat(64)}`,
    },
    "https://staypunch360.com",
  );
  assert.ok(acct.html && acct.html.includes("Verify Email Address"));
  assert.ok(acct.html.includes("StayPunch360"));
});
