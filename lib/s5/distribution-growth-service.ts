import type { PoolClient } from "pg";
import { z } from "zod";
import { audit } from "../db";
import { getEffectiveGuestConsents } from "../s2/guest-crm";
import { HttpError, type Actor } from "../security";

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const isoCurrency = z.string().regex(/^[A-Z]{3}$/);

const contractedPartnerRateSchema = z
  .object({
    propertyId: z.string().uuid(),
    corporateAccountId: z.string().uuid().nullable().optional(),
    partnerKind: z
      .enum(["corporate", "travel_agent", "wholesaler"])
      .default("corporate"),
    partnerCode: z.string().regex(/^[A-Z0-9_-]{2,40}$/),
    partnerName: z.string().trim().min(2).max(160),
    roomTypeId: z.string().uuid().nullable().optional(),
    currencyCode: isoCurrency,
    contractedNetRateMinor: z.coerce.bigint().min(BigInt(1)),
    commissionBps: z.coerce.number().int().min(0).max(5000).default(0),
    allotmentCap: z.coerce.number().int().min(0).default(0),
    validFrom: isoDate,
    validTo: isoDate,
    status: z
      .enum(["draft", "active", "suspended", "expired"])
      .default("active"),
  })
  .refine((d) => d.validTo >= d.validFrom, "validTo must be >= validFrom");

const metasearchFeedProfileSchema = z.object({
  propertyId: z.string().uuid(),
  channelKind: z.enum([
    "google_hotel_ads",
    "google_free_booking_links",
    "gds_amadeus",
    "gds_sabre",
    "gds_travelport",
    "wholesale_bedbank",
  ]),
  partnerMode: z
    .enum(["sandbox_mock", "approved_connectivity_partner", "direct_certified"])
    .default("sandbox_mock"),
  partnerLabel: z.string().trim().min(2).max(120),
  feedCurrency: isoCurrency,
  landingPageUrl: z.string().max(400).default(""),
  commercialAgreementStatus: z
    .enum(["pending_approval", "sandbox_certified", "suspended"])
    .default("pending_approval"),
  sandboxEnabled: z.boolean().default(true),
});

const priceParityCheckSchema = z.object({
  propertyId: z.string().uuid(),
  feedProfileId: z.string().uuid().nullable().optional(),
  checkDate: isoDate,
  stayDate: isoDate,
  currencyCode: isoCurrency,
  feedPriceMinor: z.coerce.bigint().min(BigInt(1)),
  landingPagePriceMinor: z.coerce.bigint().min(BigInt(1)),
  contentComplete: z.boolean().default(true),
  notes: z.string().max(500).default(""),
});

const marketingCampaignSchema = z.object({
  propertyId: z.string().uuid(),
  campaignCode: z.string().regex(/^[a-z0-9_-]{2,64}$/),
  campaignName: z.string().trim().min(2).max(160),
  channel: z
    .enum([
      "google_ads",
      "google_hotel_ads",
      "email",
      "whatsapp",
      "social",
      "promo_code",
      "metasearch",
    ])
    .default("google_ads"),
  utmSource: z.string().max(80).default(""),
  utmMedium: z.string().max(80).default(""),
  utmCampaign: z.string().max(120).default(""),
  promoCodeId: z.string().uuid().nullable().optional(),
  currencyCode: isoCurrency,
  spendMinor: z.coerce.bigint().min(BigInt(0)).default(BigInt(0)),
  attributedRevenueMinor: z.coerce.bigint().min(BigInt(0)).default(BigInt(0)),
  impressions: z.coerce.number().int().min(0).default(0),
  clicks: z.coerce.number().int().min(0).default(0),
  bookingStarts: z.coerce.number().int().min(0).default(0),
  confirmedBookings: z.coerce.number().int().min(0).default(0),
  status: z
    .enum(["draft", "sandbox_active", "paused", "completed"])
    .default("sandbox_active"),
});

const abandonedCartSchema = z
  .object({
    propertyId: z.string().uuid(),
    guestId: z.string().uuid().nullable().optional(),
    guestEmail: z.string().max(180).default(""),
    roomTypeId: z.string().uuid().nullable().optional(),
    checkIn: isoDate,
    checkOut: isoDate,
    currencyCode: isoCurrency,
    quotedTotalMinor: z.coerce.bigint().min(BigInt(1)),
    utmSource: z.string().max(80).default(""),
  })
  .refine((d) => d.checkOut > d.checkIn, "checkOut must be after checkIn");

const recoverCartSchema = z.object({
  propertyId: z.string().uuid(),
  cartId: z.string().uuid(),
  channel: z.enum(["email", "whatsapp"]).default("email"),
});

const websitePageSchema = z.object({
  propertyId: z.string().uuid(),
  slug: z.string().regex(/^[a-z0-9-]{1,80}$/),
  locale: z.string().trim().min(2).max(16).default("en"),
  pageTitle: z.string().trim().min(2).max(160),
  metaDescription: z.string().max(320).default(""),
  heroHeadline: z.string().max(180).default(""),
  bodyMarkdown: z.string().max(12000).default(""),
  schemaType: z
    .enum(["Hotel", "Resort", "LodgingBusiness", "BedAndBreakfast", "Hostel"])
    .default("Hotel"),
  publishState: z
    .enum(["draft_preview", "internal_preview_ready"])
    .default("draft_preview"),
});

const otaContentLocalizationSchema = z.object({
  propertyId: z.string().uuid(),
  channelId: z.string().trim().min(2).max(64),
  locale: z.string().trim().min(2).max(16).default("en"),
  localizedTitle: z.string().trim().min(2).max(180),
  localizedDescription: z.string().max(6000).default(""),
  amenityHighlights: z.array(z.string().trim().min(1).max(80)).default([]),
  photoCount: z.coerce.number().int().min(0).default(0),
  channelPromoLabel: z.string().max(120).default(""),
  channelPromoDiscountBps: z.coerce.number().int().min(0).max(5000).default(0),
});

const groupSalesLeadSchema = z
  .object({
    propertyId: z.string().uuid(),
    leadCode: z.string().regex(/^[A-Z0-9_-]{2,40}$/),
    accountName: z.string().trim().min(2).max(160),
    eventKind: z
      .enum([
        "corporate_group",
        "wedding",
        "conference",
        "tour_series",
        "retreat",
        "banquet",
      ])
      .default("corporate_group"),
    checkIn: isoDate,
    checkOut: isoDate,
    roomNightsRequested: z.coerce.number().int().min(1),
    currencyCode: isoCurrency,
    projectedRevenueMinor: z.coerce.bigint().min(BigInt(0)),
    winProbabilityPct: z.coerce.number().int().min(0).max(100).default(25),
    pipelineStage: z
      .enum([
        "inquiry",
        "qualified",
        "proposal_sent",
        "negotiation",
        "won",
        "lost",
      ])
      .default("inquiry"),
    assignedSalesUserId: z.string().uuid().nullable().optional(),
    linkedGroupBookingId: z.string().uuid().nullable().optional(),
    notes: z.string().max(2000).default(""),
  })
  .refine((d) => d.checkOut > d.checkIn, "checkOut must be after checkIn");

// --- Pure deterministic commercial intelligence & growth helpers ---

export function evaluatePriceParity(params: {
  feedPriceMinor: bigint;
  landingPagePriceMinor: bigint;
  contentComplete: boolean;
}) {
  const varianceMinor = params.landingPagePriceMinor - params.feedPriceMinor;
  const varianceBps = Math.round(
    (Number(varianceMinor) / Number(params.feedPriceMinor)) * 10000,
  );
  const absBps = Math.abs(varianceBps);
  const parityStatus: "match" | "minor_drift" | "parity_violation" =
    absBps === 0 ? "match" : absBps <= 200 ? "minor_drift" : "parity_violation";
  const eligibilityStatus: "eligible" | "warning" | "ineligible" =
    !params.contentComplete || parityStatus === "parity_violation"
      ? "ineligible"
      : parityStatus === "minor_drift"
        ? "warning"
        : "eligible";
  return { varianceMinor, varianceBps, parityStatus, eligibilityStatus };
}

export function computeCampaignRoasAndFunnel(params: {
  spendMinor: bigint;
  attributedRevenueMinor: bigint;
  impressions: number;
  clicks: number;
  bookingStarts: number;
  confirmedBookings: number;
}) {
  const roas =
    params.spendMinor > BigInt(0)
      ? Number(
          (
            Number(params.attributedRevenueMinor) / Number(params.spendMinor)
          ).toFixed(2),
        )
      : null;
  const ctrPct =
    params.impressions > 0
      ? Number(((params.clicks / params.impressions) * 100).toFixed(2))
      : 0;
  const startRatePct =
    params.clicks > 0
      ? Number(((params.bookingStarts / params.clicks) * 100).toFixed(2))
      : 0;
  const bookingConversionPct =
    params.clicks > 0
      ? Number(((params.confirmedBookings / params.clicks) * 100).toFixed(2))
      : 0;
  const cartCompletionPct =
    params.bookingStarts > 0
      ? Number(
          ((params.confirmedBookings / params.bookingStarts) * 100).toFixed(2),
        )
      : 0;
  const cpaMinor =
    params.confirmedBookings > 0
      ? params.spendMinor / BigInt(params.confirmedBookings)
      : null;
  return {
    roas,
    ctrPct,
    startRatePct,
    bookingConversionPct,
    cartCompletionPct,
    cpaMinor: cpaMinor !== null ? cpaMinor.toString() : null,
  };
}

export function buildPropertySeoJsonLd(params: {
  propertyName: string;
  schemaType:
    "Hotel" | "Resort" | "LodgingBusiness" | "BedAndBreakfast" | "Hostel";
  pageTitle: string;
  metaDescription: string;
  city: string;
  countryCode: string;
  currencyCode: string;
  locale: string;
  slug: string;
  roomCategoryNames: string[];
}) {
  const description =
    params.metaDescription.trim() ||
    `${params.propertyName} — direct booking information and accommodation details.`;
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": params.schemaType,
    name: params.propertyName,
    headline: params.pageTitle,
    description,
    inLanguage: params.locale,
    currenciesAccepted: params.currencyCode,
    address: {
      "@type": "PostalAddress",
      addressLocality: params.city || "Local destination",
      addressCountry: params.countryCode || "US",
    },
    makesOffer: params.roomCategoryNames.map((name) => ({
      "@type": "Offer",
      itemOffered: {
        "@type": "HotelRoom",
        name,
      },
      priceCurrency: params.currencyCode,
    })),
  };
  const aiSearchSummary = `${params.propertyName} (${params.schemaType}) in ${params.city || params.countryCode}: accepts ${params.currencyCode}; categories: ${params.roomCategoryNames.length ? params.roomCategoryNames.join(", ") : "Standard accommodations"}; page /${params.slug} (${params.locale}).`;
  return { jsonLd, aiSearchSummary };
}

export function computeOtaContentHealthScore(params: {
  localizedTitle: string;
  localizedDescription: string;
  amenityHighlights: string[];
  photoCount: number;
  locale: string;
}) {
  let score = 0;
  const findings: string[] = [];

  const titleLen = params.localizedTitle.trim().length;
  if (titleLen >= 10 && titleLen <= 120) {
    score += 20;
  } else {
    score += 10;
    findings.push("Optimize localized title length to 10–120 characters.");
  }

  const descLen = params.localizedDescription.trim().length;
  if (descLen >= 120) {
    score += 30;
  } else if (descLen >= 40) {
    score += 15;
    findings.push(
      "Expand localized description to at least 120 characters for OTA ranking.",
    );
  } else {
    findings.push("Add a localized property description (>= 120 characters).");
  }

  if (params.amenityHighlights.length >= 4) {
    score += 20;
  } else if (params.amenityHighlights.length >= 1) {
    score += 10;
    findings.push("List at least 4 key amenity highlights.");
  } else {
    findings.push("No amenity highlights configured for this locale.");
  }

  if (params.photoCount >= 8) {
    score += 20;
  } else if (params.photoCount >= 3) {
    score += 10;
    findings.push("Upload at least 8 high-resolution photos for this channel.");
  } else {
    findings.push("Insufficient photo count (< 3 photos).");
  }

  if (/^[a-z]{2}(-[A-Z]{2})?$/.test(params.locale)) {
    score += 10;
  } else {
    score += 5;
    findings.push("Use BCP-47 locale format (e.g. en, en-US, fr-FR).");
  }

  return { healthScore: Math.min(100, score), findings };
}

export function computeGroupPipelineRollup(
  leads: Array<{
    currencyCode: string;
    projectedRevenueMinor: bigint;
    winProbabilityPct: number;
    pipelineStage: string;
    roomNightsRequested: number;
    assignedSalesUserId: string | null;
  }>,
) {
  const byCurrency: Record<
    string,
    {
      currencyCode: string;
      leadCount: number;
      roomNightsTotal: number;
      totalProjectedMinor: string;
      weightedProjectedMinor: string;
      wonMinor: string;
    }
  > = {};
  const stageCounts: Record<string, number> = {
    inquiry: 0,
    qualified: 0,
    proposal_sent: 0,
    negotiation: 0,
    won: 0,
    lost: 0,
  };
  const bySalesOwner: Record<
    string,
    {
      ownerId: string;
      leadCount: number;
      wonCount: number;
      roomNightsTotal: number;
    }
  > = {};

  for (const lead of leads) {
    stageCounts[lead.pipelineStage] =
      (stageCounts[lead.pipelineStage] ?? 0) + 1;
    const ownerKey = lead.assignedSalesUserId ?? "unassigned";
    if (!bySalesOwner[ownerKey]) {
      bySalesOwner[ownerKey] = {
        ownerId: ownerKey,
        leadCount: 0,
        wonCount: 0,
        roomNightsTotal: 0,
      };
    }
    bySalesOwner[ownerKey].leadCount += 1;
    bySalesOwner[ownerKey].roomNightsTotal += lead.roomNightsRequested;
    if (lead.pipelineStage === "won") bySalesOwner[ownerKey].wonCount += 1;

    const cur = lead.currencyCode;
    const prev = byCurrency[cur] ?? {
      currencyCode: cur,
      leadCount: 0,
      roomNightsTotal: 0,
      totalProjectedMinor: "0",
      weightedProjectedMinor: "0",
      wonMinor: "0",
    };
    const isLost = lead.pipelineStage === "lost";
    const isWon = lead.pipelineStage === "won";
    const weighted = isLost
      ? BigInt(0)
      : isWon
        ? lead.projectedRevenueMinor
        : (lead.projectedRevenueMinor * BigInt(lead.winProbabilityPct)) /
          BigInt(100);
    byCurrency[cur] = {
      currencyCode: cur,
      leadCount: prev.leadCount + 1,
      roomNightsTotal: prev.roomNightsTotal + lead.roomNightsRequested,
      totalProjectedMinor: (
        BigInt(prev.totalProjectedMinor) +
        (isLost ? BigInt(0) : lead.projectedRevenueMinor)
      ).toString(),
      weightedProjectedMinor: (
        BigInt(prev.weightedProjectedMinor) + weighted
      ).toString(),
      wonMinor: (
        BigInt(prev.wonMinor) + (isWon ? lead.projectedRevenueMinor : BigInt(0))
      ).toString(),
    };
  }

  return {
    byCurrency: Object.values(byCurrency),
    stageCounts,
    bySalesOwner: Object.values(bySalesOwner),
  };
}

// --- Database-backed services ---

async function assertGuestInPropertyOrg(
  db: PoolClient,
  propertyId: string,
  guestId: string,
) {
  const row = (
    await db.query(
      "SELECT g.id FROM guests g JOIN properties p ON p.organization_id=g.organization_id WHERE g.id=$1 AND p.id=$2",
      [guestId, propertyId],
    )
  ).rows[0];
  if (!row) throw new HttpError(404, "Guest not found for property");
}

export async function upsertContractedPartnerRate(
  db: PoolClient,
  actor: Actor,
  rawInput: unknown,
) {
  const d = contractedPartnerRateSchema.parse(rawInput);
  if (d.roomTypeId) {
    const rt = await db.query(
      "SELECT id FROM room_types WHERE id=$1 AND property_id=$2",
      [d.roomTypeId, d.propertyId],
    );
    if (!rt.rowCount) throw new HttpError(404, "Room category not found");
  }
  const row = (
    await db.query(
      `INSERT INTO contracted_partner_rates(
         property_id, corporate_account_id, partner_kind, partner_code, partner_name,
         room_type_id, currency_code, contracted_net_rate_minor, commission_bps,
         allotment_cap, valid_from, valid_to, status, created_by
       ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
       ON CONFLICT(property_id, partner_code) DO UPDATE SET
         corporate_account_id=EXCLUDED.corporate_account_id,
         partner_kind=EXCLUDED.partner_kind,
         partner_name=EXCLUDED.partner_name,
         room_type_id=EXCLUDED.room_type_id,
         currency_code=EXCLUDED.currency_code,
         contracted_net_rate_minor=EXCLUDED.contracted_net_rate_minor,
         commission_bps=EXCLUDED.commission_bps,
         allotment_cap=EXCLUDED.allotment_cap,
         valid_from=EXCLUDED.valid_from,
         valid_to=EXCLUDED.valid_to,
         status=EXCLUDED.status
       RETURNING *`,
      [
        d.propertyId,
        d.corporateAccountId ?? null,
        d.partnerKind,
        d.partnerCode,
        d.partnerName,
        d.roomTypeId ?? null,
        d.currencyCode,
        d.contractedNetRateMinor.toString(),
        d.commissionBps,
        d.allotmentCap,
        d.validFrom,
        d.validTo,
        d.status,
        actor.id,
      ],
    )
  ).rows[0];
  await audit(
    db,
    actor.id,
    "s5.contracted_partner_rate.upsert",
    "property",
    d.propertyId,
  );
  return row;
}

export async function upsertMetasearchFeedProfile(
  db: PoolClient,
  actor: Actor,
  rawInput: unknown,
) {
  const d = metasearchFeedProfileSchema.parse(rawInput);
  // Fail-closed: live_production_enabled is always false (also locked by DB CHECK constraint).
  const row = (
    await db.query(
      `INSERT INTO metasearch_feed_profiles(
         property_id, channel_kind, partner_mode, partner_label, feed_currency,
         landing_page_url, commercial_agreement_status, sandbox_enabled,
         live_production_enabled, last_feed_checked_at, created_by
       ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,false,now(),$9)
       ON CONFLICT(property_id, channel_kind) DO UPDATE SET
         partner_mode=EXCLUDED.partner_mode,
         partner_label=EXCLUDED.partner_label,
         feed_currency=EXCLUDED.feed_currency,
         landing_page_url=EXCLUDED.landing_page_url,
         commercial_agreement_status=EXCLUDED.commercial_agreement_status,
         sandbox_enabled=EXCLUDED.sandbox_enabled,
         live_production_enabled=false,
         last_feed_checked_at=now()
       RETURNING *`,
      [
        d.propertyId,
        d.channelKind,
        d.partnerMode,
        d.partnerLabel,
        d.feedCurrency,
        d.landingPageUrl,
        d.commercialAgreementStatus,
        d.sandboxEnabled,
        actor.id,
      ],
    )
  ).rows[0];
  await audit(
    db,
    actor.id,
    "s5.metasearch_feed_profile.upsert",
    "property",
    d.propertyId,
  );
  return row;
}

export async function recordPriceParityCheck(
  db: PoolClient,
  actor: Actor,
  rawInput: unknown,
) {
  const d = priceParityCheckSchema.parse(rawInput);
  if (d.feedProfileId) {
    const fp = await db.query(
      "SELECT id FROM metasearch_feed_profiles WHERE id=$1 AND property_id=$2",
      [d.feedProfileId, d.propertyId],
    );
    if (!fp.rowCount)
      throw new HttpError(404, "Metasearch feed profile not found");
  }
  const evalResult = evaluatePriceParity({
    feedPriceMinor: d.feedPriceMinor,
    landingPagePriceMinor: d.landingPagePriceMinor,
    contentComplete: d.contentComplete,
  });
  const row = (
    await db.query(
      `INSERT INTO price_parity_checks(
         property_id, feed_profile_id, check_date, stay_date, currency_code,
         feed_price_minor, landing_page_price_minor, variance_minor, variance_bps,
         parity_status, eligibility_status, content_complete, notes, checked_by
       ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
       RETURNING *`,
      [
        d.propertyId,
        d.feedProfileId ?? null,
        d.checkDate,
        d.stayDate,
        d.currencyCode,
        d.feedPriceMinor.toString(),
        d.landingPagePriceMinor.toString(),
        evalResult.varianceMinor.toString(),
        evalResult.varianceBps,
        evalResult.parityStatus,
        evalResult.eligibilityStatus,
        d.contentComplete,
        d.notes,
        actor.id,
      ],
    )
  ).rows[0];
  await audit(
    db,
    actor.id,
    "s5.price_parity_check.create",
    "property",
    d.propertyId,
  );
  return row;
}

export async function upsertMarketingCampaign(
  db: PoolClient,
  actor: Actor,
  rawInput: unknown,
) {
  const d = marketingCampaignSchema.parse(rawInput);
  const row = (
    await db.query(
      `INSERT INTO marketing_campaigns(
         property_id, campaign_code, campaign_name, channel,
         utm_source, utm_medium, utm_campaign, promo_code_id,
         currency_code, spend_minor, attributed_revenue_minor,
         impressions, clicks, booking_starts, confirmed_bookings, status, created_by
       ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
       ON CONFLICT(property_id, campaign_code) DO UPDATE SET
         campaign_name=EXCLUDED.campaign_name,
         channel=EXCLUDED.channel,
         utm_source=EXCLUDED.utm_source,
         utm_medium=EXCLUDED.utm_medium,
         utm_campaign=EXCLUDED.utm_campaign,
         promo_code_id=EXCLUDED.promo_code_id,
         currency_code=EXCLUDED.currency_code,
         spend_minor=EXCLUDED.spend_minor,
         attributed_revenue_minor=EXCLUDED.attributed_revenue_minor,
         impressions=EXCLUDED.impressions,
         clicks=EXCLUDED.clicks,
         booking_starts=EXCLUDED.booking_starts,
         confirmed_bookings=EXCLUDED.confirmed_bookings,
         status=EXCLUDED.status
       RETURNING *`,
      [
        d.propertyId,
        d.campaignCode,
        d.campaignName,
        d.channel,
        d.utmSource,
        d.utmMedium,
        d.utmCampaign,
        d.promoCodeId ?? null,
        d.currencyCode,
        d.spendMinor.toString(),
        d.attributedRevenueMinor.toString(),
        d.impressions,
        d.clicks,
        d.bookingStarts,
        d.confirmedBookings,
        d.status,
        actor.id,
      ],
    )
  ).rows[0];
  await audit(
    db,
    actor.id,
    "s5.marketing_campaign.upsert",
    "property",
    d.propertyId,
  );
  return {
    ...row,
    metrics: computeCampaignRoasAndFunnel({
      spendMinor: d.spendMinor,
      attributedRevenueMinor: d.attributedRevenueMinor,
      impressions: d.impressions,
      clicks: d.clicks,
      bookingStarts: d.bookingStarts,
      confirmedBookings: d.confirmedBookings,
    }),
  };
}

export async function recordAbandonedBookingCart(
  db: PoolClient,
  actor: Actor,
  rawInput: unknown,
) {
  const d = abandonedCartSchema.parse(rawInput);
  if (d.guestId) {
    await assertGuestInPropertyOrg(db, d.propertyId, d.guestId);
  }
  const row = (
    await db.query(
      `INSERT INTO abandoned_booking_carts(
         property_id, guest_id, guest_email, room_type_id,
         check_in, check_out, currency_code, quoted_total_minor, utm_source
       ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)
       RETURNING *`,
      [
        d.propertyId,
        d.guestId ?? null,
        d.guestEmail,
        d.roomTypeId ?? null,
        d.checkIn,
        d.checkOut,
        d.currencyCode,
        d.quotedTotalMinor.toString(),
        d.utmSource,
      ],
    )
  ).rows[0];
  await audit(
    db,
    actor.id,
    "s5.abandoned_cart.record",
    "property",
    d.propertyId,
  );
  return row;
}

export async function triggerAbandonedCartRecovery(
  db: PoolClient,
  actor: Actor,
  rawInput: unknown,
) {
  const d = recoverCartSchema.parse(rawInput);
  const cart = (
    await db.query(
      "SELECT * FROM abandoned_booking_carts WHERE id=$1 AND property_id=$2",
      [d.cartId, d.propertyId],
    )
  ).rows[0];
  if (!cart) throw new HttpError(404, "Abandoned booking cart not found");
  if (!cart.guest_id) {
    throw new HttpError(
      403,
      "Abandoned-cart recovery blocked: guest identity and active marketing consent are required.",
    );
  }

  const consents = await getEffectiveGuestConsents(
    db,
    d.propertyId,
    cart.guest_id,
  );
  const entry =
    consents[d.channel] ??
    consents[
      d.channel === "whatsapp" ? "marketing_whatsapp" : "marketing_email"
    ];
  if (!entry || entry.granted !== true) {
    throw new HttpError(
      403,
      `Abandoned-cart recovery blocked: guest has not granted active ${d.channel} opt-in consent.`,
    );
  }

  const updated = (
    await db.query(
      `UPDATE abandoned_booking_carts
       SET recovery_status='recovery_queued_sandbox',
           recovery_channel=$3,
           recovery_attempted_at=now()
       WHERE id=$1 AND property_id=$2
       RETURNING *`,
      [d.cartId, d.propertyId, d.channel],
    )
  ).rows[0];
  await audit(
    db,
    actor.id,
    "s5.abandoned_cart.recovery_queued_sandbox",
    "property",
    d.propertyId,
  );
  return updated;
}

export async function upsertPropertyWebsitePage(
  db: PoolClient,
  actor: Actor,
  rawInput: unknown,
) {
  const d = websitePageSchema.parse(rawInput);
  const prop = (
    await db.query(
      "SELECT name, city, country_code, currency_code FROM properties WHERE id=$1",
      [d.propertyId],
    )
  ).rows[0];
  if (!prop) throw new HttpError(404, "Property not found");

  const roomRows = (
    await db.query(
      "SELECT name FROM room_types WHERE property_id=$1 ORDER BY name LIMIT 25",
      [d.propertyId],
    )
  ).rows;
  const seo = buildPropertySeoJsonLd({
    propertyName: prop.name,
    schemaType: d.schemaType,
    pageTitle: d.pageTitle,
    metaDescription: d.metaDescription,
    city: prop.city ?? "",
    countryCode: prop.country_code ?? "US",
    currencyCode: prop.currency_code ?? "USD",
    locale: d.locale,
    slug: d.slug,
    roomCategoryNames: roomRows.map((r) => String(r.name)),
  });

  const row = (
    await db.query(
      `INSERT INTO property_website_pages(
         property_id, slug, locale, page_title, meta_description,
         hero_headline, body_markdown, schema_type, seo_json_ld,
         ai_search_summary, publish_state, created_by
       ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10,$11,$12)
       ON CONFLICT(property_id, slug, locale) DO UPDATE SET
         page_title=EXCLUDED.page_title,
         meta_description=EXCLUDED.meta_description,
         hero_headline=EXCLUDED.hero_headline,
         body_markdown=EXCLUDED.body_markdown,
         schema_type=EXCLUDED.schema_type,
         seo_json_ld=EXCLUDED.seo_json_ld,
         ai_search_summary=EXCLUDED.ai_search_summary,
         publish_state=EXCLUDED.publish_state
       RETURNING *`,
      [
        d.propertyId,
        d.slug,
        d.locale,
        d.pageTitle,
        d.metaDescription,
        d.heroHeadline,
        d.bodyMarkdown,
        d.schemaType,
        JSON.stringify(seo.jsonLd),
        seo.aiSearchSummary,
        d.publishState,
        actor.id,
      ],
    )
  ).rows[0];
  await audit(db, actor.id, "s5.website_page.upsert", "property", d.propertyId);
  return row;
}

export async function upsertOtaContentLocalization(
  db: PoolClient,
  actor: Actor,
  rawInput: unknown,
) {
  const d = otaContentLocalizationSchema.parse(rawInput);
  const chan = await db.query("SELECT id FROM ota_channels WHERE id=$1", [
    d.channelId,
  ]);
  if (!chan.rowCount) throw new HttpError(404, "OTA channel not found");

  const health = computeOtaContentHealthScore({
    localizedTitle: d.localizedTitle,
    localizedDescription: d.localizedDescription,
    amenityHighlights: d.amenityHighlights,
    photoCount: d.photoCount,
    locale: d.locale,
  });

  const row = (
    await db.query(
      `INSERT INTO ota_content_localizations(
         property_id, channel_id, locale, localized_title, localized_description,
         amenity_highlights, photo_count, channel_promo_label,
         channel_promo_discount_bps, health_score, health_findings, created_by
       ) VALUES($1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9,$10,$11::jsonb,$12)
       ON CONFLICT(property_id, channel_id, locale) DO UPDATE SET
         localized_title=EXCLUDED.localized_title,
         localized_description=EXCLUDED.localized_description,
         amenity_highlights=EXCLUDED.amenity_highlights,
         photo_count=EXCLUDED.photo_count,
         channel_promo_label=EXCLUDED.channel_promo_label,
         channel_promo_discount_bps=EXCLUDED.channel_promo_discount_bps,
         health_score=EXCLUDED.health_score,
         health_findings=EXCLUDED.health_findings
       RETURNING *`,
      [
        d.propertyId,
        d.channelId,
        d.locale,
        d.localizedTitle,
        d.localizedDescription,
        JSON.stringify(d.amenityHighlights),
        d.photoCount,
        d.channelPromoLabel,
        d.channelPromoDiscountBps,
        health.healthScore,
        JSON.stringify(health.findings),
        actor.id,
      ],
    )
  ).rows[0];
  await audit(
    db,
    actor.id,
    "s5.ota_content_localization.upsert",
    "property",
    d.propertyId,
  );
  return row;
}

export async function upsertGroupSalesLead(
  db: PoolClient,
  actor: Actor,
  rawInput: unknown,
) {
  const d = groupSalesLeadSchema.parse(rawInput);
  const row = (
    await db.query(
      `INSERT INTO group_sales_leads(
         property_id, lead_code, account_name, event_kind,
         check_in, check_out, room_nights_requested, currency_code,
         projected_revenue_minor, win_probability_pct, pipeline_stage,
         assigned_sales_user_id, linked_group_booking_id, notes, created_by
       ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
       ON CONFLICT(property_id, lead_code) DO UPDATE SET
         account_name=EXCLUDED.account_name,
         event_kind=EXCLUDED.event_kind,
         check_in=EXCLUDED.check_in,
         check_out=EXCLUDED.check_out,
         room_nights_requested=EXCLUDED.room_nights_requested,
         currency_code=EXCLUDED.currency_code,
         projected_revenue_minor=EXCLUDED.projected_revenue_minor,
         win_probability_pct=EXCLUDED.win_probability_pct,
         pipeline_stage=EXCLUDED.pipeline_stage,
         assigned_sales_user_id=EXCLUDED.assigned_sales_user_id,
         linked_group_booking_id=EXCLUDED.linked_group_booking_id,
         notes=EXCLUDED.notes
       RETURNING *`,
      [
        d.propertyId,
        d.leadCode,
        d.accountName,
        d.eventKind,
        d.checkIn,
        d.checkOut,
        d.roomNightsRequested,
        d.currencyCode,
        d.projectedRevenueMinor.toString(),
        d.winProbabilityPct,
        d.pipelineStage,
        d.assignedSalesUserId ?? actor.id,
        d.linkedGroupBookingId ?? null,
        d.notes,
        actor.id,
      ],
    )
  ).rows[0];
  await audit(
    db,
    actor.id,
    "s5.group_sales_lead.upsert",
    "property",
    d.propertyId,
  );
  return row;
}

export async function getDistributionGrowthOverview(
  db: PoolClient,
  propertyId: string,
) {
  const contractedRates = (
    await db.query(
      "SELECT *, to_char(valid_from,'YYYY-MM-DD') AS valid_from_iso, to_char(valid_to,'YYYY-MM-DD') AS valid_to_iso FROM contracted_partner_rates WHERE property_id=$1 ORDER BY updated_at DESC LIMIT 50",
      [propertyId],
    )
  ).rows;
  const feedProfiles = (
    await db.query(
      "SELECT * FROM metasearch_feed_profiles WHERE property_id=$1 ORDER BY channel_kind",
      [propertyId],
    )
  ).rows;
  const parityChecks = (
    await db.query(
      "SELECT *, to_char(check_date,'YYYY-MM-DD') AS check_date_iso, to_char(stay_date,'YYYY-MM-DD') AS stay_date_iso FROM price_parity_checks WHERE property_id=$1 ORDER BY created_at DESC LIMIT 50",
      [propertyId],
    )
  ).rows;
  const campaignsRaw = (
    await db.query(
      "SELECT * FROM marketing_campaigns WHERE property_id=$1 ORDER BY updated_at DESC LIMIT 50",
      [propertyId],
    )
  ).rows;
  const campaigns = campaignsRaw.map((c) => ({
    ...c,
    metrics: computeCampaignRoasAndFunnel({
      spendMinor: BigInt(c.spend_minor),
      attributedRevenueMinor: BigInt(c.attributed_revenue_minor),
      impressions: Number(c.impressions),
      clicks: Number(c.clicks),
      bookingStarts: Number(c.booking_starts),
      confirmedBookings: Number(c.confirmed_bookings),
    }),
  }));
  const abandonedCarts = (
    await db.query(
      "SELECT *, to_char(check_in,'YYYY-MM-DD') AS check_in_iso, to_char(check_out,'YYYY-MM-DD') AS check_out_iso FROM abandoned_booking_carts WHERE property_id=$1 ORDER BY created_at DESC LIMIT 50",
      [propertyId],
    )
  ).rows;
  const websitePages = (
    await db.query(
      "SELECT * FROM property_website_pages WHERE property_id=$1 ORDER BY updated_at DESC LIMIT 50",
      [propertyId],
    )
  ).rows;
  const otaLocalizations = (
    await db.query(
      "SELECT * FROM ota_content_localizations WHERE property_id=$1 ORDER BY updated_at DESC LIMIT 50",
      [propertyId],
    )
  ).rows;
  const groupSalesLeads = (
    await db.query(
      "SELECT *, to_char(check_in,'YYYY-MM-DD') AS check_in_iso, to_char(check_out,'YYYY-MM-DD') AS check_out_iso FROM group_sales_leads WHERE property_id=$1 ORDER BY updated_at DESC LIMIT 50",
      [propertyId],
    )
  ).rows;
  const pipelineRollup = computeGroupPipelineRollup(
    groupSalesLeads.map((l) => ({
      currencyCode: String(l.currency_code),
      projectedRevenueMinor: BigInt(l.projected_revenue_minor),
      winProbabilityPct: Number(l.win_probability_pct),
      pipelineStage: String(l.pipeline_stage),
      roomNightsRequested: Number(l.room_nights_requested),
      assignedSalesUserId: l.assigned_sales_user_id
        ? String(l.assigned_sales_user_id)
        : null,
    })),
  );
  return {
    contractedRates,
    feedProfiles,
    parityChecks,
    campaigns,
    abandonedCarts,
    websitePages,
    otaLocalizations,
    groupSalesLeads,
    pipelineRollup,
  };
}
