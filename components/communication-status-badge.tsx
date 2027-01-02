import type { CommunicationStatusLabel } from "../lib/email/source-policy";

const TONES: Record<
  CommunicationStatusLabel,
  { background: string; color: string; border: string }
> = {
  "Managed by StayPunch360": {
    background: "#ecfdf5",
    color: "#065f46",
    border: "#a7f3d0",
  },
  "Managed by OTA": {
    background: "#fef3c7",
    color: "#92400e",
    border: "#fde68a",
  },
  "Guest email unavailable": {
    background: "#f1f5f9",
    color: "#334155",
    border: "#cbd5e1",
  },
  "Sending disabled": {
    background: "#f1f5f9",
    color: "#475569",
    border: "#cbd5e1",
  },
  "Awaiting verified Reply-To": {
    background: "#fff7ed",
    color: "#9a3412",
    border: "#fed7aa",
  },
  "Consent required": {
    background: "#eef2ff",
    color: "#3730a3",
    border: "#c7d2fe",
  },
};

export function CommunicationStatusBadge({
  label,
  reason,
}: {
  label: CommunicationStatusLabel;
  reason?: string;
}) {
  const tone = TONES[label];
  return (
    <span
      title={reason ?? label}
      style={{
        display: "inline-flex",
        alignItems: "center",
        fontSize: "12px",
        fontWeight: 600,
        lineHeight: 1.2,
        padding: "4px 9px",
        borderRadius: "999px",
        background: tone.background,
        color: tone.color,
        border: `1px solid ${tone.border}`,
        whiteSpace: "nowrap",
      }}
    >
      {label}
    </span>
  );
}
