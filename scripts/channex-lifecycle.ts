import { strict as assert } from "node:assert";
import { setTimeout as delay } from "node:timers/promises";
import { hash } from "bcryptjs";
import { writeFile } from "node:fs/promises";
import { createChannelCommercialRule } from "../lib/s4/connectivity-foundation";
import { Pool } from "pg";
import { z } from "zod";
import fixtures from "./channex-fixtures.json" with { type: "json" };
import { pool, transaction } from "../lib/db";
import { databaseConfig } from "../lib/database-config";
import {
  createRoomCategory,
  updatePropertyGlobalProfile,
} from "../lib/s1b/property-model";
import { setCalendarCapacity } from "../lib/s1b/inventory-ledger";
import { createRatePlan } from "../lib/s1b/rate-service";
import {
  createOrUpdatePropertyChannelRoute,
  storeProviderCredential,
  upsertChannelRateMapping,
  upsertChannelRoomMapping,
  upsertConnectivityProviderAdmin,
} from "../lib/s4/connectivity-foundation";
import {
  pollRouteReservations,
  processChannelSyncOutbox,
} from "../lib/s4/sync-engine";
import {
  StagingClient,
  stagingReceipt,
  resort,
} from "../lib/s4/channex-staging";

const {
  property,
  rooms: [{ room, base, breakfast }],
} = fixtures.resort;
const env = process.env;
const provider = "channex-staging",
  code = process.argv.includes("--webhook")
    ? "SP76-W-" + env.GITHUB_RUN_ID
    : "SP360-76-01",
  arrival = "2027-02-20";
const email = "sp76@example.invalid";
let stage = "isolation";
function isolation() {
  const url = new URL(env.DATABASE_URL!);
  assert(
    ((env.GITHUB_ACTIONS === "true" &&
      env.GITHUB_REF === "refs/heads/feat/channex-real-staging") ||
      (process.argv.includes("--seed") &&
        !env.CHANNEX_STAGING_API_KEY &&
        !env.GITHUB_ACTIONS)) &&
      /^staypunch-validation-[a-f0-9]{12}$/.test(env.PG_TOOLS_CONTAINER ?? ""),
  );
  assert(
    url.hostname === "127.0.0.1" &&
      url.port &&
      url.pathname === "/staypunch" &&
      url.username === "stay_app" &&
      !url.search &&
      env.DATABASE_URL === env.TEST_DATABASE_URL,
  );
}
async function seed() {
  const url = new URL(env.MIGRATION_DATABASE_URL!);
  assert(
    !env.CHANNEX_STAGING_API_KEY &&
      url.host === new URL(env.DATABASE_URL!).host &&
      url.pathname === "/staypunch" &&
      !url.search &&
      env.TEST_DATABASE_OWNER_URL === env.MIGRATION_DATABASE_URL,
  );
  const hotel = process.argv.includes("--hotel");
  const title = hotel ? "StayPunch360 Certification Hotel" : resort.title;
  const owner = new Pool(databaseConfig("migration"));
  try {
    const actor = (
      await owner.query(
        "INSERT INTO users(email,name,password_hash,email_verified_at) VALUES($1,'Synthetic fixture','disabled',now()) RETURNING *",
        [email],
      )
    ).rows[0];
    if (hotel)
      await owner.query("UPDATE users SET password_hash=$1 WHERE id=$2", [
        await hash(z.string().min(25).parse(env.FIXTURE_PASSWORD), 10),
        actor.id,
      ]);
    const admin = (
      await owner.query(
        "INSERT INTO users(email,name,password_hash,email_verified_at,platform_role) VALUES('sp76-admin@example.invalid','Disposable admin','disabled',now(),'super_admin') RETURNING *",
      )
    ).rows[0];
    const org = (
      await owner.query(
        "INSERT INTO organizations(name,owner_id) VALUES('Synthetic fixture',$1) RETURNING id",
        [actor.id],
      )
    ).rows[0];
    const propertyId = (
      await owner.query(
        "INSERT INTO properties(organization_id,name,type,status) VALUES($1,$2,$3,'active') RETURNING id",
        [org.id, title, hotel ? "hotel" : "resort"],
      )
    ).rows[0].id;
    await owner.query(
      "INSERT INTO memberships(property_id,user_id,role) VALUES($1,$2,'owner')",
      [propertyId, actor.id],
    );
    await transaction(admin.id, (db) =>
      upsertConnectivityProviderAdmin(db, admin, {
        id: provider,
        name: "Channex staging",
        providerKind: "third_party_aggregator",
        supportedChannels: ["booking-com"],
        certificationStatus: "sandbox_in_progress",
        sandboxEnabled: true,
      }),
    );
    await transaction(actor.id, async (db) => {
      await updatePropertyGlobalProfile(db, actor, "owner", propertyId, {
        name: title,
        type: hotel ? "hotel" : "resort",
        email: "",
        countryCode: "IN",
        timezone: resort.timezone,
        currencyCode: hotel ? "USD" : "INR",
        locale: "en-IN",
        confirmLocationSettings: true,
      });
      if (hotel) {
        const { property: externalPropertyId, rooms } = fixtures.hotel;
        const { id: routeId } = await createOrUpdatePropertyChannelRoute(
          db,
          actor,
          {
            propertyId,
            channelId: "booking-com",
            connectivityProviderId: provider,
            environmentMode: "sandbox",
            routeStatus: "active_sandbox",
            externalPropertyId,
            syncMode: "polling",
          },
        );
        const plans: Record<string, number[]> = {},
          hotelRates: Record<string, unknown> = {};
        for (const [index, external] of rooms.entries()) {
          const name = index ? "Double" : "Twin",
            units = index ? 4 : 8;
          const { id: roomTypeId } = await createRoomCategory(
            db,
            actor,
            "owner",
            propertyId,
            {
              name: name + " Room",
              categoryKind: "room",
              inventoryMode: "pooled",
              capacity: 2,
              units,
            },
          );
          await upsertChannelRoomMapping(db, actor, {
            propertyId,
            routeId,
            roomTypeId,
            externalRoomId: external.room,
          });
          await setCalendarCapacity(db, actor, propertyId, {
            roomTypeId,
            startDate: "2027-03-04",
            endDate: "2027-03-08",
            totalCapacity: units - 2,
          });
          for (const breakfast of [false, true]) {
            const externalRateId = breakfast
              ? external.breakfast
              : external.base;
            plans[externalRateId] = [0, 0];
            hotelRates[externalRateId] = { room: external.room, units };
            const { id: ratePlanId } = await createRatePlan(
              db,
              actor,
              propertyId,
              {
                roomTypeId,
                code: name.toUpperCase() + (breakfast ? "-BB" : "-BAR"),
                name: name + (breakfast ? " breakfast" : " flexible"),
                channelScope: "ota",
                mealPlan: breakfast ? "bed_and_breakfast" : "room_only",
                baseRateMinor: 10000 + index * 1500 + (breakfast ? 2000 : 0),
              },
            );
            await upsertChannelRateMapping(db, actor, {
              propertyId,
              routeId,
              ratePlanId,
              externalRateId,
              currencyCode: "USD",
              occupancyBasis: "per_room",
            });
          }
          for (const [startDate, endDate, markupBps, minLosOverride] of [
            ["2027-01-01", "2027-01-10", 2500, 3],
            ["2027-04-01", "2027-05-31", 1200, 2],
            ["2027-07-01", "2027-08-30", -800, 1],
            ["2027-12-15", "2028-01-05", 3000, 3],
          ] as const) {
            await createChannelCommercialRule(db, actor, {
              propertyId,
              routeId,
              roomTypeId,
              ruleName: name + " seasonal " + startDate,
              startDate,
              endDate,
              markupBps,
              minLosOverride,
            });
          }
        }
        await storeProviderCredential(db, actor, {
          propertyId,
          routeId,
          storageMode: "vault_ref",
          vaultReference: "CHANNEX_STAGING_API_KEY",
          credentialLabel: "staging",
        });
        await writeFile(
          "/tmp/staypunch-binding.json",
          JSON.stringify({
            propertyId,
            routeId,
            externalPropertyId,
            room: rooms[0].room,
            plans,
            hotelRates,
          }),
          { mode: 0o600, flag: "wx" },
        );
        return;
      }
      const category = await createRoomCategory(
        db,
        actor,
        "owner",
        propertyId,
        {
          name: "Cottages",
          categoryKind: "villa",
          inventoryMode: "pooled",
          capacity: 4,
          units: 4,
        },
      );
      await setCalendarCapacity(db, actor, propertyId, {
        roomTypeId: category.id,
        startDate: arrival,
        endDate: "2027-02-26",
        totalCapacity: 4,
      });
      const plan = await createRatePlan(db, actor, propertyId, {
        roomTypeId: category.id,
        code: "COT-BAR",
        name: "Cottage room only",
        channelScope: "ota",
        mealPlan: "room_only",
        baseRateMinor: 400000,
      });
      const { id: routeId } = await createOrUpdatePropertyChannelRoute(
        db,
        actor,
        {
          propertyId,
          channelId: "booking-com",
          connectivityProviderId: provider,
          environmentMode: "sandbox",
          routeStatus: "active_sandbox",
          externalPropertyId: property,
          syncMode: "polling",
        },
      );
      await upsertChannelRoomMapping(db, actor, {
        propertyId,
        routeId,
        roomTypeId: category.id,
        externalRoomId: room,
      });
      await upsertChannelRateMapping(db, actor, {
        propertyId,
        routeId,
        ratePlanId: plan.id,
        externalRateId: base,
        currencyCode: "INR",
        occupancyBasis: "per_person",
      });
      await storeProviderCredential(db, actor, {
        propertyId,
        routeId,
        storageMode: "vault_ref",
        vaultReference: "CHANNEX_STAGING_API_KEY",
        credentialLabel: "staging",
      });
    });
  } finally {
    await owner.end();
  }
}
const api = new StagingClient(() => env.CHANNEX_STAGING_API_KEY || "");
const id = z.string().uuid();
const summary = z.object({
  id,
  attributes: z.object({
    property_id: z.literal(property),
    booking_id: id,
    status: z.enum(["new", "modified", "cancelled"]),
    ota_reservation_code: z.literal(code),
  }),
});
async function feed() {
  return z
    .object({ data: z.array(summary) })
    .parse(
      await api.request(
        "booking_revisions/feed?filter[property_id]=" +
          property +
          "&order[inserted_at]=asc",
      ),
    ).data;
}
async function booking(
  method: "POST" | "PUT",
  payload: unknown,
  bookingId?: string,
) {
  const res = await fetch(
    "https://staging.channex.io/api/v1/bookings" +
      (method === "PUT" ? "/" + id.parse(bookingId) : ""),
    {
      method,
      redirect: "error",
      signal: AbortSignal.timeout(12000),
      headers: {
        "user-api-key": env.CHANNEX_STAGING_API_KEY!,
        "content-type": "application/json",
      },
      body: JSON.stringify({ booking: payload }),
    },
  );
  console.log(method, "booking HTTP", res.status);
  const json = await res.json();
  if (!res.ok) {
    console.log(
      "Rejected fields",
      Object.keys(json.errors?.details ?? {})
        .filter((k) => /^[a-z_]{1,28}$/.test(k))
        .join(","),
    );
    throw Error();
  }
  return z
    .object({
      data: z.object({
        attributes: z.object({ booking_id: id, revision_id: id }),
      }),
    })
    .parse(json).data.attributes;
}
function bookingPayload(
  index: number,
  status: string,
  days: Record<string, string>,
  departure_date: string,
) {
  return {
    ...(index ? { status } : {}),
    property_id: property,
    ota_reservation_code: code,
    ota_name: "Offline",
    arrival_date: arrival,
    departure_date,
    arrival_hour: "15:00",
    currency: "INR",
    ota_commission: "0.00",
    payment_collect: "property",
    payment_type: "bank_transfer",
    services: [],
    deposits: [],
    customer: {
      name: "Synthetic",
      surname: "Fixture",
      mail: email,
      phone: "+12025550123",
      country: "IN",
    },
    rooms: [
      {
        room_type_id: room,
        rate_plan_id: base,
        days,
        services: [],
        taxes: [],
        guests: [{ name: "Synthetic", surname: "Fixture" }],
        occupancy: { adults: 2, children: 0, infants: 0, ages: [] },
      },
    ],
  };
}
async function lifecycle() {
  assert(
    !env.MIGRATION_DATABASE_URL &&
      !env.TEST_DATABASE_OWNER_URL &&
      env.CHANNEX_STAGING_API_KEY,
  );
  const actor = (
    await pool().query("SELECT * FROM users WHERE email=$1", [email])
  ).rows[0];
  const { property_id: propertyId, id: routeId } = await transaction(
    actor.id,
    async (db) =>
      (
        await db.query(
          "SELECT id,property_id FROM property_channel_routes WHERE external_property_id=$1 AND connectivity_provider_id=$2",
          [property, provider],
        )
      ).rows[0],
  );
  env.CHANNEX_STAGING_ENABLED = "true";
  env.CHANNEX_STAGING_BINDING = JSON.stringify({
    propertyId,
    routeId,
    externalPropertyId: property,
    room,
    plans: { [base]: [50000, 100000] },
  });
  if (process.argv.includes("--webhook")) {
    env.CHANNEX_STAGING_ACTOR_ID = actor.id;
    assert.equal((await feed()).length, 0);
    stage = "signed webhook";
    const { signedProbe } = await import("./signed-probe");
    return signedProbe(
      property,
      async (bookingId) => {
        return booking(
          bookingId ? "PUT" : "POST",
          bookingPayload(
            bookingId ? 1 : 0,
            "cancelled",
            { "2027-02-20": "4000.00", "2027-02-21": "4000.00" },
            "2027-02-22",
          ),
          bookingId,
        );
      },
      async (revision, cancelled) => {
        stage = "commit check";
        await transaction(actor.id, async (db) => {
          assert.deepEqual(
            (
              await db.query(
                "SELECT status FROM reservations WHERE property_id=$1",
                [propertyId],
              )
            ).rows,
            [{ status: cancelled ? "cancelled" : "confirmed" }],
          );
          assert.deepEqual(
            (
              await db.query(
                "SELECT payload->>'revisionId' AS id FROM channel_sync_outbox WHERE route_id=$1 AND operation_type='reservation_ack' AND status='pending'",
                [routeId],
              )
            ).rows,
            [{ id: revision }],
          );
        });
        assert.deepEqual(
          (await feed()).map((x) => x.id),
          [revision],
        );
        const result = await transaction(actor.id, (db) =>
          processChannelSyncOutbox(db, actor, {
            propertyId,
            routeId,
            limit: 1,
          }),
        );
        assert.deepEqual(
          result.items.map((x) => x.providerMessageId),
          [revision],
        );
        await delay(2000);
        assert.equal((await feed()).length, 0);
        console.log("Committed before ACK and feed cleared", revision);
      },
    );
  }
  // The acknowledged CRS fixture disappears from the feed. Never infer
  // permission to create another booking from an empty feed.
  stage = "original CRS revision preflight";
  if (code === "SP360-76-01") {
    const original = summary.parse(
      (
        (await api.request(
          "booking_revisions/8df20294-34b8-46fc-a0a3-3d00808b7077",
        )) as { data: unknown }
      ).data,
    );
    assert.equal(
      original.attributes.booking_id,
      "5fe8810b-254e-4c7d-87e9-86edca3f55fd",
    );
    console.log("Original CRS fixture already exists. No replay.");
    return;
  }
  stage = "restriction receipt";
  const day = "2027-02-13";
  const receipt = stagingReceipt.parse(
    await api.request(
      "restrictions",
      {
        values: [base, breakfast].map((rate_plan_id, i) => ({
          property_id: property,
          rate_plan_id,
          date: day,
          min_stay_arrival: 2,
          stop_sell: Boolean(i),
        })),
      },
      property,
    ),
  );
  console.log(
    "Accepted tasks",
    receipt.data.map((t) => t.id).join(","),
    "no row errors",
  );
  await delay(4000);
  const rows = z
    .object({
      data: z.record(
        id,
        z.record(
          z.string(),
          z.object({ min_stay_arrival: z.number(), stop_sell: z.boolean() }),
        ),
      ),
    })
    .parse(
      await api.request(
        "restrictions?filter[property_id]=" +
          property +
          "&filter[date]=" +
          day +
          "&filter[restrictions]=min_stay_arrival,stop_sell",
      ),
    ).data;
  for (const [i, key] of [base, breakfast].entries()) {
    assert.equal(rows[key][day].min_stay_arrival, 2);
    assert.equal(rows[key][day].stop_sell, Boolean(i));
  }
  console.log(
    "Readback verified: arrival minimum 2, base open, breakfast closed",
  );
  stage = "CRS availability";
  const installed = async () =>
    z
      .object({
        data: z.array(
          z.object({
            attributes: z.object({
              property_id: id,
              application_code: z.string(),
            }),
          }),
        ),
      })
      .parse(
        await api.request(
          "applications/installed?filter[property_id]=" + property,
        ),
      )
      .data.some(
        (x) =>
          x.attributes.property_id === property &&
          x.attributes.application_code === "booking_crs",
      );
  if (!(await installed())) {
    const apps = z
      .object({
        data: z.array(
          z.object({
            attributes: z.object({
              code: z.string(),
              price: z.unknown(),
              vr_price: z.unknown(),
            }),
          }),
        ),
      })
      .parse(await api.request("applications?pagination[limit]=100"));
    const crs = apps.data.find(
      (x) => x.attributes.code === "booking_crs",
    )?.attributes;
    assert(crs?.price === null && crs.vr_price === null);
    stage = "staging-only Booking CRS installation";
    await api.request("applications/install", {
      application_installation: {
        property_id: property,
        application_code: "booking_crs",
      },
    });
    assert(await installed());
  }
  stage = "booking preflight";
  let pending = await feed();
  let bookingId = pending[0]?.attributes.booking_id;
  const poll = () =>
    transaction(actor.id, (db) =>
      pollRouteReservations(db, actor, propertyId, routeId),
    );
  const statuses = ["new", "modified", "cancelled"] as const;
  for (const [index, status] of statuses.entries()) {
    stage = status;
    const days: Record<string, string> = {
      "2027-02-20": "4000.00",
      "2027-02-21": "4000.00",
    };
    if (index) days["2027-02-22"] = "4000.00";
    const departure_date = index ? "2027-02-23" : "2027-02-22";
    if (!pending[index]) {
      if (!index) assert(!bookingId);
      const data = await booking(
        index ? "PUT" : "POST",
        bookingPayload(index, status, days, departure_date),
        bookingId,
      );
      bookingId ??= data.booking_id;
      assert.equal(data.booking_id, bookingId);
      for (let attempt = 0; attempt < 8 && !pending[index]; attempt++) {
        await delay(2000);
        pending = await feed();
      }
      assert.equal(pending[index]?.id, data.revision_id);
    }
    const entry = pending[index];
    assert.equal(entry.attributes.status, status);
    assert.equal(entry.attributes.booking_id, bookingId);
    const detail = z
      .object({ data: summary })
      .parse(await api.request("booking_revisions/" + entry.id));
    assert.deepEqual(detail.data, entry);
    console.log("Revision verified", status, entry.id);
    if (pending.length > index + 1) continue;
    stage = status + " ingest";
    const first = await poll();
    console.log("Outcomes", first.outcomes.map((o) => o.outcome).join(","));
    assert.equal(first.outcomes.at(-1)?.outcome, "applied");
    const duplicate = await poll();
    assert.equal(duplicate.outcomes.length, index + 1);
    assert(duplicate.outcomes.every((x) => x.outcome === "duplicate_ignored"));
    stage = status + " commit";
    await transaction(actor.id, async (db) => {
      const saved = await db.query(
        "SELECT status,to_char(check_out_date,'YYYY-MM-DD') AS departure FROM reservations WHERE property_id=$1",
        [propertyId],
      );
      assert.equal(saved.rows.length, 1);
      assert.equal(saved.rows[0].departure, departure_date);
      assert.equal(
        saved.rows[0].status,
        index === 2 ? "cancelled" : "confirmed",
      );
      const acks = await db.query(
        "SELECT payload->>'revisionId' AS revision FROM channel_sync_outbox WHERE route_id=$1 AND operation_type='reservation_ack' AND status='pending'",
        [routeId],
      );
      assert.deepEqual(
        acks.rows.map((x) => x.revision).sort(),
        pending.map((x) => x.id).sort(),
      );
    });
    console.log("Committed and replay deduplicated", status);
  }
  stage = "acknowledge";
  assert.equal((await feed()).length, 3);
  const sent = await transaction(actor.id, (db) =>
    processChannelSyncOutbox(db, actor, { propertyId, routeId, limit: 3 }),
  );
  console.log("ACK outcomes", sent.items.map((x) => x.status).join(","));
  assert.deepEqual(
    sent.items.map((x) => x.providerMessageId).sort(),
    pending.map((x) => x.id).sort(),
  );
  await delay(2000);
  assert.equal((await feed()).length, 0);
  console.log("All three revision ACKs verified by empty feed");
}
try {
  isolation();
  if (process.argv.includes("--seed")) await seed();
  else await lifecycle();
} catch (e) {
  console.error(
    "Stopped at",
    stage,
    e instanceof z.ZodError
      ? e.issues
          .slice(0, 4)
          .map(
            (i) =>
              i.path
                .filter((k) => typeof k === "string" && /^[a-z_]+$/i.test(k))
                .join(".") +
              ":" +
              i.code,
          )
      : e instanceof Error
        ? e.name
        : "error",
  );
  process.exitCode = 1;
} finally {
  if (env.DATABASE_URL) await pool().end();
}
