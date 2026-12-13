#!/usr/bin/env node
/**
 * Unit tests for NFL TD v3 (red-zone PBP + recency usage + game script),
 * NBA Props MEDIAN_SCALE, and NBA Props Research feed builder.
 */
"use strict";
const assert = require("assert");
const fs = require("fs");
const path = require("path");

const RZ = require("../lib/nfl-pbp-rz");
const TD = require("../lib/nfl-td-model");
const PM = require("../lib/nba-props-model");

// 1. PBP Red-Zone aggregation
const samplePbp = [
  "season_type,week,posteam,yardline_100,play_type,rusher_player_id,receiver_player_id",
  "REG,1,KC,18,run,P1,NA",     // RZ only
  "REG,1,KC,8,run,P1,NA",      // RZ + i10
  "REG,1,KC,3,run,P1,NA",      // RZ + i10 + i5
  "REG,1,KC,25,run,P1,NA",     // outside 20 -> ignored
  "POST,19,KC,4,run,P1,NA",    // postseason -> ignored
  "REG,1,KC,9,pass,NA,P2",     // RZ tgt + i10 tgt
  "REG,1,KC,2,pass,NA,P2",     // RZ tgt + i10 tgt + i5
].join("\n");
const agg = RZ.aggregate(samplePbp, 2026);
assert.strictEqual(agg.length, 2);
const p1 = agg.find(r => r.player_id === "P1");
const p2 = agg.find(r => r.player_id === "P2");
assert.deepStrictEqual([p1.rz_car, p1.i10_car, p1.i5_touch], [3, 2, 1]);
assert.deepStrictEqual([p2.rz_tgt, p2.i10_tgt, p2.i5_touch], [2, 2, 1]);

// 2. NFL TD v3 features + probability monotonicity
assert.strictEqual(TD.MODEL_VERSION, "leo-nfltd-v3");
assert.ok(TD.FEATURES.includes("i10_pg") && TD.FEATURES.includes("game_script"));
const tdModel = JSON.parse(fs.readFileSync(path.join(__dirname, "../../data/nfl/td-model.json"), "utf8"));
assert.strictEqual(tdModel.model_version, "leo-nfltd-v3");
assert.ok(tdModel.coefficients.i10_pg > 0, "i10_pg coefficient should be positive");
assert.ok(tdModel.coefficients.game_script > 0, "game_script coefficient should be positive");

const mockScoring = t => t === "KC" ? { ppg: 28, allowed: 18 } : { ppg: 19, allowed: 25 };
const lowRz = TD.featureRow({
  pos: "RB",
  cur: [{ car: 12, tgt: 2, rtd: 0, rectd: 0, i10: 0 }, { car: 12, tgt: 2, rtd: 1, rectd: 0, i10: 0 }],
  prior: [], team: "KC", opp: "LV", home: true, scoring: mockScoring, depth: "RB1"
});
const highRz = TD.featureRow({
  pos: "RB",
  cur: [{ car: 12, tgt: 2, rtd: 0, rectd: 0, i10: 2 }, { car: 12, tgt: 2, rtd: 1, rectd: 0, i10: 3 }],
  prior: [], team: "KC", opp: "LV", home: true, scoring: mockScoring, depth: "RB1"
});
assert.ok(highRz.i10_pg > lowRz.i10_pg);
assert.strictEqual(highRz.game_script, (28 - 18) - (19 - 25));
assert.ok(TD.probability(tdModel, highRz) > TD.probability(tdModel, lowRz), "higher inside-10 usage must raise TD probability");

// Recency check: rising carries should beat falling carries with same season sum
const rising = TD.playerFeatures("RB", [{ car: 5, tgt: 0, rtd: 0, rectd: 0 }, { car: 20, tgt: 0, rtd: 0, rectd: 0 }], []);
const falling = TD.playerFeatures("RB", [{ car: 20, tgt: 0, rtd: 0, rectd: 0 }, { car: 5, tgt: 0, rtd: 0, rectd: 0 }], []);
assert.ok(rising.use > falling.use, "EWMA usage must weight recent games higher");

// 3. NBA Props v2 (MEDIAN_SCALE_BY_STAT, MIN_CAP, BOOST_CAP, BLOWOUT_CUT)
assert.strictEqual(PM.P.MODEL_VERSION, "leo-nbaprop-v2");
assert.strictEqual(PM.P.MEDIAN_SCALE, 0.97);
assert.strictEqual(PM.P.MIN_CAP, 38.5);
assert.strictEqual(PM.P.BOOST_CAP, 4.0);
const T1 = new PM.Tracker(new Map(), { MEDIAN_SCALE: 1.0 });
const T2 = new PM.Tracker(new Map(), { MEDIAN_SCALE: 0.97 });
const T3 = new PM.Tracker(new Map());
for (const T of [T1, T2, T3]) {
  T.setLeaguePrior({ pts: 0.5, reb: 0.2, ast: 0.1 });
  T.addGame("2026-11-01", "LAL", "BOS", [{ id: "1", team: "LAL", min: 36, pts: 28, reb: 10, ast: 8, played: true }]);
}
const pUnscaled = T1.project("1", "LAL", "BOS", "2026-11-03");
const pScaled = T2.project("1", "LAL", "BOS", "2026-11-03");
const pDefault = T3.project("1", "LAL", "BOS", "2026-11-03");
assert.ok(Math.abs(pScaled.pts / pUnscaled.pts - 0.97) < 1e-9);
assert.ok(Math.abs(pDefault.reb / pUnscaled.reb - 0.94) < 1e-9, "default reb uses 0.94 median scale");
assert.ok(Math.abs(pDefault.ast / pUnscaled.ast - 0.93) < 1e-9, "default ast uses 0.93 median scale");
assert.ok(Math.abs(pScaled.pra - (pScaled.pts + pScaled.reb + pScaled.ast)) < 1e-9);
// Extreme absent minutes must never push a starter past MIN_CAP (fixes 44-min Jokic blowup)
const pHeavyAbs = T3.project("1", "LAL", "BOS", "2026-11-03", { absentMinutes: 90, teamMinutesPresent: 140 });
assert.ok(pHeavyAbs.min <= PM.P.MIN_CAP, `projected minutes ${pHeavyAbs.min} must not exceed MIN_CAP ${PM.P.MIN_CAP}`);
// Blowout margin (>= 10 pts) trims starter minutes
const pClose = T3.project("1", "LAL", "BOS", "2026-11-03", { expMargin: 2 });
const pBlow = T3.project("1", "LAL", "BOS", "2026-11-03", { expMargin: 18 });
assert.ok(pBlow.min < pClose.min, "projected blowout must trim starter minutes");

// 4. NBA Props Research feed sanity
const feed = JSON.parse(fs.readFileSync(path.join(__dirname, "../../data/nba/props-today.json"), "utf8"));
assert.ok(feed.players.length > 0 && feed.games.length > 0);
for (const p of feed.players) {
  for (const g of p.log || []) {
    assert.ok(g[0] < feed.date, `game log ${g[0]} must be strictly before feed date ${feed.date}`);
  }
}

// 5. NFL Props v4.1 (QB cur real-start filter, RB recency decay + median scale, zero-odds gameEnv/script, WR backup-QB guard + big-fav blowout trim + availability/range)
const NP = require("../lib/nfl-props-model");
assert.strictEqual(NP.MODEL_VERSION, "leo-nflprop-v4.1");
assert.strictEqual(NP.CALIBRATION.QB_PASS_YARDS, -3.0);
assert.strictEqual(NP.QB_PRIOR_GAMES, 4);
assert.strictEqual(NP.RB_RATE_PRIOR_CARRIES, 120);
assert.strictEqual(NP.RB_SHARE_DECAY, 0.82);
assert.strictEqual(NP.RB_MEDIAN_SCALE, 0.96);
assert.strictEqual(NP.WR_MEDIAN_SCALE, 0.88);
assert.strictEqual(NP.WR_MEDIAN_SCALE_FROM, "2026-12-14");
assert.strictEqual(NP.wrMedianScaleFor("2026-12-13"), 1.0, "pre-Dec-14 WR median scale stays 1.0");
assert.strictEqual(NP.wrMedianScaleFor("2026-12-14"), 0.88, "Mon Dec 14 activates WR_MEDIAN_SCALE 0.88");
assert.ok(NP.oppPassAdj(280, 220, 10) > 1.0 && NP.oppPassAdj(280, 220, 10) <= NP.OPP_PASS_HI);
assert.ok(NP.oppPassAdj(150, 220, 10) < 1.0 && NP.oppPassAdj(150, 220, 10) >= NP.OPP_PASS_LO);
assert.ok(NP.oppRushAdj(600, 100, 4.3) > 1.0 && NP.oppRushAdj(600, 100, 4.3) <= NP.OPP_RUSH_HI);
assert.ok(NP.oppRushAdj(300, 100, 4.3) < 1.0 && NP.oppRushAdj(300, 100, 4.3) >= NP.OPP_RUSH_LO);
// QB v4: relief/mop-up appearances (att < 15) in current season must be excluded from qbProjection
const qbLg = { yds: 225, att: 32 };
const qbWithRelief = NP.qbProjection([{ att: 3, pyds: 15 }, { att: 5, pyds: 28 }, { att: 28, pyds: 210 }], [], qbLg);
const qbClean = NP.qbProjection([{ att: 28, pyds: 210 }], [], qbLg);
assert.strictEqual(qbWithRelief.real_starts, 1, "QB real_starts must ignore <15-att relief games");
assert.ok(Math.abs(qbWithRelief.yds - qbClean.yds) < 1e-9, "relief snaps must not drag down QB projection");
// RB v4: exponential decay weights recent backfield takeover higher than early-season starter
const rbRising = NP.rbCarries(
  [{ car: 4, ryds: 16, team_car: 25 }, { car: 6, ryds: 24, team_car: 25 }, { car: 18, ryds: 80, team_car: 25 }],
  [], [25, 25, 25], 25, 4.3, 0, 0, 0.25
);
const rbFading = NP.rbCarries(
  [{ car: 18, ryds: 80, team_car: 25 }, { car: 6, ryds: 24, team_car: 25 }, { car: 4, ryds: 16, team_car: 25 }],
  [], [25, 25, 25], 25, 4.3, 0, 0, 0.25
);
assert.ok(rbRising.share > rbFading.share, "RB recency decay must weight rising carry share above fading share");
// Zero-odds gameEnv + script multipliers
const favEnv = NP.gameEnv({ ppg: 28, allowed: 18 }, { ppg: 18, allowed: 26 }, true);
const dogEnv = NP.gameEnv({ ppg: 18, allowed: 26 }, { ppg: 28, allowed: 18 }, false);
assert.ok(favEnv.margin > 0 && dogEnv.margin < 0, "favorite must have positive projected margin, underdog negative");
assert.ok(NP.rbScriptAdj(favEnv.margin) > 1.0 && NP.rbScriptAdj(dogEnv.margin) < 1.0, "RB script boosts favorites and trims underdogs");
assert.ok(NP.qbScriptAdj(favEnv.margin, favEnv.ptsDiff) > 1.0 && NP.qbScriptAdj(dogEnv.margin, dogEnv.ptsDiff) < 1.0, "QB script reflects scoring environment");
// WR v4: downside-only backup-QB guard triggers below 88% ratio, leaves normal starters untouched
assert.strictEqual(NP.wrQbAdj(220, 230), 1.0, "normal starter (96% ratio) must not be scaled");
assert.strictEqual(NP.wrQbAdj(260, 230), 1.0, "above-average QB must not be scaled up");
const backupWrMult = NP.wrQbAdj(150, 225);
assert.ok(backupWrMult < 1.0 && backupWrMult >= NP.WR_QB_DOWN_LO, "backup QB (67% ratio) must trim WR yards within bounds");
const wrLg = { ypt: 8.2, adot: 11.0, rookieShare: 0.14 };
const deepWr = NP.wrRate([{ tgt: 5, recy: 40, rair: 90 }], [], wrLg);
const slotWr = NP.wrRate([{ tgt: 5, recy: 40, rair: 25 }], [], wrLg);
assert.ok(deepWr > slotWr, "higher air yards per target must raise shrunk WR YPT prior");
const rookieWr = NP.wrTargets([{ tgt: 12, team_tgt: 30 }], [], [30], 30, 0.14);
assert.ok(rookieWr.share < 0.40 && rookieWr.share > 0.14, "rookie WR target share must shrink toward rookieShare");
const rookieRb = NP.rbCarries([{ car: 18, ryds: 90, team_car: 25 }], [], [25], 25, 4.3, 0, 0, 0.25);
assert.ok(rookieRb.share < 0.72 && rookieRb.share > 0.25, "rookie RB carry share must shrink toward rookieShare");

console.log("test-props-upgrades: all assertions passed");
