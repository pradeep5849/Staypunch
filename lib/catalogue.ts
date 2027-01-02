import type { PublicIconName } from "../components/public-icons";

export interface PublicPageEntry {
  title: string;
  eyebrow: string;
  intro: string;
  points: Array<{ title: string; description: string }>;
}

export interface CoreCapability {
  title: string;
  description: string;
  icon: PublicIconName;
  href: string;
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
  },
  {
    title: "Direct Booking Engine",
    description:
      "Turn website visitors into direct guests with real-time availability, occupancy pricing, promo codes, and embeddable checkout.",
    icon: "booking",
    href: "/booking-engine",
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
      "Streamline front desk, housekeeping, GST billing, and direct bookings from a single property calendar.",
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

export const integrationGroups = [
  {
    title: "Online travel agencies",
    subtitle: "Match each listing to its room types, inventory and rates.",
    items: [
      {
        name: "Booking.com",
        detail: "Availability, restrictions and reservation changes.",
      },
      {
        name: "Expedia Group",
        detail: "Room inventory and rate plans across Expedia listings.",
      },
      {
        name: "Airbnb",
        detail: "Nightly prices, availability and stay rules.",
      },
      { name: "Agoda", detail: "Room allocations and occupancy prices." },
      {
        name: "MakeMyTrip",
        detail: "Listing rates, meal plans and reservation updates.",
      },
      { name: "Goibibo", detail: "Room mapping, bookings and cancellations." },
      {
        name: "Trip.com",
        detail: "Room types, nightly rates and cancellation terms.",
      },
      {
        name: "Yatra",
        detail: "Availability and booking changes across dates.",
      },
      { name: "TravelPunch360", detail: "Direct distribution of room offers." },
    ],
  },
  {
    title: "Channel connectivity",
    subtitle: "Choose a distribution route for your existing accounts.",
    items: [
      {
        name: "Channex",
        detail: "Channel mappings, inventory and booking revisions.",
      },
      {
        name: "Su by STAAH",
        detail: "Room and rate distribution across channels.",
      },
      {
        name: "AxisRooms",
        detail: "Channel inventory and reservation exchange.",
      },
      {
        name: "GDS & Wholesalers",
        detail: "Corporate rates and contracted allotments.",
      },
    ],
  },
  {
    title: "Wholesale distribution",
    subtitle:
      "Set negotiated rates, allotments and restrictions for travel sellers.",
    items: [
      {
        name: "Amadeus",
        detail: "Agency distribution through the global distribution system.",
      },
      { name: "TBO", detail: "Contracted room offers for travel agents." },
      { name: "WebBeds", detail: "Wholesale rates and inventory allocations." },
      { name: "HyperGuest", detail: "Direct offers to travel trade buyers." },
      {
        name: "TravelgateX",
        detail: "Availability and rate exchange with travel distributors.",
      },
      {
        name: "OpenGDS",
        detail: "Room and rate distribution to travel sellers.",
      },
    ],
  },
  {
    title: "Online payment gateways",
    subtitle:
      "Hotels collect direct payments through their own gateway accounts. StayPunch360 records references, amounts and payment status. OTA payments follow the channel’s terms.",
    items: [
      {
        name: "Cashfree",
        detail:
          "Hotel website payments via Cashfree and payment reconciliation.",
      },
      {
        name: "Razorpay",
        detail:
          "Hotel website payments via Razorpay and payment reconciliation.",
      },
      {
        name: "Stripe",
        detail: "Hotel website payments via Stripe and payment reconciliation.",
      },
      {
        name: "Adyen",
        detail: "Hotel website payments via Adyen and payment reconciliation.",
      },
    ],
  },
  {
    title: "Metasearch & market data",
    subtitle: "Compare rates and guide travellers to your direct booking page.",
    items: [
      {
        name: "Google Hotel Ads",
        detail: "Hotel Center room prices and booking links.",
      },
      {
        name: "Rate shopping",
        detail: "Licensed competitor prices and rate comparisons.",
      },
    ],
  },
  {
    title: "Guest messaging",
    subtitle: "Respect guest preferences from confirmation through checkout.",
    items: [
      {
        name: "WhatsApp Business",
        detail: "Opt-in arrival reminders and guest conversations.",
      },
      {
        name: "Email & SMS",
        detail: "Booking confirmations and stay updates.",
      },
      {
        name: "AI Guest Concierge",
        detail: "Answers from property information with staff handoff.",
      },
      {
        name: "Review platforms",
        detail: "Guest feedback and reputation tracking.",
      },
    ],
  },
  {
    title: "Property & business tools",
    subtitle: "Coordinate room access, finance and administration.",
    items: [
      {
        name: "Smart locks & IoT",
        detail: "Room access linked to check-in and departure.",
      },
      {
        name: "Accounting & fiscal reporting",
        detail: "Ledger exports and regional invoice requirements.",
      },
      {
        name: "Public API & webhooks",
        detail: "Custom websites, marketplace tools and event notifications.",
      },
      {
        name: "Enterprise identity",
        detail: "Staff access through your organization’s identity provider.",
      },
      {
        name: "Subscription billing",
        detail:
          "UPI AutoPay and e-NACH mandates for software invoices, separate from guest payments.",
      },
    ],
  },
];
/**
 * Clean, customer-facing descriptions for all 39 StayPunch360 modules displayed on
 * public marketing pages (such as /features). Keeps internal operational/sandbox
 * annotations strictly inside the authenticated application and admin console.
 */
export const publicModuleDescriptions: Record<string, { summary: string }> = {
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
  },
  "ota-mapping": {
    summary:
      "Map room categories and rate plans cleanly to external booking channels.",
  },
  "revenue-management": {
    summary:
      "Analyze booking pace, pickup trends, demand events, and TRevPAR/GOPPAR performance.",
  },
  "rate-shopping": {
    summary:
      "Log competitor rate snapshots by channel, device surface, and tax basis to protect parity.",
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
  },
  "gds-wholesalers": {
    summary:
      "Organize contracted partner rates, allotments, and corporate wholesale distribution rules.",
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
  },
  "accounting-gst": {
    summary:
      "Issue printable GST tax invoices, credit notes, vendor expenses, and balanced accounting journals.",
  },
  "ota-reconciliation": {
    summary:
      "Compare expected channel payouts, commissions, and taxes against actual settlements.",
  },
  "corporate-ledger": {
    summary:
      "Manage corporate accounts, negotiated billing terms, city ledger invoices, and receivables.",
  },
  "whatsapp-messaging": {
    summary:
      "Centralize guest message templates, opt-in consent logs, and unified conversation threads.",
  },
  "whatsapp-automation": {
    summary:
      "Design automated pre-arrival, check-in, and post-stay guest communication journeys.",
  },
  "ai-automation": {
    summary:
      "Assist staff with human-reviewed message drafting and transparent revenue explanations.",
  },
  "ai-chatbot": {
    summary:
      "Answer common property questions from your published guide with seamless staff handoff.",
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
  },
  "security-audit": {
    summary:
      "Protect accounts with role-based access controls, multi-factor authentication, and audit logs.",
  },
  "subscription-billing": {
    summary:
      "Review active organization plans, module entitlements, and billing invoices in one place.",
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
    title: "One room calendar for your sales channels.",
    eyebrow: "CHANNEL MANAGER",
    intro:
      "Match your existing listings to rooms and rate plans, set channel markups and compare expected payouts. Confirm channel eligibility with our team before connecting.",
    points: [
      {
        title: "Room & rate mapping",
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
          "Protect linked rooms and whole-villa bookings together whenever inventory changes.",
      },
      {
        title: "Commission & payout reconciliation",
        description:
          "Track gross booking value, channel commissions, collected taxes, and expected net payouts.",
      },
    ],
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
        title: "Live availability & temporary holds",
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
    title: "Explore your integration options.",
    eyebrow: "INTEGRATIONS",
    intro:
      "Find the tools your property uses. Availability depends on provider approval, region and account eligibility. Ask us to confirm support before choosing a connection.",
    points: [],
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
          "Every property independently configures its country, time zone, currency, locale, and tax rules.",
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
          "During your walkthrough, we’ll check the channels, payment arrangements and guest services your team needs.",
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
  "refund-policy": {
    title: "Refund and Cancellation Policy",
    eyebrow: "STAYPUNCH360 SOFTWARE SUBSCRIPTIONS",
    intro:
      "This policy applies to StayPunch360 software subscriptions purchased by accommodation providers. Hotel guest bookings are covered separately below.",
    points: [
      {
        title: "Cancelling your subscription",
        description:
          "You can cancel your StayPunch360 subscription at any time before your next renewal.",
      },
      {
        title: "Subscription fees",
        description:
          "Once your paid subscription starts, subscription fees are non-refundable except where required by law or in the case of a verified duplicate payment.",
      },
      {
        title: "Duplicate payments",
        description:
          "If you paid twice for the same subscription charge, the duplicate payment is eligible for a full refund after verification.",
      },
      {
        title: "Approved refunds",
        description:
          "We process approved refunds within 7–10 working days of approval and return the funds to the original payment method.",
      },
      {
        title: "Hotel guest bookings",
        description:
          "StayPunch360 does not collect guest booking payments. The respective hotel’s cancellation and refund policy governs your reservation. Please contact the hotel or the booking platform you used for help.",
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
    "Share your existing listings, gateway and messaging accounts during your demo. Each connection requires separate approval and setup. Registering alone does not connect accounts or publish rates.",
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
export const planSummaries = [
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
