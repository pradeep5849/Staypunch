"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";

export function LoginForm() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [challengeToken, setChallengeToken] = useState<string | null>(null);
  const [mfaCode, setMfaCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [message, setMessage] = useState("");

  async function submitCredentials(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setMessage("");
    setError(false);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(true);
        setMessage(json.error ?? "Unable to sign in.");
        return;
      }
      if (json.mfaRequired && typeof json.challengeToken === "string") {
        setChallengeToken(json.challengeToken);
        setPassword("");
        setError(false);
        setMessage(
          json.message ??
            "Enter your 6-digit authenticator code or single-use recovery code.",
        );
        return;
      }
      if (json.redirect) {
        router.push(json.redirect);
      }
      router.refresh();
    } catch {
      setError(true);
      setMessage("Unable to connect. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function submitMfaCode(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!challengeToken) return;
    setBusy(true);
    setMessage("");
    setError(false);
    try {
      const res = await fetch("/api/auth/mfa-verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ challengeToken, code: mfaCode.trim() }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(true);
        setMessage(json.error ?? "Invalid verification code.");
        if (res.status === 429) {
          setChallengeToken(null);
          setMfaCode("");
        }
        return;
      }
      if (json.redirect) {
        router.push(json.redirect);
      }
      router.refresh();
    } catch {
      setError(true);
      setMessage("Unable to connect. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  if (challengeToken) {
    return (
      <form onSubmit={submitMfaCode} className="form">
        <p className="small muted">
          Two-factor authentication is enabled for <strong>{email}</strong>.
        </p>
        <label>
          Authenticator or recovery code
          <input
            name="code"
            type="text"
            inputMode="text"
            autoComplete="one-time-code"
            required
            placeholder="6-digit TOTP or STAY-XXXX-XXXX"
            value={mfaCode}
            onChange={(e) => setMfaCode(e.target.value)}
          />
        </label>
        <button disabled={busy} type="submit">
          {busy ? "Verifying…" : "Verify & sign in →"}
        </button>
        <button
          type="button"
          className="button outline"
          disabled={busy}
          onClick={() => {
            setChallengeToken(null);
            setMfaCode("");
            setMessage("");
            setError(false);
          }}
        >
          Use a different account
        </button>
        {message && (
          <p
            className={error ? "error" : "success"}
            role={error ? "alert" : "status"}
          >
            {message}
          </p>
        )}
      </form>
    );
  }

  return (
    <form onSubmit={submitCredentials} className="form">
      <label>
        Email address
        <input
          name="email"
          type="email"
          autoComplete="username"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
      </label>
      <label>
        Password
        <input
          name="password"
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </label>
      <Link href="/reset-password" className="small">
        Forgot password?
      </Link>
      <button disabled={busy} type="submit">
        {busy ? "Please wait…" : "Sign in →"}
      </button>
      {message && (
        <p
          className={error ? "error" : "success"}
          role={error ? "alert" : "status"}
        >
          {message}
        </p>
      )}
    </form>
  );
}
