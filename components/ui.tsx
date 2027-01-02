import Link from "next/link";
import { companyInfo } from "../lib/company";
import type { ReactNode } from "react";

export function Brand() {
  return (
    <Link href="/" className="brand">
      <span className="brand-icon">S</span>staypunch
      <span className="brand-number">360</span>
    </Link>
  );
}

export function Badge({
  children = "Coming Soon",
  tone = "soon",
}: {
  children?: ReactNode;
  tone?: string;
}) {
  return <span className={`badge ${tone}`}>{children}</span>;
}

export function PublicFonts() {
  return (
    <link
      rel="stylesheet"
      href="https://fonts.googleapis.com/css2?family=DM+Sans:ital,opsz,wght@0,9..40,400..700;1,9..40,400..600&family=Manrope:wght@500;600;700;800&display=swap"
    />
  );
}

function PublicNav() {
  return (
    <nav aria-label="Main navigation">
      <Link href="/features">Features</Link>
      <Link href="/property-management-system">PMS</Link>
      <Link href="/channel-manager">Channels</Link>
      <Link href="/integrations">Integrations</Link>
      <Link href="/pricing">Pricing</Link>
      <Link href="/about">About</Link>
      <Link href="/faq">FAQ</Link>
    </nav>
  );
}
export function PublicHeader() {
  return (
    <>
      <PublicFonts />
      <header className="public-header">
        <Brand />
        <div className="wide-menu">
          <PublicNav />
        </div>
        <details className="phone-menu">
          <summary>Menu</summary>
          <PublicNav />
        </details>{" "}
        <div className="header-actions">
          <Link href="/login" className="header-login">
            Log in
          </Link>
          <Link className="button outline small-button" href="/register">
            Register
          </Link>
          <Link className="button small-button" href="/request-demo">
            Request demo
          </Link>
        </div>
      </header>
    </>
  );
}

export async function Footer() {
  const company = await companyInfo();
  return (
    <footer className="public-footer">
      <div>
        <Brand />
        <p>
          One connected hospitality platform for hotels, resorts, homestays, and
          multi-property groups.
        </p>
        <span className="muted small">
          © {new Date().getFullYear()} {company?.name ?? "StayPunch360"}
        </span>
      </div>
      <div>
        <h3>Platform</h3>
        {[
          ["features", "Modules"],
          ["property-management-system", "Property Management (PMS)"],
          ["channel-manager", "Channel Manager"],
          ["booking-engine", "Direct Booking Engine"],
          ["revenue-management", "Revenue Management"],
          ["hotel-operations", "Hotel & Resort Operations"],
          ["integrations", "Integrations"],
        ].map(([s, label]) => (
          <Link key={s} href={`/${s}`}>
            {label}
          </Link>
        ))}
      </div>
      <div>
        <h3>Company</h3>
        {[
          ["about", "About StayPunch360"],
          ["pricing", "Plans & Pricing"],
          ["request-demo", "Request a Demo"],
          ["contact", "Contact Us"],
          ["faq", "FAQs"],
          ["free-trial", "Getting started"],
        ].map(([s, label]) => (
          <Link key={s} href={`/${s}`}>
            {label}
          </Link>
        ))}
      </div>
      <div>
        <h3>Get started</h3>
        {company?.contactEmail && (
          <a href={`mailto:${company.contactEmail}`}>{company.contactEmail}</a>
        )}
        <Link href="/register">Register your property</Link>
        <Link href="/login">Customer login</Link>
        <Link href="/privacy-policy">Privacy policy</Link>
        <Link href="/refund-policy">Refund and Cancellation Policy</Link>
        <Link href="/terms">Terms &amp; conditions</Link>
        <p className="small muted">
          Built for independent hotels, resorts, homestays, and growing groups.
        </p>
      </div>
    </footer>
  );
}

export function Empty({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <div className="empty">
      <span>◇</span>
      <h3>{title}</h3>
      <p>{description}</p>
    </div>
  );
}

export function PageTitle({
  eyebrow,
  title,
  description,
}: {
  eyebrow: string;
  title: string;
  description: string;
}) {
  return (
    <div className="page-title">
      <p className="eyebrow">{eyebrow}</p>
      <h1>{title}</h1>
      <p className="muted">{description}</p>
    </div>
  );
}

export function Panel({
  title,
  children,
  id,
}: {
  title: string;
  children: ReactNode;
  id?: string;
}) {
  return (
    <section className="panel" id={id}>
      <h2>{title}</h2>
      {children}
    </section>
  );
}
