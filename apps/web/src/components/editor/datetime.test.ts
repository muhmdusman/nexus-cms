// Fix the zone before any Date is created: Node re-reads TZ when it changes.
process.env.TZ = "America/New_York";

import { test } from "node:test";
import assert from "node:assert/strict";
import { isoToLocalInput, localInputToIso, minScheduleInput } from "./datetime.ts";

test("local input -> ISO uses the local zone, including DST", () => {
  assert.equal(localInputToIso("2026-01-15T09:30"), "2026-01-15T14:30:00.000Z"); // EST, UTC-5
  assert.equal(localInputToIso("2026-07-15T09:30"), "2026-07-15T13:30:00.000Z"); // EDT, UTC-4
  assert.equal(localInputToIso("2026-07-15T09:30:15"), "2026-07-15T13:30:15.000Z");
});

test("invalid local input is rejected", () => {
  for (const v of ["", "2026-02-31T10:00", "2026-13-01T10:00", "2026-01-01 10:00", "2026-01-01T24:00", "tomorrow"]) assert.equal(localInputToIso(v), null, v);
});

test("ISO -> local input round-trips", () => {
  assert.equal(isoToLocalInput("2026-01-15T14:30:00.000Z"), "2026-01-15T09:30");
  assert.equal(isoToLocalInput(null), "");
  assert.equal(isoToLocalInput("nope"), "");
  assert.equal(localInputToIso(isoToLocalInput("2026-07-15T13:30:00.000Z")), "2026-07-15T13:30:00.000Z");
});

test("minScheduleInput rounds up to the next minute after the lead time", () => {
  assert.equal(minScheduleInput(new Date("2026-01-15T14:30:20.000Z")), "2026-01-15T09:33");
  assert.equal(minScheduleInput(new Date("2026-01-15T14:30:00.000Z")), "2026-01-15T09:32");
});
