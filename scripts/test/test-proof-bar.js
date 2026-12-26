#!/usr/bin/env node
"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const pb = require("../lib/proof-bar");

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`  PASS: ${name}`);
  } catch (err) {
    console.error(`  FAIL: ${name}`);
    console.error(err);
    process.exitCode = 1;
  }
}

function makeRows(count, { result = "W", units = 0.91, moved = "toward", rule_version = "v1", date = "2026-12-20" } = {}) {
  const rows = [];
  for (let i = 0; i < count; i++) {
    rows.push({ date, result, units, moved, rule_version });
  }
  return rows;
}

console.log("Running proof-bar unit tests...");

test("constants match Lynold's proof bar spec", () => {
  assert.strictEqual(pb.MIN_GRADED_RESULTS, 200);
  assert.strictEqual(pb.ROLLING_WINDOW, 200);
  assert.strictEqual(pb.MLB_OFFSEASON_UNTIL, "2027-03-25");
  assert.deepStrictEqual(pb.SPORTS, ["nba", "nfl", "mlb"]);
  assert.strictEqual(pb.PROOF_BAR.requireLynoldApproval, true);
});

test("promote bar met on private lane -> ready_for_lynold (never auto-live)", () => {
  const rows = [
    ...makeRows(115, { result: "W", units: 0.91, moved: "toward" }),
    ...makeRows(85, { result: "L", units: -1, moved: "against" })
  ];
  const ev = pb.evaluateLane({ sport: "nba", lane: "REB UNDER", currentStatus: "shadow_lab", results: rows });
  assert.strictEqual(ev.metrics.decided, 200);
  assert.ok(ev.metrics.units > 0);
  assert.strictEqual(ev.metrics.moved_toward, 115);
  assert.strictEqual(ev.metrics.moved_against, 85);
  assert.strictEqual(ev.criteria.meets_bar, true);
  assert.strictEqual(ev.meets_bar, true);
  assert.strictEqual(ev.proof_status, pb.STATUS.READY_FOR_LYNOLD);
  assert.strictEqual(ev.ready_for_lynold, true);
  assert.strictEqual(ev.needs_lynold_yes, true);
  assert.strictEqual(ev.should_demote, false);
  assert.notStrictEqual(ev.proof_status, pb.STATUS.LIVE);
});

test("insufficient sample (n = 199) stays private_test even with positive units and line movement", () => {
  const rows = [
    ...makeRows(120, { result: "W", units: 0.91, moved: "toward" }),
    ...makeRows(79, { result: "L", units: -1, moved: "against" })
  ];
  const ev = pb.evaluateLane({ sport: "nba", lane: "PTS UNDER", currentStatus: "private", results: rows });
  assert.strictEqual(ev.metrics.decided, 199);
  assert.strictEqual(ev.criteria.has_sample, false);
  assert.strictEqual(ev.criteria.has_positive_units, true);
  assert.strictEqual(ev.criteria.has_positive_line_move, true);
  assert.strictEqual(ev.meets_bar, false);
  assert.strictEqual(ev.proof_status, pb.STATUS.PRIVATE_TEST);
  assert.strictEqual(ev.ready_for_lynold, false);
  assert.strictEqual(ev.progress.current, 199);
  assert.strictEqual(ev.progress.remaining, 1);
  assert.strictEqual(ev.progress.pct, 99.5);
});

test("line movement tie (100 toward vs 100 against) fails bar", () => {
  const ev = pb.evaluateLane({
    sport: "nfl",
    lane: "WR UNDER",
    currentStatus: "private",
    decided: 220,
    won: 125,
    lost: 95,
    units: 18.5,
    moved_toward: 100,
    moved_against: 100,
    moved_flat: 20
  });
  assert.strictEqual(ev.criteria.has_sample, true);
  assert.strictEqual(ev.criteria.has_positive_units, true);
  assert.strictEqual(ev.criteria.has_positive_line_move, false);
  assert.strictEqual(ev.meets_bar, false);
  assert.strictEqual(ev.proof_status, pb.STATUS.PRIVATE_TEST);
  assert.strictEqual(ev.ready_for_lynold, false);
});

test("line movement loss (moved_toward < moved_against) fails bar", () => {
  const ev = pb.evaluateLane({
    sport: "nfl",
    lane: "RB UNDER",
    currentStatus: "private",
    decided: 210,
    won: 120,
    lost: 90,
    units: 14.2,
    moved_toward: 60,
    moved_against: 75,
    moved_flat: 75
  });
  assert.strictEqual(ev.criteria.has_positive_line_move, false);
  assert.strictEqual(ev.meets_bar, false);
  assert.strictEqual(ev.ready_for_lynold, false);
});

test("zero or negative units fail bar even with n >= 200 and positive line move", () => {
  const evZero = pb.evaluateLane({
    sport: "nba",
    lane: "AST UNDER",
    currentStatus: "private",
    decided: 205,
    won: 108,
    lost: 97,
    units: 0,
    moved_toward: 80,
    moved_against: 40
  });
  assert.strictEqual(evZero.criteria.has_positive_units, false);
  assert.strictEqual(evZero.meets_bar, false);

  const evNeg = pb.evaluateLane({
    sport: "nba",
    lane: "AST OVER",
    currentStatus: "private",
    decided: 205,
    won: 100,
    lost: 105,
    units: -14.1,
    moved_toward: 80,
    moved_against: 40
  });
  assert.strictEqual(evNeg.criteria.has_positive_units, false);
  assert.strictEqual(evNeg.meets_bar, false);
});

test("demote / send-back on latest 200 when live lane dips below bar despite positive all-time units", () => {
  // First 60 picks: huge +54.6u wins with positive line moves
  // Latest 200 picks: 95-105 (-18.55u) with negative line moves -> must send back to private!
  const rows = [
    ...makeRows(60, { result: "W", units: 0.91, moved: "toward", date: "2026-12-01" }),
    ...makeRows(95, { result: "W", units: 0.91, moved: "toward", date: "2026-12-15" }),
    ...makeRows(105, { result: "L", units: -1, moved: "against", date: "2026-12-20" })
  ];
  const ev = pb.evaluateLane({ sport: "nba", lane: "PRA OVER", currentStatus: "live", results: rows });
  // All-time is still positive (+36.05u, 155t vs 105a), but latest 200 failed!
  assert.ok(ev.metrics.units > 0);
  assert.strictEqual(ev.latest_200.decided, 200);
  assert.ok(ev.latest_200.units < 0);
  assert.strictEqual(ev.proof_status, pb.STATUS.SEND_BACK_TO_PRIVATE);
  assert.strictEqual(ev.should_demote, true);
  assert.strictEqual(ev.meets_bar, false);
  assert.strictEqual(ev.ready_for_lynold, false);
});

test("demote / send-back on latest 200 when units stay positive but line movement flips against Leo", () => {
  const rows = [
    ...makeRows(50, { result: "W", units: 0.91, moved: "toward" }),
    ...makeRows(115, { result: "W", units: 0.91, moved: "against" }),
    ...makeRows(85, { result: "L", units: -1, moved: "toward" })
  ];
  const ev = pb.evaluateLane({ sport: "nfl", lane: "QB PASS", currentStatus: "live", results: rows });
  assert.ok(ev.latest_200.units > 0);
  assert.strictEqual(ev.latest_200.moved_toward, 85);
  assert.strictEqual(ev.latest_200.moved_against, 115);
  assert.strictEqual(ev.proof_status, pb.STATUS.SEND_BACK_TO_PRIVATE);
  assert.strictEqual(ev.should_demote, true);
});

test("live lane stays live when latest 200 meets all 3 criteria", () => {
  const rows = [
    ...makeRows(50, { result: "L", units: -1, moved: "against" }),
    ...makeRows(115, { result: "W", units: 0.91, moved: "toward" }),
    ...makeRows(85, { result: "L", units: -1, moved: "against" })
  ];
  const ev = pb.evaluateLane({ sport: "nba", lane: "REB UNDER", currentStatus: "live", results: rows });
  assert.strictEqual(ev.latest_200.decided, 200);
  assert.strictEqual(ev.proof_status, pb.STATUS.LIVE);
  assert.strictEqual(ev.should_demote, false);
  assert.strictEqual(ev.meets_bar, true);
});

test("rule-version reset hook restarts count at 0 for new rule version", () => {
  const rows = [
    ...makeRows(210, { result: "W", units: 0.91, moved: "toward", rule_version: "v3", date: "2026-12-10" }),
    ...makeRows(12, { result: "W", units: 0.91, moved: "toward", rule_version: "v4.1", date: "2026-12-26" })
  ];
  const ev = pb.evaluateLane({
    sport: "nba",
    lane: "PTS OVER",
    currentStatus: "private",
    results: rows,
    ruleVersion: "v4.1",
    sinceDate: "2026-12-26"
  });
  assert.strictEqual(ev.metrics.decided, 12);
  assert.strictEqual(ev.progress.current, 12);
  assert.strictEqual(ev.progress.remaining, 188);
  assert.strictEqual(ev.proof_status, pb.STATUS.PRIVATE_TEST);
  assert.strictEqual(ev.ready_for_lynold, false);
});

test("MLB offseason guard blocks MLB lanes before 2027-03-25 and opens on/after 2027-03-25", () => {
  assert.strictEqual(pb.isMlbOffseason("2026-12-26"), true);
  assert.strictEqual(pb.isMlbOffseason("2027-03-24"), true);
  assert.strictEqual(pb.isMlbOffseason("2027-03-25"), false);

  const rows = [
    ...makeRows(130, { result: "W", units: 0.91, moved: "toward" }),
    ...makeRows(80, { result: "L", units: -1, moved: "against" })
  ];
  const evOff = pb.evaluateLane({
    sport: "mlb",
    lane: "MLB MONEYLINE",
    currentStatus: "private",
    results: rows,
    asOfDate: "2026-12-26"
  });
  assert.strictEqual(evOff.proof_status, pb.STATUS.OFFSEASON);
  assert.strictEqual(evOff.offseason, true);
  assert.strictEqual(evOff.meets_bar, false);
  assert.strictEqual(evOff.ready_for_lynold, false);

  const evOpen = pb.evaluateLane({
    sport: "mlb",
    lane: "MLB MONEYLINE",
    currentStatus: "private",
    results: rows,
    asOfDate: "2027-03-25"
  });
  assert.strictEqual(evOpen.offseason, false);
  assert.strictEqual(evOpen.proof_status, pb.STATUS.READY_FOR_LYNOLD);
  assert.strictEqual(evOpen.ready_for_lynold, true);
});

test("classifyLineMove handles over, under, flat, unavailable, and clvPts", () => {
  assert.strictEqual(pb.classifyLineMove({ side: "over", openLine: 18.5, closeLine: 19.5 }), "toward");
  assert.strictEqual(pb.classifyLineMove({ side: "over", openLine: 18.5, closeLine: 17.5 }), "against");
  assert.strictEqual(pb.classifyLineMove({ side: "under", openLine: 18.5, closeLine: 17.5 }), "toward");
  assert.strictEqual(pb.classifyLineMove({ side: "under", openLine: 18.5, closeLine: 19.5 }), "against");
  assert.strictEqual(pb.classifyLineMove({ side: "over", openLine: 18.5, closeLine: 18.5 }), "flat");
  assert.strictEqual(pb.classifyLineMove({ side: "over", openLine: "", closeLine: 18.5 }), "unavailable");
  assert.strictEqual(pb.classifyLineMove({ side: "over", openLine: null, closeLine: 18.5 }), "unavailable");
  assert.strictEqual(pb.classifyLineMove({ clvPts: 0.5 }), "toward");
  assert.strictEqual(pb.classifyLineMove({ clvPts: -0.5 }), "against");
  assert.strictEqual(pb.classifyLineMove({ clvPts: 0 }), "flat");
});

test("summarizeLineMovement returns null rates when no moves exist (no fabrication)", () => {
  const s = pb.summarizeLineMovement({ moved_unavailable: 25 });
  assert.strictEqual(s.tracked_moves, 0);
  assert.strictEqual(s.decided_moves, 0);
  assert.strictEqual(s.moved_toward_pct, null);
  assert.strictEqual(s.moved_against_pct, null);
  assert.strictEqual(s.move_share, null);
  assert.strictEqual(s.clv_rate, null);
  assert.strictEqual(s.moved_unavailable, 25);
});

test("formatProofBarStatus obeys copy rules (no em/en dashes, no exclamation marks)", () => {
  const ev = pb.evaluateLane({ sport: "nba", lane: "REB UNDER", decided: 99, won: 55, lost: 44, units: -0.9, moved_toward: 3, moved_against: 31, moved_flat: 65 });
  const text = Object.values(ev.formatted).join(" ");
  assert.ok(!/[—–!]/.test(text), `Unexpected punctuation in formatted output: ${text}`);
});

test("generated data/nba/prop-shadow/report.json has 8 lanes, new proof bar, and consistent line movement totals", () => {
  const reportPath = path.resolve(__dirname, "..", "..", "data", "nba", "prop-shadow", "report.json");
  const raw = fs.readFileSync(reportPath, "utf8");
  assert.ok(!raw.includes("50+ decided"), "Old 50+ decided bar must not remain in report.json");
  assert.ok(!raw.includes("54%"), "Old 54% bar must not remain in report.json");

  const report = JSON.parse(raw);
  assert.strictEqual(report.proof_bar.min_graded, 200);
  assert.strictEqual(report.proof_bar.rolling_window, 200);
  assert.strictEqual(report.proof_bar.require_lynold_approval, true);
  assert.strictEqual(report.lanes.length, 8);

  for (const lane of report.lanes) {
    assert.strictEqual(lane.proof_bar, pb.PROOF_BAR.description);
    assert.strictEqual(lane.progress.target, 200);
    assert.strictEqual(lane.progress.current, lane.decided);
    const totalMoves = lane.moved_toward + lane.moved_against + lane.moved_flat + lane.moved_unavailable;
    assert.strictEqual(totalMoves, lane.decided + lane.pushed, `Move counts mismatch for ${lane.lane}`);
    assert.ok(lane.latest_200 && lane.latest_200.decided <= 200, `latest_200 invalid for ${lane.lane}`);
    assert.strictEqual(lane.ready_for_lynold, false, `No NBA lane currently meets bar (${lane.lane})`);
  }
});

console.log(`\n${passed} tests passed.`);
