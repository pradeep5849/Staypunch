import { modules } from "./modules";

export type ModuleDevelopmentStatus =
  "Verified" | "Ready for Internal Testing" | "In Development" | "Not Started";

export interface ModuleVisibilityEntry {
  id: string;
  devStatus: ModuleDevelopmentStatus;
  roadmapStages: string;
  previewPath: string | null;
  implementedSummary: string;
  pendingSummary: string;
}

/**
 * Separates engineering development & internal testing visibility from
 * commercial release status (`lib/modules.ts` `approvedReleases`, which remains
 * empty and commercially Coming Soon across all 39 modules).
 */
export const moduleVisibilityMap: Readonly<
  Record<string, ModuleVisibilityEntry>
> = Object.freeze({
  dashboard: {
    id: "dashboard",
    devStatus: "Verified",
    roadmapStages: "S1A · S3",
    previewPath: "/app",
    implementedSummary:
      "Property overview, operational KPIs, quick navigation, and Super Admin platform control dashboard.",
    pendingSummary:
      "Commercial module activation and Stage S5 forecasting widgets.",
  },
  "property-setup": {
    id: "property-setup",
    devStatus: "Verified",
    roadmapStages: "S1B",
    previewPath: "/app/property",
    implementedSummary:
      "Global ISO country/IANA timezone/ISO 4217 currency onboarding, brand/building/floor hierarchy, templates, and CSV import.",
    pendingSummary: "Commercial release approval.",
  },
  "staff-roles": {
    id: "staff-roles",
    devStatus: "In Development",
    roadmapStages: "S1A · S1B",
    previewPath: "/app/staff",
    implementedSummary:
      "Tenant-scoped owner/manager/staff RBAC, verified-email gates, and SMTP staff invitations.",
    pendingSummary:
      "Custom granular role matrices and enterprise SSO/SCIM (Stage S6).",
  },
  "reports-analytics": {
    id: "reports-analytics",
    devStatus: "In Development",
    roadmapStages: "S3 · S5",
    previewPath: "/app/reports",
    implementedSummary:
      "Reconciled Daily Manager report, multi-currency Owner Rollup, formula-safe CSV/XLSX exports with SHA-256 lineage digests.",
    pendingSummary:
      "Stage S5 pace forecasting, pickup curves, and BI dashboards.",
  },
  "booking-engine": {
    id: "booking-engine",
    devStatus: "Verified",
    roadmapStages: "S2",
    previewPath: "/app/reservations",
    implementedSummary:
      "Hosted booking preview (/book/[propertyId]), live quote & tax breakdown, atomic 15-minute holds, and reservation creation.",
    pendingSummary:
      "Live PSP checkout activation (disabled until commercial approval).",
  },
  "pms-front-desk": {
    id: "pms-front-desk",
    devStatus: "Verified",
    roadmapStages: "S2",
    previewPath: "/app/front-desk",
    implementedSummary:
      "Stay lifecycle (check-in/out, room moves, cancellations, no-shows), shift handovers, incidents, lost & found, and night audit.",
    pendingSummary: "Commercial release approval.",
  },
  "central-reservations": {
    id: "central-reservations",
    devStatus: "Verified",
    roadmapStages: "S2",
    previewPath: "/app/reservations",
    implementedSummary:
      "Canonical multi-room reservation intake, waitlist management, deposit sweeps, and cross-property CRS transfers.",
    pendingSummary: "Commercial release approval.",
  },
  "group-bookings": {
    id: "group-bookings",
    devStatus: "In Development",
    roadmapStages: "S2 · S5",
    previewPath: "/app/front-desk",
    implementedSummary:
      "Group blocks, room allocations, master reservation linkage, and bulk group check-in/check-out.",
    pendingSummary:
      "Stage S5 group sales proposals, contracts, and event rooming portals.",
  },
  "guest-crm": {
    id: "guest-crm",
    devStatus: "In Development",
    roadmapStages: "S2 · S5",
    previewPath: "/app/guests",
    implementedSummary:
      "Tenant-isolated guest profiles, duplicate detection/merge, append-only consent ledger, registration cards, and GDPR anonymization.",
    pendingSummary:
      "Stage S5 automated guest segmentation and lifecycle campaigns.",
  },
  "inventory-management": {
    id: "inventory-management",
    devStatus: "Verified",
    roadmapStages: "S1B",
    previewPath: "/app/inventory",
    implementedSummary:
      "All accommodation types (rooms/villas/dorms/whole-property exclusivity), date-level capacity, OOO/OOS blocks, allotments, and atomic concurrency locks.",
    pendingSummary: "Commercial release approval.",
  },
  "channel-manager": {
    id: "channel-manager",
    devStatus: "Verified",
    roadmapStages: "S4",
    previewPath: "/app/channels",
    implementedSummary:
      "D-013 universal provider-independent connectivity framework, single-active-route enforcement, encrypted credentials, 365-day ARI sync, retry/DLQ, server-stored webhook HMAC verification, and controlled provider migration (mock sandbox; S4 schema verified in production).",
    pendingSummary:
      "Official partner API specs/sandbox certification (SU API, AxisRooms, direct OTAs) and live OTA approval.",
  },
  "ota-mapping": {
    id: "ota-mapping",
    devStatus: "Verified",
    roadmapStages: "S1B · S4",
    previewPath: "/app/channels",
    implementedSummary:
      "Per-route OTA room category mappings, rate plan mappings, commercial markup/stop-sell rules, and unmapped inventory warnings (verified in production DB).",
    pendingSummary:
      "Live partner extranet mapping sync after commercial approval.",
  },
  "revenue-management": {
    id: "revenue-management",
    devStatus: "In Development",
    roadmapStages: "S3 · S5",
    previewPath: "/app/reports",
    implementedSummary:
      "Reconciled RevPAR, ADR, Occupancy, and room-revenue lineage KPIs.",
    pendingSummary:
      "Stage S5 demand forecasting, yield recommendations, and automated pricing rules.",
  },
  "rate-shopping": {
    id: "rate-shopping",
    devStatus: "Not Started",
    roadmapStages: "S5",
    previewPath: null,
    implementedSummary: "None yet (scheduled in Stage S5).",
    pendingSummary:
      "Competitor rate parity collection, market benchmarks, and external data provider approval.",
  },
  "rate-management": {
    id: "rate-management",
    devStatus: "In Development",
    roadmapStages: "S1B · S5",
    previewPath: "/app/rates",
    implementedSummary:
      "Multi-currency rate plans, derived plans, LOS/CTA/CTD/stop-sell restrictions, worldwide tax rules, role-based override approvals, and quote simulator.",
    pendingSummary: "Stage S5 AI-assisted rate automation.",
  },
  "dynamic-pricing": {
    id: "dynamic-pricing",
    devStatus: "Not Started",
    roadmapStages: "S5",
    previewPath: null,
    implementedSummary: "None yet (scheduled in Stage S5).",
    pendingSummary:
      "Occupancy/lead-time dynamic pricing engine, guardrails, and approval workflows.",
  },
  "google-hotel-ads": {
    id: "google-hotel-ads",
    devStatus: "Not Started",
    roadmapStages: "S5",
    previewPath: null,
    implementedSummary: "None yet (scheduled in Stage S5).",
    pendingSummary:
      "Google Hotel Center ARI feeds, bid/metasearch attribution, and partner certification.",
  },
  "gds-wholesalers": {
    id: "gds-wholesalers",
    devStatus: "In Development",
    roadmapStages: "S4 · S5",
    previewPath: "/app/channels",
    implementedSummary:
      "GDS/Amadeus and B2B wholesaler channel definitions, fail-closed adapter boundary, and wholesale allocation caps.",
    pendingSummary:
      "Stage S4 production DB migration and Stage S5 contracted GDS/wholesaler adapters.",
  },
  housekeeping: {
    id: "housekeeping",
    devStatus: "Verified",
    roadmapStages: "S3",
    previewPath: "/app/housekeeping",
    implementedSummary:
      "Unit housekeeping status state machine, task dispatch, linen & minibar stock ledger, and SLA escalation sweep.",
    pendingSummary: "Commercial release approval.",
  },
  maintenance: {
    id: "maintenance",
    devStatus: "Verified",
    roadmapStages: "S3",
    previewPath: "/app/maintenance",
    implementedSummary:
      "Asset registry, preventive maintenance scheduling, repair tickets, and automatic OOO/OOS inventory block linkage.",
    pendingSummary: "Commercial release approval.",
  },
  "restaurant-pos": {
    id: "restaurant-pos",
    devStatus: "Not Started",
    roadmapStages: "S6",
    previewPath: null,
    implementedSummary: "None yet (scheduled in Stage S6).",
    pendingSummary:
      "Outlet menus, KOT routing, room-charge folio posting, and kitchen billing.",
  },
  "resort-activities": {
    id: "resort-activities",
    devStatus: "Not Started",
    roadmapStages: "S6",
    previewPath: null,
    implementedSummary: "None yet (scheduled in Stage S6).",
    pendingSummary:
      "Spa/experience slots, activity booking schedules, and folio billing.",
  },
  "events-banquets": {
    id: "events-banquets",
    devStatus: "Not Started",
    roadmapStages: "S6",
    previewPath: null,
    implementedSummary: "None yet (scheduled in Stage S6).",
    pendingSummary:
      "Banquet hall calendars, BEOs, catering packages, and event invoicing.",
  },
  "qr-guest-services": {
    id: "qr-guest-services",
    devStatus: "In Development",
    roadmapStages: "S3 · S5 · S6",
    previewPath: "/app/housekeeping",
    implementedSummary:
      "Scoped stay-bound QR guest portal (/qr/[token]), token rotation/expiry, and live housekeeping/concierge service requests.",
    pendingSummary: "Stage S5/S6 QR upsells and in-room dining POS orders.",
  },
  "payments-refunds": {
    id: "payments-refunds",
    devStatus: "Verified",
    roadmapStages: "S2 · S3",
    previewPath: "/app/accounting",
    implementedSummary:
      "Append-only folios, PSP sandbox boundary, payment links, dispute tracking, and audited refund ledger.",
    pendingSummary:
      "Live PSP gateway activation (disabled until commercial approval).",
  },
  "accounting-gst": {
    id: "accounting-gst",
    devStatus: "Verified",
    roadmapStages: "S3",
    previewPath: "/app/accounting",
    implementedSummary:
      "GST/global tax invoices & credit notes, balanced double-entry night-audit journals, cash/bank ledger, and vendor expenses.",
    pendingSummary: "Commercial release approval.",
  },
  "ota-reconciliation": {
    id: "ota-reconciliation",
    devStatus: "Verified",
    roadmapStages: "S4",
    previewPath: "/app/channels",
    implementedSummary:
      "Extranet ARI drift reconciliation with auto-replay and OTA commission/payout variance reconciliation (verified in production DB).",
    pendingSummary: "Live OTA statement feeds after commercial approval.",
  },
  "corporate-ledger": {
    id: "corporate-ledger",
    devStatus: "In Development",
    roadmapStages: "S3 · S5 · S6",
    previewPath: "/app/accounting",
    implementedSummary:
      "Corporate accounts, folio split to city ledger, AR/AP aging buckets, and payment settlement.",
    pendingSummary: "Stage S5/S6 corporate self-service booking portal.",
  },
  "whatsapp-messaging": {
    id: "whatsapp-messaging",
    devStatus: "Not Started",
    roadmapStages: "S5",
    previewPath: null,
    implementedSummary: "None yet (scheduled in Stage S5).",
    pendingSummary:
      "Official WhatsApp BSP integration, opt-in checks, and guest inbox.",
  },
  "whatsapp-automation": {
    id: "whatsapp-automation",
    devStatus: "Not Started",
    roadmapStages: "S5",
    previewPath: null,
    implementedSummary: "None yet (scheduled in Stage S5).",
    pendingSummary:
      "Template-approved booking/check-in/checkout WhatsApp triggers and fallback rules.",
  },
  "ai-automation": {
    id: "ai-automation",
    devStatus: "Not Started",
    roadmapStages: "S5",
    previewPath: null,
    implementedSummary: "None yet (scheduled in Stage S5).",
    pendingSummary:
      "AI operational workflow assistants with human approval guardrails.",
  },
  "ai-chatbot": {
    id: "ai-chatbot",
    devStatus: "Not Started",
    roadmapStages: "S5",
    previewPath: null,
    implementedSummary: "None yet (scheduled in Stage S5).",
    pendingSummary:
      "Property-grounded guest FAQ/concierge chatbot with escalation handoff.",
  },
  "loyalty-promotions": {
    id: "loyalty-promotions",
    devStatus: "In Development",
    roadmapStages: "S2 · S5",
    previewPath: "/app/guests",
    implementedSummary:
      "Promo codes, eligibility rules, and quote validation foundation.",
    pendingSummary:
      "Stage S5 loyalty tiers, points ledger, and member reward redemptions.",
  },
  "marketing-reviews": {
    id: "marketing-reviews",
    devStatus: "In Development",
    roadmapStages: "S2 · S5",
    previewPath: "/app/guests",
    implementedSummary:
      "Marketing consent ledger and booking attribution foundation.",
    pendingSummary:
      "Stage S5 post-stay review collection, reputation inbox, and campaign automation.",
  },
  "multi-property": {
    id: "multi-property",
    devStatus: "In Development",
    roadmapStages: "S1A · S1B · S6",
    previewPath: "/app/property",
    implementedSummary:
      "Multi-country organization/brand/property hierarchy, multi-currency owner rollups, and cross-property CRS transfers.",
    pendingSummary: "Stage S6 franchise/white-label governance tools.",
  },
  "integrations-api": {
    id: "integrations-api",
    devStatus: "In Development",
    roadmapStages: "S1A · S4 · S6",
    previewPath: "/app/channels",
    implementedSummary:
      "D-013 connectivity provider registry, adapter contracts, encrypted credential vault, and webhook/outbox monitoring.",
    pendingSummary:
      "Stage S4 production DB migration and Stage S6 public developer API & OAuth apps.",
  },
  "security-audit": {
    id: "security-audit",
    devStatus: "In Development",
    roadmapStages: "S1A · S6",
    previewPath: "/app/settings",
    implementedSummary:
      "113-table RLS isolation, 18 append-only ledgers, active session management, CSRF/HSTS/CSP headers, and Super Admin audit trail.",
    pendingSummary:
      "Stage S6 enterprise MFA/SSO enforcement and compliance export packs.",
  },
  "subscription-billing": {
    id: "subscription-billing",
    devStatus: "Verified",
    roadmapStages: "S1A · S3",
    previewPath: "/app/subscription",
    implementedSummary:
      "Plan catalog, property subscriptions, SaaS invoicing, and dunning state machine (paid checkout disabled).",
    pendingSummary:
      "Live billing gateway activation after commercial sign-off.",
  },
  settings: {
    id: "settings",
    devStatus: "Verified",
    roadmapStages: "S1A · S1B",
    previewPath: "/app/settings",
    implementedSummary:
      "Account security, password reset, email verification, active session revocation, and workspace preferences.",
    pendingSummary: "Commercial release approval.",
  },
});

export function getModuleVisibility(id: string): ModuleVisibilityEntry {
  return (
    moduleVisibilityMap[id] ?? {
      id,
      devStatus: "Not Started",
      roadmapStages: "Planned",
      previewPath: null,
      implementedSummary: "None yet.",
      pendingSummary: "Scheduled on master roadmap.",
    }
  );
}

export function getModuleVisibilitySummary() {
  const counts: Record<ModuleDevelopmentStatus, number> = {
    Verified: 0,
    "Ready for Internal Testing": 0,
    "In Development": 0,
    "Not Started": 0,
  };
  let previewableCount = 0;
  for (const m of modules) {
    const v = getModuleVisibility(m.id);
    counts[v.devStatus] += 1;
    if (v.previewPath) previewableCount += 1;
  }
  return {
    total: modules.length,
    previewableCount,
    counts,
  };
}
