"use client";

import type { HotelBranding } from "../lib/email/templates";
import {
  EmailBrandingSettings,
  type EmailBrandingPreferences,
} from "./email-branding-settings";

export function EmailBrandingPanel({
  initialBranding,
  initialPreferences,
  sendingEnabled,
}: {
  initialBranding: HotelBranding;
  initialPreferences: EmailBrandingPreferences;
  sendingEnabled: boolean;
}) {
  return (
    <EmailBrandingSettings
      initialBranding={initialBranding}
      initialPreferences={initialPreferences}
      sendingEnabled={sendingEnabled}
      onSave={async (branding, preferences) => {
        const res = await fetch("/api/workspace/email-branding", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ branding, preferences }),
        });
        if (!res.ok) throw new Error("Save failed");
      }}
      onSendTest={async (branding) => {
        const res = await fetch("/api/workspace/email-branding", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ action: "send_test", branding }),
        });
        if (!res.ok) throw new Error("Test failed");
      }}
    />
  );
}
