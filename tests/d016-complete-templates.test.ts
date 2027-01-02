import { test } from "node:test";
import assert from "node:assert/strict";
import { eventMessage, accountMessage, topics } from "../lib/email/routing";

const ORIGIN = "https://staypunch360.com";
const TOKEN = "a".repeat(64);
const ID = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const FULL_HOTEL = {
  hotel: "Cedar Crest Retreat",
  reply: "stay@cedarcrest.example",
  brandColor: "#1b4d3e",
  logoUrl: "https://cedarcrest.example/logo.png",
  coverPhotoUrl: "https://cedarcrest.example/cover.jpg",
  tagline: "Hillside Cottages · Kodagu",
  phone: "+91 8272 000 123",
  address: "Estate Road, Madikeri, Karnataka 571201",
  mapsUrl: "https://maps.google.com/?q=Madikeri",
  websiteUrl: "https://cedarcrest.example",
  socialLinks: [
    { label: "Instagram", url: "https://instagram.com/cedarcrest" },
  ],
  checkInTime: "2:00 PM IST",
  checkOutTime: "11:00 AM IST",
  cancellationPolicy: "Free cancellation up to 72 hours prior to arrival.",
  gstin: "29AABCC1234D1Z5",
  signature: "Warm regards,\nAnanya Rao · Resident Manager",
};

const GUEST_TOPICS = new Set([
  "confirmed",
  "b2b_confirmation",
  "changed",
  "cancelled",
  "pre_arrival",
  "welcome",
  "post_stay",
  "receipt",
  "refund",
  "checkout_invoice",
]);

test("every routed topic renders Outlook-safe HTML and rich plain text with no forbidden CSS or guest SaaS ads", () => {
  const seenIntros = new Set<string>();
  let idx = 1;
  for (const topic of Object.keys(topics)) {
    const isGuest = GUEST_TOPICS.has(topic);
    const msg = eventMessage(
      ID(idx++),
      topic,
      {
        reference: `REF-${topic}`,
        recipient: isGuest ? "guest@example.test" : "owner@example.test",
        ...FULL_HOTEL,
        arrival: "2027-02-14",
        departure: "2027-02-16",
        date: "2027-02-01",
        currency: "INR",
        amount: "1890000",
        roomCategory: "Pinewood Cottage",
        occupancy: "2 Adults",
        paymentStatus: "Unpaid — due at hotel",
        paymentMethod: "UPI (verified)",
        taxBreakdown: "CGST 9% + SGST 9%",
        otaChannel: "Booking.com",
        paymentCollect: "ota",
        ticketStatus: "In progress",
        eventAction: "New reservation",
        recipientRole: "corporate_contact",
        arrivalsCount: "4",
        departuresCount: "3",
      },
      ORIGIN,
    );
    assert.ok(msg.html && msg.html.includes("<!--[if mso]>"), topic);
    assert.ok(
      !/display:\s*flex|display:\s*grid|var\(--/i.test(msg.html!),
      topic,
    );
    assert.ok(msg.text.length > 60, `plain text too short for ${topic}`);

    if (isGuest) {
      assert.ok(
        !/staypunch360/i.test(msg.html!),
        `SaaS leak in HTML: ${topic}`,
      );
      assert.ok(!/staypunch360/i.test(msg.text), `SaaS leak in text: ${topic}`);
      assert.equal(msg.replyTo, "stay@cedarcrest.example", topic);
      assert.equal(msg.brand, "Cedar Crest Retreat", topic);
      assert.ok(msg.html!.includes("29AABCC1234D1Z5"), topic);
      // Ensure distinct copy (no reused generic intro across guest templates).
      const introLine = msg.text.split("\n")[4] ?? "";
      assert.ok(
        !seenIntros.has(introLine),
        `Duplicate intro reused on ${topic}: ${introLine}`,
      );
      seenIntros.add(introLine);
    }
  }
});

test("account emails have rich plain-text alternatives alongside branded HTML", () => {
  for (const kind of [
    "verification",
    "password_reset",
    "staff_invitation",
  ] as const) {
    const path =
      kind === "verification"
        ? "/verify-email"
        : kind === "password_reset"
          ? "/reset-password"
          : "/invite";
    const link = `${ORIGIN}${path}?token=${TOKEN}`;
    const msg = accountMessage(
      {
        id: ID(99),
        kind,
        recipient: "owner@example.test",
        subject: `StayPunch360 ${kind}`,
        body: link,
      },
      ORIGIN,
    );
    assert.ok(msg.html && msg.html.includes(link));
    assert.ok(msg.text.includes(link));
    assert.ok(
      msg.text.length > link.length + 80,
      `text should not be raw URL only for ${kind}`,
    );
  }
});
