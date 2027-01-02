import Link from "next/link";
import type { ReactNode } from "react";
import { Brand } from "./ui";
import { Logout } from "./forms";
import { modules } from "../lib/modules";
import { getModuleVisibility } from "../lib/module-visibility";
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
        <details className="roadmap-navigation">
          <summary>Module directory</summary>
          <nav aria-label="Platform modules">
            {[...new Set(modules.map((module) => module.group))].map(
              (group) => (
                <details key={group}>
                  <summary>{group}</summary>
                  {modules
                    .filter((module) => module.group === group)
                    .map((module) => {
                      const vis = getModuleVisibility(module.id);
                      const href = admin
                        ? `${base}/modules${querySuffix}#${module.id}`
                        : `${vis.workspacePath}${querySuffix}`;
                      return (
                        <Link
                          key={module.id}
                          href={href}
                          title={
                            vis.externalIntegrationNote ??
                            vis.implementedSummary
                          }
                        >
                          <span>{module.name}</span>
                          <small>
                            {vis.externalIntegrationDisabled
                              ? "Config"
                              : "Active"}
                          </small>
                        </Link>
                      );
                    })}
                </details>
              ),
            )}
          </nav>
        </details>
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
        <footer className="workspace-footer">
          StayPunch360 <span>Hospitality Operating Platform</span>
        </footer>
      </div>
    </div>
  );
}
