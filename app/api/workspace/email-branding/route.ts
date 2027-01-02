import { NextResponse } from "next/server";
import { z } from "zod";
import type { PoolClient } from "pg";
import {
  checkOrigin,
  HttpError,
  requireActor,
  responseError,
} from "../../../../lib/security";
import { audit, transaction } from "../../../../lib/db";

const optionalUrl = z
  .string()
  .trim()
  .max(500)
  .refine(
    (v) => v === "" || /^https?:\/\//i.test(v),
    "URL must start with http:// or https://",
  )
  .optional();

const brandingSchema = z.object({
  brandColor: z
    .string()
    .trim()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .optional(),
  logoUrl: optionalUrl,
  coverPhotoUrl: optionalUrl,
  tagline: z.string().trim().max(160).optional(),
  websiteUrl: optionalUrl,
  mapsUrl: optionalUrl,
  cancellationPolicy: z.string().trim().max(500).optional(),
  gstin: z
    .string()
    .trim()
    .max(32)
    .refine(
      (v) => v === "" || (v.length >= 5 && v.length <= 32),
      "GSTIN must be 5–32 characters",
    )
    .optional(),
  signature: z.string().trim().max(400).optional(),
  socialLinks: z
    .array(
      z.object({
        label: z.string().trim().min(1).max(40),
        url: z
          .string()
          .trim()
          .max(500)
          .refine((v) => /^https?:\/\//i.test(v)),
      }),
    )
    .max(6)
    .optional(),
});

const preferencesSchema = z.object({
  direct_enabled: z.boolean(),
  manual_enabled: z.boolean(),
  whatsapp_enabled: z.boolean(),
  b2b_recipient_role: z.enum([
    "guest",
    "agent",
    "corporate_contact",
    "group_organiser",
  ]),
  ota_internal_alerts: z.boolean(),
});

async function hasBrandingColumns(db: PoolClient) {
  const res = await db.query<{ c: string }>(
    "SELECT count(*)::text c FROM information_schema.columns WHERE table_schema='public' AND table_name='properties' AND column_name IN ('brand_color','communication_preferences')",
  );
  return Number(res.rows[0]?.c ?? "0") === 2;
}

export async function GET() {
  try {
    const user = await requireActor();
    return await transaction(user.id, async (db) => {
      const member = (
        await db.query<{ property_id: string; role: string }>(
          "SELECT property_id, role FROM memberships WHERE user_id=$1 ORDER BY created_at LIMIT 1",
          [user.id],
        )
      ).rows[0];
      if (!member) throw new HttpError(404, "No property");
      const migrated = await hasBrandingColumns(db);
      if (!migrated) {
        const p = (
          await db.query<{
            name: string;
            email: string;
            phone: string;
            address: string;
          }>("SELECT name,email,phone,address FROM properties WHERE id=$1", [
            member.property_id,
          ])
        ).rows[0];
        return NextResponse.json({
          migrated: false,
          branding: {
            name: p?.name ?? "",
            email: p?.email ?? "",
            phone: p?.phone ?? "",
            address: p?.address ?? "",
          },
          preferences: {
            direct_enabled: true,
            manual_enabled: true,
            whatsapp_enabled: true,
            b2b_recipient_role: "guest",
            ota_internal_alerts: true,
          },
        });
      }
      const p = (
        await db.query<{
          name: string;
          email: string;
          phone: string;
          address: string;
          brand_color: string | null;
          logo_url: string | null;
          cover_photo_url: string | null;
          tagline: string;
          website_url: string | null;
          maps_url: string | null;
          social_links: { label: string; url: string }[];
          cancellation_policy: string;
          gstin: string | null;
          email_signature: string;
          communication_preferences: z.infer<typeof preferencesSchema>;
        }>(
          `SELECT name,email,phone,address,brand_color,logo_url,cover_photo_url,
                  tagline,website_url,maps_url,social_links,cancellation_policy,
                  gstin,email_signature,communication_preferences
             FROM properties WHERE id=$1`,
          [member.property_id],
        )
      ).rows[0];
      return NextResponse.json({
        migrated: true,
        branding: {
          name: p.name,
          email: p.email,
          phone: p.phone,
          address: p.address,
          brandColor: p.brand_color ?? "#1b4d3e",
          logoUrl: p.logo_url ?? "",
          coverPhotoUrl: p.cover_photo_url ?? "",
          tagline: p.tagline,
          websiteUrl: p.website_url ?? "",
          mapsUrl: p.maps_url ?? "",
          socialLinks: p.social_links ?? [],
          cancellationPolicy: p.cancellation_policy,
          gstin: p.gstin ?? "",
          signature: p.email_signature,
        },
        preferences: p.communication_preferences,
      });
    });
  } catch (e) {
    return responseError(e);
  }
}

export async function POST(req: Request) {
  try {
    checkOrigin(req);
    const user = await requireActor();
    const body = (await req.json().catch(() => null)) as {
      action?: string;
      branding?: unknown;
      preferences?: unknown;
    } | null;
    if (!body) throw new HttpError(400, "Invalid JSON");

    return await transaction(user.id, async (db) => {
      const member = (
        await db.query<{ property_id: string; role: string }>(
          "SELECT property_id, role FROM memberships WHERE user_id=$1 ORDER BY created_at LIMIT 1",
          [user.id],
        )
      ).rows[0];
      if (!member || !["owner", "manager"].includes(member.role))
        throw new HttpError(403, "Owner or manager access required");

      if (body.action === "send_test") {
        if (process.env.EMAIL_SENDING_ENABLED !== "true") {
          throw new HttpError(
            409,
            "Outbound email sending is disabled in this environment.",
          );
        }
        if (!user.email_verified_at) {
          throw new HttpError(
            409,
            "Verify your owner email before sending a test.",
          );
        }
        await audit(
          db,
          user.id,
          "email_branding_test_requested",
          "properties",
          member.property_id,
        );
        return NextResponse.json({
          ok: true,
          queued: true,
          recipient: user.email,
        });
      }

      if (!(await hasBrandingColumns(db))) {
        throw new HttpError(
          409,
          "Hotel email branding columns require migration 20270102100000 approval before saving.",
        );
      }

      const parsedBranding = brandingSchema.safeParse(body.branding);
      const parsedPrefs = preferencesSchema.safeParse(body.preferences);
      if (!parsedBranding.success || !parsedPrefs.success) {
        throw new HttpError(400, "Invalid branding or preference values.");
      }
      const b = parsedBranding.data;
      const prefs = parsedPrefs.data;
      await db.query(
        `UPDATE properties SET
           brand_color=$2, logo_url=nullif($3,''), cover_photo_url=nullif($4,''),
           tagline=$5, website_url=nullif($6,''), maps_url=nullif($7,''),
           social_links=$8::jsonb, cancellation_policy=$9, gstin=nullif($10,''),
           email_signature=$11, communication_preferences=$12::jsonb, updated_at=now()
         WHERE id=$1`,
        [
          member.property_id,
          b.brandColor ?? null,
          b.logoUrl ?? "",
          b.coverPhotoUrl ?? "",
          b.tagline ?? "",
          b.websiteUrl ?? "",
          b.mapsUrl ?? "",
          JSON.stringify(b.socialLinks ?? []),
          b.cancellationPolicy ?? "",
          b.gstin ?? "",
          b.signature ?? "",
          JSON.stringify(prefs),
        ],
      );
      await audit(
        db,
        user.id,
        "email_branding_updated",
        "properties",
        member.property_id,
      );
      return NextResponse.json({ ok: true });
    });
  } catch (e) {
    return responseError(e);
  }
}
