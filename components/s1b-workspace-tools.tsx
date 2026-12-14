"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { formatMinorCurrency } from "../lib/global/currency";

type PropertyConfigProps = {
  property: {
    id: string;
    name: string;
    type: string;
    email: string;
    phone: string;
    address: string;
    country_code: string | null;
    region: string;
    city: string;
    timezone: string | null;
    currency_code: string | null;
    currency_minor_units: number | null;
    locale: string;
    date_format: string;
    time_format: string;
    measurement_unit: string;
    tax_jurisdiction: string;
    night_audit_cutoff_time: string;
    check_in_time: string;
    check_out_time: string;
    default_hold_ttl_minutes: number;
    location_confirmed_at: string | null;
  };
  timezones: string[];
  currencies: string[];
  templates: Array<{ id: string; name: string; description: string }>;
  writable: boolean;
};

export function GlobalOnboardingSetup({
  property,
  timezones,
  currencies,
  templates,
  writable,
}: PropertyConfigProps) {
  const router = useRouter();
  const [countryCode, setCountryCode] = useState(property.country_code ?? "");
  const [region, setRegion] = useState(property.region ?? "");
  const [city, setCity] = useState(property.city ?? "");
  const [timezone, setTimezone] = useState(property.timezone ?? "");
  const [currencyCode, setCurrencyCode] = useState(
    property.currency_code ?? "",
  );
  const [locale, setLocale] = useState(property.locale ?? "en");
  const [dateFormat, setDateFormat] = useState(
    property.date_format ?? "YYYY-MM-DD",
  );
  const [timeFormat, setTimeFormat] = useState(property.time_format ?? "24h");
  const [measurementUnit, setMeasurementUnit] = useState(
    property.measurement_unit ?? "metric",
  );
  const [taxJurisdiction, setTaxJurisdiction] = useState(
    property.tax_jurisdiction ?? "",
  );
  const [nightAuditCutoff, setNightAuditCutoff] = useState(
    String(property.night_audit_cutoff_time ?? "04:00:00").slice(0, 5),
  );
  const [checkInTime, setCheckInTime] = useState(
    String(property.check_in_time ?? "15:00:00").slice(0, 5),
  );
  const [checkOutTime, setCheckOutTime] = useState(
    String(property.check_out_time ?? "11:00:00").slice(0, 5),
  );
  const [holdTtl, setHoldTtl] = useState(
    String(property.default_hold_ttl_minutes ?? 15),
  );
  const [confirmLocation, setConfirmLocation] = useState(
    Boolean(property.location_confirmed_at),
  );
  const [suggestionNote, setSuggestionNote] = useState("");
  const [statusMsg, setStatusMsg] = useState("");
  const [statusError, setStatusError] = useState(false);
  const [busy, setBusy] = useState(false);

  // Template + CSV state
  const [templateId, setTemplateId] = useState(templates[0]?.id ?? "hotel");
  const [templateMsg, setTemplateMsg] = useState("");
  const [csvText, setCsvText] = useState(
    "name,code,category_kind,inventory_mode,capacity,units,base_occupancy,max_adults,max_children,max_extra_beds,is_accessible\nDeluxe Suite,DLX,room,physical,3,4,2,3,1,1,true",
  );
  const [csvPreview, setCsvPreview] = useState<{
    validRows: Array<{
      lineNumber: number;
      name: string;
      categoryKind: string;
      units: number;
    }>;
    errors: Array<{ lineNumber: number; message: string }>;
    imported: number;
    dryRun: boolean;
  } | null>(null);

  async function fetchSuggestion() {
    if (!/^[a-zA-Z]{2}$/.test(countryCode.trim())) {
      setStatusError(true);
      setStatusMsg(
        "Enter a valid 2-letter ISO country code (e.g. US, GB, JP, DE, KW, IN) first.",
      );
      return;
    }
    setBusy(true);
    setStatusMsg("");
    try {
      const qs = new URLSearchParams({
        country: countryCode.trim().toUpperCase(),
        ...(region.trim() ? { region: region.trim() } : {}),
      });
      const res = await fetch(
        `/api/workspace/location-suggestions?${qs.toString()}`,
      );
      const json = await res.json();
      if (!res.ok) {
        setStatusError(true);
        setStatusMsg(json.error ?? "Unable to load suggestion.");
      } else {
        const s = json.suggestion;
        setCountryCode(s.countryCode);
        setTimezone(s.timezone);
        setCurrencyCode(s.currencyCode);
        setLocale(s.locale);
        setDateFormat(s.dateFormat);
        setTimeFormat(s.timeFormat);
        setMeasurementUnit(s.measurementUnit);
        setTaxJurisdiction(s.taxJurisdiction);
        setConfirmLocation(false);
        setStatusError(false);
        setSuggestionNote(
          `Suggested for ${s.countryCode}: ${s.timezone} · ${s.currencyCode} (${s.currencyMinorUnits} decimals) · ${s.locale}. Review or override manually, then confirm to save.`,
        );
      }
    } catch {
      setStatusError(true);
      setStatusMsg("Unable to fetch location suggestion.");
    } finally {
      setBusy(false);
    }
  }

  async function saveGlobalConfig(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setStatusMsg("");
    try {
      const res = await fetch("/api/workspace/property", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          propertyId: property.id,
          name: property.name,
          type: property.type,
          email: property.email,
          phone: property.phone,
          address: property.address,
          countryCode: countryCode.trim()
            ? countryCode.trim().toUpperCase()
            : undefined,
          region: region.trim(),
          city: city.trim(),
          timezone: timezone.trim() || undefined,
          currencyCode: currencyCode.trim()
            ? currencyCode.trim().toUpperCase()
            : undefined,
          locale: locale.trim() || undefined,
          dateFormat,
          timeFormat,
          measurementUnit,
          taxJurisdiction: taxJurisdiction.trim(),
          nightAuditCutoffTime: nightAuditCutoff,
          checkInTime,
          checkOutTime,
          defaultHoldTtlMinutes: Number(holdTtl),
          confirmLocation,
        }),
      });
      const json = await res.json();
      setStatusError(!res.ok);
      setStatusMsg(
        res.ok
          ? "Global timezone, currency, localization and business-date settings saved."
          : (json.error ?? "Failed to save global settings."),
      );
      if (res.ok) router.refresh();
    } catch {
      setStatusError(true);
      setStatusMsg("Unable to save settings.");
    } finally {
      setBusy(false);
    }
  }

  async function runTemplateApply() {
    setBusy(true);
    setTemplateMsg("");
    try {
      const res = await fetch("/api/workspace/apply-template", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ propertyId: property.id, templateId }),
      });
      const json = await res.json();
      setTemplateMsg(
        res.ok
          ? `Applied ${templateId} template (${json.record?.createdCategories ?? 0} sample categories added).`
          : (json.error ?? "Unable to apply template."),
      );
      if (res.ok) router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function runCsvImport(dryRun: boolean) {
    setBusy(true);
    try {
      const res = await fetch("/api/workspace/import-csv", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ propertyId: property.id, csvText, dryRun }),
      });
      const json = await res.json();
      if (res.ok && json.record) {
        setCsvPreview(json.record);
        if (!dryRun && json.record.imported > 0) router.refresh();
      }
    } finally {
      setBusy(false);
    }
  }

  if (!writable) {
    return (
      <section className="panel">
        <h2>Global location, timezone &amp; currency</h2>
        <p className="muted">
          Country: {property.country_code || "Unconfirmed"} · Timezone:{" "}
          {property.timezone || "Unconfirmed"} · Currency:{" "}
          {property.currency_code || "Unconfirmed"}
          {property.currency_minor_units !== null
            ? ` (${property.currency_minor_units} decimals)`
            : ""}
        </p>
      </section>
    );
  }

  return (
    <div className="dashboard-grid">
      <section className="panel">
        <h2>Global location, timezone, currency &amp; business date</h2>
        <p className="small muted">
          All IANA timezones and ISO 4217 currencies supported. Suggest from
          location, override manually if needed, and explicitly confirm.
        </p>
        <form onSubmit={saveGlobalConfig} className="form">
          <div className="two">
            <label>
              ISO Country (2-letter)
              <input
                name="countryCode"
                value={countryCode}
                onChange={(e) => setCountryCode(e.target.value.toUpperCase())}
                maxLength={2}
                placeholder="US, GB, JP, DE, KW, IN"
              />
            </label>
            <label>
              Region / State (optional)
              <input
                name="region"
                value={region}
                onChange={(e) => setRegion(e.target.value)}
                placeholder="CA, NY, KYOTO, ZH"
              />
            </label>
          </div>
          <div className="two">
            <label>
              City
              <input
                name="city"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="City"
              />
            </label>
            <div style={{ display: "flex", alignItems: "flex-end" }}>
              <button
                type="button"
                className="button outline"
                disabled={busy}
                onClick={fetchSuggestion}
              >
                Suggest from location
              </button>
            </div>
          </div>
          {suggestionNote && (
            <p className="success" role="status">
              {suggestionNote}
            </p>
          )}
          <div className="two">
            <label>
              IANA Timezone
              <input
                name="timezone"
                list="iana-timezone-list"
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
                placeholder="America/New_York, Asia/Tokyo..."
              />
              <datalist id="iana-timezone-list">
                {timezones.map((tz) => (
                  <option key={tz} value={tz} />
                ))}
              </datalist>
            </label>
            <label>
              ISO 4217 Currency
              <input
                name="currencyCode"
                list="iso-currency-list"
                value={currencyCode}
                onChange={(e) => setCurrencyCode(e.target.value.toUpperCase())}
                maxLength={3}
                placeholder="USD, EUR, JPY, KWD, GBP..."
              />
              <datalist id="iso-currency-list">
                {currencies.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </label>
          </div>
          <div className="two">
            <label>
              BCP 47 Locale
              <input
                name="locale"
                value={locale}
                onChange={(e) => setLocale(e.target.value)}
                placeholder="en-US, ja-JP, de-CH"
              />
            </label>
            <label>
              Tax jurisdiction
              <input
                name="taxJurisdiction"
                value={taxJurisdiction}
                onChange={(e) => setTaxJurisdiction(e.target.value)}
                placeholder="US-NY, JP-CT, GB-VAT, CH-ZH"
              />
            </label>
          </div>
          <div className="two">
            <label>
              Date format
              <select
                name="dateFormat"
                value={dateFormat}
                onChange={(e) => setDateFormat(e.target.value)}
              >
                <option value="YYYY-MM-DD">YYYY-MM-DD</option>
                <option value="DD/MM/YYYY">DD/MM/YYYY</option>
                <option value="MM/DD/YYYY">MM/DD/YYYY</option>
                <option value="DD.MM.YYYY">DD.MM.YYYY</option>
              </select>
            </label>
            <label>
              Time &amp; measurement
              <select
                name="timeFormat"
                value={timeFormat}
                onChange={(e) => setTimeFormat(e.target.value)}
              >
                <option value="24h">24-hour clock</option>
                <option value="12h">12-hour clock</option>
              </select>
            </label>
          </div>
          <div className="two">
            <label>
              Measurement units
              <select
                name="measurementUnit"
                value={measurementUnit}
                onChange={(e) => setMeasurementUnit(e.target.value)}
              >
                <option value="metric">Metric (m²)</option>
                <option value="imperial">Imperial (sq ft)</option>
              </select>
            </label>
            <label>
              Default hold TTL (minutes)
              <input
                name="defaultHoldTtlMinutes"
                type="number"
                min={1}
                max={1440}
                value={holdTtl}
                onChange={(e) => setHoldTtl(e.target.value)}
              />
            </label>
          </div>
          <div className="two">
            <label>
              Night-audit cutoff (local)
              <input
                name="nightAuditCutoffTime"
                type="time"
                value={nightAuditCutoff}
                onChange={(e) => setNightAuditCutoff(e.target.value)}
              />
            </label>
            <label>
              Check-in time (local)
              <input
                name="checkInTime"
                type="time"
                value={checkInTime}
                onChange={(e) => setCheckInTime(e.target.value)}
              />
            </label>
          </div>
          <label>
            Check-out time (local)
            <input
              name="checkOutTime"
              type="time"
              value={checkOutTime}
              onChange={(e) => setCheckOutTime(e.target.value)}
            />
          </label>
          <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <input
              type="checkbox"
              name="confirmLocation"
              checked={confirmLocation}
              onChange={(e) => setConfirmLocation(e.target.checked)}
              style={{ width: "auto" }}
            />
            <span>
              I confirm this property&apos;s country, IANA timezone and ISO 4217
              currency settings.
            </span>
          </label>
          <button type="submit" disabled={busy}>
            {busy ? "Saving…" : "Save global configuration"}
          </button>
          {statusMsg && (
            <p
              className={statusError ? "error" : "success"}
              role={statusError ? "alert" : "status"}
            >
              {statusMsg}
            </p>
          )}
        </form>
      </section>

      <section className="panel">
        <h2>Guided onboarding templates &amp; CSV import</h2>
        <p className="small muted">
          Seed country-agnostic accommodation categories or validate a CSV batch
          before committing.
        </p>
        <div className="form">
          <label>
            Property template
            <select
              value={templateId}
              onChange={(e) => setTemplateId(e.target.value)}
            >
              {templates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} — {t.description}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className="button outline"
            disabled={busy}
            onClick={runTemplateApply}
          >
            Apply sample categories
          </button>
          {templateMsg && (
            <p className="success" role="status">
              {templateMsg}
            </p>
          )}
        </div>
        <hr />
        <div className="form">
          <label>
            Room categories CSV (dry-run preview first)
            <textarea
              rows={5}
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
            />
          </label>
          <div className="two">
            <button
              type="button"
              className="button outline"
              disabled={busy}
              onClick={() => runCsvImport(true)}
            >
              Validate CSV preview
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => runCsvImport(false)}
            >
              Import valid CSV rows
            </button>
          </div>
          {csvPreview && (
            <div role="status">
              <p className="small">
                Valid rows: <strong>{csvPreview.validRows.length}</strong> ·
                Errors: <strong>{csvPreview.errors.length}</strong>
                {!csvPreview.dryRun && (
                  <>
                    {" "}
                    · Imported: <strong>{csvPreview.imported}</strong>
                  </>
                )}
              </p>
              {csvPreview.errors.map((err) => (
                <p
                  key={`${err.lineNumber}-${err.message}`}
                  className="error small"
                >
                  Line {err.lineNumber}: {err.message}
                </p>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

type QuoteSimulatorProps = {
  propertyId: string;
  currencyCode: string | null;
  locale: string;
  roomTypes: Array<{ id: string; name: string }>;
  ratePlans: Array<{
    id: string;
    code: string;
    name: string;
    room_type_id: string;
  }>;
};

export function QuotePreviewSimulator({
  propertyId,
  currencyCode,
  locale,
  roomTypes,
  ratePlans,
}: QuoteSimulatorProps) {
  const [roomTypeId, setRoomTypeId] = useState("");
  const [ratePlanId, setRatePlanId] = useState("");
  const [checkInDate, setCheckInDate] = useState("2026-12-20");
  const [checkOutDate, setCheckOutDate] = useState("2026-12-22");
  const [adults, setAdults] = useState("2");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [quote, setQuote] = useState<{
    eligible: boolean;
    denialReasons: string[];
    currencyCode: string;
    nights: number;
    subtotalNetMinor: string;
    totalTaxMinor: string;
    grandTotalMinor: string;
    quoteFingerprint: string;
  } | null>(null);

  const effectiveRoomTypeId = roomTypeId || roomTypes[0]?.id || "";
  const effectiveRatePlanId = ratePlanId || ratePlans[0]?.id || "";

  async function runPreview(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/workspace/quote-preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          propertyId,
          roomTypeId: effectiveRoomTypeId,
          ratePlanId: effectiveRatePlanId,
          checkInDate,
          checkOutDate,
          adults: Number(adults),
          roomsRequested: 1,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "Unable to preview quote.");
      } else {
        setQuote(json.record);
      }
    } catch {
      setError("Quote simulator request failed.");
    } finally {
      setBusy(false);
    }
  }

  if (!currencyCode || !roomTypes.length || !ratePlans.length) {
    return (
      <p className="muted small">
        Confirm property currency, add a room category, and create a rate plan
        to run the deterministic quote preview simulator.
      </p>
    );
  }

  return (
    <form onSubmit={runPreview} className="form">
      <div className="two">
        <label>
          Room category
          <select
            value={effectiveRoomTypeId}
            onChange={(e) => setRoomTypeId(e.target.value)}
          >
            {roomTypes.map((rt) => (
              <option key={rt.id} value={rt.id}>
                {rt.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Rate plan
          <select
            value={effectiveRatePlanId}
            onChange={(e) => setRatePlanId(e.target.value)}
          >
            {ratePlans.map((rp) => (
              <option key={rp.id} value={rp.id}>
                {rp.code} — {rp.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="two">
        <label>
          Check-in (local date)
          <input
            type="date"
            value={checkInDate}
            onChange={(e) => setCheckInDate(e.target.value)}
          />
        </label>
        <label>
          Check-out (local date)
          <input
            type="date"
            value={checkOutDate}
            onChange={(e) => setCheckOutDate(e.target.value)}
          />
        </label>
      </div>
      <label>
        Adults
        <input
          type="number"
          min={1}
          max={20}
          value={adults}
          onChange={(e) => setAdults(e.target.value)}
        />
      </label>
      <button type="submit" disabled={busy}>
        {busy ? "Calculating…" : "Preview deterministic quote"}
      </button>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {quote && (
        <div className="record" role="status">
          <p>
            Status:{" "}
            <strong>
              {quote.eligible
                ? "Eligible"
                : `Denied (${quote.denialReasons.join(", ")})`}
            </strong>{" "}
            · {quote.nights} night(s)
          </p>
          <p>
            Net:{" "}
            <strong>
              {formatMinorCurrency(
                quote.subtotalNetMinor,
                quote.currencyCode,
                locale,
              )}
            </strong>{" "}
            · Taxes:{" "}
            <strong>
              {formatMinorCurrency(
                quote.totalTaxMinor,
                quote.currencyCode,
                locale,
              )}
            </strong>{" "}
            · Grand total:{" "}
            <strong>
              {formatMinorCurrency(
                quote.grandTotalMinor,
                quote.currencyCode,
                locale,
              )}
            </strong>
          </p>
          <p className="small muted">
            Quote fingerprint:{" "}
            <code>{quote.quoteFingerprint.slice(0, 20)}…</code>
          </p>
        </div>
      )}
    </form>
  );
}
