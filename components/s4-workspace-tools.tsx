"use client";

import { useState, type FormEvent } from "react";
import { ChannelCalendar, type CalendarChange } from "./channel-calendar";
import { useRouter } from "next/navigation";
import { formatMinorCurrency } from "../lib/global/currency";
import { ChannelBlueprintGuardrailsCard } from "./channel-blueprint-guardrails";

function makeS4Key(prefix: string): string {
  return `${prefix}-${globalThis.crypto.randomUUID()}`;
}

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

export interface S4ChannelOption {
  id: string;
  name: string;
  channel_kind: string;
  supports_content_sync: boolean;
}

export interface S4ProviderOption {
  id: string;
  name: string;
  provider_kind: string;
  supported_channels: string[];
  certification_status: string;
  sandbox_enabled: boolean;
  live_production_enabled: boolean;
  capabilities?: Record<string, unknown>;
  notes?: string;
}

export interface S4RouteRow {
  id: string;
  channel_id: string;
  channel_name: string;
  connectivity_provider_id: string;
  provider_name: string;
  environment_mode: string;
  route_status: string;
  external_property_id: string;
  sync_mode: string;
  last_latency_ms: number | null;
  consecutive_failures: number;
  last_error_code: string | null;
}

export function S4ChannelManagerWorkbench({
  propertyId,
  businessDate,
  currencyCode,
  locale,
  writable,
  schemaReady = true,
  channels,
  providers,
  routes,
  credentials,
  rooms,
  ratePlans,
  roomMappings,
  rateMappings,
  commercialRules,
  outbox,
  migrations,
  reconciliations,
  payouts,
  healthAlerts,
}: {
  propertyId: string;
  businessDate: string;
  currencyCode: string;
  locale: string;
  writable: boolean;
  schemaReady?: boolean;
  channels: S4ChannelOption[];
  providers: S4ProviderOption[];
  routes: S4RouteRow[];
  credentials: {
    id: string;
    route_id: string;
    connectivity_provider_id: string;
    storage_mode: string;
    credential_label: string;
    secret_fingerprint: string;
    status: string;
  }[];
  rooms: { id: string; name: string }[];
  ratePlans: { id: string; code: string; name: string }[];
  roomMappings: {
    id: string;
    route_id: string;
    channel_id: string;
    room_type_name: string;
    external_room_id: string;
    mapping_status: string;
  }[];
  rateMappings: {
    id: string;
    route_id: string;
    channel_id: string;
    rate_plan_code: string;
    external_rate_id: string;
    currency_code: string;
    tax_basis: string;
  }[];
  commercialRules: {
    id: string;
    channel_id: string;
    rule_name: string;
    markup_bps: number;
    stop_sell: boolean;
    start_iso: string;
    end_iso: string;
  }[];
  outbox: {
    id: number;
    route_id: string;
    channel_id: string;
    connectivity_provider_id: string;
    operation_type: string;
    status: string;
    attempt_count: number;
    last_http_status: number | null;
    last_error_code: string | null;
  }[];
  migrations: {
    id: string;
    channel_id: string;
    status: string;
    outbox_drained_count: number;
    mappings_copied_count: number;
    reconciliation_passed: boolean;
  }[];
  reconciliations: {
    id: number;
    channel_id: string;
    reconciliation_type: string;
    checked_items_count: number;
    mismatch_count: number;
    replayed_count: number;
    status: string;
  }[];
  payouts: {
    id: string;
    channel_id: string;
    external_reservation_id: string;
    currency_code: string;
    gross_booking_minor: string;
    commission_minor: string;
    net_payout_minor: string;
    variance_minor: string;
    settlement_status: string;
  }[];
  healthAlerts: {
    routeId: string;
    channelId: string;
    providerId: string;
    severity: string;
    reason: string;
  }[];
}) {
  const router = useRouter();

  // Route selection state
  const [channelId, setChannelId] = useState(channels[0]?.id ?? "booking-com");
  const [providerId, setProviderId] = useState("mock-ota-provider");
  const [envMode, setEnvMode] = useState<"mock" | "sandbox">("mock");
  const [routeStatus, setRouteStatus] = useState("active_sandbox");
  const [extPropId, setExtPropId] = useState("EXT-PROP-100");

  // Credential state (never stored in DOM after submit)
  const [credRouteId, setCredRouteId] = useState(routes[0]?.id ?? "");
  const [credHotelCode, setCredHotelCode] = useState("HOTEL-SANDBOX-1");
  const [credSecretInput, setCredSecretInput] = useState("");

  // Mapping & rule state
  const [mapRouteId, setMapRouteId] = useState(routes[0]?.id ?? "");
  const [roomTypeId, setRoomTypeId] = useState(rooms[0]?.id ?? "");
  const [extRoomId, setExtRoomId] = useState("OTA-RM-101");
  const [ratePlanId, setRatePlanId] = useState(ratePlans[0]?.id ?? "");
  const [extRateId, setExtRateId] = useState("OTA-BAR-1");
  const [ruleName, setRuleName] = useState("Channel +12% Markup");
  const [markupBps, setMarkupBps] = useState("1200");
  const [stopSell, setStopSell] = useState(false);

  // Sync, reconciliation & migration state
  const [syncRouteId, setSyncRouteId] = useState(routes[0]?.id ?? "");
  const [horizonStart, setHorizonStart] = useState(businessDate);
  const [horizonEnd, setHorizonEnd] = useState(businessDate);
  const [fromRouteId, setFromRouteId] = useState(
    routes.find((r) => r.route_status === "active_sandbox")?.id ?? "",
  );
  const [toRouteId, setToRouteId] = useState(
    routes.find((r) => r.route_status !== "active_sandbox")?.id ?? "",
  );

  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const activeRouteId =
    syncRouteId ||
    routes.find((r) => r.route_status === "active_sandbox")?.id ||
    routes[0]?.id ||
    "";
  const effectiveCredRouteId = credRouteId || activeRouteId;
  const effectiveMapRouteId = mapRouteId || activeRouteId;
  const stagingRoute = (id: string) =>
    routes.some(
      (r) => r.id === id && r.connectivity_provider_id === "channex-staging",
    );
  const stagingCredentials = stagingRoute(effectiveCredRouteId);
  const effectiveRoomTypeId = roomTypeId || rooms[0]?.id || "";
  const effectiveRatePlanId = ratePlanId || ratePlans[0]?.id || "";

  async function runAction(fn: () => Promise<void>) {
    setBusy(true);
    setMsg(null);
    setErr(null);
    try {
      await fn();
      router.refresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Operation failed");
    } finally {
      setBusy(false);
    }
  }

  async function onSaveRoute(e: FormEvent) {
    e.preventDefault();
    await runAction(async () => {
      const res = await postJson("/api/workspace/channel-routes", {
        propertyId,
        channelId,
        connectivityProviderId: providerId,
        environmentMode: envMode,
        routeStatus,
        externalPropertyId: extPropId,
        syncMode: providerId === "channex-staging" ? "hybrid" : "webhook",
      });
      if (res.record?.id) {
        setSyncRouteId(res.record.id);
        setMapRouteId(res.record.id);
        setCredRouteId(res.record.id);
      }
      setMsg(
        `Saved ${channelId} route via ${providerId} (${routeStatus}; live production stays disabled).`,
      );
    });
  }

  async function onStoreCredential(e: FormEvent) {
    e.preventDefault();
    if (!effectiveCredRouteId) return;
    await runAction(async () => {
      if (stagingCredentials) {
        await postJson("/api/workspace/provider-credentials", {
          propertyId,
          routeId: effectiveCredRouteId,
          storageMode: "vault_ref",
          vaultReference: "CHANNEX_STAGING_API_KEY",
          credentialLabel: "staging",
        });
        setMsg(
          "Staging server secret reference saved. Authentication still needs verification.",
        );
        return;
      }
      const res = await postJson("/api/workspace/provider-credentials", {
        propertyId,
        routeId: effectiveCredRouteId,
        storageMode: "encrypted_envelope",
        credentialLabel: "primary",
        credentialFields: {
          hotelCode: credHotelCode,
          accessMaterial: credSecretInput,
        },
      });
      setCredSecretInput("");
      setMsg(
        `Encrypted credential stored (AES-256-GCM fingerprint ${String(res.record?.secret_fingerprint ?? "").slice(0, 12)}…).`,
      );
    });
  }

  async function onMapRoom(e: FormEvent) {
    e.preventDefault();
    if (!effectiveMapRouteId || !effectiveRoomTypeId) return;
    await runAction(async () => {
      await postJson("/api/workspace/channel-room-mappings", {
        propertyId,
        routeId: effectiveMapRouteId,
        roomTypeId: effectiveRoomTypeId,
        externalRoomId: extRoomId,
        mappingStatus: "mapped",
      });
      setMsg(`Mapped room category to external room ${extRoomId}.`);
    });
  }

  async function onMapRate(e: FormEvent) {
    e.preventDefault();
    if (!effectiveMapRouteId || !effectiveRatePlanId) return;
    await runAction(async () => {
      await postJson("/api/workspace/channel-rate-mappings", {
        propertyId,
        routeId: effectiveMapRouteId,
        ratePlanId: effectiveRatePlanId,
        externalRateId: extRateId,
        currencyCode,
        taxBasis: "exclusive",
        occupancyBasis: stagingRoute(effectiveMapRouteId)
          ? "per_person"
          : "per_room",
        mappingStatus: "mapped",
      });
      setMsg(
        `Mapped rate plan to external rate ${extRateId} (${currencyCode}).`,
      );
    });
  }

  async function onCreateRule(e: FormEvent) {
    e.preventDefault();
    if (!effectiveMapRouteId) return;
    await runAction(async () => {
      await postJson("/api/workspace/channel-commercial-rules", {
        propertyId,
        routeId: effectiveMapRouteId,
        roomTypeId: effectiveRoomTypeId || null,
        ratePlanId: effectiveRatePlanId || null,
        ruleName,
        markupBps: Number(markupBps) || 0,
        stopSell,
        startDate: horizonStart,
        endDate: horizonEnd,
      });
      setMsg(`Commercial rule "${ruleName}" saved.`);
    });
  }

  async function onEnqueueAndProcessAri(
    edits?: CalendarChange[],
    stock = false,
  ) {
    if (!activeRouteId) return;
    await runAction(async () => {
      const enq = await postJson("/api/workspace/channel-ari-sync", {
        propertyId,
        routeId: activeRouteId,
        horizonStart: edits ? edits.map((e) => e.from).sort()[0] : horizonStart,
        horizonEnd: edits
          ? edits
              .map((e) => e.to)
              .sort()
              .at(-1)
          : horizonEnd,
        edits,
        operationType: edits
          ? stock
            ? "ari_availability"
            : "ari_restrictions"
          : "ari_full_sync",
        idempotencyKey: makeS4Key("ari-ui"),
      });
      const proc = await postJson("/api/workspace/channel-outbox-process", {
        propertyId,
        routeId: activeRouteId,
        limit: 20,
      });
      if (stagingRoute(activeRouteId)) {
        const items = proc.record?.items ?? [];
        setMsg(
          `Outbox processed ${items.length}. ` +
            items
              .map(
                (item: { status: string; providerMessageId: string | null }) =>
                  [item.status, item.providerMessageId]
                    .filter(Boolean)
                    .join(" "),
              )
              .join(", "),
        );
        return;
      }
      setMsg(
        `ARI horizon synced (${enq.record?.instructionCount ?? 0} instruction(s); ${proc.record?.processedCount ?? 0} outbox message(s) processed).`,
      );
    });
  }

  async function onReconcileExtranet(autoReplay: boolean) {
    if (!activeRouteId) return;
    await runAction(async () => {
      const res = await postJson("/api/workspace/channel-reconcile", {
        propertyId,
        routeId: activeRouteId,
        horizonStart,
        horizonEnd,
        reconciliationType: "ari_extranet_compare",
        autoReplay,
      });
      const run = res.record?.run;
      setMsg(
        `Extranet reconciliation complete: ${run?.status ?? "done"} (${run?.checked_items_count ?? 0} checked, ${run?.mismatch_count ?? 0} mismatches).`,
      );
    });
  }

  async function onReplayDlq(outboxId: number) {
    await runAction(async () => {
      await postJson("/api/workspace/channel-dlq-replay", {
        propertyId,
        outboxId,
      });
      setMsg(`Dead-letter outbox #${outboxId} re-queued for dispatch.`);
    });
  }

  async function onMigrateRoute(e: FormEvent) {
    e.preventDefault();
    if (!fromRouteId || !toRouteId) return;
    await runAction(async () => {
      const res = await postJson("/api/workspace/channel-route-migrate", {
        propertyId,
        fromRouteId,
        toRouteId,
        horizonStart,
        horizonEnd,
        notes: "Controlled cutover via Channels workbench",
      });
      setMsg(
        `Controlled provider migration completed (${res.record?.migration?.mappings_copied_count ?? 0} mapping(s) copied, reconciliation=${String(res.record?.migration?.reconciliation_passed ?? false)}).`,
      );
    });
  }

  return (
    <div className="stack-lg">
      <div className="notice">
        <strong>
          Channel Manager &amp; OTA Connectivity · Configuration &amp; Sandbox
          Mode · Live OTA Sync Disabled
        </strong>
        <p>
          StayPunch360 maintains canonical inventory, rates, and reservations
          with one active provider route per OTA channel. Configuration, room
          and rate mapping, and sandbox simulation are active; live external OTA
          synchronization remains disabled until provider certification and
          approval.
        </p>
      </div>

      {!schemaReady && (
        <div className="notice">
          <strong>Stage S4 Database Migration Pending</strong>
          <p>
            The Channels &amp; OTA Connectivity workbench is deployed and
            waiting for owner-approved Stage S4 database migration. Existing
            property, inventory, reservation, operations, accounting, and report
            features are unaffected, and all live OTA connections remain
            disabled.
          </p>
        </div>
      )}

      {!schemaReady ? null : (
        <>
          {msg && <p className="notice ok">{msg}</p>}
          {err && <p className="notice err">{err}</p>}

          {healthAlerts.length > 0 && (
            <section className="panel">
              <h2>Active channel synchronization alerts</h2>
              <ul className="stack-list">
                {healthAlerts.map((a) => (
                  <li key={a.routeId} className="notice err">
                    <strong>
                      {a.channelId} ({a.providerId}) ·{" "}
                      {a.severity.toUpperCase()}
                    </strong>
                    : {a.reason}
                  </li>
                ))}
              </ul>
            </section>
          )}

          <div className="dashboard-grid">
            <section className="panel">
              <h2>Property-wise OTA connectivity routes</h2>
              {writable && (
                <form onSubmit={onSaveRoute} className="stack-form">
                  <div className="field-grid">
                    <div className="field">
                      <label htmlFor="s4-channel">
                        OTA / distribution channel
                      </label>
                      <select
                        id="s4-channel"
                        value={channelId}
                        onChange={(e) => setChannelId(e.target.value)}
                      >
                        {channels.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name} ({c.channel_kind})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="field">
                      <label htmlFor="s4-provider">Connectivity provider</label>
                      <select
                        id="s4-provider"
                        value={providerId}
                        onChange={(e) => setProviderId(e.target.value)}
                      >
                        {providers.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} [{p.certification_status}]
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="field">
                      <label htmlFor="s4-env">Environment mode</label>
                      <select
                        id="s4-env"
                        value={envMode}
                        onChange={(e) =>
                          setEnvMode(e.target.value as "mock" | "sandbox")
                        }
                      >
                        <option value="mock">
                          Mock sandbox (no external creds)
                        </option>
                        <option value="sandbox">
                          Certified partner sandbox
                        </option>
                      </select>
                    </div>
                    <div className="field">
                      <label htmlFor="s4-status">Route status</label>
                      <select
                        id="s4-status"
                        value={routeStatus}
                        onChange={(e) => setRouteStatus(e.target.value)}
                      >
                        <option value="active_sandbox">
                          Active (sandbox/mock)
                        </option>
                        <option value="draft">Draft (migration standby)</option>
                        <option value="sandbox_testing">Sandbox testing</option>
                        <option value="paused">Paused</option>
                      </select>
                    </div>
                    <div className="field">
                      <label htmlFor="s4-ext-prop">External property ID</label>
                      <input
                        id="s4-ext-prop"
                        value={extPropId}
                        onChange={(e) => setExtPropId(e.target.value)}
                        required
                      />
                    </div>
                  </div>
                  <button type="submit" className="button" disabled={busy}>
                    Save channel route
                  </button>
                </form>
              )}

              <div
                className="table-wrap"
                tabIndex={0}
                role="region"
                aria-label="Property OTA connectivity routes"
                style={{ marginTop: 16 }}
              >
                <table>
                  <thead>
                    <tr>
                      <th>Channel</th>
                      <th>Provider</th>
                      <th>Mode</th>
                      <th>Status</th>
                      <th>Latency</th>
                      <th>Failures</th>
                    </tr>
                  </thead>
                  <tbody>
                    {routes.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="muted">
                          No OTA connectivity routes configured yet.
                        </td>
                      </tr>
                    ) : (
                      routes.map((r) => (
                        <tr key={r.id}>
                          <td>{r.channel_name}</td>
                          <td>{r.provider_name}</td>
                          <td>{r.environment_mode}</td>
                          <td>{r.route_status}</td>
                          <td>
                            {r.last_latency_ms != null
                              ? `${r.last_latency_ms}ms`
                              : "—"}
                          </td>
                          <td>{r.consecutive_failures}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="panel">
              <h2>Encrypted provider credentials (AES-256-GCM)</h2>
              {writable && routes.length > 0 ? (
                <form onSubmit={onStoreCredential} className="stack-form">
                  <div className="field">
                    <label htmlFor="s4-cred-route">Target route</label>
                    <select
                      id="s4-cred-route"
                      value={effectiveCredRouteId}
                      onChange={(e) => setCredRouteId(e.target.value)}
                    >
                      {routes.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.channel_name} via {r.connectivity_provider_id}
                        </option>
                      ))}
                    </select>
                  </div>
                  {stagingCredentials ? (
                    <p>Use the staging API key configured on the server.</p>
                  ) : (
                    <div className="field-grid">
                      <div className="field">
                        <label htmlFor="s4-cred-code">Partner hotel code</label>
                        <input
                          id="s4-cred-code"
                          value={credHotelCode}
                          onChange={(e) => setCredHotelCode(e.target.value)}
                          required
                        />
                      </div>
                      <div className="field">
                        <label htmlFor="s4-cred-secret">
                          Sandbox token / key
                        </label>
                        <input
                          id="s4-cred-secret"
                          type="password"
                          value={credSecretInput}
                          onChange={(e) => setCredSecretInput(e.target.value)}
                          placeholder="Encrypted immediately; never shown again"
                          required
                        />
                      </div>
                    </div>
                  )}
                  <button
                    type="submit"
                    className="button outline"
                    disabled={busy}
                  >
                    {stagingCredentials
                      ? "Link staging server secret"
                      : "Store encrypted credential"}
                  </button>
                </form>
              ) : (
                <p className="small muted">
                  Create a channel route first to attach encrypted provider
                  credentials.
                </p>
              )}

              {credentials.length > 0 && (
                <div
                  className="table-wrap"
                  tabIndex={0}
                  role="region"
                  aria-label="Encrypted provider credentials"
                  style={{ marginTop: 16 }}
                >
                  <table>
                    <thead>
                      <tr>
                        <th>Provider</th>
                        <th>Mode</th>
                        <th>SHA-256 fingerprint</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {credentials.map((c) => (
                        <tr key={c.id}>
                          <td>{c.connectivity_provider_id}</td>
                          <td>{c.storage_mode}</td>
                          <td>
                            <code>{c.secret_fingerprint.slice(0, 16)}…</code>
                          </td>
                          <td>{c.status}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>

          <div className="dashboard-grid">
            <section className="panel">
              <h2>Room, rate &amp; commercial rule mappings</h2>
              {writable && routes.length > 0 && rooms.length > 0 ? (
                <div className="stack-lg">
                  <form onSubmit={onMapRoom} className="stack-form">
                    <div className="field-grid">
                      <div className="field">
                        <label htmlFor="s4-map-route">Route</label>
                        <select
                          id="s4-map-route"
                          value={effectiveMapRouteId}
                          onChange={(e) => setMapRouteId(e.target.value)}
                        >
                          {routes.map((r) => (
                            <option key={r.id} value={r.id}>
                              {r.channel_name} via {r.connectivity_provider_id}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="field">
                        <label htmlFor="s4-map-room">
                          StayPunch room category
                        </label>
                        <select
                          id="s4-map-room"
                          value={effectiveRoomTypeId}
                          onChange={(e) => setRoomTypeId(e.target.value)}
                        >
                          {rooms.map((rm) => (
                            <option key={rm.id} value={rm.id}>
                              {rm.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="field">
                        <label htmlFor="s4-ext-room">
                          External OTA room ID
                        </label>
                        <input
                          id="s4-ext-room"
                          value={extRoomId}
                          onChange={(e) => setExtRoomId(e.target.value)}
                          required
                        />
                      </div>
                    </div>
                    <button type="submit" className="button" disabled={busy}>
                      Save room mapping
                    </button>
                  </form>

                  {ratePlans.length > 0 && (
                    <form onSubmit={onMapRate} className="stack-form">
                      <div className="field-grid">
                        <div className="field">
                          <label htmlFor="s4-map-rp">StayPunch rate plan</label>
                          <select
                            id="s4-map-rp"
                            value={effectiveRatePlanId}
                            onChange={(e) => setRatePlanId(e.target.value)}
                          >
                            {ratePlans.map((rp) => (
                              <option key={rp.id} value={rp.id}>
                                {rp.code} · {rp.name}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="field">
                          <label htmlFor="s4-ext-rate">
                            External OTA rate ID
                          </label>
                          <input
                            id="s4-ext-rate"
                            value={extRateId}
                            onChange={(e) => setExtRateId(e.target.value)}
                            required
                          />
                        </div>
                      </div>
                      <button
                        type="submit"
                        className="button outline"
                        disabled={busy}
                      >
                        Save rate mapping
                      </button>
                    </form>
                  )}

                  <form onSubmit={onCreateRule} className="stack-form">
                    <div className="field-grid">
                      <div className="field">
                        <label htmlFor="s4-rule-name">
                          Commercial rule name
                        </label>
                        <input
                          id="s4-rule-name"
                          value={ruleName}
                          onChange={(e) => setRuleName(e.target.value)}
                          required
                        />
                      </div>
                      <div className="field">
                        <label htmlFor="s4-markup">
                          Markup (bps, 1200 = +12%)
                        </label>
                        <input
                          id="s4-markup"
                          type="number"
                          value={markupBps}
                          onChange={(e) => setMarkupBps(e.target.value)}
                        />
                      </div>
                    </div>
                    <label className="checkbox-row">
                      <input
                        type="checkbox"
                        checked={stopSell}
                        onChange={(e) => setStopSell(e.target.checked)}
                      />
                      <span>Apply channel stop-sell restriction</span>
                    </label>
                    <button
                      type="submit"
                      className="button outline"
                      disabled={busy}
                    >
                      Add channel commercial rule
                    </button>
                  </form>
                </div>
              ) : (
                <p className="small muted">
                  Configure a channel route and room categories to manage
                  mappings.
                </p>
              )}

              <div className="small muted" style={{ marginTop: 14 }}>
                Mapped rooms: <strong>{roomMappings.length}</strong> · Mapped
                rate plans: <strong>{rateMappings.length}</strong> · Commercial
                rules: <strong>{commercialRules.length}</strong>
              </div>
            </section>

            <section className="panel">
              <h2>ARI sync, outbox queue, reconciliation &amp; migration</h2>
              {writable && stagingRoute(activeRouteId) && (
                <ChannelCalendar
                  key={activeRouteId}
                  busy={busy}
                  rooms={roomMappings.filter(
                    (m) => m.route_id === activeRouteId,
                  )}
                  rates={rateMappings.filter(
                    (m) => m.route_id === activeRouteId,
                  )}
                  save={onEnqueueAndProcessAri}
                />
              )}
              <div className="stack-form">
                <div className="field-grid">
                  <div className="field">
                    <label htmlFor="s4-h-start">Horizon start</label>
                    <input
                      id="s4-h-start"
                      type="date"
                      value={horizonStart}
                      onChange={(e) => setHorizonStart(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="s4-h-end">Horizon end</label>
                    <input
                      id="s4-h-end"
                      type="date"
                      value={horizonEnd}
                      onChange={(e) => setHorizonEnd(e.target.value)}
                    />
                  </div>
                </div>
                {writable && activeRouteId && (
                  <div className="inline-actions">
                    <button
                      type="button"
                      className="button"
                      disabled={busy}
                      onClick={() => onEnqueueAndProcessAri()}
                    >
                      Sync ARI &amp; process outbox
                    </button>
                    {stagingRoute(activeRouteId) && (
                      <button
                        type="button"
                        className="button outline"
                        disabled={busy}
                        onClick={() =>
                          runAction(async () => {
                            const poll = await postJson(
                              "/api/workspace/channel-poll",
                              { propertyId, routeId: activeRouteId },
                            );
                            const result = await postJson(
                              "/api/workspace/channel-outbox-process",
                              { propertyId, routeId: activeRouteId, limit: 20 },
                            );
                            setMsg(
                              `Fetched ${poll.record.polledCount} revisions. Outbox results: ${result.record.items.map((item: { status: string }) => item.status).join(", ") || "none"}.`,
                            );
                          })
                        }
                      >
                        Poll staging revisions and process outbox
                      </button>
                    )}
                    <button
                      type="button"
                      className="button outline"
                      disabled={busy}
                      onClick={() => onReconcileExtranet(true)}
                    >
                      Reconcile extranet
                    </button>
                  </div>
                )}
              </div>

              {outbox.length > 0 && (
                <div
                  className="table-wrap"
                  tabIndex={0}
                  role="region"
                  aria-label="Channel synchronization outbox"
                  style={{ marginTop: 16 }}
                >
                  <table>
                    <thead>
                      <tr>
                        <th>ID</th>
                        <th>Operation</th>
                        <th>Status</th>
                        <th>HTTP</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {outbox.slice(0, 8).map((o) => (
                        <tr key={o.id}>
                          <td>#{o.id}</td>
                          <td>{o.operation_type}</td>
                          <td>{o.status}</td>
                          <td>{o.last_http_status ?? "—"}</td>
                          <td>
                            {o.status === "dead_letter" && writable ? (
                              <button
                                type="button"
                                className="button outline small"
                                disabled={busy}
                                onClick={() => onReplayDlq(o.id)}
                              >
                                Replay DLQ
                              </button>
                            ) : (
                              "—"
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {reconciliations.length > 0 && (
                <div style={{ marginTop: 14 }}>
                  <h3>Recent extranet reconciliations</h3>
                  <ul className="small">
                    {reconciliations.slice(0, 5).map((rc) => (
                      <li key={rc.id}>
                        #{rc.id} · {rc.channel_id} · {rc.status} (
                        {rc.checked_items_count} checked, {rc.mismatch_count}{" "}
                        mismatches, {rc.replayed_count} replayed)
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {writable && routes.length >= 2 && (
                <form
                  onSubmit={onMigrateRoute}
                  className="stack-form"
                  style={{ marginTop: 16 }}
                >
                  <h3>Controlled provider cutover migration</h3>
                  <div className="field-grid">
                    <div className="field">
                      <label htmlFor="s4-mig-from">Active source route</label>
                      <select
                        id="s4-mig-from"
                        value={fromRouteId}
                        onChange={(e) => setFromRouteId(e.target.value)}
                      >
                        {routes.map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.channel_id} · {r.connectivity_provider_id} (
                            {r.route_status})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="field">
                      <label htmlFor="s4-mig-to">Target standby route</label>
                      <select
                        id="s4-mig-to"
                        value={toRouteId}
                        onChange={(e) => setToRouteId(e.target.value)}
                      >
                        {routes.map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.channel_id} · {r.connectivity_provider_id} (
                            {r.route_status})
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <button
                    type="submit"
                    className="button outline"
                    disabled={busy}
                  >
                    Execute controlled provider migration
                  </button>
                </form>
              )}

              {migrations.length > 0 && (
                <p className="small muted" style={{ marginTop: 10 }}>
                  Completed migrations: {migrations.length} (latest:{" "}
                  {migrations[0].channel_id} · {migrations[0].status})
                </p>
              )}
            </section>
          </div>

          {payouts.length > 0 && (
            <section className="panel">
              <h2>Channel commissions &amp; payout reconciliation</h2>
              <div
                className="table-wrap"
                tabIndex={0}
                role="region"
                aria-label="Channel commissions and payouts"
              >
                <table>
                  <thead>
                    <tr>
                      <th>Channel</th>
                      <th>External Res #</th>
                      <th>Gross</th>
                      <th>Commission</th>
                      <th>Net Payout</th>
                      <th>Variance</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {payouts.map((py) => (
                      <tr key={py.id}>
                        <td>{py.channel_id}</td>
                        <td>{py.external_reservation_id}</td>
                        <td>
                          {formatMinorCurrency(
                            py.gross_booking_minor,
                            py.currency_code,
                            locale,
                          )}
                        </td>
                        <td>
                          {formatMinorCurrency(
                            py.commission_minor,
                            py.currency_code,
                            locale,
                          )}
                        </td>
                        <td>
                          {formatMinorCurrency(
                            py.net_payout_minor,
                            py.currency_code,
                            locale,
                          )}
                        </td>
                        <td>
                          {formatMinorCurrency(
                            py.variance_minor,
                            py.currency_code,
                            locale,
                          )}
                        </td>
                        <td>{py.settlement_status}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          <ChannelBlueprintGuardrailsCard
            currencyCode={currencyCode}
            channelId={channelId}
            roomTypeCount={rooms.length}
            ratePlanCount={ratePlans.length}
            channelCount={routes.length}
            taxCount={2}
            sampleBaseNightlyMinor={700000}
            markupBps={Number(markupBps) || 0}
          />
        </>
      )}
    </div>
  );
}

// ─── Super Admin Connectivity Provider Governance (/admin/integrations) ──────

export function S4AdminConnectivityGovernance({
  providers,
  propertyRoutes,
}: {
  providers: S4ProviderOption[];
  propertyRoutes: {
    id: string;
    property_name: string;
    channel_id: string;
    connectivity_provider_id: string;
    environment_mode: string;
    route_status: string;
    consecutive_failures: number;
  }[];
}) {
  const router = useRouter();
  const [selectedId, setSelectedId] = useState(
    providers.find((p) => p.id === "su-api")?.id ?? providers[0]?.id ?? "",
  );
  const selected = providers.find((p) => p.id === selectedId) ?? providers[0];
  const [certStatus, setCertStatus] = useState(
    selected?.certification_status ?? "unverified",
  );
  const [sandboxEnabled, setSandboxEnabled] = useState(
    Boolean(selected?.sandbox_enabled),
  );
  const [notes, setNotes] = useState(selected?.notes ?? "");
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function onSelectProvider(nextId: string) {
    setSelectedId(nextId);
    const p = providers.find((x) => x.id === nextId);
    if (p) {
      setCertStatus(p.certification_status);
      setSandboxEnabled(Boolean(p.sandbox_enabled));
      setNotes(p.notes ?? "");
    }
  }

  async function onSaveProvider(e: FormEvent) {
    e.preventDefault();
    if (!selected) return;
    setBusy(true);
    setMsg(null);
    setErr(null);
    try {
      await postJson("/api/admin/connectivity-providers", {
        id: selected.id,
        name: selected.name,
        providerKind: selected.provider_kind,
        supportedChannels: selected.supported_channels,
        certificationStatus: certStatus,
        sandboxEnabled,
        notes,
      });
      setMsg(
        `Updated connectivity provider "${selected.name}" (${certStatus}; live production remains locked disabled).`,
      );
      router.refresh();
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Update failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack-lg" style={{ marginTop: 24 }}>
      <section className="panel">
        <h2>Provider-independent OTA connectivity registry (D-013)</h2>
        <button
          type="button"
          className="button outline"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setMsg(null);
            setErr(null);
            try {
              const result = await postJson("/api/admin/channex-staging", {
                action: "check",
              });
              if (result.authenticated === true)
                setMsg("Channex staging authentication succeeded.");
              else setErr("Staging authentication could not be verified.");
            } catch {
              setErr("Channex staging authentication could not be verified.");
            } finally {
              setBusy(false);
            }
          }}
        >
          Test Channex staging connection
        </button>
        <p className="small muted">
          Super Admin governance for third-party aggregators (SU API,
          AxisRooms), direct OTA adapters (Booking.com, Agoda, Expedia, Airbnb,
          MakeMyTrip, Goibibo), GDS/wholesalers, future direct TravelPunch360
          connectivity, and credential-free mock sandbox providers. Live
          production activation remains locked at the database layer until
          separate explicit owner approval.
        </p>
        {msg && <p className="notice ok">{msg}</p>}
        {err && <p className="notice err">{err}</p>}

        <div
          className="table-wrap"
          tabIndex={0}
          role="region"
          aria-label="Connectivity provider registry"
          style={{ marginTop: 12 }}
        >
          <table>
            <thead>
              <tr>
                <th>Provider</th>
                <th>Kind</th>
                <th>Channels</th>
                <th>Certification</th>
                <th>Sandbox</th>
                <th>Live production</th>
              </tr>
            </thead>
            <tbody>
              {providers.map((p) => (
                <tr key={p.id}>
                  <td>
                    <strong>{p.name}</strong> (<code>{p.id}</code>)
                  </td>
                  <td>{p.provider_kind}</td>
                  <td>{p.supported_channels.join(", ")}</td>
                  <td>{p.certification_status}</td>
                  <td>{p.sandbox_enabled ? "Enabled" : "Disabled"}</td>
                  <td>
                    {p.live_production_enabled
                      ? "Enabled"
                      : "Disabled (Locked)"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {selected && (
          <form
            onSubmit={onSaveProvider}
            className="stack-form"
            style={{ marginTop: 16 }}
          >
            <h3>Update provider certification &amp; sandbox governance</h3>
            <div className="field-grid">
              <div className="field">
                <label htmlFor="adm-prov-id">Connectivity provider</label>
                <select
                  id="adm-prov-id"
                  value={selectedId}
                  onChange={(e) => onSelectProvider(e.target.value)}
                >
                  {providers.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.id})
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="adm-cert">Certification status</label>
                <select
                  id="adm-cert"
                  value={certStatus}
                  onChange={(e) => setCertStatus(e.target.value)}
                >
                  <option value="unverified">Unverified</option>
                  <option value="sandbox_in_progress">
                    Sandbox in progress
                  </option>
                  <option value="sandbox_certified">Sandbox certified</option>
                  <option value="suspended">Suspended</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="adm-notes">
                  Certification &amp; audit notes
                </label>
                <input
                  id="adm-notes"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                />
              </div>
            </div>
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={sandboxEnabled}
                onChange={(e) => setSandboxEnabled(e.target.checked)}
              />
              <span>
                Allow authorized properties to test this provider in sandbox
                mode (live production stays locked)
              </span>
            </label>
            <button type="submit" className="button" disabled={busy}>
              Save provider governance
            </button>
          </form>
        )}
      </section>

      <section className="panel">
        <h2>Platform-wide property channel routes</h2>
        {propertyRoutes.length === 0 ? (
          <p className="small muted">
            No property-level OTA routes configured yet.
          </p>
        ) : (
          <div
            className="table-wrap"
            tabIndex={0}
            role="region"
            aria-label="Property OTA routes overview"
          >
            <table>
              <thead>
                <tr>
                  <th>Property</th>
                  <th>Channel</th>
                  <th>Provider</th>
                  <th>Mode</th>
                  <th>Status</th>
                  <th>Failures</th>
                </tr>
              </thead>
              <tbody>
                {propertyRoutes.map((r) => (
                  <tr key={r.id}>
                    <td>{r.property_name}</td>
                    <td>{r.channel_id}</td>
                    <td>{r.connectivity_provider_id}</td>
                    <td>{r.environment_mode}</td>
                    <td>{r.route_status}</td>
                    <td>{r.consecutive_failures}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
