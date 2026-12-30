import { request } from "@playwright/test";
import { z } from "zod";
// Same deployed application and protected identity as manual-admin-readiness.
// Do not follow redirects with credentials or emit arbitrary response content.
const origin = "https://ivory-goat-945051.hostingersite.com";
const ctx = await request.newContext({
  baseURL: origin,
  extraHTTPHeaders: { origin },
});
const post = (path: string, data: unknown) =>
  ctx.post(path, { data, maxRedirects: 0, timeout: 90000 });
let phase = "login";
try {
  const login = await post("/api/auth/login", {
    email: process.env.ADMIN_CHECK_EMAIL,
    password: process.env.ADMIN_CHECK_PASSWORD,
  });
  if (!login.ok() || (await login.json()).redirect !== "/admin")
    throw new Error();
  phase = "administrator check";
  const action = process.env.STAGING_OPERATION;
  const response = await post("/api/admin/channex-staging", { action });
  console.log("Deployed HTTP status", response.status());
  const summary = z
    .object({
      authenticated: z.boolean().optional(),
      verified: z.boolean().optional(),
      status: z.number().int().optional(),
      roomTypes: z.number().int().optional(),
      plans: z.number().int().optional(),
      taskIds: z.array(z.string().uuid()).optional(),
      day: z.iso.date().optional(),
      calendarVerified: z.boolean().optional(),
      pendingRevisions: z.number().int().optional(),
    })
    .parse(await response.json());
  console.log(JSON.stringify(summary));
  if (
    !response.ok() ||
    !summary.authenticated ||
    (action !== "check" && !summary.verified) ||
    (action === "read-resort" && !summary.calendarVerified)
  )
    throw new Error();
} catch {
  console.error("Failed during " + phase + ". Response content suppressed.");
  process.exitCode = 1;
} finally {
  try {
    const res = await post("/api/auth/logout", {});
    if (!res.ok()) throw new Error();
  } catch {
    console.error("Logout not confirmed");
    process.exitCode = 1;
  }
  await ctx.dispose();
}
