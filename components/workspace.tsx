import Link from "next/link";
import type { ReactNode } from "react";
import { Brand } from "./ui";
import { Logout } from "./forms";
import { RuthAiChatPanel } from "./ruth-ai-chat-panel";
export function Workspace({
  admin = false,
  section,
  name,
  propertyQuery = "",
  children,
}: {
  admin?: boolean;
  section: string;
  name: string;
  propertyQuery?: string;
  children: ReactNode;
}) {
  const base = admin ? "/admin" : "/app";
  const querySuffix = !admin && propertyQuery ? propertyQuery : "";
  const links = admin
    ? [
        "Dashboard",
        "Properties",
        "Customers",
        "Subscriptions",
        "Plans",
        "Modules",
        "Leads",
        "Integrations",
        "Support",
        "Analytics",
        "Settings",
        "Audit",
      ]
    : [
        "Dashboard",
        "Property",
        "Rooms",
        "Inventory",
        "Rates",
        "Channels",
        "Reservations",
        "Guests",
        "Front Desk",
        "Housekeeping",
        "Maintenance",
        "Accounting",
        "Reports",
        "Revenue",
        "Messaging",
        "Growth",
        "POS",
        "Activities",
        "Banquets",
        "Enterprise",
        "Staff",
        "Subscription",
        "Modules",
        "Support",
        "Settings",
      ];
  const icons = [
    "◫",
    "⌂",
    "▦",
    "♧",
    "◷",
    "⇄",
    "▤",
    "◎",
    "⚑",
    "✦",
    "⚒",
    "⊞",
    "▥",
    "◇",
    "☷",
    "⌘",
    "◉",
    "⚙",
    "≡",
  ];
  return (
    <div className="workspace">
      <aside className="workspace-sidebar">
        <Brand />
        <div className="workspace-label">
          {admin ? "PLATFORM CONTROL" : "PROPERTY WORKSPACE"}
        </div>
        <nav aria-label={admin ? "Administration" : "Property navigation"}>
          {links.map((label, i) => {
            const slug = label.toLowerCase().replace(/\s+/g, "-");
            const href =
              i === 0
                ? `${base}${querySuffix}`
                : `${base}/${slug}${querySuffix}`;
            return (
              <Link
                key={label}
                className={section === slug ? "active" : ""}
                href={href}
              >
                <span className="nav-icon" aria-hidden="true">
                  {icons[i % icons.length]}
                </span>
                {admin && label === "Customers" ? "Users" : label}
                {label === "Modules" && <span className="nav-dot" />}
              </Link>
            );
          })}
        </nav>
        <div className="sidebar-foot">
          <div className="avatar">{name.slice(0, 1).toUpperCase()}</div>
          <div>
            <b>{name}</b>
            <small>{admin ? "Super administrator" : "Your workspace"}</small>
          </div>
        </div>
      </aside>
      <div className="workspace-body">
        <header className="workspace-header">
          <div>
            <span className="muted">{admin ? "Platform" : "Workspace"}</span>
            <span className="breadcrumb"> / {section}</span>
          </div>
          <div className="workspace-tools">
            <span className="badge teal">
              {admin ? "Super Admin" : "Hospitality Workspace"}
            </span>
            <Logout />
          </div>
        </header>
        <main className="workspace-main">{children}</main>
        {!admin && (
          <details
            style={{
              margin: "0 1.25rem 0.75rem",
              border: "1px solid #b9ce9d",
              borderRadius: "10px",
              background: "#edf2e3",
              padding: "0.5rem 0.85rem",
            }}
          >
            <summary
              style={{
                cursor: "pointer",
                fontWeight: 600,
                fontSize: "0.86rem",
              }}
            >
              Ruth AI · Text-only hotel assistant
            </summary>
            <RuthAiChatPanel />
          </details>
        )}
        <footer className="workspace-footer">
          StayPunch360 <span>Hospitality Operating Platform</span>
        </footer>
      </div>
    </div>
  );
}
