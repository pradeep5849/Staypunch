"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";

export function MfaSettingsCard({
  propertyId,
  mfaVerifiedCount,
  remainingRecoveryCodes,
}: {
  propertyId: string;
  mfaVerifiedCount: number;
  remainingRecoveryCodes: number;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; err: boolean } | null>(null);
  const [enrolled, setEnrolled] = useState<{
    factorId: string;
    secret: string;
    otpauthUri: string;
    recoveryCodes: string[];
  } | null>(null);
  const [totpCode, setTotpCode] = useState("");

  async function startEnrollment() {
    setBusy(true);
    setMsg(null);
    const res = await fetch("/api/workspace/mfa-totp-enroll", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ propertyId }),
    });
    const json = await res.json().catch(() => ({}));
    if (res.ok && json.record) {
      setEnrolled(json.record);
      setMsg({
        text: "Authenticator secret generated. Save your recovery codes and enter a 6-digit code below to enforce MFA at sign-in.",
        err: false,
      });
    } else {
      setMsg({
        text: json.error ?? "Unable to enroll TOTP authenticator.",
        err: true,
      });
    }
    setBusy(false);
  }

  async function verifyEnrollment(e: FormEvent) {
    e.preventDefault();
    if (!enrolled) return;
    setBusy(true);
    setMsg(null);
    const res = await fetch("/api/workspace/mfa-totp-verify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        propertyId,
        factorId: enrolled.factorId,
        code: totpCode.trim(),
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (res.ok) {
      setMsg({
        text: "Two-factor authentication verified and now enforced on future sign-ins.",
        err: false,
      });
      setEnrolled(null);
      setTotpCode("");
      router.refresh();
    } else {
      setMsg({
        text: json.error ?? "Verification failed. Check your 6-digit code.",
        err: true,
      });
    }
    setBusy(false);
  }

  return (
    <div className="form" style={{ marginTop: 10 }}>
      <p className="small muted">
        {mfaVerifiedCount > 0
          ? `TOTP MFA is active and enforced on login (${mfaVerifiedCount} verified factor, ${remainingRecoveryCodes} unused recovery codes).`
          : "Protect your account with RFC 6238 TOTP authenticator codes and single-use recovery codes. Once verified, sign-in enforces a 2-step MFA challenge."}
      </p>
      <button
        type="button"
        className="button outline"
        disabled={busy}
        onClick={() => void startEnrollment()}
      >
        {mfaVerifiedCount > 0
          ? "Rotate TOTP authenticator"
          : "Enroll TOTP authenticator"}
      </button>
      {enrolled && (
        <form onSubmit={verifyEnrollment} className="form">
          <div className="notice">
            <strong>Manual setup key (Base32)</strong>
            <p className="small" style={{ wordBreak: "break-all" }}>
              <code>{enrolled.secret}</code>
            </p>
            <p className="small muted">
              Save these 8 single-use recovery codes securely:
            </p>
            <p className="small" style={{ wordBreak: "break-word" }}>
              <code>{enrolled.recoveryCodes.join("  ·  ")}</code>
            </p>
          </div>
          <label>
            6-digit authenticator code
            <input
              required
              minLength={6}
              maxLength={12}
              value={totpCode}
              onChange={(e) => setTotpCode(e.target.value)}
              placeholder="123456"
            />
          </label>
          <button type="submit" disabled={busy}>
            Verify &amp; enforce MFA
          </button>
        </form>
      )}
      {msg && (
        <p
          className={msg.err ? "error" : "success"}
          role={msg.err ? "alert" : "status"}
        >
          {msg.text}
        </p>
      )}
    </div>
  );
}
