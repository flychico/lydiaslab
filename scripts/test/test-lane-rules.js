#!/usr/bin/env node
"use strict";
// A lane's 200-result count restarts when its model or rules change (Lynold, 2026-12-28).
const assert = require("assert");
const { LANE_RULES, laneSince, laneWhat, heldReason, codeDates, runningModel } = require("../lib/lane-rules");
const { evaluateLane } = require("../lib/proof-bar");
const { buildMemberLab } = require("../build-member-lab");
const lab = buildMemberLab();
let n = 0; const t = (name, fn) => { try { fn(); n++; } catch (e) { console.error("FAIL: " + name); throw e; } };

t("every NBA and NFL lane on the board has a start date and never counts from before it", () => {
  for (const l of lab.lanes.filter(l => l.sport !== "mlb")) {
    assert.ok(LANE_RULES[l.id], `${l.id} missing from lane-rules.js`);
    assert.strictEqual(l.since, laneSince(l.id));
    assert.ok(l.since_what);
    assert.strictEqual(l.progress.current, l.decided);
  }
});
t("results from before the start date do not count", () => {
  const rows = Array.from({ length: 250 }, () => ({ date: "2026-12-01", result: "W", units: 1, moved: "toward" }));
  const e = evaluateLane({ sport: "nba", lane: "x", currentStatus: "private", results: rows, sinceDate: "2026-12-26" });
  assert.strictEqual(e.metrics.decided, 0); assert.strictEqual(e.ready_for_lynold, false);
});
t("every model on file is the one running", () => { for (const id of Object.keys(LANE_RULES)) assert.strictEqual(heldReason(id), null, `${id}: ${heldReason(id)}`); });
t("a changed model holds the lane", () => assert.ok(heldReason("nba-reb-over", "leo-nbaprop-v9")));
t("dated rules are read from the code, and a later one restarts the count only once it arrives", () => {
  assert.ok(codeDates("nba-nightly-leans").includes("2026-12-28"));
  assert.ok(codeDates("nfl-spread").includes("2026-12-19"));
  assert.strictEqual(laneSince("nba-nightly-leans", "2026-12-28"), "2026-12-28");
  const R = require("../lib/nfl-calls").RULES; R.SPREAD_TEST_FROM = "2027-01-04";
  assert.strictEqual(laneSince("nfl-spread", "2027-01-03"), "2026-12-26");
  assert.strictEqual(laneSince("nfl-spread", "2027-01-04"), "2027-01-04");
  assert.strictEqual(laneWhat("nfl-spread", "2027-01-04"), "rule change");
  delete R.SPREAD_TEST_FROM;
});
console.log(`test-lane-rules: ${n} tests passed.`);
