import { modules } from "../modules";

export type PlanId = "starter" | "professional" | "premium" | "enterprise";

export type ModuleAccessState =
  | "included"
  | "upgrade_required"
  | "addon_available"
  | "coming_soon"
  | "provider_activation_required";

export interface ModuleEntitlementEntry {
  moduleId: string;
  moduleName: string;
  group: string;
  minPlan: PlanId;
  allocationSource: "explicit_owner_scope" | "proposed_for_approval";
  addonCode: string | null;
  requiresExternalActivation: boolean;
  notes: string;
}

/**
 * Authoritative 39-module entitlement matrix mapping EVERY existing module in lib/modules.ts
 * to Starter, Professional, Premium, or Enterprise — explicitly flagging any module not named
 * directly in the owner prompt as `proposed_for_approval`.
 */
export const MODULE_ENTITLEMENT_MATRIX: readonly ModuleEntitlementEntry[] =
  Object.freeze([
    // ── Overview (4) ───────────────────────────────────────────────────────
    {
      moduleId: "dashboard",
      moduleName: "Dashboard",
      group: "Overview",
      minPlan: "starter",
      allocationSource: "explicit_owner_scope",
      addonCode: null,
      requiresExternalActivation: false,
      notes: "Core property overview included in all plans.",
    },
    {
      moduleId: "property-setup",
      moduleName: "Property Setup",
      group: "Overview",
      minPlan: "starter",
      allocationSource: "explicit_owner_scope",
      addonCode: null,
      requiresExternalActivation: false,
      notes: "Property profile, photos, amenities, policies.",
    },
    {
      moduleId: "staff-roles",
      moduleName: "Staff & Roles",
      group: "Overview",
      minPlan: "starter",
      allocationSource: "explicit_owner_scope",
      addonCode: null,
      requiresExternalActivation: false,
      notes: "Staff management and RBAC.",
    },
    {
      moduleId: "reports-analytics",
      moduleName: "Reports & Analytics",
      group: "Overview",
      minPlan: "starter",
      allocationSource: "explicit_owner_scope",
      addonCode: null,
      requiresExternalActivation: false,
      notes: "Basic reports in Starter; advanced rollups scale with plan.",
    },

    // ── Reservations (6) ───────────────────────────────────────────────────
    {
      moduleId: "booking-engine",
      moduleName: "Booking Engine",
      group: "Reservations",
      minPlan: "starter",
      allocationSource: "explicit_owner_scope",
      addonCode: null,
      requiresExternalActivation: true,
      notes: "Pay-at-property included; live PG subject to activation.",
    },
    {
      moduleId: "pms-front-desk",
      moduleName: "PMS & Front Desk",
      group: "Reservations",
      minPlan: "starter",
      allocationSource: "explicit_owner_scope",
      addonCode: null,
      requiresExternalActivation: false,
      notes: "Core reservations, check-in/out, room allocation.",
    },
    {
      moduleId: "central-reservations",
      moduleName: "Central Reservations",
      group: "Reservations",
      minPlan: "enterprise",
      allocationSource: "explicit_owner_scope",
      addonCode: null,
      requiresExternalActivation: false,
      notes: "Multi-property CRS.",
    },
    {
      moduleId: "group-bookings",
      moduleName: "Group Bookings",
      group: "Reservations",
      minPlan: "premium",
      allocationSource: "explicit_owner_scope",
      addonCode: null,
      requiresExternalActivation: false,
      notes: "Group blocks, rooming lists, organizer billing.",
    },
    {
      moduleId: "guest-crm",
      moduleName: "Guest CRM",
      group: "Reservations",
      minPlan: "starter",
      allocationSource: "explicit_owner_scope",
      addonCode: null,
      requiresExternalActivation: false,
      notes: "Guest profiles, history, consents.",
    },
    {
      moduleId: "inventory-management",
      moduleName: "Inventory Management",
      group: "Reservations",
      minPlan: "starter",
      allocationSource: "explicit_owner_scope",
      addonCode: null,
      requiresExternalActivation: false,
      notes: "Room availability, holds, blocks, shared inventory.",
    },

    // ── Distribution (8) ───────────────────────────────────────────────────
    {
      moduleId: "channel-manager",
      moduleName: "Channel Manager",
      group: "Distribution",
      minPlan: "professional",
      allocationSource: "explicit_owner_scope",
      addonCode: null,
      requiresExternalActivation: true,
      notes: "Live OTA sync requires provider certification & activation.",
    },
    {
      moduleId: "ota-mapping",
      moduleName: "OTA Mapping",
      group: "Distribution",
      minPlan: "professional",
      allocationSource: "explicit_owner_scope",
      addonCode: null,
      requiresExternalActivation: true,
      notes: "Canonical room and rate-plan mapping.",
    },
    {
      moduleId: "revenue-management",
      moduleName: "Revenue Management",
      group: "Distribution",
      minPlan: "premium",
      allocationSource: "explicit_owner_scope",
      addonCode: "revenue-management",
      requiresExternalActivation: false,
      notes: "Included in Premium+; optional add-on for Starter/Pro.",
    },
    {
      moduleId: "rate-shopping",
      moduleName: "Rate Shopping",
      group: "Distribution",
      minPlan: "premium",
      allocationSource: "proposed_for_approval",
      addonCode: "rate-shopping",
      requiresExternalActivation: true,
      notes: "Proposed: Premium + optional add-on; live feed requires license.",
    },
    {
      moduleId: "rate-management",
      moduleName: "Rate Management",
      group: "Distribution",
      minPlan: "starter",
      allocationSource: "explicit_owner_scope",
      addonCode: null,
      requiresExternalActivation: false,
      notes: "Rate plans, occupancy pricing, seasonal/weekend rules.",
    },
    {
      moduleId: "dynamic-pricing",
      moduleName: "Dynamic Pricing",
      group: "Distribution",
      minPlan: "premium",
      allocationSource: "explicit_owner_scope",
      addonCode: "dynamic-pricing",
      requiresExternalActivation: false,
      notes: "Included in Premium+; optional add-on for Starter/Pro.",
    },
    {
      moduleId: "google-hotel-ads",
      moduleName: "Google Hotel Ads",
      group: "Distribution",
      minPlan: "professional",
      allocationSource: "proposed_for_approval",
      addonCode: "google-hotel-ads",
      requiresExternalActivation: true,
      notes: "Proposed: Add-on / Pro+; live feed requires Google partner cert.",
    },
    {
      moduleId: "gds-wholesalers",
      moduleName: "GDS & Wholesalers",
      group: "Distribution",
      minPlan: "enterprise",
      allocationSource: "proposed_for_approval",
      addonCode: "gds-wholesalers",
      requiresExternalActivation: true,
      notes:
        "Proposed: Enterprise or add-on; requires contracted GDS provider.",
    },

    // ── Operations (6) ─────────────────────────────────────────────────────
    {
      moduleId: "housekeeping",
      moduleName: "Housekeeping",
      group: "Operations",
      minPlan: "starter",
      allocationSource: "explicit_owner_scope",
      addonCode: null,
      requiresExternalActivation: false,
      notes: "Room status, cleaning tasks, linen/minibar.",
    },
    {
      moduleId: "maintenance",
      moduleName: "Maintenance",
      group: "Operations",
      minPlan: "starter",
      allocationSource: "explicit_owner_scope",
      addonCode: null,
      requiresExternalActivation: false,
      notes: "Asset tickets and out-of-order workflows.",
    },
    {
      moduleId: "restaurant-pos",
      moduleName: "Restaurant POS",
      group: "Operations",
      minPlan: "premium",
      allocationSource: "explicit_owner_scope",
      addonCode: "restaurant-pos",
      requiresExternalActivation: false,
      notes: "Included in Premium+; configurable add-on for Starter/Pro.",
    },
    {
      moduleId: "resort-activities",
      moduleName: "Resort Activities",
      group: "Operations",
      minPlan: "premium",
      allocationSource: "explicit_owner_scope",
      addonCode: "resort-activities",
      requiresExternalActivation: false,
      notes: "Included in Premium+; configurable add-on for Starter/Pro.",
    },
    {
      moduleId: "events-banquets",
      moduleName: "Events & Banquets",
      group: "Operations",
      minPlan: "premium",
      allocationSource: "explicit_owner_scope",
      addonCode: "events-banquets",
      requiresExternalActivation: false,
      notes: "Included in Premium+; configurable add-on for Starter/Pro.",
    },
    {
      moduleId: "qr-guest-services",
      moduleName: "QR Guest Services",
      group: "Operations",
      minPlan: "premium",
      allocationSource: "explicit_owner_scope",
      addonCode: "qr-guest-services",
      requiresExternalActivation: false,
      notes: "Included in Premium+; configurable add-on for Starter/Pro.",
    },

    // ── Finance (4) ────────────────────────────────────────────────────────
    {
      moduleId: "payments-refunds",
      moduleName: "Payments & Refunds",
      group: "Finance",
      minPlan: "starter",
      allocationSource: "explicit_owner_scope",
      addonCode: null,
      requiresExternalActivation: true,
      notes: "Manual/folio payments included; live PG subject to activation.",
    },
    {
      moduleId: "accounting-gst",
      moduleName: "Accounting & GST",
      group: "Finance",
      minPlan: "starter",
      allocationSource: "explicit_owner_scope",
      addonCode: null,
      requiresExternalActivation: false,
      notes: "GST invoices, journals, cash/bank ledger.",
    },
    {
      moduleId: "ota-reconciliation",
      moduleName: "OTA Reconciliation",
      group: "Finance",
      minPlan: "professional",
      allocationSource: "explicit_owner_scope",
      addonCode: null,
      requiresExternalActivation: true,
      notes: "Manual reconciliation included in Pro+; live feed deferred.",
    },
    {
      moduleId: "corporate-ledger",
      moduleName: "Corporate Ledger",
      group: "Finance",
      minPlan: "premium",
      allocationSource: "explicit_owner_scope",
      addonCode: null,
      requiresExternalActivation: false,
      notes: "B2B accounts, city ledger, AR aging.",
    },

    // ── Growth (6) ─────────────────────────────────────────────────────────
    {
      moduleId: "whatsapp-messaging",
      moduleName: "WhatsApp & Messaging",
      group: "Growth",
      minPlan: "professional",
      allocationSource: "proposed_for_approval",
      addonCode: "whatsapp-messaging",
      requiresExternalActivation: true,
      notes: "Proposed: Add-on / Pro+; live dispatch requires BSP approval.",
    },
    {
      moduleId: "whatsapp-automation",
      moduleName: "WhatsApp Automation",
      group: "Growth",
      minPlan: "premium",
      allocationSource: "proposed_for_approval",
      addonCode: "whatsapp-automation",
      requiresExternalActivation: true,
      notes:
        "Proposed: Add-on / Premium+; live dispatch requires BSP approval.",
    },
    {
      moduleId: "ai-automation",
      moduleName: "Ruth AI",
      group: "Growth",
      minPlan: "starter",
      allocationSource: "explicit_owner_scope",
      addonCode: "ruth-ai-credits",
      requiresExternalActivation: true,
      notes:
        "Ruth AI text-only operational assistant inside authenticated app chat. Available across all plans with configurable monthly credit allowance and add-on packs. No voice, WhatsApp, public/guest chatbot, or web browsing.",
    },
    {
      moduleId: "ai-chatbot",
      moduleName: "AI Chatbot",
      group: "Growth",
      minPlan: "premium",
      allocationSource: "proposed_for_approval",
      addonCode: "ai-chatbot",
      requiresExternalActivation: true,
      notes:
        "Separate guest-facing chatbot module (not part of Ruth AI operational assistant; deferred pending approval).",
    },
    {
      moduleId: "loyalty-promotions",
      moduleName: "Loyalty & Promotions",
      group: "Growth",
      minPlan: "premium",
      allocationSource: "explicit_owner_scope",
      addonCode: "loyalty-marketing",
      requiresExternalActivation: false,
      notes: "Included in Premium+; optional add-on for Starter/Pro.",
    },
    {
      moduleId: "marketing-reviews",
      moduleName: "Marketing & Reviews",
      group: "Growth",
      minPlan: "premium",
      allocationSource: "explicit_owner_scope",
      addonCode: "loyalty-marketing",
      requiresExternalActivation: false,
      notes: "Included in Premium+; optional add-on for Starter/Pro.",
    },

    // ── Platform (5) ───────────────────────────────────────────────────────
    {
      moduleId: "multi-property",
      moduleName: "Multi-property",
      group: "Platform",
      minPlan: "enterprise",
      allocationSource: "explicit_owner_scope",
      addonCode: "additional-property",
      requiresExternalActivation: false,
      notes: "Enterprise core; additional property add-on for smaller plans.",
    },
    {
      moduleId: "integrations-api",
      moduleName: "Integrations & API",
      group: "Platform",
      minPlan: "enterprise",
      allocationSource: "proposed_for_approval",
      addonCode: "custom-integrations",
      requiresExternalActivation: true,
      notes: "Proposed: Enterprise or Custom Integrations add-on.",
    },
    {
      moduleId: "security-audit",
      moduleName: "Security & Audit",
      group: "Platform",
      minPlan: "starter",
      allocationSource: "proposed_for_approval",
      addonCode: null,
      requiresExternalActivation: false,
      notes: "Proposed: Core security, MFA, and audit logs in all plans.",
    },
    {
      moduleId: "subscription-billing",
      moduleName: "Subscription Billing",
      group: "Platform",
      minPlan: "starter",
      allocationSource: "proposed_for_approval",
      addonCode: null,
      requiresExternalActivation: false,
      notes: "Proposed: Billing portal available to all plans.",
    },
    {
      moduleId: "settings",
      moduleName: "Settings",
      group: "Platform",
      minPlan: "starter",
      allocationSource: "proposed_for_approval",
      addonCode: null,
      requiresExternalActivation: false,
      notes: "Proposed: Property and account settings in all plans.",
    },
  ]);

const PLAN_RANK: Record<PlanId, number> = {
  starter: 1,
  professional: 2,
  premium: 3,
  enterprise: 4,
};

export function planIncludesModule(planId: string, moduleId: string): boolean {
  const rank = PLAN_RANK[planId as PlanId];
  if (!rank) return false;
  const entry = MODULE_ENTITLEMENT_MATRIX.find((m) => m.moduleId === moduleId);
  if (!entry) return false;
  return rank >= PLAN_RANK[entry.minPlan];
}

export function resolveModuleAccessState(input: {
  planId: string;
  moduleId: string;
  activeAddonCodes?: string[];
  addonStatusByCode?: Record<string, string>;
}): ModuleAccessState {
  const entry = MODULE_ENTITLEMENT_MATRIX.find(
    (m) => m.moduleId === input.moduleId,
  );
  if (!entry) return "coming_soon";

  const includedByPlan = planIncludesModule(input.planId, input.moduleId);
  const activeAddon =
    entry.addonCode !== null &&
    (input.activeAddonCodes ?? []).includes(entry.addonCode);

  if (includedByPlan || activeAddon) {
    return entry.requiresExternalActivation
      ? "provider_activation_required"
      : "included";
  }
  if (entry.addonCode) {
    const addonStatus = input.addonStatusByCode?.[entry.addonCode];
    if (addonStatus === "active") return "addon_available";
    if (addonStatus === "coming_soon") return "coming_soon";
  }
  return "upgrade_required";
}

export function verifyEntitlementMatrixCoversAllModules(): {
  totalModules: number;
  mappedCount: number;
  missing: string[];
} {
  const mappedIds = new Set(MODULE_ENTITLEMENT_MATRIX.map((m) => m.moduleId));
  const missing = modules.map((m) => m.id).filter((id) => !mappedIds.has(id));
  return {
    totalModules: modules.length,
    mappedCount: MODULE_ENTITLEMENT_MATRIX.length,
    missing,
  };
}
