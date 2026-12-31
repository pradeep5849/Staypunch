// Read only the original synthetic revision triple. Never emit provider bodies.
import { readFileSync } from "node:fs";
import { strict as assert } from "node:assert";
import "./read-hotel-calendar.mjs";
const { resort } = JSON.parse(
  readFileSync(new URL("./channex-fixtures.json", import.meta.url), "utf8"),
);
const ids = [
  "8df20294-34b8-46fc-a0a3-3d00808b7077",
  "94b5013a-a8a7-456b-b7f4-3e492c872a1b",
  "a985cbd0-0363-436e-9afb-7ba4ad5829f8",
];
try {
  let parent;
  for (const [i, id] of ids.entries()) {
    const response = await fetch(
      "https://staging.channex.io/api/v1/booking_revisions/" + id,
      {
        redirect: "error",
        signal: AbortSignal.timeout(12000),
        headers: { "user-api-key": process.env.CHANNEX_STAGING_API_KEY },
      },
    );
    console.log("Revision GET", i + 1, response.status);
    assert(response.ok);
    const { data } = await response.json();
    const a = data.attributes;
    assert(
      data.id === id &&
        data.type === "booking_revision" &&
        a.property_id === resort.property &&
        a.status === ["new", "modified", "cancelled"][i],
    );
    assert.match(
      a.booking_id,
      /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i,
    );
    parent ??= a.booking_id;
    assert.equal(a.booking_id, parent);
  }
  console.log("Verified CRS parent", parent);
} catch {
  console.error("Revision evidence unavailable");
  process.exitCode = 1;
}
