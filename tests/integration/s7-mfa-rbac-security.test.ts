import { test, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Pool, type PoolClient } from "pg";
import {
  computeTotpCode,
  enrollUserTotpMfa,
  upsertCustomRbacRole,
  verifyUserTotpMfa,
} from "../../lib/s6/enterprise-security-api-service";
import {
  canCustomRoleAccess,
  hash,
  propertyAccess,
  type Actor,
} from "../../lib/security";

const owner = new Pool({
  connectionString: process.env.TEST_DATABASE_OWNER_URL,
});
const app = new Pool({ connectionString: process.env.TEST_DATABASE_URL });

after(async () => {
  await owner.end();
  await app.end();
});

function makeActor(id: string, email: string): Actor {
  return {
    id,
    name: "S7 Security Actor",
    email,
    platform_role: "customer",
    status: "active",
    email_verified_at: new Date(),
  };
}

async function withActorTx<T>(
  actorId: string,
  fn: (db: PoolClient) => Promise<T>,
): Promise<T> {
  const db = await app.connect();
  try {
    await db.query("BEGIN");
    await db.query("SELECT set_config('app.user_id',$1,true)", [actorId]);
    const res = await fn(db);
    await db.query("COMMIT");
    return res;
  } catch (e) {
    await db.query("ROLLBACK");
    throw e;
  } finally {
    db.release();
  }
}

test("Stage S7-4 Security integration: custom RBAC enforcement, zero privilege escalation, tenant isolation, and MFA factor/challenge RLS", async () => {
  const suffix = randomUUID();
  const [ownerA, mgrA, staffA, ownerB, orgA, propA, orgB, propB] = Array.from(
    { length: 8 },
    () => randomUUID(),
  );

  await owner.query(
    `INSERT INTO users(id,email,name,password_hash,email_verified_at) VALUES
     ($1,$2,'Owner A','h',now()),
     ($3,$4,'Manager A','h',now()),
     ($5,$6,'Staff A','h',now()),
     ($7,$8,'Owner B','h',now())`,
    [
      ownerA,
      `s74-owner-a-${suffix}@test.invalid`,
      mgrA,
      `s74-mgr-a-${suffix}@test.invalid`,
      staffA,
      `s74-staff-a-${suffix}@test.invalid`,
      ownerB,
      `s74-owner-b-${suffix}@test.invalid`,
    ],
  );
  await owner.query(
    "INSERT INTO organizations(id,name,owner_id) VALUES($1,'Org A',$2),($3,'Org B',$4)",
    [orgA, ownerA, orgB, ownerB],
  );
  await owner.query(
    "INSERT INTO properties(id,organization_id,name,status) VALUES($1,$2,'Prop A','active'),($3,$4,'Prop B','active')",
    [propA, orgA, propB, orgB],
  );
  await owner.query(
    "INSERT INTO memberships(property_id,user_id,role) VALUES($1,$2,'owner'),($1,$3,'manager'),($1,$4,'staff'),($5,$6,'owner')",
    [propA, ownerA, mgrA, staffA, propB, ownerB],
  );

  const actorOwnerA = makeActor(ownerA, `s74-owner-a-${suffix}@test.invalid`);
  const actorMgrA = makeActor(mgrA, `s74-mgr-a-${suffix}@test.invalid`);
  const actorStaffA = makeActor(staffA, `s74-staff-a-${suffix}@test.invalid`);

  // 1. Create domain-restricted custom RBAC role for front-desk manager.
  const frontDeskRole = (await withActorTx(ownerA, (db) =>
    upsertCustomRbacRole(db, actorOwnerA, {
      propertyId: propA,
      roleCode: `fd_only_${suffix.slice(0, 6)}`,
      roleName: "Front Desk Restricted",
      baseRole: "manager",
      permissions: ["reservations.read", "reservations.write", "guests.read"],
    }),
  )) as { id: string };

  // Create overly broad custom role attempting to grant '*' to verify staff CANNOT escalate.
  const wildcardRole = (await withActorTx(ownerA, (db) =>
    upsertCustomRbacRole(db, actorOwnerA, {
      propertyId: propA,
      roleCode: `wild_${suffix.slice(0, 6)}`,
      roleName: "Wildcard Attempt",
      baseRole: "owner",
      permissions: ["*.*", "property.write", "staff.write"],
    }),
  )) as { id: string };

  // Assign custom roles via Owner A
  await withActorTx(ownerA, async (db) => {
    await db.query(
      "UPDATE memberships SET custom_role_id=$3 WHERE property_id=$1 AND user_id=$2",
      [propA, mgrA, frontDeskRole.id],
    );
    await db.query(
      "UPDATE memberships SET custom_role_id=$3 WHERE property_id=$1 AND user_id=$2",
      [propA, staffA, wildcardRole.id],
    );
  });

  // 2. Verify Manager A with frontDeskRole CAN write reservations and read guests,
  //    but is STRICTLY DENIED from writing rates, accounting, or staff.
  const resWrite = await withActorTx(mgrA, (db) =>
    propertyAccess(db, actorMgrA, propA, "property.write", "reservations"),
  );
  assert.equal(resWrite.customRole?.id, frontDeskRole.id);

  await withActorTx(mgrA, (db) =>
    propertyAccess(db, actorMgrA, propA, "property.read", "guests"),
  );

  await assert.rejects(
    withActorTx(mgrA, (db) =>
      propertyAccess(db, actorMgrA, propA, "property.write", "rate-plans"),
    ),
    /denies inventory\.write|denied/i,
  );
  await assert.rejects(
    withActorTx(mgrA, (db) =>
      propertyAccess(db, actorMgrA, propA, "property.write", "tax-invoices"),
    ),
    /denies accounting\.write|denied/i,
  );
  await assert.rejects(
    withActorTx(mgrA, (db) =>
      propertyAccess(db, actorMgrA, propA, "staff.write", "staff"),
    ),
    /Permission denied/i,
  );

  // 3. Privilege escalation protection: Staff A assigned wildcardRole STILL CANNOT gain property.write or staff.write!
  await assert.rejects(
    withActorTx(staffA, (db) =>
      propertyAccess(db, actorStaffA, propA, "property.write", "reservations"),
    ),
    /Permission denied/i,
  );
  await assert.rejects(
    withActorTx(staffA, (db) =>
      propertyAccess(db, actorStaffA, propA, "staff.write", "staff"),
    ),
    /Permission denied/i,
  );

  // Verify pure helper rejects inactive custom roles
  assert.equal(
    canCustomRoleAccess(
      "manager",
      {
        id: frontDeskRole.id,
        role_code: "fd",
        role_name: "FD",
        base_role: "manager",
        permissions: ["*"],
        is_active: false,
      },
      "property.read",
      "reservations",
    ).allowed,
    false,
  );

  // 4. Tenant isolation: Owner A cannot access Property B even with owner role on Property A.
  await assert.rejects(
    withActorTx(ownerA, (db) =>
      propertyAccess(db, actorOwnerA, propB, "property.read", "reservations"),
    ),
    /Property access unavailable/i,
  );

  // 5. TOTP MFA enrollment, verification, recovery codes, and self-only auth_challenges RLS.
  const enrolled = await withActorTx(ownerA, (db) =>
    enrollUserTotpMfa(db, actorOwnerA, propA),
  );
  assert.equal(enrolled.recoveryCodes.length, 8);

  const validCode = computeTotpCode(enrolled.secret);
  const verified = await withActorTx(ownerA, (db) =>
    verifyUserTotpMfa(db, actorOwnerA, {
      propertyId: propA,
      factorId: enrolled.factorId,
      code: validCode,
    }),
  );
  assert.equal(verified.verified, true);

  // Insert an auth_challenge as Owner A and verify Owner B CANNOT read or delete it under RLS!
  const challengeToken = `${ownerA}.${randomUUID()}${randomUUID()}`;
  const challengeHash = hash(challengeToken);
  await withActorTx(ownerA, async (db) => {
    await db.query(
      `INSERT INTO auth_challenges(token_hash,user_id,factor_id,attempts,expires_at)
       VALUES($1,$2,$3,0,now()+interval '5 minutes')`,
      [challengeHash, ownerA, enrolled.factorId],
    );
  });

  const foreignChallengeRead = await withActorTx(ownerB, async (db) => {
    const r = await db.query(
      "SELECT token_hash FROM auth_challenges WHERE token_hash=$1",
      [challengeHash],
    );
    return r.rowCount ?? 0;
  });
  assert.equal(foreignChallengeRead, 0);

  const foreignFactorRead = await withActorTx(ownerB, async (db) => {
    const r = await db.query("SELECT id FROM auth_factors WHERE user_id=$1", [
      ownerA,
    ]);
    return r.rowCount ?? 0;
  });
  assert.equal(foreignFactorRead, 0);

  // Owner A completes challenge & inserts MFA-verified session with mfa_verified_at stamped.
  const sessionToken = randomUUID() + randomUUID();
  const stampedSession = await withActorTx(ownerA, async (db) => {
    const del = await db.query(
      "DELETE FROM auth_challenges WHERE token_hash=$1 RETURNING factor_id",
      [challengeHash],
    );
    assert.equal(del.rowCount, 1);
    const ins = await db.query(
      "INSERT INTO sessions(token_hash,user_id,expires_at,mfa_verified_at) VALUES($1,$2,now()+interval '7 days',now()) RETURNING mfa_verified_at",
      [hash(sessionToken), ownerA],
    );
    return ins.rows[0];
  });
  assert.ok(stampedSession.mfa_verified_at);
});
