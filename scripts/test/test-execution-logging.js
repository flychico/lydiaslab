"use strict";
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const {
  americanToDecimal,
  decimalToAmerican,
  summarizeAmericanPrices,
  appendPreTipInjurySnapshot
} = require("../lib/execution-odds");

// 1. All-negative American odds
const s1 = summarizeAmericanPrices([-120, -110, -105]);
assert.strictEqual(s1.best, -105);
assert.strictEqual(s1.median, -110);
assert.strictEqual(s1.worst, -120);
assert.strictEqual(s1.books, 3);

// 2. Mixed negative/positive boundary (must NEVER invent invalid odds in (-100, +100))
const s2 = summarizeAmericanPrices([-105, 105]);
assert.strictEqual(s2.best, 105);
assert.strictEqual(s2.worst, -105);
assert.ok(s2.median <= -100 || s2.median >= 100, `invalid median odds: ${s2.median}`);
assert.ok(americanToDecimal(s2.best) >= americanToDecimal(s2.median));
assert.ok(americanToDecimal(s2.median) >= americanToDecimal(s2.worst));

// 3. Positive underdog odds (e.g. Anytime TD)
const s3 = summarizeAmericanPrices([180, 210, 240, 260]);
assert.strictEqual(s3.best, 260);
assert.strictEqual(s3.median, 225);
assert.strictEqual(s3.worst, 180);
assert.strictEqual(s3.books, 4);

// 4. Null / invalid inputs safely filtered
const s4 = summarizeAmericanPrices([null, undefined, NaN, 50, -115]);
assert.strictEqual(s4.best, -115);
assert.strictEqual(s4.median, -115);
assert.strictEqual(s4.worst, -115);
assert.strictEqual(s4.books, 1);
assert.strictEqual(decimalToAmerican(1.0), null);

// 5. Strictly pre-tip injury snapshot archival + deduplication
const tmpFile = path.join(os.tmpdir(), `leo-inj-snap-test-${Date.now()}.jsonl`);
try {
  const games = [
    { game_id: "g_started", state: "in",  tip_utc: "2026-12-12T00:00:00Z", away: "BOS", home: "NYK" },
    { game_id: "g_past",    state: "pre", tip_utc: "2026-12-12T01:00:00Z", away: "MIA", home: "ORL" },
    { game_id: "g_future",  state: "pre", tip_utc: "2026-12-12T03:00:00Z", away: "LAL", home: "PHX" }
  ];
  const injuries = [
    { id: "1", name: "Started Player", team: "BOS", status: "Out" },
    { id: "2", name: "PreTip Star",    team: "LAL", status: "Questionable" },
    { id: "3", name: "Other Team",     team: "DAL", status: "Out" }
  ];

  const r1 = appendPreTipInjurySnapshot(tmpFile, {
    capturedAt: "2026-12-12T02:00:00Z",
    date: "2026-12-11",
    injuriesAsOf: "2026-12-12T01:55:00Z",
    games,
    injuries
  });
  assert.strictEqual(r1.appended, true);
  assert.strictEqual(r1.games, 1); // ONLY g_future
  assert.strictEqual(r1.injuries, 1); // ONLY PreTip Star

  // Identical second run must deduplicate
  const r2 = appendPreTipInjurySnapshot(tmpFile, {
    capturedAt: "2026-12-12T02:15:00Z",
    date: "2026-12-11",
    injuriesAsOf: "2026-12-12T02:10:00Z",
    games,
    injuries
  });
  assert.strictEqual(r2.appended, false);
  assert.strictEqual(r2.reason, "unchanged");

  // Status update must append a second line
  const r3 = appendPreTipInjurySnapshot(tmpFile, {
    capturedAt: "2026-12-12T02:30:00Z",
    date: "2026-12-11",
    injuriesAsOf: "2026-12-12T02:25:00Z",
    games,
    injuries: [{ id: "2", name: "PreTip Star", team: "LAL", status: "Out" }]
  });
  assert.strictEqual(r3.appended, true);

  const lines = fs.readFileSync(tmpFile, "utf8").trim().split("\n").map(l => JSON.parse(l));
  assert.strictEqual(lines.length, 2);
  assert.strictEqual(lines[0].games[0].game_id, "g_future");
  assert.strictEqual(lines[0].injuries[0].status, "Questionable");
  assert.strictEqual(lines[1].injuries[0].status, "Out");

  // Post-tip run must append nothing
  const r4 = appendPreTipInjurySnapshot(tmpFile, {
    capturedAt: "2026-12-12T03:05:00Z",
    date: "2026-12-11",
    games,
    injuries
  });
  assert.strictEqual(r4.appended, false);
  assert.strictEqual(r4.reason, "no_pretip_games");
} finally {
  if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
}

console.log("test-execution-logging: all assertions passed");
