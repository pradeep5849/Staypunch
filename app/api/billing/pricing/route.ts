import { NextResponse } from "next/server";
import { pool } from "../../../../lib/db";
import {
  getFallbackPublishedCatalogue,
  getPublishedPricingCatalogue,
} from "../../../../lib/billing/service";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const db = await pool().connect();
    try {
      const catalogue = await getPublishedPricingCatalogue(db);
      return NextResponse.json(catalogue);
    } finally {
      db.release();
    }
  } catch {
    return NextResponse.json(getFallbackPublishedCatalogue());
  }
}
