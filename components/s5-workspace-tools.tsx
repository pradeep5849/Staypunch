"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { formatMinorCurrency } from "../lib/global/currency";
import { evaluateIndiaGstCliffGuardrail } from "../lib/s1b/gst-guardrails";

async function postJson(endpoint: string, payload: Record<string, unknown>) {
  const res = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const json = await res.json();
  if (!res.ok) throw new Error(json.error || "Request failed");
  return json;
}

function fmtMoney(
  minor: string | number | null | undefined,
  currency: string,
  locale: string,
) {
  if (minor === null || minor === undefined || minor === "") return "—";
  try {
    return formatMinorCurrency(BigInt(String(minor)), currency, locale);
  } catch {
    return `${currency} ${minor}`;
  }
}

function fmtBps(bps: number | null | undefined) {
  if (bps === null || bps === undefined) return "—";
  return `${(bps / 100).toFixed(2)}%`;
}

// ─── 1. Revenue Intelligence & Dynamic Pricing Workbench (/app/revenue) ──────

export interface S5RevenueSnapshot {
  currencyCode: string;
  horizon: { startDate: string; endDate: string };
  kpis: {
    availableRoomNights: number;
    soldRoomNights: number;
    occupancyBps: number;
    adrMinor: string;
    revparMinor: string;
    totalRevenueMinor: string;
    trevparMinor: string;
    gopparMinor: string | null;
  };
  budgetVsActual: {
    budgetMonth: string;
    targetOccupancyBps: number;
    actualOccupancyBps: number;
    targetRoomRevenueMinor: string;
    actualRoomRevenueMinor: string;
    operatingExpenseMinor: string;
  } | null;
  paceTrends: {
    totalBookings: number;
    cancelledCount: number;
    noShowCount: number;
    avgLosDays: number;
    avgLeadDays: number;
  };
  channelMix: Array<{
    channel: string;
    bookingsCount: number;
    grossMinor: string;
    commissionMinor: string;
    netRevenueMinor: string;
  }>;
  events: Array<{
    id: string;
    event_name: string;
    event_kind: string;
    start_date: string;
    end_date: string;
    demand_multiplier_bps: number;
  }>;
  competitors: Array<{
    id: string;
    competitor_name: string;
    source_kind: string;
    source_channel: string;
    stay_date: string;
    currency_code: string;
    competitor_rate_minor: string;
    our_rate_minor: string;
    parity_gap_minor: string;
  }>;
  rules: Array<{
    id: string;
    rule_name: string;
    fence_kind: string;
    min_occupancy_bps: number;
    max_occupancy_bps: number;
    adjustment_bps: number;
    currency_code: string;
    min_rate_minor: string;
    max_rate_minor: string;
    is_active: boolean;
  }>;
  recommendations: Array<{
    id: string;
    stay_date: string;
    currency_code: string;
    current_rate_minor: string;
    recommended_rate_minor: string;
    override_rate_minor: string | null;
    min_cap_minor: string;
    max_cap_minor: string;
    confidence_bps: number;
    status: string;
    review_notes: string;
  }>;
  backtests: Array<{
    id: number;
    horizon_start: string;
    horizon_end: string;
    currency_code: string;
    predicted_occupancy_bps: number;
    actual_occupancy_bps: number;
    predicted_revpar_minor: string;
    actual_revpar_minor: string;
    mae_minor: string;
    mape_bps: number;
    alert_severity: string;
    model_version: string;
  }>;
}

export function S5RevenueWorkbench({
  propertyId,
  businessDate,
  currencyCode,
  locale,
  writable,
  schemaReady = true,
  rooms,
  snapshot,
}: {
  propertyId: string;
  businessDate: string;
  currencyCode: string;
  locale: string;
  writable: boolean;
  schemaReady?: boolean;
  rooms: Array<{ id: string; name: string }>;
  snapshot: S5RevenueSnapshot | null;
}) {
  const router = useRouter();
  const [notice, setNotice] = useState<string>("");
  const [error, setError] = useState<string>("");
  const [busy, setBusy] = useState(false);

  const defaultMonth = `${businessDate.slice(0, 7)}-01`;
  const [budgetMonth, setBudgetMonth] = useState(defaultMonth);
  const [targetOccBps, setTargetOccBps] = useState("7500");
  const [targetRoomRev, setTargetRoomRev] = useState("1500000");
  const [opexMinor, setOpexMinor] = useState("450000");

  const [eventName, setEventName] = useState("");
  const [eventStart, setEventStart] = useState(businessDate);
  const [eventEnd, setEventEnd] = useState(businessDate);
  const [eventMult, setEventMult] = useState("12500");

  const [compName, setCompName] = useState("");
  const [compChannel, setCompChannel] = useState("booking-com");
  const [compDeviceSurface, setCompDeviceSurface] = useState<
    "desktop" | "mobile_web" | "app_android" | "app_ios"
  >("desktop");
  const [compTaxBasis, setCompTaxBasis] = useState<
    "tax_exclusive" | "tax_inclusive"
  >("tax_exclusive");
  const [compRate, setCompRate] = useState("14000");
  const [ourRate, setOurRate] = useState("13500");

  const [ruleName, setRuleName] = useState("");
  const [ruleAdjBps, setRuleAdjBps] = useState("1200");
  const [ruleMinCap, setRuleMinCap] = useState("9000");
  const [ruleMaxCap, setRuleMaxCap] = useState("25000");
  const [selectedRoomId, setSelectedRoomId] = useState(rooms[0]?.id ?? "");

  const [btPredOcc, setBtPredOcc] = useState("7200");
  const [btPredRevpar, setBtPredRevpar] = useState("10500");

  async function runAction(fn: () => Promise<void>, okMessage: string) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await fn();
      setNotice(okMessage);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Operation failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack">
      <div className="panel">
        <div className="panel-head">
          <h2>Revenue Intelligence, Forecasting &amp; Dynamic Pricing</h2>
          <span className="badge teal">Active</span>
        </div>
        <p className="muted">
          Reconciled Occupancy, ADR, RevPAR, TRevPAR, and GOPPAR in exact
          integer minor units ({currencyCode}), pace/pickup trends, competitor
          rate parity snapshots, guardrailed dynamic pricing rules with hard
          min/max caps, explainable recommendations, and forecast backtests.
        </p>
        {!schemaReady && (
          <div className="notice" role="status">
            <strong>Stage S5 Database Migration Pending:</strong> The Stage S5
            revenue intelligence tables have not yet been applied to this
            database environment. Preview actions remain disabled until an
            approved production migration runs.
          </div>
        )}
        {notice && (
          <div className="notice" role="status">
            {notice}
          </div>
        )}
        {error && (
          <div className="error" role="alert">
            {error}
          </div>
        )}
      </div>

      {snapshot && (
        <div className="metric-grid">
          <div className="metric">
            <span>Occupancy</span>
            <strong>{fmtBps(snapshot.kpis.occupancyBps)}</strong>
            <small>
              {snapshot.kpis.soldRoomNights} /{" "}
              {snapshot.kpis.availableRoomNights} room nights
            </small>
          </div>
          <div className="metric">
            <span>ADR</span>
            <strong>
              {fmtMoney(snapshot.kpis.adrMinor, currencyCode, locale)}
            </strong>
            <small>Average Daily Rate</small>
          </div>
          <div className="metric">
            <span>RevPAR</span>
            <strong>
              {fmtMoney(snapshot.kpis.revparMinor, currencyCode, locale)}
            </strong>
            <small>Revenue per Available Room</small>
          </div>
          <div className="metric">
            <span>TRevPAR / GOPPAR</span>
            <strong>
              {fmtMoney(snapshot.kpis.trevparMinor, currencyCode, locale)}
            </strong>
            <small>
              GOPPAR:{" "}
              {fmtMoney(snapshot.kpis.gopparMinor, currencyCode, locale)}
            </small>
          </div>
          <div className="metric">
            <span>Pace &amp; Pickup</span>
            <strong>{snapshot.paceTrends.totalBookings} bookings</strong>
            <small>
              Avg LOS {snapshot.paceTrends.avgLosDays}d · Lead{" "}
              {snapshot.paceTrends.avgLeadDays}d · Cancels{" "}
              {snapshot.paceTrends.cancelledCount}
            </small>
          </div>
        </div>
      )}

      {schemaReady && writable && (
        <div className="dashboard-grid">
          <div className="panel">
            <h3>Monthly Revenue Budget &amp; GOPPAR Input (F-01, F-07)</h3>
            <form
              className="form-grid"
              onSubmit={(e: FormEvent) => {
                e.preventDefault();
                void runAction(async () => {
                  await postJson("/api/workspace/revenue-budgets", {
                    propertyId,
                    budgetMonth,
                    currencyCode,
                    targetOccupancyBps: Number(targetOccBps),
                    targetRoomRevenueMinor: targetRoomRev,
                    operatingExpenseMinor: opexMinor,
                  });
                }, "Revenue budget saved.");
              }}
            >
              <label>
                Budget Month (YYYY-MM-01)
                <input
                  value={budgetMonth}
                  onChange={(e) => setBudgetMonth(e.target.value)}
                  required
                />
              </label>
              <label>
                Target Occupancy (bps, e.g. 7500 = 75%)
                <input
                  type="number"
                  value={targetOccBps}
                  onChange={(e) => setTargetOccBps(e.target.value)}
                  required
                />
              </label>
              <label>
                Target Room Revenue (minor units)
                <input
                  type="number"
                  value={targetRoomRev}
                  onChange={(e) => setTargetRoomRev(e.target.value)}
                  required
                />
              </label>
              <label>
                Operating Expense Input (minor units)
                <input
                  type="number"
                  value={opexMinor}
                  onChange={(e) => setOpexMinor(e.target.value)}
                  required
                />
              </label>
              <button className="button" type="submit" disabled={busy}>
                Save revenue budget
              </button>
            </form>
          </div>

          <div className="panel">
            <h3>Local Demand Event Overlay (F-07)</h3>
            <form
              className="form-grid"
              onSubmit={(e: FormEvent) => {
                e.preventDefault();
                void runAction(async () => {
                  await postJson("/api/workspace/demand-events", {
                    propertyId,
                    eventName,
                    eventKind: "festival",
                    startDate: eventStart,
                    endDate: eventEnd,
                    demandMultiplierBps: Number(eventMult),
                  });
                  setEventName("");
                }, "Demand event saved.");
              }}
            >
              <label>
                Event Name
                <input
                  value={eventName}
                  onChange={(e) => setEventName(e.target.value)}
                  placeholder="Harvest Festival Weekend"
                  required
                />
              </label>
              <label>
                Start Date
                <input
                  type="date"
                  value={eventStart}
                  onChange={(e) => setEventStart(e.target.value)}
                  required
                />
              </label>
              <label>
                End Date
                <input
                  type="date"
                  value={eventEnd}
                  onChange={(e) => setEventEnd(e.target.value)}
                  required
                />
              </label>
              <label>
                Demand Multiplier (bps, 10000 = 1.0x)
                <input
                  type="number"
                  value={eventMult}
                  onChange={(e) => setEventMult(e.target.value)}
                  required
                />
              </label>
              <button className="button" type="submit" disabled={busy}>
                Add demand event
              </button>
            </form>
          </div>

          <div className="panel">
            <h3>Competitor Rate Parity Snapshot (F-04)</h3>
            <form
              className="form-grid"
              onSubmit={(e: FormEvent) => {
                e.preventDefault();
                void runAction(async () => {
                  await postJson("/api/workspace/competitor-rates", {
                    propertyId,
                    competitorName: compName,
                    sourceKind: "manual_verified",
                    sourceChannel: compChannel,
                    deviceSurface: compDeviceSurface,
                    taxBasis: compTaxBasis,
                    stayDate: businessDate,
                    currencyCode,
                    competitorRateMinor: compRate,
                    ourRateMinor: ourRate,
                  });
                  setCompName("");
                }, "Competitor parity snapshot recorded.");
              }}
            >
              <label>
                Competitor Property Name
                <input
                  value={compName}
                  onChange={(e) => setCompName(e.target.value)}
                  placeholder="Hillside Eco Villas"
                  required
                />
              </label>
              <label>
                Observed Channel
                <select
                  value={compChannel}
                  onChange={(e) => setCompChannel(e.target.value)}
                >
                  <option value="direct">Direct website</option>
                  <option value="booking-com">Booking.com</option>
                  <option value="makemytrip">MakeMyTrip</option>
                  <option value="goibibo">Goibibo</option>
                  <option value="agoda">Agoda</option>
                  <option value="expedia">Expedia</option>
                </select>
              </label>
              <label>
                Device Surface (app-only promo guard)
                <select
                  value={compDeviceSurface}
                  onChange={(e) =>
                    setCompDeviceSurface(
                      e.target.value as
                        "desktop" | "mobile_web" | "app_android" | "app_ios",
                    )
                  }
                >
                  <option value="desktop">Desktop Web</option>
                  <option value="mobile_web">Mobile Web</option>
                  <option value="app_android">Android App</option>
                  <option value="app_ios">iOS App</option>
                </select>
              </label>
              <label>
                Observed Tax Basis
                <select
                  value={compTaxBasis}
                  onChange={(e) =>
                    setCompTaxBasis(
                      e.target.value as "tax_exclusive" | "tax_inclusive",
                    )
                  }
                >
                  <option value="tax_exclusive">Tax-exclusive</option>
                  <option value="tax_inclusive">Tax-inclusive</option>
                </select>
              </label>
              <label>
                Competitor Rate (minor units)
                <input
                  type="number"
                  value={compRate}
                  onChange={(e) => setCompRate(e.target.value)}
                  required
                />
              </label>
              <label>
                Our Published Rate (minor units)
                <input
                  type="number"
                  value={ourRate}
                  onChange={(e) => setOurRate(e.target.value)}
                  required
                />
              </label>
              <button className="button" type="submit" disabled={busy}>
                Record competitor snapshot
              </button>
            </form>
          </div>

          <div className="panel">
            <h3>Guardrailed Dynamic Pricing Rule (F-05, F-06)</h3>
            {(() => {
              const maxCapNum = Number(ruleMaxCap) || 0;
              const cliffCheck = evaluateIndiaGstCliffGuardrail({
                currencyCode,
                nightlyBaseMinor: BigInt(Math.max(0, Math.round(maxCapNum))),
                contextLabel: "dynamic pricing max cap",
              });
              return cliffCheck.warning ? (
                <div className="notice" role="alert">
                  <strong>{cliffCheck.warning}</strong>
                </div>
              ) : null;
            })()}
            <form
              className="form-grid"
              onSubmit={(e: FormEvent) => {
                e.preventDefault();
                void runAction(async () => {
                  await postJson("/api/workspace/dynamic-pricing-rules", {
                    propertyId,
                    roomTypeId: selectedRoomId || null,
                    ruleName,
                    fenceKind: "standard",
                    minOccupancyBps: 0,
                    maxOccupancyBps: 10000,
                    adjustmentBps: Number(ruleAdjBps),
                    currencyCode,
                    minRateMinor: ruleMinCap,
                    maxRateMinor: ruleMaxCap,
                  });
                  setRuleName("");
                }, "Dynamic pricing rule saved.");
              }}
            >
              <label>
                Rule Name
                <input
                  value={ruleName}
                  onChange={(e) => setRuleName(e.target.value)}
                  placeholder="High Demand Weekend Yield"
                  required
                />
              </label>
              <label>
                Room Category
                <select
                  value={selectedRoomId}
                  onChange={(e) => setSelectedRoomId(e.target.value)}
                >
                  <option value="">All room categories</option>
                  {rooms.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Adjustment (bps, e.g. 1200 = +12%)
                <input
                  type="number"
                  value={ruleAdjBps}
                  onChange={(e) => setRuleAdjBps(e.target.value)}
                  required
                />
              </label>
              <label>
                Hard Minimum Rate Cap (minor units)
                <input
                  type="number"
                  value={ruleMinCap}
                  onChange={(e) => setRuleMinCap(e.target.value)}
                  required
                />
              </label>
              <label>
                Hard Maximum Rate Cap (minor units)
                <input
                  type="number"
                  value={ruleMaxCap}
                  onChange={(e) => setRuleMaxCap(e.target.value)}
                  required
                />
              </label>
              <button className="button" type="submit" disabled={busy}>
                Save pricing rule
              </button>
            </form>
            {rooms.length > 0 && (
              <div style={{ marginTop: "0.75rem" }}>
                <button
                  type="button"
                  className="button outline"
                  disabled={busy}
                  onClick={() => {
                    void runAction(async () => {
                      await postJson(
                        "/api/workspace/rate-recommendations-generate",
                        {
                          propertyId,
                          roomTypeId: selectedRoomId || rooms[0].id,
                          horizonStart: businessDate,
                          horizonEnd: businessDate,
                        },
                      );
                    }, "Explainable rate recommendations generated.");
                  }}
                >
                  Generate rate recommendation
                </button>
              </div>
            )}
          </div>

          <div className="panel">
            <h3>Immutable Forecast Backtest Run (F-09)</h3>
            <form
              className="form-grid"
              onSubmit={(e: FormEvent) => {
                e.preventDefault();
                void runAction(async () => {
                  await postJson("/api/workspace/forecast-backtest", {
                    propertyId,
                    horizonStart: businessDate,
                    horizonEnd: businessDate,
                    predictedOccupancyBps: Number(btPredOcc),
                    predictedRevparMinor: btPredRevpar,
                  });
                }, "Immutable forecast backtest recorded.");
              }}
            >
              <label>
                Predicted Occupancy (bps)
                <input
                  type="number"
                  value={btPredOcc}
                  onChange={(e) => setBtPredOcc(e.target.value)}
                  required
                />
              </label>
              <label>
                Predicted RevPAR (minor units)
                <input
                  type="number"
                  value={btPredRevpar}
                  onChange={(e) => setBtPredRevpar(e.target.value)}
                  required
                />
              </label>
              <button className="button" type="submit" disabled={busy}>
                Run forecast backtest
              </button>
            </form>
          </div>
        </div>
      )}

      {snapshot && (
        <div className="panel">
          <h3>Rate Recommendations, Pricing Rules &amp; Parity Log</h3>
          <div
            className="table-wrap"
            tabIndex={0}
            role="region"
            aria-label="Rate recommendations table"
          >
            <table>
              <thead>
                <tr>
                  <th>Stay Date</th>
                  <th>Current</th>
                  <th>Recommended</th>
                  <th>Guardrail Band</th>
                  <th>Confidence</th>
                  <th>Status</th>
                  {writable && <th>Action</th>}
                </tr>
              </thead>
              <tbody>
                {snapshot.recommendations.length === 0 ? (
                  <tr>
                    <td colSpan={writable ? 7 : 6}>
                      No rate recommendations generated yet.
                    </td>
                  </tr>
                ) : (
                  snapshot.recommendations.map((rec) => (
                    <tr key={rec.id}>
                      <td>{rec.stay_date}</td>
                      <td>
                        {fmtMoney(
                          rec.current_rate_minor,
                          rec.currency_code,
                          locale,
                        )}
                      </td>
                      <td>
                        {fmtMoney(
                          rec.recommended_rate_minor,
                          rec.currency_code,
                          locale,
                        )}
                      </td>
                      <td>
                        {fmtMoney(rec.min_cap_minor, rec.currency_code, locale)}{" "}
                        –{" "}
                        {fmtMoney(rec.max_cap_minor, rec.currency_code, locale)}
                      </td>
                      <td>{fmtBps(rec.confidence_bps)}</td>
                      <td>{rec.status}</td>
                      {writable && (
                        <td>
                          {rec.status === "pending_review" ? (
                            <button
                              type="button"
                              className="button outline"
                              disabled={busy}
                              onClick={() => {
                                void runAction(async () => {
                                  await postJson(
                                    "/api/workspace/rate-recommendations-review",
                                    {
                                      propertyId,
                                      recommendationId: rec.id,
                                      decision: "approved",
                                      reviewNotes:
                                        "Approved in internal preview workbench.",
                                    },
                                  );
                                }, "Recommendation approved.");
                              }}
                            >
                              Approve
                            </button>
                          ) : (
                            "—"
                          )}
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <h4 style={{ marginTop: "1rem" }}>
            Competitor Parity &amp; Backtest History
          </h4>
          <div
            className="table-wrap"
            tabIndex={0}
            role="region"
            aria-label="Competitor rate snapshots and backtest runs"
          >
            <table>
              <thead>
                <tr>
                  <th>Competitor / Model</th>
                  <th>Date</th>
                  <th>Source / Severity</th>
                  <th>Competitor / Predicted</th>
                  <th>Ours / Actual</th>
                  <th>Gap / MAE</th>
                </tr>
              </thead>
              <tbody>
                {snapshot.competitors.map((c) => (
                  <tr key={c.id}>
                    <td>{c.competitor_name}</td>
                    <td>{c.stay_date}</td>
                    <td>{c.source_kind}</td>
                    <td>
                      {fmtMoney(
                        c.competitor_rate_minor,
                        c.currency_code,
                        locale,
                      )}
                    </td>
                    <td>
                      {fmtMoney(c.our_rate_minor, c.currency_code, locale)}
                    </td>
                    <td>
                      {fmtMoney(c.parity_gap_minor, c.currency_code, locale)}
                    </td>
                  </tr>
                ))}
                {snapshot.backtests.map((b) => (
                  <tr key={`bt-${b.id}`}>
                    <td>Backtest {b.model_version}</td>
                    <td>{b.horizon_start}</td>
                    <td>{b.alert_severity}</td>
                    <td>
                      {fmtMoney(
                        b.predicted_revpar_minor,
                        b.currency_code,
                        locale,
                      )}
                    </td>
                    <td>
                      {fmtMoney(b.actual_revpar_minor, b.currency_code, locale)}
                    </td>
                    <td>
                      {fmtMoney(b.mae_minor, b.currency_code, locale)} (
                      {fmtBps(b.mape_bps)})
                    </td>
                  </tr>
                ))}
                {snapshot.competitors.length === 0 &&
                  snapshot.backtests.length === 0 && (
                    <tr>
                      <td colSpan={6}>
                        No competitor snapshots or backtest runs yet.
                      </td>
                    </tr>
                  )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── 2. Guest Messaging, Loyalty, Grounded AI & KYC Workbench (/app/messaging) ─

export interface S5GuestGrowthOverview {
  boundaries: Array<{
    id: string;
    name: string;
    boundary_kind: string;
    sandbox_enabled: boolean;
    live_production_enabled: boolean;
    certification_status: string;
    notes: string;
  }>;
  templates: Array<{
    id: string;
    template_code: string;
    channel: string;
    locale: string;
    approval_status: string;
    body_template: string;
  }>;
  threads: Array<{
    id: string;
    channel: string;
    subject: string;
    handoff_status: string;
  }>;
  reviews: Array<{
    id: string;
    source_channel: string;
    overall_rating: number;
    sentiment_label: string;
    issue_status: string;
    comment: string;
  }>;
  reputationSummary: {
    totalReviews: number;
    averageRating: number | null;
    openIssues: number;
  };
  loyaltyProgram: {
    id: string;
    program_name: string;
    currency_code: string;
    silver_threshold: number;
    gold_threshold: number;
    platinum_threshold: number;
    member_discount_bps: number;
  } | null;
  loyaltyAccounts: Array<{
    id: string;
    first_name: string;
    last_name: string;
    tier: string;
    points_balance: number;
    lifetime_points: number;
    referral_code: string;
  }>;
  knowledgeBase: Array<{
    id: string;
    topic: string;
    locale: string;
    answer_text: string;
  }>;
  digitalCheckins: Array<{
    id: string;
    first_name: string;
    last_name: string;
    document_type: string;
    masked_document_number: string;
    verification_status: string;
  }>;
}

export function S5MessagingLoyaltyWorkbench({
  propertyId,
  currencyCode,
  countryCode,
  writable,
  schemaReady = true,
  guests,
  overview,
}: {
  propertyId: string;
  currencyCode: string;
  countryCode: string;
  writable: boolean;
  schemaReady?: boolean;
  guests: Array<{ id: string; first_name: string; last_name: string }>;
  overview: S5GuestGrowthOverview | null;
}) {
  const router = useRouter();
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const [tplCode, setTplCode] = useState("");
  const [tplBody, setTplBody] = useState("");

  const [selectedGuestId, setSelectedGuestId] = useState(guests[0]?.id ?? "");
  const [msgBody, setMsgBody] = useState("");
  const [consentChannel, setConsentChannel] = useState("marketing_whatsapp");

  const [kbTopic, setKbTopic] = useState("");
  const [kbKeywords, setKbKeywords] = useState("");
  const [kbAnswer, setKbAnswer] = useState("");
  const [aiQuestion, setAiQuestion] = useState("");
  const [aiResponse, setAiResponse] = useState<{
    answer: string;
    requiresHumanHandoff: boolean;
    handoffReason: string | null;
  } | null>(null);

  const [loyaltyName, setLoyaltyName] = useState("StayPunch Circle");
  const [kycDocNum, setKycDocNum] = useState("");

  async function runAction(fn: () => Promise<void>, okMessage: string) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await fn();
      setNotice(okMessage);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Operation failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack">
      <div className="panel">
        <div className="panel-head">
          <h2>Guest Messaging, Loyalty, Grounded FAQ Concierge &amp; KYC</h2>
          <span className="badge soon">External Messaging Disabled</span>
        </div>
        <p className="muted">
          Consent-gated WhatsApp/Email/SMS templates (blocked without active
          opt-in), unified inbox, reviews, loyalty ledger, property-grounded FAQ
          concierge with human handoff, and masked digital KYC. Live WhatsApp
          BSP and external AI provider dispatch remain disabled until certified.
        </p>
        {!schemaReady && (
          <div className="notice" role="status">
            <strong>Stage S5 Database Migration Pending:</strong> The Stage S5
            guest growth tables have not yet been applied to this database
            environment.
          </div>
        )}
        {notice && (
          <div className="notice" role="status">
            {notice}
          </div>
        )}
        {error && (
          <div className="error" role="alert">
            {error}
          </div>
        )}
      </div>

      {overview && (
        <div className="panel">
          <h3>Fail-Closed External Provider Boundaries (J-01, J-10)</h3>
          <div
            className="table-wrap"
            tabIndex={0}
            role="region"
            aria-label="Growth provider boundaries"
          >
            <table>
              <thead>
                <tr>
                  <th>Provider Boundary</th>
                  <th>Kind</th>
                  <th>Certification</th>
                  <th>Sandbox</th>
                  <th>Live Production</th>
                </tr>
              </thead>
              <tbody>
                {overview.boundaries.map((b) => (
                  <tr key={b.id}>
                    <td>{b.name}</td>
                    <td>{b.boundary_kind}</td>
                    <td>{b.certification_status}</td>
                    <td>{b.sandbox_enabled ? "Enabled" : "Disabled"}</td>
                    <td>
                      {b.live_production_enabled
                        ? "Live"
                        : "Live Disabled (DB Lock)"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {schemaReady && writable && (
        <div className="dashboard-grid">
          <div className="panel">
            <h3>Approved Message Template (J-01, J-02)</h3>
            <form
              className="form-grid"
              onSubmit={(e: FormEvent) => {
                e.preventDefault();
                void runAction(async () => {
                  await postJson("/api/workspace/message-templates", {
                    propertyId,
                    templateCode: tplCode,
                    channel: "whatsapp",
                    locale: "en",
                    bodyTemplate: tplBody,
                  });
                  setTplCode("");
                  setTplBody("");
                }, "Message template saved.");
              }}
            >
              <label>
                Template Code (lowercase slug)
                <input
                  value={tplCode}
                  onChange={(e) => setTplCode(e.target.value)}
                  placeholder="pre_arrival_welcome"
                  required
                />
              </label>
              <label>
                Template Body
                <textarea
                  value={tplBody}
                  onChange={(e) => setTplBody(e.target.value)}
                  placeholder="Welcome! Check-in starts at 14:00 local time."
                  required
                />
              </label>
              <button className="button" type="submit" disabled={busy}>
                Save message template
              </button>
            </form>
          </div>

          <div className="panel">
            <h3>Consent-Gated Sandbox Message Dispatch (J-01, J-03)</h3>
            <form
              className="form-grid"
              onSubmit={(e: FormEvent) => {
                e.preventDefault();
                void runAction(async () => {
                  await postJson("/api/workspace/guest-messages-dispatch", {
                    propertyId,
                    guestId: selectedGuestId,
                    channel: "whatsapp",
                    consentChannel,
                    body: msgBody,
                  });
                  setMsgBody("");
                }, "Sandbox guest message dispatched and logged.");
              }}
            >
              <label>
                Guest
                <select
                  value={selectedGuestId}
                  onChange={(e) => setSelectedGuestId(e.target.value)}
                  required
                >
                  <option value="">Select guest</option>
                  {guests.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.first_name} {g.last_name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Consent Purpose
                <select
                  value={consentChannel}
                  onChange={(e) => setConsentChannel(e.target.value)}
                >
                  <option value="marketing_whatsapp">
                    Marketing WhatsApp (opt-in required)
                  </option>
                  <option value="marketing_email">
                    Marketing Email (opt-in required)
                  </option>
                  <option value="service">Transactional Service</option>
                </select>
              </label>
              <label>
                Message Body
                <textarea
                  value={msgBody}
                  onChange={(e) => setMsgBody(e.target.value)}
                  placeholder="Your suite is ready for check-in."
                  required
                />
              </label>
              <button
                className="button"
                type="submit"
                disabled={busy || !selectedGuestId}
              >
                Dispatch sandbox message
              </button>
            </form>
          </div>

          <div className="panel">
            <h3>
              Property Knowledge Base &amp; Grounded AI Concierge (J-07, J-08)
            </h3>
            <form
              className="form-grid"
              onSubmit={(e: FormEvent) => {
                e.preventDefault();
                void runAction(async () => {
                  await postJson("/api/workspace/knowledge-base", {
                    propertyId,
                    topic: kbTopic,
                    locale: "en",
                    keywords: kbKeywords
                      .split(",")
                      .map((k) => k.trim())
                      .filter(Boolean),
                    answerText: kbAnswer,
                  });
                  setKbTopic("");
                  setKbKeywords("");
                  setKbAnswer("");
                }, "Knowledge base entry saved.");
              }}
            >
              <label>
                FAQ Topic
                <input
                  value={kbTopic}
                  onChange={(e) => setKbTopic(e.target.value)}
                  placeholder="Breakfast Hours"
                  required
                />
              </label>
              <label>
                Grounding Keywords (comma-separated)
                <input
                  value={kbKeywords}
                  onChange={(e) => setKbKeywords(e.target.value)}
                  placeholder="breakfast, morning, buffet, hours"
                  required
                />
              </label>
              <label>
                Verified Property Answer
                <textarea
                  value={kbAnswer}
                  onChange={(e) => setKbAnswer(e.target.value)}
                  placeholder="Complimentary breakfast is served daily from 07:30 to 10:30."
                  required
                />
              </label>
              <button className="button" type="submit" disabled={busy}>
                Save knowledge base FAQ
              </button>
            </form>

            <form
              className="form-grid"
              style={{ marginTop: "1rem" }}
              onSubmit={(e: FormEvent) => {
                e.preventDefault();
                void runAction(async () => {
                  const res = await postJson(
                    "/api/workspace/ai-concierge-ask",
                    {
                      propertyId,
                      guestId: selectedGuestId || null,
                      channel: "web_chat",
                      question: aiQuestion,
                    },
                  );
                  setAiResponse({
                    answer: String(res.record?.replyText ?? ""),
                    requiresHumanHandoff: Boolean(
                      res.record?.requiresHumanHandoff,
                    ),
                    handoffReason: res.record?.handoffReason ?? null,
                  });
                }, "Grounded AI concierge response generated.");
              }}
            >
              <label>
                Ask Grounded AI Concierge
                <input
                  value={aiQuestion}
                  onChange={(e) => setAiQuestion(e.target.value)}
                  placeholder="What time is breakfast?"
                  required
                />
              </label>
              <button className="button outline" type="submit" disabled={busy}>
                Ask AI concierge
              </button>
            </form>
            {aiResponse && (
              <div
                className="notice"
                role="status"
                style={{ marginTop: "0.75rem" }}
              >
                <strong>Concierge Reply:</strong> {aiResponse.answer}
                {aiResponse.requiresHumanHandoff && (
                  <div>
                    <strong>Human Handoff Required:</strong>{" "}
                    {aiResponse.handoffReason ?? "Escalated to front desk"}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="panel">
            <h3>
              Loyalty Program &amp; Masked Digital Check-in KYC (J-06, J-09)
            </h3>
            <form
              className="form-grid"
              onSubmit={(e: FormEvent) => {
                e.preventDefault();
                void runAction(async () => {
                  await postJson("/api/workspace/loyalty-program", {
                    propertyId,
                    programName: loyaltyName,
                    currencyCode,
                  });
                }, "Loyalty program saved.");
              }}
            >
              <label>
                Loyalty Program Name
                <input
                  value={loyaltyName}
                  onChange={(e) => setLoyaltyName(e.target.value)}
                  required
                />
              </label>
              <button className="button" type="submit" disabled={busy}>
                Save loyalty program
              </button>
            </form>

            <form
              className="form-grid"
              style={{ marginTop: "1rem" }}
              onSubmit={(e: FormEvent) => {
                e.preventDefault();
                void runAction(async () => {
                  await postJson("/api/workspace/digital-checkin", {
                    propertyId,
                    guestId: selectedGuestId,
                    jurisdictionCountry: countryCode,
                    documentType: "passport",
                    rawDocumentNumber: kycDocNum,
                    consentRecorded: true,
                    estimatedArrivalTime: "15:00",
                  });
                  setKycDocNum("");
                }, "Masked digital check-in KYC submitted.");
              }}
            >
              <label>
                Passport / ID Number (auto-masked before storage)
                <input
                  value={kycDocNum}
                  onChange={(e) => setKycDocNum(e.target.value)}
                  placeholder="P98765432"
                  required
                />
              </label>
              <button
                className="button outline"
                type="submit"
                disabled={busy || !selectedGuestId}
              >
                Submit masked KYC check-in
              </button>
            </form>
          </div>
        </div>
      )}

      {overview && (
        <div className="panel">
          <h3>Templates, Inbox Threads, Knowledge Base &amp; Masked KYC Log</h3>
          <div
            className="table-wrap"
            tabIndex={0}
            role="region"
            aria-label="Guest messaging and KYC records"
          >
            <table>
              <thead>
                <tr>
                  <th>Record Type</th>
                  <th>Identifier / Topic</th>
                  <th>Channel / Document</th>
                  <th>Status / Details</th>
                </tr>
              </thead>
              <tbody>
                {overview.templates.map((t) => (
                  <tr key={t.id}>
                    <td>Template</td>
                    <td>{t.template_code}</td>
                    <td>{t.channel}</td>
                    <td>{t.approval_status}</td>
                  </tr>
                ))}
                {overview.knowledgeBase.map((k) => (
                  <tr key={k.id}>
                    <td>FAQ Knowledge</td>
                    <td>{k.topic}</td>
                    <td>{k.locale}</td>
                    <td>{k.answer_text}</td>
                  </tr>
                ))}
                {overview.digitalCheckins.map((d) => (
                  <tr key={d.id}>
                    <td>Digital KYC</td>
                    <td>
                      {d.first_name} {d.last_name}
                    </td>
                    <td>
                      {d.document_type} · {d.masked_document_number}
                    </td>
                    <td>{d.verification_status}</td>
                  </tr>
                ))}
                {overview.templates.length === 0 &&
                  overview.knowledgeBase.length === 0 &&
                  overview.digitalCheckins.length === 0 && (
                    <tr>
                      <td colSpan={4}>No guest growth records created yet.</td>
                    </tr>
                  )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── 3. Distribution, Metasearch, Campaigns, Website SEO & Group Sales (/app/growth) ─

export interface S5DistributionGrowthOverview {
  contractedRates: Array<{
    id: string;
    partner_code: string;
    partner_name: string;
    partner_kind: string;
    currency_code: string;
    contracted_net_rate_minor: string;
    commission_bps: number;
    valid_from_iso: string;
    valid_to_iso: string;
    status: string;
  }>;
  feedProfiles: Array<{
    id: string;
    channel_kind: string;
    partner_label: string;
    feed_currency: string;
    commercial_agreement_status: string;
    live_production_enabled: boolean;
  }>;
  parityChecks: Array<{
    id: string;
    stay_date_iso: string;
    currency_code: string;
    feed_price_minor: string;
    landing_page_price_minor: string;
    parity_status: string;
    eligibility_status: string;
  }>;
  campaigns: Array<{
    id: string;
    campaign_code: string;
    campaign_name: string;
    channel: string;
    currency_code: string;
    spend_minor: string;
    attributed_revenue_minor: string;
    metrics: {
      roas: number | null;
      ctrPct: number;
      bookingConversionPct: number;
    };
  }>;
  abandonedCarts: Array<{
    id: string;
    guest_email: string;
    check_in_iso: string;
    check_out_iso: string;
    currency_code: string;
    quoted_total_minor: string;
    recovery_status: string;
  }>;
  websitePages: Array<{
    id: string;
    slug: string;
    locale: string;
    page_title: string;
    schema_type: string;
    ai_search_summary: string;
    publish_state: string;
  }>;
  otaLocalizations: Array<{
    id: string;
    channel_id: string;
    locale: string;
    localized_title: string;
    health_score: number;
    channel_promo_label: string;
  }>;
  groupSalesLeads: Array<{
    id: string;
    lead_code: string;
    account_name: string;
    event_kind: string;
    room_nights_requested: number;
    currency_code: string;
    projected_revenue_minor: string;
    win_probability_pct: number;
    pipeline_stage: string;
  }>;
  pipelineRollup: {
    byCurrency: Array<{
      currencyCode: string;
      leadCount: number;
      roomNightsTotal: number;
      totalProjectedMinor: string;
      weightedProjectedMinor: string;
      wonMinor: string;
    }>;
  };
}

export function S5GrowthDistributionWorkbench({
  propertyId,
  businessDate,
  currencyCode,
  locale,
  writable,
  schemaReady = true,
  overview,
}: {
  propertyId: string;
  businessDate: string;
  currencyCode: string;
  locale: string;
  writable: boolean;
  schemaReady?: boolean;
  overview: S5DistributionGrowthOverview | null;
}) {
  const router = useRouter();
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const [partnerCode, setPartnerCode] = useState("");
  const [partnerName, setPartnerName] = useState("");
  const [partnerRate, setPartnerRate] = useState("11500");

  const [feedLabel, setFeedLabel] = useState("Google Hotel Center Sandbox");
  const [feedPrice, setFeedPrice] = useState("15000");
  const [landingPrice, setLandingPrice] = useState("15000");

  const [campCode, setCampCode] = useState("");
  const [campName, setCampName] = useState("");
  const [campSpend, setCampSpend] = useState("50000");
  const [campRev, setCampRev] = useState("240000");

  const [pageSlug, setPageSlug] = useState("direct-stays");
  const [pageTitle, setPageTitle] = useState("");

  const [locTitle, setLocTitle] = useState("");
  const [locDesc, setLocDesc] = useState("");

  const [leadCode, setLeadCode] = useState("");
  const [leadAccount, setLeadAccount] = useState("");
  const [leadRevenue, setLeadRevenue] = useState("850000");

  async function runAction(fn: () => Promise<void>, okMessage: string) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await fn();
      setNotice(okMessage);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Operation failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack">
      <div className="panel">
        <div className="panel-head">
          <h2>
            Distribution, Metasearch/GDS, Campaigns, Website SEO &amp; Group
            Sales
          </h2>
          <span className="badge soon">External Feeds Disabled</span>
        </div>
        <p className="muted">
          Contracted corporate and agent net rates, Google Hotel Ads &amp; GDS
          feed profiles, landing-page price parity monitoring, ROAS &amp;
          conversion funnels, consent-gated abandoned-cart recovery, Schema.org
          JSON-LD SEO builder, OTA content localization health, and group/event
          sales pipeline. Live external feeds remain disabled until certified.
        </p>
        {!schemaReady && (
          <div className="notice" role="status">
            <strong>Stage S5 Database Migration Pending:</strong> The Stage S5
            distribution &amp; growth tables have not yet been applied to this
            database environment.
          </div>
        )}
        {notice && (
          <div className="notice" role="status">
            {notice}
          </div>
        )}
        {error && (
          <div className="error" role="alert">
            {error}
          </div>
        )}
      </div>

      {schemaReady && writable && (
        <div className="dashboard-grid">
          <div className="panel">
            <h3>Contracted Partner Net Rate (K-01)</h3>
            <form
              className="form-grid"
              onSubmit={(e: FormEvent) => {
                e.preventDefault();
                void runAction(async () => {
                  await postJson("/api/workspace/contracted-partner-rates", {
                    propertyId,
                    partnerKind: "corporate",
                    partnerCode,
                    partnerName,
                    currencyCode,
                    contractedNetRateMinor: partnerRate,
                    commissionBps: 800,
                    validFrom: businessDate,
                    validTo: "2027-12-31",
                  });
                  setPartnerCode("");
                  setPartnerName("");
                }, "Contracted partner rate saved.");
              }}
            >
              <label>
                Partner Code (UPPERCASE)
                <input
                  value={partnerCode}
                  onChange={(e) => setPartnerCode(e.target.value)}
                  placeholder="CORP-01"
                  required
                />
              </label>
              <label>
                Partner Name
                <input
                  value={partnerName}
                  onChange={(e) => setPartnerName(e.target.value)}
                  placeholder="Global Travel Partners"
                  required
                />
              </label>
              <label>
                Contracted Net Rate (minor units)
                <input
                  type="number"
                  value={partnerRate}
                  onChange={(e) => setPartnerRate(e.target.value)}
                  required
                />
              </label>
              <button className="button" type="submit" disabled={busy}>
                Save contracted rate
              </button>
            </form>
          </div>

          <div className="panel">
            <h3>
              Metasearch / GDS Boundary &amp; Price Parity (K-02, K-03, K-04)
            </h3>
            <form
              className="form-grid"
              onSubmit={(e: FormEvent) => {
                e.preventDefault();
                void runAction(async () => {
                  await postJson("/api/workspace/metasearch-feed-profiles", {
                    propertyId,
                    channelKind: "google_hotel_ads",
                    partnerMode: "sandbox_mock",
                    partnerLabel: feedLabel,
                    feedCurrency: currencyCode,
                  });
                }, "Metasearch sandbox feed profile saved (live production locked off).");
              }}
            >
              <label>
                Google Hotel Ads Partner Label
                <input
                  value={feedLabel}
                  onChange={(e) => setFeedLabel(e.target.value)}
                  required
                />
              </label>
              <button className="button" type="submit" disabled={busy}>
                Save metasearch profile
              </button>
            </form>

            <form
              className="form-grid"
              style={{ marginTop: "0.75rem" }}
              onSubmit={(e: FormEvent) => {
                e.preventDefault();
                void runAction(async () => {
                  await postJson("/api/workspace/price-parity-checks", {
                    propertyId,
                    checkDate: businessDate,
                    stayDate: businessDate,
                    currencyCode,
                    feedPriceMinor: feedPrice,
                    landingPagePriceMinor: landingPrice,
                    contentComplete: true,
                  });
                }, "Price parity check recorded.");
              }}
            >
              <label>
                Feed Price (minor units)
                <input
                  type="number"
                  value={feedPrice}
                  onChange={(e) => setFeedPrice(e.target.value)}
                  required
                />
              </label>
              <label>
                Landing Page Price (minor units)
                <input
                  type="number"
                  value={landingPrice}
                  onChange={(e) => setLandingPrice(e.target.value)}
                  required
                />
              </label>
              <button className="button outline" type="submit" disabled={busy}>
                Record parity check
              </button>
            </form>
          </div>

          <div className="panel">
            <h3>Marketing Campaign &amp; Direct ROAS (K-05, K-06)</h3>
            <form
              className="form-grid"
              onSubmit={(e: FormEvent) => {
                e.preventDefault();
                void runAction(async () => {
                  await postJson("/api/workspace/marketing-campaigns", {
                    propertyId,
                    campaignCode: campCode,
                    campaignName: campName,
                    channel: "google_ads",
                    utmSource: "google",
                    utmMedium: "cpc",
                    currencyCode,
                    spendMinor: campSpend,
                    attributedRevenueMinor: campRev,
                    impressions: 12000,
                    clicks: 600,
                    bookingStarts: 90,
                    confirmedBookings: 24,
                  });
                  setCampCode("");
                  setCampName("");
                }, "Marketing campaign & ROAS saved.");
              }}
            >
              <label>
                Campaign Code (lowercase slug)
                <input
                  value={campCode}
                  onChange={(e) => setCampCode(e.target.value)}
                  placeholder="direct-search-q4"
                  required
                />
              </label>
              <label>
                Campaign Name
                <input
                  value={campName}
                  onChange={(e) => setCampName(e.target.value)}
                  placeholder="Direct Brand Search"
                  required
                />
              </label>
              <label>
                Ad Spend (minor units)
                <input
                  type="number"
                  value={campSpend}
                  onChange={(e) => setCampSpend(e.target.value)}
                  required
                />
              </label>
              <label>
                Attributed Revenue (minor units)
                <input
                  type="number"
                  value={campRev}
                  onChange={(e) => setCampRev(e.target.value)}
                  required
                />
              </label>
              <button className="button" type="submit" disabled={busy}>
                Save campaign &amp; ROAS
              </button>
            </form>
          </div>

          <div className="panel">
            <h3>Website SEO JSON-LD &amp; OTA Localization (K-07, K-08)</h3>
            <form
              className="form-grid"
              onSubmit={(e: FormEvent) => {
                e.preventDefault();
                void runAction(async () => {
                  await postJson("/api/workspace/website-pages", {
                    propertyId,
                    slug: pageSlug,
                    locale: "en",
                    pageTitle,
                    schemaType: "Hotel",
                    publishState: "internal_preview_ready",
                  });
                  setPageTitle("");
                }, "Website SEO page & JSON-LD generated.");
              }}
            >
              <label>
                Page Slug
                <input
                  value={pageSlug}
                  onChange={(e) => setPageSlug(e.target.value)}
                  required
                />
              </label>
              <label>
                SEO Page Title
                <input
                  value={pageTitle}
                  onChange={(e) => setPageTitle(e.target.value)}
                  placeholder="Book Direct — Luxury Suites"
                  required
                />
              </label>
              <button className="button" type="submit" disabled={busy}>
                Generate SEO page
              </button>
            </form>

            <form
              className="form-grid"
              style={{ marginTop: "0.75rem" }}
              onSubmit={(e: FormEvent) => {
                e.preventDefault();
                void runAction(async () => {
                  await postJson("/api/workspace/ota-content-localizations", {
                    propertyId,
                    channelId: "booking-com",
                    locale: "en-US",
                    localizedTitle: locTitle,
                    localizedDescription: locDesc,
                    amenityHighlights: [
                      "Free Wi-Fi",
                      "Breakfast",
                      "Pool",
                      "Airport Shuttle",
                    ],
                    photoCount: 10,
                    channelPromoLabel: "Direct Mobile Deal",
                    channelPromoDiscountBps: 1000,
                  });
                  setLocTitle("");
                  setLocDesc("");
                }, "OTA content localization & health score saved.");
              }}
            >
              <label>
                Localized OTA Listing Title (Booking.com)
                <input
                  value={locTitle}
                  onChange={(e) => setLocTitle(e.target.value)}
                  placeholder="Canopy Suites — Boutique Eco Retreat"
                  required
                />
              </label>
              <label>
                Localized Description (&gt;= 120 chars for full score)
                <textarea
                  value={locDesc}
                  onChange={(e) => setLocDesc(e.target.value)}
                  placeholder="Spacious suites surrounded by lush gardens, featuring organic local cuisine, high-speed Wi-Fi, wellness spa, and serene mountain views."
                  required
                />
              </label>
              <button className="button outline" type="submit" disabled={busy}>
                Score OTA localization
              </button>
            </form>
          </div>

          <div className="panel">
            <h3>Group &amp; Event Sales Pipeline Lead (K-09)</h3>
            <form
              className="form-grid"
              onSubmit={(e: FormEvent) => {
                e.preventDefault();
                void runAction(async () => {
                  await postJson("/api/workspace/group-sales-leads", {
                    propertyId,
                    leadCode,
                    accountName: leadAccount,
                    eventKind: "conference",
                    checkIn: businessDate,
                    checkOut: "2027-01-15",
                    roomNightsRequested: 60,
                    currencyCode,
                    projectedRevenueMinor: leadRevenue,
                    winProbabilityPct: 60,
                    pipelineStage: "proposal_sent",
                  });
                  setLeadCode("");
                  setLeadAccount("");
                }, "Group sales lead saved.");
              }}
            >
              <label>
                Lead Code (UPPERCASE)
                <input
                  value={leadCode}
                  onChange={(e) => setLeadCode(e.target.value)}
                  placeholder="GRP-2026-01"
                  required
                />
              </label>
              <label>
                Account / Event Name
                <input
                  value={leadAccount}
                  onChange={(e) => setLeadAccount(e.target.value)}
                  placeholder="Annual Leadership Retreat"
                  required
                />
              </label>
              <label>
                Projected Revenue (minor units)
                <input
                  type="number"
                  value={leadRevenue}
                  onChange={(e) => setLeadRevenue(e.target.value)}
                  required
                />
              </label>
              <button className="button" type="submit" disabled={busy}>
                Save group sales lead
              </button>
            </form>
          </div>
        </div>
      )}

      {overview && (
        <div className="panel">
          <h3>Commercial Distribution, Campaigns, SEO &amp; Group Pipeline</h3>
          <div
            className="table-wrap"
            tabIndex={0}
            role="region"
            aria-label="Distribution and growth summary table"
          >
            <table>
              <thead>
                <tr>
                  <th>Domain</th>
                  <th>Identifier / Title</th>
                  <th>Channel / Stage</th>
                  <th>Value / Score / Status</th>
                </tr>
              </thead>
              <tbody>
                {overview.contractedRates.map((r) => (
                  <tr key={r.id}>
                    <td>Contracted Rate</td>
                    <td>
                      {r.partner_code} · {r.partner_name}
                    </td>
                    <td>{r.partner_kind}</td>
                    <td>
                      {fmtMoney(
                        r.contracted_net_rate_minor,
                        r.currency_code,
                        locale,
                      )}{" "}
                      ({fmtBps(r.commission_bps)} comm)
                    </td>
                  </tr>
                ))}
                {overview.feedProfiles.map((f) => (
                  <tr key={f.id}>
                    <td>Metasearch / GDS</td>
                    <td>{f.partner_label}</td>
                    <td>{f.channel_kind}</td>
                    <td>
                      {f.live_production_enabled
                        ? "Live"
                        : "Live Disabled (DB Lock)"}
                    </td>
                  </tr>
                ))}
                {overview.parityChecks.map((p) => (
                  <tr key={p.id}>
                    <td>Price Parity</td>
                    <td>Stay {p.stay_date_iso}</td>
                    <td>{p.parity_status}</td>
                    <td>
                      {p.eligibility_status} · Feed{" "}
                      {fmtMoney(p.feed_price_minor, p.currency_code, locale)} vs
                      Landing{" "}
                      {fmtMoney(
                        p.landing_page_price_minor,
                        p.currency_code,
                        locale,
                      )}
                    </td>
                  </tr>
                ))}
                {overview.campaigns.map((c) => (
                  <tr key={c.id}>
                    <td>Campaign ROAS</td>
                    <td>{c.campaign_name}</td>
                    <td>{c.channel}</td>
                    <td>
                      ROAS{" "}
                      {c.metrics.roas !== null ? `${c.metrics.roas}x` : "—"} ·
                      Conv {c.metrics.bookingConversionPct}%
                    </td>
                  </tr>
                ))}
                {overview.websitePages.map((w) => (
                  <tr key={w.id}>
                    <td>Website SEO</td>
                    <td>
                      /{w.slug} · {w.page_title}
                    </td>
                    <td>JSON-LD {w.schema_type}</td>
                    <td>{w.publish_state}</td>
                  </tr>
                ))}
                {overview.otaLocalizations.map((o) => (
                  <tr key={o.id}>
                    <td>OTA Localization</td>
                    <td>
                      {o.channel_id} ({o.locale}) · {o.localized_title}
                    </td>
                    <td>{o.channel_promo_label || "Standard"}</td>
                    <td>Health Score {o.health_score}/100</td>
                  </tr>
                ))}
                {overview.groupSalesLeads.map((l) => (
                  <tr key={l.id}>
                    <td>Group Sales</td>
                    <td>
                      {l.lead_code} · {l.account_name}
                    </td>
                    <td>{l.pipeline_stage}</td>
                    <td>
                      {fmtMoney(
                        l.projected_revenue_minor,
                        l.currency_code,
                        locale,
                      )}{" "}
                      ({l.win_probability_pct}% win)
                    </td>
                  </tr>
                ))}
                {overview.contractedRates.length === 0 &&
                  overview.feedProfiles.length === 0 &&
                  overview.campaigns.length === 0 &&
                  overview.websitePages.length === 0 &&
                  overview.otaLocalizations.length === 0 &&
                  overview.groupSalesLeads.length === 0 && (
                    <tr>
                      <td colSpan={4}>
                        No commercial distribution or growth records yet.
                      </td>
                    </tr>
                  )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
