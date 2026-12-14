import { enqueueEmail, accountLink } from "../../../../lib/email/messages";
import { z } from "zod";
import { transaction, audit } from "../../../../lib/db";
import { suggestPropertyLocationDefaults } from "../../../../lib/global/suggestions";
import {
  createBrand,
  createBuilding,
  createFloor,
  createInventoryUnit,
  createPropertyImage,
  createRoomCategory,
  linkInventoryUnits,
  PROPERTY_TEMPLATES,
  updatePropertyGlobalProfile,
  upsertOtaRoomMapping,
} from "../../../../lib/s1b/property-model";
import {
  authorizeOverbooking,
  commitAvailabilityHold,
  createAvailabilityHold,
  createInventoryAllotment,
  createInventoryBlock,
  expireStaleHolds,
  queryAvailabilitySnapshot,
  releaseAvailabilityHold,
  releaseDueAllotments,
  releaseInventoryBlock,
  setCalendarCapacity,
} from "../../../../lib/s1b/inventory-ledger";
import {
  calculateLiveQuote,
  copyRatePlanRules,
  createPackage,
  createRatePlan,
  createRateRestriction,
  createRateRule,
  createTaxRule,
  requestRateOverride,
  revalidateQuote,
  reviewRateOverride,
  upsertOtaRateMapping,
} from "../../../../lib/s1b/rate-service";
import {
  applyPropertyTemplate,
  handleRoomCategoriesCsvImport,
} from "../../../../lib/s1b/onboarding-import";
import {
  addGuestNote,
  anonymizeGuestProfile,
  captureRegistrationCard,
  createGuestProfile,
  createPromoCode,
  createRegistrationCardTemplate,
  findGuestDuplicates,
  getEffectiveGuestConsents,
  mergeGuestProfiles,
  recordGuestConsent,
  updateGuestProfile,
  validatePromoCode,
} from "../../../../lib/s2/guest-crm";
import {
  checkOrigin,
  hash,
  HttpError,
  propertyAccess,
  requireActor,
  rateLimit,
  responseError,
  token,
} from "../../../../lib/security";
import { email } from "../../../../lib/validation";

export async function GET(
  req: Request,
  { params }: { params: Promise<{ resource: string }> },
) {
  try {
    const u = await requireActor();
    const { resource } = await params;
    const url = new URL(req.url);
    if (resource === "templates") {
      return Response.json({ templates: PROPERTY_TEMPLATES });
    }
    if (resource === "location-suggestions") {
      const countryCode = url.searchParams.get("country") ?? "";
      const region = url.searchParams.get("region") ?? undefined;
      if (!/^[a-zA-Z]{2}$/.test(countryCode.trim())) {
        throw new HttpError(400, "Valid 2-letter ISO country code required");
      }
      return Response.json({
        suggestion: suggestPropertyLocationDefaults({ countryCode, region }),
      });
    }
    const pid = z.string().uuid().parse(url.searchParams.get("propertyId"));
    const data = await transaction(u.id, async (db) => {
      await propertyAccess(db, u, pid, "property.read");
      if (resource === "hierarchy") {
        const property = (
          await db.query("SELECT * FROM properties WHERE id=$1", [pid])
        ).rows[0];
        const brands = (
          await db.query(
            "SELECT * FROM brands WHERE organization_id=$1 ORDER BY name",
            [property.organization_id],
          )
        ).rows;
        const buildings = (
          await db.query(
            "SELECT * FROM buildings WHERE property_id=$1 ORDER BY sort_order,name",
            [pid],
          )
        ).rows;
        const floors = (
          await db.query(
            "SELECT * FROM floors WHERE property_id=$1 ORDER BY sort_order,level_number",
            [pid],
          )
        ).rows;
        const roomTypes = (
          await db.query(
            "SELECT * FROM room_types WHERE property_id=$1 ORDER BY name",
            [pid],
          )
        ).rows;
        const units = (
          await db.query(
            "SELECT * FROM inventory_units WHERE property_id=$1 ORDER BY unit_code",
            [pid],
          )
        ).rows;
        const links = (
          await db.query(
            "SELECT * FROM inventory_unit_links WHERE property_id=$1 ORDER BY created_at",
            [pid],
          )
        ).rows;
        const images = (
          await db.query(
            "SELECT * FROM property_images WHERE property_id=$1 ORDER BY sort_order,created_at",
            [pid],
          )
        ).rows;
        const otaMappings = (
          await db.query(
            "SELECT * FROM ota_room_mappings WHERE property_id=$1 ORDER BY provider_id,external_room_id",
            [pid],
          )
        ).rows;
        return {
          property,
          brands,
          buildings,
          floors,
          roomTypes,
          units,
          links,
          images,
          otaMappings,
        };
      }
      if (resource === "inventory-availability") {
        const roomTypeId = z
          .string()
          .uuid()
          .parse(url.searchParams.get("roomTypeId"));
        const startDate = z.string().parse(url.searchParams.get("startDate"));
        const endDate = z.string().parse(url.searchParams.get("endDate"));
        return queryAvailabilitySnapshot(
          db,
          pid,
          roomTypeId,
          startDate,
          endDate,
        );
      }
      if (resource === "inventory-movements") {
        const rows = (
          await db.query(
            "SELECT * FROM inventory_movements WHERE property_id=$1 ORDER BY id DESC LIMIT 200",
            [pid],
          )
        ).rows;
        return { movements: rows };
      }
      if (resource === "rates-overview") {
        const ratePlans = (
          await db.query(
            "SELECT * FROM rate_plans WHERE property_id=$1 ORDER BY code",
            [pid],
          )
        ).rows;
        const rateRules = (
          await db.query(
            "SELECT * FROM rate_rules WHERE property_id=$1 ORDER BY start_date DESC LIMIT 200",
            [pid],
          )
        ).rows;
        const restrictions = (
          await db.query(
            "SELECT * FROM rate_restrictions WHERE property_id=$1 ORDER BY start_date DESC LIMIT 200",
            [pid],
          )
        ).rows;
        const taxRules = (
          await db.query(
            "SELECT * FROM tax_rules WHERE property_id=$1 ORDER BY calculation_order,code",
            [pid],
          )
        ).rows;
        const packages = (
          await db.query(
            "SELECT * FROM packages WHERE property_id=$1 ORDER BY code",
            [pid],
          )
        ).rows;
        const overrides = (
          await db.query(
            "SELECT * FROM rate_override_requests WHERE property_id=$1 ORDER BY created_at DESC LIMIT 100",
            [pid],
          )
        ).rows;
        const otaRateMappings = (
          await db.query(
            "SELECT * FROM ota_rate_mappings WHERE property_id=$1 ORDER BY provider_id,external_rate_id",
            [pid],
          )
        ).rows;
        return {
          ratePlans,
          rateRules,
          restrictions,
          taxRules,
          packages,
          overrides,
          otaRateMappings,
        };
      }
      if (resource === "guests") {
        const propRow = (
          await db.query("SELECT organization_id FROM properties WHERE id=$1", [
            pid,
          ])
        ).rows[0];
        const guests = (
          await db.query(
            "SELECT * FROM guests WHERE organization_id=$1 AND merged_into_guest_id IS NULL ORDER BY created_at DESC LIMIT 200",
            [propRow.organization_id],
          )
        ).rows;
        const notes = (
          await db.query(
            "SELECT * FROM guest_notes WHERE property_id=$1 ORDER BY created_at DESC LIMIT 200",
            [pid],
          )
        ).rows;
        return { guests, notes };
      }
      if (resource === "guest-duplicates") {
        const guestId = z
          .string()
          .uuid()
          .parse(url.searchParams.get("guestId"));
        return {
          duplicates: await findGuestDuplicates(db, pid, { guestId }),
        };
      }
      if (resource === "guest-consents") {
        const guestId = z
          .string()
          .uuid()
          .parse(url.searchParams.get("guestId"));
        const effective = await getEffectiveGuestConsents(db, pid, guestId);
        const history = (
          await db.query(
            "SELECT * FROM guest_consents WHERE guest_id=$1 ORDER BY captured_at DESC, id DESC LIMIT 100",
            [guestId],
          )
        ).rows;
        return { effective, history };
      }
      if (resource === "registration-cards") {
        const templates = (
          await db.query(
            "SELECT * FROM registration_card_templates WHERE property_id=$1 ORDER BY is_default DESC, name",
            [pid],
          )
        ).rows;
        const cards = (
          await db.query(
            "SELECT * FROM guest_registration_cards WHERE property_id=$1 ORDER BY created_at DESC LIMIT 100",
            [pid],
          )
        ).rows;
        return { templates, cards };
      }
      if (resource === "promo-codes") {
        const promos = (
          await db.query(
            "SELECT * FROM promo_codes WHERE property_id=$1 ORDER BY active DESC, code",
            [pid],
          )
        ).rows;
        return { promos };
      }
      throw new HttpError(404, "Unknown resource");
    });
    return Response.json(data);
  } catch (e) {
    return responseError(e);
  }
}

export async function POST(
  req: Request,
  { params }: { params: Promise<{ resource: string }> },
) {
  try {
    checkOrigin(req);
    const u = await requireActor();
    const { resource } = await params;
    const body = await req.json();

    if (resource === "brands") {
      const record = await transaction(u.id, (db) => createBrand(db, u, body));
      return Response.json({ ok: true, message: "Brand saved.", record });
    }

    const pid = z.string().uuid().parse(body.propertyId);
    const result = await transaction(u.id, async (db) => {
      const access = await propertyAccess(
        db,
        u,
        pid,
        resource === "staff"
          ? "staff.write"
          : ["support", "reply"].includes(resource)
            ? "support.write"
            : ["quote-preview", "quote-revalidate", "promo-validate"].includes(
                  resource,
                )
              ? "property.read"
              : "property.write",
      );
      let record: unknown;
      if (resource === "property") {
        record = await updatePropertyGlobalProfile(
          db,
          u,
          access.role,
          pid,
          body,
        );
      } else if (resource === "rooms") {
        record = await createRoomCategory(db, u, access.role, pid, body);
      } else if (resource === "buildings") {
        record = await createBuilding(db, u, pid, body);
      } else if (resource === "floors") {
        record = await createFloor(db, u, pid, body);
      } else if (resource === "images") {
        record = await createPropertyImage(db, u, pid, body);
      } else if (resource === "units") {
        record = await createInventoryUnit(db, u, pid, body);
      } else if (resource === "unit-links") {
        record = await linkInventoryUnits(db, u, pid, body);
      } else if (resource === "ota-room-mappings") {
        record = await upsertOtaRoomMapping(db, u, pid, body);
      } else if (resource === "inventory-capacity") {
        record = await setCalendarCapacity(db, u, pid, body);
      } else if (resource === "inventory-overbooking") {
        record = await authorizeOverbooking(db, u, access.role, pid, body);
      } else if (resource === "inventory-blocks") {
        record = await createInventoryBlock(db, u, pid, body);
      } else if (resource === "inventory-blocks-release") {
        record = await releaseInventoryBlock(
          db,
          u,
          pid,
          z.string().uuid().parse(body.blockId),
        );
      } else if (resource === "inventory-allotments") {
        record = await createInventoryAllotment(db, u, pid, body);
      } else if (resource === "inventory-allotments-release") {
        record = await releaseDueAllotments(db, u, pid);
      } else if (resource === "inventory-holds") {
        record = await createAvailabilityHold(db, u, pid, body);
      } else if (resource === "inventory-holds-commit") {
        record = await commitAvailabilityHold(
          db,
          u,
          pid,
          z.string().uuid().parse(body.holdId),
        );
      } else if (resource === "inventory-holds-release") {
        record = await releaseAvailabilityHold(
          db,
          u,
          pid,
          z.string().uuid().parse(body.holdId),
          body.action === "release" ? "release" : "cancel",
        );
      } else if (resource === "inventory-holds-expire") {
        record = await expireStaleHolds(db, u, pid);
      } else if (resource === "rate-plans") {
        record = await createRatePlan(db, u, pid, body);
      } else if (resource === "rate-rules") {
        record = await createRateRule(db, u, pid, body);
      } else if (resource === "rate-rules-copy") {
        record = await copyRatePlanRules(db, u, pid, body);
      } else if (resource === "rate-restrictions") {
        record = await createRateRestriction(db, u, pid, body);
      } else if (resource === "tax-rules") {
        record = await createTaxRule(db, u, pid, body);
      } else if (resource === "packages") {
        record = await createPackage(db, u, pid, body);
      } else if (resource === "rate-overrides") {
        record = await requestRateOverride(db, u, pid, body);
      } else if (resource === "rate-overrides-review") {
        record = await reviewRateOverride(db, u, access.role, pid, body);
      } else if (resource === "ota-rate-mappings") {
        record = await upsertOtaRateMapping(db, u, pid, body);
      } else if (resource === "quote-preview") {
        record = await calculateLiveQuote(db, pid, body);
      } else if (resource === "quote-revalidate") {
        record = await revalidateQuote(
          db,
          pid,
          body,
          z.string().min(16).parse(body.priorFingerprint),
          z.string().min(1).parse(String(body.priorGrandTotalMinor)),
        );
      } else if (resource === "import-csv") {
        record = await handleRoomCategoriesCsvImport(db, u, pid, body);
      } else if (resource === "apply-template") {
        record = await applyPropertyTemplate(
          db,
          u,
          pid,
          z.string().trim().min(2).max(40).parse(body.templateId),
        );
      } else if (resource === "guests") {
        record = await createGuestProfile(db, u, pid, body);
      } else if (resource === "guests-update") {
        record = await updateGuestProfile(
          db,
          u,
          pid,
          z.string().uuid().parse(body.guestId),
          body,
        );
      } else if (resource === "guest-merge") {
        record = await mergeGuestProfiles(db, u, pid, body);
      } else if (resource === "guest-consents") {
        record = await recordGuestConsent(db, u, pid, body);
      } else if (resource === "guest-notes") {
        record = await addGuestNote(db, u, pid, body);
      } else if (resource === "guest-anonymize") {
        record = await anonymizeGuestProfile(
          db,
          u,
          pid,
          z.string().uuid().parse(body.guestId),
        );
      } else if (resource === "registration-templates") {
        record = await createRegistrationCardTemplate(db, u, pid, body);
      } else if (resource === "registration-cards") {
        record = await captureRegistrationCard(db, u, pid, body);
      } else if (resource === "promo-codes") {
        record = await createPromoCode(db, u, pid, body);
      } else if (resource === "promo-validate") {
        record = await validatePromoCode(db, pid, body);
      } else if (resource === "staff") {
        const d = z
          .object({ email, role: z.enum(["manager", "staff"]) })
          .parse(body);
        await rateLimit(db, `staff-invitation:${u.id}:${pid}`, 10, 900);
        const secret = token();
        await db.query(
          "INSERT INTO staff_invitations(property_id,email,role,token_hash,invited_by,expires_at) VALUES($1,$2,$3,$4,$5,now()+interval '3 days')",
          [pid, d.email, d.role, hash(secret), u.id],
        );
        await enqueueEmail(db, {
          kind: "staff_invitation",
          recipient: d.email,
          link: accountLink("/invite", secret),
        });
      } else if (resource === "support") {
        const d = z
          .object({
            subject: z.string().min(3).max(160),
            message: z.string().min(10).max(4000),
            priority: z.enum(["low", "normal", "high"]),
          })
          .parse(body);
        await db.query(
          "INSERT INTO support_tickets(property_id,user_id,subject,message,priority) VALUES($1,$2,$3,$4,$5)",
          [pid, u.id, d.subject, d.message, d.priority],
        );
      } else if (resource === "reply") {
        const d = z
          .object({
            ticketId: z.string().uuid(),
            message: z.string().min(1).max(4000),
          })
          .parse(body);
        const ticket = await db.query(
          "SELECT id FROM support_tickets WHERE id=$1 AND property_id=$2",
          [d.ticketId, pid],
        );
        if (!ticket.rowCount) throw new HttpError(404, "Ticket not found");
        await db.query(
          "INSERT INTO ticket_messages(ticket_id,user_id,message) VALUES($1,$2,$3)",
          [d.ticketId, u.id, d.message],
        );
      } else throw new HttpError(404, "Unknown resource");
      await audit(db, u.id, `workspace.${resource}.save`, "property", pid);
      return {
        ok: true,
        record,
        message:
          resource === "staff"
            ? "Invitation queued for email delivery."
            : "Changes saved.",
      };
    });
    return Response.json(result);
  } catch (e) {
    return responseError(e);
  }
}
