"use client";
import { useState } from "react";
export function Preview() {
  const [tab, setTab] = useState("Overview");
  return (
    <div className="product-preview">
      <div className="preview-top">
        <span className="preview-dots">● ● ●</span>
        <span>StayPunch360 · Product concept</span>
        <span className="badge">Illustrative mockup</span>
      </div>
      <div className="preview-body">
        <aside>
          <b>YOUR WORKSPACE</b>
          {["Overview", "Property", "Rooms", "Modules"].map((t) => (
            <button
              key={t}
              className={t === tab ? "selected" : ""}
              onClick={() => setTab(t)}
            >
              {t}
            </button>
          ))}
          <span className="preview-bottom">
            ◈ All your properties.
            <br />
            One clear picture.
          </span>
        </aside>
        <div className="preview-main">
          <div className="preview-heading">
            <div>
              <small>WORKSPACE PREVIEW</small>
              <h3>
                {tab === "Overview"
                  ? "A calmer way to manage."
                  : `${tab}, beautifully organized.`}
              </h3>
            </div>
            <span>◌</span>
          </div>
          {tab === "Overview" ? (
            <>
              <div className="preview-stats">
                {["Property setup", "Team access", "Platform modules"].map(
                  (s, i) => (
                    <div key={s}>
                      <small>{s}</small>
                      <strong>
                        {["Get started", "Role-based", "39 Modules"][i]}
                      </strong>
                      <span>Connected workspace</span>
                    </div>
                  ),
                )}
              </div>
              <div className="preview-chart">
                <div>
                  <b>Your next chapter starts here</b>
                  <p>
                    Set up your property. Bring your team together.
                    <br />
                    Manage stays, rates, inventory, POS and accounting.
                  </p>
                  <div className="chart-bars">
                    {[32, 45, 38, 61, 48, 72, 64, 85, 76, 95, 89, 110].map(
                      (h, i) => (
                        <i style={{ height: h }} key={i} />
                      ),
                    )}
                  </div>
                </div>
                <div className="preview-checklist">
                  <b>Property readiness</b>
                  <p>✓ Property profile</p>
                  <p>✓ Room type structure</p>
                  <p>○ Invite your team</p>
                  <p>○ Open workspace modules</p>
                </div>
              </div>
            </>
          ) : (
            <div className="preview-detail">
              <span className="large-icon">
                {tab === "Property" ? "⌂" : tab === "Rooms" ? "▦" : "◇"}
              </span>
              <h3>
                {tab === "Property"
                  ? "A home for every detail"
                  : tab === "Rooms"
                    ? "Give every room a place"
                    : "All 39 modules in one workspace"}
              </h3>
              <p>
                {tab === "Property"
                  ? "Contacts, amenities, photos, policies and global timezone/currency settings."
                  : tab === "Rooms"
                    ? "Configure room categories, physical units and shared-inventory exclusivity."
                    : "Core hospitality modules are active; live external OTA, payment and messaging connections stay disabled until certified."}
              </p>
              <span className="badge">
                Product concept · no real business data
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
