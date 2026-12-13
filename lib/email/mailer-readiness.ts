import type { Pool } from "pg";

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

export type MailerReadinessResult = {
  role: "stay_mailer";
  outboxByStatus: Record<string, number>;
  readyQueued: number;
  attemptedCount: number;
};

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
      throw new Error("Restricted mailer role required");

    const rls = (
      await db.query<{ relrowsecurity: boolean }>(
        "SELECT c.relrowsecurity FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname='email_outbox' AND c.relkind='r'",
      )
    ).rows[0];
    if (!rls?.relrowsecurity)
      throw new Error("email_outbox RLS must be enabled");

    for (const column of REQUIRED_SELECT_COLUMNS) {
      const ok = (
        await db.query<{ ok: boolean }>(
          "SELECT has_column_privilege(current_user,'public.email_outbox',$1,'SELECT') AS ok",
          [column],
        )
      ).rows[0]?.ok;
      if (!ok) throw new Error("Required mailer SELECT column grant missing");
    }

    for (const column of REQUIRED_UPDATE_COLUMNS) {
      const ok = (
        await db.query<{ ok: boolean }>(
          "SELECT has_column_privilege(current_user,'public.email_outbox',$1,'UPDATE') AS ok",
          [column],
        )
      ).rows[0]?.ok;
      if (!ok) throw new Error("Required mailer UPDATE column grant missing");
    }

    const extraOutboxPriv = (
      await db.query<{ has_extra: boolean }>(
        "SELECT has_table_privilege(current_user,'public.email_outbox','INSERT,DELETE,TRUNCATE,TRIGGER') AS has_extra",
      )
    ).rows[0]?.has_extra;
    if (extraOutboxPriv)
      throw new Error("Mailer role has unexpected email_outbox privileges");

    for (const table of FORBIDDEN_TABLES) {
      const exposed = (
        await db.query<{ exposed: boolean }>(
          "SELECT has_table_privilege(current_user,$1,'SELECT,INSERT,UPDATE,DELETE') AS exposed",
          [`public.${table}`],
        )
      ).rows[0]?.exposed;
      if (exposed)
        throw new Error("Mailer role has forbidden non-outbox table privilege");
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
