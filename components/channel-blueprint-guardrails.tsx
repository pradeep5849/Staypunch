"use client";

import { useState } from "react";
import { evaluateIndiaGstCliffGuardrail } from "../lib/s1b/gst-guardrails";
import {
  buildOtaMappingPitfallChecklist,
  evaluateSameDayCutoffRolloverWarning,
  validateProviderEntityCaps,
} from "../lib/s4/ari-coalescer";

export function ChannelBlueprintGuardrailsCard({
  currencyCode,
  channelId,
  roomTypeCount,
  ratePlanCount,
  channelCount,
  taxCount,
  sampleBaseNightlyMinor,
  markupBps,
}: {
  currencyCode: string;
  channelId: string;
  roomTypeCount: number;
  ratePlanCount: number;
  channelCount: number;
  taxCount: number;
  sampleBaseNightlyMinor: number;
  markupBps: number;
}) {
  const [cutoffTime, setCutoffTime] = useState("00:00");
  const [cutoffDays, setCutoffDays] = useState("0");

  const baseBig = BigInt(Math.max(0, Math.round(sampleBaseNightlyMinor)));
  const postMarkup =
    baseBig +
    (baseBig * BigInt(Math.round(markupBps)) + BigInt(5000)) / BigInt(10000);
  const cliff = evaluateIndiaGstCliffGuardrail({
    currencyCode,
    nightlyBaseMinor: postMarkup,
    contextLabel: `${channelId} markup`,
  });
  const cutoff = evaluateSameDayCutoffRolloverWarning({
    cutoffTimeHHMM: cutoffTime,
    cutoffDaysBeforeArrival: Number(cutoffDays) || 0,
  });
  const caps = validateProviderEntityCaps({
    activeOrgApiKeys: 2,
    propertyApiKeys: 0,
    propertyWebhooks: 0,
    orgGlobalWebhooks: 1,
    channelsPerProperty: channelCount,
    taxesPerProperty: taxCount,
    taxSetsPerProperty: 1,
    cancellationPoliciesPerProperty: 1,
    hotelPoliciesPerProperty: 1,
    extrasPerProperty: 0,
    roomTypesPerProperty: roomTypeCount,
    ratePlansPerProperty: ratePlanCount,
    duplicateOtaConnections: 0,
    firstLiveOtaAuthorized: false,
  });
  const checklist = buildOtaMappingPitfallChecklist(channelId);

  return (
    <section className="panel" aria-label="Channel connectivity guardrails">
      <h3>Connectivity Guardrails, GST-Cliff Simulator &amp; Entity Caps</h3>
      {cliff.warning && (
        <div className="notice" role="alert">
          <strong>{cliff.warning}</strong>
        </div>
      )}
      <p className="small muted">
        <strong>Non-stacking precedence rule:</strong> Mapping-level commercial
        rules override connection-level rules restriction-by-restriction rather
        than stacking. Always push non-zero initial rates &amp; restrictions
        before activating any channel mapping.
      </p>
      <div className="field-grid" style={{ marginTop: 8 }}>
        <div className="field">
          <label htmlFor="bp-cutoff-time">Same-day cut-off time check</label>
          <input
            id="bp-cutoff-time"
            type="time"
            value={cutoffTime}
            onChange={(e) => setCutoffTime(e.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor="bp-cutoff-days">Days before arrival</label>
          <input
            id="bp-cutoff-days"
            type="number"
            min={0}
            max={30}
            value={cutoffDays}
            onChange={(e) => setCutoffDays(e.target.value)}
          />
        </div>
      </div>
      {cutoff.warning && (
        <p className="small" style={{ color: "#9a3412", marginTop: 6 }}>
          <strong>Rollover warning:</strong> {cutoff.warning}
          {cutoff.recommendedSetting ? ` (${cutoff.recommendedSetting})` : ""}
        </p>
      )}
      <div style={{ marginTop: 10 }}>
        <p className="small">
          <strong>Provider entity-cap preflight:</strong>{" "}
          {caps.passedHardCaps ? (
            <span className="badge teal">Within safe limits</span>
          ) : (
            <span className="badge" style={{ background: "#fee2e2" }}>
              {caps.hardCapErrors.length} violation(s)
            </span>
          )}{" "}
          {caps.overageWarnings.length > 0 && (
            <span className="muted">
              ({caps.overageWarnings.length} billing overage warning)
            </span>
          )}
        </p>
        {caps.hardCapErrors.map((v, i) => (
          <p key={`v-${i}`} className="small" style={{ color: "#991b1b" }}>
            • {v}
          </p>
        ))}
        {caps.overageWarnings.map((w, i) => (
          <p key={`w-${i}`} className="small" style={{ color: "#9a3412" }}>
            • {w}
          </p>
        ))}
      </div>
      <details style={{ marginTop: 10 }}>
        <summary className="small" style={{ cursor: "pointer" }}>
          OTA Mapping Pitfall Checklist ({checklist.length} items for{" "}
          {channelId || "selected channel"})
        </summary>
        <ul className="small muted" style={{ marginTop: 6, paddingLeft: 18 }}>
          {checklist.map((rule, idx) => (
            <li key={`pitfall-${idx}`}>{rule}</li>
          ))}
        </ul>
      </details>
    </section>
  );
}
