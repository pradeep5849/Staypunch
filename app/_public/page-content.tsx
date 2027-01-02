import { origin } from "../../lib/public-routes";
import Link from "next/link";
import { PublicHeader, Footer, PageTitle } from "../../components/ui";
import { LeadForm } from "../../components/forms";
import {
  pages,
  planSummaries,
  faqs,
  integrationGroups,
  publicModuleDescriptions,
} from "../../lib/catalogue";
import { modules } from "../../lib/modules";
import { publicPlans } from "../../lib/queries";

const MODULE_GROUPS = Array.from(new Set(modules.map((m) => m.group)));
function copy(slug: string) {
  const data = pages[slug];
  const title =
    data?.title ??
    {
      faq: "Frequently asked questions.",
      pricing: "Flexible plans for every property.",
      contact: "Let’s talk about your property.",
      "request-demo": "See StayPunch360 in action.",
      "free-trial": "Start setting up your property.",
    }[slug] ??
    "StayPunch360";

  const intro =
    data?.intro ??
    {
      faq: "Straightforward answers about StayPunch360 capabilities, onboarding, multi-property management, and partner integrations.",
      pricing:
        "Choose a plan tailored to your property size and operational needs—with guided onboarding and no payment details required to register.",
      contact:
        "Have questions about onboarding, multi-property operations, or partner integrations? Send us a note and our team will reply.",
      "request-demo":
        "Tell us about your hotel, resort, or homestay and we’ll tailor a walkthrough around your daily workflows.",
      "free-trial":
        "Create your StayPunch360 account to configure your property profile, rooms, rates, and operations.",
    }[slug] ??
    "Modern hospitality software for hotels, resorts, and homestays.";

  return { title, intro };
}
export function publicMetadata(slug: string) {
  const { intro } = copy(slug);
  return {
    title:
      (pages[slug]?.eyebrow ??
        {
          faq: "Frequently asked questions",
          pricing: "Hotel software pricing",
          contact: "Contact us",
          "request-demo": "Request a demo",
          "free-trial": "Get started",
        }[slug] ??
        "Hotel management") + " | StayPunch360",
    description: intro,
    alternates: { canonical: origin + "/" + slug },
  };
}
export async function PublicPage({ slug }: { slug: string }) {
  const data = Object.hasOwn(pages, slug) ? pages[slug] : undefined;

  const { title, intro } = copy(slug);
  return (
    <>
      <PublicHeader />
      <main className="public-page">
        <PageTitle
          eyebrow={data?.eyebrow ?? "STAYPUNCH360"}
          title={title}
          description={intro}
        />

        {data && data.points.length > 0 && (
          <div
            className={
              data.points.length === 1
                ? "pub-point-grid single"
                : "pub-point-grid"
            }
          >
            {data.points.map((point) => (
              <article className="pub-point-card" key={point.title}>
                <h3>{point.title}</h3>
                <p>{point.description}</p>
              </article>
            ))}
          </div>
        )}

        {[
          "channel-manager",
          "revenue-management",
          "hotel-operations",
          "booking-engine",
          "property-management-system",
          "about",
        ].includes(slug) && (
          <nav className="directory" aria-label="Explore the platform">
            <Link href="/features">All modules →</Link>
            <Link href="/integrations">Integration options →</Link>
            <Link href="/pricing">Compare plans →</Link>
          </nav>
        )}
        {slug === "features" && (
          <section className="section compact">
            <div className="pub-suite-header">
              <div>
                <p className="eyebrow">COMPLETE MODULE DIRECTORY</p>
                <h2>All {modules.length} hospitality modules</h2>
              </div>
              <p className="muted small">
                Organized by department so front desk, revenue, operations,
                finance, and leadership teams share one unified system.
              </p>
            </div>
            <nav className="directory" aria-label="Module departments">
              {MODULE_GROUPS.map((group) => (
                <a href={"#" + group} key={group}>
                  {group}
                </a>
              ))}
            </nav>
            {MODULE_GROUPS.map((group) => {
              const groupModules = modules.filter((m) => m.group === group);
              if (groupModules.length === 0) return null;
              return (
                <div className="pub-module-group" id={group} key={group}>
                  <h3 className="pub-module-group-title">
                    {group} <span>({groupModules.length})</span>
                  </h3>
                  <div className="pub-module-grid">
                    {groupModules.map((m) => {
                      const pub = publicModuleDescriptions[m.id];
                      return (
                        <article className="pub-module-card" key={m.id}>
                          <h4>{m.name}</h4>
                          <p>
                            {pub?.summary ??
                              `Manage ${m.name.toLowerCase()} workflows inside StayPunch360.`}
                          </p>
                        </article>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </section>
        )}

        {slug === "integrations" && (
          <section className="section compact">
            <nav className="directory" aria-label="Integration categories">
              {integrationGroups.map((group, i) => (
                <a key={group.title} href={"#category-" + i}>
                  {group.title}
                </a>
              ))}
            </nav>
            <div className="pub-integrations-stack">
              {integrationGroups.map((group, i) => (
                <div
                  className="pub-integration-group"
                  id={"category-" + i}
                  key={group.title}
                >
                  <div className="pub-integration-head">
                    <h2>{group.title}</h2>
                    <p className="muted">{group.subtitle}</p>
                  </div>
                  <div className="pub-point-grid">
                    {group.items.map((item) => (
                      <article className="pub-point-card" key={item.name}>
                        <div className="pub-integration-row">
                          <h3>{item.name}</h3>
                        </div>
                        <p>{item.detail}</p>
                      </article>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {slug === "faq" && (
          <div className="pub-faq-list">
            {faqs.map(([q, a]) => (
              <details key={q}>
                <summary>
                  {q}
                  <span aria-hidden="true">+</span>
                </summary>
                <p>{a}</p>
              </details>
            ))}
          </div>
        )}

        {slug === "pricing" && (
          <>
            <div
              className="pricing-grid plan-picker"
              role="group"
              aria-label="Select a plan"
            >
              {(
                (await publicPlans()) ??
                ["Starter", "Premium", "Enterprise"].map((name) => ({
                  id: name.toLowerCase(),
                  name,
                  price_minor: null,
                  currency: "INR",
                  trial_days: null,
                  features: [],
                }))
              ).map((p) => (
                <article className="price-card featured" key={p.id}>
                  <input
                    type="radio"
                    name="pricing-plan"
                    value={p.id}
                    aria-label={p.name}
                  />
                  <h2>{p.name}</h2>
                  <strong>
                    {p.price_minor === null
                      ? "Custom quote"
                      : new Intl.NumberFormat("en-IN", {
                          style: "currency",
                          currency: p.currency,
                        }).format(Number(p.price_minor) / 100)}
                  </strong>
                  <p>
                    {p.price_minor === null
                      ? "Tailored to your room count and property portfolio"
                      : "Contact our team for annual or multi-property billing terms"}
                  </p>
                  {!p.features.length && (
                    <ul className="pub-plan-list">
                      {planSummaries
                        .find((plan) => plan.name === p.name)
                        ?.highlights.map((item) => (
                          <li key={item}>{item}</li>
                        ))}
                    </ul>
                  )}
                  {p.trial_days !== null && (
                    <p className="small muted">
                      Includes {p.trial_days}-day onboarding period
                    </p>
                  )}
                  {p.features.length > 0 && (
                    <ul className="pub-plan-list">
                      {p.features
                        .filter(
                          (f: string) =>
                            !/(coming soon|upcoming|rollout|planned modules|external (sync|integration) disabled)/i.test(
                              f,
                            ),
                        )
                        .map((f: string) => (
                          <li key={f}>{f}</li>
                        ))}
                    </ul>
                  )}
                  <Link className="button" href="/request-demo">
                    Discuss this plan ›
                  </Link>
                </article>
              ))}
            </div>
            <div className="pub-info-banner" style={{ marginTop: 28 }}>
              <strong>Simple onboarding:</strong> Register your property account
              with no payment details required, or request a walkthrough to
              confirm the right plan for your team.
            </div>
          </>
        )}

        {["contact", "request-demo", "free-trial"].includes(slug) && (
          <div className="narrow panel">
            {slug === "free-trial" ? (
              <>
                <h2>Create your property workspace</h2>
                <p className="muted">
                  Register your hotel, resort, or homestay to begin setup—no
                  payment details required.
                </p>
                <div className="hero-actions" style={{ margin: "16px 0 24px" }}>
                  <Link className="button" href="/register">
                    Register your property ›
                  </Link>
                  <Link className="button outline" href="/login">
                    Log in
                  </Link>
                </div>
                <h3>Have a question before registering?</h3>
                <LeadForm kind="trial" />
              </>
            ) : (
              <>
                {slug === "contact" && (
                  <p>
                    For pricing and product enquiries, email{" "}
                    <a href="mailto:demo@staypunch360.com">
                      demo@staypunch360.com
                    </a>
                    . For hotel software support, email{" "}
                    <a href="mailto:support@staypunch360.com">
                      support@staypunch360.com
                    </a>
                    .
                  </p>
                )}
                <LeadForm kind={slug === "contact" ? "contact" : "demo"} />
              </>
            )}
          </div>
        )}

        {slug === "refund-policy" && (
          <p className="narrow panel">
            For cancellation requests, refund enquiries or billing help, email{" "}
            <a href="mailto:billing@staypunch360.com">
              billing@staypunch360.com
            </a>
            .
          </p>
        )}

        {data &&
          !["privacy-policy", "terms", "refund-policy"].includes(slug) && (
            <div className="page-cta">
              <div>
                <h2>Ready to simplify daily hospitality operations?</h2>
                <p className="muted small" style={{ margin: "6px 0 0" }}>
                  Register your property or schedule a personal walkthrough with
                  our team.
                </p>
              </div>
              <div className="pub-cta-actions">
                <Link href="/register" className="button">
                  Register your property ›
                </Link>
                <Link href="/request-demo" className="button outline">
                  Request a demo
                </Link>
              </div>
            </div>
          )}
      </main>
      <Footer />
    </>
  );
}
