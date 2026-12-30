export const pages: Record<
  string,
  {
    title: string;
    eyebrow: string;
    intro: string;
    points: string[];
    planned?: boolean;
  }
> = {
  features: {
    title: "One platform. Every part of your stay.",
    eyebrow: "THE STAYPUNCH360 PLATFORM",
    intro:
      "A shared foundation for your property, your people and the tools you will grow into.",
    points: [
      "Property onboarding and profiles",
      "Room types and amenities",
      "Staff invitations and roles",
      "A transparent module roadmap",
    ],
  },
  "channel-manager": {
    title: "Distribution, without the disconnect.",
    eyebrow: "CHANNEL MANAGER",
    intro:
      "A planned hub for OTA distribution, mapping and reconciliation. Real connections are disabled until approved provider integrations are ready.",
    points: [
      "Centralized channel catalogue",
      "OTA mapping and reconciliation",
      "Synchronization monitoring",
      "Provider error reporting",
    ],
    planned: true,
  },
  "property-management-system": {
    title: "Make room for better operations.",
    eyebrow: "PROPERTY MANAGEMENT SYSTEM",
    intro:
      "Front desk, reservations, guest profiles, folios, group blocks and night audit built on a shared multi-property model.",
    points: [
      "Front desk workflows & room transfers",
      "Central reservations & group blocks",
      "Guest CRM & consent ledger",
      "Night audit & GST invoicing",
    ],
  },
  "booking-engine": {
    title: "Your property. Your direct relationship.",
    eyebrow: "BOOKING ENGINE",
    intro:
      "Interactive direct booking engine with live availability, occupancy pricing, promotional codes and 15-minute inventory holds. Online payment gateways remain disabled until certified.",
    points: [
      "Direct reservation journey & website embed",
      "Authoritative inventory & overbooking guard",
      "Occupancy & per-person pricing",
      "Pay-at-property & sandbox checkout",
    ],
    planned: true,
  },
  "revenue-management": {
    title: "A clearer view of what comes next.",
    eyebrow: "REVENUE MANAGEMENT",
    intro:
      "Reconciled KPIs, multi-currency rate plans, competitor parity tracking and guardrailed dynamic pricing.",
    points: [
      "Rate management & occupancy pricing",
      "Dynamic pricing guardrails",
      "Competitor rate parity snapshots",
      "TRevPAR & GOPPAR insights",
    ],
  },
  "hotel-operations": {
    title: "Thoughtful operations. Exceptional stays.",
    eyebrow: "HOTEL OPERATIONS",
    intro:
      "Connected workflows for housekeeping, maintenance, restaurant POS, resort activities, banquets and scoped QR guest services.",
    points: [
      "Housekeeping and maintenance",
      "Restaurant POS & Kitchen Order Tickets",
      "Resort activities and banquets",
      "Scoped QR guest services",
    ],
  },
  integrations: {
    title: "Built to connect. Released with care.",
    eyebrow: "INTEGRATIONS",
    intro:
      "Provider-independent connectivity architecture ready for sandbox configuration. Live OTA synchronization remains disabled until provider certification and approval.",
    points: [
      "Booking.com · Live Sync Disabled",
      "Expedia · Live Sync Disabled",
      "Airbnb · Live Sync Disabled",
      "Agoda · Live Sync Disabled",
    ],
    planned: true,
  },
  about: {
    title: "Better tools for the people behind every stay.",
    eyebrow: "OUR PURPOSE",
    intro:
      "StayPunch360 is built for independent hotels, resorts, homestays and teams managing multiple properties across countries, currencies and timezones.",
    points: [
      "A shared source of property information",
      "Clear permissions for every team",
      "Honest external integration controls",
      "Multi-tenant isolation and audit logs",
    ],
  },
  blog: {
    title: "Notes for a better-run property.",
    eyebrow: "THE STAY JOURNAL",
    intro:
      "Product updates and hospitality insights will appear here as the platform develops.",
    points: [
      "No articles have been published yet. Subscribe through our contact form for future updates.",
    ],
  },
  "privacy-policy": {
    title: "Your information, handled with care.",
    eyebrow: "PRIVACY POLICY · PLATFORM DRAFT",
    intro:
      "This draft describes current platform data handling and requires legal review before commercial public launch.",
    points: [
      "We store account names, email addresses, password hashes, property information and enquiries to provide the service.",
      "Sessions use an HttpOnly cookie. Authentication tokens are hashed in storage. Reset and invitation emails are queued for delivery.",
      "Property information is restricted to authorized members and platform administrators. Security events are recorded in audit logs.",
      "Contact the configured company support address to request access, correction or deletion. Retention periods and the legal data controller must be finalized before launch.",
      "No advertising trackers or live payment card storage are included. Hosting and email processors must be listed before commercial launch.",
    ],
  },
  terms: {
    title: "A clear foundation for working together.",
    eyebrow: "TERMS & CONDITIONS · PLATFORM DRAFT",
    intro:
      "These draft terms need business and legal approval before commercial launch.",
    points: [
      "Core property operations are active on this staging environment. Live external integrations remain disabled until separately certified and approved.",
      "Account owners are responsible for authorized access and accurate property information.",
      "Subscription prices, billing conditions and service commitments are not finalized. No paid subscription checkout is active.",
      "Acceptable use, termination, liability, governing law and the operating legal entity must be finalized before commercial launch.",
    ],
  },
};
export const faqs = [
  [
    "What modules are available today?",
    "Registered properties can use property setup, rooms, inventory, rates, direct booking engine, front desk, housekeeping, maintenance, restaurant POS, activities, banquets, accounting, reports and staff management. Live third-party integrations remain disabled until certified.",
  ],
  [
    "Who is it designed for?",
    "Hotels, resorts, homestays and hospitality groups that want a connected management platform.",
  ],
  [
    "Are live OTA connections active?",
    "No. Channel Manager configuration and sandbox simulation are available, while live OTA synchronization stays disabled until provider certification and approval.",
  ],
  [
    "How much does it cost?",
    "Starter, Premium and Enterprise plans are configurable. Final prices have not been announced and online subscription checkout is disabled.",
  ],
  [
    "Can I invite my team?",
    "Property owners can invite staff and assign owner, manager, staff or custom RBAC roles.",
  ],
  [
    "Can I manage multiple properties?",
    "Yes. Multi-property organizations can create and switch between properties across different countries, timezones and currencies.",
  ],
];
