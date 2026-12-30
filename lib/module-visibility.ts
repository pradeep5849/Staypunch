import { modules, externalIntegrationLocks } from "./modules";

export type ModuleAvailabilityStatus = "available" | "partial" | "coming_soon";

export interface ModuleVisibilityEntry {
  id: string;
  availability: ModuleAvailabilityStatus;
  workspacePath: string;
  /** Backwards-compatible alias for workspacePath. */
  previewPath: string;
  externalIntegrationDisabled: boolean;
  externalIntegrationNote: string | null;
  implementedSummary: string;
  pendingSummary: string | null;
}

const rawModuleEntries: Record<
  string,
  {
    workspacePath: string;
    implementedSummary: string;
    pendingSummary?: string;
  }
> = {
  dashboard: {
    workspacePath: "/app",
    implementedSummary:
      "Property overview, operational metrics, quick actions, and multi-property switcher.",
  },
  "property-setup": {
    workspacePath: "/app/property",
    implementedSummary:
      "Global ISO country, IANA timezone, and ISO 4217 currency configuration, property photos, amenities, policies, buildings, floors, templates, and CSV import.",
  },
  "staff-roles": {
    workspacePath: "/app/staff",
    implementedSummary:
      "Property staff invitations, role assignment, permission editing, removal, and custom granular RBAC role management.",
  },
  "reports-analytics": {
    workspacePath: "/app/reports",
    implementedSummary:
      "Reconciled Daily Manager report, multi-currency Owner Rollup, TRevPAR/GOPPAR analytics, and formula-safe CSV/XLSX exports with SHA-256 lineage digests.",
  },
  "booking-engine": {
    workspacePath: "/app/reservations",
    implementedSummary:
      "Interactive guest-facing direct booking engine (/book/[propertyId]), mobile booking, embeddable website widget, live pricing, promo codes, 15-minute inventory holds, and confirmation.",
  },
  "pms-front-desk": {
    workspacePath: "/app/front-desk",
    implementedSummary:
      "Stay lifecycle (check-in, room allocation, room transfers, check-out, cancellations, no-shows), shift handovers, incidents, lost & found, and night audit.",
  },
  "central-reservations": {
    workspacePath: "/app/reservations",
    implementedSummary:
      "Canonical multi-room reservation intake, modification, waitlist management, deposit sweeps, and cross-property CRS transfers.",
  },
  "group-bookings": {
    workspacePath: "/app/front-desk",
    implementedSummary:
      "Group blocks, room allocations, bulk check-in/out, and multi-currency group & wedding sales pipeline.",
  },
  "guest-crm": {
    workspacePath: "/app/guests",
    implementedSummary:
      "Organization-scoped guest profiles, duplicate merge, append-only consent ledger, registration cards, GDPR anonymization, and masked digital KYC.",
  },
  "inventory-management": {
    workspacePath: "/app/inventory",
    implementedSummary:
      "All accommodation types (rooms, cottages, villas, tents, dorm beds, whole-property exclusivity, spaces), availability calendar, OOO/OOS blocks, allotments, and atomic concurrency locks.",
  },
  "channel-manager": {
    workspacePath: "/app/channels",
    implementedSummary:
      "Provider-independent OTA connectivity management, per-OTA routing, encrypted credentials, 365-day ARI sync simulation, retry/DLQ queues, and controlled provider migration.",
  },
  "ota-mapping": {
    workspacePath: "/app/channels",
    implementedSummary:
      "Per-route OTA room category mappings, rate plan mappings, commercial markup and stop-sell rules, and unmapped inventory warnings.",
  },
  "revenue-management": {
    workspacePath: "/app/revenue",
    implementedSummary:
      "Reconciled Occupancy, ADR, RevPAR, TRevPAR, and GOPPAR tracking, monthly budgets, demand event overlays, channel net-mix, and forecast backtesting.",
  },
  "rate-shopping": {
    workspacePath: "/app/revenue",
    implementedSummary:
      "Competitor rate parity snapshot logging, parity gap tracking, and metasearch landing-page parity monitoring.",
  },
  "rate-management": {
    workspacePath: "/app/rates",
    implementedSummary:
      "Per-room and per-person occupancy pricing (1 to N guests), adult/child/infant age bands, extra beds, meal plans, seasonal/weekend rates, restrictions, and worldwide tax rules.",
  },
  "dynamic-pricing": {
    workspacePath: "/app/revenue",
    implementedSummary:
      "Occupancy and lead-time dynamic pricing rules with hard min/max bounds, explainable recommendations, confidence scores, and approval audit history.",
  },
  "google-hotel-ads": {
    workspacePath: "/app/growth",
    implementedSummary:
      "Google Hotel Ads and Free Booking Links feed profile configuration, price parity eligibility checks, and campaign ROAS attribution tracking.",
  },
  "gds-wholesalers": {
    workspacePath: "/app/growth",
    implementedSummary:
      "Contracted corporate and travel-agent net rates, allotment caps, and GDS/wholesaler feed configuration.",
  },
  housekeeping: {
    workspacePath: "/app/housekeeping",
    implementedSummary:
      "Room housekeeping status workflow, task dispatch, linen & minibar stock ledger, and SLA escalation sweeps.",
  },
  maintenance: {
    workspacePath: "/app/maintenance",
    implementedSummary:
      "Asset registry, preventive maintenance schedules, repair tickets, and automatic OOO/OOS inventory block linkage.",
  },
  "restaurant-pos": {
    workspacePath: "/app/pos",
    implementedSummary:
      "Multi-outlet F&B POS, dining tables, menu & retail SKUs, Kitchen Order Tickets (KOT), room-charge folio posting and audited reversals, meal-plan entitlements, and stock ledgers.",
  },
  "resort-activities": {
    workspacePath: "/app/activities",
    implementedSummary:
      "Spa rooms, therapists, equipment, and resort activity scheduling with overlap protection, mandatory safety waivers, concierge transfers, and owner statements.",
  },
  "events-banquets": {
    workspacePath: "/app/banquets",
    implementedSummary:
      "Banquet halls and lawns, venue overlap protection, wedding & conference proposals, exact minor-unit margin calculator, and Banquet Event Orders (BEOs).",
  },
  "qr-guest-services": {
    workspacePath: "/app/pos",
    implementedSummary:
      "Scoped stay-bound QR guest portal (/qr/[token]), token rotation/expiry, housekeeping & concierge requests, and QR in-room dining POS ordering.",
  },
  "payments-refunds": {
    workspacePath: "/app/accounting",
    implementedSummary:
      "Append-only guest folios, manual & sandbox payment recording, payment link generation, dispute tracking, and audited refunds.",
  },
  "accounting-gst": {
    workspacePath: "/app/accounting",
    implementedSummary:
      "Printable GST and global tax invoices, credit notes, balanced double-entry night-audit journals, cash/bank ledger, and vendor expense tracking.",
  },
  "ota-reconciliation": {
    workspacePath: "/app/channels",
    implementedSummary:
      "Extranet ARI drift reconciliation with replay queue and OTA commission/payout variance reconciliation.",
  },
  "corporate-ledger": {
    workspacePath: "/app/accounting",
    implementedSummary:
      "Corporate accounts, folio split to city ledger, AR/AP aging buckets, contracted corporate net rates, and owner split statements.",
  },
  "whatsapp-messaging": {
    workspacePath: "/app/messaging",
    implementedSummary:
      "Message template management, strict opt-in/opt-out consent gates, and append-only unified guest inbox.",
  },
  "whatsapp-automation": {
    workspacePath: "/app/messaging",
    implementedSummary:
      "Booking, pre-arrival, during-stay, post-stay, and abandoned-cart lifecycle journey builder with enforced consent checks.",
  },
  "ai-automation": {
    workspacePath: "/app/messaging",
    implementedSummary:
      "Human-in-the-loop reply drafting, dynamic pricing rationale explanations, and forecast drift alerts.",
  },
  "ai-chatbot": {
    workspacePath: "/app/messaging",
    implementedSummary:
      "Property-grounded FAQ concierge citing authored property knowledge entries with automatic human handoff on refunds, disputes, or emergencies.",
  },
  "loyalty-promotions": {
    workspacePath: "/app/messaging",
    implementedSummary:
      "Promotional codes, loyalty tiers (Silver/Gold/Platinum), referral codes, and append-only loyalty points ledger.",
  },
  "marketing-reviews": {
    workspacePath: "/app/growth",
    implementedSummary:
      "Post-stay review and survey resolution, conversion funnels, consent-gated abandoned-cart recovery, Schema.org SEO builder, and content health scoring.",
  },
  "multi-property": {
    workspacePath: "/app/property",
    implementedSummary:
      "Multi-country organization, brand, and property management, cross-property workspace switching, multi-currency owner rollups, and CRS transfers.",
  },
  "integrations-api": {
    workspacePath: "/app/enterprise",
    implementedSummary:
      "Public API client keys (SHA-256 hashed), outbound webhook configuration, franchise standards, and external connector configuration.",
  },
  "security-audit": {
    workspacePath: "/app/enterprise",
    implementedSummary:
      "Multi-tenant RLS isolation, append-only audit ledgers, TOTP MFA with recovery codes, Enterprise SSO configuration, custom RBAC, and fraud risk scoring.",
  },
  "subscription-billing": {
    workspacePath: "/app/subscription",
    implementedSummary:
      "Subscription plan details, property entitlements, and SaaS billing history.",
  },
  settings: {
    workspacePath: "/app/settings",
    implementedSummary:
      "Account security, TOTP MFA enrollment, password management, email verification, and active session revocation.",
  },
};

export const moduleVisibilityMap: Readonly<
  Record<string, ModuleVisibilityEntry>
> = Object.freeze(
  Object.fromEntries(
    modules.map((m) => {
      const raw = rawModuleEntries[m.id];
      const externalIntegrationNote = externalIntegrationLocks[m.id] ?? null;
      const externalIntegrationDisabled = Boolean(externalIntegrationNote);
      const workspacePath = raw?.workspacePath ?? "/app/modules";
      return [
        m.id,
        {
          id: m.id,
          availability: (externalIntegrationDisabled
            ? "partial"
            : "available") as ModuleAvailabilityStatus,
          workspacePath,
          previewPath: workspacePath,
          externalIntegrationDisabled,
          externalIntegrationNote,
          implementedSummary: raw?.implementedSummary ?? m.description,
          pendingSummary: externalIntegrationNote,
        } satisfies ModuleVisibilityEntry,
      ];
    }),
  ),
);

export function getModuleVisibility(id: string): ModuleVisibilityEntry {
  return (
    moduleVisibilityMap[id] ?? {
      id,
      availability: "coming_soon",
      workspacePath: "/app/modules",
      previewPath: "/app/modules",
      externalIntegrationDisabled: false,
      externalIntegrationNote: null,
      implementedSummary: "Planned module.",
      pendingSummary: "Coming Soon.",
    }
  );
}

export function getModuleVisibilitySummary() {
  const counts: Record<ModuleAvailabilityStatus, number> = {
    available: 0,
    partial: 0,
    coming_soon: 0,
  };
  let accessibleCount = 0;
  let externalLockedCount = 0;
  for (const m of modules) {
    const v = getModuleVisibility(m.id);
    counts[v.availability] += 1;
    if (v.availability !== "coming_soon") accessibleCount += 1;
    if (v.externalIntegrationDisabled) externalLockedCount += 1;
  }
  return {
    total: modules.length,
    accessibleCount,
    externalLockedCount,
    counts,
  };
}
