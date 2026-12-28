import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { Pool, type PoolClient } from "pg";
import {
  createInventoryUnit,
  createRoomCategory,
} from "../../lib/s1b/property-model";
import { setCalendarCapacity } from "../../lib/s1b/inventory-ledger";
import { createRatePlan } from "../../lib/s1b/rate-service";
import { createGuestProfile } from "../../lib/s2/guest-crm";
import {
  confirmHeldReservation,
  createReservation,
} from "../../lib/s2/reservation-service";
import {
  openOrGetReservationFolio,
  postFolioLineItem,
} from "../../lib/s2/payments-folio";
import {
  createHousekeepingTask,
  createMaintenanceTicket,
  updateHousekeepingTask,
  updateMaintenanceTicket,
} from "../../lib/s3/operations-service";
import { recordAgentCommission } from "../../lib/s3/accounting-gst-service";
import {
  exportReportWithLineage,
  getDailyManagerReport,
  getOwnerMultiPropertyRollup,
  saveCustomReportDefinition,
} from "../../lib/s3/reports-service";
import type { Actor } from "../../lib/security";

const dbUrl = process.env.TEST_DATABASE_URL;

async function withActor<T>(
  pool: Pool,
  actorId: string | null,
  fn: (db: PoolClient) => Promise<T>,
): Promise<T> {
  const db = await pool.connect();
  try {
    await db.query("BEGIN");
    if (actorId) {
      await db.query("SELECT set_config('app.user_id',$1,true)", [actorId]);
    }
    const res = await fn(db);
    await db.query("COMMIT");
    return res;
  } catch (err) {
    await db.query("ROLLBACK");
    throw err;
  } finally {
    db.release();
  }
}

async function seedActor(pool: Pool, label: string): Promise<Actor> {
  const id = randomUUID();
  const user: Actor = {
    id,
    email: `s3-rep-${label}-${id.slice(0, 8)}@example.test`,
    name: `Report User ${label}`,
    platform_role: "customer",
    status: "active",
    email_verified_at: new Date(),
  };
  await withActor(pool, null, (db) =>
    db.query(
      "INSERT INTO users(id,email,name,password_hash) VALUES($1,$2,$3,$4)",
      [user.id, user.email, user.name, `hash-${randomUUID()}`],
    ),
  );
  return user;
}

test(
  "Stage S3-3: reconciled KPIs, multi-currency owner rollups (INR+JPY), permission-filtered CSV/XLSX lineage exports, append-only immutability, and tenant RLS",
  { skip: !dbUrl },
  async () => {
    const pool = new Pool({ connectionString: dbUrl });
    try {
      const owner = await seedActor(pool, "owner");
      const staff = await seedActor(pool, "staff");
      const outsider = await seedActor(pool, "outsider");
      const orgId = randomUUID();
      const propIN = randomUUID();
      const propJP = randomUUID();

      await withActor(pool, owner.id, async (db) => {
        await db.query(
          "INSERT INTO organizations(id,name,owner_id) VALUES($1,$2,$3)",
          [orgId, "Global Hospitality Group", owner.id],
        );
        await db.query(
          `INSERT INTO properties(
             id,organization_id,name,type,status,timezone,currency_code,currency_minor_units,
             locale,country_code,current_business_date
           ) VALUES
           ($1,$2,'Coorg Coffee Resort','resort','active','Asia/Kolkata','INR',2,'en-IN','IN','2027-06-01'),
           ($3,$2,'Osaka Boutique Hotel','hotel','active','Asia/Tokyo','JPY',0,'ja-JP','JP','2027-06-01')`,
          [propIN, orgId, propJP],
        );
        await db.query(
          `INSERT INTO memberships(property_id,user_id,role) VALUES
           ($1,$3,'owner'),($2,$3,'owner')`,
          [propIN, propJP, owner.id],
        );
        const rawInvite =
          randomUUID().replace(/-/g, "") + randomUUID().replace(/-/g, "");
        const tokenHash = createHash("sha256").update(rawInvite).digest("hex");
        await db.query(
          `INSERT INTO staff_invitations(property_id,email,role,token_hash,invited_by,expires_at)
           VALUES($1,$2,'staff',$3,$4,now()+interval '1 day')`,
          [propIN, staff.email, tokenHash, owner.id],
        );
        await db.query("SELECT set_config('app.user_id',$1,true)", [staff.id]);
        await db.query(
          "SELECT * FROM stay_private.accept_staff_invitation($1,$2)",
          [tokenHash, staff.id],
        );
      });

      // Seed real bookings, folio postings (room + F&B + activity + tax), commission, housekeeping & maintenance on propIN,
      // and real booking on propJP (0-decimal JPY) to verify multi-currency owner rollups!
      await withActor(pool, owner.id, async (db) => {
        // Property IN: 2 rooms x 2 days (2027-06-01..2027-06-02) = 4 available room-nights; 2 sold = 50% occupancy.
        const rtIN = await createRoomCategory(db, owner, "owner", propIN, {
          name: "Estate Cottage",
          categoryKind: "cottage",
          inventoryMode: "physical",
          capacity: 2,
          units: 2,
          baseOccupancy: 2,
          maxAdults: 2,
        });
        const unitIN = await createInventoryUnit(db, owner, propIN, {
          roomTypeId: rtIN.id,
          unitCode: "COT-01",
          name: "Cottage 01",
          unitKind: "cottage",
        });
        await setCalendarCapacity(db, owner, propIN, {
          roomTypeId: rtIN.id,
          startDate: "2027-06-01",
          endDate: "2027-06-02",
          totalCapacity: 2,
        });
        const rpIN = await createRatePlan(db, owner, propIN, {
          code: "BAR-IN",
          name: "Best Available INR",
          roomTypeId: rtIN.id,
          pricingMode: "tax_exclusive",
          baseRateMinor: 500000, // INR 5000 / night
          baseOccupancy: 2,
          currencyCode: "INR",
        });
        const guestIN = await createGuestProfile(db, owner, propIN, {
          firstName: "Kavya",
          lastName: "Rao",
          email: `kavya-${randomUUID().slice(0, 6)}@example.test`,
        });
        const resIN = await createReservation(
          db,
          owner,
          propIN,
          {
            primaryGuestId: guestIN.id,
            bookingSource: "direct_web",
            idempotencyKey: `rep-in-${randomUUID()}`,
            confirmImmediately: false,
            rooms: [
              {
                roomTypeId: rtIN.id,
                ratePlanId: rpIN.id,
                checkInDate: "2027-06-01",
                checkOutDate: "2027-06-03",
                adults: 2,
              },
            ],
          },
          new Date("2027-06-01T08:00:00Z"),
        );
        await confirmHeldReservation(db, owner, propIN, resIN.reservation.id);
        const folioIN = await openOrGetReservationFolio(
          db,
          owner,
          propIN,
          resIN.reservation.id,
          new Date("2027-06-01T09:00:00Z"),
        );
        await postFolioLineItem(
          db,
          owner,
          propIN,
          {
            folioId: folioIN.folio.id,
            entryType: "fb_charge",
            direction: "debit",
            description: "Estate Breakfast & Coffee",
            amountMinor: BigInt(120000),
            idempotencyKey: `rep-fb-${randomUUID()}`,
          },
          new Date("2027-06-01T09:30:00Z"),
        );
        await postFolioLineItem(
          db,
          owner,
          propIN,
          {
            folioId: folioIN.folio.id,
            entryType: "activity_charge",
            direction: "debit",
            description: "Nature Jeep Safari",
            amountMinor: BigInt(200000),
            idempotencyKey: `rep-act-${randomUUID()}`,
          },
          new Date("2027-06-01T10:00:00Z"),
        );
        await recordAgentCommission(db, owner, propIN, {
          reservationId: resIN.reservation.id,
          channelOrAgentName: "Direct Partner",
          grossBookingMinor: BigInt(1000000),
          commissionRateBps: 1000, // 10% = 100000 paise
          taxOnCommissionRateBps: 1800,
        });

        // Housekeeping task completed + Maintenance ticket resolved within SLA on 2027-06-01.
        const hk = await createHousekeepingTask(
          db,
          owner,
          propIN,
          {
            unitId: unitIN.id,
            businessDate: "2027-06-01",
            taskType: "checkout_clean",
            checklist: [{ item: "Sanitize", done: true }],
          },
          new Date("2027-06-01T07:00:00Z"),
        );
        await updateHousekeepingTask(
          db,
          owner,
          propIN,
          { taskId: hk.task.id, status: "inspected" },
          new Date("2027-06-01T08:00:00Z"),
        );
        const mt = await createMaintenanceTicket(
          db,
          owner,
          propIN,
          {
            unitId: unitIN.id,
            priority: "normal",
            title: "Replace porch bulb",
          },
          new Date("2027-06-01T09:00:00Z"),
        );
        await updateMaintenanceTicket(
          db,
          owner,
          propIN,
          { ticketId: mt.ticket.id, status: "resolved" },
          new Date("2027-06-01T10:00:00Z"),
        );

        // Property JP: 2 rooms x 2 days = 4 available room-nights; 2 sold @ JPY 15,000/night = JPY 30,000.
        const rtJP = await createRoomCategory(db, owner, "owner", propJP, {
          name: "Tatami Suite",
          categoryKind: "room",
          inventoryMode: "physical",
          capacity: 2,
          units: 2,
          baseOccupancy: 2,
          maxAdults: 2,
        });
        await setCalendarCapacity(db, owner, propJP, {
          roomTypeId: rtJP.id,
          startDate: "2027-06-01",
          endDate: "2027-06-02",
          totalCapacity: 2,
        });
        const rpJP = await createRatePlan(db, owner, propJP, {
          code: "BAR-JP",
          name: "Osaka Best Rate",
          roomTypeId: rtJP.id,
          pricingMode: "tax_exclusive",
          baseRateMinor: 15000,
          baseOccupancy: 2,
          currencyCode: "JPY",
        });
        const guestJP = await createGuestProfile(db, owner, propJP, {
          firstName: "Kenji",
          lastName: "Sato",
          email: `kenji-${randomUUID().slice(0, 6)}@example.test`,
        });
        const resJP = await createReservation(
          db,
          owner,
          propJP,
          {
            primaryGuestId: guestJP.id,
            bookingSource: "direct_web",
            idempotencyKey: `rep-jp-${randomUUID()}`,
            confirmImmediately: false,
            rooms: [
              {
                roomTypeId: rtJP.id,
                ratePlanId: rpJP.id,
                checkInDate: "2027-06-01",
                checkOutDate: "2027-06-03",
                adults: 2,
              },
            ],
          },
          new Date("2027-06-01T08:00:00Z"),
        );
        await confirmHeldReservation(db, owner, propJP, resJP.reservation.id);
      });

      // 1. Verify exact reconciled Manager Daily Report on propIN (L-01..L-06, L-08).
      const managerReport = await withActor(pool, owner.id, (db) =>
        getDailyManagerReport(db, propIN, "2027-06-01", "2027-06-02"),
      );
      assert.equal(managerReport.kpis.availableRoomNights, 4);
      assert.equal(managerReport.kpis.soldRoomNights, 2);
      assert.equal(managerReport.kpis.occupancyPercent, 50);
      assert.equal(managerReport.kpis.roomRevenueMinor, "1000000"); // 2 nights * 500000
      assert.equal(managerReport.kpis.adrMinor, "500000");
      assert.equal(managerReport.kpis.revParMinor, "250000");
      assert.equal(managerReport.revenueSummary.fbRevenueMinor, "120000");
      assert.equal(managerReport.revenueSummary.activityRevenueMinor, "200000");
      assert.equal(managerReport.operations.housekeepingCompletionPct, 100);
      assert.equal(managerReport.operations.maintenanceSlaCompliancePct, 100);
      assert.equal(managerReport.revenueByRoomType.length, 1);
      assert.equal(managerReport.revenueByRatePlan.length, 1);
      assert.equal(managerReport.lineage.formulaVersion, "s3-kpi-v1");

      // 2. Verify multi-currency Owner Multi-Property Rollup keeps INR and JPY strictly separated (L-01, D-010).
      const rollup = await withActor(pool, owner.id, (db) =>
        getOwnerMultiPropertyRollup(db, owner, "2027-06-01", "2027-06-02"),
      );
      assert.equal(rollup.propertyCount, 2);
      assert.equal(rollup.currencyRollups.length, 2);
      assert.equal(
        rollup.currencyRollups.find((c) => c.currencyCode === "INR")
          ?.roomRevenueMinor,
        "1000000",
      );
      assert.equal(
        rollup.currencyRollups.find((c) => c.currencyCode === "JPY")
          ?.roomRevenueMinor,
        "30000",
      );

      // 3. Saved custom report permission filtering + CSV/XLSX lineage exports (L-07, L-08).
      const restrictedDef = await withActor(pool, owner.id, (db) =>
        saveCustomReportDefinition(db, owner, propIN, {
          name: "Executive Financial Pack",
          reportKind: "manager_daily",
          requiredPermission: "property.write",
          recipientEmails: ["owner@example.test"],
        }),
      );
      assert.equal(restrictedDef.schedule_enabled, false);

      // Staff role must be denied exporting a property.write custom report.
      await assert.rejects(
        () =>
          withActor(pool, staff.id, (db) =>
            exportReportWithLineage(db, staff, "staff", propIN, {
              reportDefinitionId: restrictedDef.id,
              reportKind: "manager_daily",
              exportFormat: "csv",
              startDate: "2027-06-01",
              endDate: "2027-06-02",
            }),
          ),
        /cannot export management financial report/i,
      );

      // Owner exports CSV and SpreadsheetML XLSX cleanly with SHA-256 lineage recorded.
      const csvExp = await withActor(pool, owner.id, (db) =>
        exportReportWithLineage(db, owner, "owner", propIN, {
          reportDefinitionId: restrictedDef.id,
          reportKind: "manager_daily",
          exportFormat: "csv",
          startDate: "2027-06-01",
          endDate: "2027-06-02",
        }),
      );
      assert.equal(csvExp.sha256.length, 64);
      assert.equal(csvExp.exportRun.export_sha256, csvExp.sha256);
      assert.ok(csvExp.content.includes("Coorg Coffee Resort"));

      const xmlExp = await withActor(pool, owner.id, (db) =>
        exportReportWithLineage(db, owner, "owner", propIN, {
          reportKind: "owner_rollup",
          exportFormat: "xlsx_xml",
          startDate: "2027-06-01",
          endDate: "2027-06-02",
        }),
      );
      assert.ok(xmlExp.content.includes("<Workbook"));
      assert.ok(xmlExp.content.includes("Osaka Boutique Hotel"));

      // 4. Append-only immutability on report_export_runs + cross-tenant RLS denial.
      await assert.rejects(() =>
        withActor(pool, owner.id, (db) =>
          db.query("DELETE FROM report_export_runs WHERE property_id=$1", [
            propIN,
          ]),
        ),
      );
      await withActor(pool, outsider.id, async (db) => {
        const leakedDefs = (
          await db.query(
            "SELECT id FROM report_definitions WHERE property_id=$1",
            [propIN],
          )
        ).rows;
        const leakedRuns = (
          await db.query(
            "SELECT id FROM report_export_runs WHERE property_id=$1",
            [propIN],
          )
        ).rows;
        assert.equal(leakedDefs.length, 0);
        assert.equal(leakedRuns.length, 0);
      });
    } finally {
      await pool.end();
    }
  },
);
