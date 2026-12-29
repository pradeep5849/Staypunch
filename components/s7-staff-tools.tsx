"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

type StaffMember = {
  user_id: string;
  name: string;
  email: string;
  role: string;
  custom_role_id?: string | null;
};

type CustomRole = {
  id: string;
  role_code: string;
  role_name: string;
  base_role: string;
};

type Invitation = {
  id: string;
  email: string;
  role: string;
  accepted_at: string | null;
  expires_at: string;
};

export function S7StaffManagementTools({
  propertyId,
  currentUserId,
  isOwner,
  staff,
  customRoles,
  invitations,
}: {
  propertyId: string;
  currentUserId: string;
  isOwner: boolean;
  staff: StaffMember[];
  customRoles: CustomRole[];
  invitations: Invitation[];
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; err: boolean } | null>(null);
  const [roleDrafts, setRoleDrafts] = useState<Record<string, string>>({});
  const [customDrafts, setCustomDrafts] = useState<Record<string, string>>({});

  async function saveMemberRole(member: StaffMember) {
    setBusy(true);
    setMsg(null);
    const nextRole = roleDrafts[member.user_id] ?? member.role;
    const nextCustom =
      customDrafts[member.user_id] !== undefined
        ? customDrafts[member.user_id] || null
        : (member.custom_role_id ?? null);
    const res = await fetch("/api/workspace/staff-update-role", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        propertyId,
        targetUserId: member.user_id,
        role: nextRole,
        customRoleId: nextCustom,
      }),
    });
    const json = await res.json().catch(() => ({}));
    setMsg({
      text: res.ok
        ? `Updated role for ${member.name}.`
        : (json.error ?? "Unable to update team member role."),
      err: !res.ok,
    });
    if (res.ok) router.refresh();
    setBusy(false);
  }

  async function removeMember(member: StaffMember) {
    setBusy(true);
    setMsg(null);
    const res = await fetch("/api/workspace/staff-remove", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        propertyId,
        targetUserId: member.user_id,
      }),
    });
    const json = await res.json().catch(() => ({}));
    setMsg({
      text: res.ok
        ? `Removed ${member.name} from property team.`
        : (json.error ?? "Unable to remove team member."),
      err: !res.ok,
    });
    if (res.ok) router.refresh();
    setBusy(false);
  }

  async function revokeInvite(invitationId: string, email: string) {
    setBusy(true);
    setMsg(null);
    const res = await fetch("/api/workspace/staff-revoke-invite", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ propertyId, invitationId }),
    });
    const json = await res.json().catch(() => ({}));
    setMsg({
      text: res.ok
        ? `Revoked pending invitation for ${email}.`
        : (json.error ?? "Unable to revoke invitation."),
      err: !res.ok,
    });
    if (res.ok) router.refresh();
    setBusy(false);
  }

  return (
    <section className="panel">
      <h2>Your team &amp; role permissions</h2>
      {msg && (
        <p
          className={msg.err ? "error" : "success"}
          role={msg.err ? "alert" : "status"}
        >
          {msg.text}
        </p>
      )}
      <div
        className="table-wrap"
        tabIndex={0}
        role="region"
        aria-label="Property team members and roles"
      >
        <table>
          <thead>
            <tr>
              <th>Team member</th>
              <th>Email</th>
              <th>Base Role</th>
              {isOwner && <th>Custom RBAC Role</th>}
              {isOwner && <th>Actions</th>}
            </tr>
          </thead>
          <tbody>
            {staff.map((s) => {
              const selectedRole = roleDrafts[s.user_id] ?? s.role;
              const selectedCustom =
                customDrafts[s.user_id] !== undefined
                  ? customDrafts[s.user_id]
                  : (s.custom_role_id ?? "");
              return (
                <tr key={s.user_id}>
                  <td>
                    {s.name}
                    {s.user_id === currentUserId ? " (You)" : ""}
                  </td>
                  <td>{s.email}</td>
                  <td>
                    {isOwner ? (
                      <select
                        aria-label={`Base role for ${s.name}`}
                        value={selectedRole}
                        onChange={(e) =>
                          setRoleDrafts((prev) => ({
                            ...prev,
                            [s.user_id]: e.target.value,
                          }))
                        }
                      >
                        <option value="owner">owner</option>
                        <option value="manager">manager</option>
                        <option value="staff">staff</option>
                      </select>
                    ) : (
                      <span className="badge teal">{s.role}</span>
                    )}
                  </td>
                  {isOwner && (
                    <td>
                      <select
                        aria-label={`Custom RBAC role for ${s.name}`}
                        value={selectedCustom}
                        onChange={(e) =>
                          setCustomDrafts((prev) => ({
                            ...prev,
                            [s.user_id]: e.target.value,
                          }))
                        }
                      >
                        <option value="">Standard base role</option>
                        {customRoles.map((cr) => (
                          <option key={cr.id} value={cr.id}>
                            {cr.role_name} ({cr.role_code})
                          </option>
                        ))}
                      </select>
                    </td>
                  )}
                  {isOwner && (
                    <td>
                      <div
                        style={{ display: "flex", gap: 6, flexWrap: "wrap" }}
                      >
                        <button
                          type="button"
                          className="button small-button"
                          disabled={busy}
                          onClick={() => saveMemberRole(s)}
                        >
                          Save role
                        </button>
                        {s.user_id !== currentUserId && (
                          <button
                            type="button"
                            className="button outline small-button"
                            disabled={busy}
                            onClick={() => removeMember(s)}
                          >
                            Remove
                          </button>
                        )}
                      </div>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <h3 style={{ marginTop: 18 }}>Invitations</h3>
      {invitations.length ? (
        <div
          className="table-wrap"
          tabIndex={0}
          role="region"
          aria-label="Staff invitations"
        >
          <table>
            <thead>
              <tr>
                <th>Email</th>
                <th>Role</th>
                <th>Status</th>
                {isOwner && <th>Action</th>}
              </tr>
            </thead>
            <tbody>
              {invitations.map((i) => {
                const status = i.accepted_at
                  ? "Accepted"
                  : new Date(i.expires_at) < new Date()
                    ? "Expired"
                    : "Pending";
                return (
                  <tr key={i.id}>
                    <td>{i.email}</td>
                    <td>{i.role}</td>
                    <td>{status}</td>
                    {isOwner && (
                      <td>
                        {!i.accepted_at ? (
                          <button
                            type="button"
                            className="button outline small-button"
                            disabled={busy}
                            onClick={() => revokeInvite(i.id, i.email)}
                          >
                            Revoke
                          </button>
                        ) : (
                          "—"
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="muted">No invitations yet.</p>
      )}
    </section>
  );
}
