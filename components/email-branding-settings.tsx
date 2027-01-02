"use client";

import { useMemo, useState } from "react";
import { renderBrandedEmail, type HotelBranding } from "../lib/email/templates";
import type { RecipientRole } from "../lib/email/source-policy";
import { CommunicationStatusBadge } from "./communication-status-badge";

export type EmailBrandingPreferences = {
  direct_enabled: boolean;
  manual_enabled: boolean;
  whatsapp_enabled: boolean;
  b2b_recipient_role: RecipientRole;
  ota_internal_alerts: boolean;
};

export function EmailBrandingSettings({
  initialBranding,
  initialPreferences,
  sendingEnabled = false,
  onSave,
  onSendTest,
}: {
  initialBranding: HotelBranding;
  initialPreferences: EmailBrandingPreferences;
  sendingEnabled?: boolean;
  onSave?: (
    branding: HotelBranding,
    prefs: EmailBrandingPreferences,
  ) => Promise<void> | void;
  onSendTest?: (branding: HotelBranding) => Promise<void> | void;
}) {
  const [branding, setBranding] = useState<HotelBranding>(initialBranding);
  const [prefs, setPrefs] =
    useState<EmailBrandingPreferences>(initialPreferences);
  const [viewport, setViewport] = useState<"desktop" | "mobile">("desktop");
  const [status, setStatus] = useState<string>("");

  const preview = useMemo(
    () =>
      renderBrandedEmail({
        kind: "hotel_guest",
        eyebrow: "Reservation Confirmed",
        title: "We look forward to welcoming you",
        intro: `Thank you for booking directly with ${branding.name}. Your reservation summary is below.`,
        rows: [
          ["Reference", "PREVIEW-1001"],
          ["Room Category", "Sample Deluxe Room"],
          ["Check-in", branding.checkInTime ?? "14:00"],
          ["Check-out", branding.checkOutTime ?? "11:00"],
        ],
        policyBox:
          branding.cancellationPolicy ||
          "Free cancellation policy appears here once configured.",
        cta: branding.mapsUrl
          ? { label: "Open Directions on Google Maps", url: branding.mapsUrl }
          : undefined,
        hotel: branding,
      }),
    [branding],
  );

  const handleSave = async () => {
    setStatus("Saving...");
    try {
      await onSave?.(branding, prefs);
      setStatus("Saved.");
    } catch {
      setStatus("Could not save settings. Check field values and try again.");
    }
  };

  const handleTest = async () => {
    if (!sendingEnabled) {
      setStatus("Sending is disabled in this environment.");
      return;
    }
    setStatus("Sending controlled preview to your verified owner email...");
    try {
      await onSendTest?.(branding);
      setStatus("Controlled test email queued for your verified owner email.");
    } catch {
      setStatus("Test email could not be queued.");
    }
  };

  return (
    <div style={{ display: "grid", gap: "18px", maxWidth: "1100px" }}>
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          gap: "10px",
          alignItems: "center",
          justifyContent: "space-between",
        }}
      >
        <div>
          <h2 style={{ margin: 0, fontSize: "18px" }}>
            Hotel Email Branding &amp; Communication Policy
          </h2>
          <p style={{ margin: "4px 0 0", fontSize: "13px", color: "#475569" }}>
            Guest emails show your hotel name and verified Reply-To. OTA guest
            emails stay suppressed by default while internal alerts remain
            active.
          </p>
        </div>
        <CommunicationStatusBadge
          label={
            sendingEnabled ? "Managed by StayPunch360" : "Sending disabled"
          }
        />
      </div>

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))",
          gap: "18px",
        }}
      >
        <section
          style={{
            border: "1px solid #e2e8f0",
            borderRadius: "10px",
            padding: "16px",
            background: "#fff",
            display: "grid",
            gap: "10px",
          }}
        >
          <h3 style={{ margin: 0, fontSize: "14px" }}>Branding</h3>
          <label style={{ fontSize: "12px", display: "grid", gap: "4px" }}>
            Tagline
            <input
              value={branding.tagline ?? ""}
              onChange={(e) =>
                setBranding({ ...branding, tagline: e.target.value })
              }
              maxLength={160}
              style={{
                padding: "7px 9px",
                border: "1px solid #cbd5e1",
                borderRadius: "6px",
              }}
            />
          </label>
          <label style={{ fontSize: "12px", display: "grid", gap: "4px" }}>
            Brand colour (hex)
            <input
              value={branding.brandColor ?? "#1b4d3e"}
              onChange={(e) =>
                setBranding({ ...branding, brandColor: e.target.value })
              }
              placeholder="#1b4d3e"
              style={{
                padding: "7px 9px",
                border: "1px solid #cbd5e1",
                borderRadius: "6px",
              }}
            />
          </label>
          <label style={{ fontSize: "12px", display: "grid", gap: "4px" }}>
            Logo URL (optional https://)
            <input
              value={branding.logoUrl ?? ""}
              onChange={(e) =>
                setBranding({ ...branding, logoUrl: e.target.value })
              }
              style={{
                padding: "7px 9px",
                border: "1px solid #cbd5e1",
                borderRadius: "6px",
              }}
            />
          </label>
          <label style={{ fontSize: "12px", display: "grid", gap: "4px" }}>
            Cover photo URL (optional https://)
            <input
              value={branding.coverPhotoUrl ?? ""}
              onChange={(e) =>
                setBranding({ ...branding, coverPhotoUrl: e.target.value })
              }
              style={{
                padding: "7px 9px",
                border: "1px solid #cbd5e1",
                borderRadius: "6px",
              }}
            />
          </label>
          <label style={{ fontSize: "12px", display: "grid", gap: "4px" }}>
            Website URL
            <input
              value={branding.websiteUrl ?? ""}
              onChange={(e) =>
                setBranding({ ...branding, websiteUrl: e.target.value })
              }
              style={{
                padding: "7px 9px",
                border: "1px solid #cbd5e1",
                borderRadius: "6px",
              }}
            />
          </label>
          <label style={{ fontSize: "12px", display: "grid", gap: "4px" }}>
            Google Maps URL
            <input
              value={branding.mapsUrl ?? ""}
              onChange={(e) =>
                setBranding({ ...branding, mapsUrl: e.target.value })
              }
              style={{
                padding: "7px 9px",
                border: "1px solid #cbd5e1",
                borderRadius: "6px",
              }}
            />
          </label>
          <label style={{ fontSize: "12px", display: "grid", gap: "4px" }}>
            GSTIN (optional)
            <input
              value={branding.gstin ?? ""}
              onChange={(e) =>
                setBranding({ ...branding, gstin: e.target.value })
              }
              maxLength={32}
              style={{
                padding: "7px 9px",
                border: "1px solid #cbd5e1",
                borderRadius: "6px",
              }}
            />
          </label>
          <label style={{ fontSize: "12px", display: "grid", gap: "4px" }}>
            Cancellation policy
            <textarea
              value={branding.cancellationPolicy ?? ""}
              onChange={(e) =>
                setBranding({ ...branding, cancellationPolicy: e.target.value })
              }
              maxLength={500}
              rows={2}
              style={{
                padding: "7px 9px",
                border: "1px solid #cbd5e1",
                borderRadius: "6px",
              }}
            />
          </label>
          <label style={{ fontSize: "12px", display: "grid", gap: "4px" }}>
            Email signature
            <textarea
              value={branding.signature ?? ""}
              onChange={(e) =>
                setBranding({ ...branding, signature: e.target.value })
              }
              maxLength={400}
              rows={2}
              style={{
                padding: "7px 9px",
                border: "1px solid #cbd5e1",
                borderRadius: "6px",
              }}
            />
          </label>

          <h3 style={{ margin: "8px 0 0", fontSize: "14px" }}>
            Source Preferences
          </h3>
          {(
            [
              ["direct_enabled", "Direct website bookings"],
              ["manual_enabled", "Telephone & walk-in bookings"],
              ["whatsapp_enabled", "WhatsApp manual bookings"],
              ["ota_internal_alerts", "Internal hotel alerts for OTA bookings"],
            ] as const
          ).map(([key, label]) => (
            <label
              key={key}
              style={{
                display: "flex",
                gap: "8px",
                alignItems: "center",
                fontSize: "13px",
              }}
            >
              <input
                type="checkbox"
                checked={prefs[key]}
                onChange={(e) =>
                  setPrefs({ ...prefs, [key]: e.target.checked })
                }
              />
              {label}
            </label>
          ))}
          <label style={{ fontSize: "12px", display: "grid", gap: "4px" }}>
            Corporate / travel agent / group default recipient
            <select
              value={prefs.b2b_recipient_role}
              onChange={(e) =>
                setPrefs({
                  ...prefs,
                  b2b_recipient_role: e.target.value as RecipientRole,
                })
              }
              style={{
                padding: "7px 9px",
                border: "1px solid #cbd5e1",
                borderRadius: "6px",
              }}
            >
              <option value="guest">Guest</option>
              <option value="agent">Travel Agent</option>
              <option value="corporate_contact">Corporate Contact</option>
              <option value="group_organiser">Group Organiser</option>
            </select>
          </label>

          <div
            style={{
              display: "flex",
              gap: "8px",
              flexWrap: "wrap",
              marginTop: "6px",
            }}
          >
            <button
              type="button"
              onClick={handleSave}
              style={{
                padding: "8px 14px",
                borderRadius: "7px",
                border: 0,
                background: "#0f172a",
                color: "#fff",
                fontSize: "13px",
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              Save Settings
            </button>
            <button
              type="button"
              onClick={handleTest}
              style={{
                padding: "8px 14px",
                borderRadius: "7px",
                border: "1px solid #cbd5e1",
                background: "#fff",
                color: "#0f172a",
                fontSize: "13px",
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              Send Controlled Test
            </button>
            <button
              type="button"
              onClick={() => setBranding(initialBranding)}
              style={{
                padding: "8px 12px",
                borderRadius: "7px",
                border: "1px solid #e2e8f0",
                background: "#f8fafc",
                color: "#475569",
                fontSize: "13px",
                cursor: "pointer",
              }}
            >
              Restore Defaults
            </button>
          </div>
          {status ? (
            <div style={{ fontSize: "12px", color: "#334155" }}>{status}</div>
          ) : null}
        </section>

        <section
          style={{
            border: "1px solid #e2e8f0",
            borderRadius: "10px",
            padding: "16px",
            background: "#f8fafc",
            display: "grid",
            gap: "12px",
            alignContent: "start",
          }}
        >
          <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
            <strong style={{ fontSize: "13px" }}>Live Preview</strong>
            <button
              type="button"
              onClick={() => setViewport("desktop")}
              style={{
                padding: "4px 10px",
                borderRadius: "6px",
                border: "1px solid #cbd5e1",
                background: viewport === "desktop" ? "#0f172a" : "#fff",
                color: viewport === "desktop" ? "#fff" : "#0f172a",
                fontSize: "12px",
                cursor: "pointer",
              }}
            >
              Desktop
            </button>
            <button
              type="button"
              onClick={() => setViewport("mobile")}
              style={{
                padding: "4px 10px",
                borderRadius: "6px",
                border: "1px solid #cbd5e1",
                background: viewport === "mobile" ? "#0f172a" : "#fff",
                color: viewport === "mobile" ? "#fff" : "#0f172a",
                fontSize: "12px",
                cursor: "pointer",
              }}
            >
              Mobile (390px)
            </button>
          </div>
          <div style={{ display: "flex", justifyContent: "center" }}>
            <iframe
              title="Hotel email preview"
              sandbox=""
              srcDoc={preview.html}
              style={{
                width: viewport === "mobile" ? "390px" : "100%",
                height: "520px",
                border: "1px solid #cbd5e1",
                borderRadius: "8px",
                background: "#fff",
              }}
            />
          </div>
        </section>
      </div>
    </div>
  );
}
