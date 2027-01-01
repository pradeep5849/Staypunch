import { ownerOverview } from "../../lib/owner-overview";
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Pool, type PoolClient } from "pg";
import {
  createInventoryUnit,
  createRoomCategory,
  linkInventoryUnits,
} from "../../lib/s1b/property-model";
import {
  queryAvailabilitySnapshot,
  setCalendarCapacity,
} from "../../lib/s1b/inventory-ledger";
import { createRatePlan } from "../../lib/s1b/rate-service";
import { createGuestProfile } from "../../lib/s2/guest-crm";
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
  modifyReservation,
  moveOrUpgradeReservationRoom,
  openFrontDeskShift,
  recordFrontDeskIncident,
  recordLostAndFoundItem,
  reinstateCancelledReservation,
  runNightAuditDayClose,
  sweepExpiredDepositDeadlines,
  transferReservationAcrossProperties,
  updateUnitHousekeepingStatus,
} from "../../lib/s2/reservation-service";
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
    const result = await fn(db);
    await db.query("COMMIT");
    return result;
  } catch (err) {
    await db.query("ROLLBACK");
    throw err;
  } finally {
    db.release();
  }
}

async function seedUser(pool: Pool, label: string): Promise<Actor> {
  const id = randomUUID();
  const emailAddr = `${label}-${id.slice(0, 8)}@example.test`;
  const syntheticHash = `hash-${randomUUID()}`;
  await withActor(pool, null, async (db) => {
    await db.query(
      "INSERT INTO users(id,email,name,password_hash) VALUES($1,$2,$3,$4)",
      [id, emailAddr, label, syntheticHash],
    );
    await db.query("UPDATE users SET email_verified_at=now() WHERE id=$1", [
      id,
    ]);
  });
  return {
    id,
    name: label,
    email: emailAddr,
    platform_role: "customer",
    status: "active",
    email_verified_at: new Date(),
  };
}

async function seedProperty(
  pool: Pool,
  owner: Actor,
  orgId: string,
  name: string,
  countryCode: string,
  timezone: string,
  currencyCode: string,
  minorUnits: number,
  businessDate: string,
) {
  const propId = randomUUID();
  await withActor(pool, owner.id, async (db) => {
    await db.query(
      `INSERT INTO properties(
         id,organization_id,name,address,country_code,timezone,
         currency_code,currency_minor_units,locale,current_business_date
       ) VALUES($1,$2,$3,'Global Road',$4,$5,$6,$7,'en-US',$8::date)`,
      [
        propId,
        orgId,
        name,
        countryCode,
        timezone,
        currencyCode,
        minorUnits,
        businessDate,
      ],
    );
    await db.query(
      "INSERT INTO memberships(property_id,user_id,role) VALUES($1,$2,'owner')",
      [propId, owner.id],
    );
  });
  return propId;
}

test(
  "Stage S2-2: 10-way parallel last-room booking race + shared-villa exclusivity race yield exactly 1 winner each",
  { skip: !dbUrl },
  async () => {
    const pool = new Pool({ connectionString: dbUrl, max: 20 });
    try {
      const owner = await seedUser(pool, "s2-race");
      const orgId = randomUUID();
      await withActor(pool, owner.id, (db) =>
        db.query(
          "INSERT INTO organizations(id,name,owner_id) VALUES($1,$2,$3)",
          [orgId, "Race Resort Org", owner.id],
        ),
      );
      const propId = await seedProperty(
        pool,
        owner,
        orgId,
        "Pacific Villa Resort",
        "US",
        "America/Los_Angeles",
        "USD",
        2,
        "2026-12-15",
      );

      const guest = await withActor(pool, owner.id, (db) =>
        createGuestProfile(db, owner, propId, {
          firstName: "Maya",
          lastName: "Lin",
          email: "maya@example.test",
        }),
      );

      // Setup 1-room Deluxe category + coupled Entire Villa vs Child Suite categories.
      const deluxe = await withActor(pool, owner.id, (db) =>
        createRoomCategory(db, owner, "owner", propId, {
          name: "Last Room Deluxe",
          categoryKind: "room",
          inventoryMode: "physical",
          capacity: 2,
          units: 1,
          baseOccupancy: 2,
          maxAdults: 2,
        }),
      );
      await withActor(pool, owner.id, (db) =>
        setCalendarCapacity(db, owner, propId, {
          roomTypeId: deluxe.id,
          startDate: "2026-12-20",
          endDate: "2026-12-25",
          totalCapacity: 1,
        }),
      );

      // 10 parallel booking requests for the single remaining Deluxe room!
      const raceResults = await Promise.allSettled(
        Array.from({ length: 10 }, (_, idx) =>
          withActor(pool, owner.id, (db) =>
            createReservation(db, owner, propId, {
              primaryGuestId: guest.id,
              bookingSource: "direct_web",
              idempotencyKey: `race-deluxe-${idx}`,
              confirmImmediately: true,
              rooms: [
                {
                  roomTypeId: deluxe.id,
                  checkInDate: "2026-12-21",
                  checkOutDate: "2026-12-23",
                  adults: 2,
                },
              ],
            }),
          ),
        ),
      );

      const winners: Array<Awaited<ReturnType<typeof createReservation>>> = [];
      const failures: unknown[] = [];
      for (const r of raceResults) {
        if (r.status === "fulfilled") winners.push(r.value);
        else failures.push(r.reason);
      }
      assert.equal(winners.length, 1, "Exactly 1 booking must win last room");
      assert.equal(failures.length, 9, "Other 9 concurrent requests must fail");

      // Idempotent replay with winning key returns the same reservation without double-booking.
      const replay = await withActor(pool, owner.id, (db) =>
        createReservation(db, owner, propId, {
          primaryGuestId: guest.id,
          bookingSource: "direct_web",
          idempotencyKey: winners[0].reservation.idempotency_key,
          confirmImmediately: true,
          rooms: [
            {
              roomTypeId: deluxe.id,
              checkInDate: "2026-12-21",
              checkOutDate: "2026-12-23",
              adults: 2,
            },
          ],
        }),
      );
      assert.equal(replay.idempotentReplay, true);
      assert.equal(replay.reservation.id, winners[0].reservation.id);

      // Shared-inventory Entire Villa vs Child Suite concurrent reservation race!
      const villaCat = await withActor(pool, owner.id, (db) =>
        createRoomCategory(db, owner, "owner", propId, {
          name: "Entire Villa",
          categoryKind: "entire_property",
          inventoryMode: "entire_property",
          capacity: 6,
          units: 1,
          baseOccupancy: 4,
          maxAdults: 6,
        }),
      );
      const suiteCat = await withActor(pool, owner.id, (db) =>
        createRoomCategory(db, owner, "owner", propId, {
          name: "Villa Suite",
          categoryKind: "room",
          inventoryMode: "physical",
          capacity: 2,
          units: 1,
          baseOccupancy: 2,
          maxAdults: 2,
        }),
      );
      const villaUnit = await withActor(pool, owner.id, (db) =>
        createInventoryUnit(db, owner, propId, {
          roomTypeId: villaCat.id,
          unitCode: "VILLA-1",
          name: "Entire Villa 1",
          unitKind: "entire_property",
        }),
      );
      const suiteUnit = await withActor(pool, owner.id, (db) =>
        createInventoryUnit(db, owner, propId, {
          roomTypeId: suiteCat.id,
          unitCode: "SUITE-1A",
          name: "Villa Suite 1A",
          unitKind: "room",
        }),
      );
      await withActor(pool, owner.id, (db) =>
        linkInventoryUnits(db, owner, propId, {
          parentUnitId: villaUnit.id,
          childUnitId: suiteUnit.id,
          linkType: "exclusive_parent",
        }),
      );

      const exclusivityRace = await Promise.allSettled([
        withActor(pool, owner.id, (db) =>
          createReservation(db, owner, propId, {
            primaryGuestId: guest.id,
            bookingSource: "direct_web",
            idempotencyKey: "race-villa",
            confirmImmediately: true,
            rooms: [
              {
                roomTypeId: villaCat.id,
                checkInDate: "2026-12-26",
                checkOutDate: "2026-12-28",
                adults: 4,
              },
            ],
          }),
        ),
        withActor(pool, owner.id, (db) =>
          createReservation(db, owner, propId, {
            primaryGuestId: guest.id,
            bookingSource: "ota",
            sourceChannel: "airbnb",
            idempotencyKey: "race-suite",
            confirmImmediately: true,
            rooms: [
              {
                roomTypeId: suiteCat.id,
                checkInDate: "2026-12-26",
                checkOutDate: "2026-12-28",
                adults: 2,
              },
            ],
          }),
        ),
      ]);
      const exWinners = exclusivityRace.filter((r) => r.status === "fulfilled");
      assert.equal(
        exWinners.length,
        1,
        "Only 1 of Entire Villa vs Child Suite may book",
      );
    } finally {
      await pool.end();
    }
  },
);

test(
  "Stage S2-2: full PMS lifecycle (hold->confirm->check-in->room move->check-out, cancel/reinstate, group, CRS transfer, night audit, immutability, RLS)",
  { skip: !dbUrl },
  async () => {
    const pool = new Pool({ connectionString: dbUrl, max: 10 });
    try {
      const owner = await seedUser(pool, "s2-pms-owner");
      const otherTenant = await seedUser(pool, "s2-pms-other");
      const orgId = randomUUID();
      const otherOrgId = randomUUID();
      await withActor(pool, owner.id, (db) =>
        db.query(
          "INSERT INTO organizations(id,name,owner_id) VALUES($1,$2,$3)",
          [orgId, "Global Hotel Group", owner.id],
        ),
      );
      await withActor(pool, otherTenant.id, (db) =>
        db.query(
          "INSERT INTO organizations(id,name,owner_id) VALUES($1,$2,$3)",
          [otherOrgId, "Competitor Group", otherTenant.id],
        ),
      );

      // Multi-country org: Property A in London (GBP), Property B in Tokyo (JPY).
      const propA = await seedProperty(
        pool,
        owner,
        orgId,
        "London Boutique",
        "GB",
        "Europe/London",
        "GBP",
        2,
        "2026-12-15",
      );
      const propB = await seedProperty(
        pool,
        owner,
        orgId,
        "Tokyo Ryokan",
        "JP",
        "Asia/Tokyo",
        "JPY",
        0,
        "2026-12-15",
      );
      await seedProperty(
        pool,
        otherTenant,
        otherOrgId,
        "Isolated Hotel",
        "US",
        "America/New_York",
        "USD",
        2,
        "2026-12-15",
      );

      const rtA = await withActor(pool, owner.id, (db) =>
        createRoomCategory(db, owner, "owner", propA, {
          name: "King Room",
          categoryKind: "room",
          inventoryMode: "physical",
          capacity: 2,
          units: 3,
          baseOccupancy: 2,
          maxAdults: 2,
        }),
      );
      const rtSuiteA = await withActor(pool, owner.id, (db) =>
        createRoomCategory(db, owner, "owner", propA, {
          name: "Executive Suite",
          categoryKind: "room",
          inventoryMode: "physical",
          capacity: 3,
          units: 1,
          baseOccupancy: 2,
          maxAdults: 3,
        }),
      );
      const u101 = await withActor(pool, owner.id, (db) =>
        createInventoryUnit(db, owner, propA, {
          roomTypeId: rtA.id,
          unitCode: "101",
          name: "King 101",
          unitKind: "room",
        }),
      );
      const u102 = await withActor(pool, owner.id, (db) =>
        createInventoryUnit(db, owner, propA, {
          roomTypeId: rtA.id,
          unitCode: "102",
          name: "King 102",
          unitKind: "room",
        }),
      );
      const uSuite = await withActor(pool, owner.id, (db) =>
        createInventoryUnit(db, owner, propA, {
          roomTypeId: rtSuiteA.id,
          unitCode: "301",
          name: "Suite 301",
          unitKind: "room",
        }),
      );

      const rpA = await withActor(pool, owner.id, (db) =>
        createRatePlan(db, owner, propA, {
          roomTypeId: rtA.id,
          code: "BAR-GBP",
          name: "Best Available GBP",
          currencyCode: "GBP",
          pricingMode: "tax_exclusive",
          baseRateMinor: 20000,
          baseOccupancy: 2,
        }),
      );

      const rtB = await withActor(pool, owner.id, (db) =>
        createRoomCategory(db, owner, "owner", propB, {
          name: "Tatami Room",
          categoryKind: "room",
          inventoryMode: "physical",
          capacity: 2,
          units: 2,
          baseOccupancy: 2,
          maxAdults: 2,
        }),
      );

      const guest = await withActor(pool, owner.id, (db) =>
        createGuestProfile(db, owner, propA, {
          firstName: "Oliver",
          lastName: "Grant",
          email: "oliver@example.co.uk",
        }),
      );

      // 1. Hold -> Confirm -> Check-in (respecting housekeeping dirty guard) -> Room Move/Upgrade -> Check-out.
      await withActor(pool, owner.id, (db) =>
        updateUnitHousekeepingStatus(db, owner, propA, u101.id, "dirty"),
      );

      const created = await withActor(pool, owner.id, (db) =>
        createReservation(db, owner, propA, {
          primaryGuestId: guest.id,
          bookingSource: "direct_web",
          idempotencyKey: "lifecycle-1",
          confirmImmediately: false,
          cancellationPolicy: {
            policyType: "moderate",
            freeCancelDaysBeforeCheckIn: 2,
            penaltyPercentBps: 5000,
          },
          rooms: [
            {
              roomTypeId: rtA.id,
              ratePlanId: rpA.id,
              checkInDate: "2026-12-15",
              checkOutDate: "2026-12-17",
              adults: 2,
            },
          ],
        }),
      );
      assert.equal(created.reservation.status, "held");
      assert.equal(created.reservation.quoted_subtotal_minor, "40000");

      const confirmed = await withActor(pool, owner.id, (db) =>
        confirmHeldReservation(db, owner, propA, created.reservation.id),
      );
      assert.equal(confirmed.reservation.status, "confirmed");

      // Dirty room u101 must be rejected without override.
      await assert.rejects(
        withActor(pool, owner.id, (db) =>
          checkInReservation(db, owner, propA, {
            reservationId: created.reservation.id,
            unitAssignments: [
              { reservationRoomId: created.rooms[0].id, unitId: u101.id },
            ],
          }),
        ),
        /dirty/i,
      );

      // Check-in into inspected u102 with early check-in fee succeeds.
      const checkedIn = await withActor(pool, owner.id, (db) =>
        checkInReservation(db, owner, propA, {
          reservationId: created.reservation.id,
          unitAssignments: [
            { reservationRoomId: created.rooms[0].id, unitId: u102.id },
          ],
          earlyCheckInFeeMinor: 2500,
        }),
      );
      assert.equal(checkedIn.status, "in_house");
      assert.equal(checkedIn.early_checkin_fee_minor, "2500");

      // Upgrade / move in-house guest to Executive Suite uSuite (cross-category atomic transfer!).
      const movedRoom = await withActor(pool, owner.id, (db) =>
        moveOrUpgradeReservationRoom(db, owner, propA, {
          reservationId: created.reservation.id,
          reservationRoomId: created.rooms[0].id,
          targetUnitId: uSuite.id,
          isUpgrade: true,
          reason: "VIP complimentary suite upgrade",
        }),
      );
      assert.equal(movedRoom.assigned_unit_id, uSuite.id);

      // Checkout day is sellable even while the guest is still physically present.
      const departureDashboard = () =>
        withActor(pool, owner.id, (db) =>
          ownerOverview(db, owner, propA, {
            date: "2026-12-17",
            category: rtSuiteA.id,
          }),
        );
      const beforeCheckout = await departureDashboard();
      assert.equal(beforeCheckout.movements.departures, 1);
      assert.equal(beforeCheckout.movements.staying, 1);
      assert.equal(beforeCheckout.calendar[0]?.booked, 0);
      assert.equal(beforeCheckout.calendar[0]?.open, 1);

      // Check-out marks suite dirty and records late checkout fee.
      const checkedOut = await withActor(pool, owner.id, (db) =>
        checkOutReservation(db, owner, propA, {
          reservationId: created.reservation.id,
          lateCheckOutFeeMinor: 3000,
        }),
      );
      assert.equal(checkedOut.status, "checked_out");
      const afterCheckout = await departureDashboard();
      assert.equal(afterCheckout.movements.staying, 0);
      assert.equal(afterCheckout.movements.departures, 0);
      assert.equal(afterCheckout.calendar[0]?.booked, 0);
      assert.equal(afterCheckout.calendar[0]?.open, 1);
      assert.equal(checkedOut.late_checkout_fee_minor, "3000");

      // 2. Verify booking_source and reservation_status_history immutability!
      await assert.rejects(
        withActor(pool, owner.id, (db) =>
          db.query("UPDATE reservations SET booking_source='ota' WHERE id=$1", [
            created.reservation.id,
          ]),
        ),
        /immutable/i,
      );
      await assert.rejects(
        withActor(pool, owner.id, (db) =>
          db.query(
            "DELETE FROM reservation_status_history WHERE reservation_id=$1",
            [created.reservation.id],
          ),
        ),
        /permission denied|append-only/i,
      );

      // 3. Modify -> Cancel (single-release conservation) -> Reinstate!
      const res2 = await withActor(pool, owner.id, (db) =>
        createReservation(db, owner, propA, {
          primaryGuestId: guest.id,
          bookingSource: "phone",
          idempotencyKey: "lifecycle-2",
          confirmImmediately: true,
          rooms: [
            {
              roomTypeId: rtA.id,
              ratePlanId: rpA.id,
              checkInDate: "2026-12-20",
              checkOutDate: "2026-12-22",
              adults: 2,
            },
          ],
        }),
      );
      const modified = await withActor(pool, owner.id, (db) =>
        modifyReservation(db, owner, propA, {
          reservationId: res2.reservation.id,
          reservationRoomId: res2.rooms[0].id,
          newCheckInDate: "2026-12-20",
          newCheckOutDate: "2026-12-23",
          reason: "Extended by 1 night",
        }),
      );
      assert.equal(modified.reservation.quoted_subtotal_minor, "60000");

      const cancelled1 = await withActor(pool, owner.id, (db) =>
        cancelReservation(
          db,
          owner,
          propA,
          res2.reservation.id,
          "Guest plans changed",
        ),
      );
      assert.equal(cancelled1.alreadyCancelled, false);
      assert.equal(cancelled1.refundEligibleMinor, "60000");
      // Second cancel is idempotent (no double-release inflation!).
      const cancelled2 = await withActor(pool, owner.id, (db) =>
        cancelReservation(
          db,
          owner,
          propA,
          res2.reservation.id,
          "Duplicate click",
        ),
      );
      assert.equal(cancelled2.alreadyCancelled, true);

      const snapAfterCancel = await withActor(pool, owner.id, (db) =>
        queryAvailabilitySnapshot(
          db,
          propA,
          rtA.id,
          "2026-12-20",
          "2026-12-22",
        ),
      );
      assert.equal(snapAfterCancel.days[0].sellableAvailable, 3);

      const reinstated = await withActor(pool, owner.id, (db) =>
        reinstateCancelledReservation(db, owner, propA, res2.reservation.id),
      );
      assert.equal(reinstated.status, "confirmed");

      // 4. Deposit deadline auto-release (D-09) + Waitlist.
      const heldDeposit = await withActor(pool, owner.id, (db) =>
        createReservation(
          db,
          owner,
          propA,
          {
            primaryGuestId: guest.id,
            bookingSource: "direct_widget",
            idempotencyKey: "deposit-expire-1",
            confirmImmediately: false,
            depositDueMinutes: 5,
            rooms: [
              {
                roomTypeId: rtA.id,
                checkInDate: "2026-12-24",
                checkOutDate: "2026-12-25",
                adults: 1,
              },
            ],
          },
          new Date("2026-12-15T10:00:00Z"),
        ),
      );
      const swept = await withActor(pool, owner.id, (db) =>
        sweepExpiredDepositDeadlines(
          db,
          owner,
          propA,
          new Date("2026-12-15T10:10:00Z"),
        ),
      );
      assert.equal(swept.releasedCount, 1);
      assert.ok(heldDeposit.reservation.id);

      const wl = await withActor(pool, owner.id, (db) =>
        createWaitlistEntry(db, owner, propA, {
          guestId: guest.id,
          roomTypeId: rtA.id,
          checkInDate: "2026-12-31",
          checkOutDate: "2027-01-02",
        }),
      );
      assert.equal(wl.status, "waiting");

      // 5. Group booking + rooming reservation + bulk group check-in/out (D-08).
      const grp = await withActor(pool, owner.id, (db) =>
        createGroupBooking(db, owner, propA, {
          groupCode: "CONF26",
          name: "Global Summit 2026",
          organizerName: "Acme Events",
          contactGuestId: guest.id,
          arrivalDate: "2026-12-15",
          departureDate: "2026-12-17",
          contractedRooms: 5,
        }),
      );
      await withActor(pool, owner.id, (db) =>
        updateUnitHousekeepingStatus(db, owner, propA, u101.id, "inspected"),
      );
      await withActor(pool, owner.id, (db) =>
        createReservation(db, owner, propA, {
          primaryGuestId: guest.id,
          groupBookingId: grp.id,
          bookingSource: "group",
          idempotencyKey: "grp-room-1",
          confirmImmediately: true,
          rooms: [
            {
              roomTypeId: rtA.id,
              unitId: u101.id,
              checkInDate: "2026-12-15",
              checkOutDate: "2026-12-17",
              adults: 1,
            },
          ],
        }),
      );
      const grpCi = await withActor(pool, owner.id, (db) =>
        groupBulkCheckInOrOut(db, owner, propA, grp.id, "check_in"),
      );
      assert.equal(grpCi.processedReservations, 1);
      const grpCo = await withActor(pool, owner.id, (db) =>
        groupBulkCheckInOrOut(db, owner, propA, grp.id, "check_out"),
      );
      assert.equal(grpCo.processedReservations, 1);

      // 6. CRS cross-property transfer within same org preserves original booking_source (D-14).
      const xfer = await withActor(pool, owner.id, (db) =>
        transferReservationAcrossProperties(db, owner, propA, {
          reservationId: res2.reservation.id,
          targetPropertyId: propB,
          targetRoomTypeId: rtB.id,
          reason: "Guest moved itinerary to Tokyo",
        }),
      );
      assert.equal(xfer.targetReservation.property_id, propB);
      assert.equal(xfer.targetReservation.currency_code, "JPY");
      assert.equal(xfer.targetReservation.booking_source, "phone");

      // 7. Front-desk shift handover, incident, lost-and-found (D-11) & immutable Night Audit day-close (D-13).
      const shift = await withActor(pool, owner.id, (db) =>
        openFrontDeskShift(db, owner, propA, {
          shiftLabel: "day",
          openingCashMinor: 10000,
        }),
      );
      const closedShift = await withActor(pool, owner.id, (db) =>
        closeFrontDeskShift(db, owner, propA, {
          shiftId: shift.id,
          expectedCashMinor: 15000,
          actualCashMinor: 14800,
          handoverNotes: "Short 2.00 GBP investigated",
        }),
      );
      assert.equal(closedShift.variance_minor, "-200");

      await withActor(pool, owner.id, (db) =>
        recordFrontDeskIncident(db, owner, propA, {
          reservationId: created.reservation.id,
          guestId: guest.id,
          severity: "low",
          summary: "Extra towels delivered",
        }),
      );
      await withActor(pool, owner.id, (db) =>
        recordLostAndFoundItem(db, owner, propA, {
          unitId: uSuite.id,
          reservationId: created.reservation.id,
          itemDescription: "USB-C travel adapter",
          foundLocation: "Suite 301 nightstand",
        }),
      );

      const nightAudit = await withActor(pool, owner.id, (db) =>
        runNightAuditDayClose(db, owner, propA, { markOverdueNoShows: true }),
      );
      assert.equal(nightAudit.currency_code, "GBP");
      assert.equal(nightAudit.cashier_variance_minor, "-200");

      // Night audit ledger is strictly append-only.
      await assert.rejects(
        withActor(pool, owner.id, (db) =>
          db.query("DELETE FROM night_audit_runs WHERE id=$1", [nightAudit.id]),
        ),
        /permission denied|append-only/i,
      );

      // 8. Cross-tenant RLS isolation: otherTenant sees zero rows across all 10 S2-2 tables!
      await withActor(pool, otherTenant.id, async (db) => {
        for (const tbl of [
          "group_bookings",
          "reservations",
          "reservation_rooms",
          "reservation_guests",
          "reservation_status_history",
          "waitlist_entries",
          "front_desk_shifts",
          "front_desk_incidents",
          "lost_and_found_items",
          "night_audit_runs",
        ]) {
          const cnt = Number(
            (await db.query(`SELECT count(*)::int AS c FROM ${tbl}`)).rows[0].c,
          );
          assert.equal(cnt, 0, `Other tenant must see 0 rows in ${tbl}`);
        }
      });
    } finally {
      await pool.end();
    }
  },
);
