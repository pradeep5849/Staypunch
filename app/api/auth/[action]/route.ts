import {
  buildNewDeviceEventKey,
  queueRoutedEvent,
} from "../../../../lib/email/events";
import { queueVerification } from "../../../../lib/account";
import { enqueueEmail, accountLink } from "../../../../lib/email/messages";
import { randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import { compare, hash as passwordHash } from "bcryptjs";
import { z } from "zod";
import { transaction, audit } from "../../../../lib/db";
import { decryptProviderCredential } from "../../../../lib/s4/credential-vault";
import { verifyTotpCode } from "../../../../lib/s6/enterprise-security-api-service";
import {
  actor,
  requireActor,
  checkOrigin,
  cookieOptions,
  hash,
  HttpError,
  rateLimit,
  responseError,
  sessionCookie,
  token,
} from "../../../../lib/security";
import {
  credentials,
  email,
  password,
  registration,
} from "../../../../lib/validation";
export async function POST(
  req: Request,
  { params }: { params: Promise<{ action: string }> },
) {
  try {
    checkOrigin(req);
    const { action } = await params;
    const body = await req.json();
    const address =
      typeof body.email === "string"
        ? body.email.trim().toLowerCase()
        : "anonymous";
    const selfActions = [
      "logout",
      "verify-request",
      "revoke-session",
      "revoke-sessions",
    ];
    const self = selfActions.includes(action) ? await requireActor() : null;
    // Commit throttling independently, including failed attempts. Never trust client-supplied IP headers.
    const rateLimitSubject =
      self?.id ??
      (["reset", "verify-email"].includes(action) &&
      typeof body.token === "string"
        ? hash(body.token)
        : action === "mfa-verify" && typeof body.challengeToken === "string"
          ? hash(body.challengeToken)
          : address);
    await transaction(null, (db) =>
      rateLimit(
        db,
        `auth:${action}:${rateLimitSubject}`,
        ["reset-request", "verify-request"].includes(action) ? 3 : 10,
      ),
    );
    if (action === "logout") {
      const value = (await cookies()).get(sessionCookie)?.value;
      if (value)
        await transaction(null, (db) =>
          db.query("DELETE FROM sessions WHERE token_hash=$1", [hash(value)]),
        );
      (await cookies()).delete(sessionCookie);
      return Response.json({ ok: true, redirect: "/login" });
    }
    if (action === "login") {
      const data = credentials.parse(body);
      const u = await transaction(
        null,
        async (db) =>
          (await db.query("SELECT * FROM users WHERE email=$1", [data.email]))
            .rows[0],
      );
      // Equal-cost verification for unknown accounts.
      const valid = await compare(
        data.password,
        u?.password_hash ??
          "$2b$12$XQFhO/j7fCoXzT4DDtqD5O8GBxpZJtnkvvPX5Ldn0uK5CkLBe1hWi",
      );
      if (!u || !valid || u.status !== "active")
        throw new HttpError(401, "Invalid email or password");

      // Check whether this user has an enrolled & verified TOTP MFA factor.
      // When present, issue a 5-minute single-use challenge WITHOUT creating a session cookie.
      const loginOutcome = await transaction(u.id, async (db) => {
        const verifiedFactor = (
          await db.query<{ id: string }>(
            "SELECT id FROM auth_factors WHERE user_id=$1 AND verified_at IS NOT NULL ORDER BY verified_at DESC LIMIT 1",
            [u.id],
          )
        ).rows[0];
        if (verifiedFactor) {
          await db.query(
            "DELETE FROM auth_challenges WHERE user_id=$1 AND expires_at<=now()",
            [u.id],
          );
          const challengeToken = `${u.id}.${token()}`;
          await db.query(
            `INSERT INTO auth_challenges(token_hash,user_id,factor_id,attempts,expires_at)
             VALUES($1,$2,$3,0,now()+interval '5 minutes')`,
            [hash(challengeToken), u.id, verifiedFactor.id],
          );
          await audit(db, u.id, "auth.mfa.challenge", "user", u.id);
          return { mfaRequired: true as const, challengeToken };
        }
        const secret = token();
        const sessionHash = hash(secret);
        await db.query(
          "INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '7 days')",
          [sessionHash, u.id],
        );
        if (process.env.EMAIL_EVENTS_ENABLED === "true") {
          await queueRoutedEvent(db, {
            topic: "new_device_login",
            eventKey: buildNewDeviceEventKey(u.id, sessionHash.slice(0, 16)),
            sourceId: u.id,
          });
        }
        await audit(db, u.id, "auth.login", "user", u.id);
        return { mfaRequired: false as const, secret };
      });

      if (loginOutcome.mfaRequired) {
        return Response.json({
          ok: true,
          mfaRequired: true,
          challengeToken: loginOutcome.challengeToken,
          message:
            "Two-factor authentication required. Enter your 6-digit authenticator code or a single-use recovery code.",
        });
      }

      (await cookies()).set(sessionCookie, loginOutcome.secret, cookieOptions);
      return Response.json({
        ok: true,
        redirect: u.platform_role === "super_admin" ? "/admin" : "/app",
      });
    }
    if (action === "mfa-verify") {
      const data = z
        .object({
          challengeToken: z.string().trim().min(40).max(200),
          code: z.string().trim().min(6).max(32),
        })
        .parse(body);
      const dotIdx = data.challengeToken.indexOf(".");
      if (dotIdx <= 0) {
        throw new HttpError(401, "Invalid or expired MFA challenge");
      }
      const userIdCandidate = data.challengeToken.slice(0, dotIdx);
      const parsedUserId = z.string().uuid().safeParse(userIdCandidate);
      if (!parsedUserId.success) {
        throw new HttpError(401, "Invalid or expired MFA challenge");
      }
      const userId = parsedUserId.data;
      const u = await transaction(
        null,
        async (db) =>
          (
            await db.query(
              "SELECT id,platform_role,status FROM users WHERE id=$1",
              [userId],
            )
          ).rows[0],
      );
      if (!u || u.status !== "active") {
        throw new HttpError(401, "Invalid or expired MFA challenge");
      }

      const tokenHash = hash(data.challengeToken);
      const verifyResult = await transaction(userId, async (db) => {
        const ch = (
          await db.query<{
            token_hash: string;
            factor_id: string;
            attempts: number;
            expires_at: Date;
            encrypted_secret: Buffer;
          }>(
            `SELECT c.token_hash,c.factor_id,c.attempts,c.expires_at,f.encrypted_secret
             FROM auth_challenges c
             JOIN auth_factors f ON f.id=c.factor_id
             WHERE c.token_hash=$1 AND c.user_id=$2
             FOR UPDATE OF c`,
            [tokenHash, userId],
          )
        ).rows[0];
        if (!ch || new Date(ch.expires_at).getTime() <= Date.now()) {
          if (ch) {
            await db.query("DELETE FROM auth_challenges WHERE token_hash=$1", [
              tokenHash,
            ]);
          }
          return { outcome: "expired" as const };
        }
        if (ch.attempts >= 5) {
          await db.query("DELETE FROM auth_challenges WHERE token_hash=$1", [
            tokenHash,
          ]);
          return { outcome: "locked" as const };
        }

        let matchedMethod: "totp" | "recovery_code" | null = null;
        try {
          const env = JSON.parse(ch.encrypted_secret.toString("utf8")) as {
            encryptedPayload: string;
            encryptionIv: string;
            encryptionTag: string;
          };
          const decrypted = decryptProviderCredential(env);
          if (
            decrypted.totpSecret &&
            verifyTotpCode(decrypted.totpSecret, data.code)
          ) {
            matchedMethod = "totp";
          }
        } catch {
          // Fall through to recovery code check / failure path without leaking vault internals.
        }

        if (!matchedMethod) {
          const recHash = hash(data.code.trim().toUpperCase());
          const recUsed = await db.query(
            `UPDATE recovery_codes SET used_at=now()
             WHERE user_id=$1 AND code_hash=$2 AND used_at IS NULL
             RETURNING code_hash`,
            [userId, recHash],
          );
          if (recUsed.rowCount && recUsed.rowCount > 0) {
            matchedMethod = "recovery_code";
          }
        }

        if (!matchedMethod) {
          const nextAttempts = ch.attempts + 1;
          if (nextAttempts >= 5) {
            await db.query("DELETE FROM auth_challenges WHERE token_hash=$1", [
              tokenHash,
            ]);
            await audit(db, userId, "auth.mfa.locked", "user", userId);
            return { outcome: "locked" as const };
          }
          await db.query(
            "UPDATE auth_challenges SET attempts=$2 WHERE token_hash=$1",
            [tokenHash, nextAttempts],
          );
          await audit(db, userId, "auth.mfa.failed", "user", userId);
          return {
            outcome: "invalid" as const,
            remaining: 5 - nextAttempts,
          };
        }

        await db.query("DELETE FROM auth_challenges WHERE token_hash=$1", [
          tokenHash,
        ]);
        const secret = token();
        const sessionHash = hash(secret);
        const hasMfaVerifiedCol = Boolean(
          (
            await db.query(
              "SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='sessions' AND column_name='mfa_verified_at'",
            )
          ).rowCount,
        );
        if (hasMfaVerifiedCol) {
          await db.query(
            "INSERT INTO sessions(token_hash,user_id,expires_at,mfa_verified_at) VALUES($1,$2,now()+interval '7 days',now())",
            [sessionHash, userId],
          );
        } else {
          await db.query(
            "INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '7 days')",
            [sessionHash, userId],
          );
        }
        if (process.env.EMAIL_EVENTS_ENABLED === "true") {
          await queueRoutedEvent(db, {
            topic: "new_device_login",
            eventKey: buildNewDeviceEventKey(userId, sessionHash.slice(0, 16)),
            sourceId: userId,
          });
        }
        await audit(
          db,
          userId,
          matchedMethod === "recovery_code"
            ? "auth.mfa.verify_recovery"
            : "auth.mfa.verify",
          "user",
          userId,
        );
        return { outcome: "ok" as const, secret, method: matchedMethod };
      });

      if (verifyResult.outcome === "expired") {
        throw new HttpError(
          401,
          "MFA challenge expired. Please sign in again.",
        );
      }
      if (verifyResult.outcome === "locked") {
        throw new HttpError(
          429,
          "Too many failed MFA attempts. Challenge locked; please sign in again.",
        );
      }
      if (verifyResult.outcome === "invalid") {
        throw new HttpError(
          401,
          `Invalid authenticator or recovery code (${verifyResult.remaining} attempt(s) remaining).`,
        );
      }

      (await cookies()).set(sessionCookie, verifyResult.secret, cookieOptions);
      return Response.json({
        ok: true,
        mfaMethod: verifyResult.method,
        redirect: u.platform_role === "super_admin" ? "/admin" : "/app",
      });
    }
    if (action === "register-staff") {
      const data = z
        .object({
          name: z.string().min(2).max(100),
          email,
          password,
          token: z.string().length(64),
        })
        .parse(body);
      const secret = token();
      await transaction(null, async (db) => {
        const u = (
          await db.query(
            "INSERT INTO users(email,name,password_hash) VALUES($1,$2,$3) ON CONFLICT(email) DO NOTHING RETURNING id",
            [data.email, data.name, await passwordHash(data.password, 12)],
          )
        ).rows[0];
        if (!u)
          throw new HttpError(
            409,
            "Account exists. Sign in to accept this invitation.",
          );
        await db.query("SELECT set_config('app.user_id',$1,true)", [u.id]);
        const invitation = (
          await db.query(
            "SELECT * FROM stay_private.accept_staff_invitation($1,$2)",
            [hash(data.token), u.id],
          )
        ).rows[0];
        if (!invitation)
          throw new HttpError(
            400,
            "Invitation invalid, expired, or does not match this email",
          );
        await db.query(
          "INSERT INTO auth_identities(user_id,subject) VALUES($1,$2)",
          [u.id, data.email],
        );
        await db.query(
          "INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '7 days')",
          [hash(secret), u.id],
        );
        await audit(db, u.id, "staff.register", "user", u.id);
      });
      (await cookies()).set(sessionCookie, secret, cookieOptions);
      return Response.json({ ok: true, redirect: "/app" });
    }
    if (action === "register") {
      const data = registration.parse(body);
      const encrypted = await passwordHash(data.password, 12);
      const secret = token();
      await transaction(null, async (db) => {
        if (
          (await db.query("SELECT 1 FROM users WHERE email=$1", [data.email]))
            .rowCount
        )
          throw new HttpError(
            409,
            "Unable to register. Try signing in or resetting your password.",
          );
        const u = (
          await db.query(
            "INSERT INTO users(email,name,password_hash) VALUES($1,$2,$3) RETURNING id",
            [data.email, data.name, encrypted],
          )
        ).rows[0];
        await db.query("SELECT set_config('app.user_id',$1,true)", [u.id]);
        await db.query(
          "INSERT INTO auth_identities(user_id,subject) VALUES($1,$2)",
          [u.id, data.email],
        );
        const org = (
          await db.query(
            "INSERT INTO organizations(name,owner_id) VALUES($1,$2) RETURNING id",
            [data.propertyName, u.id],
          )
        ).rows[0];
        const property = { id: randomUUID() };
        await db.query(
          "INSERT INTO properties(id,organization_id,name,email) VALUES($1,$2,$3,$4)",
          [property.id, org.id, data.propertyName, data.email],
        );
        await db.query(
          "INSERT INTO memberships(property_id,user_id,role) VALUES($1,$2,'owner')",
          [property.id, u.id],
        );
        await db.query(
          "INSERT INTO subscriptions(property_id,plan_id,status,renews_at) SELECT $1,id,'trial',now()+trial_days*interval '1 day' FROM plans WHERE id='starter'",
          [property.id],
        );
        await db.query(
          "INSERT INTO leads(kind,name,email,property_name) VALUES('trial',$1,$2,$3)",
          [data.name, data.email, data.propertyName],
        );
        await db.query(
          "INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '7 days')",
          [hash(secret), u.id],
        );
        await queueVerification(db, u.id);
        await audit(db, u.id, "property.register", "property", property.id);
      });
      (await cookies()).set(sessionCookie, secret, cookieOptions);
      return Response.json({ ok: true, redirect: "/app/property" });
    }
    if (action === "reset-request") {
      const address = email.parse(body.email);
      const secret = token();
      await transaction(null, async (db) => {
        const u = (
          await db.query(
            "SELECT id FROM users WHERE email=$1 AND status='active' FOR UPDATE",
            [address],
          )
        ).rows[0];
        if (u) {
          await db.query(
            "DELETE FROM auth_tokens WHERE user_id=$1 AND purpose='reset'",
            [u.id],
          );
          await db.query(
            "INSERT INTO auth_tokens(token_hash,user_id,purpose,expires_at) VALUES($1,$2,'reset',now()+interval '30 minutes')",
            [hash(secret), u.id],
          );
          await enqueueEmail(db, {
            kind: "password_reset",
            recipient: address,
            link: accountLink("/reset-password", secret),
          });
        }
      });
      return Response.json({
        ok: true,
        message:
          "If the account exists, a reset email has been queued. Delivery requires the configured email worker.",
      });
    }
    if (action === "reset") {
      const data = z
        .object({ token: z.string().length(64), password })
        .parse(body);
      await transaction(null, async (db) => {
        const u = (
          await db.query(
            "DELETE FROM auth_tokens WHERE token_hash=$1 AND purpose='reset' AND expires_at>now() RETURNING user_id",
            [hash(data.token)],
          )
        ).rows[0];
        if (!u)
          throw new HttpError(
            400,
            "This reset link has expired or was already used",
          );
        await db.query("UPDATE users SET password_hash=$1 WHERE id=$2", [
          await passwordHash(data.password, 12),
          u.user_id,
        ]);
        await db.query("DELETE FROM sessions WHERE user_id=$1", [u.user_id]);
        const account = (
          await db.query("SELECT email FROM users WHERE id=$1", [u.user_id])
        ).rows[0];
        await enqueueEmail(db, {
          kind: "account_notification",
          recipient: account.email,
          event: "password_changed",
        });
        await audit(db, u.user_id, "auth.password_reset", "user", u.user_id);
      });
      return Response.json({ ok: true, redirect: "/login" });
    }
    if (action === "verify-request") {
      await transaction(self!.id, (db) => queueVerification(db, self!.id));
      return Response.json({
        ok: true,
        message:
          "Verification email queued if your address needs verification. Delivery has not been confirmed.",
      });
    }
    if (action === "verify-email") {
      const value = z.string().length(64).parse(body.token);
      await transaction(null, async (db) => {
        const record = (
          await db.query(
            "DELETE FROM auth_tokens t USING users u WHERE t.user_id=u.id AND u.status='active' AND t.token_hash=$1 AND t.purpose='verify' AND t.expires_at>now() RETURNING t.user_id",
            [hash(value)],
          )
        ).rows[0];
        if (!record)
          throw new HttpError(
            400,
            "Verification link invalid, expired or already used",
          );
        await db.query("UPDATE users SET email_verified_at=now() WHERE id=$1", [
          record.user_id,
        ]);
        await audit(
          db,
          record.user_id,
          "auth.email_verified",
          "user",
          record.user_id,
        );
      });
      return Response.json({
        ok: true,
        message: "Your email is verified. You can return to your workspace.",
      });
    }
    if (action === "revoke-session" || action === "revoke-sessions") {
      const id =
        action === "revoke-session" ? z.string().uuid().parse(body.id) : null;
      await transaction(self!.id, async (db) => {
        const changed = id
          ? await db.query("DELETE FROM sessions WHERE id=$1 AND user_id=$2", [
              id,
              self!.id,
            ])
          : await db.query("DELETE FROM sessions WHERE user_id=$1", [self!.id]);
        if (id && !changed.rowCount)
          throw new HttpError(404, "Session not found");
        await enqueueEmail(db, {
          kind: "account_notification",
          recipient: self!.email,
          event: "sessions_revoked",
        });
        await audit(db, self!.id, "auth.sessions_revoked", "user", self!.id);
      });
      if (!id) (await cookies()).delete(sessionCookie);
      return Response.json({
        ok: true,
        message: "Session access revoked.",
        ...(id ? {} : { redirect: "/login" }),
      });
    }
    if (action === "accept-invite") {
      const u = await actor();
      if (!u)
        throw new HttpError(401, "Sign in before accepting an invitation");
      const value = z.string().length(64).parse(body.token);
      await transaction(u.id, async (db) => {
        const invite = (
          await db.query(
            "SELECT * FROM stay_private.accept_staff_invitation($1,$2)",
            [hash(value), u.id],
          )
        ).rows[0];
        if (!invite) throw new HttpError(400, "Invitation invalid or expired");
        await audit(
          db,
          u.id,
          "staff.invitation_accepted",
          "property",
          invite.property_id,
        );
      });
      return Response.json({ ok: true, redirect: "/app" });
    }
    throw new HttpError(404, "Unknown action");
  } catch (e) {
    return responseError(e);
  }
}
