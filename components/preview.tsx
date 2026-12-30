"use client";
import { useState } from "react";

const PREVIEW_TABS = ["Overview", "Property", "Rooms", "Modules"] as const;
type PreviewTab = (typeof PREVIEW_TABS)[number];

export function Preview() {
  const [tab, setTab] = useState<PreviewTab>("Overview");

  return (
    <div className="product-preview" aria-label="StayPunch360 workspace tour">
      <div className="preview-top">
        <span className="preview-dots" aria-hidden="true">
          ● ● ●
        </span>
        <span className="preview-url">StayPunch360 · Property Workspace</span>
        <span className="preview-tag">All-in-One Hospitality Suite</span>
      </div>
      <div className="preview-body">
        <aside aria-label="Workspace tour sections">
          <b>PROPERTY WORKSPACE</b>
          {PREVIEW_TABS.map((t) => (
            <button
              key={t}
              type="button"
              className={t === tab ? "selected" : ""}
              onClick={() => setTab(t)}
            >
              {t}
            </button>
          ))}
          <span className="preview-bottom">
            All your properties.
            <br />
            One clear picture.
          </span>
        </aside>
        <div className="preview-main">
          <div className="preview-heading">
            <div>
              <small>UNIFIED OPERATIONS</small>
              <h3>
                {tab === "Overview"
                  ? "A calmer way to manage every stay."
                  : tab === "Property"
                    ? "Your property profile, organized."
                    : tab === "Rooms"
                      ? "Give every room a place"
                      : "39 integrated hospitality modules."}
              </h3>
            </div>
          </div>

          {tab === "Overview" ? (
            <>
              <div className="preview-stats">
                <div>
                  <small>Front Desk &amp; PMS</small>
                  <strong>Unified Folio</strong>
                  <span>Arrivals, room moves &amp; night audit</span>
                </div>
                <div>
                  <small>Direct Booking Engine</small>
                  <strong>Commission-Free</strong>
                  <span>Live availability &amp; 15-min holds</span>
                </div>
                <div>
                  <small>Multi-Property Suite</small>
                  <strong>39 Modules</strong>
                  <span>Multi-currency &amp; role-based access</span>
                </div>
              </div>
              <div className="preview-chart">
                <div>
                  <b>Connected daily hospitality workflow</b>
                  <p>
                    Sync reservations, occupancy rates, housekeeping turns,
                    restaurant POS, and GST folios in real time.
                  </p>
                  <div className="chart-bars" aria-hidden="true">
                    {[36, 48, 42, 62, 54, 74, 68, 86, 78, 94, 88, 104].map(
                      (h, i) => (
                        <i style={{ height: h }} key={i} />
                      ),
                    )}
                  </div>
                </div>
                <div className="preview-checklist">
                  <b>Daily operations flow</b>
                  <p>✓ Property profile, rooms &amp; tax rules</p>
                  <p>✓ Occupancy &amp; seasonal rate plans</p>
                  <p>✓ Direct booking &amp; front desk check-in</p>
                  <p>✓ POS charges, GST invoice &amp; reports</p>
                </div>
              </div>
            </>
          ) : tab === "Property" ? (
            <div className="preview-detail">
              <h3>A home for every property detail</h3>
              <p>
                Manage multi-property portfolios, photos, amenities,
                cancellation policies, tax jurisdictions, currencies, and local
                timezones from a single profile.
              </p>
              <div className="preview-pillars">
                <span>Multi-property switcher</span>
                <span>Global currencies &amp; timezones</span>
                <span>Photos &amp; guest policies</span>
              </div>
            </div>
          ) : tab === "Rooms" ? (
            <div className="preview-detail">
              <h3>Every room, cottage, villa, and bed accounted for</h3>
              <p>
                Configure room categories, physical room numbers, occupancy age
                bands, extra beds, and shared-inventory exclusivity to prevent
                double bookings.
              </p>
              <div className="preview-pillars">
                <span>Pooled &amp; physical rooms</span>
                <span>Whole-villa exclusivity</span>
                <span>Per-room &amp; per-person rates</span>
              </div>
            </div>
          ) : (
            <div className="preview-detail">
              <h3>Built to grow with your hospitality team</h3>
              <p>
                Run PMS, Direct Booking Engine, Inventory, Revenue, Guest CRM,
                Housekeeping, Restaurant POS, Activities, Banquets, Accounting
                &amp; GST, and Analytics together—with upcoming OTA, payment,
                and messaging partner integrations.
              </p>
              <div className="preview-pillars">
                <span>Operations &amp; F&amp;B POS</span>
                <span>GST Accounting &amp; Reports</span>
                <span>Role-based staff access</span>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
