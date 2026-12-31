"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { containsCardData } from "../lib/card-boundary";
import { formatMinorCurrency } from "../lib/global/currency";

type RoomItem = {
  id: string;
  name: string;
  category_kind: string;
  capacity: number;
  units: number;
  base_occupancy: number;
  max_adults: number;
  max_children: number;
  max_infants: number;
  max_extra_beds: number;
};

type RatePlanItem = {
  id: string;
  room_type_id: string;
  code: string;
  name: string;
  currency_code: string;
  pricing_mode: string;
  pricing_basis?: string;
  meal_plan: string;
  base_rate_minor: string;
};

type PackageItem = {
  id: string;
  rate_plan_id: string;
  code: string;
  name: string;
  currency_code: string;
  start_iso: string;
  end_iso: string;
};

type ImageItem = {
  id: string;
  room_type_id: string | null;
  url: string;
  alt_text: string;
  is_primary: boolean;
};

type QuoteData = {
  eligible: boolean;
  denialReasons: string[];
  currencyCode: string;
  nights: number;
  subtotalNetMinor: string;
  totalTaxMinor: string;
  grandTotalMinor: string;
  quoteFingerprint: string;
  nightlyBreakdown: Array<{
    stayDate: string;
    appliedSource: string;
    roomRateMinor: string;
    guestFeesMinor: string;
    packageTaxableMinor: string;
    taxExclusiveMinor: string;
    taxInclusiveMinor: string;
    nightTotalMinor: string;
    taxes: Array<{
      code: string;
      name: string;
      inclusionMode: string;
      amountMinor: string;
    }>;
  }>;
};

type Offer = {
  room: RoomItem;
  plan: RatePlanItem;
  packageId: string | null;
  quote: QuoteData;
};

type HoldInfo = {
  id: string;
  expiresAtIso: string;
  offer: Offer;
};

type ConfirmationInfo = {
  confirmationCode: string;
  reservationId: string;
  guestName: string;
  guestEmail: string;
  roomName: string;
  ratePlanName: string;
  checkInDate: string;
  checkOutDate: string;
  nights: number;
  adults: number;
  childrenAges: number[];
  infants: number;
  extraBeds: number;
  roomsRequested: number;
  subtotalNetMinor: string;
  totalTaxMinor: string;
  discountMinor: string;
  grandTotalMinor: string;
  advanceDepositMinor: string;
  paymentNote: string;
  currencyCode: string;
};

function addDaysIso(iso: string, days: number): string {
  const dt = new Date(`${iso}T00:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

export function BookingEngineClient({
  property,
  rooms,
  ratePlans,
  packages,
  images,
  settlementCurrency,
  locale,
  initialCheckIn,
  initialCheckOut,
  embedMode,
  writable,
  attribution,
}: {
  property: {
    id: string;
    name: string;
    address: string;
    timezone: string;
    defaultHoldTtlMinutes: number;
    checkInTime: string;
    checkOutTime: string;
    policies: Record<string, unknown>;
  };
  rooms: RoomItem[];
  ratePlans: RatePlanItem[];
  packages: PackageItem[];
  images: ImageItem[];
  settlementCurrency: string;
  locale: string;
  initialCheckIn: string;
  initialCheckOut: string;
  embedMode: boolean;
  writable: boolean;
  attribution: Record<string, string>;
}) {
  const [checkInDate, setCheckInDate] = useState(initialCheckIn);
  const [checkOutDate, setCheckOutDate] = useState(initialCheckOut);
  const [adults, setAdults] = useState(2);
  const [childrenCount, setChildrenCount] = useState(0);
  const [childAges, setChildAges] = useState<number[]>([]);
  const [infants, setInfants] = useState(0);
  const [extraBeds, setExtraBeds] = useState(0);
  const [roomsRequested, setRoomsRequested] = useState(1);
  const [selectedPackageByPlan, setSelectedPackageByPlan] = useState<
    Record<string, string>
  >({});

  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState("");
  const [offers, setOffers] = useState<Offer[]>([]);
  const [searchedOnce, setSearchedOnce] = useState(false);

  // Promo code state
  const [promoInput, setPromoInput] = useState("");
  const [promoMsg, setPromoMsg] = useState("");
  const [promoError, setPromoError] = useState(false);
  const [appliedPromo, setAppliedPromo] = useState<{
    code: string;
    discountMinor: string;
    description: string;
  } | null>(null);

  // Hold & checkout state
  const [hold, setHold] = useState<HoldInfo | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [busyAction, setBusyAction] = useState(false);
  const [checkoutError, setCheckoutError] = useState("");

  // Guest form state
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [guestEmail, setGuestEmail] = useState("");
  const [guestPhone, setGuestPhone] = useState("");
  const [specialRequests, setSpecialRequests] = useState("");
  const [acceptTerms, setAcceptTerms] = useState(true);
  const [acceptPrivacy, setAcceptPrivacy] = useState(true);
  const [marketingOptIn, setMarketingOptIn] = useState(false);
  const [paymentOption, setPaymentOption] = useState<
    "advance_manual" | "pay_at_property"
  >("advance_manual");

  // Confirmation & embed copy state
  const [confirmation, setConfirmation] = useState<ConfirmationInfo | null>(
    null,
  );
  const [embedCopied, setEmbedCopied] = useState(false);

  const pol = property.policies ?? {};
  const freeCancelHours = Number(pol.freeCancellationHours ?? 48);
  const advanceDepositPercent = Math.min(
    100,
    Math.max(0, Number(pol.advanceDepositPercent ?? 25)),
  );
  const cancellationSummary = String(
    pol.cancellationSummary ??
      `Free cancellation up to ${freeCancelHours} hours prior to check-in.`,
  );

  // Keep childAges array synced with childrenCount
  function handleChildrenCountChange(nextCount: number) {
    const clamped = Math.max(0, Math.min(6, nextCount));
    setChildrenCount(clamped);
    setChildAges((prev) => {
      const copy = [...prev];
      while (copy.length < clamped) copy.push(7);
      return copy.slice(0, clamped);
    });
  }

  function updateChildAge(idx: number, age: number) {
    const clamped = Math.max(0, Math.min(17, age));
    setChildAges((prev) => prev.map((v, i) => (i === idx ? clamped : v)));
  }

  // Countdown timer for active inventory hold
  useEffect(() => {
    if (!hold) return;
    const tick = () => {
      const rem = Math.max(
        0,
        Math.floor((new Date(hold.expiresAtIso).getTime() - Date.now()) / 1000),
      );
      setSecondsLeft(rem);
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [hold]);

  const packagesByPlan = useMemo(() => {
    const map = new Map<string, PackageItem[]>();
    for (const pk of packages) {
      const list = map.get(pk.rate_plan_id) ?? [];
      list.push(pk);
      map.set(pk.rate_plan_id, list);
    }
    return map;
  }, [packages]);

  async function searchAvailability(e?: FormEvent) {
    if (e) e.preventDefault();
    setSearching(true);
    setSearchError("");
    setAppliedPromo(null);
    setPromoMsg("");
    try {
      if (checkOutDate <= checkInDate) {
        setSearchError("Check-out date must be after check-in date.");
        setSearching(false);
        return;
      }
      const nextOffers: Offer[] = [];
      for (const room of rooms) {
        const matchingPlans = ratePlans.filter(
          (rp) => rp.room_type_id === room.id,
        );
        for (const plan of matchingPlans) {
          const packageId = selectedPackageByPlan[plan.id] || null;
          const res = await fetch("/api/workspace/quote-preview", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              propertyId: property.id,
              roomTypeId: room.id,
              ratePlanId: plan.id,
              packageId,
              checkInDate,
              checkOutDate,
              adults,
              childrenAges: childAges,
              infants,
              extraBeds,
              roomsRequested,
            }),
          });
          const json = await res.json().catch(() => ({}));
          if (res.ok && json.record) {
            nextOffers.push({
              room,
              plan,
              packageId,
              quote: json.record as QuoteData,
            });
          }
        }
      }
      setOffers(nextOffers);
      setSearchedOnce(true);
    } catch {
      setSearchError("Unable to load live availability and quotes.");
    } finally {
      setSearching(false);
    }
  }

  async function holdSelectedOffer(offer: Offer) {
    if (!writable) {
      setCheckoutError(
        "Read-only preview role cannot hold or confirm bookings. Sign in as property owner or manager to test booking commits.",
      );
      return;
    }
    setBusyAction(true);
    setCheckoutError("");
    setAppliedPromo(null);
    setPromoMsg("");
    try {
      const res = await fetch("/api/workspace/inventory-holds", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          propertyId: property.id,
          roomTypeId: offer.room.id,
          idempotencyKey: `be-hold-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          checkInDate,
          checkOutDate,
          quantity: roomsRequested,
          sourceChannel: embedMode ? "direct_widget" : "direct_web",
          ttlMinutes: property.defaultHoldTtlMinutes,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.record) {
        setCheckoutError(json.error ?? "Unable to place inventory hold.");
      } else {
        setHold({
          id: String(json.record.id),
          expiresAtIso:
            json.record.expires_at ??
            new Date(
              Date.now() + property.defaultHoldTtlMinutes * 60_000,
            ).toISOString(),
          offer,
        });
      }
    } finally {
      setBusyAction(false);
    }
  }

  async function releaseActiveHold() {
    if (!hold) return;
    setBusyAction(true);
    try {
      await fetch("/api/workspace/inventory-holds-release", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          propertyId: property.id,
          holdId: hold.id,
          action: "release",
        }),
      });
    } finally {
      setHold(null);
      setAppliedPromo(null);
      setBusyAction(false);
    }
  }

  async function applyPromoCode() {
    if (!hold || !promoInput.trim()) return;
    setBusyAction(true);
    setPromoMsg("");
    setPromoError(false);
    try {
      const res = await fetch("/api/workspace/promo-validate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          propertyId: property.id,
          code: promoInput.trim(),
          stayDate: checkInDate,
          nights: hold.offer.quote.nights,
          subtotalMinor: hold.offer.quote.grandTotalMinor,
          currencyCode: settlementCurrency,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.record?.valid) {
        setPromoError(true);
        setPromoMsg(
          json.record?.reason ?? json.error ?? "Promo code is not valid.",
        );
        setAppliedPromo(null);
      } else {
        const discountMinor = String(json.record.discountMinor ?? "0");
        setAppliedPromo({
          code: promoInput.trim().toUpperCase(),
          discountMinor,
          description: `${promoInput.trim().toUpperCase()} applied`,
        });
        setPromoError(false);
        setPromoMsg(
          `Promo code applied: -${formatMinorCurrency(discountMinor, settlementCurrency, locale)}`,
        );
      }
    } finally {
      setBusyAction(false);
    }
  }

  async function confirmBooking(e: FormEvent) {
    e.preventDefault();
    if (!hold) return;
    if (
      containsCardData({
        firstName,
        lastName,
        guestEmail,
        guestPhone,
        specialRequests,
      })
    ) {
      setCheckoutError(
        "Remove payment card details before confirming your booking.",
      );
      return;
    }
    if (!acceptTerms || !acceptPrivacy) {
      setCheckoutError(
        "Please accept the booking cancellation policy and privacy policy to continue.",
      );
      return;
    }
    setBusyAction(true);
    setCheckoutError("");
    try {
      // 1. Create guest profile with explicit privacy consents
      const gRes = await fetch("/api/workspace/guests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          propertyId: property.id,
          firstName: firstName.trim(),
          lastName: lastName.trim(),
          email: guestEmail.trim(),
          phone: guestPhone.trim(),
          consents: [
            { consentType: "privacy_policy", granted: true },
            { consentType: "booking_terms", granted: true },
            ...(marketingOptIn
              ? [{ consentType: "marketing_email", granted: true }]
              : []),
          ],
        }),
      });
      const gJson = await gRes.json().catch(() => ({}));
      const resolvedGuestId = gJson.record?.guest?.id ?? gJson.record?.id;
      if (!gRes.ok || !resolvedGuestId) {
        setCheckoutError(gJson.error ?? "Unable to save guest details.");
        setBusyAction(false);
        return;
      }
      const guestId = String(resolvedGuestId);

      // 2. Release preview hold right before atomic canonical reservation commit so single-room capacity never self-blocks
      await fetch("/api/workspace/inventory-holds-release", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          propertyId: property.id,
          holdId: hold.id,
          action: "release",
        }),
      });

      // 3. Create confirmed reservation via canonical inventory ledger
      const roomLines = Array.from({ length: roomsRequested }, () => ({
        roomTypeId: hold.offer.room.id,
        ratePlanId: hold.offer.plan.id,
        packageId: hold.offer.packageId,
        checkInDate,
        checkOutDate,
        adults,
        childrenAges: childAges,
        infants,
        extraBeds,
      }));
      const rRes = await fetch("/api/workspace/reservations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          propertyId: property.id,
          primaryGuestId: guestId,
          bookingSource: embedMode ? "direct_widget" : "direct_web",
          sourceChannel: "direct",
          idempotencyKey: `be-res-${globalThis.crypto.randomUUID()}`,
          confirmImmediately: true,
          promoCode: appliedPromo?.code ?? null,
          cancellationPolicy: {
            policyType: freeCancelHours > 0 ? "flexible" : "non_refundable",
            freeCancelDaysBeforeCheckIn: Math.max(
              0,
              Math.floor(freeCancelHours / 24),
            ),
            penaltyPercentBps: 10000,
          },
          attribution,
          notes: specialRequests.trim(),
          rooms: roomLines,
        }),
      });
      const rJson = await rRes.json().catch(() => ({}));
      if (!rRes.ok || !rJson.record?.reservation?.id) {
        setCheckoutError(rJson.error ?? "Unable to confirm reservation.");
        setBusyAction(false);
        return;
      }

      const reservationId = String(rJson.record.reservation.id);
      const confirmationCode = String(
        rJson.record.reservation.confirmation_code,
      );
      const finalTotalMinor = BigInt(
        String(
          rJson.record.reservation.quoted_total_minor ??
            hold.offer.quote.grandTotalMinor,
        ),
      );
      const depositMinor =
        advanceDepositPercent > 0
          ? (finalTotalMinor * BigInt(advanceDepositPercent) + BigInt(50)) /
            BigInt(100)
          : BigInt(0);

      // 4. Open reservation folio and record sandbox/manual advance deposit intent if requested
      await fetch("/api/workspace/folios-open", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ propertyId: property.id, reservationId }),
      });

      let paymentNote =
        "Pay at property selected (live online PSP remains disabled until approval).";
      if (paymentOption === "advance_manual" && depositMinor > BigInt(0)) {
        const pRes = await fetch("/api/workspace/payment-intents", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            propertyId: property.id,
            reservationId,
            provider: "manual_property",
            paymentMethodType: "pay_at_property",
            intentType: "deposit",
            amountMinor: depositMinor.toString(),
            idempotencyKey: `be-dep-${reservationId}`,
          }),
        });
        if (pRes.ok) {
          paymentNote = `Advance deposit of ${formatMinorCurrency(depositMinor, settlementCurrency, locale)} (${advanceDepositPercent}%) recorded via sandbox/manual property flow.`;
        }
      }

      setConfirmation({
        confirmationCode,
        reservationId,
        guestName: `${firstName.trim()} ${lastName.trim()}`,
        guestEmail: guestEmail.trim(),
        roomName: hold.offer.room.name,
        ratePlanName: hold.offer.plan.name,
        checkInDate,
        checkOutDate,
        nights: hold.offer.quote.nights,
        adults,
        childrenAges: childAges,
        infants,
        extraBeds,
        roomsRequested,
        subtotalNetMinor: hold.offer.quote.subtotalNetMinor,
        totalTaxMinor: hold.offer.quote.totalTaxMinor,
        discountMinor: appliedPromo?.discountMinor ?? "0",
        grandTotalMinor: finalTotalMinor.toString(),
        advanceDepositMinor: depositMinor.toString(),
        paymentNote,
        currencyCode: settlementCurrency,
      });
      setHold(null);
    } finally {
      setBusyAction(false);
    }
  }

  const discountedTotalMinor = hold
    ? (() => {
        const gross = BigInt(hold.offer.quote.grandTotalMinor);
        const disc = BigInt(appliedPromo?.discountMinor ?? "0");
        return gross > disc ? gross - disc : BigInt(0);
      })()
    : BigInt(0);

  const requiredDepositMinor =
    advanceDepositPercent > 0
      ? (discountedTotalMinor * BigInt(advanceDepositPercent) + BigInt(50)) /
        BigInt(100)
      : BigInt(0);

  const countdownLabel = `${String(Math.floor(secondsLeft / 60)).padStart(2, "0")}:${String(secondsLeft % 60).padStart(2, "0")}`;

  const embedSnippet = `<iframe src="${typeof window !== "undefined" ? window.location.origin : "https://your-staypunch-domain"}/book/${property.id}?embed=1&utm_source=hotel_website" title="${property.name} Direct Booking Engine" style="width:100%;min-height:760px;border:0;border-radius:12px;" loading="lazy"></iframe>`;

  function copyEmbedCode() {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      void navigator.clipboard.writeText(embedSnippet).then(() => {
        setEmbedCopied(true);
        setTimeout(() => setEmbedCopied(false), 3000);
      });
    }
  }

  return (
    <div style={{ display: "grid", gap: 16 }}>
      {/* Property Photos Gallery */}
      {images.length > 0 && (
        <section className="panel" aria-label="Property gallery">
          <h2>Property highlights</h2>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
              gap: 12,
            }}
          >
            {images.slice(0, 6).map((im) => (
              <div
                key={im.id}
                style={{
                  border: "1px solid var(--line)",
                  borderRadius: 10,
                  padding: 10,
                }}
              >
                <p className="small" style={{ margin: 0 }}>
                  <strong>{im.is_primary ? "★ Cover" : "Photo"}</strong>
                </p>
                <p className="small muted" style={{ margin: "4px 0 0" }}>
                  {im.alt_text || "Property photo"}
                </p>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Confirmation Screen (Step 4) */}
      {confirmation ? (
        <section
          className="panel"
          aria-labelledby="be-confirmation-heading"
          role="status"
        >
          <p className="badge teal">Booking Confirmed</p>
          <h2 id="be-confirmation-heading">
            Confirmation #{confirmation.confirmationCode}
          </h2>
          <p>
            Thank you, <strong>{confirmation.guestName}</strong> (
            {confirmation.guestEmail}). Your stay at{" "}
            <strong>{property.name}</strong> is confirmed.
          </p>
          <div className="two">
            <div>
              <p className="small">
                <strong>Dates:</strong> {confirmation.checkInDate} →{" "}
                {confirmation.checkOutDate} ({confirmation.nights} night(s))
              </p>
              <p className="small">
                <strong>Room &amp; Rate:</strong> {confirmation.roomName} ·{" "}
                {confirmation.ratePlanName} × {confirmation.roomsRequested}
              </p>
              <p className="small">
                <strong>Guests:</strong> {confirmation.adults} adult(s)
                {confirmation.childrenAges.length > 0
                  ? `, ${confirmation.childrenAges.length} child(ren) (ages ${confirmation.childrenAges.join(", ")})`
                  : ""}
                {confirmation.infants > 0
                  ? `, ${confirmation.infants} infant(s)`
                  : ""}
                {confirmation.extraBeds > 0
                  ? `, ${confirmation.extraBeds} extra bed(s)`
                  : ""}
              </p>
            </div>
            <div>
              <p className="small">
                <strong>Net subtotal:</strong>{" "}
                {formatMinorCurrency(
                  confirmation.subtotalNetMinor,
                  confirmation.currencyCode,
                  locale,
                )}
              </p>
              <p className="small">
                <strong>Taxes:</strong>{" "}
                {formatMinorCurrency(
                  confirmation.totalTaxMinor,
                  confirmation.currencyCode,
                  locale,
                )}
              </p>
              {BigInt(confirmation.discountMinor) > BigInt(0) && (
                <p className="small">
                  <strong>Promo discount:</strong> -
                  {formatMinorCurrency(
                    confirmation.discountMinor,
                    confirmation.currencyCode,
                    locale,
                  )}
                </p>
              )}
              <p>
                <strong>Grand Total:</strong>{" "}
                {formatMinorCurrency(
                  confirmation.grandTotalMinor,
                  confirmation.currencyCode,
                  locale,
                )}
              </p>
            </div>
          </div>
          <p className="small muted">{confirmation.paymentNote}</p>
          <p className="small muted">
            <strong>Cancellation Policy:</strong> {cancellationSummary}
          </p>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <button
              type="button"
              onClick={() => window.print()}
              className="button"
            >
              Print confirmation
            </button>
            <button
              type="button"
              className="button outline"
              onClick={() => {
                setConfirmation(null);
                setOffers([]);
                setSearchedOnce(false);
              }}
            >
              Start another search
            </button>
          </div>
        </section>
      ) : (
        <>
          {/* Step 1 — Interactive Search Form */}
          <section className="panel" aria-labelledby="be-search-heading">
            <h2 id="be-search-heading">
              1. Search dates, occupancy &amp; live availability
            </h2>
            <form onSubmit={searchAvailability} className="form">
              <div className="two">
                <label>
                  Check-in date
                  <input
                    type="date"
                    required
                    value={checkInDate}
                    onChange={(e) => {
                      const next = e.target.value;
                      setCheckInDate(next);
                      if (next >= checkOutDate) {
                        setCheckOutDate(addDaysIso(next, 1));
                      }
                    }}
                  />
                </label>
                <label>
                  Check-out date
                  <input
                    type="date"
                    required
                    value={checkOutDate}
                    onChange={(e) => setCheckOutDate(e.target.value)}
                  />
                </label>
              </div>

              <div className="two">
                <label>
                  Adults
                  <input
                    type="number"
                    min={1}
                    max={10}
                    value={adults}
                    onChange={(e) =>
                      setAdults(Math.max(1, Number(e.target.value) || 1))
                    }
                  />
                </label>
                <label>
                  Children
                  <input
                    type="number"
                    min={0}
                    max={6}
                    value={childrenCount}
                    onChange={(e) =>
                      handleChildrenCountChange(Number(e.target.value) || 0)
                    }
                  />
                </label>
              </div>

              {childrenCount > 0 && (
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))",
                    gap: 10,
                  }}
                >
                  {childAges.map((age, idx) => (
                    <label key={idx}>
                      Child {idx + 1} age (yrs)
                      <input
                        type="number"
                        min={0}
                        max={17}
                        value={age}
                        onChange={(e) =>
                          updateChildAge(idx, Number(e.target.value) || 0)
                        }
                      />
                    </label>
                  ))}
                </div>
              )}

              <div className="two">
                <label>
                  Infants
                  <input
                    type="number"
                    min={0}
                    max={4}
                    value={infants}
                    onChange={(e) =>
                      setInfants(Math.max(0, Number(e.target.value) || 0))
                    }
                  />
                </label>
                <label>
                  Extra beds
                  <input
                    type="number"
                    min={0}
                    max={4}
                    value={extraBeds}
                    onChange={(e) =>
                      setExtraBeds(Math.max(0, Number(e.target.value) || 0))
                    }
                  />
                </label>
              </div>

              <label>
                Rooms requested
                <input
                  type="number"
                  min={1}
                  max={10}
                  value={roomsRequested}
                  onChange={(e) =>
                    setRoomsRequested(Math.max(1, Number(e.target.value) || 1))
                  }
                />
              </label>

              <button type="submit" disabled={searching}>
                {searching
                  ? "Checking live availability…"
                  : "Check availability & rates"}
              </button>
              {searchError && (
                <p className="error" role="alert">
                  {searchError}
                </p>
              )}
            </form>
          </section>

          {/* Step 2 — Live Room & Rate Results */}
          {searchedOnce && !hold && (
            <section className="panel" aria-labelledby="be-results-heading">
              <h2 id="be-results-heading">
                2. Select room &amp; rate ({checkInDate} → {checkOutDate})
              </h2>
              {offers.length === 0 ? (
                <p className="muted">
                  No active rate plans found for this property. Configure room
                  categories and rate plans under Rates first.
                </p>
              ) : (
                <div style={{ display: "grid", gap: 14 }}>
                  {offers.map((offer) => {
                    const planPkgs = packagesByPlan.get(offer.plan.id) ?? [];
                    const totalGuests = adults + childAges.length;
                    const overCapacity =
                      totalGuests > offer.room.capacity + extraBeds ||
                      adults > offer.room.max_adults;
                    return (
                      <div
                        key={`${offer.room.id}-${offer.plan.id}`}
                        className="record"
                        style={{ display: "grid", gap: 8 }}
                      >
                        <div
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "flex-start",
                            flexWrap: "wrap",
                            gap: 10,
                          }}
                        >
                          <div>
                            <h3 style={{ margin: 0 }}>
                              {offer.room.name} — {offer.plan.name} (
                              {offer.plan.code})
                            </h3>
                            <p
                              className="small muted"
                              style={{ margin: "4px 0 0" }}
                            >
                              {offer.room.category_kind.replaceAll("_", " ")} ·
                              Meal plan:{" "}
                              {offer.plan.meal_plan.replaceAll("_", " ")} ·
                              Basis:{" "}
                              {(
                                offer.plan.pricing_basis ?? "per_room"
                              ).replaceAll("_", " ")}{" "}
                              · Max {offer.room.capacity} guests
                            </p>
                          </div>
                          <div style={{ textAlign: "right" }}>
                            <strong style={{ fontSize: "1.15rem" }}>
                              {formatMinorCurrency(
                                offer.quote.grandTotalMinor,
                                settlementCurrency,
                                locale,
                              )}
                            </strong>
                            <p className="small muted" style={{ margin: 0 }}>
                              {offer.quote.nights} night(s) · Net{" "}
                              {formatMinorCurrency(
                                offer.quote.subtotalNetMinor,
                                settlementCurrency,
                                locale,
                              )}{" "}
                              + Tax{" "}
                              {formatMinorCurrency(
                                offer.quote.totalTaxMinor,
                                settlementCurrency,
                                locale,
                              )}
                            </p>
                          </div>
                        </div>

                        {planPkgs.length > 0 && (
                          <label className="small">
                            Optional package add-on
                            <select
                              value={selectedPackageByPlan[offer.plan.id] ?? ""}
                              onChange={(e) => {
                                setSelectedPackageByPlan((prev) => ({
                                  ...prev,
                                  [offer.plan.id]: e.target.value,
                                }));
                              }}
                            >
                              <option value="">Room &amp; rate only</option>
                              {planPkgs.map((pk) => (
                                <option key={pk.id} value={pk.id}>
                                  {pk.name} ({pk.code})
                                </option>
                              ))}
                            </select>
                          </label>
                        )}

                        {offer.quote.nightlyBreakdown.length > 0 && (
                          <div
                            className="table-wrap"
                            tabIndex={0}
                            role="region"
                            aria-label={`Nightly price breakdown for ${offer.room.name} ${offer.plan.code}`}
                          >
                            <table>
                              <thead>
                                <tr>
                                  <th>Night</th>
                                  <th>Room Rate</th>
                                  <th>Guest / Child / Bed Fees</th>
                                  <th>Taxes</th>
                                  <th>Night Total</th>
                                </tr>
                              </thead>
                              <tbody>
                                {offer.quote.nightlyBreakdown.map((nb) => {
                                  const nightTax =
                                    BigInt(nb.taxExclusiveMinor) +
                                    BigInt(nb.taxInclusiveMinor);
                                  return (
                                    <tr key={nb.stayDate}>
                                      <td>{nb.stayDate}</td>
                                      <td>
                                        {formatMinorCurrency(
                                          nb.roomRateMinor,
                                          settlementCurrency,
                                          locale,
                                        )}
                                      </td>
                                      <td>
                                        {formatMinorCurrency(
                                          nb.guestFeesMinor,
                                          settlementCurrency,
                                          locale,
                                        )}
                                      </td>
                                      <td>
                                        {formatMinorCurrency(
                                          nightTax,
                                          settlementCurrency,
                                          locale,
                                        )}
                                      </td>
                                      <td>
                                        {formatMinorCurrency(
                                          nb.nightTotalMinor,
                                          settlementCurrency,
                                          locale,
                                        )}
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        )}

                        {overCapacity ? (
                          <p className="error small">
                            Requested occupancy exceeds this room
                            category&apos;s configured capacity (
                            {offer.room.capacity} + {extraBeds} extra bed).
                          </p>
                        ) : !offer.quote.eligible ? (
                          <p className="error small">
                            Unavailable for selected dates:{" "}
                            {offer.quote.denialReasons.join(", ")}
                          </p>
                        ) : (
                          <button
                            type="button"
                            disabled={busyAction}
                            onClick={() => holdSelectedOffer(offer)}
                          >
                            Hold room ({property.defaultHoldTtlMinutes} min)
                            &amp; continue
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
              {checkoutError && (
                <p className="error" role="alert">
                  {checkoutError}
                </p>
              )}
            </section>
          )}

          {/* Step 3 — Active 15-Min Atomic Hold, Promo Code & Guest Checkout */}
          {hold && (
            <section className="panel" aria-labelledby="be-checkout-heading">
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: 8,
                }}
              >
                <h2 id="be-checkout-heading" style={{ margin: 0 }}>
                  3. Guest details &amp; booking checkout
                </h2>
                <span className="badge teal" role="status">
                  Inventory held · {countdownLabel} remaining
                </span>
              </div>

              <div className="record" style={{ marginTop: 12 }}>
                <p style={{ margin: 0 }}>
                  <strong>{hold.offer.room.name}</strong> ·{" "}
                  {hold.offer.plan.name} × {roomsRequested} room(s) ·{" "}
                  {checkInDate} → {checkOutDate} ({hold.offer.quote.nights}{" "}
                  night(s))
                </p>
                <p className="small muted" style={{ margin: "4px 0 0" }}>
                  Guests: {adults} adult(s)
                  {childAges.length
                    ? `, ${childAges.length} child(ren) (ages ${childAges.join(", ")})`
                    : ""}
                  {infants ? `, ${infants} infant(s)` : ""}
                  {extraBeds ? `, ${extraBeds} extra bed(s)` : ""}
                </p>
                <p style={{ margin: "8px 0 0" }}>
                  Total payable:{" "}
                  <strong>
                    {formatMinorCurrency(
                      discountedTotalMinor,
                      settlementCurrency,
                      locale,
                    )}
                  </strong>{" "}
                  {advanceDepositPercent > 0 && (
                    <span className="small muted">
                      · Required advance deposit ({advanceDepositPercent}%):{" "}
                      <strong>
                        {formatMinorCurrency(
                          requiredDepositMinor,
                          settlementCurrency,
                          locale,
                        )}
                      </strong>
                    </span>
                  )}
                </p>
                <div
                  style={{
                    display: "flex",
                    gap: 8,
                    marginTop: 10,
                    flexWrap: "wrap",
                    alignItems: "flex-end",
                  }}
                >
                  <label style={{ flex: "1 1 180px" }}>
                    Promo or voucher code (optional)
                    <input
                      value={promoInput}
                      onChange={(e) =>
                        setPromoInput(e.target.value.toUpperCase())
                      }
                      placeholder="WELCOME10"
                    />
                  </label>
                  <button
                    type="button"
                    className="button outline"
                    disabled={busyAction || !promoInput.trim()}
                    onClick={applyPromoCode}
                  >
                    Apply promo
                  </button>
                  <button
                    type="button"
                    className="button outline"
                    disabled={busyAction}
                    onClick={releaseActiveHold}
                  >
                    Release hold &amp; change room
                  </button>
                </div>
                {promoMsg && (
                  <p
                    className={promoError ? "error small" : "success small"}
                    role={promoError ? "alert" : "status"}
                  >
                    {promoMsg}
                  </p>
                )}
              </div>

              <form
                onSubmit={confirmBooking}
                className="form"
                style={{ marginTop: 14 }}
              >
                <div className="two">
                  <label>
                    Guest first name
                    <input
                      required
                      value={firstName}
                      onChange={(e) => setFirstName(e.target.value)}
                      placeholder="Ananya"
                    />
                  </label>
                  <label>
                    Guest last name
                    <input
                      required
                      value={lastName}
                      onChange={(e) => setLastName(e.target.value)}
                      placeholder="Rao"
                    />
                  </label>
                </div>
                <div className="two">
                  <label>
                    Guest email
                    <input
                      type="email"
                      required
                      value={guestEmail}
                      onChange={(e) => setGuestEmail(e.target.value)}
                      placeholder="guest@example.com"
                    />
                  </label>
                  <label>
                    Guest phone
                    <input
                      value={guestPhone}
                      onChange={(e) => setGuestPhone(e.target.value)}
                      placeholder="+91 9876543210"
                    />
                  </label>
                </div>
                <label>
                  Special requests (arrival time, crib, dietary notes)
                  <textarea
                    rows={2}
                    value={specialRequests}
                    onChange={(e) => setSpecialRequests(e.target.value)}
                  />
                </label>
                <label>
                  Payment method (Sandbox / Manual Property Only — Live PSP
                  Disabled)
                  <select
                    value={paymentOption}
                    onChange={(e) =>
                      setPaymentOption(
                        e.target.value as "advance_manual" | "pay_at_property",
                      )
                    }
                  >
                    <option value="advance_manual">
                      Record {advanceDepositPercent}% advance deposit (Sandbox /
                      Manual Property)
                    </option>
                    <option value="pay_at_property">
                      Pay full balance at property
                    </option>
                  </select>
                </label>

                <div className="small muted">
                  <p style={{ margin: "0 0 4px" }}>
                    <strong>Cancellation policy:</strong> {cancellationSummary}
                  </p>
                  <p style={{ margin: 0 }}>
                    Check-in from {property.checkInTime} · Check-out by{" "}
                    {property.checkOutTime}
                  </p>
                </div>

                <label
                  style={{ display: "flex", alignItems: "center", gap: 8 }}
                >
                  <input
                    type="checkbox"
                    checked={acceptTerms}
                    onChange={(e) => setAcceptTerms(e.target.checked)}
                    style={{ width: "auto" }}
                  />
                  <span>
                    I accept the property&apos;s cancellation policy and house
                    rules.
                  </span>
                </label>
                <label
                  style={{ display: "flex", alignItems: "center", gap: 8 }}
                >
                  <input
                    type="checkbox"
                    checked={acceptPrivacy}
                    onChange={(e) => setAcceptPrivacy(e.target.checked)}
                    style={{ width: "auto" }}
                  />
                  <span>
                    I consent to guest data processing for this reservation.
                  </span>
                </label>
                <label
                  style={{ display: "flex", alignItems: "center", gap: 8 }}
                >
                  <input
                    type="checkbox"
                    checked={marketingOptIn}
                    onChange={(e) => setMarketingOptIn(e.target.checked)}
                    style={{ width: "auto" }}
                  />
                  <span>
                    Send me exclusive property offers and loyalty updates
                    (optional).
                  </span>
                </label>

                <button
                  type="submit"
                  disabled={busyAction || secondsLeft === 0}
                >
                  {busyAction ? "Confirming booking…" : "Confirm booking"}
                </button>
                {checkoutError && (
                  <p className="error" role="alert">
                    {checkoutError}
                  </p>
                )}
              </form>
            </section>
          )}
        </>
      )}

      {/* Hotel Website Embed Snippet (hidden inside embed mode) */}
      {!embedMode && (
        <section className="panel" aria-labelledby="be-embed-heading">
          <h2 id="be-embed-heading">Hotel website embed snippet (?embed=1)</h2>
          <p className="small muted">
            Preview compact widget mode at{" "}
            <code>/book/{property.id}?embed=1</code>. Cross-origin iframe
            allowlisting activates once the Booking Engine module passes
            commercial release approval.
          </p>
          <textarea
            readOnly
            aria-label="Booking widget iframe embed code"
            rows={3}
            value={embedSnippet}
          />
          <button
            type="button"
            className="button outline"
            style={{ marginTop: 8 }}
            onClick={copyEmbedCode}
          >
            {embedCopied ? "Copied embed code" : "Copy embed snippet"}
          </button>
        </section>
      )}
    </div>
  );
}
