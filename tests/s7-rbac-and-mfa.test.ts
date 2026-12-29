import { test } from "node:test";
import assert from "node:assert/strict";
import { canCustomRoleAccess, resolveResourceDomain } from "../lib/security";

test("S7-4 custom RBAC matrix enforces domain restrictions and blocks privilege escalation above base role", () => {
  assert.equal(resolveResourceDomain("reservations-modify"), "reservations");
  assert.equal(resolveResourceDomain("rate-plans"), "inventory");
  assert.equal(resolveResourceDomain("tax-invoice-detail"), "accounting");
  assert.equal(resolveResourceDomain("pos-folio-post"), "pos");
  assert.equal(resolveResourceDomain("staff-update-role"), "staff");

  const frontDeskRole = {
    id: "00000000-0000-4000-8000-000000000001",
    role_code: "front_desk",
    role_name: "Front Desk",
    base_role: "manager",
    permissions: ["reservations.read", "reservations.write", "guests.read"],
    is_active: true,
  };

  assert.equal(
    canCustomRoleAccess(
      "manager",
      frontDeskRole,
      "property.write",
      "reservations",
    ).allowed,
    true,
  );
  assert.equal(
    canCustomRoleAccess("manager", frontDeskRole, "property.read", "guests")
      .allowed,
    true,
  );
  assert.equal(
    canCustomRoleAccess("manager", frontDeskRole, "property.write", "guests")
      .allowed,
    false,
  );
  assert.equal(
    canCustomRoleAccess(
      "manager",
      frontDeskRole,
      "property.write",
      "rate-plans",
    ).allowed,
    false,
  );
  assert.equal(
    canCustomRoleAccess("manager", frontDeskRole, "staff.write", "staff")
      .allowed,
    false,
  );

  // Staff assigned an owner-ceiling wildcard custom role MUST STILL BE BLOCKED from property.write and staff.write
  const wildcardOwnerRole = {
    id: "00000000-0000-4000-8000-000000000002",
    role_code: "wild",
    role_name: "Wildcard",
    base_role: "owner",
    permissions: ["*.*", "property.write", "staff.write"],
    is_active: true,
  };
  assert.equal(
    canCustomRoleAccess(
      "staff",
      wildcardOwnerRole,
      "property.write",
      "reservations",
    ).allowed,
    false,
  );
  assert.equal(
    canCustomRoleAccess("staff", wildcardOwnerRole, "staff.write", "staff")
      .allowed,
    false,
  );
  assert.equal(
    canCustomRoleAccess(
      "staff",
      wildcardOwnerRole,
      "support.write",
      "guest-requests",
    ).allowed,
    true,
  );

  // Inactive custom role fails closed
  assert.equal(
    canCustomRoleAccess(
      "owner",
      { ...wildcardOwnerRole, is_active: false },
      "property.read",
      "reservations",
    ).allowed,
    false,
  );
});
