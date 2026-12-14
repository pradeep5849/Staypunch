import { test } from "node:test";
import assert from "node:assert/strict";
import { parseRoomCategoriesCsv } from "../lib/s1b/onboarding-import";

test("CSV onboarding parser validates accommodation rows and reports malformed or duplicate lines cleanly", () => {
  const csv = [
    "name,code,category_kind,inventory_mode,capacity,units,base_occupancy,max_adults,max_children,max_extra_beds,is_accessible",
    "Ocean Villa,VIL-1,villa,physical,6,2,4,6,2,1,true",
    "Glamping Tent,TNT-1,tent,physical,2,5,2,2,1,0,false",
    "Ocean Villa,VIL-DUP,villa,physical,6,1,4,6,2,0,false",
    "Invalid Kind,BAD-1,spaceship,physical,2,1,2,2,0,0,false",
  ].join("\n");

  const result = parseRoomCategoriesCsv(csv);
  assert.equal(result.totalRows, 4);
  assert.equal(result.validRows.length, 2);
  assert.equal(result.errors.length, 2);
  assert.equal(result.validRows[0].name, "Ocean Villa");
  assert.equal(result.validRows[0].isAccessible, true);
  assert.equal(result.validRows[1].categoryKind, "tent");
  assert.equal(result.errors[0].lineNumber, 4);
  assert.match(result.errors[0].message, /Duplicate/);
  assert.equal(result.errors[1].lineNumber, 5);
});
