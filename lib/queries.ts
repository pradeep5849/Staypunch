import { transaction } from "./db";
import {
  getFallbackPublishedCatalogue,
  getPublishedPricingCatalogue,
  type PublishedPricingCatalogue,
} from "./billing/service";

export async function publicPlans() {
  if (!process.env.DATABASE_URL) return null;
  try {
    return await transaction(
      null,
      async (db) =>
        (
          await db.query(
            "SELECT * FROM plans ORDER BY CASE id WHEN 'starter' THEN 1 WHEN 'professional' THEN 2 WHEN 'premium' THEN 3 ELSE 4 END",
          )
        ).rows,
    );
  } catch {
    return null;
  }
}

export async function publicPricingCatalogue(): Promise<PublishedPricingCatalogue> {
  if (!process.env.DATABASE_URL) return getFallbackPublishedCatalogue();
  try {
    return await transaction(null, async (db) =>
      getPublishedPricingCatalogue(db),
    );
  } catch {
    return getFallbackPublishedCatalogue();
  }
}
