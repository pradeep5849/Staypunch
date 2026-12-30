"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  evaluateIndiaPropertyGstAdvisory,
  INDIA_ACCOMMODATION_SAC_CODES,
} from "../lib/s1b/gst-guardrails";
import { evaluateFormIIIReadiness } from "../lib/s2/form-iii-readiness";
import {
  evaluateDpdpGrievanceSla,
  evaluateDpdpMinorProtection,
  evaluateHighValuePaymentRail,
  recommendSaasRecurringBillingRail,
} from "../lib/s2/dpdp-compliance";

async function postJson(endpoint: string, payload: Record<string, unknown>) {
  const res = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const json = await res.json().catch(() => ({}));
  return { ok: res.ok, json };
}

/* -------------------------------------------------------------------------- */
/* 1. Form III (Formerly Form C) Foreign Guest & OCI Readiness (/app/front-desk)*/
/* -------------------------------------------------------------------------- */

export function FormIIIReadinessPanel({
  propertyId,
  guests,
  writable,
}: {
  propertyId: string;
  guests: Array<{
    id: string;
    full_name: string;
    country_code?: string | null;
    phone?: string | null;
  }>;
  writable: boolean;
}) {
  const router = useRouter();
  const [guestId, setGuestId] = useState(guests[0]?.id ?? "");
  const [nationality, setNationality] = useState("GB");
  const [isOci, setIsOci] = useState(false);
  const [passportNo, setPassportNo] = useState("");
  const [visaOrOciNo, setVisaOrOciNo] = useState("");
  const [indiaPhone, setIndiaPhone] = useState("+91");
  const [arrivedFrom, setArrivedFrom] = useState("");
  const [nextDest, setNextDest] = useState("");
  const [photoCaptured, setPhotoCaptured] = useState(true);
  const [arrivalRef, setArrivalRef] = useState("");
  const [departureRef, setDepartureRef] = useState("");
  const [arrivalIso, setArrivalIso] = useState(() =>
    new Date().toISOString().slice(0, 16),
  );
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const selectedGuest = guests.find((g) => g.id === (guestId || guests[0]?.id));
  const parsedArrival = new Date(arrivalIso);
  const safeArrivalIso = Number.isNaN(parsedArrival.getTime())
    ? new Date().toISOString()
    : parsedArrival.toISOString();

  const summary = evaluateFormIIIReadiness({
    guestId: selectedGuest?.id ?? "preview",
    fullName: selectedGuest?.full_name ?? "Foreign Guest",
    nationalityCountryCode: nationality,
    isOciCardholder: isOci,
    passportNumber: passportNo,
    visaOrOciNumber: visaOrOciNo,
    indiaPhoneNumber: indiaPhone,
    photoCaptured,
    arrivedFromPlace: arrivedFrom,
    nextDestinationPlace: nextDest,
    arrivalAtIso: safeArrivalIso,
    arrivalFiledAtIso: arrivalRef.trim() ? new Date().toISOString() : null,
    arrivalFrroReference: arrivalRef.trim() || null,
    departureAtIso: departureRef.trim() ? new Date().toISOString() : null,
    departureFiledAtIso: departureRef.trim() ? new Date().toISOString() : null,
    departureFrroReference: departureRef.trim() || null,
  });

  async function saveFormIIICard(e: FormEvent) {
    e.preventDefault();
    if (!selectedGuest) return;
    setBusy(true);
    setMsg(null);
    const { ok, json } = await postJson("/api/workspace/registration-cards", {
      propertyId,
      guestId: selectedGuest.id,
      signedByName: selectedGuest.full_name,
      formValues: {
        form_iii_readiness: true,
        nationality: nationality.toUpperCase(),
        is_oci_cardholder: isOci,
        passport_number: passportNo,
        visa_or_oci_number: visaOrOciNo,
        india_phone: indiaPhone,
        photo_captured: photoCaptured,
        arrived_from: arrivedFrom,
        next_destination: nextDest,
        arrival_at_utc: safeArrivalIso,
        arrival_frro_ref: arrivalRef || null,
        departure_frro_ref: departureRef || null,
        statutory_retention_until_utc: summary.retentionUntilIso,
      },
    });
    setMsg(
      ok
        ? "Form III foreign/OCI readiness record persisted (1-year statutory retention marker attached)."
        : (json.error ?? "Failed to save Form III record."),
    );
    if (ok) router.refresh();
    setBusy(false);
  }

  return (
    <section className="panel" aria-label="Form III Foreign Guest Readiness">
      <h2>Foreign Guest &amp; OCI Reporting — Form III Readiness (Rule 17)</h2>
      <p className="small muted">
        Tracks Immigration &amp; Foreigners Act, 2025 / Rule 17 dual 24-hour
        arrival and departure clocks per individual foreign or OCI guest
        (12h/18h/22h SLA alerts) with 1-year retention. Validate live portal
        fields on <code>indianfrro.gov.in/formIII/</code> during property
        onboarding.
      </p>
      {msg && <div className="notice">{msg}</div>}
      <form className="form" onSubmit={saveFormIIICard}>
        <div className="two">
          <label>
            Guest profile
            <select
              value={guestId || guests[0]?.id || ""}
              onChange={(e) => setGuestId(e.target.value)}
            >
              {guests.length === 0 ? (
                <option value="">Create a guest in Guest CRM first</option>
              ) : (
                guests.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.full_name}
                  </option>
                ))
              )}
            </select>
          </label>
          <label>
            Nationality (ISO-2, e.g. GB, US, IN)
            <input
              value={nationality}
              onChange={(e) => setNationality(e.target.value.toUpperCase())}
              maxLength={2}
            />
          </label>
        </div>
        <label className="checkbox-row">
          <input
            type="checkbox"
            checked={isOci}
            onChange={(e) => setIsOci(e.target.checked)}
          />
          <span>
            OCI Cardholder (explicitly reportable under Rule 17(1), Immigration
            &amp; Foreigners Rules 2025)
          </span>
        </label>
        <div className="two">
          <label>
            Passport number
            <input
              value={passportNo}
              onChange={(e) => setPassportNo(e.target.value)}
              placeholder="e.g. GB99887766"
            />
          </label>
          <label>
            Visa / OCI number
            <input
              value={visaOrOciNo}
              onChange={(e) => setVisaOrOciNo(e.target.value)}
              placeholder="Visa or OCI number"
            />
          </label>
        </div>
        <div className="two">
          <label>
            India mobile number
            <input
              value={indiaPhone}
              onChange={(e) => setIndiaPhone(e.target.value)}
            />
          </label>
          <label>
            Arrival timestamp (UTC)
            <input
              type="datetime-local"
              value={arrivalIso}
              onChange={(e) => setArrivalIso(e.target.value)}
            />
          </label>
        </div>
        <div className="two">
          <label>
            Arrived from
            <input
              value={arrivedFrom}
              onChange={(e) => setArrivedFrom(e.target.value)}
              placeholder="City / Airport"
            />
          </label>
          <label>
            Next destination
            <input
              value={nextDest}
              onChange={(e) => setNextDest(e.target.value)}
              placeholder="Next city / hotel"
            />
          </label>
        </div>
        <div className="two">
          <label>
            FRRO arrival filing reference (optional)
            <input
              value={arrivalRef}
              onChange={(e) => setArrivalRef(e.target.value)}
              placeholder="Log after submitting on FRRO portal"
            />
          </label>
          <label>
            FRRO departure filing reference (optional)
            <input
              value={departureRef}
              onChange={(e) => setDepartureRef(e.target.value)}
              placeholder="Log within 24h of checkout"
            />
          </label>
        </div>
        <label className="checkbox-row">
          <input
            type="checkbox"
            checked={photoCaptured}
            onChange={(e) => setPhotoCaptured(e.target.checked)}
          />
          <span>Guest photograph captured for FRRO upload</span>
        </label>
        <div className="notice">
          <strong>
            {summary.reportable ? "Form III Required" : "Not Reportable"}:
          </strong>{" "}
          {summary.reportableReason}
          {summary.arrivalClock && (
            <p className="small">{summary.arrivalClock.message}</p>
          )}
          {summary.checkoutSoftWarning && (
            <p className="small">{summary.checkoutSoftWarning}</p>
          )}
          {summary.nepalBhutanAdvisory && (
            <p className="small">{summary.nepalBhutanAdvisory}</p>
          )}
        </div>
        {writable && guests.length > 0 && (
          <button type="submit" className="button" disabled={busy}>
            Save Form III readiness record
          </button>
        )}
      </form>
      <details style={{ marginTop: 10 }}>
        <summary>FRRO portal-ready copy/export packet (JSON)</summary>
        <pre
          style={{
            fontSize: 11,
            overflowX: "auto",
            background: "#f7f8f5",
            padding: 10,
            borderRadius: 6,
          }}
        >
          {JSON.stringify(summary.portalReadyPacket, null, 2)}
        </pre>
      </details>
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/* 2. DPDP Rules 2025 Readiness & High-Value Payment Rail Advisory            */
/* -------------------------------------------------------------------------- */

export function DpdpComplianceGuestPanel({
  guestDateOfBirth,
  grievanceContactEmail,
}: {
  guestDateOfBirth?: string | null;
  grievanceContactEmail?: string;
}) {
  const [dob, setDob] = useState(guestDateOfBirth ?? "");
  const [guardianVerified, setGuardianVerified] = useState(false);
  const [submittedDate, setSubmittedDate] = useState(() =>
    new Date().toISOString().slice(0, 10),
  );
  const minorCheck = evaluateDpdpMinorProtection({
    dateOfBirthIso: dob || null,
    verifiableGuardianConsentRecorded: guardianVerified,
  });
  const grievanceSla = evaluateDpdpGrievanceSla({
    submittedAtIso: `${submittedDate}T00:00:00.000Z`,
    hasGstInvoices: true,
    hasActiveFormIIIRecord: true,
  });

  return (
    <section className="panel" aria-label="DPDP Rules 2025 Readiness">
      <h3>
        DPDP Rules 2025 Readiness (Minor Protection &amp; ≤90-Day Grievance SLA)
      </h3>
      <p className="small muted">
        Readiness target: 12 May 2027 · Minimum 1-year encrypted audit log
        retention · Dual 6-hour CERT-In &amp; 72-hour DPDP breach runbook.
        {grievanceContactEmail
          ? ` Published grievance contact: ${grievanceContactEmail}.`
          : " Configure your Grievance Officer email under Property Policies."}
      </p>
      <div className="two">
        <label>
          Check guest date of birth (under-18 guard)
          <input
            type="date"
            value={dob}
            onChange={(e) => setDob(e.target.value)}
          />
        </label>
        <label>
          Grievance request date (≤90-day SLA)
          <input
            type="date"
            value={submittedDate}
            onChange={(e) => setSubmittedDate(e.target.value)}
          />
        </label>
      </div>
      {minorCheck.isMinorUnder18 && (
        <label className="checkbox-row" style={{ marginTop: 6 }}>
          <input
            type="checkbox"
            checked={guardianVerified}
            onChange={(e) => setGuardianVerified(e.target.checked)}
          />
          <span>Verifiable parental / guardian consent recorded</span>
        </label>
      )}
      <div className="notice" style={{ marginTop: 8 }}>
        <p className="small">
          <strong>Age / consent status:</strong> {minorCheck.reason}
        </p>
        <p className="small">
          <strong>Rights-request deadline:</strong>{" "}
          {grievanceSla.dueByIso.slice(0, 10)} ({grievanceSla.daysRemaining}{" "}
          days remaining) · Statutory holds preserved:{" "}
          {grievanceSla.statutoryHoldsPreserved.length} (GST &amp; 1-year Form
          III).
        </p>
      </div>
    </section>
  );
}

export function IndiaGstAndHighValuePaymentAdvisory({
  currencyCode,
  specifiedPremisesFy,
  annualTurnoverMinor,
  sampleDepositMinor,
}: {
  currencyCode: string;
  specifiedPremisesFy: boolean;
  annualTurnoverMinor: bigint;
  sampleDepositMinor: bigint;
}) {
  const gstAdv = evaluateIndiaPropertyGstAdvisory({
    specifiedPremisesFy,
    hasMixedTariffRooms: specifiedPremisesFy,
    aggregateAnnualTurnoverMinor: annualTurnoverMinor,
    defaultAccommodationSac: INDIA_ACCOMMODATION_SAC_CODES[0].code,
  });
  const rail = evaluateHighValuePaymentRail({
    currencyCode,
    amountMinor: sampleDepositMinor,
  });
  const saasRail = recommendSaasRecurringBillingRail({
    currencyCode,
    amountMinor: BigInt(450_000),
  });

  return (
    <div className="notice" style={{ marginTop: 10 }}>
      <strong>
        India GST Compliance &amp; High-Value Payment Rail Advisory
      </strong>
      <p className="small">
        Restaurant GST tier:{" "}
        <strong>{gstAdv.restaurantGstRateBps / 100}%</strong> (
        {specifiedPremisesFy
          ? "Specified Premises FY active"
          : "Non-Specified Premises"}
        ) · E-invoicing (IRN+QR &gt;₹5 Cr):{" "}
        <strong>
          {gstAdv.eInvoicingRequired ? "Required" : "Below threshold"}
        </strong>{" "}
        · Liquor stays outside GST.
      </p>
      <p className="small">{gstAdv.b2bGstinPolicyNote}</p>
      {rail.exceedsStandardUpiCeiling && (
        <p className="small">
          <strong>NEFT/RTGS Deposit Advisory:</strong> {rail.advisory}
        </p>
      )}
      <p className="small muted">
        SaaS billing rail guide: {saasRail.rail} ({saasRail.reason}) ·{" "}
        {gstAdv.caVerificationNotice}
      </p>
    </div>
  );
}
