import type { PoolClient } from "pg";
import { z } from "zod";
import { audit } from "../db";
import { type Actor, HttpError } from "../security";
import {
  CATEGORY_KINDS,
  INVENTORY_MODES,
  PROPERTY_TEMPLATES,
  roomCategorySchema,
} from "./property-model";

export type CsvImportRowPreview = {
  lineNumber: number;
  name: string;
  code?: string;
  categoryKind: (typeof CATEGORY_KINDS)[number];
  inventoryMode: (typeof INVENTORY_MODES)[number];
  capacity: number;
  units: number;
  baseOccupancy: number;
  maxAdults: number;
  maxChildren: number;
  maxExtraBeds: number;
  isAccessible: boolean;
};

export type CsvImportPreviewResult = {
  totalRows: number;
  validRows: CsvImportRowPreview[];
  errors: Array<{ lineNumber: number; message: string }>;
};

function splitCsvLine(line: string): string[] {
  const fields: string[] = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      fields.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  fields.push(current.trim());
  return fields;
}

/**
 * Parses and validates a room-category CSV payload (dry-run preview or commit).
 * Header columns: name,code,category_kind,inventory_mode,capacity,units,base_occupancy,max_adults,max_children,max_extra_beds,is_accessible
 */
export function parseRoomCategoriesCsv(
  csvText: string,
): CsvImportPreviewResult {
  const lines = csvText
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length < 2) {
    return {
      totalRows: 0,
      validRows: [],
      errors: [
        {
          lineNumber: 1,
          message: "CSV must include a header row and at least one data row",
        },
      ],
    };
  }
  if (lines.length > 201) {
    return {
      totalRows: lines.length - 1,
      validRows: [],
      errors: [
        {
          lineNumber: 1,
          message: "CSV import is bounded to 200 categories per batch",
        },
      ],
    };
  }

  const headers = splitCsvLine(lines[0]).map((h) => h.toLowerCase());
  const idx = (key: string) => headers.indexOf(key);
  if (idx("name") === -1 || idx("capacity") === -1 || idx("units") === -1) {
    return {
      totalRows: lines.length - 1,
      validRows: [],
      errors: [
        {
          lineNumber: 1,
          message: "Missing required CSV headers: name, capacity, units",
        },
      ],
    };
  }

  const validRows: CsvImportRowPreview[] = [];
  const errors: Array<{ lineNumber: number; message: string }> = [];
  const seenNames = new Set<string>();

  for (let i = 1; i < lines.length; i++) {
    const lineNumber = i + 1;
    const cols = splitCsvLine(lines[i]);
    const get = (key: string) => {
      const pos = idx(key);
      return pos >= 0 ? (cols[pos] ?? "").trim() : "";
    };

    const raw = {
      name: get("name"),
      code: get("code") || undefined,
      categoryKind: (get("category_kind") ||
        "room") as (typeof CATEGORY_KINDS)[number],
      inventoryMode: (get("inventory_mode") ||
        "pooled") as (typeof INVENTORY_MODES)[number],
      capacity: get("capacity"),
      units: get("units"),
      baseOccupancy: get("base_occupancy") || undefined,
      maxAdults: get("max_adults") || undefined,
      maxChildren: get("max_children") || 0,
      maxExtraBeds: get("max_extra_beds") || 0,
      isAccessible: ["true", "1", "yes"].includes(
        get("is_accessible").toLowerCase(),
      ),
    };

    const parsed = roomCategorySchema.safeParse(raw);
    if (!parsed.success) {
      errors.push({
        lineNumber,
        message: parsed.error.issues[0]?.message ?? "Invalid CSV row",
      });
      continue;
    }

    const nameKey = parsed.data.name.toLowerCase();
    if (seenNames.has(nameKey)) {
      errors.push({
        lineNumber,
        message: `Duplicate room category name in CSV: ${parsed.data.name}`,
      });
      continue;
    }
    seenNames.add(nameKey);

    validRows.push({
      lineNumber,
      name: parsed.data.name,
      code: parsed.data.code,
      categoryKind: parsed.data.categoryKind,
      inventoryMode: parsed.data.inventoryMode,
      capacity: parsed.data.capacity,
      units: parsed.data.units,
      baseOccupancy:
        parsed.data.baseOccupancy ?? Math.min(parsed.data.capacity, 2),
      maxAdults: parsed.data.maxAdults ?? parsed.data.capacity,
      maxChildren: parsed.data.maxChildren,
      maxExtraBeds: parsed.data.maxExtraBeds,
      isAccessible: parsed.data.isAccessible,
    });
  }

  return {
    totalRows: lines.length - 1,
    validRows,
    errors,
  };
}

export const csvImportRequestSchema = z.object({
  csvText: z.string().min(5).max(100_000),
  dryRun: z.boolean().default(true),
});

export async function handleRoomCategoriesCsvImport(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  rawInput: unknown,
) {
  const d = csvImportRequestSchema.parse(rawInput);
  const preview = parseRoomCategoriesCsv(d.csvText);
  if (d.dryRun || preview.errors.length > 0) {
    return {
      dryRun: d.dryRun,
      imported: 0,
      ...preview,
    };
  }
  let imported = 0;
  for (const row of preview.validRows) {
    const inserted = await db.query(
      `INSERT INTO room_types(
         property_id,name,code,capacity,units,category_kind,inventory_mode,
         base_occupancy,max_adults,max_children,max_extra_beds,is_accessible
       ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
       ON CONFLICT(property_id,name) DO NOTHING
       RETURNING id`,
      [
        propertyId,
        row.name,
        row.code ?? null,
        row.capacity,
        row.units,
        row.categoryKind,
        row.inventoryMode,
        row.baseOccupancy,
        row.maxAdults,
        row.maxChildren,
        row.maxExtraBeds,
        row.isAccessible,
      ],
    );
    if (inserted.rowCount) imported++;
  }
  await audit(db, user.id, "onboarding.csv_import", "property", propertyId);
  return {
    dryRun: false,
    imported,
    ...preview,
  };
}

export async function applyPropertyTemplate(
  db: PoolClient,
  user: Actor,
  propertyId: string,
  templateId: string,
) {
  const template = PROPERTY_TEMPLATES.find((t) => t.id === templateId);
  if (!template) throw new HttpError(404, "Unknown property template");

  await db.query("UPDATE properties SET type=$1 WHERE id=$2", [
    template.id,
    propertyId,
  ]);
  let created = 0;
  for (const cat of template.sampleCategories) {
    const res = await db.query(
      `INSERT INTO room_types(
         property_id,name,capacity,units,category_kind,inventory_mode,
         base_occupancy,max_adults,max_children
       ) VALUES($1,$2,$3,2,$4,$5,$6,$7,$8)
       ON CONFLICT(property_id,name) DO NOTHING
       RETURNING id`,
      [
        propertyId,
        cat.name,
        Math.max(cat.maxAdults, cat.baseOccupancy),
        cat.categoryKind,
        cat.inventoryMode,
        cat.baseOccupancy,
        cat.maxAdults,
        cat.maxChildren,
      ],
    );
    if (res.rowCount) created++;
  }
  await audit(
    db,
    user.id,
    `onboarding.template.${template.id}`,
    "property",
    propertyId,
  );
  return { templateId: template.id, createdCategories: created };
}
