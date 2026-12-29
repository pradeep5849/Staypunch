import type { PoolClient } from "pg";
import { z } from "zod";
import { audit } from "../db";
import { postFolioLineItem } from "../s2/payments-folio";
import { HttpError, type Actor } from "../security";

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const isoCurrency = z.string().regex(/^[A-Z]{3}$/);

const activityResourceSchema = z.object({
  propertyId: z.string().uuid(),
  resourceCode: z.string().regex(/^[A-Z0-9_-]{2,40}$/),
  name: z.string().trim().min(2).max(140),
  resourceKind: z
    .enum([
      "spa_room",
      "therapist",
      "instructor",
      "equipment",
      "cabana",
      "transport_vehicle",
      "activity_venue",
    ])
    .default("spa_room"),
  capacityLimit: z.coerce.number().int().min(1).max(500).default(1),
  requiresWaiver: z.boolean().default(false),
  currencyCode: isoCurrency,
  priceMinor: z.coerce.bigint().min(BigInt(0)).default(BigInt(0)),
  isActive: z.boolean().default(true),
});

const activityBookingSchema = z
  .object({
    propertyId: z.string().uuid(),
    resourceId: z.string().uuid(),
    guestId: z.string().uuid().nullable().optional(),
    reservationId: z.string().uuid().nullable().optional(),
    slotStart: z.string().datetime({ offset: true }),
    slotEnd: z.string().datetime({ offset: true }),
    partySize: z.coerce.number().int().min(1).max(500).default(1),
    waiverSigned: z.boolean().default(false),
    folioId: z.string().uuid().nullable().optional(),
    idempotencyKey: z.string().trim().min(4).max(140).optional(),
    notes: z.string().max(500).default(""),
  })
  .refine(
    (d) => new Date(d.slotEnd).getTime() > new Date(d.slotStart).getTime(),
    "slotEnd must be after slotStart",
  );

const banquetVenueSchema = z.object({
  propertyId: z.string().uuid(),
  venueCode: z.string().regex(/^[A-Z0-9_-]{2,40}$/),
  name: z.string().trim().min(2).max(140),
  venueKind: z
    .enum([
      "ballroom",
      "lawn",
      "conference_hall",
      "boardroom",
      "poolside",
      "pavilion",
    ])
    .default("ballroom"),
  maxGuests: z.coerce.number().int().min(1).max(10000),
  currencyCode: isoCurrency,
  baseRentalMinor: z.coerce.bigint().min(BigInt(0)).default(BigInt(0)),
  cateringPerHeadMinor: z.coerce.bigint().min(BigInt(0)).default(BigInt(0)),
  isActive: z.boolean().default(true),
});

const banquetEventSchema = z
  .object({
    propertyId: z.string().uuid(),
    venueId: z.string().uuid(),
    eventCode: z.string().regex(/^[A-Z0-9_-]{2,48}$/),
    eventName: z.string().trim().min(2).max(160),
    eventKind: z
      .enum([
        "wedding",
        "conference",
        "corporate_dinner",
        "gala",
        "retreat",
        "private_party",
      ])
      .default("wedding"),
    clientName: z.string().trim().min(2).max(160),
    startAt: z.string().datetime({ offset: true }),
    endAt: z.string().datetime({ offset: true }),
    estimatedGuests: z.coerce.number().int().min(1),
    linkedGroupBookingId: z.string().uuid().nullable().optional(),
    currencyCode: isoCurrency,
    rentalMinor: z.coerce.bigint().min(BigInt(0)).default(BigInt(0)),
    cateringMinor: z.coerce.bigint().min(BigInt(0)).default(BigInt(0)),
    depositMinor: z.coerce.bigint().min(BigInt(0)).default(BigInt(0)),
    estimatedCostMinor: z.coerce.bigint().min(BigInt(0)).default(BigInt(0)),
    crmStage: z
      .enum([
        "inquiry",
        "quotation",
        "proposal_sent",
        "contracted",
        "completed",
        "cancelled",
      ])
      .default("quotation"),
    notes: z.string().max(2000).default(""),
  })
  .refine(
    (d) => new Date(d.endAt).getTime() > new Date(d.startAt).getTime(),
    "endAt must be after startAt",
  );

const beoSchema = z.object({
  propertyId: z.string().uuid(),
  eventId: z.string().uuid(),
  beoNumber: z.string().trim().min(3).max(64),
  setupStyle: z.string().trim().min(2).max(80).default("banquet_rounds"),
  avRequirements: z.string().max(1000).default(""),
  cateringMenu: z.string().max(2000).default(""),
  timelineNotes: z.string().max(2000).default(""),
  beoStatus: z.enum(["draft", "approved", "executed"]).default("draft"),
});

const conciergeItemSchema = z.object({
  propertyId: z.string().uuid(),
  reservationId: z.string().uuid().nullable().optional(),
  guestId: z.string().uuid().nullable().optional(),
  serviceKind: z.enum([
    "parking_valet",
    "airport_transfer",
    "vehicle_rental",
    "tour_itinerary",
    "concierge_reservation",
  ]),
  title: z.string().trim().min(2).max(160),
  scheduledAt: z.string().datetime({ offset: true }),
  vehiclePlate: z.string().max(40).default(""),
  flightNumber: z.string().max(40).default(""),
  status: z
    .enum(["scheduled", "in_progress", "completed", "cancelled"])
    .default("scheduled"),
  notes: z.string().max(1000).default(""),
});

const ownerAccountSchema = z.object({
  propertyId: z.string().uuid(),
  ownerCode: z.string().regex(/^[A-Z0-9_-]{2,40}$/),
  ownerName: z.string().trim().min(2).max(160),
  ownerEmail: z.string().max(180).default(""),
  ownershipModel: z
    .enum(["villa_rental_pool", "vacation_rental", "timeshare", "fractional"])
    .default("villa_rental_pool"),
  unitId: z.string().uuid().nullable().optional(),
  currencyCode: isoCurrency,
  managementFeeBps: z.coerce.number().int().min(0).max(8000).default(2000),
  ownerShareBps: z.coerce.number().int().min(0).max(10000).default(8000),
  timesharePointsBalance: z.coerce.number().int().min(0).default(0),
});

const ownerStatementSchema = z
  .object({
    propertyId: z.string().uuid(),
    ownerAccountId: z.string().uuid(),
    periodStart: isoDate,
    periodEnd: isoDate,
    grossRentalMinor: z.coerce.bigint().min(BigInt(0)),
    maintenanceExpenseMinor: z.coerce
      .bigint()
      .min(BigInt(0))
      .default(BigInt(0)),
    timesharePointsDelta: z.coerce.number().int().default(0),
    statementReference: z.string().trim().min(3).max(80),
  })
  .refine(
    (d) => d.periodEnd >= d.periodStart,
    "periodEnd must be >= periodStart",
  );

// ─── Pure Deterministic Calculators ──────────────────────────────────────────

export function calculateBanquetProfitability(params: {
  rentalMinor: bigint;
  cateringMinor: bigint;
  estimatedCostMinor: bigint;
}) {
  const grossRevenueMinor = params.rentalMinor + params.cateringMinor;
  const netProfitMinor = grossRevenueMinor - params.estimatedCostMinor;
  const marginBps =
    grossRevenueMinor > BigInt(0)
      ? Math.round((Number(netProfitMinor) / Number(grossRevenueMinor)) * 10000)
      : 0;
  return {
    grossRevenueMinor: grossRevenueMinor.toString(),
    netProfitMinor: netProfitMinor.toString(),
    marginBps,
  };
}

export function calculateOwnerStatementSplit(params: {
  grossRentalMinor: bigint;
  managementFeeBps: number;
  maintenanceExpenseMinor: bigint;
}) {
  const managementFeeMinor =
    (params.grossRentalMinor * BigInt(params.managementFeeBps) + BigInt(5000)) /
    BigInt(10000);
  const netOwnerPayoutMinor =
    params.grossRentalMinor -
    managementFeeMinor -
    params.maintenanceExpenseMinor;
  return {
    managementFeeMinor,
    netOwnerPayoutMinor,
  };
}

// ─── Database-Backed Services ────────────────────────────────────────────────

export async function upsertActivityResource(
  db: PoolClient,
  actor: Actor,
  rawInput: unknown,
) {
  const d = activityResourceSchema.parse(rawInput);
  const row = (
    await db.query(
      `INSERT INTO activity_resources(
         property_id, resource_code, name, resource_kind, capacity_limit,
         requires_waiver, currency_code, price_minor, is_active, created_by
       ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       ON CONFLICT(property_id, resource_code) DO UPDATE SET
         name=EXCLUDED.name,
         resource_kind=EXCLUDED.resource_kind,
         capacity_limit=EXCLUDED.capacity_limit,
         requires_waiver=EXCLUDED.requires_waiver,
         currency_code=EXCLUDED.currency_code,
         price_minor=EXCLUDED.price_minor,
         is_active=EXCLUDED.is_active
       RETURNING *`,
      [
        d.propertyId,
        d.resourceCode,
        d.name,
        d.resourceKind,
        d.capacityLimit,
        d.requiresWaiver,
        d.currencyCode,
        d.priceMinor.toString(),
        d.isActive,
        actor.id,
      ],
    )
  ).rows[0];
  await audit(
    db,
    actor.id,
    "s6.activity_resource.upsert",
    "property",
    d.propertyId,
  );
  return row;
}

export async function bookActivitySlot(
  db: PoolClient,
  actor: Actor,
  rawInput: unknown,
) {
  const d = activityBookingSchema.parse(rawInput);
  // Lock resource row for atomic overlap/capacity conflict check (I-06).
  const res = (
    await db.query<{
      id: string;
      name: string;
      capacity_limit: number;
      requires_waiver: boolean;
      currency_code: string;
      price_minor: string;
    }>(
      "SELECT id, name, capacity_limit, requires_waiver, currency_code, price_minor::text FROM activity_resources WHERE id=$1 AND property_id=$2 AND is_active=true FOR UPDATE",
      [d.resourceId, d.propertyId],
    )
  ).rows[0];
  if (!res) throw new HttpError(404, "Active activity/spa resource not found");
  if (res.requires_waiver && !d.waiverSigned) {
    throw new HttpError(
      400,
      `Signed liability/health waiver is required before booking ${res.name}`,
    );
  }

  const overlap = (
    await db.query<{ booked: string }>(
      `SELECT COALESCE(SUM(party_size), 0)::text AS booked
       FROM activity_bookings
       WHERE property_id=$1 AND resource_id=$2
         AND booking_status IN ('confirmed','completed')
         AND slot_start < $4::timestamptz AND slot_end > $3::timestamptz`,
      [d.propertyId, d.resourceId, d.slotStart, d.slotEnd],
    )
  ).rows[0];
  const bookedCount = Number(overlap?.booked ?? 0);
  if (bookedCount + d.partySize > res.capacity_limit) {
    throw new HttpError(
      409,
      `Resource conflict: ${res.name} has ${Math.max(0, res.capacity_limit - bookedCount)} slot(s) remaining for that time window`,
    );
  }

  const totalMinor = BigInt(res.price_minor) * BigInt(d.partySize);
  const bookingCode = `ACT-${Date.now().toString(36).toUpperCase()}`;

  let folioLineItemId: string | null = null;
  if (d.folioId && totalMinor > BigInt(0)) {
    const posted = await postFolioLineItem(db, actor, d.propertyId, {
      folioId: d.folioId,
      entryType: "activity_charge",
      direction: "debit",
      description: `Activity / Spa: ${res.name} (${bookingCode})`,
      amountMinor: totalMinor,
      idempotencyKey: d.idempotencyKey ?? `act-folio-${bookingCode}`,
      metadata: { resourceId: res.id, bookingCode },
    });
    folioLineItemId = String(posted.lineItem.id);
  }

  const row = (
    await db.query(
      `INSERT INTO activity_bookings(
         property_id, resource_id, guest_id, reservation_id, booking_code,
         slot_start, slot_end, party_size, waiver_signed, waiver_signed_at,
         currency_code, total_minor, folio_line_item_id, notes, created_by
       ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
       RETURNING *`,
      [
        d.propertyId,
        d.resourceId,
        d.guestId ?? null,
        d.reservationId ?? null,
        bookingCode,
        d.slotStart,
        d.slotEnd,
        d.partySize,
        d.waiverSigned,
        d.waiverSigned ? new Date().toISOString() : null,
        res.currency_code,
        totalMinor.toString(),
        folioLineItemId,
        d.notes,
        actor.id,
      ],
    )
  ).rows[0];
  await audit(
    db,
    actor.id,
    "s6.activity_booking.create",
    "property",
    d.propertyId,
  );
  return row;
}

export async function upsertBanquetVenue(
  db: PoolClient,
  actor: Actor,
  rawInput: unknown,
) {
  const d = banquetVenueSchema.parse(rawInput);
  const row = (
    await db.query(
      `INSERT INTO banquet_venues(
         property_id, venue_code, name, venue_kind, max_guests,
         currency_code, base_rental_minor, catering_per_head_minor, is_active, created_by
       ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       ON CONFLICT(property_id, venue_code) DO UPDATE SET
         name=EXCLUDED.name,
         venue_kind=EXCLUDED.venue_kind,
         max_guests=EXCLUDED.max_guests,
         currency_code=EXCLUDED.currency_code,
         base_rental_minor=EXCLUDED.base_rental_minor,
         catering_per_head_minor=EXCLUDED.catering_per_head_minor,
         is_active=EXCLUDED.is_active
       RETURNING *`,
      [
        d.propertyId,
        d.venueCode,
        d.name,
        d.venueKind,
        d.maxGuests,
        d.currencyCode,
        d.baseRentalMinor.toString(),
        d.cateringPerHeadMinor.toString(),
        d.isActive,
        actor.id,
      ],
    )
  ).rows[0];
  await audit(
    db,
    actor.id,
    "s6.banquet_venue.upsert",
    "property",
    d.propertyId,
  );
  return row;
}

export async function upsertBanquetEvent(
  db: PoolClient,
  actor: Actor,
  rawInput: unknown,
) {
  const d = banquetEventSchema.parse(rawInput);
  const venue = (
    await db.query<{ id: string; name: string; max_guests: number }>(
      "SELECT id, name, max_guests FROM banquet_venues WHERE id=$1 AND property_id=$2 FOR UPDATE",
      [d.venueId, d.propertyId],
    )
  ).rows[0];
  if (!venue) throw new HttpError(404, "Banquet venue not found");
  if (d.estimatedGuests > venue.max_guests) {
    throw new HttpError(
      400,
      `Estimated guests (${d.estimatedGuests}) exceed ${venue.name} capacity (${venue.max_guests})`,
    );
  }

  // Prevent double-booking a banquet venue for overlapping contracted/proposal events!
  if (d.crmStage !== "cancelled") {
    const clash = await db.query(
      `SELECT id, event_code FROM banquet_events
       WHERE property_id=$1 AND venue_id=$2
         AND event_code <> $3
         AND crm_stage IN ('proposal_sent','contracted','completed')
         AND start_at < $5::timestamptz AND end_at > $4::timestamptz
       LIMIT 1`,
      [d.propertyId, d.venueId, d.eventCode, d.startAt, d.endAt],
    );
    if (clash.rowCount) {
      throw new HttpError(
        409,
        `Venue conflict: ${venue.name} already has event ${clash.rows[0].event_code} reserved for that time window`,
      );
    }
  }

  const row = (
    await db.query(
      `INSERT INTO banquet_events(
         property_id, venue_id, event_code, event_name, event_kind, client_name,
         start_at, end_at, estimated_guests, linked_group_booking_id, currency_code,
         rental_minor, catering_minor, deposit_minor, estimated_cost_minor,
         crm_stage, notes, created_by
       ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
       ON CONFLICT(property_id, event_code) DO UPDATE SET
         venue_id=EXCLUDED.venue_id,
         event_name=EXCLUDED.event_name,
         event_kind=EXCLUDED.event_kind,
         client_name=EXCLUDED.client_name,
         start_at=EXCLUDED.start_at,
         end_at=EXCLUDED.end_at,
         estimated_guests=EXCLUDED.estimated_guests,
         linked_group_booking_id=EXCLUDED.linked_group_booking_id,
         currency_code=EXCLUDED.currency_code,
         rental_minor=EXCLUDED.rental_minor,
         catering_minor=EXCLUDED.catering_minor,
         deposit_minor=EXCLUDED.deposit_minor,
         estimated_cost_minor=EXCLUDED.estimated_cost_minor,
         crm_stage=EXCLUDED.crm_stage,
         notes=EXCLUDED.notes
       RETURNING *`,
      [
        d.propertyId,
        d.venueId,
        d.eventCode,
        d.eventName,
        d.eventKind,
        d.clientName,
        d.startAt,
        d.endAt,
        d.estimatedGuests,
        d.linkedGroupBookingId ?? null,
        d.currencyCode,
        d.rentalMinor.toString(),
        d.cateringMinor.toString(),
        d.depositMinor.toString(),
        d.estimatedCostMinor.toString(),
        d.crmStage,
        d.notes,
        actor.id,
      ],
    )
  ).rows[0];
  await audit(
    db,
    actor.id,
    "s6.banquet_event.upsert",
    "property",
    d.propertyId,
  );
  return {
    ...row,
    profitability: calculateBanquetProfitability({
      rentalMinor: d.rentalMinor,
      cateringMinor: d.cateringMinor,
      estimatedCostMinor: d.estimatedCostMinor,
    }),
  };
}

export async function upsertBanquetEventOrder(
  db: PoolClient,
  actor: Actor,
  rawInput: unknown,
) {
  const d = beoSchema.parse(rawInput);
  const ev = await db.query(
    "SELECT id FROM banquet_events WHERE id=$1 AND property_id=$2",
    [d.eventId, d.propertyId],
  );
  if (!ev.rowCount) throw new HttpError(404, "Banquet event not found");
  const row = (
    await db.query(
      `INSERT INTO banquet_event_orders(
         property_id, event_id, beo_number, setup_style, av_requirements,
         catering_menu, timeline_notes, beo_status, approved_by, approved_at
       ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       ON CONFLICT(property_id, beo_number) DO UPDATE SET
         setup_style=EXCLUDED.setup_style,
         av_requirements=EXCLUDED.av_requirements,
         catering_menu=EXCLUDED.catering_menu,
         timeline_notes=EXCLUDED.timeline_notes,
         beo_status=EXCLUDED.beo_status,
         approved_by=COALESCE(banquet_event_orders.approved_by, EXCLUDED.approved_by),
         approved_at=COALESCE(banquet_event_orders.approved_at, EXCLUDED.approved_at)
       RETURNING *`,
      [
        d.propertyId,
        d.eventId,
        d.beoNumber,
        d.setupStyle,
        d.avRequirements,
        d.cateringMenu,
        d.timelineNotes,
        d.beoStatus,
        d.beoStatus === "approved" || d.beoStatus === "executed"
          ? actor.id
          : null,
        d.beoStatus === "approved" || d.beoStatus === "executed"
          ? new Date().toISOString()
          : null,
      ],
    )
  ).rows[0];
  await audit(db, actor.id, "s6.beo.upsert", "property", d.propertyId);
  return row;
}

export async function createConciergeItineraryItem(
  db: PoolClient,
  actor: Actor,
  rawInput: unknown,
) {
  const d = conciergeItemSchema.parse(rawInput);
  const row = (
    await db.query(
      `INSERT INTO concierge_itinerary_items(
         property_id, reservation_id, guest_id, service_kind, title,
         scheduled_at, vehicle_plate, flight_number, status, notes, created_by
       ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
       RETURNING *`,
      [
        d.propertyId,
        d.reservationId ?? null,
        d.guestId ?? null,
        d.serviceKind,
        d.title,
        d.scheduledAt,
        d.vehiclePlate,
        d.flightNumber,
        d.status,
        d.notes,
        actor.id,
      ],
    )
  ).rows[0];
  await audit(
    db,
    actor.id,
    "s6.concierge_itinerary.create",
    "property",
    d.propertyId,
  );
  return row;
}

export async function upsertOwnerPortalAccount(
  db: PoolClient,
  actor: Actor,
  rawInput: unknown,
) {
  const d = ownerAccountSchema.parse(rawInput);
  const row = (
    await db.query(
      `INSERT INTO owner_portal_accounts(
         property_id, owner_code, owner_name, owner_email, ownership_model,
         unit_id, currency_code, management_fee_bps, owner_share_bps,
         timeshare_points_balance, created_by
       ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
       ON CONFLICT(property_id, owner_code) DO UPDATE SET
         owner_name=EXCLUDED.owner_name,
         owner_email=EXCLUDED.owner_email,
         ownership_model=EXCLUDED.ownership_model,
         unit_id=EXCLUDED.unit_id,
         currency_code=EXCLUDED.currency_code,
         management_fee_bps=EXCLUDED.management_fee_bps,
         owner_share_bps=EXCLUDED.owner_share_bps,
         timeshare_points_balance=EXCLUDED.timeshare_points_balance
       RETURNING *`,
      [
        d.propertyId,
        d.ownerCode,
        d.ownerName,
        d.ownerEmail,
        d.ownershipModel,
        d.unitId ?? null,
        d.currencyCode,
        d.managementFeeBps,
        d.ownerShareBps,
        d.timesharePointsBalance,
        actor.id,
      ],
    )
  ).rows[0];
  await audit(
    db,
    actor.id,
    "s6.owner_portal_account.upsert",
    "property",
    d.propertyId,
  );
  return row;
}

export async function issueOwnerStatement(
  db: PoolClient,
  actor: Actor,
  rawInput: unknown,
) {
  const d = ownerStatementSchema.parse(rawInput);
  const acct = (
    await db.query<{
      id: string;
      currency_code: string;
      management_fee_bps: number;
      timeshare_points_balance: number;
    }>(
      "SELECT id, currency_code, management_fee_bps, timeshare_points_balance FROM owner_portal_accounts WHERE id=$1 AND property_id=$2 FOR UPDATE",
      [d.ownerAccountId, d.propertyId],
    )
  ).rows[0];
  if (!acct) throw new HttpError(404, "Owner portal account not found");

  const nextPoints = acct.timeshare_points_balance + d.timesharePointsDelta;
  if (nextPoints < 0) {
    throw new HttpError(409, "Insufficient timeshare points balance");
  }
  if (d.timesharePointsDelta !== 0) {
    await db.query(
      "UPDATE owner_portal_accounts SET timeshare_points_balance=$2 WHERE id=$1",
      [acct.id, nextPoints],
    );
  }

  const split = calculateOwnerStatementSplit({
    grossRentalMinor: d.grossRentalMinor,
    managementFeeBps: acct.management_fee_bps,
    maintenanceExpenseMinor: d.maintenanceExpenseMinor,
  });

  const row = (
    await db.query(
      `INSERT INTO owner_statements_ledger(
         property_id, owner_account_id, period_start, period_end, currency_code,
         gross_rental_minor, management_fee_minor, maintenance_expense_minor,
         net_owner_payout_minor, timeshare_points_delta, statement_reference, created_by
       ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
       RETURNING *`,
      [
        d.propertyId,
        d.ownerAccountId,
        d.periodStart,
        d.periodEnd,
        acct.currency_code,
        d.grossRentalMinor.toString(),
        split.managementFeeMinor.toString(),
        d.maintenanceExpenseMinor.toString(),
        split.netOwnerPayoutMinor.toString(),
        d.timesharePointsDelta,
        d.statementReference,
        actor.id,
      ],
    )
  ).rows[0];
  await audit(
    db,
    actor.id,
    "s6.owner_statement.issue",
    "property",
    d.propertyId,
  );
  return row;
}

export async function getActivitiesBanquetsOverview(
  db: PoolClient,
  propertyId: string,
) {
  const resources = (
    await db.query(
      "SELECT *, price_minor::text FROM activity_resources WHERE property_id=$1 ORDER BY resource_kind, name",
      [propertyId],
    )
  ).rows;
  const activityBookings = (
    await db.query(
      `SELECT b.*, r.name AS resource_name, b.total_minor::text
       FROM activity_bookings b
       JOIN activity_resources r ON r.id = b.resource_id
       WHERE b.property_id=$1
       ORDER BY b.slot_start DESC LIMIT 60`,
      [propertyId],
    )
  ).rows;
  const venues = (
    await db.query(
      "SELECT *, base_rental_minor::text, catering_per_head_minor::text FROM banquet_venues WHERE property_id=$1 ORDER BY name",
      [propertyId],
    )
  ).rows;
  const eventsRaw = (
    await db.query(
      `SELECT e.*, v.name AS venue_name,
              e.rental_minor::text, e.catering_minor::text, e.deposit_minor::text, e.estimated_cost_minor::text
       FROM banquet_events e
       JOIN banquet_venues v ON v.id = e.venue_id
       WHERE e.property_id=$1
       ORDER BY e.start_at DESC LIMIT 60`,
      [propertyId],
    )
  ).rows;
  const events = eventsRaw.map((e) => ({
    ...e,
    profitability: calculateBanquetProfitability({
      rentalMinor: BigInt(e.rental_minor),
      cateringMinor: BigInt(e.catering_minor),
      estimatedCostMinor: BigInt(e.estimated_cost_minor),
    }),
  }));
  const beos = (
    await db.query(
      "SELECT * FROM banquet_event_orders WHERE property_id=$1 ORDER BY updated_at DESC LIMIT 60",
      [propertyId],
    )
  ).rows;
  const conciergeItems = (
    await db.query(
      "SELECT * FROM concierge_itinerary_items WHERE property_id=$1 ORDER BY scheduled_at DESC LIMIT 60",
      [propertyId],
    )
  ).rows;
  const ownerAccounts = (
    await db.query(
      "SELECT * FROM owner_portal_accounts WHERE property_id=$1 ORDER BY owner_code",
      [propertyId],
    )
  ).rows;
  const ownerStatements = (
    await db.query(
      `SELECT s.*, a.owner_name,
              to_char(s.period_start,'YYYY-MM-DD') AS period_start_iso,
              to_char(s.period_end,'YYYY-MM-DD') AS period_end_iso,
              s.gross_rental_minor::text, s.management_fee_minor::text,
              s.maintenance_expense_minor::text, s.net_owner_payout_minor::text
       FROM owner_statements_ledger s
       JOIN owner_portal_accounts a ON a.id = s.owner_account_id
       WHERE s.property_id=$1
       ORDER BY s.id DESC LIMIT 60`,
      [propertyId],
    )
  ).rows;

  return {
    resources,
    activityBookings,
    venues,
    events,
    beos,
    conciergeItems,
    ownerAccounts,
    ownerStatements,
  };
}
