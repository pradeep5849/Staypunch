import { test, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Pool, type PoolClient } from "pg";
import { upsertCustomRbacRole } from "../../lib/s6/enterprise-security-api-service";
import { propertyAccess, type Actor } from "../../lib/security";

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
    name: "S7 Staff Test Actor",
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

test("Stage S7-3 PostgreSQL RLS integration: owner-only staff role editing, custom RBAC assignment, staff removal, and invite revocation", async () => {
  const suffix = randomUUID();
  const [ownerId, mgrId, staffId, otherOwnerId, orgA, propA, orgB, propB] =
    Array.from({ length: 8 }, () => randomUUID());

  await owner.query(
    `INSERT INTO users(id,email,name,password_hash,email_verified_at) VALUES
     ($1,$2,'Owner A','h',now()),
     ($3,$4,'Manager A','h',now()),
     ($5,$6,'Staff A','h',now()),
     ($7,$8,'Owner B','h',now())`,
    [
      ownerId,
      `s73-owner-${suffix}@test.invalid`,
      mgrId,
      `s73-mgr-${suffix}@test.invalid`,
      staffId,
      `s73-staff-${suffix}@test.invalid`,
      otherOwnerId,
      `s73-other-${suffix}@test.invalid`,
    ],
  );
  await owner.query(
    "INSERT INTO organizations(id,name,owner_id) VALUES($1,'Org A',$2),($3,'Org B',$4)",
    [orgA, ownerId, orgB, otherOwnerId],
  );
  await owner.query(
    "INSERT INTO properties(id,organization_id,name,status) VALUES($1,$2,'Prop A','active'),($3,$4,'Prop B','active')",
    [propA, orgA, propB, orgB],
  );
  await owner.query(
    "INSERT INTO memberships(property_id,user_id,role) VALUES($1,$2,'owner'),($1,$3,'manager'),($1,$4,'staff'),($5,$6,'owner')",
    [propA, ownerId, mgrId, staffId, propB, otherOwnerId],
  );

  // Create custom RBAC role in Prop A and another in Prop B
  const ownerActor = makeActor(ownerId, `s73-owner-${suffix}@test.invalid`);
  const otherOwnerActor = makeActor(
    otherOwnerId,
    `s73-other-${suffix}@test.invalid`,
  );

  const frontDeskRole = (await withActorTx(ownerId, (db) =>
    upsertCustomRbacRole(db, ownerActor, {
      propertyId: propA,
      roleCode: `FD_LEAD_${suffix.slice(0, 6).toUpperCase()}`,
      roleName: "Front Desk Lead",
      baseRole: "manager",
      permissions: ["reservations.read", "reservations.write", "guests.read"],
    }),
  )) as { id: string };
  const foreignRole = (await withActorTx(otherOwnerId, (db) =>
    upsertCustomRbacRole(db, otherOwnerActor, {
      propertyId: propB,
      roleCode: `EXT_ROLE_${suffix.slice(0, 6).toUpperCase()}`,
      roleName: "Foreign Role",
      baseRole: "manager",
      permissions: ["reservations.read"],
    }),
  )) as { id: string };

  // 1. Non-owner (manager) CANNOT update memberships under PostgreSQL RLS (0 rows affected).
  const mgrUpdateCount = await withActorTx(mgrId, async (db) => {
    const r = await db.query(
      "UPDATE memberships SET role='owner' WHERE property_id=$1 AND user_id=$2",
      [propA, staffId],
    );
    return r.rowCount ?? 0;
  });
  assert.equal(mgrUpdateCount, 0);

  // 2. Non-owner (manager) CANNOT delete memberships under PostgreSQL RLS (0 rows affected).
  const mgrDeleteCount = await withActorTx(mgrId, async (db) => {
    const r = await db.query(
      "DELETE FROM memberships WHERE property_id=$1 AND user_id=$2",
      [propA, staffId],
    );
    return r.rowCount ?? 0;
  });
  assert.equal(mgrDeleteCount, 0);

  // 3. Cross-tenant owner B CANNOT modify memberships in Prop A under PostgreSQL RLS.
  const foreignUpdateCount = await withActorTx(otherOwnerId, async (db) => {
    const r = await db.query(
      "UPDATE memberships SET role='staff' WHERE property_id=$1 AND user_id=$2",
      [propA, mgrId],
    );
    return r.rowCount ?? 0;
  });
  assert.equal(foreignUpdateCount, 0);

  // 4. Owner A CAN update staff base role and assign Prop A's custom_role_id.
  const ownerUpdated = await withActorTx(ownerId, async (db) => {
    // Verify foreign role is invisible under RLS for Prop A owner
    const foreignCheck = await db.query(
      "SELECT id FROM custom_rbac_roles WHERE id=$1 AND property_id=$2",
      [foreignRole.id, propA],
    );
    assert.equal(foreignCheck.rowCount, 0);

    const r = await db.query(
      "UPDATE memberships SET role='manager', custom_role_id=$3 WHERE property_id=$1 AND user_id=$2 RETURNING role, custom_role_id",
      [propA, staffId, frontDeskRole.id],
    );
    return r.rows[0];
  });
  assert.equal(ownerUpdated.role, "manager");
  assert.equal(ownerUpdated.custom_role_id, frontDeskRole.id);

  // 5. Pending staff invitation: cross-tenant owner B blocked by RLS, manager blocked by staff.write RBAC, owner A succeeds.
  const inviteId = randomUUID();
  await owner.query(
    `INSERT INTO staff_invitations(id,property_id,email,role,token_hash,invited_by,expires_at)
     VALUES($1,$2,$3,'staff',$4,$5,now() + interval '7 days')`,
    [
      inviteId,
      propA,
      `invite-${suffix}@test.invalid`,
      `hash-${suffix}`,
      ownerId,
    ],
  );

  const foreignInviteDel = await withActorTx(otherOwnerId, async (db) => {
    const r = await db.query(
      "DELETE FROM staff_invitations WHERE id=$1 AND property_id=$2",
      [inviteId, propA],
    );
    return r.rowCount ?? 0;
  });
  assert.equal(foreignInviteDel, 0);

  await assert.rejects(
    withActorTx(mgrId, (db) =>
      propertyAccess(
        db,
        makeActor(mgrId, `s73-mgr-${suffix}@test.invalid`),
        propA,
        "staff.write",
      ),
    ),
    /permission|Forbidden|403/i,
  );

  const ownerInviteDel = await withActorTx(ownerId, async (db) => {
    await propertyAccess(db, ownerActor, propA, "staff.write");
    const r = await db.query(
      "DELETE FROM staff_invitations WHERE id=$1 AND property_id=$2",
      [inviteId, propA],
    );
    return r.rowCount ?? 0;
  });
  assert.equal(ownerInviteDel, 1);

  // 6. Owner A CAN remove a non-owner staff member via RLS.
  const ownerMemberDel = await withActorTx(ownerId, async (db) => {
    const r = await db.query(
      "DELETE FROM memberships WHERE property_id=$1 AND user_id=$2",
      [propA, staffId],
    );
    return r.rowCount ?? 0;
  });
  assert.equal(ownerMemberDel, 1);
});
