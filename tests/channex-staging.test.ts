import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID, createHmac } from "node:crypto";
import {
  ChannexStagingAdapter,
  StagingClient,
  stagingReceipt,
  resort,
} from "../lib/s4/channex-staging";
const ctx = {
  propertyId: randomUUID(),
  routeId: randomUUID(),
  externalPropertyId: randomUUID(),
  environmentMode: "sandbox",
  channelId: "booking-com",
  connectivityProviderId: "channex-staging",
  currencyCode: "INR",
  timezone: "Asia/Kolkata",
} as const;
const room = randomUUID(),
  rate = randomUUID(),
  key = randomUUID();
const client = new StagingClient(() => key);
const adapter = new ChannexStagingAdapter(client, {
  ...ctx,
  room,
  plans: { [rate]: [50000, 100000] },
});
const stayDate = "2030-02-01";
const instruction = {
  externalRoomId: room,
  externalRateId: rate,
  stayDate,
  availableUnits: 4,
  rateMinor: "400000",
  currencyCode: "INR",
  minLos: 2,
  stopSell: true,
};
const batch = {
  horizonStart: stayDate,
  horizonEnd: stayDate,
  idempotencyKey: "fixture",
  instructions: [instruction],
};
const property = { data: { id: ctx.externalPropertyId, attributes: resort } };
test("offline staging contract: scoped requests, occupancy rates, ARI task receipts and warnings", async (t) => {
  const requests: { path: string; body: unknown }[] = [];
  let warning = false;
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert.equal(init.redirect, "error");
    assert.equal(new Headers(init.headers).get("user-api-key"), key);
    assert.ok(url.startsWith("https://staging.channex.io/api/v1/"));
    requests.push({
      path: url,
      body: init.body && JSON.parse(String(init.body)),
    });
    return Response.json(
      init.body
        ? {
            data: [{ id: randomUUID(), type: "task" }],
            meta: { warnings: warning ? ["partial"] : [] },
          }
        : property,
    );
  });
  assert.equal(
    (await adapter.pushAriUpdate({ ...ctx, propertyId: randomUUID() }, batch))
      .accepted,
    false,
  );
  assert.equal(
    (
      await adapter.pushAriUpdate(ctx, {
        ...batch,
        instructions: [{ ...instruction, externalRateId: randomUUID() }],
      })
    ).accepted,
    false,
  );
  assert.equal(requests.length, 0);
  const result = await adapter.pushAriUpdate(ctx, batch);
  assert.equal(result.accepted, true);
  assert.equal(result.providerMessageId?.split(",").length, 2);
  assert.equal(requests.length, 3);
  assert.deepEqual((requests[2].body as { values: unknown[] }).values[0], {
    property_id: ctx.externalPropertyId,
    rate_plan_id: rate,
    date_from: stayDate,
    date_to: stayDate,
    min_stay_arrival: 2,
    closed_to_arrival: false,
    closed_to_departure: false,
    max_stay: 0,
    stop_sell: true,
    rates: [2, 3, 4].map((occupancy) => ({
      occupancy,
      rate: 400000 + (occupancy - 2) * 50000,
    })),
  });
  warning = true;
  assert.equal((await adapter.pushAriUpdate(ctx, batch)).accepted, false);
});
test("offline staging contract: rejected requests do not leak response material", async (t) => {
  for (const status of [401, 429, 503]) {
    const mock = t.mock.method(
      globalThis,
      "fetch",
      async () => new Response(key, { status }),
    );
    const result = await adapter.pushAriUpdate(ctx, batch);
    assert.equal(result.httpStatus, status);
    assert.equal(result.retryable, status !== 401);
    assert.ok(!JSON.stringify(result).includes(key));
    mock.mock.restore();
  }
});
test("offline staging contract: HMAC rotation, raw body and expiry", () => {
  const ts = Math.floor(Date.now() / 1000),
    body = '{"a":1}';
  const sig = createHmac("sha256", key)
    .update(ts + "." + body)
    .digest("hex");
  assert.ok(
    adapter.verifyWebhookSignature(
      body,
      ts + ":" + "0".repeat(64) + "," + sig,
      key,
    ),
  );
  assert.ok(!adapter.verifyWebhookSignature(body + " ", ts + ":" + sig, key));
  const old = ts - 400;
  assert.ok(
    !adapter.verifyWebhookSignature(
      body,
      old +
        ":" +
        createHmac("sha256", key)
          .update(old + "." + body)
          .digest("hex"),
      key,
    ),
  );
});
test("offline staging contract: feed strips extra data and does not acknowledge on read", async (t) => {
  const booking = randomUUID(),
    id = randomUUID();
  const item = {
    type: "booking_revision",
    id,
    attributes: {
      booking_id: booking,
      property_id: ctx.externalPropertyId,
      status: "new",
      amount: "123.45",
      currency: "INR",
      inserted_at: "2030-01-01T12:00:00.123456",
      customer: {
        name: "Test",
        surname: "Guest",
        mail: "sample@example.invalid",
        phone: "0000000000",
      },
      unrelatedMetadata: { secret: key },
      rooms: [
        {
          room_type_id: room,
          rate_plan_id: rate,
          checkin_date: stayDate,
          checkout_date: "2030-02-02",
          occupancy: { adults: 2, children: 0, infants: 0 },
        },
      ],
    },
  };
  let acks = 0;
  t.mock.method(globalThis, "fetch", async (url: string) => {
    if (url.includes("/properties/")) return Response.json(property);
    if (url.endsWith("/ack")) {
      assert.ok(url.endsWith(id + "/ack"));
      acks++;
      return Response.json({ meta: { message: "Success" } });
    }
    return Response.json({ data: url.includes("/feed") ? [item] : item });
  });
  const { events } = await adapter.pollReservations(ctx);
  assert.equal(acks, 0);
  assert.equal(events[0].grossAmountMinor, "12345");
  assert.ok(!JSON.stringify(events).includes(key));
  assert.throws(() => adapter.parseInboundWebhook(ctx, { ...events[0] }));
  assert.equal(adapter.parseInboundWebhook(ctx, events[0]).externalEventId, id);
  assert.equal(
    (await adapter.acknowledgeReservation(ctx, booking, "")).accepted,
    false,
  );
  assert.equal(
    (await adapter.acknowledgeReservation(ctx, booking, "", id)).accepted,
    true,
  );
  assert.equal(acks, 1);
});

test("offline staging contract: dedicated property, four cottages and duplicate guard", async (t) => {
  const writes: unknown[] = [];
  let existing = false;
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    if (url.includes("properties?"))
      return Response.json({
        meta: { total: existing ? 1 : 0 },
        data: existing ? [property.data] : [],
      });
    if (!init.body) return Response.json(property);
    writes.push(JSON.parse(String(init.body)));
    return Response.json(
      url.endsWith("/properties")
        ? property
        : { data: { id: randomUUID(), attributes: {} } },
    );
  });
  const binding = await client.provision();
  assert.equal(Object.keys(binding.plans).length, 2);
  assert.deepEqual(writes[0], { property: resort });
  assert.equal(
    (writes[1] as { room_type: { count_of_rooms: number } }).room_type
      .count_of_rooms,
    4,
  );
  existing = true;
  await assert.rejects(client.provision());
  assert.equal(writes.length, 4);
});
test("offline staging contract: primary price and availability readback", async (t) => {
  t.mock.method(globalThis, "fetch", async (url: string) =>
    Response.json({
      data: url.includes("availability?")
        ? { [room]: { [stayDate]: 3 } }
        : { [rate]: { [stayDate]: { rate: "3456.78", stop_sell: true } } },
    }),
  );
  const snapshot = await adapter.fetchExtranetSnapshot(ctx, stayDate, stayDate);
  assert.deepEqual(snapshot.records, [
    {
      externalRoomId: room,
      externalRateId: rate,
      stayDate,
      availableUnits: 3,
      rateMinor: "345678",
      stopSell: true,
    },
  ]);
});

test("offline staging callback rejects unsigned and wrong-property signals before database access", async (t) => {
  const { POST } = await import("../app/api/channex-staging/booking/route");
  const env = {
    CHANNEX_STAGING_ENABLED: "true",
    CHANNEX_STAGING_WEBHOOK_SECRET: key,
    CHANNEX_STAGING_ACTOR_ID: randomUUID(),
    CHANNEX_STAGING_BINDING: JSON.stringify({
      ...ctx,
      room,
      plans: { [rate]: [0, 0] },
    }),
  };
  for (const [k, v] of Object.entries(env)) {
    const previous = process.env[k];
    t.after(() => {
      if (previous === undefined) delete process.env[k];
      else process.env[k] = previous;
    });
    process.env[k] = v;
  }
  const ts = String(Math.floor(Date.now() / 1000));
  const body = JSON.stringify({
    event: "booking",
    property_id: randomUUID(),
    payload: { revision_id: randomUUID(), property_id: randomUUID() },
  });
  const post = (sig: string) =>
    POST(
      new Request("https://example.invalid", {
        method: "POST",
        body,
        headers: { "x-hmac-timestamp": ts, "x-hmac-signature-256": sig },
      }),
    );
  assert.equal((await post("")).status, 401);
  assert.equal(
    (
      await post(
        createHmac("sha256", key)
          .update(ts + "." + body)
          .digest("hex"),
      )
    ).status,
    400,
  );
});

test("Channex task receipts allow omitted warnings and reject partial success", () => {
  const task = { type: "task", id: randomUUID() };
  for (const meta of [
    undefined,
    {},
    { message: "Success" },
    { warnings: [] },
  ]) {
    assert.equal(
      stagingReceipt.parse({ data: [task], meta }).data[0].id,
      task.id,
    );
  }
  for (const receipt of [
    { data: [] },
    {
      data: [task],
      meta: { warnings: [{ warning: { stop_sell: ["is invalid"] } }] },
    },
    { data: [task], errors: { code: "invalid" } },
    { data: [task, { ...task, attributes: { errors: ["rejected"] } }] },
    { data: [task], meta: { errors: ["rejected"] } },
    { data: [task], meta: { warnings: null } },
  ]) {
    assert.equal(stagingReceipt.safeParse(receipt).success, false);
  }
});

test("hotel calendar keeps room stock independent and validates per-room USD rates", async (t) => {
  const other = randomUUID(),
    second = randomUUID();
  const binding = {
    ...ctx,
    room,
    plans: {
      [rate]: [0, 0] as [number, number],
      [second]: [0, 0] as [number, number],
    },
    hotelRates: {
      [rate]: { room, units: 8 },
      [second]: { room: other, units: 4 },
    },
  };
  const hotel = new ChannexStagingAdapter(client, binding);
  const usd = { ...ctx, currencyCode: "USD" };
  const instructions = [
    {
      ...instruction,
      currencyCode: "USD",
      rateMinor: "45623",
      availableUnits: 7,
    },
    {
      ...instruction,
      currencyCode: "USD",
      externalRoomId: other,
      externalRateId: second,
      availableUnits: 0,
    },
  ];
  const sent: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    if (!init.body)
      return Response.json({
        data: {
          id: ctx.externalPropertyId,
          attributes: {
            ...resort,
            title: "StayPunch360 Certification Hotel",
            currency: "USD",
            property_type: "hotel",
          },
        },
      });
    sent.push(String(init.body));
    return Response.json({ data: [{ type: "task", id: randomUUID() }] });
  });
  assert.equal(
    (await hotel.pushAriUpdate(usd, { ...batch, instructions })).accepted,
    true,
  );
  assert.equal(sent.length, 2);
  assert.deepEqual(
    JSON.parse(sent[0])
      .values.map((v: { availability: number }) => v.availability)
      .sort(),
    [0, 7],
  );
  assert.match(sent[1], /"rate":45623/);
  assert.doesNotMatch(sent[1], /"rates":/);
  assert.equal(
    (
      await hotel.pushAriUpdate(usd, {
        ...batch,
        instructions: [{ ...instructions[0], externalRoomId: other }],
      })
    ).accepted,
    false,
  );
  assert.equal(sent.length, 2);
});
test("calendar validation refuses mixed stock and rate changes, empty edits and reversed dates", async () => {
  const { calendarEdit } = await import("../lib/s4/sync-engine");
  const row = { target: room, from: stayDate, to: stayDate };
  for (const patch of [
    {},
    { units: 1, rate: 1 },
    { rate: 0 },
    { stop: true, to: "2029-01-01" },
    { minimum: 0 },
    { units: -1 },
  ]) {
    assert.equal(calendarEdit.safeParse({ ...row, ...patch }).success, false);
  }
  assert.equal(calendarEdit.safeParse({ ...row, units: 0 }).success, true);
  assert.equal(
    calendarEdit.safeParse({ ...row, stop: false, minimum: 2 }).success,
    true,
  );
});

test("staging read contract excludes legacy booking list and detail", async (t) => {
  const http = t.mock.method(globalThis, "fetch", async () =>
    Response.json({}),
  );
  for (const path of [
    "bookings",
    "bookings?filter[property_id]=" + ctx.externalPropertyId,
    "bookings/" + randomUUID(),
  ])
    await assert.rejects(client.request(path));
  assert.equal(http.mock.callCount(), 0);
});
test("dispatch preserves Retry-After delay without response bodies", async (t) => {
  t.mock.method(
    globalThis,
    "fetch",
    async () =>
      new Response("private", {
        status: 429,
        headers: { "Retry-After": "188" },
      }),
  );
  const res = await adapter.pushAriUpdate(ctx, batch);
  assert.equal(res.retryAfterSeconds, 188);
  assert.equal(res.retryable, true);
});

test("only documented masked revision guarantees are discarded before the card check", async (t) => {
  const masked = {
    card_number: "411111******1111",
    card_type: "MC",
    cardholder_name: "Bookingcom Agent",
    cvv: "***",
    expiration_date: "12/2021",
    is_virtual: false,
  };
  const row = { type: "booking_revision", attributes: { guarantee: masked } };
  let response: unknown = { data: row };
  t.mock.method(globalThis, "fetch", async () => Response.json(response));
  const detail = "booking_revisions/" + randomUUID();
  assert.deepEqual(await client.request(detail), {
    data: { type: row.type, attributes: {} },
  });
  response = {
    data: {
      type: row.type,
      attributes: {
        guarantee: {
          token: null,
          card_number: "***",
          card_type: "***",
          cardholder_name: "***",
          cvv: null,
          expiration_date: "***",
          is_virtual: false,
        },
      },
    },
  };
  assert.deepEqual(await client.request(detail), {
    data: { type: row.type, attributes: {} },
  });
  const documentedVirtual = {
    ...masked,
    is_virtual: true,
    meta: {
      virtual_card_currency_code: "EUR",
      virtual_card_current_balance: "6755",
      virtual_card_decimal_places: "2",
      virtual_card_effective_date: "2020-09-12",
      virtual_card_expiration_date: "2021-09-12",
    },
  };
  for (const guarantee of [
    documentedVirtual,
    { ...masked, is_virtual: true },
  ]) {
    response = { data: { type: row.type, attributes: { guarantee } } };
    assert.deepEqual(await client.request(detail), {
      data: { type: row.type, attributes: {} },
    });
  }
  for (const bad of [
    { ...documentedVirtual, token: "usable" },
    { ...documentedVirtual, cvv: "123" },
    { ...documentedVirtual, card_number: "4111111111111111" },
    {
      ...documentedVirtual,
      meta: { ...documentedVirtual.meta, token: "usable" },
    },
    {
      ...documentedVirtual,
      meta: { virtual_card_current_balance: "4111111111111111" },
    },
    { ...documentedVirtual, meta: { virtual_card_effective_date: "invalid" } },
    { ...documentedVirtual, meta: { unexpected: true } },
    { ...masked, card_number: "4111111111111111" },
    { ...masked, cvv: "123" },
    { ...masked, meta: { virtual_card_currency_code: "EUR" } },
    { ...masked, cardholder_name: "CVV 123" },
    { ...masked, unexpected: true },
    { secret: key },
    { ...masked, is_virtual: "false" },
  ]) {
    response = {
      data: [row, { type: row.type, attributes: { guarantee: bad } }],
    };
    await assert.rejects(client.request("booking_revisions/feed"), {
      status: 422,
      message: "Channex staging request failed",
    });
  }
  for (const extra of [
    { card_type: "MC" },
    { notes: masked.card_number },
    { nested: { cvv: "123" } },
    { unrelated: masked },
    { token: "usable" },
    { nested: { virtual_card_current_balance: "6755" } },
    { card_extra: "unexpected" },
  ]) {
    response = {
      data: { ...row, attributes: { ...row.attributes, ...extra } },
    };
    await assert.rejects(client.request(detail), { status: 422 });
  }
});
