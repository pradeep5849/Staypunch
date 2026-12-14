import type { Pool, PoolConfig } from "pg";
import { databaseConfig } from "../database-config";
import { serviceDiagnostic } from "../service-diagnostics";

const REQUIRED_SELECT_COLUMNS = [
  "id",
  "recipient",
  "subject",
  "body",
  "kind",
  "attempts",
  "status",
  "next_attempt_at",
  "created_at",
  "last_attempt_at",
] as const;

const REQUIRED_UPDATE_COLUMNS = [
  "status",
  "attempts",
  "next_attempt_at",
  "last_attempt_at",
  "provider_receipt",
  "last_error_code",
  "body",
] as const;

const FORBIDDEN_TABLES = [
  "users",
  "sessions",
  "auth_tokens",
  "auth_factors",
  "auth_challenges",
  "recovery_codes",
  "organizations",
  "properties",
  "memberships",
  "schema_migrations",
] as const;

const POOLER_HOST_RE = /^aws-[a-z0-9-]+\.pooler\.supabase\.com$/;
const PROJECT_REF_RE = /^[a-z0-9]{20}$/;

export class MailerReadinessError extends Error {
  constructor(
    public category: string,
    message = "Mailer database readiness check failed",
  ) {
    super(message);
  }
}

export type MailerReadinessResult = {
  role: "stay_mailer";
  outboxByStatus: Record<string, number>;
  readyQueued: number;
  attemptedCount: number;
};

export type MailerUrlShape = {
  hostKind:
    | "supabase_session_pooler"
    | "supabase_direct"
    | "local"
    | "other"
    | "unparseable";
  port: "5432" | "6543" | "default" | "other";
  usernameKind:
    "stay_mailer_pooler" | "stay_mailer_plain" | "other" | "unparseable";
  hasQueryParams: boolean;
};

export function diagnoseMailerError(error: unknown): string {
  if (error instanceof MailerReadinessError) return error.category;
  if (!(error instanceof Error)) return "unexpected";
  if (error.message === "EMAIL_DATABASE_URL is required")
    return "mailer_url_missing";
  if (error.message === "Invalid EMAIL_DATABASE_URL")
    return "mailer_url_invalid";
  const code = (error as Error & { code?: unknown }).code;
  if (code === "XX000") {
    return /tenant|user/i.test(error.message)
      ? "supavisor_tenant_or_user_not_found"
      : "database_internal_error";
  }
  return serviceDiagnostic(error);
}

function classifyPort(port: string): MailerUrlShape["port"] {
  if (!port) return "default";
  if (port === "5432" || port === "6543") return port;
  return "other";
}

function extractVerifiedHostFromRaw(
  raw: string | undefined,
  project: string | undefined,
): string | undefined {
  if (!raw) return undefined;
  try {
    const parsed = new URL(raw);
    return parsed.hostname;
  } catch {
    // Unencoded password characters (such as '@' or '#') break URL parsing; inspect only the host segment after the last '@'.
    const at = raw.lastIndexOf("@");
    if (at === -1) return undefined;
    const after = raw.slice(at + 1);
    const hostPort = after.split(/[/?#]/)[0];
    const host = hostPort.split(":")[0].toLowerCase();
    if (
      POOLER_HOST_RE.test(host) ||
      (project &&
        PROJECT_REF_RE.test(project) &&
        host === `db.${project}.supabase.co`)
    )
      return host;
    return undefined;
  }
}

export function inspectMailerUrlShape(
  raw: string | undefined,
  project?: string,
): MailerUrlShape {
  if (!raw) {
    return {
      hostKind: "unparseable",
      port: "default",
      usernameKind: "unparseable",
      hasQueryParams: false,
    };
  }
  try {
    const url = new URL(raw);
    const host = url.hostname.toLowerCase();
    const hostKind: MailerUrlShape["hostKind"] = POOLER_HOST_RE.test(host)
      ? "supabase_session_pooler"
      : project &&
          PROJECT_REF_RE.test(project) &&
          host === `db.${project}.supabase.co`
        ? "supabase_direct"
        : ["localhost", "127.0.0.1", "[::1]"].includes(host)
          ? "local"
          : "other";
    let decodedUser = url.username;
    try {
      decodedUser = decodeURIComponent(url.username);
    } catch {
      decodedUser = url.username;
    }
    const usernameKind: MailerUrlShape["usernameKind"] =
      project &&
      PROJECT_REF_RE.test(project) &&
      decodedUser === `stay_mailer.${project}`
        ? "stay_mailer_pooler"
        : decodedUser === "stay_mailer"
          ? "stay_mailer_plain"
          : "other";
    return {
      hostKind,
      port: classifyPort(url.port),
      usernameKind,
      hasQueryParams: [...url.searchParams.keys()].length > 0,
    };
  } catch {
    return {
      hostKind: "unparseable",
      port: "default",
      usernameKind: "unparseable",
      hasQueryParams: false,
    };
  }
}

export function mailerConfigFromPassword(
  env: Record<string, string | undefined>,
  password = env.STAYPUNCH_MAILER_DATABASE_PASSWORD,
): PoolConfig {
  if (!password || password.length < 24 || password.includes("\0"))
    throw new MailerReadinessError(
      "mailer_password_policy",
      "Valid mailer password required",
    );
  const project = env.SUPABASE_PROJECT_REF;
  const explicitPooler = env.SUPABASE_POOLER_HOST?.trim().toLowerCase();
  if (explicitPooler && !POOLER_HOST_RE.test(explicitPooler))
    throw new MailerReadinessError(
      "mailer_endpoint_invalid",
      "Invalid Supabase pooler host",
    );
  const host =
    explicitPooler ||
    extractVerifiedHostFromRaw(env.EMAIL_DATABASE_URL, project)?.toLowerCase();
  if (!host)
    throw new MailerReadinessError(
      "mailer_endpoint_missing",
      "Verified Supabase session pooler host required",
    );

  const local = ["localhost", "127.0.0.1", "[::1]"].includes(host);
  let constructed: URL;
  if (local) {
    if (env.NODE_ENV === "production")
      throw new MailerReadinessError(
        "mailer_endpoint_invalid",
        "Local database host refused in production",
      );
    const parsed = new URL(env.EMAIL_DATABASE_URL!);
    constructed = new URL(parsed.origin + parsed.pathname);
    constructed.username = "stay_mailer";
  } else {
    if (!project || !PROJECT_REF_RE.test(project))
      throw new MailerReadinessError(
        "mailer_project_reference",
        "Valid Supabase project reference required",
      );
    if (POOLER_HOST_RE.test(host)) {
      constructed = new URL(`postgresql://${host}:5432/postgres`);
      constructed.username = `stay_mailer.${project}`;
    } else if (host === `db.${project}.supabase.co`) {
      constructed = new URL(`postgresql://${host}:5432/postgres`);
      constructed.username = "stay_mailer";
    } else {
      throw new MailerReadinessError(
        "mailer_endpoint_invalid",
        "Unrecognized database host",
      );
    }
  }
  // URL setters preserve literal '%' characters; encode before pg decodes userinfo.
  constructed.password = encodeURIComponent(password);
  return databaseConfig("email", {
    ...env,
    EMAIL_DATABASE_URL: constructed.toString(),
  });
}

export function resolveMailerDatabaseConfig(
  env: Record<string, string | undefined> = process.env,
): PoolConfig {
  if (env.STAYPUNCH_MAILER_DATABASE_PASSWORD) {
    return mailerConfigFromPassword(env);
  }
  return databaseConfig("email", env);
}

export async function checkMailerReadiness(
  pool: Pool,
): Promise<MailerReadinessResult> {
  const db = await pool.connect();
  try {
    await db.query("BEGIN TRANSACTION READ ONLY");
    const role = (
      await db.query<{
        rolname: string;
        rolsuper: boolean;
        rolbypassrls: boolean;
        rolcreatedb: boolean;
        rolcreaterole: boolean;
        rolreplication: boolean;
        memberships: number;
        owns_relations: boolean;
        owns_schemas: boolean;
        owns_databases: boolean;
      }>(
        "SELECT r.rolname,r.rolsuper,r.rolbypassrls,r.rolcreatedb,r.rolcreaterole,r.rolreplication,(SELECT count(*)::integer FROM pg_auth_members m WHERE m.member=r.oid) AS memberships,EXISTS(SELECT 1 FROM pg_class c WHERE c.relowner=r.oid) AS owns_relations,EXISTS(SELECT 1 FROM pg_namespace n WHERE n.nspowner=r.oid) AS owns_schemas,EXISTS(SELECT 1 FROM pg_database d WHERE d.datdba=r.oid) AS owns_databases FROM pg_roles r WHERE rolname=current_user",
      )
    ).rows[0];
    if (
      role?.rolname !== "stay_mailer" ||
      role.rolsuper ||
      role.rolbypassrls ||
      role.rolcreatedb ||
      role.rolcreaterole ||
      role.rolreplication ||
      role.memberships ||
      role.owns_relations ||
      role.owns_schemas ||
      role.owns_databases
    )
      throw new MailerReadinessError(
        "mailer_role_check",
        "Restricted mailer role required",
      );

    const rls = (
      await db.query<{ relrowsecurity: boolean }>(
        "SELECT c.relrowsecurity FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname='email_outbox' AND c.relkind='r'",
      )
    ).rows[0];
    if (!rls?.relrowsecurity)
      throw new MailerReadinessError(
        "mailer_rls_check",
        "email_outbox RLS must be enabled",
      );

    for (const column of REQUIRED_SELECT_COLUMNS) {
      const ok = (
        await db.query<{ ok: boolean }>(
          "SELECT has_column_privilege(current_user,'public.email_outbox',$1,'SELECT') AS ok",
          [column],
        )
      ).rows[0]?.ok;
      if (!ok)
        throw new MailerReadinessError(
          "mailer_select_grant",
          "Required mailer SELECT column grant missing",
        );
    }

    for (const column of REQUIRED_UPDATE_COLUMNS) {
      const ok = (
        await db.query<{ ok: boolean }>(
          "SELECT has_column_privilege(current_user,'public.email_outbox',$1,'UPDATE') AS ok",
          [column],
        )
      ).rows[0]?.ok;
      if (!ok)
        throw new MailerReadinessError(
          "mailer_update_grant",
          "Required mailer UPDATE column grant missing",
        );
    }

    const extraOutboxPriv = (
      await db.query<{ has_extra: boolean }>(
        "SELECT has_table_privilege(current_user,'public.email_outbox','INSERT,DELETE,TRUNCATE,TRIGGER') AS has_extra",
      )
    ).rows[0]?.has_extra;
    if (extraOutboxPriv)
      throw new MailerReadinessError(
        "mailer_extra_priv",
        "Mailer role has unexpected email_outbox privileges",
      );

    for (const table of FORBIDDEN_TABLES) {
      const exposed = (
        await db.query<{ exposed: boolean }>(
          "SELECT has_table_privilege(current_user,$1,'SELECT,INSERT,UPDATE,DELETE') AS exposed",
          [`public.${table}`],
        )
      ).rows[0]?.exposed;
      if (exposed)
        throw new MailerReadinessError(
          "mailer_forbidden_table",
          "Mailer role has forbidden non-outbox table privilege",
        );
    }

    const statusRows = (
      await db.query<{ status: string; count: number }>(
        "SELECT status,count(*)::integer AS count FROM public.email_outbox GROUP BY status ORDER BY status",
      )
    ).rows;
    const outboxByStatus: Record<string, number> = {};
    for (const row of statusRows) outboxByStatus[row.status] = row.count;

    const summary = (
      await db.query<{ ready_queued: number; attempted_count: number }>(
        "SELECT count(*) FILTER (WHERE status='queued' AND next_attempt_at<=clock_timestamp())::integer AS ready_queued, count(*) FILTER (WHERE last_attempt_at IS NOT NULL)::integer AS attempted_count FROM public.email_outbox",
      )
    ).rows[0];

    await db.query("COMMIT");
    return {
      role: "stay_mailer",
      outboxByStatus,
      readyQueued: summary?.ready_queued ?? 0,
      attemptedCount: summary?.attempted_count ?? 0,
    };
  } catch (error) {
    try {
      await db.query("ROLLBACK");
    } catch {
      // Ignore rollback failure on broken connections.
    }
    throw error;
  } finally {
    db.release();
  }
}
