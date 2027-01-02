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

// 6. selectDay date-gating: Nov 30 keeps legacy price-gap rule; Dec 3+ (TOP3_FROM) picks Leo's top 3 by chance at any price
const tdSample = [
  { player: "Tetairoa McMillan", chance: 0.357, price: 210, td_stats: { games: 10, rz_pg: 1.5, i10_pg: 0.7 } },
  { player: "Bucky Irving", chance: 0.599, price: -135, td_stats: { games: 10, rz_pg: 3.0, i10_pg: 1.5 } },
  { player: "Chuba Hubbard", chance: 0.565, price: 100, td_stats: { games: 10, rz_pg: 2.5, i10_pg: 1.2 } },
  { player: "Emeka Egbuka", chance: 0.370, price: 185, td_stats: { games: 10, rz_pg: 1.4, i10_pg: 0.6 } },
  { player: "Sidelined Star", chance: 0.800, price: -200, sidelined: true, td_stats: { games: 10, rz_pg: 4.0, i10_pg: 2.0 } },
];
const tdLegacy = TD.selectDay(tdSample, 3, "2026-11-30");
assert.deepStrictEqual(tdLegacy.map(x => x.player), ["Chuba Hubbard", "Tetairoa McMillan"], "Nov 30 keeps legacy price-gap rule");

const tdTop3 = TD.selectDay(tdSample, 3, "2026-12-03");
assert.deepStrictEqual(tdTop3.map(x => x.player), ["Bucky Irving", "Chuba Hubbard", "Emeka Egbuka"], "Dec 3+ selects Leo's top 3 active scorers by chance");

const tdChalk = TD.selectDay([
  { player: "Heavy Chalk", chance: 0.72, price: -210 },
  { player: "Second", chance: 0.61, price: -140 },
  { player: "Third", chance: 0.55, price: 110 },
  { player: "Fourth", chance: 0.48, price: 145 },
], 3, "2026-12-03");
assert.strictEqual(tdChalk.length, 3, "NFL TD must cap at 3 per day");
assert.strictEqual(tdChalk[0].player, "Heavy Chalk", "Dec 3-5 allows any price and ranks by chance");
assert.strictEqual(TD.summaryFor("2026-11-30"), TD.RULE_SUMMARY_GAP);
assert.strictEqual(TD.summaryFor("2026-12-03"), TD.RULE_SUMMARY_TOP3_ANY);
assert.strictEqual(TD.summaryFor("2026-12-06"), TD.RULE_SUMMARY_TOP3_CAP);
assert.strictEqual(TD.summaryFor("2026-12-08"), TD.RULE_SUMMARY);

// 7. Dec 6-7 (TOP3_CAP_FROM): rejects heavy chalk past -180 (e.g. -425 Gibbs, -230 CMC) and > +350 longshots
const tdCapped = TD.selectDay([
  { player: "Jahmyr Gibbs", chance: 0.72, price: -425 },
  { player: "James Cook", chance: 0.67, price: -165 },
  { player: "Christian McCaffrey", chance: 0.666, price: -230 },
  { player: "Chuba Hubbard", chance: 0.624, price: -117 },
  { player: "D'Andre Swift", chance: 0.575, price: 110 },
  { player: "Ghost Longshot", chance: 0.60, price: 500 },
], 3, "2026-12-06");
assert.deepStrictEqual(
  tdCapped.map(x => x.player),
  ["James Cook", "Chuba Hubbard", "D'Andre Swift"],
  "Dec 6-7 must reject -425/-230 heavy chalk and +500 longshots, keeping top 3 priced -180 to +350"
);

// 8. Dec 8+ (EDGE_GATE_FROM): requires 35%+ chance, -180 to +350, AND +3% to +12% edge over market implied
assert.strictEqual(TD.EDGE_GATE_FROM, "2026-12-08");
const tdEdgeGated = TD.selectDay([
  { player: "Kenneth Walker III", chance: 0.603, price: -125 }, // implied 55.6%, edge +4.7% -> PASS
  { player: "Kyren Williams", chance: 0.529, price: 155 },      // implied 39.2%, edge +13.7% -> TRAP CAP BLOCKED
  { player: "Blake Corum", chance: 0.352, price: -115 },        // implied 53.5%, edge -18.3% -> NEGATIVE EDGE BLOCKED
  { player: "CeeDee Lamb", chance: 0.491, price: 120 },         // implied 45.5%, edge +3.6% -> PASS
  { player: "Emanuel Wilson", chance: 0.430, price: 350 },      // implied 22.2%, edge +20.8% -> TRAP CAP BLOCKED
  { player: "Low Chance Guy", chance: 0.310, price: 300 },      // < 35% chance -> BLOCKED
], 3, "2026-12-08");
assert.deepStrictEqual(
  tdEdgeGated.map(x => x.player),
  ["Kenneth Walker III", "CeeDee Lamb"],
  "Dec 8+ must keep only 35%+ scorers with +3% to +12% edge and skip negative-edge / >+12% trap picks"
);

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

// 1. Accepts clean REB, PTS, and AST calls (effective 2026-12-01)
assert.strictEqual(NBA.evaluate(basePlayer, "reb").ok, true, "clean REB call should pass");
assert.strictEqual(NBA.evaluate(basePlayer, "pts").ok, true, "clean PTS call (gap 3.5 >= 2.0) should pass");

// 2. Rejects non-eligible research-only market (PRA) and small PTS gap (< 2.0)
assert.strictEqual(NBA.evaluate(basePlayer, "pra").ok, false, "PRA is research-only by default");
const smallPts = { ...basePlayer, markets: { pts: { proj: 24.0, line: 22.5, line_move: 0, over_odds: -110, under_odds: -110, sd: 6.2 } } };
assert.strictEqual(NBA.evaluate(smallPts, "pts").ok, false, "PTS gap 1.5 must be rejected (< 2.0)");
assert.deepStrictEqual(NBA.eligibleMarketsFor("2026-11-30"), ["reb"], "Nov 30 keeps legacy REB-only rule");
assert.deepStrictEqual(NBA.eligibleMarketsFor("2026-12-01"), ["pts", "reb", "ast"], "Dec 1+ enables PTS/REB/AST");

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

// 7. selectSlate caps at Top 5 per night and max 1 per player
const slate = [1, 2, 3, 4, 5, 6].map(i => ({
  ...basePlayer,
  id: String(i),
  player: `Player ${i}`,
  markets: { reb: { proj: 11.5 + i * 0.4, line: 10.5, line_move: 0, over_odds: -115, under_odds: -115, sd: 2.5 } }
}));
const nbaSelected = NBA.selectSlate(slate);
assert.strictEqual(nbaSelected.length, 5, "NBA props must cap at 5 per night");
assert.strictEqual(nbaSelected[0].player, "Player 6", "largest model edge ranks #1");

// 7b. Candidate B (effective Monday 2026-12-14): UNDERs only + max edge <= +20% trap cap
assert.strictEqual(NBA.CANDIDATE_B_FROM, "2026-12-14");
assert.strictEqual(NBA.evaluate(basePlayer, "reb", { date: "2026-12-13" }).ok, true, "pre-Dec-14 Over still allowed");
assert.strictEqual(NBA.evaluate(basePlayer, "reb", { date: "2026-12-14" }).ok, false, "Candidate B blocks Over from 2026-12-14");
const cleanUnder = {
  ...basePlayer,
  markets: { reb: { proj: 9.0, line: 10.5, line_move: 0, over_odds: -115, under_odds: -110, sd: 2.8 } }
};
const cleanUnderEv = NBA.evaluate(cleanUnder, "reb", { date: "2026-12-14" });
assert.strictEqual(cleanUnderEv.ok, true, "Candidate B allows clean Under (+5%..+20% edge)");
assert.strictEqual(cleanUnderEv.side, "under");
const trapUnder = {
  ...basePlayer,
  markets: { reb: { proj: 5.5, line: 10.5, line_move: 0, over_odds: -115, under_odds: -110, sd: 2.8 } }
};
assert.strictEqual(NBA.evaluate(trapUnder, "reb", { date: "2026-12-13" }).ok, true, "pre-Dec-14 >20% edge Under still allowed");
assert.strictEqual(NBA.evaluate(trapUnder, "reb", { date: "2026-12-14" }).ok, false, "Candidate B blocks >20% edge trap from 2026-12-14");

// 8. Heavy-Juice Fade separate tracker (effective 2026-12-05)
assert.strictEqual(NBA.JUICE_FADE_FROM, "2026-12-05");
const fadeOkPlayer = {
  ...basePlayer,
  id: "99",
  player: "Fade Guard",
  markets: { ast: { proj: 5.2, line: 5.5, line_move: 0, over_odds: -145, under_odds: 112, sd: 2.0 } }
};
const jfEv = NBA.evaluateJuiceFade(fadeOkPlayer, "ast");
assert.strictEqual(jfEv.ok, true, "Over -145 / Under +112 with Leo favoring Under (56% vs 47%) must pass Juice Fade");
assert.strictEqual(jfEv.side, "under");
assert.strictEqual(jfEv.juicedSide, "over");
assert.strictEqual(jfEv.juicedPrice, -145);
assert.strictEqual(jfEv.price, 112);

// Rejects when opposite side is NOT heavily juiced (-125)
const mildJuice = { ...fadeOkPlayer, markets: { ast: { ...fadeOkPlayer.markets.ast, over_odds: -125, under_odds: 100 } } };
assert.strictEqual(NBA.evaluateJuiceFade(mildJuice, "ast").ok, false, "-125 is not heavy enough (need <= -135)");

// Rejects when Leo favors the juiced side (model_p < 50% on our fade side)
const leoAgreesWithJuice = { ...fadeOkPlayer, markets: { ast: { ...fadeOkPlayer.markets.ast, proj: 6.2 } } };
assert.strictEqual(NBA.evaluateJuiceFade(leoAgreesWithJuice, "ast").ok, false, "must reject when Leo favors the juiced Over");

// selectJuiceFadeSlate excludes Official Calls (excludeKeys) and caps at 3/night
const jfExclude = NBA.selectJuiceFadeSlate([fadeOkPlayer], { excludeKeys: new Set(["99|ast"]) });
assert.strictEqual(jfExclude.length, 0, "must exclude player|market already locked as Official Call");
const jfMany = [1, 2, 3, 4].map(i => ({ ...fadeOkPlayer, id: String(200 + i), player: `Fade ${i}` }));
assert.strictEqual(NBA.selectJuiceFadeSlate(jfMany).length, 3, "Heavy-Juice Fade must cap at 3 per night");

// --- NBA Moneyline Picks (effective 2026-12-01: 65%+ / better than -230 / all days) ---
const ML = require("../lib/nba-picks");
assert.strictEqual(ML.pickProbFor("2026-11-30"), 0.60);
assert.strictEqual(ML.pickProbFor("2026-12-01"), 0.65);
assert.strictEqual(ML.priceLimitFor("2026-11-30"), -165);
assert.strictEqual(ML.priceLimitFor("2026-12-01"), -230);
assert.strictEqual(ML.noPickDay("2026-11-30"), true, "Nov 30 Monday stays paused historically");
assert.strictEqual(ML.noPickDay("2026-12-07"), false, "Dec 7 Monday is active (Monday ban lifted)");
// 63% is now a pass from Dec 1
assert.strictEqual(ML.pick({ p_home: 0.63, home_ml: -150, away_ml: 130, home: "CHA", away: "WSH", date: "2026-12-01" }), null);
// 66% at -195 on Dec 2 (under Dec 1-2 rule) is a valid Leo Pick; from Dec 3+ v3 Value ML requires -180 to +180 & +3% edge
const dec2Pick = ML.pick({ p_home: 0.66, home_ml: -195, away_ml: 165, home: "CHA", away: "WSH", date: "2026-12-02" });
assert.strictEqual(dec2Pick && dec2Pick.ok, true, "66% at -195 on Dec 2 must qualify");
// Historical Dec 3 v3 stays untouched (49.5% at +150 was graded as a Leo Pick on Dec 3)
const dec3Dog = ML.pick({ p_home: 0.495, home_ml: 150, away_ml: -179, home: "CHI", away: "CLE", date: "2026-12-03" });
assert.strictEqual(dec3Dog && dec3Dog.ok, true, "Dec 3 historical v3 dog remains untouched");
assert.strictEqual(ML.lottoPick({ p_home: 0.495, home_ml: 150, away_ml: -179, home: "CHI", away: "CLE", date: "2026-12-03" }), null, "Lotto tracker starts Dec 4, not Dec 3");
// From Dec 4+ (RULE_LOTTO_FROM): <=50% value dog is a Lotto play (NOT an Official Leo Pick)
assert.strictEqual(ML.RULE_LOTTO_FROM, "2026-12-04");
const dec4Lotto = ML.pick({ p_home: 0.495, home_ml: 150, away_ml: -179, home: "CHI", away: "CLE", date: "2026-12-04" });
assert.strictEqual(dec4Lotto && dec4Lotto.ok, false, "49.5% dog at +150 on Dec 4 must NOT be an Official Leo Pick");
assert.strictEqual(dec4Lotto && dec4Lotto.lotto, true, "49.5% dog at +150 on Dec 4 must be flagged lotto: true");
const dec4LottoDirect = ML.lottoPick({ p_home: 0.495, home_ml: 150, away_ml: -179, home: "CHI", away: "CLE", date: "2026-12-04" });
assert.strictEqual(dec4LottoDirect && dec4LottoDirect.ok && dec4LottoDirect.team === "CHI", true, "lottoPick() captures CHI +150 on Dec 4");
const dec4Tossup = ML.pick({ p_home: 0.50, home_ml: 135, away_ml: -160, home: "CHI", away: "CLE", date: "2026-12-07" });
assert.strictEqual(dec4Tossup && dec4Tossup.ok, false, "50/50 bet must NOT be an Official Leo Pick");
assert.strictEqual(dec4Tossup && dec4Tossup.lotto, true, "50/50 value dog at +135 routes to Lotto");
// Favored underdog (>50% win prob + plus money) DOES qualify as an Official Leo Pick!
const dec4FavDog = ML.pick({ p_home: 0.52, home_ml: 120, away_ml: -145, home: "ATL", away: "PHI", date: "2026-12-04" });
assert.strictEqual(dec4FavDog && dec4FavDog.ok && dec4FavDog.team === "ATL", true, "52% favored dog at +120 must qualify as Official Leo Pick");
assert.strictEqual(ML.lottoPick({ p_home: 0.52, home_ml: 120, away_ml: -145, home: "ATL", away: "PHI", date: "2026-12-04" }), null, "52% favored dog is not a Lotto");
// Value favorite (>50% + +3% edge within -180 cap) qualifies as Official Leo Pick
const dec4Fav = ML.pick({ p_home: 0.65, home_ml: -160, away_ml: 135, home: "BOS", away: "DET", date: "2026-12-04" });
assert.strictEqual(dec4Fav && dec4Fav.ok && dec4Fav.team === "BOS", true, "65% favorite at -160 (+3.5% edge) qualifies on Dec 4");
// Value Dog / Lotto retired after 2026-12-08 (Option A): Dec 8 archive stays intact, Dec 9+ returns null / Pass
assert.strictEqual(ML.RULE_LOTTO_UNTIL, "2026-12-08");
assert.strictEqual(ML.isLottoRule("2026-12-08"), true, "Dec 8 stays in historical Lotto archive window");
assert.strictEqual(ML.isLottoRule("2026-12-09"), false, "Dec 9 retires Lotto completely");
const dec8Lotto = ML.lottoPick({ p_home: 0.441, home_ml: 165, away_ml: -198, home: "ATL", away: "BOS", date: "2026-12-08" });
assert.strictEqual(dec8Lotto && dec8Lotto.ok && dec8Lotto.team === "ATL", true, "Dec 8 historical Lotto remains intact in archive");
assert.strictEqual(ML.lottoPick({ p_home: 0.441, home_ml: 165, away_ml: -198, home: "ATL", away: "BOS", date: "2026-12-09" }), null, "Dec 9+ lottoPick must return null");
assert.strictEqual(ML.pick({ p_home: 0.441, home_ml: 165, away_ml: -198, home: "ATL", away: "BOS", date: "2026-12-09" }), null, "Dec 9+ BOS 56% / ATL +165 must be a clean Pass (never recommends ATL against Leo favorite)");
// 68% at -235 is still blocked by -230 cap on Dec 1
const chalk = ML.pick({ p_home: 0.68, home_ml: -235, away_ml: 195, home: "BOS", away: "WSH", date: "2026-12-01" });
assert.strictEqual(chalk && chalk.ok, false, "-235 must be blocked by -230 cap");

// --- NBA-H43 Day-to-Day Injury Weight (B2B + played yesterday) ---
const NM = require("../lib/nba-model");
assert.strictEqual(NM.statusWeight("day-to-day", { b2b: false, minYest: 0 }), 0.37, "normal rest DTD = 0.37");
assert.strictEqual(NM.statusWeight("day-to-day", { b2b: false, minYest: 34 }), 0.37, "non-B2B DTD ignores minYest = 0.37");
assert.strictEqual(NM.statusWeight("day-to-day", { b2b: true, minYest: 0 }), 0.45, "B2B + did not play yesterday = 0.45");
assert.strictEqual(NM.statusWeight("day-to-day", { b2b: true, minYest: 28 }), 0.65, "B2B + played yesterday = 0.65");
assert.strictEqual(NM.statusWeight("out", { b2b: false, minYest: 0 }), 1, "out stays 1");
assert.strictEqual(NM.statusWeight("doubtful", { b2b: true, minYest: 30 }), 0.75, "doubtful stays 0.75");

// --- NFL WR1 / WR2 Receiving Yards Official Calls (effective 2026-12-06) ---
const REC = require("../lib/nfl-rec-calls");
assert.strictEqual(REC.OFFICIAL_FROM, "2026-12-06");
assert.strictEqual(REC.evaluate({ depth: "WR1", projection: 78, line: 64.5, over_price: -112, under_price: -110, games_played: 10 }).ok, true, "WR1 +13.5 yd Over qualifies");
assert.strictEqual(REC.evaluate({ depth: "WR2", projection: 34, line: 47.5, over_price: -110, under_price: -115, games_played: 8 }).side, "under", "WR2 -13.5 yd Under qualifies");
assert.strictEqual(REC.evaluate({ depth: "WR3", projection: 45, line: 28.5, over_price: -110, under_price: -110, games_played: 10 }).ok, false, "WR3 must be rejected");
assert.strictEqual(REC.evaluate({ depth: "WR1", projection: 73, line: 64.5, over_price: -110, under_price: -110, games_played: 10 }).ok, false, "8.5 yd gap under 10 yd floor");
assert.strictEqual(REC.evaluate({ depth: "WR1", projection: 99, line: 64.5, over_price: -110, under_price: -110, games_played: 10 }).ok, false, "34.5 yd gap past 30 yd trap cap");
assert.strictEqual(REC.evaluate({ depth: "WR1", projection: 78, line: 64.5, over_price: -140, under_price: 110, games_played: 10 }).ok, false, "-140 past -135 price cap");
assert.strictEqual(REC.evaluate({ depth: "WR1", projection: 78, line: 64.5, over_price: -110, under_price: -110, games_played: 10, wind_mph: 18 }).ok, false, "18 mph wind blocks Over");
assert.strictEqual(REC.evaluate({ depth: "WR1", projection: 50, line: 64.5, over_price: -110, under_price: -110, games_played: 10, wind_mph: 18 }).ok, true, "18 mph wind allows Under");
const recDay = REC.selectDay([
  { player: "WR2 Huge", depth: "WR2", projection: 68, line: 40.5, over_price: -110, under_price: -110, games_played: 10 },
  { player: "WR1 Modest", depth: "WR1", projection: 78, line: 65.5, over_price: -110, under_price: -110, games_played: 10 },
  { player: "WR1 Big", depth: "WR1", projection: 88, line: 65.5, over_price: -110, under_price: -110, games_played: 10 },
  { player: "WR2 A", depth: "WR2", projection: 60, line: 45.5, over_price: -110, under_price: -110, games_played: 10 },
  { player: "WR2 B", depth: "WR2", projection: 62, line: 45.5, over_price: -110, under_price: -110, games_played: 10 },
  { player: "WR2 C", depth: "WR2", projection: 59, line: 45.5, over_price: -110, under_price: -110, games_played: 10 }
]);
assert.strictEqual(recDay.length, 5, "WR Rec Yards capped at 5 per day");
assert.strictEqual(recDay[0].player, "WR1 Big", "WR1 ranked ahead of WR2 even with smaller gap");
assert.strictEqual(recDay[1].player, "WR1 Modest", "second WR1 ahead of WR2");
assert.strictEqual(recDay[2].player, "WR2 Huge", "largest WR2 gap ranks #3");
// Date-gated Availability Guard (AVAIL_GUARD_FROM = 2026-12-08, Option 1)
assert.strictEqual(REC.AVAIL_GUARD_FROM, "2026-12-08");
assert.strictEqual(REC.evaluate({ date: "2026-12-08", depth: "WR1", projection: 78, line: 64.5, over_price: -110, under_price: -110, games_played: 10, injury_status: "Questionable" }).ok, false, "Questionable blocks WR Over from Dec 8");
assert.strictEqual(REC.evaluate({ date: "2026-12-08", depth: "WR1", projection: 78, line: 64.5, over_price: -110, under_price: -110, games_played: 10, injury_note: "Not injury related - resting player" }).ok, false, "Rest/NIR blocks WR Over from Dec 8");
assert.strictEqual(REC.evaluate({ date: "2026-12-08", depth: "WR1", projection: 50, line: 64.5, over_price: -110, under_price: -110, games_played: 10, injury_status: "Questionable" }).ok, true, "Questionable still allows WR Under");
assert.strictEqual(REC.evaluate({ date: "2026-12-06", depth: "WR1", projection: 78, line: 64.5, over_price: -110, under_price: -110, games_played: 10, injury_status: "Questionable" }).ok, true, "Pre-Dec-8 historical WR calls stay untouched");
// leo-nflprop-v4.1 helpers (zero-odds big-fav blowout trim, wrRange, classifyAvailability)
const NPM = require("../lib/nfl-props-model");
assert.strictEqual(NPM.MODEL_VERSION, "leo-nflprop-v4.1");
assert.strictEqual(NPM.wrScriptAdj(6.5), 1.0, "wrScriptAdj leaves margin < +7 untouched");
assert.strictEqual(NPM.wrScriptAdj(-10), 1.0, "wrScriptAdj never boosts big underdogs");
assert.strictEqual(NPM.wrScriptAdj(7.0), 0.92, "wrScriptAdj trims big favorites >= +7 by 8%");
assert.strictEqual(NPM.classifyAvailability({ status: "Questionable", practice: "Limited", injury: "Hamstring" }).blocks_wr_over, true);
assert.strictEqual(NPM.classifyAvailability({ status: "", practice: "Full Participation", injury: "Not injury related - resting player" }).blocks_wr_over, true);
assert.strictEqual(NPM.classifyAvailability({ status: "", practice: "Limited Participation", injury: "Knee" }).flag, "limited");
assert.strictEqual(NPM.classifyAvailability({ status: "", practice: "Limited Participation", injury: "Knee" }).blocks_wr_over, false);
const wrR = NPM.wrRange(10.4, 117);
assert.ok(wrR.targets.p10 < wrR.targets.p50 && wrR.targets.p50 < wrR.targets.p90, "wrRange targets monotonic");
assert.ok(wrR.yards.p10 < wrR.yards.p50 && wrR.yards.p50 < wrR.yards.p90, "wrRange yards monotonic");

// --- NFL Heavy-Juice Fade Separate Tracker (effective 2026-12-06) ---
const NFL_JF = require("../lib/nfl-juice-fade");
assert.strictEqual(NFL_JF.JUICE_FADE_FROM, "2026-12-06");
const nflFadeOk = NFL_JF.evaluateJuiceFade({
  player: "Joe Burrow", market: "QB_PASS_YARDS", depth: "QB1",
  projection: 245, line: 248.5, over_price: -145, under_price: 112, games_played: 10
});
assert.strictEqual(nflFadeOk.ok, true, "NFL QB Over -145 / Under +112 with Leo favoring Under must pass");
assert.strictEqual(nflFadeOk.side, "under");
assert.strictEqual(nflFadeOk.juicedSide, "over");
assert.strictEqual(nflFadeOk.juicedPrice, -145);
assert.strictEqual(nflFadeOk.price, 112);

// Rejects WR3, sidelined, <3 GP, mild juice (-125), or when Leo agrees with the juiced side
assert.strictEqual(NFL_JF.evaluateJuiceFade({
  player: "WR3 Guy", market: "WR_REC_YARDS", depth: "WR3",
  projection: 28, line: 34.5, over_price: -145, under_price: 115, games_played: 8
}).ok, false, "WR3 must be excluded from NFL Heavy-Juice Fade");
assert.strictEqual(NFL_JF.evaluateJuiceFade({
  player: "Injured RB", market: "RB_RUSH_YARDS", depth: "RB1", sidelined: true,
  projection: 50, line: 58.5, over_price: -145, under_price: 115, games_played: 8
}).ok, false, "sidelined player must be rejected");
assert.strictEqual(NFL_JF.evaluateJuiceFade({
  player: "Mild Juice", market: "RB_RUSH_YARDS", depth: "RB1",
  projection: 50, line: 58.5, over_price: -125, under_price: 100, games_played: 8
}).ok, false, "-125 is not heavy enough (need <= -135)");
assert.strictEqual(NFL_JF.evaluateJuiceFade({
  player: "Agrees With Chalk", market: "RB_RUSH_YARDS", depth: "RB1",
  projection: 72, line: 58.5, over_price: -145, under_price: 115, games_played: 8
}).ok, false, "must reject when Leo favors the juiced Over");

// Excludes Official WR Rec Yards calls & caps at Top 3/day
const nflJfExcl = NFL_JF.selectJuiceFadeSlate([
  { player: "Ja'Marr Chase", market: "WR_REC_YARDS", depth: "WR1", projection: 70, line: 78.5, over_price: -145, under_price: 112, games_played: 10 }
], { excludeKeys: new Set(["jamarrchase|WR_REC_YARDS"]) });
assert.strictEqual(nflJfExcl.length, 0, "must exclude Official WR Rec Yards call");
const nflJfMany = ["Alpha Runner", "Bravo Runner", "Charlie Runner", "Delta Runner"].map(name => ({
  player: name, market: "RB_RUSH_YARDS", depth: "RB1",
  projection: 45, line: 54.5, over_price: -145, under_price: 115, games_played: 8
}));
assert.strictEqual(NFL_JF.selectJuiceFadeSlate(nflJfMany).length, 3, "NFL Heavy-Juice Fade must cap at 3/day");

// --- MLB Heavy-Juice Fade Separate Tracker (offseason-ready for 2027-03-25) ---
const MLB_JF = require("../lib/mlb-juice-fade");
assert.strictEqual(MLB_JF.JUICE_FADE_FROM, "2027-03-25");
const mlbFadeOk = MLB_JF.evaluateJuiceFade({
  player: "Tarik Skubal", market: "PITCHER_STRIKEOUTS",
  projection: 6.1, line: 6.5, over_price: -150, under_price: 115, starts: 12
});
assert.strictEqual(mlbFadeOk.ok, true, "MLB K Over -150 / Under +115 with Leo favoring Under must pass");
assert.strictEqual(mlbFadeOk.side, "under");
assert.strictEqual(mlbFadeOk.juicedSide, "over");
assert.strictEqual(MLB_JF.evaluateJuiceFade({
  player: "Small Sample Arm", market: "PITCHER_STRIKEOUTS",
  projection: 5.0, line: 6.5, over_price: -150, under_price: 115, starts: 2
}).ok, false, "< 3 starts must be rejected");
assert.strictEqual(MLB_JF.evaluateJuiceFade({
  player: "Agrees With Chalk Arm", market: "PITCHER_STRIKEOUTS",
  projection: 7.4, line: 6.5, over_price: -150, under_price: 115, starts: 12
}).ok, false, "must reject when Leo favors the juiced Over");
const mlbJfMany = ["Alpha Arm", "Bravo Arm", "Charlie Arm", "Delta Arm"].map(name => ({
  player: name, market: "PITCHER_STRIKEOUTS",
  projection: 5.8, line: 6.5, over_price: -145, under_price: 112, starts: 10
}));
assert.strictEqual(MLB_JF.selectJuiceFadeSlate(mlbJfMany).length, 3, "MLB Heavy-Juice Fade must cap at 3/day");

// --- NBA ML v4 Guardrails + Cross-Sport Upset Play Options (effective 2026-12-08) ---
assert.strictEqual(ML.RULE_V4_FROM, "2026-12-08");
// High-conviction 67% favorite at -185 (edge +2.1%, clean guards) qualifies!
const v4Ok = ML.pick({
  p_home: 0.67, home_ml: -185, away_ml: 155, home: "BOS", away: "CHI", date: "2026-12-08",
  home_spread: -4.5, open_home_spread: -4.5, open_home_ml: -185, open_away_ml: 155, ens_p_home: 0.64
});
assert.strictEqual(v4Ok && v4Ok.ok && v4Ok.v4 && v4Ok.team === "BOS", true, "v4 67% fav at -185 passes");
// Below 65% bar is skipped
assert.strictEqual(ML.pick({ p_home: 0.63, home_ml: -165, away_ml: 140, home: "BOS", away: "CHI", date: "2026-12-08" }), null, "v4 rejects 63% under 65% bar");
// Trap Cap (> +7% edge): 67% at -130 (56.5% implied => +10.5% trap edge) is blocked
const v4Trap = ML.pick({ p_home: 0.67, home_ml: -130, away_ml: 110, home: "CHI", away: "BKN", date: "2026-12-08" });
assert.strictEqual(v4Trap && v4Trap.ok === false && v4Trap.trap_edge === true, true, "v4 Trap Cap blocks +10.5% edge");
// Steam Guard: CHI opened -5.0, moved to -2.5 (2.5 pts against Leo) -> blocked!
const v4Steam = ML.pick({
  p_home: 0.67, home_ml: -175, away_ml: 145, home: "CHI", away: "BKN", date: "2026-12-08",
  home_spread: -2.5, open_home_spread: -5.0, open_home_ml: -205, open_away_ml: 170
});
assert.strictEqual(v4Steam && v4Steam.ok === false && v4Steam.steam_guard === true, true, "v4 Steam Guard blocks >=1.5 pt move against Leo");
// DTD Star Guard: key starter (value >= 6.0) day-to-day -> blocked!
const v4Dtd = ML.pick({
  p_home: 0.67, home_ml: -185, away_ml: 155, home: "IND", away: "MIA", date: "2026-12-08",
  dtd_star: [{ name: "Giannis Antetokounmpo", value: 19.9, status: "day-to-day" }]
});
assert.strictEqual(v4Dtd && v4Dtd.ok === false && v4Dtd.dtd_star === true, true, "v4 DTD Star Guard blocks DTD star >= 6.0");
// Ensemble Agreement Gate: ensemble disagrees on winner -> blocked!
const v4Ens = ML.pick({
  p_home: 0.67, home_ml: -185, away_ml: 155, home: "IND", away: "MIA", date: "2026-12-08",
  ens_p_home: 0.48
});
assert.strictEqual(v4Ens && v4Ens.ok === false && v4Ens.ens_disagree === true, true, "v4 Ensemble Gate blocks ensemble disagreement");
// Upset lean (Leo 59% on +125 / +2.5 market dog): NOT naked ML-only Official Pick; routes to upsetPlay()
const v4Upset = ML.pick({ p_home: 0.59, home_ml: 125, away_ml: -150, home: "NO", away: "GS", date: "2026-12-08" });
assert.strictEqual(v4Upset && v4Upset.ok === false && v4Upset.upset === true, true, "v4 routes favored dog to upset options instead of naked ML");
const nbaUp = ML.upsetPlay({
  date: "2026-12-08", home: "NO", away: "GS",
  leo: { p_home: 0.586, p_away: 0.414 },
  market: { home_spread: 2.5, home_ml: 125, away_ml: -150, home_spread_odds: -110 }
});
assert.strictEqual(nbaUp && nbaUp.team === "NO" && nbaUp.spread === 2.5 && nbaUp.ml === 125, true, "NBA upsetPlay surfaces NO +2.5 and ML +125");
assert.ok(nbaUp.line.includes("NO +2.5 (-110)") && nbaUp.line.includes("NO ML +125"), "NBA upsetPlay copy includes both spread cushion and ML");
// NFL Upset Play Options parity (e.g., ARI +3.5 / ML +174 when Leo has ARI 58%)
const NFLC = require("../lib/nfl-calls");
const nflUp = NFLC.upsetPlay({ home: "ARI", away: "PHI", pick: "ARI", model_prob: 0.58, spread_line: -3.5, price: 174 });
assert.strictEqual(nflUp && nflUp.team === "ARI" && nflUp.spread === 3.5 && nflUp.ml === 174, true, "NFL upsetPlay surfaces ARI +3.5 and ML +174");
// Dec 26 (01338ac344): NFL copy became "Market Split (Info Only)" and dropped the spread price.
assert.ok(nflUp.line.includes("ARI +3.5") && nflUp.line.includes("ARI ML +174") && nflUp.line.includes("Info Only"), "NFL upsetPlay copy includes both spread cushion and ML, marked info only");

console.log("test-prop-official-calls: all assertions passed");
