"use client";
import {
  containsCardData,
  guardedWorkspaceResource,
} from "../lib/card-boundary";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { formatMinorCurrency } from "../lib/global/currency";

type RoomOption = { id: string; name: string };
type RatePlanOption = {
  id: string;
  code: string;
  name: string;
  room_type_id: string;
  base_rate_minor: string;
};
type GuestOption = {
  id: string;
  full_name: string;
  email: string | null;
  phone: string | null;
  vip_tier: string;
};
type UnitOption = {
  id: string;
  unit_code: string;
  name: string;
  room_type_name: string;
  housekeeping_status?: string;
};
type ReservationRow = {
  id: string;
  confirmation_code: string;
  guest_name: string;
  booking_source: string;
  stay_type: string;
  status: string;
  payment_status: string;
  channel_sync_status: string;
  check_in_iso: string;
  check_out_iso: string;
  currency_code: string;
  quoted_total_minor: string;
};
type FolioRow = {
  id: string;
  folio_number: string;
  reservation_id: string | null;
  currency_code: string;
  settlement_currency_code: string;
  status: string;
  total_charges_minor: string;
  total_taxes_minor: string;
  total_payments_minor: string;
  balance_minor: string;
};
type GroupRow = {
  id: string;
  group_code: string;
  name: string;
  status: string;
  arrival_iso: string;
  departure_iso: string;
  contracted_rooms: number;
  picked_up_rooms: number;
};

async function postWorkspace(
  resource: string,
  payload: Record<string, unknown>,
) {
  if (guardedWorkspaceResource(resource) && containsCardData(payload))
    throw new Error("Remove payment card details before saving.");
  const res = await fetch(`/api/workspace/${resource}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Request failed");
  return data;
}

function makeIdempotencyKey() {
  return `ui-res-${globalThis.crypto.randomUUID()}`;
}

export function S2GuestWorkbench({
  propertyId,
  currencyCode,
  guests,
  templates,
  cards,
  promos,
}: {
  propertyId: string;
  currencyCode: string;
  guests: GuestOption[];
  templates: Array<{ id: string; name: string; locale: string }>;
  cards: Array<{
    id: string;
    reservation_ref: string | null;
    signed_by_name: string | null;
    business_date_iso: string;
  }>;
  promos: Array<{
    id: string;
    code: string;
    kind: string;
    name: string;
    discount_type: string;
    discount_value: string;
    currency_code: string;
    used_count: number;
  }>;
}) {
  const router = useRouter();
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [guestEmail, setGuestEmail] = useState("");
  const [guestPhone, setGuestPhone] = useState("");
  const [privacyConsent, setPrivacyConsent] = useState(true);
  const [marketingConsent, setMarketingConsent] = useState(false);

  const [promoCode, setPromoCode] = useState("");
  const [promoName, setPromoName] = useState("");
  const [promoKind, setPromoKind] = useState("promo");
  const [promoValue, setPromoValue] = useState("1000");

  const [tplName, setTplName] = useState("Standard Check-in Card");
  const [regGuestId, setRegGuestId] = useState(guests[0]?.id ?? "");
  const [regSignedBy, setRegSignedBy] = useState("");
  const [regIdLast4, setRegIdLast4] = useState("4821");

  const [statusMsg, setStatusMsg] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [busy, setBusy] = useState(false);

  const effectiveRegGuestId = regGuestId || guests[0]?.id || "";

  async function handleCreateGuest(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrorMsg("");
    setStatusMsg("");
    try {
      await postWorkspace("guests", {
        propertyId,
        firstName,
        lastName,
        email: guestEmail || null,
        phone: guestPhone || null,
        consents: [
          {
            consentType: "privacy_policy",
            granted: privacyConsent,
            sourceChannel: "front_desk",
            policyVersion: "2026.1",
          },
          {
            consentType: "marketing_email",
            granted: marketingConsent,
            sourceChannel: "front_desk",
            policyVersion: "2026.1",
          },
        ],
      });
      setFirstName("");
      setLastName("");
      setGuestEmail("");
      setGuestPhone("");
      setStatusMsg("Guest profile and append-only consent entries saved.");
      router.refresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to save guest");
    } finally {
      setBusy(false);
    }
  }

  async function handleCreatePromo(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrorMsg("");
    setStatusMsg("");
    try {
      await postWorkspace("promo-codes", {
        propertyId,
        code: promoCode,
        kind: promoKind,
        name: promoName,
        discountType: "percent_bps",
        discountValue: promoValue,
        currencyCode,
        validFrom: "2026-01-01",
        validTo: "2027-12-31",
      });
      setPromoCode("");
      setPromoName("");
      setStatusMsg("Promo / voucher code created.");
      router.refresh();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Failed to create promo code",
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateTemplate(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrorMsg("");
    setStatusMsg("");
    try {
      await postWorkspace("registration-templates", {
        propertyId,
        name: tplName,
        locale: "en",
        isDefault: true,
        fields: [
          {
            key: "id_last4",
            label: "ID Last 4 Digits",
            type: "text",
            required: true,
          },
        ],
        termsText: "Property check-in policies apply.",
      });
      setStatusMsg("Registration card template saved.");
      router.refresh();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Failed to save template",
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleCaptureCard(e: React.FormEvent) {
    e.preventDefault();
    if (!effectiveRegGuestId) {
      setErrorMsg("Create a guest profile first.");
      return;
    }
    setBusy(true);
    setErrorMsg("");
    setStatusMsg("");
    try {
      await postWorkspace("registration-cards", {
        propertyId,
        guestId: effectiveRegGuestId,
        templateId: templates[0]?.id ?? null,
        formValues: { id_last4: regIdLast4 },
        signedByName: regSignedBy || "Guest Signature",
      });
      setRegSignedBy("");
      setStatusMsg("Printable guest registration card captured.");
      router.refresh();
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Failed to capture registration card",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack-lg">
      {statusMsg && <p className="notice ok">{statusMsg}</p>}
      {errorMsg && <p className="notice err">{errorMsg}</p>}

      <div className="panel">
        <div className="panel-head">
          <h2>Create guest profile &amp; capture consent (D-07)</h2>
          <p className="muted">
            Organization-scoped CRM with normalized email/phone deduplication
            and an append-only privacy consent ledger.
          </p>
        </div>
        <form className="form-grid" onSubmit={handleCreateGuest}>
          <div className="field">
            <label htmlFor="s2-guest-first">Guest first name</label>
            <input
              id="s2-guest-first"
              required
              value={firstName}
              onChange={(e) => setFirstName(e.target.value)}
              placeholder="Clara"
            />
          </div>
          <div className="field">
            <label htmlFor="s2-guest-last">Guest last name</label>
            <input
              id="s2-guest-last"
              value={lastName}
              onChange={(e) => setLastName(e.target.value)}
              placeholder="Bennett"
            />
          </div>
          <div className="field">
            <label htmlFor="s2-guest-email">Guest email</label>
            <input
              id="s2-guest-email"
              type="email"
              value={guestEmail}
              onChange={(e) => setGuestEmail(e.target.value)}
              placeholder="clara@example.test"
            />
          </div>
          <div className="field">
            <label htmlFor="s2-guest-phone">Guest phone</label>
            <input
              id="s2-guest-phone"
              value={guestPhone}
              onChange={(e) => setGuestPhone(e.target.value)}
              placeholder="+44 20 7946 0958"
            />
          </div>
          <div className="field">
            <label htmlFor="s2-consent-privacy">
              <input
                id="s2-consent-privacy"
                type="checkbox"
                checked={privacyConsent}
                onChange={(e) => setPrivacyConsent(e.target.checked)}
              />{" "}
              Privacy policy consent granted
            </label>
          </div>
          <div className="field">
            <label htmlFor="s2-consent-mkt">
              <input
                id="s2-consent-mkt"
                type="checkbox"
                checked={marketingConsent}
                onChange={(e) => setMarketingConsent(e.target.checked)}
              />{" "}
              Marketing email opt-in
            </label>
          </div>
          <div className="field">
            <button type="submit" className="btn primary" disabled={busy}>
              Save guest profile
            </button>
          </div>
        </form>
      </div>

      <div className="panel">
        <div className="panel-head">
          <h2>Guest directory ({guests.length})</h2>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Guest</th>
                <th>Email</th>
                <th>Phone</th>
                <th>VIP Tier</th>
              </tr>
            </thead>
            <tbody>
              {guests.length === 0 ? (
                <tr>
                  <td colSpan={4} className="muted">
                    No guests yet.
                  </td>
                </tr>
              ) : (
                guests.map((g) => (
                  <tr key={g.id}>
                    <td>{g.full_name}</td>
                    <td>{g.email ?? "—"}</td>
                    <td>{g.phone ?? "—"}</td>
                    <td>{g.vip_tier}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="panel">
        <div className="panel-head">
          <h2>Registration cards (D-12)</h2>
          <p className="muted">
            Configure property registration forms and capture printable guest
            registration snapshots.
          </p>
        </div>
        <form className="form-grid" onSubmit={handleCreateTemplate}>
          <div className="field">
            <label htmlFor="s2-reg-tpl-name">Template name</label>
            <input
              id="s2-reg-tpl-name"
              required
              value={tplName}
              onChange={(e) => setTplName(e.target.value)}
            />
          </div>
          <div className="field">
            <button type="submit" className="btn" disabled={busy}>
              Save registration template
            </button>
          </div>
        </form>
        <form className="form-grid" onSubmit={handleCaptureCard}>
          <div className="field">
            <label htmlFor="s2-reg-guest">Select guest for card</label>
            <select
              id="s2-reg-guest"
              value={effectiveRegGuestId}
              onChange={(e) => setRegGuestId(e.target.value)}
            >
              {guests.length === 0 ? (
                <option value="">No guests</option>
              ) : (
                guests.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.full_name}
                  </option>
                ))
              )}
            </select>
          </div>
          <div className="field">
            <label htmlFor="s2-reg-id4">ID Last 4 Digits</label>
            <input
              id="s2-reg-id4"
              required
              value={regIdLast4}
              onChange={(e) => setRegIdLast4(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="s2-reg-sign">Signed by name</label>
            <input
              id="s2-reg-sign"
              required
              value={regSignedBy}
              onChange={(e) => setRegSignedBy(e.target.value)}
              placeholder="Clara Bennett"
            />
          </div>
          <div className="field">
            <button type="submit" className="btn primary" disabled={busy}>
              Capture registration card
            </button>
          </div>
        </form>
        {cards.length > 0 && (
          <p className="muted">
            Captured printable registration cards: {cards.length} (latest signed
            by {cards[0].signed_by_name ?? "Unsigned"} on{" "}
            {cards[0].business_date_iso})
          </p>
        )}
      </div>

      <div className="panel">
        <div className="panel-head">
          <h2>Promo, voucher, gift card &amp; referral codes (C-04, C-12)</h2>
        </div>
        <form className="form-grid" onSubmit={handleCreatePromo}>
          <div className="field">
            <label htmlFor="s2-promo-code">Promo code</label>
            <input
              id="s2-promo-code"
              required
              value={promoCode}
              onChange={(e) => setPromoCode(e.target.value)}
              placeholder="WELCOME10"
            />
          </div>
          <div className="field">
            <label htmlFor="s2-promo-name">Promotion name</label>
            <input
              id="s2-promo-name"
              required
              value={promoName}
              onChange={(e) => setPromoName(e.target.value)}
              placeholder="Direct Welcome 10%"
            />
          </div>
          <div className="field">
            <label htmlFor="s2-promo-kind">Code kind</label>
            <select
              id="s2-promo-kind"
              value={promoKind}
              onChange={(e) => setPromoKind(e.target.value)}
            >
              <option value="promo">Promo</option>
              <option value="voucher">Voucher</option>
              <option value="gift_card">Gift Card</option>
              <option value="referral">Referral</option>
              <option value="member_rate">Member Rate</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="s2-promo-bps">
              Discount (bps, e.g. 1000 = 10%)
            </label>
            <input
              id="s2-promo-bps"
              type="number"
              required
              value={promoValue}
              onChange={(e) => setPromoValue(e.target.value)}
            />
          </div>
          <div className="field">
            <button type="submit" className="btn primary" disabled={busy}>
              Create promo code
            </button>
          </div>
        </form>
        {promos.length > 0 && (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Code</th>
                  <th>Kind</th>
                  <th>Name</th>
                  <th>Currency</th>
                  <th>Uses</th>
                </tr>
              </thead>
              <tbody>
                {promos.map((p) => (
                  <tr key={p.id}>
                    <td>{p.code}</td>
                    <td>{p.kind}</td>
                    <td>{p.name}</td>
                    <td>{p.currency_code}</td>
                    <td>{p.used_count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

export function S2ReservationWorkbench({
  propertyId,
  propertyName,
  currencyCode,
  locale,
  rooms,
  ratePlans,
  guests,
  reservations,
  folios,
}: {
  propertyId: string;
  propertyName: string;
  currencyCode: string;
  locale: string;
  rooms: RoomOption[];
  ratePlans: RatePlanOption[];
  guests: GuestOption[];
  reservations: ReservationRow[];
  folios: FolioRow[];
}) {
  const router = useRouter();
  const [guestId, setGuestId] = useState(guests[0]?.id ?? "");
  const [roomTypeId, setRoomTypeId] = useState(rooms[0]?.id ?? "");
  const [ratePlanId, setRatePlanId] = useState(ratePlans[0]?.id ?? "");
  const [bookingSource, setBookingSource] = useState("direct_web");
  const [stayType, setStayType] = useState("overnight");
  const [checkInDate, setCheckInDate] = useState("2026-12-26");
  const [checkOutDate, setCheckOutDate] = useState("2026-12-28");
  const [confirmImmediately, setConfirmImmediately] = useState(true);
  const [statusMsg, setStatusMsg] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [busy, setBusy] = useState(false);

  const effectiveGuestId = guestId || guests[0]?.id || "";
  const effectiveRoomTypeId = roomTypeId || rooms[0]?.id || "";
  const matchingPlans = ratePlans.filter(
    (rp) => rp.room_type_id === effectiveRoomTypeId,
  );
  const effectiveRatePlanId =
    matchingPlans.find((p) => p.id === ratePlanId)?.id ??
    matchingPlans[0]?.id ??
    "";

  async function handleCreateReservation(e: React.FormEvent) {
    e.preventDefault();
    if (!effectiveGuestId || !effectiveRoomTypeId) {
      setErrorMsg("Create at least one guest and room category first.");
      return;
    }
    setBusy(true);
    setErrorMsg("");
    setStatusMsg("");
    try {
      const idem = makeIdempotencyKey();
      const res = await postWorkspace("reservations", {
        propertyId,
        primaryGuestId: effectiveGuestId,
        bookingSource,
        stayType,
        idempotencyKey: idem,
        confirmImmediately,
        rooms: [
          {
            roomTypeId: effectiveRoomTypeId,
            ratePlanId: effectiveRatePlanId || null,
            checkInDate,
            checkOutDate,
            adults: 2,
          },
        ],
      });
      const code = res.record?.reservation?.confirmation_code ?? "";
      setStatusMsg(
        `Reservation ${code} created via canonical inventory ledger.`,
      );
      router.refresh();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Failed to create reservation",
      );
    } finally {
      setBusy(false);
    }
  }

  async function runAction(
    resource: string,
    reservationId: string,
    label: string,
  ) {
    setBusy(true);
    setErrorMsg("");
    setStatusMsg("");
    try {
      await postWorkspace(resource, { propertyId, reservationId });
      setStatusMsg(`${label} completed.`);
      router.refresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : `${label} failed`);
    } finally {
      setBusy(false);
    }
  }

  const widgetSnippet = `<iframe src="/book/${propertyId}?utm_source=website&utm_medium=widget" title="Book ${propertyName}" style="width:100%;min-height:680px;border:0"></iframe>`;

  return (
    <div className="stack-lg">
      {statusMsg && <p className="notice ok">{statusMsg}</p>}
      {errorMsg && <p className="notice err">{errorMsg}</p>}

      <div className="panel">
        <div className="panel-head">
          <h2>New reservation (D-01, D-02, D-03, C-03)</h2>
          <p className="muted">
            Revalidates S1B quotes, acquires deadlock-free atomic holds across
            shared/exclusive inventory, and records immutable booking source.
          </p>
        </div>
        <form className="form-grid" onSubmit={handleCreateReservation}>
          <div className="field">
            <label htmlFor="s2-res-guest">Primary guest</label>
            <select
              id="s2-res-guest"
              value={effectiveGuestId}
              onChange={(e) => setGuestId(e.target.value)}
            >
              {guests.length === 0 ? (
                <option value="">No guests yet</option>
              ) : (
                guests.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.full_name}
                  </option>
                ))
              )}
            </select>
          </div>
          <div className="field">
            <label htmlFor="s2-res-room">Room category</label>
            <select
              id="s2-res-room"
              value={effectiveRoomTypeId}
              onChange={(e) => setRoomTypeId(e.target.value)}
            >
              {rooms.length === 0 ? (
                <option value="">No categories</option>
              ) : (
                rooms.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))
              )}
            </select>
          </div>
          <div className="field">
            <label htmlFor="s2-res-plan">Rate plan (optional)</label>
            <select
              id="s2-res-plan"
              value={effectiveRatePlanId}
              onChange={(e) => setRatePlanId(e.target.value)}
            >
              <option value="">Default active plan</option>
              {matchingPlans.map((rp) => (
                <option key={rp.id} value={rp.id}>
                  {rp.code} — {rp.name}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="s2-res-source">Booking source</label>
            <select
              id="s2-res-source"
              value={bookingSource}
              onChange={(e) => setBookingSource(e.target.value)}
            >
              <option value="direct_web">Direct Web</option>
              <option value="direct_widget">Direct Widget</option>
              <option value="walk_in">Walk-in</option>
              <option value="phone">Phone</option>
              <option value="corporate">Corporate</option>
              <option value="travel_agent">Travel Agent</option>
              <option value="group">Group</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="s2-res-staytype">Stay type</label>
            <select
              id="s2-res-staytype"
              value={stayType}
              onChange={(e) => setStayType(e.target.value)}
            >
              <option value="overnight">Overnight</option>
              <option value="day_use">Day-use</option>
              <option value="hourly">Hourly</option>
              <option value="long_stay">Long stay</option>
              <option value="complimentary">Complimentary</option>
              <option value="house_use">House use</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="s2-res-ci">Check-in date</label>
            <input
              id="s2-res-ci"
              type="date"
              required
              value={checkInDate}
              onChange={(e) => setCheckInDate(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="s2-res-co">Check-out date</label>
            <input
              id="s2-res-co"
              type="date"
              required
              value={checkOutDate}
              onChange={(e) => setCheckOutDate(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="s2-res-confirm">
              <input
                id="s2-res-confirm"
                type="checkbox"
                checked={confirmImmediately}
                onChange={(e) => setConfirmImmediately(e.target.checked)}
              />{" "}
              Commit inventory immediately (Confirmed)
            </label>
          </div>
          <div className="field">
            <button type="submit" className="btn primary" disabled={busy}>
              Create reservation
            </button>
          </div>
        </form>
      </div>

      <div className="panel">
        <div className="panel-head">
          <h2>Reservation diary &amp; lifecycle ({reservations.length})</h2>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Ref</th>
                <th>Guest</th>
                <th>Dates</th>
                <th>Source / Stay</th>
                <th>Status</th>
                <th>Payment</th>
                <th>Total</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {reservations.length === 0 ? (
                <tr>
                  <td colSpan={8} className="muted">
                    No reservations yet.
                  </td>
                </tr>
              ) : (
                reservations.map((r) => (
                  <tr key={r.id}>
                    <td>{r.confirmation_code}</td>
                    <td>{r.guest_name}</td>
                    <td>
                      {r.check_in_iso} → {r.check_out_iso}
                    </td>
                    <td>
                      {r.booking_source} · {r.stay_type}
                    </td>
                    <td>{r.status}</td>
                    <td>{r.payment_status}</td>
                    <td>
                      {formatMinorCurrency(
                        BigInt(r.quoted_total_minor || "0"),
                        r.currency_code || currencyCode,
                        locale,
                      )}
                    </td>
                    <td>
                      <div className="inline-actions">
                        {r.status === "held" && (
                          <button
                            type="button"
                            className="btn"
                            disabled={busy}
                            onClick={() =>
                              runAction(
                                "reservations-confirm",
                                r.id,
                                `Confirm ${r.confirmation_code}`,
                              )
                            }
                          >
                            Confirm
                          </button>
                        )}
                        {r.status === "confirmed" && (
                          <button
                            type="button"
                            className="btn primary"
                            disabled={busy}
                            onClick={() =>
                              runAction(
                                "reservations-check-in",
                                r.id,
                                `Check-in ${r.confirmation_code}`,
                              )
                            }
                          >
                            Check in
                          </button>
                        )}
                        {r.status === "in_house" && (
                          <button
                            type="button"
                            className="btn primary"
                            disabled={busy}
                            onClick={() =>
                              runAction(
                                "reservations-check-out",
                                r.id,
                                `Check-out ${r.confirmation_code}`,
                              )
                            }
                          >
                            Check out
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn"
                          disabled={busy}
                          onClick={() =>
                            runAction(
                              "folios-open",
                              r.id,
                              `Open folio for ${r.confirmation_code}`,
                            )
                          }
                        >
                          Open folio
                        </button>
                        {(r.status === "held" || r.status === "confirmed") && (
                          <button
                            type="button"
                            className="btn"
                            disabled={busy}
                            onClick={() =>
                              runAction(
                                "reservations-cancel",
                                r.id,
                                `Cancel ${r.confirmation_code}`,
                              )
                            }
                          >
                            Cancel
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="panel">
        <div className="panel-head">
          <h2>Folios &amp; payment boundary ({folios.length})</h2>
          <p className="muted">
            Append-only financial postings in settlement currency {currencyCode}
            . Live external PSP charges remain disabled until separate provider
            approval (D-012).
          </p>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Folio #</th>
                <th>Status</th>
                <th>Charges</th>
                <th>Taxes</th>
                <th>Payments</th>
                <th>Balance</th>
              </tr>
            </thead>
            <tbody>
              {folios.length === 0 ? (
                <tr>
                  <td colSpan={6} className="muted">
                    No folios opened yet.
                  </td>
                </tr>
              ) : (
                folios.map((f) => (
                  <tr key={f.id}>
                    <td>{f.folio_number}</td>
                    <td>{f.status}</td>
                    <td>
                      {formatMinorCurrency(
                        BigInt(f.total_charges_minor || "0"),
                        f.currency_code,
                        locale,
                      )}
                    </td>
                    <td>
                      {formatMinorCurrency(
                        BigInt(f.total_taxes_minor || "0"),
                        f.currency_code,
                        locale,
                      )}
                    </td>
                    <td>
                      {formatMinorCurrency(
                        BigInt(f.total_payments_minor || "0"),
                        f.currency_code,
                        locale,
                      )}
                    </td>
                    <td>
                      {formatMinorCurrency(
                        BigInt(f.balance_minor || "0"),
                        f.currency_code,
                        locale,
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="panel">
        <div className="panel-head">
          <h2>Direct Booking Engine &amp; embeddable widget</h2>
          <p className="muted">
            Interactive guest booking engine with pay-at-property and sandbox
            checkout. Online payment gateways remain disabled until certified.
          </p>
        </div>
        <p>
          <a
            className="btn primary"
            href={`/book/${propertyId}?utm_source=workspace&utm_campaign=direct`}
          >
            Open Direct Booking Engine
          </a>
        </p>
        <div className="field">
          <label htmlFor="s2-widget-snippet">Embeddable widget snippet</label>
          <textarea
            id="s2-widget-snippet"
            readOnly
            rows={2}
            value={widgetSnippet}
          />
        </div>
      </div>
    </div>
  );
}

export function S2FrontDeskWorkbench({
  propertyId,
  businessDate,
  currencyCode,
  units,
  groups,
  shiftsCount,
  nightAuditsCount,
}: {
  propertyId: string;
  businessDate: string;
  currencyCode: string;
  units: UnitOption[];
  groups: GroupRow[];
  shiftsCount: number;
  nightAuditsCount: number;
}) {
  const router = useRouter();
  const [groupCode, setGroupCode] = useState("");
  const [groupName, setGroupName] = useState("");
  const [arrivalDate, setArrivalDate] = useState("2026-12-27");
  const [departureDate, setDepartureDate] = useState("2026-12-29");
  const [contractedRooms, setContractedRooms] = useState("5");
  const [statusMsg, setStatusMsg] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [busy, setBusy] = useState(false);

  async function setHousekeeping(
    unitId: string,
    status: "inspected" | "clean" | "dirty",
  ) {
    setBusy(true);
    setErrorMsg("");
    setStatusMsg("");
    try {
      await postWorkspace("unit-housekeeping", { propertyId, unitId, status });
      setStatusMsg(`Housekeeping status updated to ${status}.`);
      router.refresh();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Failed to update housekeeping",
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateGroup(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrorMsg("");
    setStatusMsg("");
    try {
      await postWorkspace("group-bookings", {
        propertyId,
        groupCode,
        name: groupName,
        arrivalDate,
        departureDate,
        contractedRooms: Number(contractedRooms),
      });
      setGroupCode("");
      setGroupName("");
      setStatusMsg("Group booking block created.");
      router.refresh();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Failed to create group block",
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleOpenShift() {
    setBusy(true);
    setErrorMsg("");
    setStatusMsg("");
    try {
      await postWorkspace("front-desk-shift-open", {
        propertyId,
        shiftLabel: "day",
        openingCashMinor: 10000,
        handoverNotes: "Front desk shift opened",
      });
      setStatusMsg("Front-desk shift opened.");
      router.refresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to open shift");
    } finally {
      setBusy(false);
    }
  }

  async function handleNightAudit() {
    setBusy(true);
    setErrorMsg("");
    setStatusMsg("");
    try {
      const res = await postWorkspace("night-audit-close", {
        propertyId,
        markOverdueNoShows: false,
      });
      const nextDate = res.record?.next_business_date ?? "next day";
      setStatusMsg(
        `Immutable night audit day-close completed. Business date rolled forward to ${nextDate}.`,
      );
      router.refresh();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Night audit day-close failed",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack-lg">
      {statusMsg && <p className="notice ok">{statusMsg}</p>}
      {errorMsg && <p className="notice err">{errorMsg}</p>}

      <div className="panel">
        <div className="panel-head">
          <h2>Housekeeping unit readiness (D-05)</h2>
          <p className="muted">
            Check-in room assignment prioritizes inspected and clean units and
            guards dirty units unless overridden.
          </p>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Unit</th>
                <th>Category</th>
                <th>Status</th>
                <th>Update</th>
              </tr>
            </thead>
            <tbody>
              {units.length === 0 ? (
                <tr>
                  <td colSpan={4} className="muted">
                    No physical inventory units configured yet.
                  </td>
                </tr>
              ) : (
                units.map((u) => (
                  <tr key={u.id}>
                    <td>
                      {u.unit_code} ({u.name})
                    </td>
                    <td>{u.room_type_name}</td>
                    <td>{u.housekeeping_status ?? "inspected"}</td>
                    <td>
                      <div className="inline-actions">
                        {(["inspected", "clean", "dirty"] as const).map(
                          (st) => (
                            <button
                              key={st}
                              type="button"
                              className="btn"
                              disabled={busy}
                              onClick={() => setHousekeeping(u.id, st)}
                            >
                              {st}
                            </button>
                          ),
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="panel">
        <div className="panel-head">
          <h2>Group bookings &amp; room blocks (D-08)</h2>
        </div>
        <form className="form-grid" onSubmit={handleCreateGroup}>
          <div className="field">
            <label htmlFor="s2-grp-code">Group code</label>
            <input
              id="s2-grp-code"
              required
              value={groupCode}
              onChange={(e) => setGroupCode(e.target.value)}
              placeholder="SUMMIT26"
            />
          </div>
          <div className="field">
            <label htmlFor="s2-grp-name">Group name</label>
            <input
              id="s2-grp-name"
              required
              value={groupName}
              onChange={(e) => setGroupName(e.target.value)}
              placeholder="Annual Leadership Retreat"
            />
          </div>
          <div className="field">
            <label htmlFor="s2-grp-arr">Arrival date</label>
            <input
              id="s2-grp-arr"
              type="date"
              required
              value={arrivalDate}
              onChange={(e) => setArrivalDate(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="s2-grp-dep">Departure date</label>
            <input
              id="s2-grp-dep"
              type="date"
              required
              value={departureDate}
              onChange={(e) => setDepartureDate(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="s2-grp-rooms">Contracted rooms</label>
            <input
              id="s2-grp-rooms"
              type="number"
              min={1}
              required
              value={contractedRooms}
              onChange={(e) => setContractedRooms(e.target.value)}
            />
          </div>
          <div className="field">
            <button type="submit" className="btn primary" disabled={busy}>
              Create group block
            </button>
          </div>
        </form>
        {groups.length > 0 && (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Code</th>
                  <th>Name</th>
                  <th>Dates</th>
                  <th>Pickup / Contracted</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {groups.map((g) => (
                  <tr key={g.id}>
                    <td>{g.group_code}</td>
                    <td>{g.name}</td>
                    <td>
                      {g.arrival_iso} → {g.departure_iso}
                    </td>
                    <td>
                      {g.picked_up_rooms} / {g.contracted_rooms}
                    </td>
                    <td>{g.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="panel">
        <div className="panel-head">
          <h2>
            Shift handover &amp; immutable night audit day-close (D-11, D-13)
          </h2>
          <p className="muted">
            Current property business date: <strong>{businessDate}</strong> ·
            Settlement currency: <strong>{currencyCode}</strong> · Shifts:{" "}
            {shiftsCount} · Closed business days: {nightAuditsCount}
          </p>
        </div>
        <div className="inline-actions">
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={handleOpenShift}
          >
            Open front-desk shift
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={busy}
            onClick={handleNightAudit}
          >
            Run night audit day-close
          </button>
        </div>
      </div>
    </div>
  );
}
