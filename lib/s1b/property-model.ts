import type { PoolClient } from "pg";
import { z } from "zod";
import { audit } from "../db";
import { currencyMinorUnits, isValidIso4217Currency } from "../global/currency";
import {
  DATE_FORMATS,
  isValidBcp47Locale,
  isValidCountryCode,
  MEASUREMENT_UNITS,
  normalizeBcp47Locale,
  normalizeCountryCode,
  TIME_FORMATS,
} from "../global/localization";
import {
  assertIsoDate,
  assertWallTime,
  computeBusinessDate,
  isValidIanaTimeZone,
} from "../global/time";
import { type Actor, HttpError } from "../security";
import { email } from "../validation";

export const PROPERTY_TYPES = [
  "hotel",
  "resort",
  "homestay",
  "hostel",
  "villa",
  "cottage",
  "tent",
  "serviced_apartment",
  "other",
] as const;

export const CATEGORY_KINDS = [
  "room",
  "pooled_category",
  "cottage",
  "villa",
  "tent",
  "dormitory",
  "entire_property",
  "non_room_space",
] as const;

export const INVENTORY_MODES = [
  "physical",
  "pooled",
  "bed",
  "entire_property",
  "space",
] as const;

export const UNIT_KINDS = [
  "room",
  "cottage",
  "villa",
  "tent",
  "dorm_bed",
  "entire_property",
  "non_room_space",
  "pooled_slot",
] as const;

export const UNIT_LINK_TYPES = [
  "connecting",
  "combination",
  "exclusive_parent",
  "dorm_bed_in_room",
  "space_subdivision",
] as const;

export type PropertyTemplate = {
  id: (typeof PROPERTY_TYPES)[number];
  name: string;
  description: string;
  suggestedCategoryKinds: (typeof CATEGORY_KINDS)[number][];
  suggestedInventoryModes: (typeof INVENTORY_MODES)[number][];
  sampleCategories: Array<{
    name: string;
    categoryKind: (typeof CATEGORY_KINDS)[number];
    inventoryMode: (typeof INVENTORY_MODES)[number];
    baseOccupancy: number;
    maxAdults: number;
    maxChildren: number;
  }>;
};

// Country-, currency-, and timezone-agnostic hospitality templates (A-02, D-010).
export const PROPERTY_TEMPLATES: PropertyTemplate[] = [
  {
    id: "hotel",
    name: "Hotel",
    description:
      "Multi-category rooms, suites, connecting rooms and event spaces.",
    suggestedCategoryKinds: ["room", "pooled_category", "non_room_space"],
    suggestedInventoryModes: ["physical", "pooled", "space"],
    sampleCategories: [
      {
        name: "Standard Room",
        categoryKind: "pooled_category",
        inventoryMode: "pooled",
        baseOccupancy: 2,
        maxAdults: 2,
        maxChildren: 1,
      },
      {
        name: "Executive Suite",
        categoryKind: "room",
        inventoryMode: "physical",
        baseOccupancy: 2,
        maxAdults: 4,
        maxChildren: 2,
      },
    ],
  },
  {
    id: "resort",
    name: "Resort",
    description:
      "Cottages, villas, tents, suites and bookable recreation spaces.",
    suggestedCategoryKinds: [
      "villa",
      "cottage",
      "tent",
      "room",
      "non_room_space",
    ],
    suggestedInventoryModes: ["physical", "pooled", "space"],
    sampleCategories: [
      {
        name: "Garden Cottage",
        categoryKind: "cottage",
        inventoryMode: "physical",
        baseOccupancy: 2,
        maxAdults: 3,
        maxChildren: 2,
      },
      {
        name: "Pool Villa",
        categoryKind: "villa",
        inventoryMode: "physical",
        baseOccupancy: 4,
        maxAdults: 6,
        maxChildren: 2,
      },
    ],
  },
  {
    id: "villa",
    name: "Villa / Estate",
    description: "Whole-property exclusivity or individual bedroom rentals.",
    suggestedCategoryKinds: ["entire_property", "villa", "room"],
    suggestedInventoryModes: ["entire_property", "physical"],
    sampleCategories: [
      {
        name: "Entire Villa",
        categoryKind: "entire_property",
        inventoryMode: "entire_property",
        baseOccupancy: 6,
        maxAdults: 8,
        maxChildren: 4,
      },
    ],
  },
  {
    id: "homestay",
    name: "Homestay / Boutique Inn",
    description: "Individual guest rooms with optional whole-home booking.",
    suggestedCategoryKinds: ["room", "entire_property"],
    suggestedInventoryModes: ["physical", "entire_property"],
    sampleCategories: [
      {
        name: "Private Guest Room",
        categoryKind: "room",
        inventoryMode: "physical",
        baseOccupancy: 2,
        maxAdults: 2,
        maxChildren: 1,
      },
    ],
  },
  {
    id: "hostel",
    name: "Hostel",
    description:
      "Dormitory beds with optional private rooms and whole-dorm buyouts.",
    suggestedCategoryKinds: ["dormitory", "room"],
    suggestedInventoryModes: ["bed", "physical"],
    sampleCategories: [
      {
        name: "6-Bed Mixed Dorm",
        categoryKind: "dormitory",
        inventoryMode: "bed",
        baseOccupancy: 1,
        maxAdults: 1,
        maxChildren: 0,
      },
    ],
  },
  {
    id: "cottage",
    name: "Cottage Retreat",
    description:
      "Standalone cottages with flexible occupancy and extra-bed options.",
    suggestedCategoryKinds: ["cottage", "entire_property"],
    suggestedInventoryModes: ["physical", "entire_property"],
    sampleCategories: [
      {
        name: "Heritage Cottage",
        categoryKind: "cottage",
        inventoryMode: "physical",
        baseOccupancy: 2,
        maxAdults: 4,
        maxChildren: 2,
      },
    ],
  },
  {
    id: "tent",
    name: "Glamping / Tent Camp",
    description: "Luxury tents and camps with seasonal inventory controls.",
    suggestedCategoryKinds: ["tent", "non_room_space"],
    suggestedInventoryModes: ["physical", "space"],
    sampleCategories: [
      {
        name: "Safari Tent",
        categoryKind: "tent",
        inventoryMode: "physical",
        baseOccupancy: 2,
        maxAdults: 3,
        maxChildren: 1,
      },
    ],
  },
  {
    id: "serviced_apartment",
    name: "Serviced Apartment",
    description:
      "Studios and multi-bedroom apartments for short or extended stays.",
    suggestedCategoryKinds: ["pooled_category", "room"],
    suggestedInventoryModes: ["pooled", "physical"],
    sampleCategories: [
      {
        name: "Two-Bedroom Apartment",
        categoryKind: "room",
        inventoryMode: "physical",
        baseOccupancy: 4,
        maxAdults: 5,
        maxChildren: 2,
      },
    ],
  },
];

export const ageBandSchema = z
  .object({
    infantMaxAge: z.number().int().min(0).max(17).optional(),
    childMaxAge: z.number().int().min(1).max(25).optional(),
    bands: z
      .array(
        z.object({
          code: z.string().trim().min(1).max(40),
          label: z.string().trim().min(1).max(80),
          minAge: z.number().int().min(0).max(120),
          maxAge: z.number().int().min(0).max(120),
        }),
      )
      .max(10)
      .optional(),
  })
  .refine(
    (v) =>
      v.infantMaxAge === undefined ||
      v.childMaxAge === undefined ||
      v.infantMaxAge < v.childMaxAge,
    "infantMaxAge must be less than childMaxAge",
  );

const wallTimeString = z
  .string()
  .trim()
  .refine((v) => {
    try {
      assertWallTime(v);
      return true;
    } catch {
      return false;
    }
  }, "Invalid time format (expected HH:MM or HH:MM:SS)");

const isoDateString = z
  .string()
  .trim()
  .refine((v) => {
    try {
      assertIsoDate(v);
      return true;
    } catch {
      return false;
    }
  }, "Invalid ISO date (expected YYYY-MM-DD)");

export const globalProfileUpdateSchema = z.object({
  name: z.string().trim().min(2).max(160),
  type: z.enum(PROPERTY_TYPES),
  email: email.or(z.literal("")),
  phone: z.string().max(40).default(""),
  address: z.string().max(500).default(""),
  amenities: z.array(z.string().trim().min(1).max(60)).max(50).optional(),
  brandId: z.string().uuid().nullable().optional(),
  countryCode: z
    .string()
    .trim()
    .refine(isValidCountryCode, "Invalid ISO 3166-1 alpha-2 country code")
    .transform(normalizeCountryCode)
    .optional(),
  region: z.string().trim().max(120).optional(),
  city: z.string().trim().max(120).optional(),
  postalCode: z.string().trim().max(40).optional(),
  timezone: z
    .string()
    .trim()
    .refine(isValidIanaTimeZone, "Invalid IANA timezone")
    .optional(),
  currencyCode: z
    .string()
    .trim()
    .refine(isValidIso4217Currency, "Invalid ISO 4217 currency code")
    .transform((c) => c.toUpperCase())
    .optional(),
  locale: z
    .string()
    .trim()
    .refine(isValidBcp47Locale, "Invalid BCP 47 locale tag")
    .transform(normalizeBcp47Locale)
    .optional(),
  dateFormat: z.enum(DATE_FORMATS).optional(),
  timeFormat: z.enum(TIME_FORMATS).optional(),
  measurementUnit: z.enum(MEASUREMENT_UNITS).optional(),
  taxJurisdiction: z.string().trim().max(80).optional(),
  currentBusinessDate: isoDateString.optional(),
  nightAuditCutoffTime: wallTimeString.optional(),
  checkInTime: wallTimeString.optional(),
  checkOutTime: wallTimeString.optional(),
  defaultHoldTtlMinutes: z.coerce.number().int().min(1).max(1440).optional(),
  overbookingEnabled: z.boolean().optional(),
  confirmLocation: z.boolean().optional(),
  policies: z.record(z.string().max(64), z.unknown()).optional(),
  ageBandConfig: ageBandSchema.optional(),
  localizedLabels: z
    .record(
      z.string().max(35),
      z.record(z.string().max(64), z.string().max(400)),
    )
    .optional(),
  customFields: z.record(z.string().max(64), z.unknown()).optional(),
});

export const brandSchema = z.object({
  organizationId: z.string().uuid(),
  name: z.string().trim().min(2).max(120),
  code: z.string().trim().max(32).optional(),
  defaultLocale: z
    .string()
    .trim()
    .refine(isValidBcp47Locale, "Invalid BCP 47 locale")
    .transform(normalizeBcp47Locale)
    .default("en"),
  localizedLabels: z
    .record(
      z.string().max(35),
      z.record(z.string().max(64), z.string().max(400)),
    )
    .default({}),
});

export const buildingSchema = z.object({
  name: z.string().trim().min(1).max(120),
  code: z.string().trim().max(32).default(""),
  sortOrder: z.coerce.number().int().min(0).max(10000).default(0),
});

export const floorSchema = z.object({
  buildingId: z.string().uuid(),
  label: z.string().trim().min(1).max(60),
  levelNumber: z.coerce.number().int().min(-20).max(200).default(0),
  sortOrder: z.coerce.number().int().min(0).max(10000).default(0),
});

export const propertyImageSchema = z.object({
  roomTypeId: z.string().uuid().nullable().optional(),
  url: z
    .string()
    .trim()
    .url()
    .refine((u) => /^https?:\/\//i.test(u), "Image URL must use http or https"),
  altText: z.string().trim().max(240).default(""),
  localizedCaptions: z
    .record(z.string().max(35), z.string().max(240))
    .default({}),
  sortOrder: z.coerce.number().int().min(0).max(1000).default(0),
  isPrimary: z.boolean().default(false),
});

export const roomCategorySchema = z.object({
  name: z.string().trim().min(2).max(100),
  code: z.string().trim().min(1).max(40).optional(),
  capacity: z.coerce.number().int().min(1).max(5000),
  units: z.coerce.number().int().min(1).max(10000),
  categoryKind: z.enum(CATEGORY_KINDS).default("room"),
  inventoryMode: z.enum(INVENTORY_MODES).default("pooled"),
  baseOccupancy: z.coerce.number().int().min(1).max(5000).optional(),
  maxAdults: z.coerce.number().int().min(1).max(5000).optional(),
  maxChildren: z.coerce.number().int().min(0).max(1000).default(0),
  maxInfants: z.coerce.number().int().min(0).max(500).default(0),
  maxExtraBeds: z.coerce.number().int().min(0).max(50).default(0),
  ageBandOverride: ageBandSchema.nullable().optional(),
  attributes: z.record(z.string().max(64), z.unknown()).default({}),
  isAccessible: z.boolean().default(false),
  overbookingLimit: z.coerce.number().int().min(0).max(500).default(0),
  localizedLabels: z
    .record(
      z.string().max(35),
      z.record(z.string().max(64), z.string().max(400)),
    )
    .default({}),
});

export const inventoryUnitSchema = z.object({
  roomTypeId: z.string().uuid(),
  buildingId: z.string().uuid().nullable().optional(),
  floorId: z.string().uuid().nullable().optional(),
  unitCode: z.string().trim().min(1).max(40),
  name: z.string().trim().min(1).max(120),
  unitKind: z.enum(UNIT_KINDS).default("room"),
  isSellable: z.boolean().default(true),
  isAccessible: z.boolean().default(false),
  maxOccupancy: z.coerce.number().int().min(1).max(5000).nullable().optional(),
  attributes: z.record(z.string().max(64), z.unknown()).default({}),
});

export const unitLinkSchema = z
  .object({
    parentUnitId: z.string().uuid(),
    childUnitId: z.string().uuid(),
    linkType: z.enum(UNIT_LINK_TYPES),
  })
  .refine(
    (v) => v.parentUnitId !== v.childUnitId,
    "A unit cannot be linked to itself",
  );

export const otaRoomMappingSchema = z.object({
  providerId: z.string().trim().min(1).max(60),
  roomTypeId: z.string().uuid(),
  externalRoomId: z.string().trim().min(1).max(120),
  externalRoomName: z.string().trim().max(160).default(""),
  mappingStatus: z.enum(["draft", "mapped", "paused"]).default("draft"),
});

export async function updatePropertyGlobalProfile(
  db: PoolClient,
  user: Actor,
  role: string,
  propertyId: string,
  rawInput: unknown,
) {
  const d = globalProfileUpdateSchema.parse(rawInput);
  const existing = (
    await db.query(
      "SELECT organization_id,country_code,timezone,currency_code,currency_minor_units,night_audit_cutoff_time,current_business_date,overbooking_enabled FROM properties WHERE id=$1",
      [propertyId],
    )
  ).rows[0];
  if (!existing) throw new HttpError(404, "Property not found");

  if (
    d.overbookingEnabled !== undefined &&
    d.overbookingEnabled !== existing.overbooking_enabled &&
    role !== "owner" &&
    user.platform_role !== "super_admin"
  ) {
    throw new HttpError(
      403,
      "Only an authorized property owner can change overbooking settings",
    );
  }

  const nextCountry = d.countryCode ?? existing.country_code;
  const nextTimezone = d.timezone ?? existing.timezone;
  const nextCurrency = d.currencyCode ?? existing.currency_code;
  const nextMinorUnits =
    nextCurrency != null ? currencyMinorUnits(nextCurrency) : null;
  const nextCutoff = d.nightAuditCutoffTime
    ? assertWallTime(d.nightAuditCutoffTime).normalized
    : String(existing.night_audit_cutoff_time ?? "04:00:00");

  if (d.confirmLocation) {
    if (!nextCountry || !nextTimezone || !nextCurrency) {
      throw new HttpError(
        400,
        "Country, IANA timezone and ISO 4217 currency must be set before confirming location",
      );
    }
  }

  let nextBusinessDate: string | null =
    d.currentBusinessDate ?? existing.current_business_date;
  if (!nextBusinessDate && d.confirmLocation && nextTimezone) {
    nextBusinessDate = computeBusinessDate(
      new Date(),
      nextTimezone,
      nextCutoff,
    );
  }

  const sets: string[] = [
    "name=$1",
    "type=$2",
    "email=$3",
    "phone=$4",
    "address=$5",
  ];
  const params: unknown[] = [d.name, d.type, d.email, d.phone, d.address];
  const push = (col: string, val: unknown) => {
    params.push(val);
    sets.push(`${col}=$${params.length}`);
  };

  if (d.brandId !== undefined) push("brand_id", d.brandId);
  if (d.countryCode !== undefined) push("country_code", d.countryCode);
  if (d.region !== undefined) push("region", d.region);
  if (d.city !== undefined) push("city", d.city);
  if (d.postalCode !== undefined) push("postal_code", d.postalCode);
  if (d.timezone !== undefined) push("timezone", d.timezone);
  if (d.currencyCode !== undefined) {
    push("currency_code", d.currencyCode);
    push("currency_minor_units", nextMinorUnits);
  }
  if (d.locale !== undefined) push("locale", d.locale);
  if (d.dateFormat !== undefined) push("date_format", d.dateFormat);
  if (d.timeFormat !== undefined) push("time_format", d.timeFormat);
  if (d.measurementUnit !== undefined)
    push("measurement_unit", d.measurementUnit);
  if (d.taxJurisdiction !== undefined)
    push("tax_jurisdiction", d.taxJurisdiction);
  if (nextBusinessDate !== existing.current_business_date) {
    push("current_business_date", nextBusinessDate);
  }
  if (d.nightAuditCutoffTime !== undefined)
    push("night_audit_cutoff_time", nextCutoff);
  if (d.checkInTime !== undefined)
    push("check_in_time", assertWallTime(d.checkInTime).normalized);
  if (d.checkOutTime !== undefined)
    push("check_out_time", assertWallTime(d.checkOutTime).normalized);
  if (d.defaultHoldTtlMinutes !== undefined)
    push("default_hold_ttl_minutes", d.defaultHoldTtlMinutes);
  if (d.overbookingEnabled !== undefined)
    push("overbooking_enabled", d.overbookingEnabled);
  if (d.confirmLocation) sets.push("location_confirmed_at=now()");
  if (d.policies !== undefined) push("policies", JSON.stringify(d.policies));
  if (d.ageBandConfig !== undefined)
    push("age_band_config", JSON.stringify(d.ageBandConfig));
  if (d.localizedLabels !== undefined)
    push("localized_labels", JSON.stringify(d.localizedLabels));
  if (d.customFields !== undefined)
    push("custom_fields", JSON.stringify(d.customFields));

  params.push(propertyId);
  await db.query(
    `UPDATE properties SET ${sets.join(",")} WHERE id=$${params.length}`,
    params,
  );

  if (d.amenities !== undefined) {
    await db.query("DELETE FROM amenities WHERE property_id=$1", [propertyId]);
    for (const name of [...new Set(d.amenities)]) {
      await db.query("INSERT INTO amenities(property_id,name) VALUES($1,$2)", [
        propertyId,
        name,
      ]);
    }
  }
  await audit(
    db,
    user.id,
    "property.global_profile.update",
    "property",
    propertyId,
  );
  return {
    propertyId,
    countryCode: nextCountry,
    timezone: nextTimezone,
    currencyCode: nextCurrency,
    currencyMinorUnits: nextMinorUnits,
    currentBusinessDate: nextBusinessDate,
  };
}

export async function createBrand(
  db: PoolClient,
  user: Actor,
  rawInput: unknown,
) {
  const d = brandSchema.parse(rawInput);
  const org = (
    await db.query("SELECT id,owner_id FROM organizations WHERE id=$1", [
      d.organizationId,
    ])
  ).rows[0];
  if (!org) throw new HttpError(404, "Organization not found");
  if (org.owner_id !== user.id && user.platform_role !== "super_admin") {
    throw new HttpError(403, "Only the organization owner can manage brands");
  }
  const row = (
    await db.query(
      "INSERT INTO brands(organization_id,name,code,default_locale,localized_labels) VALUES($1,$2,$3,$4,$5) RETURNING *",
      [
        d.organizationId,
        d.name,
        d.code ?? null,
        d.defaultLocale,
        JSON.stringify(d.localizedLabels),
      ],
    )
  ).rows[0];
  await audit(db, user.id, "brand.create", "brand", row.id);
  return row;
}

export async function createBuilding(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  rawInput: unknown,
) {
  const d = buildingSchema.parse(rawInput);
  const row = (
    await db.query(
      "INSERT INTO buildings(property_id,name,code,sort_order) VALUES($1,$2,$3,$4) RETURNING *",
      [propertyId, d.name, d.code, d.sortOrder],
    )
  ).rows[0];
  await audit(db, user.id, "building.create", "building", row.id);
  return row;
}

export async function createFloor(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  rawInput: unknown,
) {
  const d = floorSchema.parse(rawInput);
  const row = (
    await db.query(
      "INSERT INTO floors(property_id,building_id,label,level_number,sort_order) VALUES($1,$2,$3,$4,$5) RETURNING *",
      [propertyId, d.buildingId, d.label, d.levelNumber, d.sortOrder],
    )
  ).rows[0];
  await audit(db, user.id, "floor.create", "floor", row.id);
  return row;
}

export async function createPropertyImage(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  rawInput: unknown,
) {
  const d = propertyImageSchema.parse(rawInput);
  const row = (
    await db.query(
      "INSERT INTO property_images(property_id,room_type_id,url,alt_text,localized_captions,sort_order,is_primary) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *",
      [
        propertyId,
        d.roomTypeId ?? null,
        d.url,
        d.altText,
        JSON.stringify(d.localizedCaptions),
        d.sortOrder,
        d.isPrimary,
      ],
    )
  ).rows[0];
  await audit(db, user.id, "property_image.create", "property_image", row.id);
  return row;
}

export async function createRoomCategory(
  db: PoolClient,
  user: Actor,
  role: string,
  propertyId: string,
  rawInput: unknown,
) {
  const d = roomCategorySchema.parse(rawInput);
  if (d.overbookingLimit > 0) {
    const prop = (
      await db.query("SELECT overbooking_enabled FROM properties WHERE id=$1", [
        propertyId,
      ])
    ).rows[0];
    if (
      !prop?.overbooking_enabled ||
      (role !== "owner" && user.platform_role !== "super_admin")
    ) {
      throw new HttpError(
        403,
        "Overbooking limit cannot exceed zero unless explicitly enabled by an authorized property owner",
      );
    }
  }
  const baseOcc = d.baseOccupancy ?? Math.min(d.capacity, 2);
  const maxAdults = d.maxAdults ?? d.capacity;
  const row = (
    await db.query(
      `INSERT INTO room_types(
         property_id,name,code,capacity,units,category_kind,inventory_mode,
         base_occupancy,max_adults,max_children,max_infants,max_extra_beds,
         age_band_override,attributes,is_accessible,overbooking_limit,localized_labels
       ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17) RETURNING *`,
      [
        propertyId,
        d.name,
        d.code ?? null,
        d.capacity,
        d.units,
        d.categoryKind,
        d.inventoryMode,
        baseOcc,
        maxAdults,
        d.maxChildren,
        d.maxInfants,
        d.maxExtraBeds,
        d.ageBandOverride ? JSON.stringify(d.ageBandOverride) : null,
        JSON.stringify(d.attributes),
        d.isAccessible,
        d.overbookingLimit,
        JSON.stringify(d.localizedLabels),
      ],
    )
  ).rows[0];
  await audit(db, user.id, "room_type.create", "room_type", row.id);
  return row;
}

export async function createInventoryUnit(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  rawInput: unknown,
) {
  const d = inventoryUnitSchema.parse(rawInput);
  const row = (
    await db.query(
      `INSERT INTO inventory_units(
         property_id,room_type_id,building_id,floor_id,unit_code,name,unit_kind,
         is_sellable,is_accessible,max_occupancy,attributes
       ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
      [
        propertyId,
        d.roomTypeId,
        d.buildingId ?? null,
        d.floorId ?? null,
        d.unitCode,
        d.name,
        d.unitKind,
        d.isSellable,
        d.isAccessible,
        d.maxOccupancy ?? null,
        JSON.stringify(d.attributes),
      ],
    )
  ).rows[0];
  await audit(db, user.id, "inventory_unit.create", "inventory_unit", row.id);
  return row;
}

export async function linkInventoryUnits(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  rawInput: unknown,
) {
  const d = unitLinkSchema.parse(rawInput);
  // Prevent inverse hierarchy cycle for parent-child exclusivity links.
  if (
    ["exclusive_parent", "dorm_bed_in_room", "space_subdivision"].includes(
      d.linkType,
    )
  ) {
    const cycle = await db.query(
      `WITH RECURSIVE descendants AS (
         SELECT child_unit_id AS uid FROM inventory_unit_links
         WHERE property_id=$1 AND parent_unit_id=$2
           AND link_type IN ('exclusive_parent','dorm_bed_in_room','space_subdivision')
         UNION
         SELECT l.child_unit_id FROM inventory_unit_links l
         JOIN descendants d ON d.uid=l.parent_unit_id
         WHERE l.property_id=$1
           AND l.link_type IN ('exclusive_parent','dorm_bed_in_room','space_subdivision')
       )
       SELECT 1 FROM descendants WHERE uid=$3 LIMIT 1`,
      [propertyId, d.childUnitId, d.parentUnitId],
    );
    if (cycle.rowCount) {
      throw new HttpError(
        409,
        "Exclusivity link would create a circular unit hierarchy",
      );
    }
  }
  const row = (
    await db.query(
      "INSERT INTO inventory_unit_links(property_id,parent_unit_id,child_unit_id,link_type) VALUES($1,$2,$3,$4) RETURNING *",
      [propertyId, d.parentUnitId, d.childUnitId, d.linkType],
    )
  ).rows[0];
  await audit(
    db,
    user.id,
    "inventory_unit_link.create",
    "inventory_unit_link",
    row.id,
  );
  return row;
}

export async function upsertOtaRoomMapping(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  rawInput: unknown,
) {
  const d = otaRoomMappingSchema.parse(rawInput);
  const provider = await db.query("SELECT id FROM ota_providers WHERE id=$1", [
    d.providerId,
  ]);
  if (!provider.rowCount) {
    throw new HttpError(404, "Unknown OTA provider");
  }
  const row = (
    await db.query(
      `INSERT INTO ota_room_mappings(property_id,provider_id,room_type_id,external_room_id,external_room_name,mapping_status)
       VALUES($1,$2,$3,$4,$5,$6)
       ON CONFLICT(property_id,provider_id,external_room_id)
       DO UPDATE SET room_type_id=excluded.room_type_id,external_room_name=excluded.external_room_name,mapping_status=excluded.mapping_status
       RETURNING *`,
      [
        propertyId,
        d.providerId,
        d.roomTypeId,
        d.externalRoomId,
        d.externalRoomName,
        d.mappingStatus,
      ],
    )
  ).rows[0];
  await audit(
    db,
    user.id,
    "ota_room_mapping.upsert",
    "ota_room_mapping",
    row.id,
  );
  return row;
}

export const createAdditionalPropertySchema = z.object({
  name: z.string().trim().min(2).max(160),
  type: z.enum(PROPERTY_TYPES).default("hotel"),
  email: email.or(z.literal("")).default(""),
  phone: z.string().trim().max(40).default(""),
  address: z.string().trim().max(500).default(""),
  countryCode: z
    .string()
    .trim()
    .refine(isValidCountryCode, "Invalid ISO 3166-1 alpha-2 country code")
    .transform(normalizeCountryCode)
    .optional(),
  region: z.string().trim().max(120).default(""),
  city: z.string().trim().max(120).default(""),
  timezone: z
    .string()
    .trim()
    .refine(isValidIanaTimeZone, "Invalid IANA timezone")
    .optional(),
  currencyCode: z
    .string()
    .trim()
    .refine(isValidIso4217Currency, "Invalid ISO 4217 currency code")
    .transform((c) => c.toUpperCase())
    .optional(),
  locale: z
    .string()
    .trim()
    .refine(isValidBcp47Locale, "Invalid BCP 47 locale tag")
    .transform(normalizeBcp47Locale)
    .default("en"),
  taxJurisdiction: z.string().trim().max(80).default(""),
});

export async function createAdditionalProperty(
  db: PoolClient,
  user: Actor,
  role: string,
  sourcePropertyId: string,
  rawInput: unknown,
) {
  if (role !== "owner") {
    throw new HttpError(
      403,
      "Only the organization owner can create additional properties",
    );
  }
  const d = createAdditionalPropertySchema.parse(rawInput);
  const src = (
    await db.query(
      `SELECT p.organization_id, p.status, o.owner_id
       FROM properties p
       JOIN organizations o ON o.id = p.organization_id
       WHERE p.id = $1`,
      [sourcePropertyId],
    )
  ).rows[0];
  if (!src) throw new HttpError(404, "Source property not found");
  if (src.owner_id !== user.id) {
    throw new HttpError(
      403,
      "Only the organization owner can add properties to this organization",
    );
  }

  const minorUnits = d.currencyCode ? currencyMinorUnits(d.currencyCode) : null;
  const businessDate = d.timezone
    ? computeBusinessDate(new Date(), d.timezone, "04:00:00")
    : null;
  const confirmed = Boolean(d.countryCode && d.timezone && d.currencyCode);
  const newStatus = src.status === "active" ? "active" : "pending";

  const prop = (
    await db.query(
      `INSERT INTO properties(
         organization_id,name,type,email,phone,address,status,
         country_code,region,city,timezone,currency_code,currency_minor_units,
         locale,tax_jurisdiction,current_business_date,location_confirmed_at
       ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
       RETURNING *`,
      [
        src.organization_id,
        d.name,
        d.type,
        d.email,
        d.phone,
        d.address,
        newStatus,
        d.countryCode ?? null,
        d.region,
        d.city,
        d.timezone ?? null,
        d.currencyCode ?? null,
        minorUnits,
        d.locale,
        d.taxJurisdiction,
        businessDate,
        confirmed ? new Date() : null,
      ],
    )
  ).rows[0];

  await db.query(
    "INSERT INTO memberships(property_id,user_id,role) VALUES($1,$2,'owner')",
    [prop.id, user.id],
  );

  // Mirror starter/trial subscription if a plan exists for the source property.
  const srcSub = (
    await db.query(
      "SELECT plan_id FROM subscriptions WHERE property_id=$1 LIMIT 1",
      [sourcePropertyId],
    )
  ).rows[0];
  const fallbackPlan = srcSub
    ? { id: srcSub.plan_id }
    : (await db.query("SELECT id FROM plans ORDER BY id ASC LIMIT 1")).rows[0];
  if (fallbackPlan?.id) {
    await db.query(
      "INSERT INTO subscriptions(property_id,plan_id,status,renews_at) VALUES($1,$2,'trial',now() + interval '14 days')",
      [prop.id, fallbackPlan.id],
    );
  }

  await audit(db, user.id, "property.create_additional", "property", prop.id);
  return prop;
}

export async function deletePropertyImage(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  imageId: string,
) {
  const row = (
    await db.query(
      "DELETE FROM property_images WHERE id=$1 AND property_id=$2 RETURNING id",
      [imageId, propertyId],
    )
  ).rows[0];
  if (!row) throw new HttpError(404, "Property image not found");
  await audit(db, user.id, "property_image.delete", "property_image", row.id);
  return row;
}

export const updateRoomCategorySchema = z.object({
  roomTypeId: z.string().uuid(),
  name: z.string().trim().min(2).max(100).optional(),
  code: z.string().trim().max(40).nullable().optional(),
  capacity: z.coerce.number().int().min(1).max(5000).optional(),
  units: z.coerce.number().int().min(1).max(10000).optional(),
  categoryKind: z.enum(CATEGORY_KINDS).optional(),
  inventoryMode: z.enum(INVENTORY_MODES).optional(),
  baseOccupancy: z.coerce.number().int().min(1).max(5000).optional(),
  maxAdults: z.coerce.number().int().min(1).max(5000).optional(),
  maxChildren: z.coerce.number().int().min(0).max(1000).optional(),
  maxInfants: z.coerce.number().int().min(0).max(500).optional(),
  maxExtraBeds: z.coerce.number().int().min(0).max(50).optional(),
  ageBandOverride: ageBandSchema.nullable().optional(),
  isAccessible: z.boolean().optional(),
  overbookingLimit: z.coerce.number().int().min(0).max(500).optional(),
});

export async function updateRoomCategory(
  db: PoolClient,
  user: Actor,
  role: string,
  propertyId: string,
  rawInput: unknown,
) {
  const d = updateRoomCategorySchema.parse(rawInput);
  if (d.overbookingLimit !== undefined && d.overbookingLimit > 0) {
    const prop = (
      await db.query("SELECT overbooking_enabled FROM properties WHERE id=$1", [
        propertyId,
      ])
    ).rows[0];
    if (
      !prop?.overbooking_enabled ||
      (role !== "owner" && user.platform_role !== "super_admin")
    ) {
      throw new HttpError(
        403,
        "Overbooking limit cannot exceed zero unless explicitly enabled by an authorized property owner",
      );
    }
  }
  const sets: string[] = [];
  const params: unknown[] = [];
  const push = (col: string, val: unknown) => {
    params.push(val);
    sets.push(`${col}=$${params.length}`);
  };
  if (d.name !== undefined) push("name", d.name);
  if (d.code !== undefined) push("code", d.code);
  if (d.capacity !== undefined) push("capacity", d.capacity);
  if (d.units !== undefined) push("units", d.units);
  if (d.categoryKind !== undefined) push("category_kind", d.categoryKind);
  if (d.inventoryMode !== undefined) push("inventory_mode", d.inventoryMode);
  if (d.baseOccupancy !== undefined) push("base_occupancy", d.baseOccupancy);
  if (d.maxAdults !== undefined) push("max_adults", d.maxAdults);
  if (d.maxChildren !== undefined) push("max_children", d.maxChildren);
  if (d.maxInfants !== undefined) push("max_infants", d.maxInfants);
  if (d.maxExtraBeds !== undefined) push("max_extra_beds", d.maxExtraBeds);
  if (d.ageBandOverride !== undefined)
    push(
      "age_band_override",
      d.ageBandOverride ? JSON.stringify(d.ageBandOverride) : null,
    );
  if (d.isAccessible !== undefined) push("is_accessible", d.isAccessible);
  if (d.overbookingLimit !== undefined)
    push("overbooking_limit", d.overbookingLimit);
  if (sets.length === 0) {
    throw new HttpError(400, "No room category fields provided to update");
  }
  params.push(d.roomTypeId, propertyId);
  const row = (
    await db.query(
      `UPDATE room_types SET ${sets.join(",")}
       WHERE id=$${params.length - 1} AND property_id=$${params.length}
       RETURNING *`,
      params,
    )
  ).rows[0];
  if (!row) throw new HttpError(404, "Room category not found");
  await audit(db, user.id, "room_type.update", "room_type", row.id);
  return row;
}

export async function deleteInventoryUnitLink(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  linkId: string,
) {
  const row = (
    await db.query(
      "DELETE FROM inventory_unit_links WHERE id=$1 AND property_id=$2 RETURNING id",
      [linkId, propertyId],
    )
  ).rows[0];
  if (!row) throw new HttpError(404, "Unit link not found");
  await audit(
    db,
    user.id,
    "inventory_unit_link.delete",
    "inventory_unit_link",
    row.id,
  );
  return row;
}
