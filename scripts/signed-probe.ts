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
  if (!response.ok) {
    const error = await response.json().catch(() => null);
    const details = JSON.stringify(error?.errors ?? {});
    for (const label of [
      "callback_url",
      "billing_account_id",
      "property_id",
      "event_mask",
      "is_signed",
      "is_active",
      "signing_key_id",
      "invalid",
      "resolve",
      "reachable",
      "required",
      "forbidden",
      "not found",
      "not allowed",
      "blank",
      "headers",
      "request_params",
    ])
      if (details.toLowerCase().includes(label))
        console.log("Webhook management error", label);
    throw Error();
  }
  if (method !== "DELETE") {
    const result = await response.json();
    if (resource === "webhooks/test")
      console.log(
        "Probe HTTP provider delivery",
        Number(result.delivery?.status_code ?? result.status),
      );
    return result.data;
  }
}
export async function signedProbe(
  property: string,
  book: (id?: string) => Promise<{ booking_id: string; revision_id: string }>,
  check: (revision: string, cancelled: boolean) => Promise<void>,
) {
  const path = "/" + randomUUID();
  const deliveries = new Map<string, number>();
  let failOnce = true,
    rejected = false;
  const server = createServer(async (req, res) => {
    try {
      if (req.method !== "POST" || req.url?.split("?")[0] !== path) {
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
      if (status === 401) rejected = true;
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
  let hook = "",
    key = "",
    booking = "";
  // Temporary anonymous forwarding only. No SSH agent, key, account or app access.
  const alternate = spawn(
    "ssh",
    [
      "-F",
      "/dev/null",
      "-o",
      "BatchMode=yes",
      "-o",
      "IdentityFile=none",
      "-o",
      "IdentityAgent=none",
      "-o",
      "StrictHostKeyChecking=accept-new",
      "-o",
      "UserKnownHostsFile=/tmp/probe-known-hosts",
      "-o",
      "ExitOnForwardFailure=yes",
      "-o",
      "ConnectTimeout=12",
      "-R",
      "80:127.0.0.1:" + addr.port,
      "nokey@localhost.run",
      "--",
      "--output",
      "json",
    ],
    {
      env: { HOME: "/tmp", PATH: "/usr/bin:/bin", NODE_ENV: "test" },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  let address = "";
  let buffer = "";
  for (const stream of [alternate.stdout, alternate.stderr])
    stream.on("data", (chunk) => {
      buffer = (buffer + String(chunk)).slice(-8192);
      for (const m of buffer.matchAll(
        /\b([a-z0-9-]{9,64})\.([a-z]{2,16}\.[a-z]{2,9})\b/gi,
      )) {
        if (
          [
            "lhr.life",
            "localhost.run",
            "lhr.rocks",
            "lhr.link",
            "lhr.so",
            "lhr.domains",
            "lhr.page",
            "lhr.ink",
          ].includes(m[2])
        )
          address = "https://" + m[0];
        else if (m[2].startsWith("lhr."))
          console.log("Tunnel diagnostic domain", m[2]);
      }
      for (const label of [
        "Permission denied",
        "remote port forwarding failed",
        "tunnel",
        "forwarding",
        "free",
        "plan",
        "error",
        "timeout",
        "refused",
        "limit",
        "blocked",
      ])
        if (String(chunk).toLowerCase().includes(label.toLowerCase()))
          console.log("Tunnel diagnostic", label);
    });
  alternate.on("exit", (code) => console.log("Tunnel exit", code));
  try {
    for (let j = 0; j < 20 && !address; j++) await delay(1000);
    console.log("Tunnel assigned alternate", !!address);
    assert(address);
    const webhook = {
      property_id: property,
      callback_url: address + path,
      event_mask: "booking",
      is_global: false,
      is_active: false,
      send_data: true,
      headers: {},
      request_params: {},
      is_signed: false,
    };
    process.env.CHANNEX_STAGING_WEBHOOK_SECRET = randomUUID();
    await delay(4000);
    const probe = await fetch(webhook.callback_url, {
      method: "POST",
      body: "{}",
      redirect: "error",
      signal: AbortSignal.timeout(10000),
    }).catch(() => null);
    console.log("Probe HTTP", probe?.status ?? 0);
    rejected = false;
    for (let i = 0; i < 2 && !rejected; i++) {
      await manage("POST", "webhooks/test", { webhook });
      if (!rejected) await delay(4000);
    }
    assert(rejected);
    console.log("HTTPS reached callback, unsigned rejected");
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
          alternate?.kill();

          server.close();
          server.closeAllConnections();
        }
      }
    }
  }
}
