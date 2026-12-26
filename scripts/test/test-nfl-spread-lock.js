"use strict";
// NFL Tuesday spread locks: when an injury report change removes a locked call (agreement rule games).
const assert = require("assert");
const fs = require("fs"), os = require("os"), path = require("path");
const SL = require("../lib/nfl-spread-lock");

const DATE = "2026-12-27";
function run({ side, line, tue, now, outChanged = true, date = DATE }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "spread-lock-"));
  try {
    const lock = {
      season: 2026, week: "16", games: {
        G: {
          matchup: "AAA @ HHH", away: "AAA", home: "HHH", date, status: "locked", side, line, margin: tue,
          away_qb: "A", home_qb: "H", away_out: "[]", home_out: "[]", read_at: "2026-12-22T14:00:00Z"
        }
      }
    };
    fs.mkdirSync(path.join(dir, "spread-locks"));
    fs.writeFileSync(SL.lockFile(dir, "16"), JSON.stringify(lock));
    const p = {
      game_id: "G", matchup: "AAA @ HHH", away: "AAA", home: "HHH", date, week: 16, kickoff: "13:00",
      exp_margin: now, spread_line: line, pick: now > 0 ? "HHH" : "AAA", away_qb: "A", home_qb: "H",
      away_out_beyond_qb: outChanged ? ["New Injury"] : [], home_out_beyond_qb: []
    };
    SL.apply(dir, [p], { now: Date.parse(date + "T06:00:00Z") });
    return p.spread_lock_status;
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

// Home call, line 6.5, Tuesday 6.7
assert.strictEqual(run({ side: "HHH", line: 6.5, tue: 6.7, now: 6.2 }), "locked", "small slip past the line keeps the call");
assert.strictEqual(run({ side: "HHH", line: 6.5, tue: 6.7, now: 5.5 }), "removed", "a full point past the line removes it");
assert.strictEqual(run({ side: "HHH", line: 3, tue: 6, now: 4.5 }), "removed", "1.5 points from Tuesday removes it");
assert.strictEqual(run({ side: "HHH", line: 6.5, tue: 6.7, now: 5.0, outChanged: false }), "locked", "no injury change, no removal");
// Away call, line 6.5, Tuesday 6
assert.strictEqual(run({ side: "AAA", line: 6.5, tue: 6, now: 6.9 }), "locked", "small slip keeps the away call");
assert.strictEqual(run({ side: "AAA", line: 6.5, tue: 6, now: 7.5 }), "removed", "a full point past the line removes the away call");
// Winner flips: only when Leo had the locked side winning on Tuesday
assert.strictEqual(run({ side: "HHH", line: -0.5, tue: 0.4, now: -0.6 }), "removed", "a real winner flip removes the call");
assert.strictEqual(run({ side: "HHH", line: -3, tue: -2.2, now: -2.4 }), "locked", "a home underdog Leo never had winning is not a flip");
// Games before the agreement rule keep the old test
assert.strictEqual(run({ side: "HHH", line: 6.5, tue: 6.7, now: 6.2, date: "2026-12-02" }), "removed", "before 2026-12-03 any cross removes it");
console.log("nfl-spread-lock: all passed");
