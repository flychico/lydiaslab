#!/usr/bin/env node
"use strict";
const assert = require("assert");
const TD = require("../lib/nfl-td-calls");
const NBA = require("../lib/nba-prop-calls");

// --- NFL Anytime TD Official Calls ---
// 1. Accepts strong RZ player with +11.6 pts edge at -125
assert.strictEqual(
  TD.evaluate({ player: "Christian McCaffrey", chance: 0.672, price: -125, td_stats: { games: 10, rz_pg: 4.0, i10_pg: 2.1 } }).ok,
  true, "CMC -125 with +11.6 pts edge should pass"
);

// 2. Rejects heavy chalk past -150 cap (Derrick Henry -152)
assert.strictEqual(
  TD.evaluate({ player: "Derrick Henry", chance: 0.65, price: -152, td_stats: { games: 10, rz_pg: 3.5, i10_pg: 1.8 } }).ok,
  false, "-152 must be blocked by -150 juice cap"
);

// 3. Rejects demoted-backup longshot illusion (+1900)
assert.strictEqual(
  TD.evaluate({ player: "Emanuel Wilson", chance: 0.362, price: 1900, td_stats: { games: 8, rz_pg: 2.6, i10_pg: 1.7 } }).ok,
  false, "+1900 must be blocked by +350 longshot guard"
);

// 4. Rejects negative or thin edge (< +3 pts)
assert.strictEqual(
  TD.evaluate({ player: "Thin Edge", chance: 0.54, price: -110, td_stats: { games: 10, rz_pg: 2.5, i10_pg: 1.0 } }).ok,
  false, "+1.6 pts edge must be rejected (< +3 pts)"
);

// 5. Rejects low red-zone volume & low sample
assert.strictEqual(
  TD.evaluate({ player: "Deep Threat", chance: 0.40, price: 200, td_stats: { games: 10, rz_pg: 0.3, i10_pg: 0.1 } }).ok,
  false, "low red-zone volume must be rejected"
);
assert.strictEqual(
  TD.evaluate({ player: "Small Sample", chance: 0.45, price: 150, td_stats: { games: 2, rz_pg: 2.0, i10_pg: 1.0 } }).ok,
  false, "< 3 GP must be rejected"
);

// 6. selectDay caps at Top 3 ranked by edge * chance
const tdSelected = TD.selectDay([
  { player: "A", chance: 0.38, price: 200, td_stats: { games: 10, rz_pg: 3.0, i10_pg: 1.0 } },
  { player: "B", chance: 0.67, price: -125, td_stats: { games: 10, rz_pg: 4.0, i10_pg: 2.0 } },
  { player: "C", chance: 0.41, price: 200, td_stats: { games: 10, rz_pg: 2.0, i10_pg: 1.2 } },
  { player: "D", chance: 0.37, price: 270, td_stats: { games: 10, rz_pg: 1.4, i10_pg: 0.8 } },
]);
assert.strictEqual(tdSelected.length, 3, "NFL TD must cap at 3 per day");
assert.strictEqual(tdSelected[0].player, "B", "highest edge*chance should rank #1");

// --- NBA Player Prop Official Calls ---
const basePlayer = {
  id: "101", player: "Victor Wembanyama", team: "SA", opp: "BOS", home: true,
  game_id: "g1", tip_utc: "2026-12-01T01:00:00Z", status: "", minutes: 33, games: 12,
  markets: {
    reb: { proj: 12.6, line: 11.5, line_move: 0, over_odds: -115, under_odds: -115, sd: 2.8 },
    pts: { proj: 26.0, line: 22.5, line_move: 0, over_odds: -110, under_odds: -110, sd: 6.2 },
    pra: { proj: 42.0, line: 38.5, line_move: 0, over_odds: -110, under_odds: -110, sd: 8.5 },
  }
};

// 1. Accepts clean REB call
assert.strictEqual(NBA.evaluate(basePlayer, "reb").ok, true, "clean REB call should pass");

// 2. Rejects non-eligible research-only market (PTS/AST)
assert.strictEqual(NBA.evaluate(basePlayer, "pts").ok, false, "PTS is research-only by default");

// 3. Rejects heavy juice past -135 cap
const juiced = { ...basePlayer, markets: { reb: { ...basePlayer.markets.reb, over_odds: -145 } } };
assert.strictEqual(NBA.evaluate(juiced, "reb").ok, false, "-145 must be blocked by -135 cap");

// 4. Rejects same-market steam against Leo's side
const steamed = {
  ...basePlayer,
  markets: { reb: { proj: 7.0, line: 8.5, line_move: 1.5, over_odds: -115, under_odds: -115, sd: 2.5 } }
};
const steamEv = NBA.evaluate(steamed, "reb");
assert.strictEqual(steamEv.ok, false, "line move +1.5 against Under must be blocked");
assert.strictEqual(steamEv.steam_blocked, true);

// 5. Rejects cross-market injury-spike steam (PRA jumped +2.0 while betting REB Under)
const crossSteamed = {
  ...basePlayer,
  markets: {
    reb: { proj: 6.8, line: 8.5, line_move: 0, over_odds: -115, under_odds: -115, sd: 2.5 },
    pra: { proj: 20.0, line: 25.5, line_move: 2.0, over_odds: -110, under_odds: -110, sd: 8.0 }
  }
};
assert.strictEqual(NBA.evaluate(crossSteamed, "reb").ok, false, "cross-market PRA +2.0 steam must block Under");

// 6. Rejects DTD / injured / low minutes / low GP
assert.strictEqual(NBA.evaluate({ ...basePlayer, status: "Day-To-Day" }, "reb").ok, false);
assert.strictEqual(NBA.evaluate({ ...basePlayer, minutes: 18 }, "reb").ok, false);
assert.strictEqual(NBA.evaluate({ ...basePlayer, games: 4 }, "reb").ok, false);

// 7. selectSlate caps at Top 3 per night and max 1 per player
const slate = [1, 2, 3, 4].map(i => ({
  ...basePlayer,
  id: String(i),
  player: `Player ${i}`,
  markets: { reb: { proj: 11.5 + i * 0.6, line: 10.5, line_move: 0, over_odds: -115, under_odds: -115, sd: 2.5 } }
}));
const nbaSelected = NBA.selectSlate(slate);
assert.strictEqual(nbaSelected.length, 3, "NBA props must cap at 3 per night");
assert.strictEqual(nbaSelected[0].player, "Player 4", "largest model edge ranks #1");

console.log("test-prop-official-calls: all assertions passed");
