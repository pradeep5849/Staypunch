import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { setTimeout as delay } from "node:timers/promises";
import { z } from "zod";
import { POST } from "../app/api/channex-staging/booking/route";
const uuid = z.string().uuid();
async function manage(method: string, resource: string, body?: unknown) {
  const response = await fetch(
    "https://staging.channex.io/api/v1/" + resource,
    {
      method,
      redirect: "error",
      signal: AbortSignal.timeout(10000),
      headers: {
        "user-api-key": process.env.CHANNEX_STAGING_API_KEY!,
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
    },
  );
  console.log(
    "Webhook management",
    method,
    resource.split("/")[0],
    response.status,
  );
  assert(response.ok);
  if (method !== "DELETE") return (await response.json()).data;
}
export async function signedProbe(
  property: string,
  book: (id?: string) => Promise<{ booking_id: string; revision_id: string }>,
  check: (revision: string, cancelled: boolean) => Promise<void>,
) {
  const path = "/" + randomUUID();
  const deliveries = new Map<string, number>();
  let failOnce = true;
  const server = createServer(async (req, res) => {
    try {
      if (req.method !== "POST" || req.url !== path) {
        res.writeHead(404).end();
        return;
      }
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 16384) {
          res.writeHead(413).end();
          return;
        }
        chunks.push(chunk);
      }
      const raw = Buffer.concat(chunks);
      const response = await POST(
        new Request("https://localhost/", {
          method: "POST",
          headers: {
            "x-hmac-signature-256": String(
              req.headers["x-hmac-signature-256"] ?? "",
            ),
            "x-hmac-timestamp": String(req.headers["x-hmac-timestamp"] ?? ""),
          },
          body: raw,
        }),
      );
      let status = response.status;
      if (status === 200) {
        const revision = uuid.parse(
          JSON.parse(raw.toString()).payload.revision_id,
        );
        deliveries.set(revision, (deliveries.get(revision) || 0) + 1);
        if (failOnce) {
          failOnce = false;
          status = 503;
        }
        console.log("Signed persisted delivery", revision, status);
      } else console.log("Callback status", status);
      res.setHeader("x-probe", "ready");
      res.writeHead(status).end();
    } catch {
      res.writeHead(503).end();
    }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const addr = server.address();
  assert(addr && typeof addr !== "string");
  const tunnel = spawn(
    "/tmp/cloudflared",
    [
      "tunnel",
      "--no-autoupdate",
      "--protocol",
      "http2",
      "--url",
      "http://127.0.0.1:" + addr.port,
    ],
    {
      env: { NODE_ENV: "test", HOME: "/tmp", PATH: "/usr/bin:/bin" },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  let host = "",
    hook = "",
    key = "",
    booking = "";
  tunnel.once("exit", (code) => console.log("Tunnel exit", code));
  for (const stream of [tunnel.stderr, tunnel.stdout])
    stream.on("data", (chunk) => {
      for (const label of [
        "429",
        "403",
        "failed to request quick Tunnel",
        "timeout",
        "certificate",
        "Quick Tunnel",
        "unknown flag",
        "registered tunnel connection",
      ])
        if (String(chunk).toLowerCase().includes(label.toLowerCase()))
          console.log("Tunnel diagnostic", label);
      host ||=
        String(chunk).match(
          /https:\/\/[a-z0-9]+(?:-[a-z0-9]+){3,}\.trycloudflare\.com\b/,
        )?.[0] ?? "";
    });
  try {
    for (let i = 0; i < 30 && !host; i++) await delay(1000);
    console.log("Tunnel assigned", !!host);
    assert(host);
    const callback_url = host + path;
    let ready = false;
    await delay(12000);
    for (let i = 0; i < 32 && !ready; i++) {
      await delay(2000);
      ready = await fetch(callback_url, {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(4000),
      }).then(
        (r) => {
          console.log("Probe HTTP", r.status);
          return r.status === 404 && r.headers.get("x-probe") === "ready";
        },
        (e) => {
          console.log(
            "Probe network",
            ["ENOTFOUND", "ECONNRESET", "EAI_AGAIN"].includes(e.cause?.code)
              ? e.cause.code
              : "other",
          );
          return false;
        },
      );
    }
    assert(ready);
    console.log("HTTPS reached disabled callback");
    const webhook = {
      property_id: property,
      callback_url,
      event_mask: "booking",
      is_global: false,
      is_active: false,
      send_data: true,
    };
    const created = await manage("POST", "webhooks", { webhook });
    hook = uuid.parse(created.id);
    const billing_account_id = uuid.parse(
      created.relationships.billing_account.data.id,
    );
    const signed = await manage("POST", "signing_keys", {
      signing_key: {
        title: "StayPunch temporary " + process.env.GITHUB_RUN_ID,
        billing_account_id,
      },
    });
    key = uuid.parse(signed.id);
    process.env.CHANNEX_STAGING_WEBHOOK_SECRET = z
      .string()
      .min(16)
      .parse(signed.attributes.secret);
    const active = await manage("PUT", "webhooks/" + hook, {
      webhook: {
        ...webhook,
        is_active: true,
        is_signed: true,
        signing_key_id: key,
      },
    });
    assert(
      active.attributes.is_signed &&
        active.attributes.is_active &&
        !active.attributes.is_global &&
        active.relationships.property.data.id === property,
    );
    assert.equal(
      (
        await fetch(callback_url, {
          method: "POST",
          body: "{}",
          redirect: "error",
        })
      ).status,
      401,
    );
    for (const cancelled of [false, true]) {
      const result = await book(booking || undefined);
      booking = cancelled ? "" : result.booking_id;
      for (
        let i = 0;
        i < 130 &&
        (deliveries.get(result.revision_id) || 0) < (cancelled ? 1 : 2);
        i++
      )
        await delay(1000);
      assert((deliveries.get(result.revision_id) || 0) >= (cancelled ? 1 : 2));
      await check(result.revision_id, cancelled);
    }
  } finally {
    try {
      if (booking) await book(booking);
    } finally {
      try {
        if (hook) await manage("DELETE", "webhooks/" + hook);
      } finally {
        try {
          if (key) await manage("DELETE", "signing_keys/" + key);
        } finally {
          delete process.env.CHANNEX_STAGING_WEBHOOK_SECRET;
          tunnel.kill();
          server.close();
          server.closeAllConnections();
        }
      }
    }
  }
}
