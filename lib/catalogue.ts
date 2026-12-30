import type { PublicIconName } from "../components/public-icons";

export interface PublicPageEntry {
  title: string;
  eyebrow: string;
  intro: string;
  points: Array<{ title: string; description: string }>;
  upcomingIntegrationsNote?: string;
}

export interface CoreCapability {
  title: string;
  description: string;
  icon: PublicIconName;
  href: string;
  upcomingPartnerNote?: string;
}

export const coreCapabilities: CoreCapability[] = [
  {
    title: "Property Management System (PMS)",
    description:
      "Run reservations, room allocations, check-ins, room transfers, folios, and night audit from one reliable property record.",
    icon: "pms",
    href: "/property-management-system",
  },
  {
    title: "Channel Manager",
    description:
      "Organize room mappings, channel rate plans, markup rules, and reconciliation in one distribution hub.",
    icon: "channel",
    href: "/channel-manager",
    upcomingPartnerNote:
      "Live OTA connections rolling out with partner onboarding",
  },
  {
    title: "Direct Booking Engine",
    description:
      "Turn website visitors into direct guests with real-time availability, occupancy pricing, promo codes, and embeddable checkout.",
    icon: "booking",
    href: "/booking-engine",
    upcomingPartnerNote:
      "Pay-at-property active; online payment gateways upcoming",
  },
  {
    title: "Central Reservations",
    description:
      "Handle direct bookings, phone enquiries, corporate reservations, and multi-property transfers from a single desk.",
    icon: "reservations",
    href: "/property-management-system",
  },
  {
    title: "Front Desk Management",
    description:
      "Speed up arrivals, departures, walk-ins, group check-ins, guest registration cards, and shift handovers.",
    icon: "frontdesk",
    href: "/property-management-system",
  },
  {
    title: "Inventory & Rate Management",
    description:
      "Manage physical rooms, pooled categories, villas, dorm beds, shared-inventory exclusivity, seasonal rates, and stay restrictions.",
    icon: "inventory",
    href: "/revenue-management",
  },
  {
    title: "Revenue Management",
    description:
      "Track Occupancy, ADR, RevPAR, TRevPAR, and GOPPAR alongside demand events, competitor parity snapshots, and dynamic rate guardrails.",
    icon: "revenue",
    href: "/revenue-management",
  },
  {
    title: "Guest CRM",
    description:
      "Build unified guest profiles with stay history, preferences, VIP tiers, duplicate merging, and documented communication consents.",
    icon: "crm",
    href: "/property-management-system",
  },
  {
    title: "Housekeeping & Maintenance",
    description:
      "Coordinate room-turn boards, linen and minibar tracking, and maintenance tickets that automatically protect sellable inventory.",
    icon: "housekeeping",
    href: "/hotel-operations",
  },
  {
    title: "Restaurant POS",
    description:
      "Manage outlets, menus, Kitchen Order Tickets (KOT), QR in-room dining, meal plans, and direct guest folio room charges.",
    icon: "pos",
    href: "/hotel-operations",
  },
  {
    title: "Resort Activities & Banquets",
    description:
      "Schedule spa and resort experiences with capacity controls, and run wedding or event venues with conflict checks and BEOs.",
    icon: "activities",
    href: "/hotel-operations",
  },
  {
    title: "Accounting & GST",
    description:
      "Generate printable GST tax invoices, manage split folios and corporate city ledgers, and keep balanced double-entry journals.",
    icon: "accounting",
    href: "/features",
  },
  {
    title: "Multi-Property Management",
    description:
      "Operate hotels, resorts, and homestays across countries, currencies, tax jurisdictions, and IANA timezones from one workspace.",
    icon: "multiproperty",
    href: "/about",
  },
  {
    title: "Reporting & Analytics",
    description:
      "Monitor operational and financial performance with reconciled KPI reports, multi-currency owner rollups, and structured exports.",
    icon: "reports",
    href: "/revenue-management",
  },
];

export const propertyTypes: Array<{
  title: string;
  description: string;
  icon: PublicIconName;
}> = [
  {
    title: "Independent Hotels",
    description:
      "Streamline front desk, housekeeping, GST billing, and direct bookings without paying for oversized legacy systems.",
    icon: "hotel",
  },
  {
    title: "Boutique Resorts",
    description:
      "Connect room stays with restaurant POS, spa and resort activities, banquet halls, and QR guest requests on one folio.",
    icon: "resort",
  },
  {
    title: "Homestays & Villas",
    description:
      "Sell individual rooms or the entire villa safely using shared-inventory exclusivity and flexible occupancy pricing.",
    icon: "homestay",
  },
  {
    title: "Multi-Property Groups",
    description:
      "Standardize roles, rates, reporting, and central reservations across properties in different cities, currencies, and timezones.",
    icon: "group",
  },
];

export const integrationGroups: Array<{
  title: string;
  subtitle: string;
  items: Array<{ name: string; detail: string; status: string }>;
}> = [
  {
    title: "OTA & Distribution Channels",
    subtitle:
      "Prepare your canonical room mappings, rate plans, and channel rules now while partner connections roll out.",
    items: [
      {
        name: "Booking.com",
        detail:
          "Two-way rates, availability, restrictions, and reservation sync.",
        status: "Upcoming partner integration",
      },
      {
        name: "Expedia Group",
        detail:
          "Multi-room rate plans, availability updates, and reservation delivery.",
        status: "Upcoming partner integration",
      },
      {
        name: "Airbnb",
        detail:
          "Listing availability, occupancy pricing, and stay rules synchronization.",
        status: "Upcoming partner integration",
      },
      {
        name: "Agoda, MakeMyTrip & Goibibo",
        detail:
          "Regional and global OTA distribution through a provider-independent hub.",
        status: "Upcoming partner integration",
      },
    ],
  },
  {
    title: "Online Payments & Metasearch",
    subtitle:
      "Record pay-at-property, bank transfers, and folios today while online gateway and metasearch partners onboard.",
    items: [
      {
        name: "Online Payment Gateways",
        detail:
          "Automated advance deposit links, card/UPI capture, and refund reconciliation.",
        status: "Upcoming partner integration",
      },
      {
        name: "Google Hotel Ads",
        detail:
          "Direct rate feeds and parity monitoring for Google Travel visibility.",
        status: "Upcoming partner integration",
      },
      {
        name: "GDS & Wholesalers",
        detail:
          "Contracted B2B allotments and negotiated corporate distribution feeds.",
        status: "Upcoming partner integration",
      },
      {
        name: "Recurring Billing Rails",
        detail:
          "Automated subscription invoicing and recurring mandate collection.",
        status: "Upcoming partner integration",
      },
    ],
  },
  {
    title: "Guest Messaging & Connected Property",
    subtitle:
      "Manage templates, consent records, API keys, and property knowledge bases today with partner channels rolling out.",
    items: [
      {
        name: "WhatsApp Business Messaging",
        detail:
          "Consent-based pre-arrival reminders, check-in details, and guest journeys.",
        status: "Upcoming partner integration",
      },
      {
        name: "AI Guest Concierge",
        detail:
          "Property-grounded guest Q&A with instant staff handoff when needed.",
        status: "Upcoming partner integration",
      },
      {
        name: "Smart Locks & IoT",
        detail:
          "Automated keycard and room-access workflows tied to reservation check-in.",
        status: "Upcoming partner integration",
      },
      {
        name: "Public API & Webhooks",
        detail:
          "Connect accounting tools, custom websites, and enterprise identity providers.",
        status: "Upcoming partner integration",
      },
    ],
  },
];

/**
 * Clean, customer-facing descriptions for all 39 StayPunch360 modules displayed on
 * public marketing pages (such as /features). Keeps internal operational/sandbox
 * annotations strictly inside the authenticated application and admin console.
 */
export const publicModuleDescriptions: Record<
  string,
  { summary: string; upcomingIntegration?: boolean }
> = {
  dashboard: {
    summary:
      "Live daily command center for arrivals, departures, occupancy, and priority property tasks.",
  },
  "property-setup": {
    summary:
      "Configure property details, photos, policies, amenities, tax jurisdictions, timezones, and currencies.",
  },
  "staff-roles": {
    summary:
      "Invite staff members and assign owner, manager, front-desk, or custom permission roles.",
  },
  "reports-analytics": {
    summary:
      "Track reconciled occupancy, ADR, RevPAR, revenue mix, and multi-currency owner reports.",
  },
  "booking-engine": {
    summary:
      "Direct guest booking journey with live availability, occupancy pricing, promo codes, and website embed.",
    upcomingIntegration: true,
  },
  "pms-front-desk": {
    summary:
      "Handle check-ins, room moves, check-outs, walk-ins, registration cards, and shift handovers.",
  },
  "central-reservations": {
    summary:
      "Create, modify, cancel, and transfer reservations across rooms and properties from one desk.",
  },
  "group-bookings": {
    summary:
      "Manage wedding blocks, corporate groups, rooming lists, and bulk check-in or check-out.",
  },
  "guest-crm": {
    summary:
      "Maintain unified guest profiles, stay history, VIP tags, notes, and privacy consent records.",
  },
  "inventory-management": {
    summary:
      "Control room allotments, calendar blocks, shared-inventory exclusivity, and overbooking protection.",
  },
  "channel-manager": {
    summary:
      "Centralize OTA distribution settings, channel rules, and availability synchronization readiness.",
    upcomingIntegration: true,
  },
  "ota-mapping": {
    summary:
      "Map canonical room categories and rate plans cleanly to external booking channels.",
    upcomingIntegration: true,
  },
  "revenue-management": {
    summary:
      "Analyze booking pace, pickup trends, demand events, and TRevPAR/GOPPAR performance.",
  },
  "rate-shopping": {
    summary:
      "Log competitor rate snapshots by channel, device surface, and tax basis to protect parity.",
    upcomingIntegration: true,
  },
  "rate-management": {
    summary:
      "Build per-room and per-person rate plans, adult/child pricing, meal packages, and seasonal rules.",
  },
  "dynamic-pricing": {
    summary:
      "Automate demand-based rate recommendations protected by strict minimum and maximum caps.",
  },
  "google-hotel-ads": {
    summary:
      "Configure direct rate feed settings and parity checks for Google Hotel Center visibility.",
    upcomingIntegration: true,
  },
  "gds-wholesalers": {
    summary:
      "Organize contracted partner rates, allotments, and corporate wholesale distribution rules.",
    upcomingIntegration: true,
  },
  housekeeping: {
    summary:
      "Track dirty, clean, inspected, and priority room turns alongside linen and minibar logs.",
  },
  maintenance: {
    summary:
      "Log room and facility work orders with automatic out-of-order inventory updates.",
  },
  "restaurant-pos": {
    summary:
      "Run dining outlets, menus, Kitchen Order Tickets (KOT), and instant guest room-charge posting.",
  },
  "resort-activities": {
    summary:
      "Schedule spa treatments, excursions, and resort experiences with capacity and waiver tracking.",
  },
  "events-banquets": {
    summary:
      "Manage banquet halls, lawns, venue availability, event proposals, profitability, and BEOs.",
  },
  "qr-guest-services": {
    summary:
      "Offer contactless in-room QR menus and housekeeping or concierge requests tied to active stays.",
  },
  "payments-refunds": {
    summary:
      "Track guest folios, advance deposits, pay-at-property collections, refunds, and payment links.",
    upcomingIntegration: true,
  },
  "accounting-gst": {
    summary:
      "Issue printable GST tax invoices, credit notes, vendor expenses, and balanced accounting journals.",
  },
  "ota-reconciliation": {
    summary:
      "Compare expected channel payouts, commissions, and taxes against actual settlements.",
    upcomingIntegration: true,
  },
  "corporate-ledger": {
    summary:
      "Manage corporate accounts, negotiated billing terms, city ledger invoices, and receivables.",
  },
  "whatsapp-messaging": {
    summary:
      "Centralize guest message templates, opt-in consent logs, and unified conversation threads.",
    upcomingIntegration: true,
  },
  "whatsapp-automation": {
    summary:
      "Design automated pre-arrival, check-in, and post-stay guest communication journeys.",
    upcomingIntegration: true,
  },
  "ai-automation": {
    summary:
      "Assist staff with human-reviewed message drafting and transparent revenue explanations.",
    upcomingIntegration: true,
  },
  "ai-chatbot": {
    summary:
      "Answer common property questions from your published guide with seamless staff handoff.",
    upcomingIntegration: true,
  },
  "loyalty-promotions": {
    summary:
      "Reward repeat guests with tiered loyalty points, referral codes, vouchers, and direct promos.",
  },
  "marketing-reviews": {
    summary:
      "Collect post-stay guest feedback, resolve service issues early, and manage SEO landing content.",
  },
  "multi-property": {
    summary:
      "Create and switch between multiple hotels, resorts, or homestays under one organization.",
  },
  "integrations-api": {
    summary:
      "Manage API keys, webhook configurations, and partner ecosystem connectivity settings.",
    upcomingIntegration: true,
  },
  "security-audit": {
    summary:
      "Protect accounts with role-based access controls, multi-factor authentication, and audit logs.",
  },
  "subscription-billing": {
    summary:
      "Review active organization plans, module entitlements, and billing invoices in one place.",
    upcomingIntegration: true,
  },
  settings: {
    summary:
      "Manage account security, active sessions, notifications, and workspace preferences.",
  },
};

export const pages: Record<string, PublicPageEntry> = {
  features: {
    title: "Every department, connected in one hospitality platform.",
    eyebrow: "THE STAYPUNCH360 PLATFORM",
    intro:
      "From front desk and direct bookings to housekeeping, restaurant POS, GST accounting, and multi-property reporting—built to work together cleanly.",
    points: [
      {
        title: "Unified property & inventory model",
        description:
          "Manage rooms, cottages, villas, dorm beds, and whole-property bookings with shared-inventory protection.",
      },
      {
        title: "Flexible occupancy & seasonal pricing",
        description:
          "Configure per-room or per-person rates, adult and child age bands, meal plans, taxes, and stay restrictions.",
      },
      {
        title: "Connected guest & daily operations",
        description:
          "Sync reservations with front desk, housekeeping, maintenance, restaurant POS, activities, and banquets.",
      },
      {
        title: "Multi-property governance & security",
        description:
          "Run properties across countries, currencies, and timezones with granular staff roles and audit history.",
      },
    ],
  },
  "channel-manager": {
    title: "Distribution, organized from one source of truth.",
    eyebrow: "CHANNEL MANAGER",
    intro:
      "Maintain canonical room categories, rate plans, markup rules, and reconciliation inside StayPunch360 so your property stays ready for multi-channel distribution.",
    points: [
      {
        title: "Canonical room & rate mapping",
        description:
          "Map your property’s rooms and rate plans cleanly without duplicating inventory across channels.",
      },
      {
        title: "Channel pricing & restriction rules",
        description:
          "Define channel-specific markups, minimum stays, and stop-sell rules from one pricing engine.",
      },
      {
        title: "Shared-inventory overbooking guard",
        description:
          "Protect linked rooms and whole-villa bookings atomically whenever inventory changes.",
      },
      {
        title: "Commission & payout reconciliation",
        description:
          "Track gross booking value, channel commissions, collected taxes, and expected net payouts.",
      },
    ],
    upcomingIntegrationsNote:
      "Live two-way OTA channel connections (including Booking.com, Expedia, Airbnb, Agoda, MakeMyTrip, and Goibibo) are rolling out progressively with partner onboarding.",
  },
  "property-management-system": {
    title: "Calm, reliable operations for every stay.",
    eyebrow: "PROPERTY MANAGEMENT SYSTEM",
    intro:
      "Give front desk, reservations, and management teams a fast, unified system for daily arrivals, departures, guest profiles, folios, and night audit.",
    points: [
      {
        title: "Front desk & room allocation",
        description:
          "Handle check-ins, room moves, check-outs, walk-ins, shift handovers, and digital registration cards.",
      },
      {
        title: "Central reservations & groups",
        description:
          "Manage individual stays, wedding or corporate room blocks, waitlists, and cross-property transfers.",
      },
      {
        title: "Unified Guest CRM",
        description:
          "Keep stay history, guest preferences, VIP tiers, duplicate merging, and privacy consent records together.",
      },
      {
        title: "Folios, night audit & GST invoicing",
        description:
          "Post room and outlet charges cleanly, split corporate bills, close business dates, and print GST invoices.",
      },
    ],
  },
  "booking-engine": {
    title: "Grow commission-free direct bookings.",
    eyebrow: "DIRECT BOOKING ENGINE",
    intro:
      "Offer guests a fast, mobile-friendly booking experience connected directly to your live availability, occupancy pricing, and promotional offers.",
    points: [
      {
        title: "Live availability & atomic holds",
        description:
          "Show accurate room availability with configurable 15-minute checkout holds to prevent double bookings.",
      },
      {
        title: "Accurate guest & child pricing",
        description:
          "Calculate exact totals for adults, child age bands, extra beds, meal packages, and local taxes.",
      },
      {
        title: "Promotional codes & direct offers",
        description:
          "Reward direct bookers with promo codes, seasonal deals, and transparent cancellation summaries.",
      },
      {
        title: "Easy hotel website embed",
        description:
          "Share your dedicated booking link or embed the responsive booking flow directly inside your property website.",
      },
    ],
    upcomingIntegrationsNote:
      "Pay-at-property direct reservations and instant confirmations are active today; integrated online payment gateways are part of our upcoming partner rollout.",
  },
  "revenue-management": {
    title: "Price every night with confidence.",
    eyebrow: "REVENUE MANAGEMENT",
    intro:
      "Combine reconciled hospitality KPIs, demand calendars, competitor parity tracking, and guardrailed dynamic pricing in one clear workspace.",
    points: [
      {
        title: "Reconciled hospitality KPIs",
        description:
          "Monitor Occupancy, ADR, RevPAR, TRevPAR, and GOPPAR in exact property currencies.",
      },
      {
        title: "Guardrailed dynamic pricing",
        description:
          "Generate occupancy and lead-time rate recommendations bounded by your hard minimum and maximum caps.",
      },
      {
        title: "Competitor & parity tracking",
        description:
          "Compare desktop, mobile, and tax-basis rates to spot genuine parity gaps without false alarms.",
      },
      {
        title: "Demand events & forecasting",
        description:
          "Factor local festivals, conferences, and holidays into budgets, pace reports, and owner rollups.",
      },
    ],
  },
  "hotel-operations": {
    title: "Keep every department moving in sync.",
    eyebrow: "HOTEL & RESORT OPERATIONS",
    intro:
      "Connect housekeeping, maintenance, dining outlets, resort experiences, and banquet events directly to your front desk and guest folios.",
    points: [
      {
        title: "Housekeeping & maintenance",
        description:
          "Coordinate room cleaning turns, linen and minibar logs, and maintenance tickets that update sellable rooms.",
      },
      {
        title: "Restaurant POS & KOT",
        description:
          "Run outlets, menus, Kitchen Order Tickets, meal plans, and direct room-charge posting to guest folios.",
      },
      {
        title: "Resort activities & banquets",
        description:
          "Book spa or activity slots with capacity controls and run halls or lawns with overlap checks and BEOs.",
      },
      {
        title: "QR guest services",
        description:
          "Let checked-in guests browse dining menus or request housekeeping right from their phone.",
      },
    ],
  },
  integrations: {
    title: "Built for open, flexible hospitality connectivity.",
    eyebrow: "INTEGRATIONS & ECOSYSTEM",
    intro:
      "StayPunch360 is engineered around a provider-independent connectivity architecture so properties avoid vendor lock-in as third-party integrations roll out.",
    points: [
      {
        title: "Provider-independent OTA architecture",
        description:
          "Keep StayPunch360 as your single source of truth for inventory, rates, and reservations across channels.",
      },
      {
        title: "Controlled partner rollout",
        description:
          "Live OTA, payment gateway, WhatsApp, metasearch, and IoT connections activate only after partner onboarding.",
      },
      {
        title: "Clean migration & reconciliation",
        description:
          "Avoid duplicate bookings and rate drift with structured room/rate mappings and payout reconciliation.",
      },
      {
        title: "Enterprise API readiness",
        description:
          "Manage scoped API keys, webhook endpoints, and role-governed access for external hospitality tools.",
      },
    ],
    upcomingIntegrationsNote:
      "External third-party integrations listed below are upcoming partner rollouts and are not yet active for live transmission. Core property, booking, front desk, POS, and accounting operations are ready to use.",
  },
  about: {
    title: "Thoughtful software for the teams behind every stay.",
    eyebrow: "ABOUT STAYPUNCH360",
    intro:
      "StayPunch360 brings hotels, resorts, homestays, and multi-property groups a cohesive platform designed for clarity, accuracy, and everyday hospitality operations.",
    points: [
      {
        title: "Global by design",
        description:
          "Every property independently configures its country, IANA timezone, ISO currency, locale, and tax rules.",
      },
      {
        title: "Built for real hospitality teams",
        description:
          "Give owners, managers, front desk, housekeeping, and F&B teams clear permissions tailored to their roles.",
      },
      {
        title: "Security & data isolation first",
        description:
          "Strict tenant data isolation, multi-factor authentication support, and immutable financial audit trails.",
      },
      {
        title: "Transparent partnership",
        description:
          "Clear communication about active capabilities and upcoming external partner integrations—no hidden surprises.",
      },
    ],
  },
  blog: {
    title: "Hospitality insights & product updates.",
    eyebrow: "THE STAY JOURNAL",
    intro:
      "Practical guides on direct bookings, revenue strategy, multi-property operations, and StayPunch360 updates will be published here.",
    points: [
      {
        title: "New stories coming soon",
        description:
          "Have a topic you would like us to cover or want product updates? Reach out through our contact form.",
      },
    ],
  },
  "privacy-policy": {
    title: "Your data, handled with care and accountability.",
    eyebrow: "PRIVACY POLICY",
    intro:
      "How StayPunch360 collects, protects, and manages account, property, guest, and enquiry information.",
    points: [
      {
        title: "Information we process",
        description:
          "We store account names, email addresses, securely hashed passwords, property setup records, operational data, and submitted enquiries solely to provide the service.",
      },
      {
        title: "Security & session safeguards",
        description:
          "Authenticated sessions use HttpOnly cookies, verification and reset tokens are stored hashed, and security-sensitive actions are recorded in audit logs.",
      },
      {
        title: "Tenant access & data isolation",
        description:
          "Property records are isolated per organization and accessible only to authorized property team members and platform support administrators.",
      },
      {
        title: "Privacy choices & zero ad tracking",
        description:
          "StayPunch360 does not embed third-party advertising trackers or store raw payment card numbers. Contact our support email for data access, correction, or deletion requests.",
      },
    ],
  },
  terms: {
    title: "Clear terms for working with StayPunch360.",
    eyebrow: "TERMS & CONDITIONS",
    intro:
      "Key principles governing access to StayPunch360 workspaces, property accounts, and onboarding.",
    points: [
      {
        title: "Account & access responsibility",
        description:
          "Property owners and administrators are responsible for maintaining accurate property details, managing staff invitations, and safeguarding login credentials.",
      },
      {
        title: "Platform capabilities & partner integrations",
        description:
          "Core hospitality operations are available upon account approval; third-party OTA, payment, and messaging connections activate separately as partner integrations roll out.",
      },
      {
        title: "Plans & commercial terms",
        description:
          "Subscription plans and onboarding terms are confirmed directly with our team before any paid billing begins.",
      },
      {
        title: "Acceptable use & compliance",
        description:
          "Properties are responsible for lawful guest data handling, local tax compliance, and accurate publication of rates and policies.",
      },
    ],
  },
};

export const faqs: Array<[string, string]> = [
  [
    "What hospitality operations does StayPunch360 include?",
    "StayPunch360 brings together Property Management (PMS), Front Desk, Direct Booking Engine, Central Reservations, Inventory and Rate Management, Revenue Management, Guest CRM, Housekeeping, Maintenance, Restaurant POS, Resort Activities, Banquets, Accounting & GST, Multi-Property Management, and Reporting & Analytics in one workspace.",
  ],
  [
    "Which property types is StayPunch360 built for?",
    "StayPunch360 is designed for independent hotels, boutique resorts, villas, homestays, hostels, and multi-property hospitality groups operating in any country, currency, or timezone.",
  ],
  [
    "How do OTA channels, online payments, and WhatsApp integrations work?",
    "You can configure your room mappings, channel pricing rules, payment settings, and guest messaging templates inside StayPunch360 today. Live third-party OTA synchronization, online payment gateways, and WhatsApp Business API delivery are upcoming partner integrations rolling out progressively.",
  ],
  [
    "Can I manage multiple properties and invite my staff?",
    "Yes. Multi-property organizations can create and switch between properties across countries, currencies, and timezones, and invite team members with owner, manager, staff, or custom role permissions.",
  ],
  [
    "How does pricing work?",
    "We offer Starter, Premium, and Enterprise plans tailored to single properties and growing hospitality groups. Register your property or request a demo to discuss the right plan for your team—no payment details are required to get started.",
  ],
  [
    "Does StayPunch360 support flexible occupancy and GST billing?",
    "Yes. You can configure per-room or per-person pricing, adult and child age bands, extra beds, seasonal and weekend rates, meal plans, worldwide tax rules, and printable GST tax invoices.",
  ],
];
