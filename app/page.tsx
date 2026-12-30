import Link from "next/link";
import { PublicHeader, Footer } from "../components/ui";
import { Preview } from "../components/preview";
import { LeadForm } from "../components/forms";
import { PublicIcon } from "../components/public-icons";
import { coreCapabilities, faqs, propertyTypes } from "../lib/catalogue";
import { modules } from "../lib/modules";
import { publicPlans } from "../lib/queries";

export const dynamic = "force-dynamic";

export default async function Home() {
  const plans = await publicPlans();

  const planSummaries = [
    {
      name: "Starter",
      tagline: "For independent hotels & homestays",
      highlights: [
        "Property setup, rooms & occupancy pricing",
        "Front desk, reservations & Guest CRM",
        "Direct booking engine & GST invoicing",
      ],
    },
    {
      name: "Premium",
      tagline: "For resorts & growing hospitality teams",
      featured: true,
      highlights: [
        "Everything in Starter plus housekeeping & maintenance",
        "Restaurant POS, QR dining, activities & banquets",
        "Revenue management, dynamic pricing & reports",
      ],
    },
    {
      name: "Enterprise",
      tagline: "For multi-property groups & portfolios",
      highlights: [
        "Multi-property management across countries & currencies",
        "Custom role permissions, MFA & audit history",
        "Central reservations & multi-currency owner rollups",
      ],
    },
  ];

  return (
    <>
      <PublicHeader />
      <main>
        <section className="hero pub-hero">
          <div className="hero-orbit" aria-hidden="true" />
          <div className="hero-copy pub-hero-copy">
            <p className="eyebrow">HOSPITALITY OPERATIONS PLATFORM</p>
            <h1>
              Less complexity.
              <br />
              More <em>exceptional stays.</em>
            </h1>
            <p className="hero-description">
              Manage front desk, direct bookings, inventory, occupancy rates,
              housekeeping, restaurant POS, guest CRM, GST accounting, and
              multi-property analytics from one unified workspace.
            </p>
            <div className="hero-actions">
              <Link href="/register" className="button">
                Register your property <span aria-hidden="true">›</span>
              </Link>
              <Link href="/login" className="button outline">
                Log in
              </Link>
              <Link href="/request-demo" className="text-link">
                Request a demo ›
              </Link>
            </div>
            <p className="hero-note">
              Built for hotels, resorts &amp; homestays <span>·</span>{" "}
              {modules.length} integrated modules <span>·</span> Multi-currency
              &amp; multi-timezone
            </p>
          </div>
          <aside
            className="pub-hero-highlights"
            aria-label="Platform highlights"
          >
            <div className="pub-highlight-item">
              <PublicIcon name="pms" />
              <div>
                <strong>One source of truth</strong>
                <p>
                  Reservations, rooms, folios, and inventory stay synchronized
                  across every department.
                </p>
              </div>
            </div>
            <div className="pub-highlight-item">
              <PublicIcon name="booking" />
              <div>
                <strong>Commission-free direct bookings</strong>
                <p>
                  Live availability, occupancy pricing, promo codes, and
                  embeddable checkout for your website.
                </p>
              </div>
            </div>
            <div className="pub-highlight-item">
              <PublicIcon name="multiproperty" />
              <div>
                <strong>Ready for global portfolios</strong>
                <p>
                  Independent timezones, currencies, tax rules, and role-based
                  staff access per property.
                </p>
              </div>
            </div>
          </aside>
        </section>

        <section className="preview-section" id="platform">
          <Preview />
          <div
            className="pub-property-grid"
            aria-label="Supported property types"
          >
            {propertyTypes.map((pt) => (
              <div className="pub-property-card" key={pt.title}>
                <PublicIcon name={pt.icon} />
                <div>
                  <h3>{pt.title}</h3>
                  <p>{pt.description}</p>
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="section pub-section" id="capabilities">
          <div className="section-heading">
            <div>
              <p className="eyebrow">COMPLETE HOSPITALITY SUITE</p>
              <h2>
                Every operation your property
                <br />
                relies on, working as one.
              </h2>
            </div>
            <p>
              Purpose-built tools for reservations, guest experience, F&amp;B,
              finance, and multi-property control—designed so teams spend less
              time switching screens and more time welcoming guests.
            </p>
          </div>

          <div className="pub-capability-grid">
            {coreCapabilities.map((cap) => (
              <Link
                href={cap.href}
                className="pub-capability-card"
                key={cap.title}
              >
                <div className="pub-cap-head">
                  <span className="pub-icon-wrap">
                    <PublicIcon name={cap.icon} />
                  </span>
                  <h3>{cap.title}</h3>
                </div>
                <p>{cap.description}</p>
                {cap.upcomingPartnerNote && (
                  <span className="pub-cap-note">
                    {cap.upcomingPartnerNote}
                  </span>
                )}
              </Link>
            ))}
            <Link
              href="/features"
              className="pub-capability-card pub-capability-cta"
            >
              <div className="pub-cap-head">
                <span className="pub-icon-wrap">
                  <PublicIcon name="integrations" />
                </span>
                <h3>Explore all {modules.length} modules</h3>
              </div>
              <p>
                See the complete directory across reservations, distribution,
                operations, finance, guest growth, and enterprise governance.
              </p>
              <span className="pub-cap-note">View full platform ›</span>
            </Link>
          </div>
        </section>

        <section className="dark-section pub-dark-section">
          <div>
            <p className="eyebrow">CONNECTED WORKFLOWS &amp; ECOSYSTEM</p>
            <h2>
              From first booking
              <br />
              to final invoice.
            </h2>
            <p>
              Run your core property operations today while preparing seamlessly
              for upcoming OTA, online payment, and guest messaging partner
              integrations—without vendor lock-in.
            </p>
            <div className="pub-dark-actions">
              <Link className="button light-button" href="/features">
                Explore all {modules.length} modules ›
              </Link>
              <Link className="pub-dark-link" href="/integrations">
                View upcoming integrations ›
              </Link>
            </div>
          </div>
          <div className="roadmap-list pub-pillar-list">
            {[
              [
                "Reservations & Direct Booking",
                "PMS · Front Desk · Central Reservations · Direct Booking Engine · Group Blocks",
                "Core Suite",
              ],
              [
                "Operations & Guest Experience",
                "Guest CRM · Housekeeping · Maintenance · Restaurant POS · Activities & Banquets",
                "Core Suite",
              ],
              [
                "Finance, Revenue & Multi-Property",
                "Inventory & Rates · Revenue Management · Accounting & GST · Multi-Property Analytics",
                "Core Suite",
              ],
              [
                "Partner Connectivity Rollout",
                "Booking.com · Expedia · Airbnb · Agoda · MakeMyTrip · Online Payments · WhatsApp",
                "Upcoming Integrations",
              ],
            ].map(([title, detail, tag]) => (
              <div key={title}>
                <div>
                  <h3>{title}</h3>
                  <p>{detail}</p>
                </div>
                <span className="pub-dark-pill">{tag}</span>
              </div>
            ))}
          </div>
        </section>

        <section className="section pub-section">
          <div className="section-heading">
            <div>
              <p className="eyebrow">FLEXIBLE PLANS</p>
              <h2>
                Plans built to match
                <br />
                your property’s scale.
              </h2>
            </div>
            <p>
              Whether you operate a boutique homestay or a multi-property
              hospitality group, start with the tools you need and expand as you
              grow.
            </p>
          </div>
          <div className="pricing-grid">
            {planSummaries.map((plan) => {
              const matched = plans?.find(
                (p) => p.id === plan.name.toLowerCase(),
              );
              const priceLabel =
                matched?.price_minor != null
                  ? new Intl.NumberFormat("en-IN", {
                      style: "currency",
                      currency: matched.currency,
                    }).format(Number(matched.price_minor) / 100)
                  : "Custom quote";
              return (
                <article
                  className={
                    plan.featured ? "price-card featured" : "price-card"
                  }
                  key={plan.name}
                >
                  {plan.featured && (
                    <span className="pub-plan-tag">MOST POPULAR</span>
                  )}
                  <h3>{plan.name}</h3>
                  <p>{plan.tagline}</p>
                  <strong>{priceLabel}</strong>
                  <ul className="pub-plan-list">
                    {plan.highlights.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                  <Link
                    href="/pricing"
                    className={plan.featured ? "button" : "button outline"}
                  >
                    Compare plans ›
                  </Link>
                </article>
              );
            })}
          </div>
        </section>

        <section className="section faq-section pub-section">
          <div>
            <p className="eyebrow">FREQUENTLY ASKED QUESTIONS</p>
            <h2>
              Clear answers for
              <br />
              hospitality teams.
            </h2>
            <p className="muted small" style={{ maxWidth: 320 }}>
              Learn how StayPunch360 supports daily hotel operations,
              multi-property portfolios, and upcoming partner integrations.
            </p>
            <Link href="/faq" className="text-link">
              View all FAQs ›
            </Link>
          </div>
          <div>
            {faqs.slice(0, 5).map(([q, a]) => (
              <details key={q}>
                <summary>
                  {q}
                  <span aria-hidden="true">+</span>
                </summary>
                <p>{a}</p>
              </details>
            ))}
          </div>
        </section>

        <section className="demo-section" id="demo">
          <div>
            <p className="eyebrow">GET STARTED WITH STAYPUNCH360</p>
            <h2>
              Bring clarity to every stay
              <br />
              across your property.
            </h2>
            <p>
              Create your property workspace right away or book a walkthrough
              with our hospitality specialists to see how StayPunch360 fits your
              operations.
            </p>
            <div className="hero-actions" style={{ marginTop: 22 }}>
              <Link href="/register" className="button">
                Register your property ›
              </Link>
              <Link href="/login" className="text-link">
                Already have an account? Log in ›
              </Link>
            </div>
            <div className="demo-mark" aria-hidden="true">
              stay well.
              <br />
              <em>operate better.</em>
            </div>
          </div>
          <div className="panel">
            <h3>Request a personal walkthrough</h3>
            <LeadForm />
          </div>
        </section>
      </main>
      <Footer />
    </>
  );
}
