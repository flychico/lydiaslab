#!/usr/bin/env node
"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { buildMemberLab } = require("../build-member-lab");
const { MIN_GRADED_RESULTS, MLB_OFFSEASON_UNTIL, STATUS } = require("../lib/proof-bar");

const ROOT = path.resolve(__dirname, "..", "..");
let passed = 0;

function test(name, fn) {
  try {
    fn();
    passed++;
  } catch (err) {
    console.error(`FAIL: ${name}`);
    throw err;
  }
}

const labJsonPath = path.join(ROOT, "data/member-lab.json");
const labData = JSON.parse(fs.readFileSync(labJsonPath, "utf8"));
const nbaReport = JSON.parse(fs.readFileSync(path.join(ROOT, "data/nba/prop-shadow/report.json"), "utf8"));
const nflClv = JSON.parse(fs.readFileSync(path.join(ROOT, "data/nfl/clv.json"), "utf8"));

test("covers all 3 sports with 8 NBA, 8 NFL, 3 MLB and 2 nightly test lean lanes", () => {
  assert.strictEqual(labData.summary.total_lanes, 21);
  assert.strictEqual(labData.summary.by_sport.nba, 9);
  assert.strictEqual(labData.summary.by_sport.nfl, 9);
  assert.strictEqual(labData.summary.by_sport.mlb, 3);

  const sports = new Set(labData.lanes.map(l => l.sport));
  assert.deepStrictEqual([...sports].sort(), ["mlb", "nba", "nfl"]);
  assert.strictEqual(labData.proof_bar.min_graded, MIN_GRADED_RESULTS);
  assert.strictEqual(labData.proof_bar.mlb_offseason_until, MLB_OFFSEASON_UNTIL);
});

test("all 8 NBA lanes match data/nba/prop-shadow/report.json exactly", () => {
  const nbaLanes = labData.lanes.filter(l => l.sport === "nba" && l.id !== "nba-nightly-leans");
  assert.strictEqual(nbaLanes.length, 8);
  assert.strictEqual(nbaReport.lanes.length, 8);

  const byCode = new Map(nbaLanes.map(l => [l.lane, l]));
  for (const src of nbaReport.lanes) {
    const code = String(src.lane).toUpperCase();
    const got = byCode.get(code);
    assert.ok(got, `Missing NBA lane ${code}`);
    assert.strictEqual(got.decided, src.decided, `${code} decided mismatch`);
    assert.strictEqual(got.won, src.won, `${code} won mismatch`);
    assert.strictEqual(got.lost, src.lost, `${code} lost mismatch`);
    assert.strictEqual(got.pushed, src.pushed || 0, `${code} pushed mismatch`);
    assert.strictEqual(got.units, src.units, `${code} units mismatch`);
    assert.strictEqual(got.moved_toward, src.moved_toward, `${code} moved_toward mismatch`);
    assert.strictEqual(got.moved_against, src.moved_against, `${code} moved_against mismatch`);
    assert.strictEqual(got.moved_flat, src.moved_flat, `${code} moved_flat mismatch`);
    assert.strictEqual(got.move_share, src.move_share, `${code} move_share mismatch`);
    assert.strictEqual(got.progress.current, src.decided, `${code} progress mismatch`);
    assert.strictEqual(got.progress.target, 200);
    assert.strictEqual(got.proof_status, src.proof_status, `${code} proof_status mismatch`);
    assert.strictEqual(got.offseason, false);
  }
});

test("all 8 NFL lanes match data/nfl/clv.json records and units", () => {
  const nflLanes = labData.lanes.filter(l => l.sport === "nfl" && l.id !== "nfl-receiving-leans");
  assert.strictEqual(nflLanes.length, 8);

  const byCode = new Map(nflLanes.map(l => [l.lane, l]));
  const expectedMap = [
    ["MONEYLINE", nflClv.all_time.leo_picks],
    ["SPREAD", nflClv.all_time.spread],
    ["WR OVER", nflClv.all_time.by_segment["WR over"]],
    ["WR UNDER", nflClv.all_time.by_segment["WR under"]],
    ["RB OVER", nflClv.all_time.by_segment["RB over"]],
    ["RB UNDER", nflClv.all_time.by_segment["RB under"]],
    ["QB OVER", nflClv.all_time.by_segment["QB over"]],
    ["QB UNDER", nflClv.all_time.by_segment["QB under"]]
  ];

  for (const [code, src] of expectedMap) {
    const got = byCode.get(code);
    assert.ok(got, `Missing NFL lane ${code}`);
    // The count restarts with a lane's rules: earlier results plus counted results must still equal the full record.
    const b = got.before || { record: "0-0", units: 0 };
    const sum = (x, y) => { const p = x.split("-").map(Number), q = y.split("-").map(Number); return [0, 1, 2].map(i => (p[i] || 0) + (q[i] || 0)); };
    assert.deepStrictEqual(sum(b.record, got.record), sum(src.record, "0-0"), `${code} record mismatch`);
    assert.ok(Math.abs(b.units + got.units - src.units) < 0.02, `${code} units mismatch`);
    assert.strictEqual(got.progress.target, 200);
    assert.strictEqual(got.offseason, false);
  }

  // Verify proof-bar criteria flags match live metrics dynamically for every NFL lane
  for (const lane of nflLanes) {
    assert.strictEqual(lane.criteria.has_sample, lane.decided >= MIN_GRADED_RESULTS, `${lane.lane} has_sample`);
    assert.strictEqual(lane.criteria.has_positive_units, lane.units > 0, `${lane.lane} has_positive_units`);
    assert.strictEqual(lane.criteria.has_positive_line_move, lane.moved_toward > lane.moved_against, `${lane.lane} has_positive_line_move`);
    const expectedMeets = lane.decided >= MIN_GRADED_RESULTS && lane.units > 0 && lane.moved_toward > lane.moved_against;
    assert.strictEqual(lane.criteria.meets_bar, expectedMeets, `${lane.lane} meets_bar`);
    assert.strictEqual(
      lane.proof_status,
      expectedMeets ? STATUS.READY_FOR_LYNOLD : STATUS.PRIVATE_TEST,
      `${lane.lane} proof_status`
    );
    assert.strictEqual(lane.ready_for_lynold, expectedMeets, `${lane.lane} ready_for_lynold`);
  }
});

test("MLB offseason guard holds before Opening Day 2027 and lifts on 2027-03-25 without guard file", () => {
  const mlbLanes = labData.lanes.filter(l => l.sport === "mlb");
  assert.strictEqual(mlbLanes.length, 3);
  assert.strictEqual(labData.sports.mlb.offseason, true);
  for (const l of mlbLanes) {
    assert.strictEqual(l.offseason, true);
    assert.strictEqual(l.proof_status, STATUS.OFFSEASON);
    assert.strictEqual(l.status_label, "Offseason");
    assert.strictEqual(l.offseason_until, MLB_OFFSEASON_UNTIL);
    assert.strictEqual(l.progress.current, 0);
    assert.strictEqual(l.progress.target, 200);
  }

  // Simulate Opening Day 2027 with offseason file removed
  const openingDay = buildMemberLab({
    rootDir: ROOT,
    asOfDate: "2027-03-25",
    checkOffseasonFile: false
  });
  assert.strictEqual(openingDay.sports.mlb.offseason, false);
  const openMlb = openingDay.lanes.filter(l => l.sport === "mlb");
  assert.strictEqual(openMlb.length, 3);
  for (const l of openMlb) {
    assert.strictEqual(l.offseason, false);
    assert.strictEqual(l.proof_status, STATUS.PRIVATE_TEST);
  }
});

test("fresh buildMemberLab() matches saved data/member-lab.json lanes", () => {
  const fresh = buildMemberLab({ rootDir: ROOT });
  assert.deepStrictEqual(fresh.summary, labData.summary);
  assert.deepStrictEqual(fresh.lanes, labData.lanes);
});

test("copy rules pass on data/member-lab.json, member-hub/index.html, css/member-hub.css, and js/member-hub.js", () => {
  const filesToCheck = [
    "data/member-lab.json",
    "member-hub/index.html",
    "css/member-hub.css",
    "js/member-hub.js"
  ];
  const bannedWords = [/\block\b/i, /\blocked\b/i, /\btail\b/i, /\bride\b/i, /\btoo easy\b/i];
  const sportsbooks = [
    /\bdraftkings\b/i, /\bfanduel\b/i, /\bbetmgm\b/i, /\bcaesars\b/i,
    /\bespn\s*bet\b/i, /\bbet365\b/i, /\bpointsbet\b/i, /\bprizepicks\b/i, /\bunderdog\b/i
  ];

  for (const rel of filesToCheck) {
    const content = fs.readFileSync(path.join(ROOT, rel), "utf8");
    assert.strictEqual(content.includes("\u2014"), false, `${rel} contains em-dash`);
    assert.strictEqual(content.includes("\u2013"), false, `${rel} contains en-dash`);
    for (const re of sportsbooks) {
      assert.strictEqual(re.test(content), false, `${rel} mentions sportsbook ${re}`);
    }
    if (rel === "data/member-lab.json" || rel === "member-hub/index.html") {
      const stripped = rel.endsWith(".html")
        ? content.replace(/<!DOCTYPE[^>]*>/gi, "").replace(/<!--[\s\S]*?-->/g, "")
        : content;
      assert.strictEqual(stripped.includes("!"), false, `${rel} contains exclamation mark`);
      for (const re of bannedWords) {
        assert.strictEqual(re.test(stripped), false, `${rel} contains banned word ${re}`);
      }
    }
  }

  // Check user-facing strings in js/member-hub.js (excluding JS ! operators and CSS/HTML identifiers)
  const jsText = fs.readFileSync(path.join(ROOT, "js/member-hub.js"), "utf8");
  for (const re of bannedWords) {
    assert.strictEqual(re.test(jsText), false, `js/member-hub.js contains banned word ${re}`);
  }
});

console.log(`test-member-lab: ${passed} tests passed.`);
