"use strict";
// Test leans (Lynold, 2026-12-26) are saved, shown and graded, and must never become official calls, posts or emails.
const assert = require("assert"), fs = require("fs"), path = require("path"), vm = require("vm");
const root = path.join(__dirname, "../..");
const read = f => fs.readFileSync(path.join(root, f), "utf8");
const T = require("../build-test-leans"), LAB = require("../build-member-lab"), REC = require("../lib/nfl-rec-calls");

// 1. Only these scripts may read the test ledger (lib/email-theme.js approved by Lynold 2026-12-28; build-nba-player-pages.js added in a7685834; build-nba-line-moves.js approved 2027-01-01 for Member Lab line-move telemetry).
const ALLOWED = new Set(["build-test-leans.js", "build-member-lab.js", "build-nba-line-moves.js", "build-nba-player-pages.js", "build-nfl-rec-page.js", "build-nba-prop-picks.js", "build-nfl-rec-picks.js", "build-nfl-lean-picks.js", "lib/email-theme.js", "test/test-test-leans.js", "test/test-nba-line-moves.js"]);
(function walk(d) {
  for (const e of fs.readdirSync(path.join(root, "scripts", d), { withFileTypes: true })) {
    const rel = path.join(d, e.name);
    if (e.isDirectory()) { if (e.name !== "node_modules") walk(rel); }
    else if (e.name.endsWith(".js") && !ALLOWED.has(rel)) assert(!/test-leans/.test(read("scripts/" + rel)), `scripts/${rel} reads the test ledger`);
  }
})("");

// 2. Running the test mode writes no file.
const snap = () => ["data/nba/prop-picks", "data/nfl/rec-picks", "data/nfl/lean-picks"].map(d => fs.readdirSync(path.join(root, d)).map(f => f + fs.statSync(path.join(root, d, f)).mtimeMs).join()).join();
(async () => {
  const before = snap();
  const saved = JSON.parse(read("data/nba/test-leans/2026-12-26.json"));
  const d = require("../build-nba-prop-picks").build("2026-12-26", { test: { calls: saved.calls }, gradeOnly: true });
  await require("../build-nfl-rec-picks").build("2026-12-27", { test: { calls: [] } });
  assert.strictEqual(snap(), before, "test mode changed an official file");

  // 3. Dec 26 is the nine leans saved that morning, unchanged.
  assert.strictEqual(d.calls.length, 9);
  assert(saved.frozen_list && Date.parse(saved.saved_at) < Math.min(...saved.calls.map(c => Date.parse(c.tip_utc))));

  // 4. No back filling before the start dates; the official receiving gate stays shut.
  assert.strictEqual(await T.run("nfl", "2026-12-26"), null);
  assert.strictEqual(await T.run("nba", "2026-12-25"), null);
  const wr = { date: "2026-12-27", player: "A", depth: "WR1", projection: 80, line: 60.5, over_price: -110, games_played: 9 };
  assert.strictEqual(REC.selectDay([wr]).length, 0);
  assert.strictEqual(REC.selectDay([wr], null, { test: true }).length, 1);

  // 4b. Minutes check: a returning player whose projection needs more minutes than he has been getting is skipped.
  const RM = require("../build-nba-prop-picks").returnMinutesFlag, D = "2026-12-26";
  const boozer = [["2026-11-17", "X", 28], ["2026-11-19", "X", 27], ["2026-12-20", "X", 0], ["2026-12-21", "X", 20], ["2026-12-23", "X", 21]];
  assert(RM(boozer, 26.3, D), "Boozer, Dec 26");
  assert.strictEqual(RM(boozer, 23, D), null);                       // minutes in line with his return
  assert(RM(boozer.slice(0, 3), 26.3, D), "first game back");
  assert.strictEqual(RM([["2026-12-19", "X", 30], ["2026-12-21", "X", 20], ["2026-12-23", "X", 20]], 30, D), null); // never out
  assert.strictEqual(RM([["2026-11-19", "X", 27], ...[11, 13, 15, 17, 19, 21].map(x => ["2026-12-" + x, "X", 20])], 27, D), null); // sixth game back
  assert.strictEqual(RM([], 26, D), null);

  // 5. Line movement is counted from the lean's side.
  assert.strictEqual(T.clvOf({ side: "over", line: 6.5 }, 7.5), 1);
  assert.strictEqual(T.clvOf({ side: "under", line: 6.5 }, 7.5), -1);
  assert.strictEqual(T.clvOf({ side: "under", line: 6.5 }, null), null);

  // 6. What the card says.
  const win = {}; vm.runInNewContext(read("js/test-leans.js"), { window: win, WeakMap, Date });
  const s = win.LeoTestLeans.status, over = { side: "over", line: 6.5, tip_utc: "2099-01-01T00:00:00Z" };
  assert.strictEqual(s({ ...over, result: "W", actual: 8 }).text, "Won: finished with 8");
  assert.strictEqual(s({ ...over, result: "L", actual: 0 }).text, "Lost: finished with 0");
  assert.strictEqual(s({ ...over, line: 6, result: "P", actual: 6 }).text, "Push: finished with 6");
  assert.strictEqual(s({ ...over, result: "void", actual: null }).text, "Void: did not play");
  assert.strictEqual(s(over, { gameState: "in", actual: 7, clock: "3rd" }).cls, "won");
  assert.strictEqual(s({ ...over, side: "under" }, { gameState: "in", actual: 7, clock: "3rd" }).cls, "lost");
  assert.strictEqual(s({ ...over, tip_utc: "2020-01-01T00:00:00Z" }).text, "Started, waiting on the result");

  // 7. Free pages carry no running record of the test leans.
  assert(!/units|record\.json/.test(read("js/test-leans.js").replace(/\/\*[\s\S]*?\*\//, "")));

  // 8. The Lab counts them from the ledger, starting when the current picking rules did; earlier ones stay listed.
  const lane = LAB.buildTestLeanLane(root, "nba");
  const all = fs.readdirSync(path.join(root, "data/nba/test-leans")).filter(f => f.slice(0, 10) >= lane.since).flatMap(f => JSON.parse(read("data/nba/test-leans/" + f)).calls);
  assert.strictEqual(lane.won, all.filter(c => c.result === "W").length);
  assert.strictEqual(lane.lost, all.filter(c => c.result === "L").length);
  console.log("test leans: ok");
})().catch(e => { console.error(e); process.exit(1); });
