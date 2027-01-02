"use strict";
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const root = path.join(__dirname, "../..");
const G = require("../lib/prop-line-guard");
const LM = require("../build-nba-line-moves");

// 1. playableTo() exact edge cases (Over & Under)
assert.deepStrictEqual(G.playableTo("over", 8.5, 10.2), { line: 9.5, exactOnly: false, text: "Play up to 9.5" });
assert.deepStrictEqual(G.playableTo("over", 8.5, 9.3), { line: 8.5, exactOnly: true, text: "At 8.5 only" });
assert.deepStrictEqual(G.playableTo("over", 8.5, 10.0), { line: 9.5, exactOnly: false, text: "Play up to 9.5" });
assert.deepStrictEqual(G.playableTo("under", 9.5, 7.8), { line: 8.5, exactOnly: false, text: "Play down to 8.5" });
assert.deepStrictEqual(G.playableTo("under", 6.5, 5.8), { line: 6.5, exactOnly: true, text: "At 6.5 only" });
assert.strictEqual(G.playableTo("over", null, 10.2), null);

// 2. lineMoveStatus() pre-tip triggers
const futureTip = "2099-01-01T00:00:00.000Z";
const simons = { side: "over", line: 8.5, proj: 10.2, close_line: 11.5, tip_utc: futureTip, result: null };
const mvPast = G.lineMoveStatus(simons);
assert(mvPast && mvPast.code === "past_proj" && mvPast.tone === "warn", "Simons 8.5->11.5 vs 10.2 must flag past_proj");

const revSteam = { side: "over", line: 8.5, proj: 10.2, close_line: 7.5, tip_utc: futureTip, result: null };
const mvRev = G.lineMoveStatus(revSteam);
assert(mvRev && mvRev.code === "reverse_steam" && mvRev.tone === "danger", "8.5->7.5 on Over must flag reverse_steam");

const towardOk = { side: "over", line: 8.5, proj: 10.2, close_line: 9.5, tip_utc: futureTip, result: null };
const mvOk = G.lineMoveStatus(towardOk);
assert(mvOk && mvOk.code === "steam_toward" && mvOk.tone === "good", "8.5->9.5 vs 10.2 must flag steam_toward");

const flat = { side: "over", line: 8.5, proj: 10.2, close_line: 8.5, tip_utc: futureTip, result: null };
assert.strictEqual(G.lineMoveStatus(flat), null, "Flat line must return null");

const started = { ...simons, tip_utc: "2020-01-01T00:00:00.000Z" };
assert.strictEqual(G.lineMoveStatus(started), null, "Started game must not show pre-tip warning");

const graded = { ...simons, result: "L" };
assert.strictEqual(G.lineMoveStatus(graded), null, "Graded lean must not show pre-tip warning");

// 3. Browser js/test-leans.js parity with prop-line-guard.js
const win = {};
vm.runInNewContext(fs.readFileSync(path.join(root, "js/test-leans.js"), "utf8"), { window: win, WeakMap, Date });
assert.strictEqual(win.LeoTestLeans.playableTo("over", 8.5, 10.2).text, "Play up to 9.5");
assert.strictEqual(win.LeoTestLeans.lineMoveStatus(simons).code, "past_proj");
assert.strictEqual(win.LeoTestLeans.lineMoveStatus(revSteam).code, "reverse_steam");

// 4. build-nba-line-moves.js report structure & real data sanity
const report = LM.buildReport();
assert(report.totals.market_props > 1000, "Expected >1000 graded market props");
assert(report.totals.leo_graded_leans > 100, "Expected >100 graded Leo leans");
assert(report.leo_rollups.toward_all.win_pct > report.leo_rollups.against_all.win_pct, "Steam toward should outperform steam against");
assert(Array.isArray(report.market_open_vs_close) && report.market_open_vs_close.length === 6);
assert(report.execution_window && report.execution_window.n > 0);

console.log("nba line-moves & prop-line-guard: ok");
