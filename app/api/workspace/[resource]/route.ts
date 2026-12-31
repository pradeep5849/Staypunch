import {
  containsCardData,
  guardedWorkspaceResource,
} from "../../../../lib/card-boundary";
import { enqueueEmail, accountLink } from "../../../../lib/email/messages";
import { z } from "zod";
import { transaction, audit } from "../../../../lib/db";
import { suggestPropertyLocationDefaults } from "../../../../lib/global/suggestions";
import { addCalendarDays } from "../../../../lib/global/time";
import {
  createAdditionalProperty,
  createBrand,
  createBuilding,
  createFloor,
  createInventoryUnit,
  createPropertyImage,
  createRoomCategory,
  deleteInventoryUnitLink,
  deletePropertyImage,
  linkInventoryUnits,
  PROPERTY_TEMPLATES,
  updatePropertyGlobalProfile,
  updateRoomCategory,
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
  updateRatePlan,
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
  cancelReservation,
  checkInReservation,
  checkOutReservation,
  closeFrontDeskShift,
  confirmHeldReservation,
  createGroupBooking,
  createReservation,
  createWaitlistEntry,
  groupBulkCheckInOrOut,
  markReservationNoShow,
  modifyReservation,
  moveOrUpgradeReservationRoom,
  openFrontDeskShift,
  recordFrontDeskIncident,
  recordLostAndFoundItem,
  reinstateCancelledReservation,
  runNightAuditDayClose,
  suggestRoomsForCheckIn,
  sweepExpiredDepositDeadlines,
  transferReservationAcrossProperties,
  updateUnitHousekeepingStatus,
} from "../../../../lib/s2/reservation-service";
import {
  createPaymentIntent,
  openOrGetReservationFolio,
  postFolioLineItem,
  reconcilePendingPayment,
  requestAndProcessRefund,
  reverseFolioLineItem,
} from "../../../../lib/s2/payments-folio";
import {
  addStaffTaskComment,
  createGuestServiceRequest,
  createHousekeepingTask,
  createLinenMinibarItem,
  createMaintenanceAsset,
  createMaintenanceTicket,
  generateDuePreventiveTickets,
  issueGuestServiceToken,
  recordLinenMinibarMovement,
  sweepSlaEscalations,
  transitionUnitHousekeepingStatus,
  updateGuestServiceRequest,
  updateHousekeepingTask,
  updateMaintenanceTicket,
} from "../../../../lib/s3/operations-service";
import {
  advanceSaasDunning,
  createCorporateAccount,
  createPaymentLink,
  createVendorExpense,
  generateNightAuditJournalBatch,
  getArApAgingSummary,
  issueSaasSubscriptionInvoice,
  issueTaxInvoiceOrNote,
  openPaymentDispute,
  reconcileAgentCommissionPayout,
  recordAgentCommission,
  recordCashBankLedgerEntry,
  recordCityLedgerPayment,
  recordPaymentLinkReminderOrSettlement,
  recordVendorExpensePayment,
  splitFolioToPayer,
  updatePaymentDispute,
} from "../../../../lib/s3/accounting-gst-service";
import {
  exportReportWithLineage,
  getDailyManagerReport,
  getOwnerMultiPropertyRollup,
  saveCustomReportDefinition,
} from "../../../../lib/s3/reports-service";
import {
  createChannelCommercialRule,
  createOrUpdatePropertyChannelRoute,
  getRouteMappingWarnings,
  listConnectivityCatalogue,
  storeProviderCredential,
  upsertChannelRateMapping,
  upsertChannelRoomMapping,
} from "../../../../lib/s4/connectivity-foundation";
import {
  enqueueAriHorizonSync,
  enqueueContentSync,
  executeControlledRouteMigration,
  getChannelSyncHealthSummary,
  ingestInboundChannelEvent,
  pollRouteReservations,
  processChannelSyncOutbox,
  reconcileChannelPayout,
  reconcileRouteWithExtranet,
  replayDeadLetterItem,
} from "../../../../lib/s4/sync-engine";
import {
  computeRevenueIntelligenceSnapshot,
  createDynamicPricingRule,
  createLocalDemandEvent,
  generateRateRecommendations,
  recordCompetitorRateSnapshot,
  reviewRateRecommendation,
  runForecastBacktest,
  upsertRevenueBudget,
} from "../../../../lib/s5/revenue-intelligence";
import {
  askGroundedPropertyAssistant,
  createGuestJourney,
  createGuestMessageTemplate,
  dispatchConsentGatedGuestMessage,
  enrollGuestLoyaltyAccount,
  getGuestGrowthOverview,
  recordGuestReviewSurvey,
  recordLoyaltyPointsMovement,
  resolveGuestReviewIssue,
  submitDigitalCheckinKyc,
  upsertKnowledgeBaseEntry,
  upsertLoyaltyProgram,
} from "../../../../lib/s5/guest-growth-service";
import {
  getDistributionGrowthOverview,
  recordAbandonedBookingCart,
  recordPriceParityCheck,
  triggerAbandonedCartRecovery,
  upsertContractedPartnerRate,
  upsertGroupSalesLead,
  upsertMarketingCampaign,
  upsertMetasearchFeedProfile,
  upsertOtaContentLocalization,
  upsertPropertyWebsitePage,
} from "../../../../lib/s5/distribution-growth-service";
import {
  createPosOrderAndFireKot,
  getPosKitchenOverview,
  postPosOrderToRoomFolio,
  recordPosStockAdjustment,
  reversePosOrderRoomCharge,
  updateKotStatus,
  upsertMealPlanEntitlement,
  upsertPosMenuItem,
  upsertPosOutlet,
  upsertPosTable,
} from "../../../../lib/s6/pos-kitchen-service";
import {
  bookActivitySlot,
  createConciergeItineraryItem,
  getActivitiesBanquetsOverview,
  issueOwnerStatement,
  upsertActivityResource,
  upsertBanquetEvent,
  upsertBanquetEventOrder,
  upsertBanquetVenue,
  upsertOwnerPortalAccount,
} from "../../../../lib/s6/activities-banquets-service";
import {
  createPublicApiClient,
  enrollUserTotpMfa,
  getEnterpriseSecurityApiOverview,
  recordRiskFraudAssessment,
  revokePublicApiClient,
  upsertCustomRbacRole,
  upsertEnterpriseSsoProvider,
  upsertFranchiseBrandStandard,
  upsertIotSmartLockBoundary,
  upsertMarketplacePartnerApp,
  upsertOutboundWebhookEndpoint,
  upsertRegionalFiscalizationConnector,
  verifyUserTotpMfa,
} from "../../../../lib/s6/enterprise-security-api-service";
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
      await propertyAccess(db, u, pid, "property.read", resource);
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
      if (resource === "inventory-grid") {
        const startDate =
          url.searchParams.get("startDate") ??
          new Date().toISOString().slice(0, 10);
        const days = Math.min(
          31,
          Math.max(1, Number(url.searchParams.get("days") ?? 14) || 14),
        );
        const endDate = addCalendarDays(startDate, days);
        const roomTypes = (
          await db.query(
            "SELECT id, name FROM room_types WHERE property_id=$1 ORDER BY name",
            [pid],
          )
        ).rows;
        const rows = [];
        for (const rt of roomTypes) {
          const snap = await queryAvailabilitySnapshot(
            db,
            pid,
            String(rt.id),
            startDate,
            endDate,
          );
          rows.push({
            roomTypeId: String(rt.id),
            roomTypeName: String(rt.name),
            days: snap.days,
          });
        }
        return { startDate, days, rows };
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
      if (resource === "reservations") {
        const reservations = (
          await db.query(
            `SELECT r.*,g.full_name AS guest_name,g.email AS guest_email,
                    to_char(r.check_in_date,'YYYY-MM-DD') AS check_in_iso,
                    to_char(r.check_out_date,'YYYY-MM-DD') AS check_out_iso
             FROM reservations r
             JOIN guests g ON g.id=r.primary_guest_id
             WHERE r.property_id=$1
             ORDER BY r.check_in_date DESC, r.created_at DESC
             LIMIT 200`,
            [pid],
          )
        ).rows;
        const rooms = (
          await db.query(
            `SELECT rr.*,rt.name AS room_type_name,u.unit_code
             FROM reservation_rooms rr
             JOIN room_types rt ON rt.id=rr.room_type_id
             LEFT JOIN inventory_units u ON u.id=rr.assigned_unit_id
             WHERE rr.property_id=$1
             ORDER BY rr.created_at DESC LIMIT 400`,
            [pid],
          )
        ).rows;
        return { reservations, rooms };
      }
      if (resource === "room-suggestions") {
        const roomTypeId = z
          .string()
          .uuid()
          .parse(url.searchParams.get("roomTypeId"));
        const checkInDate = z
          .string()
          .parse(url.searchParams.get("checkInDate"));
        const checkOutDate = z
          .string()
          .parse(url.searchParams.get("checkOutDate"));
        const preferAccessible =
          url.searchParams.get("preferAccessible") === "true";
        return {
          suggestions: await suggestRoomsForCheckIn(
            db,
            pid,
            roomTypeId,
            checkInDate,
            checkOutDate,
            preferAccessible,
          ),
        };
      }
      if (resource === "group-bookings") {
        const groups = (
          await db.query(
            "SELECT * FROM group_bookings WHERE property_id=$1 ORDER BY arrival_date DESC LIMIT 100",
            [pid],
          )
        ).rows;
        return { groups };
      }
      if (resource === "front-desk") {
        const shifts = (
          await db.query(
            "SELECT * FROM front_desk_shifts WHERE property_id=$1 ORDER BY opened_at DESC LIMIT 50",
            [pid],
          )
        ).rows;
        const incidents = (
          await db.query(
            "SELECT * FROM front_desk_incidents WHERE property_id=$1 ORDER BY created_at DESC LIMIT 50",
            [pid],
          )
        ).rows;
        const lostFound = (
          await db.query(
            "SELECT * FROM lost_and_found_items WHERE property_id=$1 ORDER BY found_at DESC LIMIT 50",
            [pid],
          )
        ).rows;
        const nightAudits = (
          await db.query(
            "SELECT * FROM night_audit_runs WHERE property_id=$1 ORDER BY closed_business_date DESC LIMIT 30",
            [pid],
          )
        ).rows;
        const waitlist = (
          await db.query(
            "SELECT * FROM waitlist_entries WHERE property_id=$1 ORDER BY priority ASC, created_at ASC LIMIT 50",
            [pid],
          )
        ).rows;
        return { shifts, incidents, lostFound, nightAudits, waitlist };
      }
      if (resource === "folios") {
        const folios = (
          await db.query(
            "SELECT * FROM folios WHERE property_id=$1 ORDER BY created_at DESC LIMIT 100",
            [pid],
          )
        ).rows;
        const intents = (
          await db.query(
            "SELECT * FROM payment_intents WHERE property_id=$1 ORDER BY created_at DESC LIMIT 100",
            [pid],
          )
        ).rows;
        const refunds = (
          await db.query(
            "SELECT * FROM refunds WHERE property_id=$1 ORDER BY created_at DESC LIMIT 100",
            [pid],
          )
        ).rows;
        const outbox = (
          await db.query(
            "SELECT * FROM booking_outbox_events WHERE property_id=$1 ORDER BY id DESC LIMIT 100",
            [pid],
          )
        ).rows;
        return { folios, intents, refunds, outbox };
      }
      if (resource === "folio-detail") {
        const folioId = z
          .string()
          .uuid()
          .parse(url.searchParams.get("folioId"));
        const folio = (
          await db.query(
            "SELECT * FROM folios WHERE id=$1 AND property_id=$2",
            [folioId, pid],
          )
        ).rows[0];
        if (!folio) throw new HttpError(404, "Folio not found");
        const items = (
          await db.query(
            "SELECT * FROM folio_line_items WHERE folio_id=$1 AND property_id=$2 ORDER BY id ASC",
            [folioId, pid],
          )
        ).rows;
        return { folio, items };
      }
      if (resource === "housekeeping") {
        const tasks = (
          await db.query(
            "SELECT * FROM housekeeping_tasks WHERE property_id=$1 ORDER BY business_date DESC, created_at DESC LIMIT 200",
            [pid],
          )
        ).rows;
        const history = (
          await db.query(
            "SELECT * FROM housekeeping_state_history WHERE property_id=$1 ORDER BY id DESC LIMIT 100",
            [pid],
          )
        ).rows;
        const items = (
          await db.query(
            "SELECT * FROM linen_minibar_items WHERE property_id=$1 ORDER BY item_kind, sku",
            [pid],
          )
        ).rows;
        const movements = (
          await db.query(
            "SELECT * FROM linen_minibar_movements WHERE property_id=$1 ORDER BY id DESC LIMIT 100",
            [pid],
          )
        ).rows;
        return { tasks, history, items, movements };
      }
      if (resource === "maintenance") {
        const assets = (
          await db.query(
            "SELECT * FROM maintenance_assets WHERE property_id=$1 ORDER BY asset_code",
            [pid],
          )
        ).rows;
        const tickets = (
          await db.query(
            "SELECT * FROM maintenance_tickets WHERE property_id=$1 ORDER BY created_at DESC LIMIT 200",
            [pid],
          )
        ).rows;
        return { assets, tickets };
      }
      if (resource === "guest-requests") {
        const requests = (
          await db.query(
            "SELECT * FROM guest_service_requests WHERE property_id=$1 ORDER BY created_at DESC LIMIT 200",
            [pid],
          )
        ).rows;
        const tokens = (
          await db.query(
            "SELECT id,property_id,reservation_id,unit_id,status,expires_at,last_used_at,created_at FROM guest_service_tokens WHERE property_id=$1 ORDER BY created_at DESC LIMIT 100",
            [pid],
          )
        ).rows;
        const comments = (
          await db.query(
            "SELECT * FROM staff_task_comments WHERE property_id=$1 ORDER BY id DESC LIMIT 100",
            [pid],
          )
        ).rows;
        return { requests, tokens, comments };
      }
      if (resource === "accounting") {
        const corporateAccounts = (
          await db.query(
            "SELECT * FROM corporate_accounts WHERE property_id=$1 ORDER BY account_code",
            [pid],
          )
        ).rows;
        const cityLedger = (
          await db.query(
            "SELECT * FROM city_ledger_entries WHERE property_id=$1 ORDER BY due_date ASC LIMIT 100",
            [pid],
          )
        ).rows;
        const taxInvoices = (
          await db.query(
            "SELECT * FROM tax_invoices WHERE property_id=$1 ORDER BY created_at DESC LIMIT 100",
            [pid],
          )
        ).rows;
        const paymentLinks = (
          await db.query(
            "SELECT * FROM payment_links WHERE property_id=$1 ORDER BY created_at DESC LIMIT 100",
            [pid],
          )
        ).rows;
        const disputes = (
          await db.query(
            "SELECT * FROM payment_disputes WHERE property_id=$1 ORDER BY created_at DESC LIMIT 100",
            [pid],
          )
        ).rows;
        const cashBank = (
          await db.query(
            "SELECT * FROM cash_bank_ledger_entries WHERE property_id=$1 ORDER BY id DESC LIMIT 100",
            [pid],
          )
        ).rows;
        const vendorExpenses = (
          await db.query(
            "SELECT * FROM vendor_expenses WHERE property_id=$1 ORDER BY due_date ASC LIMIT 100",
            [pid],
          )
        ).rows;
        const commissions = (
          await db.query(
            "SELECT * FROM agent_commissions WHERE property_id=$1 ORDER BY created_at DESC LIMIT 100",
            [pid],
          )
        ).rows;
        const journals = (
          await db.query(
            "SELECT * FROM accounting_journal_batches WHERE property_id=$1 ORDER BY business_date DESC, created_at DESC LIMIT 60",
            [pid],
          )
        ).rows;
        const saasInvoices = (
          await db.query(
            "SELECT * FROM saas_subscription_invoices WHERE property_id=$1 ORDER BY created_at DESC LIMIT 60",
            [pid],
          )
        ).rows;
        const aging = await getArApAgingSummary(db, pid);
        return {
          corporateAccounts,
          cityLedger,
          taxInvoices,
          paymentLinks,
          disputes,
          cashBank,
          vendorExpenses,
          commissions,
          journals,
          saasInvoices,
          aging,
        };
      }
      if (resource === "tax-invoice-detail") {
        const invoiceId = z
          .string()
          .uuid()
          .parse(url.searchParams.get("invoiceId"));
        const invoice = (
          await db.query(
            `SELECT *, to_char(issue_date,'YYYY-MM-DD') AS issue_date_iso
             FROM tax_invoices WHERE id=$1 AND property_id=$2`,
            [invoiceId, pid],
          )
        ).rows[0];
        if (!invoice) throw new HttpError(404, "Tax invoice not found");
        const lines = (
          await db.query(
            "SELECT * FROM tax_invoice_lines WHERE tax_invoice_id=$1 AND property_id=$2 ORDER BY id ASC",
            [invoiceId, pid],
          )
        ).rows;
        const prop = (
          await db.query(
            "SELECT name,address,email,phone,tax_jurisdiction,currency_code,locale FROM properties WHERE id=$1",
            [pid],
          )
        ).rows[0];
        return { invoice, lines, property: prop };
      }
      if (resource === "reports-overview") {
        const startDate =
          url.searchParams.get("startDate") ??
          new Date().toISOString().slice(0, 10);
        const endDate = url.searchParams.get("endDate") ?? startDate;
        const managerReport = await getDailyManagerReport(
          db,
          pid,
          startDate,
          endDate,
        );
        const definitions = (
          await db.query(
            "SELECT * FROM report_definitions WHERE property_id=$1 ORDER BY created_at DESC LIMIT 60",
            [pid],
          )
        ).rows;
        const exportRuns = (
          await db.query(
            "SELECT * FROM report_export_runs WHERE property_id=$1 ORDER BY id DESC LIMIT 60",
            [pid],
          )
        ).rows;
        return { managerReport, definitions, exportRuns };
      }
      if (resource === "owner-rollup") {
        const startDate =
          url.searchParams.get("startDate") ??
          new Date().toISOString().slice(0, 10);
        const endDate = url.searchParams.get("endDate") ?? startDate;
        return getOwnerMultiPropertyRollup(db, u, startDate, endDate);
      }
      if (resource === "channels-overview") {
        const catalogue = await listConnectivityCatalogue(db);
        const routes = (
          await db.query(
            `SELECT r.*, c.name AS channel_name, p.name AS provider_name, p.provider_kind
             FROM property_channel_routes r
             JOIN ota_channels c ON c.id=r.channel_id
             JOIN connectivity_providers p ON p.id=r.connectivity_provider_id
             WHERE r.property_id=$1
             ORDER BY c.name, r.created_at DESC`,
            [pid],
          )
        ).rows;
        const credentials = (
          await db.query(
            `SELECT id, route_id, connectivity_provider_id, storage_mode,
                    credential_label, vault_reference, key_version,
                    secret_fingerprint, status, rotated_at, expires_at, created_at
             FROM provider_credentials
             WHERE property_id=$1
             ORDER BY created_at DESC LIMIT 100`,
            [pid],
          )
        ).rows;
        const roomMappings = (
          await db.query(
            `SELECT m.*, rt.name AS room_type_name
             FROM channel_room_mappings m
             JOIN room_types rt ON rt.id=m.room_type_id
             WHERE m.property_id=$1
             ORDER BY m.channel_id, rt.name`,
            [pid],
          )
        ).rows;
        const rateMappings = (
          await db.query(
            `SELECT m.*, rp.code AS rate_plan_code, rp.name AS rate_plan_name
             FROM channel_rate_mappings m
             JOIN rate_plans rp ON rp.id=m.rate_plan_id
             WHERE m.property_id=$1
             ORDER BY m.channel_id, rp.code`,
            [pid],
          )
        ).rows;
        const commercialRules = (
          await db.query(
            `SELECT *, to_char(start_date,'YYYY-MM-DD') AS start_iso,
                    to_char(end_date,'YYYY-MM-DD') AS end_iso
             FROM channel_commercial_rules
             WHERE property_id=$1
             ORDER BY priority ASC, created_at DESC LIMIT 100`,
            [pid],
          )
        ).rows;
        const routeId = url.searchParams.get("routeId");
        const warnings = routeId
          ? await getRouteMappingWarnings(db, pid, routeId)
          : null;
        return {
          ...catalogue,
          routes,
          credentials,
          roomMappings,
          rateMappings,
          commercialRules,
          warnings,
        };
      }
      if (resource === "channel-sync-health") {
        const health = await getChannelSyncHealthSummary(db, pid);
        const outbox = (
          await db.query(
            "SELECT id, route_id, channel_id, connectivity_provider_id, operation_type, status, attempt_count, max_attempts, last_http_status, last_latency_ms, last_error_code, provider_message_id, created_at FROM channel_sync_outbox WHERE property_id=$1 ORDER BY id DESC LIMIT 100",
            [pid],
          )
        ).rows;
        const migrations = (
          await db.query(
            "SELECT * FROM channel_route_migrations WHERE property_id=$1 ORDER BY created_at DESC LIMIT 50",
            [pid],
          )
        ).rows;
        const reconciliations = (
          await db.query(
            "SELECT * FROM channel_reconciliation_runs WHERE property_id=$1 ORDER BY id DESC LIMIT 50",
            [pid],
          )
        ).rows;
        const payouts = (
          await db.query(
            "SELECT *, gross_booking_minor::text, commission_minor::text, net_payout_minor::text, actual_payout_minor::text, variance_minor::text FROM channel_commission_payouts WHERE property_id=$1 ORDER BY business_date DESC, created_at DESC LIMIT 100",
            [pid],
          )
        ).rows;
        return { health, outbox, migrations, reconciliations, payouts };
      }
      if (resource === "revenue-intelligence") {
        const startDate =
          url.searchParams.get("startDate") ??
          new Date().toISOString().slice(0, 10);
        const endDate = url.searchParams.get("endDate") ?? startDate;
        return computeRevenueIntelligenceSnapshot(db, pid, startDate, endDate);
      }
      if (resource === "guest-growth-overview") {
        return getGuestGrowthOverview(db, pid);
      }
      if (resource === "distribution-growth-overview") {
        return getDistributionGrowthOverview(db, pid);
      }
      if (resource === "pos-kitchen-overview") {
        return getPosKitchenOverview(db, pid);
      }
      if (resource === "activities-banquets-overview") {
        return getActivitiesBanquetsOverview(db, pid);
      }
      if (resource === "enterprise-security-overview") {
        return getEnterpriseSecurityApiOverview(db, u.id, pid);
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
    if (guardedWorkspaceResource(resource) && containsCardData(body))
      return Response.json(
        { error: "Card data is not accepted" },
        { status: 400 },
      );
    if (resource === "folio-line-items" && body?.metadata !== undefined)
      return Response.json(
        { error: "Folio metadata is server-managed" },
        { status: 400 },
      );

    if (resource === "brands") {
      const record = await transaction(u.id, (db) => createBrand(db, u, body));
      return Response.json({ ok: true, message: "Brand saved.", record });
    }

    const pid = z.string().uuid().parse(body.propertyId);
    const result = await transaction(u.id, async (db) => {
      const isSelfMfa =
        resource === "mfa-totp-enroll" || resource === "mfa-totp-verify";
      const access = await propertyAccess(
        db,
        u,
        pid,
        [
          "staff",
          "staff-update-role",
          "staff-remove",
          "staff-revoke-invite",
        ].includes(resource)
          ? "staff.write"
          : [
                "support",
                "reply",
                "housekeeping-tasks-update",
                "guest-requests",
                "guest-requests-update",
                "staff-comments",
              ].includes(resource)
            ? "support.write"
            : [
                  "quote-preview",
                  "quote-revalidate",
                  "promo-validate",
                  "reports-export",
                  "mfa-totp-enroll",
                  "mfa-totp-verify",
                ].includes(resource)
              ? "property.read"
              : "property.write",
        isSelfMfa ? undefined : resource,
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
      } else if (resource === "properties-create") {
        record = await createAdditionalProperty(db, u, access.role, pid, body);
      } else if (resource === "rooms") {
        record = await createRoomCategory(db, u, access.role, pid, body);
      } else if (resource === "rooms-update") {
        record = await updateRoomCategory(db, u, access.role, pid, body);
      } else if (resource === "buildings") {
        record = await createBuilding(db, u, pid, body);
      } else if (resource === "floors") {
        record = await createFloor(db, u, pid, body);
      } else if (resource === "images") {
        record = await createPropertyImage(db, u, pid, body);
      } else if (resource === "images-delete") {
        record = await deletePropertyImage(
          db,
          u,
          pid,
          z.string().uuid().parse(body.imageId),
        );
      } else if (resource === "units") {
        record = await createInventoryUnit(db, u, pid, body);
      } else if (resource === "unit-links") {
        record = await linkInventoryUnits(db, u, pid, body);
      } else if (resource === "unit-links-delete") {
        record = await deleteInventoryUnitLink(
          db,
          u,
          pid,
          z.string().uuid().parse(body.linkId),
        );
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
      } else if (resource === "rate-plans-update") {
        record = await updateRatePlan(db, u, pid, body);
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
      } else if (resource === "reservations") {
        record = await createReservation(db, u, pid, body);
      } else if (resource === "reservations-confirm") {
        record = await confirmHeldReservation(
          db,
          u,
          pid,
          z.string().uuid().parse(body.reservationId),
          typeof body.reason === "string" ? body.reason : "Confirmed",
        );
      } else if (resource === "reservations-modify") {
        record = await modifyReservation(db, u, pid, body);
      } else if (resource === "reservations-cancel") {
        record = await cancelReservation(
          db,
          u,
          pid,
          z.string().uuid().parse(body.reservationId),
          typeof body.reason === "string" ? body.reason : "Cancelled",
        );
      } else if (resource === "reservations-no-show") {
        record = await markReservationNoShow(
          db,
          u,
          pid,
          z.string().uuid().parse(body.reservationId),
          typeof body.reason === "string" ? body.reason : "No-show",
        );
      } else if (resource === "reservations-reinstate") {
        record = await reinstateCancelledReservation(
          db,
          u,
          pid,
          z.string().uuid().parse(body.reservationId),
          typeof body.reason === "string" ? body.reason : "Reinstated",
        );
      } else if (resource === "reservations-check-in") {
        record = await checkInReservation(db, u, pid, body);
      } else if (resource === "reservations-room-move") {
        record = await moveOrUpgradeReservationRoom(db, u, pid, body);
      } else if (resource === "reservations-check-out") {
        record = await checkOutReservation(db, u, pid, body);
      } else if (resource === "reservations-sweep-deposits") {
        record = await sweepExpiredDepositDeadlines(db, u, pid);
      } else if (resource === "reservations-crs-transfer") {
        record = await transferReservationAcrossProperties(db, u, pid, body);
      } else if (resource === "unit-housekeeping") {
        record = await updateUnitHousekeepingStatus(
          db,
          u,
          pid,
          z.string().uuid().parse(body.unitId),
          z.enum(["clean", "dirty", "inspected"]).parse(body.status),
        );
      } else if (resource === "group-bookings") {
        record = await createGroupBooking(db, u, pid, body);
      } else if (resource === "group-bookings-bulk") {
        record = await groupBulkCheckInOrOut(
          db,
          u,
          pid,
          z.string().uuid().parse(body.groupBookingId),
          z.enum(["check_in", "check_out"]).parse(body.action),
        );
      } else if (resource === "waitlist") {
        record = await createWaitlistEntry(db, u, pid, body);
      } else if (resource === "front-desk-shift-open") {
        record = await openFrontDeskShift(db, u, pid, body);
      } else if (resource === "front-desk-shift-close") {
        record = await closeFrontDeskShift(db, u, pid, body);
      } else if (resource === "front-desk-incidents") {
        record = await recordFrontDeskIncident(db, u, pid, body);
      } else if (resource === "lost-and-found") {
        record = await recordLostAndFoundItem(db, u, pid, body);
      } else if (resource === "night-audit-close") {
        record = await runNightAuditDayClose(db, u, pid, {
          markOverdueNoShows: Boolean(body.markOverdueNoShows),
        });
      } else if (resource === "folios-open") {
        record = await openOrGetReservationFolio(
          db,
          u,
          pid,
          z.string().uuid().parse(body.reservationId),
        );
      } else if (resource === "folio-line-items") {
        record = await postFolioLineItem(db, u, pid, body);
      } else if (resource === "folio-reverse") {
        record = await reverseFolioLineItem(
          db,
          u,
          pid,
          z.coerce.bigint().parse(body.lineItemId),
          z.string().trim().min(2).max(240).parse(body.reason),
          z.string().trim().min(4).max(140).parse(body.idempotencyKey),
        );
      } else if (resource === "payment-intents") {
        record = await createPaymentIntent(db, u, pid, body);
      } else if (resource === "payment-reconcile") {
        record = await reconcilePendingPayment(db, u, pid, body);
      } else if (resource === "refunds") {
        record = await requestAndProcessRefund(db, u, pid, body);
      } else if (resource === "housekeeping-tasks") {
        record = await createHousekeepingTask(db, u, pid, body);
      } else if (resource === "housekeeping-tasks-update") {
        record = await updateHousekeepingTask(db, u, pid, body);
      } else if (resource === "housekeeping-transition") {
        record = await transitionUnitHousekeepingStatus(db, u, pid, body);
      } else if (resource === "maintenance-assets") {
        record = await createMaintenanceAsset(db, u, pid, body);
      } else if (resource === "maintenance-tickets") {
        record = await createMaintenanceTicket(db, u, pid, body);
      } else if (resource === "maintenance-tickets-update") {
        record = await updateMaintenanceTicket(db, u, pid, body);
      } else if (resource === "maintenance-pm-generate") {
        record = await generateDuePreventiveTickets(db, u, pid);
      } else if (resource === "operations-sla-sweep") {
        record = await sweepSlaEscalations(db, u, pid);
      } else if (resource === "linen-minibar-items") {
        record = await createLinenMinibarItem(db, u, pid, body);
      } else if (resource === "linen-minibar-movements") {
        record = await recordLinenMinibarMovement(db, u, pid, body);
      } else if (resource === "qr-tokens") {
        record = await issueGuestServiceToken(db, u, pid, body);
      } else if (resource === "guest-requests") {
        record = await createGuestServiceRequest(db, u, pid, body);
      } else if (resource === "guest-requests-update") {
        record = await updateGuestServiceRequest(db, u, pid, body);
      } else if (resource === "staff-comments") {
        record = await addStaffTaskComment(db, u, pid, body);
      } else if (resource === "corporate-accounts") {
        record = await createCorporateAccount(db, u, pid, body);
      } else if (resource === "folio-split") {
        record = await splitFolioToPayer(db, u, pid, body);
      } else if (resource === "city-ledger-payment") {
        record = await recordCityLedgerPayment(db, u, pid, body);
      } else if (resource === "tax-invoices") {
        record = await issueTaxInvoiceOrNote(db, u, pid, body);
      } else if (resource === "payment-links") {
        record = await createPaymentLink(db, u, pid, body);
      } else if (resource === "payment-links-action") {
        record = await recordPaymentLinkReminderOrSettlement(
          db,
          u,
          pid,
          z.string().uuid().parse(body.linkId),
          z.enum(["remind", "settle"]).parse(body.action),
          body.settlementReference
            ? String(body.settlementReference)
            : undefined,
        );
      } else if (resource === "payment-disputes") {
        record = await openPaymentDispute(db, u, pid, body);
      } else if (resource === "payment-disputes-update") {
        record = await updatePaymentDispute(db, u, pid, body);
      } else if (resource === "cash-bank-ledger") {
        record = await recordCashBankLedgerEntry(db, u, pid, body);
      } else if (resource === "vendor-expenses") {
        record = await createVendorExpense(db, u, pid, body);
      } else if (resource === "vendor-expenses-pay") {
        record = await recordVendorExpensePayment(db, u, pid, body);
      } else if (resource === "agent-commissions") {
        record = await recordAgentCommission(db, u, pid, body);
      } else if (resource === "agent-commissions-reconcile") {
        record = await reconcileAgentCommissionPayout(db, u, pid, body);
      } else if (resource === "accounting-journals") {
        record = await generateNightAuditJournalBatch(
          db,
          u,
          pid,
          z.string().trim().min(10).max(10).parse(body.businessDate),
          z.string().trim().min(4).max(140).parse(body.idempotencyKey),
          body.nightAuditRunId ? Number(body.nightAuditRunId) : null,
        );
      } else if (resource === "saas-invoices") {
        record = await issueSaasSubscriptionInvoice(db, u, pid, body);
      } else if (resource === "saas-dunning") {
        record = await advanceSaasDunning(db, u, pid, body);
      } else if (resource === "report-definitions") {
        record = await saveCustomReportDefinition(db, u, pid, body);
      } else if (resource === "reports-export") {
        record = await exportReportWithLineage(db, u, access.role, pid, body);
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
      } else if (resource === "staff-update-role") {
        const d = z
          .object({
            targetUserId: z.string().uuid(),
            role: z.enum(["owner", "manager", "staff"]),
            customRoleId: z.string().uuid().nullable().optional(),
          })
          .parse(body);
        const existing = (
          await db.query(
            "SELECT user_id, role FROM memberships WHERE property_id=$1 AND user_id=$2",
            [pid, d.targetUserId],
          )
        ).rows[0];
        if (!existing) throw new HttpError(404, "Team member not found");
        if (existing.role === "owner" && d.role !== "owner") {
          const owners = Number(
            (
              await db.query(
                "SELECT count(*)::int AS c FROM memberships WHERE property_id=$1 AND role='owner'",
                [pid],
              )
            ).rows[0].c,
          );
          if (owners <= 1) {
            throw new HttpError(
              400,
              "Cannot demote the last remaining property owner",
            );
          }
        }
        const hasCustomCol = Boolean(
          (
            await db.query(
              "SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='memberships' AND column_name='custom_role_id'",
            )
          ).rowCount,
        );
        if (hasCustomCol && d.customRoleId) {
          const validCustom = (
            await db.query(
              "SELECT id FROM custom_rbac_roles WHERE id=$1 AND property_id=$2 AND is_active=true",
              [d.customRoleId, pid],
            )
          ).rows[0];
          if (!validCustom) {
            throw new HttpError(
              404,
              "Active custom RBAC role not found for this property",
            );
          }
        }
        record = (
          hasCustomCol && d.customRoleId !== undefined
            ? await db.query(
                "UPDATE memberships SET role=$3, custom_role_id=$4 WHERE property_id=$1 AND user_id=$2 RETURNING *",
                [pid, d.targetUserId, d.role, d.customRoleId],
              )
            : await db.query(
                "UPDATE memberships SET role=$3 WHERE property_id=$1 AND user_id=$2 RETURNING *",
                [pid, d.targetUserId, d.role],
              )
        ).rows[0];
      } else if (resource === "staff-remove") {
        const d = z.object({ targetUserId: z.string().uuid() }).parse(body);
        const existing = (
          await db.query(
            "SELECT user_id, role FROM memberships WHERE property_id=$1 AND user_id=$2",
            [pid, d.targetUserId],
          )
        ).rows[0];
        if (!existing) throw new HttpError(404, "Team member not found");
        if (existing.role === "owner") {
          const owners = Number(
            (
              await db.query(
                "SELECT count(*)::int AS c FROM memberships WHERE property_id=$1 AND role='owner'",
                [pid],
              )
            ).rows[0].c,
          );
          if (owners <= 1) {
            throw new HttpError(
              400,
              "Cannot remove the last remaining property owner",
            );
          }
        }
        record = (
          await db.query(
            "DELETE FROM memberships WHERE property_id=$1 AND user_id=$2 RETURNING user_id, role",
            [pid, d.targetUserId],
          )
        ).rows[0];
      } else if (resource === "staff-revoke-invite") {
        const d = z.object({ invitationId: z.string().uuid() }).parse(body);
        record = (
          await db.query(
            "DELETE FROM staff_invitations WHERE id=$1 AND property_id=$2 AND accepted_at IS NULL RETURNING id, email",
            [d.invitationId, pid],
          )
        ).rows[0];
        if (!record) {
          throw new HttpError(404, "Pending invitation not found");
        }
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
      } else if (resource === "channel-routes") {
        record = await createOrUpdatePropertyChannelRoute(db, u, {
          ...body,
          propertyId: pid,
        });
      } else if (resource === "provider-credentials") {
        record = await storeProviderCredential(db, u, {
          ...body,
          propertyId: pid,
        });
      } else if (resource === "channel-room-mappings") {
        record = await upsertChannelRoomMapping(db, u, {
          ...body,
          propertyId: pid,
        });
      } else if (resource === "channel-rate-mappings") {
        record = await upsertChannelRateMapping(db, u, {
          ...body,
          propertyId: pid,
        });
      } else if (resource === "channel-commercial-rules") {
        record = await createChannelCommercialRule(db, u, {
          ...body,
          propertyId: pid,
        });
      } else if (resource === "channel-ari-sync") {
        record = await enqueueAriHorizonSync(db, u, {
          ...body,
          propertyId: pid,
        });
      } else if (resource === "channel-content-sync") {
        record = await enqueueContentSync(db, u, {
          ...body,
          propertyId: pid,
        });
      } else if (resource === "channel-outbox-process") {
        record = await processChannelSyncOutbox(db, u, {
          ...body,
          propertyId: pid,
        });
      } else if (resource === "channel-dlq-replay") {
        const outboxId = z.coerce
          .number()
          .int()
          .positive()
          .parse(body.outboxId);
        record = await replayDeadLetterItem(db, u, pid, outboxId);
      } else if (resource === "channel-inbound-event") {
        record = await ingestInboundChannelEvent(db, u, {
          ...body,
          propertyId: pid,
        });
      } else if (resource === "channel-poll") {
        const routeId = z.string().uuid().parse(body.routeId);
        record = await pollRouteReservations(db, u, pid, routeId);
      } else if (resource === "channel-route-migrate") {
        record = await executeControlledRouteMigration(db, u, {
          ...body,
          propertyId: pid,
        });
      } else if (resource === "channel-reconcile") {
        record = await reconcileRouteWithExtranet(db, u, {
          ...body,
          propertyId: pid,
        });
      } else if (resource === "channel-payout-reconcile") {
        record = await reconcileChannelPayout(db, u, {
          ...body,
          propertyId: pid,
        });
      } else if (resource === "revenue-budgets") {
        record = await upsertRevenueBudget(db, u, { ...body, propertyId: pid });
      } else if (resource === "demand-events") {
        record = await createLocalDemandEvent(db, u, {
          ...body,
          propertyId: pid,
        });
      } else if (resource === "competitor-rates") {
        record = await recordCompetitorRateSnapshot(db, u, {
          ...body,
          propertyId: pid,
        });
      } else if (resource === "dynamic-pricing-rules") {
        record = await createDynamicPricingRule(db, u, {
          ...body,
          propertyId: pid,
        });
      } else if (resource === "rate-recommendations-generate") {
        record = await generateRateRecommendations(db, u, {
          ...body,
          propertyId: pid,
        });
      } else if (resource === "rate-recommendations-review") {
        record = await reviewRateRecommendation(db, u, {
          ...body,
          propertyId: pid,
        });
      } else if (resource === "forecast-backtest") {
        record = await runForecastBacktest(db, u, {
          ...body,
          propertyId: pid,
        });
      } else if (resource === "message-templates") {
        record = await createGuestMessageTemplate(db, u, {
          ...body,
          propertyId: pid,
        });
      } else if (resource === "guest-journeys") {
        record = await createGuestJourney(db, u, { ...body, propertyId: pid });
      } else if (resource === "guest-messages-dispatch") {
        record = await dispatchConsentGatedGuestMessage(db, u, {
          ...body,
          propertyId: pid,
        });
      } else if (resource === "guest-reviews") {
        record = await recordGuestReviewSurvey(db, u, {
          ...body,
          propertyId: pid,
        });
      } else if (resource === "guest-reviews-resolve") {
        record = await resolveGuestReviewIssue(db, u, {
          ...body,
          propertyId: pid,
        });
      } else if (resource === "loyalty-program") {
        record = await upsertLoyaltyProgram(db, u, {
          ...body,
          propertyId: pid,
        });
      } else if (resource === "loyalty-enroll") {
        record = await enrollGuestLoyaltyAccount(db, u, {
          ...body,
          propertyId: pid,
        });
      } else if (resource === "loyalty-points") {
        record = await recordLoyaltyPointsMovement(db, u, {
          ...body,
          propertyId: pid,
        });
      } else if (resource === "knowledge-base") {
        record = await upsertKnowledgeBaseEntry(db, u, {
          ...body,
          propertyId: pid,
        });
      } else if (resource === "ai-concierge-ask") {
        record = await askGroundedPropertyAssistant(db, u, {
          ...body,
          propertyId: pid,
        });
      } else if (resource === "digital-checkin") {
        record = await submitDigitalCheckinKyc(db, u, {
          ...body,
          propertyId: pid,
        });
      } else if (resource === "contracted-partner-rates") {
        record = await upsertContractedPartnerRate(db, u, {
          ...body,
          propertyId: pid,
        });
      } else if (resource === "metasearch-feed-profiles") {
        record = await upsertMetasearchFeedProfile(db, u, {
          ...body,
          propertyId: pid,
        });
      } else if (resource === "price-parity-checks") {
        record = await recordPriceParityCheck(db, u, {
          ...body,
          propertyId: pid,
        });
      } else if (resource === "marketing-campaigns") {
        record = await upsertMarketingCampaign(db, u, {
          ...body,
          propertyId: pid,
        });
      } else if (resource === "abandoned-carts") {
        record = await recordAbandonedBookingCart(db, u, {
          ...body,
          propertyId: pid,
        });
      } else if (resource === "abandoned-carts-recover") {
        record = await triggerAbandonedCartRecovery(db, u, {
          ...body,
          propertyId: pid,
        });
      } else if (resource === "website-pages") {
        record = await upsertPropertyWebsitePage(db, u, {
          ...body,
          propertyId: pid,
        });
      } else if (resource === "ota-content-localizations") {
        record = await upsertOtaContentLocalization(db, u, {
          ...body,
          propertyId: pid,
        });
      } else if (resource === "group-sales-leads") {
        record = await upsertGroupSalesLead(db, u, {
          ...body,
          propertyId: pid,
        });
      } else if (resource === "pos-outlets") {
        record = await upsertPosOutlet(db, u, { ...body, propertyId: pid });
      } else if (resource === "pos-tables") {
        record = await upsertPosTable(db, u, { ...body, propertyId: pid });
      } else if (resource === "pos-menu-items") {
        record = await upsertPosMenuItem(db, u, { ...body, propertyId: pid });
      } else if (resource === "meal-plan-entitlements") {
        record = await upsertMealPlanEntitlement(db, u, {
          ...body,
          propertyId: pid,
        });
      } else if (resource === "pos-orders") {
        record = await createPosOrderAndFireKot(db, u, {
          ...body,
          propertyId: pid,
        });
      } else if (resource === "pos-kot-status") {
        record = await updateKotStatus(db, u, { ...body, propertyId: pid });
      } else if (resource === "pos-folio-post") {
        record = await postPosOrderToRoomFolio(db, u, {
          ...body,
          propertyId: pid,
        });
      } else if (resource === "pos-folio-reverse") {
        record = await reversePosOrderRoomCharge(db, u, {
          ...body,
          propertyId: pid,
        });
      } else if (resource === "pos-stock-adjust") {
        record = await recordPosStockAdjustment(db, u, {
          ...body,
          propertyId: pid,
        });
      } else if (resource === "activity-resources") {
        record = await upsertActivityResource(db, u, {
          ...body,
          propertyId: pid,
        });
      } else if (resource === "activity-bookings") {
        record = await bookActivitySlot(db, u, { ...body, propertyId: pid });
      } else if (resource === "banquet-venues") {
        record = await upsertBanquetVenue(db, u, { ...body, propertyId: pid });
      } else if (resource === "banquet-events") {
        record = await upsertBanquetEvent(db, u, { ...body, propertyId: pid });
      } else if (resource === "banquet-event-orders") {
        record = await upsertBanquetEventOrder(db, u, {
          ...body,
          propertyId: pid,
        });
      } else if (resource === "concierge-itinerary") {
        record = await createConciergeItineraryItem(db, u, {
          ...body,
          propertyId: pid,
        });
      } else if (resource === "owner-portal-accounts") {
        record = await upsertOwnerPortalAccount(db, u, {
          ...body,
          propertyId: pid,
        });
      } else if (resource === "owner-statements") {
        record = await issueOwnerStatement(db, u, { ...body, propertyId: pid });
      } else if (resource === "mfa-totp-enroll") {
        record = await enrollUserTotpMfa(db, u, pid);
      } else if (resource === "mfa-totp-verify") {
        record = await verifyUserTotpMfa(db, u, { ...body, propertyId: pid });
      } else if (resource === "enterprise-sso") {
        record = await upsertEnterpriseSsoProvider(db, u, {
          ...body,
          propertyId: pid,
        });
      } else if (resource === "custom-rbac-roles") {
        record = await upsertCustomRbacRole(db, u, {
          ...body,
          propertyId: pid,
        });
      } else if (resource === "public-api-clients") {
        record = await createPublicApiClient(db, u, {
          ...body,
          propertyId: pid,
        });
      } else if (resource === "public-api-clients-revoke") {
        record = await revokePublicApiClient(db, u, {
          ...body,
          propertyId: pid,
        });
      } else if (resource === "outbound-webhooks") {
        record = await upsertOutboundWebhookEndpoint(db, u, {
          ...body,
          propertyId: pid,
        });
      } else if (resource === "franchise-standards") {
        record = await upsertFranchiseBrandStandard(db, u, {
          ...body,
          propertyId: pid,
        });
      } else if (resource === "fiscalization-connectors") {
        record = await upsertRegionalFiscalizationConnector(db, u, {
          ...body,
          propertyId: pid,
        });
      } else if (resource === "iot-boundaries") {
        record = await upsertIotSmartLockBoundary(db, u, {
          ...body,
          propertyId: pid,
        });
      } else if (resource === "risk-assessments") {
        record = await recordRiskFraudAssessment(db, u, {
          ...body,
          propertyId: pid,
        });
      } else if (resource === "marketplace-apps") {
        record = await upsertMarketplacePartnerApp(db, u, {
          ...body,
          propertyId: pid,
        });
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
