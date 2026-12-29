import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import type { PoolClient } from "pg";
import { transaction } from "./db";
import { validRequestOrigin } from "./request-origin";
import { serviceDiagnostic } from "./service-diagnostics";
export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export const token = () => randomBytes(32).toString("hex");
export const hash = (s: string) => createHash("sha256").update(s).digest("hex");
export const sessionCookie = "stay_session";
export const cookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
  maxAge: 60 * 60 * 24 * 7,
};
export type Actor = {
  id: string;
  name: string;
  email: string;
  platform_role: string;
  status: string;
  email_verified_at: Date | null;
};
export async function actor(): Promise<Actor | null> {
  const value = (await cookies()).get(sessionCookie)?.value;
  if (!value) return null;
  return transaction(
    null,
    async (db) =>
      (
        await db.query(
          "SELECT u.id,u.name,u.email,u.platform_role,u.status,u.email_verified_at FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=$1 AND s.expires_at>now() AND u.status='active'",
          [hash(value)],
        )
      ).rows[0] ?? null,
  );
}
export async function requireActor() {
  const u = await actor();
  if (!u) throw new HttpError(401, "Please sign in");
  return u;
}
export async function requireAdmin() {
  const u = await requireActor();
  if (u.platform_role !== "super_admin")
    throw new HttpError(403, "Platform administrator access required");
  return u;
}
export const BASE_ROLE_PERMISSIONS: Record<string, string[]> = {
  owner: [
    "property.read",
    "property.write",
    "staff.write",
    "support.write",
    "modules.use",
  ],
  manager: ["property.read", "property.write", "support.write", "modules.use"],
  staff: ["property.read", "support.write", "modules.use"],
};

export type CustomRoleRecord = {
  id: string;
  role_code: string;
  role_name: string;
  base_role: string;
  permissions: string[];
  is_active: boolean;
};

export function resolveResourceDomain(resource?: string): string | null {
  if (!resource) return null;
  const r = resource.toLowerCase();
  if (r.startsWith("staff")) return "staff";
  if (
    r.startsWith("reservation") ||
    r === "room-suggestions" ||
    r.startsWith("group-booking") ||
    r === "waitlist" ||
    r.startsWith("front-desk") ||
    r === "lost-and-found" ||
    r === "night-audit"
  ) {
    return "reservations";
  }
  if (
    r.startsWith("guest") ||
    r.startsWith("registration") ||
    r === "promo-codes" ||
    r === "promo-validate"
  ) {
    return "guests";
  }
  if (
    r.startsWith("folio") ||
    r.startsWith("payment") ||
    r === "refunds" ||
    r.startsWith("tax-invoice") ||
    r.startsWith("corporate-account") ||
    r.startsWith("city-ledger") ||
    r.startsWith("accounting") ||
    r.startsWith("vendor-") ||
    r.startsWith("agent-") ||
    r.startsWith("cash-bank") ||
    r.startsWith("saas-")
  ) {
    return "accounting";
  }
  if (
    r.startsWith("housekeeping") ||
    r.startsWith("maintenance") ||
    r.startsWith("linen") ||
    r.startsWith("qr-") ||
    r === "unit-housekeeping" ||
    r === "staff-comments"
  ) {
    return "operations";
  }
  if (
    r.startsWith("rate") ||
    r.startsWith("inventory") ||
    r.startsWith("room") ||
    r.startsWith("property") ||
    r === "properties-create" ||
    r === "brands" ||
    r === "buildings" ||
    r === "floors" ||
    r === "packages" ||
    r === "tax-rules" ||
    r === "quote-preview" ||
    r === "quote-revalidate" ||
    r === "profile" ||
    r === "onboarding-templates"
  ) {
    return "inventory";
  }
  if (r.startsWith("pos-") || r.startsWith("meal-plan")) return "pos";
  if (
    r.startsWith("activity") ||
    r.startsWith("banquet") ||
    r.startsWith("concierge") ||
    r.startsWith("owner-")
  ) {
    return "hospitality";
  }
  if (r.startsWith("channel") || r.startsWith("ota")) return "channels";
  if (
    r.startsWith("revenue") ||
    r.startsWith("demand") ||
    r.startsWith("dynamic-pricing") ||
    r.startsWith("comp-set")
  ) {
    return "revenue";
  }
  if (
    r.startsWith("message") ||
    r.startsWith("inbox") ||
    r.startsWith("loyalty") ||
    r.startsWith("ai-") ||
    r.startsWith("knowledge") ||
    r.startsWith("digital-checkin") ||
    r.startsWith("abandoned-") ||
    r.startsWith("marketing") ||
    r.startsWith("contracted-") ||
    r.startsWith("metasearch") ||
    r.startsWith("website-") ||
    r.startsWith("group-sales")
  ) {
    return "growth";
  }
  if (r.startsWith("report")) return "reports";
  if (
    r.startsWith("enterprise") ||
    r.startsWith("custom-rbac") ||
    r.startsWith("public-api") ||
    r.startsWith("outbound-webhook") ||
    r.startsWith("mfa-") ||
    r.startsWith("fraud") ||
    r.startsWith("franchise") ||
    r.startsWith("fiscal") ||
    r.startsWith("iot") ||
    r.startsWith("marketplace")
  ) {
    return "enterprise";
  }
  if (r === "support" || r === "reply") return "support";
  return null;
}

export function canCustomRoleAccess(
  memberRole: string,
  customRole: CustomRoleRecord | null,
  permission: string,
  resourceKey?: string,
): { allowed: boolean; reason?: string } {
  // 1. Base membership role ceiling is absolute — custom roles can NEVER escalate.
  if (!BASE_ROLE_PERMISSIONS[memberRole]?.includes(permission)) {
    return { allowed: false, reason: "Permission denied" };
  }
  if (!customRole) {
    return { allowed: true };
  }
  if (!customRole.is_active) {
    return { allowed: false, reason: "Assigned custom role is inactive" };
  }
  // 2. Stricter customRole.base_role ceiling also applies.
  if (!BASE_ROLE_PERMISSIONS[customRole.base_role]?.includes(permission)) {
    return {
      allowed: false,
      reason: "Custom role base ceiling denies this action",
    };
  }
  const perms = new Set(
    customRole.permissions.map((p) => String(p).trim().toLowerCase()),
  );
  if (
    perms.has("*") ||
    perms.has("*.*") ||
    perms.has(permission.toLowerCase())
  ) {
    return { allowed: true };
  }
  const domain = resolveResourceDomain(resourceKey);
  if (permission === "property.read") {
    if (!domain) {
      // Allow workspace read shell if custom role grants any read/write permission.
      const hasAnyRead = [...perms].some(
        (p) => p.endsWith(".read") || p.endsWith(".write") || p.endsWith(".*"),
      );
      return hasAnyRead
        ? { allowed: true }
        : { allowed: false, reason: "Custom role lacks read permission" };
    }
    if (
      perms.has(`${domain}.read`) ||
      perms.has(`${domain}.write`) ||
      perms.has(`${domain}.*`)
    ) {
      return { allowed: true };
    }
    return {
      allowed: false,
      reason: `Custom role "${customRole.role_name}" does not allow reading ${domain}`,
    };
  }
  // Write/action permissions require explicit domain write or coarse permission match.
  if (domain && (perms.has(`${domain}.write`) || perms.has(`${domain}.*`))) {
    return { allowed: true };
  }
  return {
    allowed: false,
    reason: `Custom role "${customRole.role_name}" denies ${domain ? `${domain}.write` : permission}`,
  };
}

export async function propertyAccess(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  permission: string,
  resourceKey?: string,
) {
  const hasCustomRoleCol = Boolean(
    (
      await db.query(
        "SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='memberships' AND column_name='custom_role_id'",
      )
    ).rowCount,
  );
  const result = await db.query(
    hasCustomRoleCol
      ? "SELECT m.role,m.custom_role_id,p.status FROM memberships m JOIN properties p ON p.id=m.property_id WHERE m.user_id=$1 AND m.property_id=$2"
      : "SELECT m.role,NULL::uuid AS custom_role_id,p.status FROM memberships m JOIN properties p ON p.id=m.property_id WHERE m.user_id=$1 AND m.property_id=$2",
    [user.id, propertyId],
  );
  const row = result.rows[0];
  if (!row) {
    if (
      user.platform_role === "super_admin" &&
      permission === "property.read"
    ) {
      const prop = (
        await db.query("SELECT status FROM properties WHERE id=$1", [
          propertyId,
        ])
      ).rows[0];
      if (!prop) throw new HttpError(403, "Property access unavailable");
      return {
        role: "platform_inspector",
        status: prop.status,
        customRole: null as CustomRoleRecord | null,
      };
    }
    throw new HttpError(403, "Property access unavailable");
  }
  if (row.status === "suspended" || row.status === "rejected")
    throw new HttpError(403, "Property access unavailable");
  if (
    ["staff.write", "modules.use"].includes(permission) &&
    !user.email_verified_at
  )
    throw new HttpError(
      403,
      "Verify your email before inviting staff or using operational modules",
    );

  let customRole: CustomRoleRecord | null = null;
  if (row.custom_role_id) {
    const crRes = await db.query(
      "SELECT id,role_code,role_name,base_role,permissions,is_active FROM custom_rbac_roles WHERE id=$1 AND property_id=$2",
      [row.custom_role_id, propertyId],
    );
    const cr = crRes.rows[0];
    if (!cr) {
      throw new HttpError(403, "Assigned custom role is unavailable");
    }
    customRole = {
      id: cr.id,
      role_code: cr.role_code,
      role_name: cr.role_name,
      base_role: cr.base_role,
      permissions: Array.isArray(cr.permissions)
        ? cr.permissions.map(String)
        : [],
      is_active: Boolean(cr.is_active),
    };
  }

  const decision = canCustomRoleAccess(
    row.role,
    customRole,
    permission,
    resourceKey,
  );
  if (!decision.allowed) {
    throw new HttpError(403, decision.reason ?? "Permission denied");
  }
  return { ...row, customRole };
}
export function checkOrigin(req: Request) {
  if (!validRequestOrigin(req))
    throw new HttpError(403, "Invalid request origin");
}
export async function rateLimit(
  db: PoolClient,
  key: string,
  max = 10,
  windowSeconds = 900,
) {
  const { rows } = await db.query(
    "INSERT INTO rate_limits(key,count,expires_at) VALUES($1,1,now()+($2*interval '1 second')) ON CONFLICT(key) DO UPDATE SET count=CASE WHEN rate_limits.expires_at<now() THEN 1 ELSE rate_limits.count+1 END,expires_at=CASE WHEN rate_limits.expires_at<now() THEN now()+($2*interval '1 second') ELSE rate_limits.expires_at END RETURNING count",
    [hash(key), windowSeconds],
  );
  if (rows[0].count > max)
    throw new HttpError(429, "Too many requests. Please try again later.");
}
export function responseError(e: unknown) {
  if (e instanceof HttpError)
    return Response.json({ error: e.message }, { status: e.status });
  if (e instanceof SyntaxError)
    return Response.json({ error: "Invalid JSON request" }, { status: 400 });
  if (e instanceof Error && e.name === "ZodError")
    return Response.json(
      { error: "Please check the form fields" },
      { status: 400 },
    );
  console.error("Request failed", serviceDiagnostic(e));
  return Response.json(
    { error: "Service unavailable. Please try again later." },
    { status: 503 },
  );
}
