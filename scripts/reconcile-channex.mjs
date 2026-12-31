// GET only. Emit just the allowlisted synthetic UUID map for source control.
const uuid = (value) => {
  if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(value))
    throw Error();
  return value;
};
async function list(path, property) {
  const url = new URL("https://staging.channex.io/api/v1/" + path);
  url.searchParams.set("pagination[limit]", "100");
  if (property) url.searchParams.set("filter[property_id]", property);
  const response = await fetch(url, {
    redirect: "error",
    signal: AbortSignal.timeout(12000),
    headers: { "user-api-key": process.env.CHANNEX_STAGING_API_KEY },
  });
  if (!response.ok) throw Error();
  const { data, meta } = await response.json();
  if (
    !Array.isArray(data) ||
    (meta?.total != null && data.length !== meta.total)
  )
    throw Error();
  return data;
}
function one(rows, match) {
  const matches = rows.filter(match);
  if (matches.length !== 1) throw Error();
  return matches[0];
}
try {
  const properties = await list("properties");
  for (const [key, title, currency, rooms, plans] of [
    [
      "resort",
      "StayPunch360 Test Resort",
      "INR",
      ["Cottages"],
      ["Cottage room_only", "Cottage breakfast"],
    ],
    [
      "hotel",
      "StayPunch360 Certification Hotel",
      "USD",
      ["Twin Room", "Double Room"],
      ["Best Available Rate", "Bed & Breakfast Rate"],
    ],
  ]) {
    const record = one(
      properties,
      (x) =>
        x.attributes.title === title &&
        x.attributes.currency === currency &&
        x.attributes.timezone === "Asia/Kolkata",
    );
    const property = uuid(record.id);
    const types = await list("room_types", property),
      rates = await list("rate_plans", property);
    if (
      types.length !== rooms.length ||
      rates.length !== rooms.length * plans.length
    )
      throw Error();
    const mapping = rooms.map((name) => {
      const room = uuid(
        one(
          types,
          (x) =>
            x.attributes.title === name &&
            x.relationships.property.data.id === property,
        ).id,
      );
      const [base, breakfast] = plans.map((plan) =>
        uuid(
          one(
            rates,
            (x) =>
              x.attributes.title === plan &&
              x.relationships.room_type.data.id === room &&
              x.relationships.property.data.id === property,
          ).id,
        ),
      );
      return { room, base, breakfast };
    });
    console.log("FIXTURE", key, JSON.stringify({ property, rooms: mapping }));
    if (key === "resort")
      console.log(
        "minimum mode",
        ["arrival", "through", "both"].find(
          (v) => v === record.attributes.settings?.min_stay_type,
        ) ?? "other",
      );
  }
  const app = one(
    await list("applications"),
    (x) => x.attributes.code === "booking_crs",
  );
  console.log(
    "CRS prices null",
    app.attributes.price === null && app.attributes.vr_price === null,
  );
} catch {
  console.error("Staging discovery stopped");
  process.exitCode = 1;
}
