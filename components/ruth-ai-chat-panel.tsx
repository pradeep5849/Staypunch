"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

interface WalletState {
  migrated: boolean;
  propertyId: string;
  complimentaryCredits: number;
  purchasedCredits: number;
  pilotUnlimited: boolean;
  isAiEnabled: boolean;
  creditsExhausted: boolean;
}

interface ChatMsg {
  role: "staff" | "ruth";
  text: string;
  showBuyCredits?: boolean;
  meta?: string;
}

export function RuthAiChatPanel({ propertyId }: { propertyId?: string }) {
  const [wallet, setWallet] = useState<WalletState | null>(null);
  const [prompt, setPrompt] = useState("");
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    const q = propertyId ? `?propertyId=${encodeURIComponent(propertyId)}` : "";
    fetch(`/api/workspace/ruth-ai${q}`)
      .then((r) => (r.ok ? (r.json() as Promise<WalletState>) : null))
      .then((d) => {
        if (active && d) setWallet(d);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [propertyId]);

  async function send(
    stepType: "execute" | "confirmation" | "clarification" = "execute",
  ) {
    const text = prompt.trim();
    if (!text) return;
    setBusy(true);
    setMessages((m) => [...m, { role: "staff", text }]);
    setPrompt("");
    try {
      const res = await fetch("/api/workspace/ruth-ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          propertyId,
          prompt: text,
          requestId: `ruth_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
          stepType,
        }),
      });
      const json = (await res.json()) as {
        reply?: string;
        consumedCredits?: number;
        showBuyCredits?: boolean;
        remainingComplimentary?: number;
        remainingPurchased?: number;
      };
      setMessages((m) => [
        ...m,
        {
          role: "ruth",
          text: json.reply || "Request processed.",
          showBuyCredits: Boolean(json.showBuyCredits),
          meta: `Source: Ruth AI · Credits used: ${json.consumedCredits ?? 0}`,
        },
      ]);
      if (
        typeof json.remainingComplimentary === "number" &&
        typeof json.remainingPurchased === "number"
      ) {
        setWallet((w) =>
          w
            ? {
                ...w,
                complimentaryCredits: json.remainingComplimentary!,
                purchasedCredits: json.remainingPurchased!,
                creditsExhausted:
                  !w.pilotUnlimited &&
                  json.remainingComplimentary === 0 &&
                  json.remainingPurchased === 0,
              }
            : w,
        );
      } else if (json.showBuyCredits) {
        setWallet((w) => (w ? { ...w, creditsExhausted: true } : w));
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card" style={{ padding: "1.25rem", marginTop: "1rem" }}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "0.75rem",
          flexWrap: "wrap",
        }}
      >
        <div>
          <h3 style={{ margin: 0 }}>
            Ruth AI (Text-Only Operational Assistant)
          </h3>
          <p
            style={{
              margin: "0.2rem 0 0",
              fontSize: "0.82rem",
              color: "var(--muted, #556)",
            }}
          >
            Authenticated in-app chat for hotel operations only. No voice,
            WhatsApp, public chatbot, or web browsing.
          </p>
        </div>
        {wallet && (
          <span
            style={{
              fontSize: "0.8rem",
              padding: "0.25rem 0.65rem",
              borderRadius: "999px",
              background: "#edf2e3",
              border: "1px solid #b9ce9d",
            }}
          >
            {wallet.pilotUnlimited
              ? "Pilot Unlimited Credits"
              : `${wallet.complimentaryCredits + wallet.purchasedCredits} AI Credits`}
          </span>
        )}
      </div>

      {wallet?.creditsExhausted && (
        <div
          style={{
            marginTop: "0.75rem",
            padding: "0.7rem 0.9rem",
            borderRadius: "8px",
            background: "rgba(217, 119, 6, 0.1)",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "0.75rem",
            flexWrap: "wrap",
            fontSize: "0.85rem",
          }}
        >
          <span>
            AI credits exhausted. Manual hotel operations remain fully
            available.
          </span>
          <Link href="/app/subscription" className="button">
            Buy AI Credits
          </Link>
        </div>
      )}

      {messages.length > 0 && (
        <div
          style={{
            marginTop: "0.8rem",
            display: "grid",
            gap: "0.5rem",
            maxHeight: "260px",
            overflowY: "auto",
          }}
        >
          {messages.map((m, i) => (
            <div
              key={i}
              style={{
                padding: "0.55rem 0.8rem",
                borderRadius: "8px",
                background: m.role === "staff" ? "#f4f6f2" : "#edf2e3",
                fontSize: "0.85rem",
              }}
            >
              <strong>{m.role === "staff" ? "You" : "Ruth AI"}:</strong>{" "}
              {m.text}
              {m.meta && (
                <div
                  style={{
                    fontSize: "0.74rem",
                    color: "var(--muted, #556)",
                    marginTop: "0.2rem",
                  }}
                >
                  {m.meta}
                </div>
              )}
              {m.showBuyCredits && (
                <div style={{ marginTop: "0.4rem" }}>
                  <Link href="/app/subscription" className="button">
                    Buy AI Credits
                  </Link>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void send("execute");
        }}
        style={{ display: "flex", gap: "0.5rem", marginTop: "0.8rem" }}
      >
        <input
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder="Ask about rooms, rates, occupancy, reservations, GST, or housekeeping…"
          style={{ flex: 1 }}
        />
        <button
          className="button"
          type="submit"
          disabled={busy || !prompt.trim()}
        >
          {busy ? "Sending…" : "Send"}
        </button>
      </form>
    </section>
  );
}
