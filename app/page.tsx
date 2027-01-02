import Link from "next/link";
import { PublicHeader, Footer } from "../components/ui";
import { Preview } from "../components/preview";
import { LeadForm } from "../components/forms";
import { PublicIcon } from "../components/public-icons";
import {
  coreCapabilities,
  faqs,
  propertyTypes,
  planSummaries,
} from "../lib/catalogue";
import { modules } from "../lib/modules";
import { publicPlans } from "../lib/queries";

export const dynamic = "force-dynamic";

export const metadata = {
  alternates: { canonical: "https://staypunch360.com/" },
};
export default async function Home() {
  const plans = await publicPlans();

  return (
    <>
      <PublicHeader />
      <main>
        <section className="hotel-hero" id="platform">
          <div>
            <p className="eyebrow">HOTEL MANAGEMENT SOFTWARE</p>
            <h1>
              Know your rooms.
              <br />
              <em>Own your day.</em>
            </h1>
            <p className="hotel-intro">
              See what’s open, who’s arriving and which rooms need attention.
              Run reservations, rates, housekeeping and billing from one place.
            </p>
            <div className="hero-actions">
              <Link className="button" href="/register">
                Register your property →
              </Link>
              <Link className="button outline" href="/request-demo">
                Request demo
              </Link>
            </div>
            <p className="small muted">
              No payment details required.{" "}
              <Link className="text-link" href="/login">
                Log in
              </Link>
            </p>
          </div>
          <Preview />
        </section>
        <section className="hotel-types">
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
                Tools for every
                <br />
                part of a stay.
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
            <p className="eyebrow">GETTING STARTED</p>
            <h2>From your first room to your first arrival.</h2>
            <p>
              Keep your existing listings. Ask us to check channel eligibility
              and account requirements for your property.
            </p>
            <div className="pub-dark-actions">
              <Link className="button light-button" href="/features">
                Explore all {modules.length} modules ›
              </Link>
              <Link className="pub-dark-link" href="/integrations">
                View integrations ›
              </Link>
            </div>
          </div>
          <div className="roadmap-list pub-pillar-list">
            {[
              [
                "Register your property",
                "Create an owner account and invite your team.",
                "01",
              ],
              [
                "Set up rooms and rates",
                "Add room types, occupancy prices, taxes and meal plans.",
                "02",
              ],
              [
                "Connect existing OTA listings",
                "Match rooms and rates to each listing. Confirm approval before enabling a connection.",
                "03",
              ],
              [
                "Run the day",
                "Check arrivals, assign rooms, post charges and review daily reports.",
                "04",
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
              multi-property portfolios, and partner integrations.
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
