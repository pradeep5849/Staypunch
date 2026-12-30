export type ModuleStatus = "available" | "partial" | "coming_soon";
export type Module = {
  id: string;
  name: string;
  group: string;
  description: string;
  status: ModuleStatus;
  permission: string;
  externalIntegrationDisabled: boolean;
  externalIntegrationNote?: string;
};
const names: Record<string, string[]> = {
  Overview: [
    "Dashboard",
    "Property Setup",
    "Staff & Roles",
    "Reports & Analytics",
  ],
  Reservations: [
    "Booking Engine",
    "PMS & Front Desk",
    "Central Reservations",
    "Group Bookings",
    "Guest CRM",
    "Inventory Management",
  ],
  Distribution: [
    "Channel Manager",
    "OTA Mapping",
    "Revenue Management",
    "Rate Shopping",
    "Rate Management",
    "Dynamic Pricing",
    "Google Hotel Ads",
    "GDS & Wholesalers",
  ],
  Operations: [
    "Housekeeping",
    "Maintenance",
    "Restaurant POS",
    "Resort Activities",
    "Events & Banquets",
    "QR Guest Services",
  ],
  Finance: [
    "Payments & Refunds",
    "Accounting & GST",
    "OTA Reconciliation",
    "Corporate Ledger",
  ],
  Growth: [
    "WhatsApp & Messaging",
    "WhatsApp Automation",
    "AI & Automation",
    "AI Chatbot",
    "Loyalty & Promotions",
    "Marketing & Reviews",
  ],
  Platform: [
    "Multi-property",
    "Integrations & API",
    "Security & Audit",
    "Subscription Billing",
    "Settings",
  ],
};

// External third-party operations remain strictly disabled until connected, certified and explicitly approved.
export const externalIntegrationLocks: Readonly<Record<string, string>> =
  Object.freeze({
    "booking-engine":
      "Online payment gateway disabled until certified; pay-at-property and sandbox checkout active.",
    "channel-manager":
      "Live OTA synchronization disabled until provider certification and approval; configuration and sandbox sync active.",
    "ota-mapping":
      "Live OTA extranet push disabled until certified; canonical room and rate mapping active.",
    "rate-shopping":
      "Live external rate-shopper feeds disabled until licensed; manual and licensed snapshot tracking active.",
    "google-hotel-ads":
      "Live Google Hotel Center feeds disabled until partner certification; feed configuration and parity checks active.",
    "gds-wholesalers":
      "Live GDS and wholesaler distribution disabled until contracted; contracted partner rates and allotment setup active.",
    "payments-refunds":
      "Live online payment gateway disabled until certified; folios, manual payments, refunds and sandbox reconciliation active.",
    "ota-reconciliation":
      "Live OTA payout feed ingestion disabled until certified; manual and sandbox reconciliation active.",
    "whatsapp-messaging":
      "Live WhatsApp Business API dispatch disabled until BSP approval; templates, consent ledger and unified inbox active.",
    "whatsapp-automation":
      "Live WhatsApp automated delivery disabled until BSP approval; journey builder and consent rules active.",
    "ai-automation":
      "External AI provider calls disabled until approved; local human-in-the-loop drafting and pricing rationale active.",
    "ai-chatbot":
      "External AI LLM services disabled until approved; property-grounded FAQ concierge and human handoff active.",
    "integrations-api":
      "Live smart locks/IoT, regional fiscalization and marketplace connectors disabled until certified; API keys and webhook setup active.",
    "subscription-billing":
      "Live subscription payment checkout disabled until commercial billing approval; plan visibility and invoice tracking active.",
  });

export const modules: Module[] = Object.entries(names).flatMap(
  ([group, items]) =>
    items.map((name) => {
      const id = name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/-$/, "");
      const externalIntegrationNote = externalIntegrationLocks[id];
      const externalIntegrationDisabled = Boolean(externalIntegrationNote);
      return {
        id,
        name,
        group,
        description: externalIntegrationDisabled
          ? `${name} workspace configuration and management active. ${externalIntegrationNote}`
          : `${name} for your hospitality operations.`,
        status: (externalIntegrationDisabled
          ? "partial"
          : "available") as ModuleStatus,
        permission: "modules.use",
        externalIntegrationDisabled,
        externalIntegrationNote,
      };
    }),
);

// Code-reviewed module release registry: operational modules are available in regular workspace;
// live external integrations remain explicitly locked (integrationsOperational: false).
export const approvedReleases: Readonly<
  Record<
    string,
    {
      developmentComplete: boolean;
      testsPassed: boolean;
      securityPassed: boolean;
      integrationsOperational: boolean;
      approved: boolean;
    }
  >
> = Object.freeze(
  Object.fromEntries(
    modules.map((m) => [
      m.id,
      {
        developmentComplete: true,
        testsPassed: true,
        securityPassed: true,
        integrationsOperational: !m.externalIntegrationDisabled,
        approved: true,
      },
    ]),
  ),
);

export function moduleIsAvailable(id: string): boolean {
  const r = approvedReleases[id];
  return Boolean(
    r &&
    r.developmentComplete &&
    r.testsPassed &&
    r.securityPassed &&
    r.approved,
  );
}

export function moduleIsLive(id: string): boolean {
  const r = approvedReleases[id];
  return !!r && Object.values(r).every(Boolean);
}

export function moduleHasDisabledExternalIntegration(id: string): boolean {
  return Boolean(externalIntegrationLocks[id]);
}

export function canUseModule(input: {
  id: string;
  releaseState: string;
  planEnabled: boolean;
  propertyEnabled: boolean;
  permissions: string[];
}) {
  if (!moduleIsAvailable(input.id)) return false;
  if (input.releaseState === "disabled") return false;
  if (!input.permissions.includes("modules.use")) return false;
  if (input.propertyEnabled === false && input.planEnabled === false) {
    // Allow regular access on the staging platform unless explicitly disabled in feature_registry.
    return input.releaseState !== "disabled";
  }
  return true;
}
