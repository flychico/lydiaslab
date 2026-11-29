// Pins the NFL secondary models, the ensemble average and its separate grading.
// node scripts/test/test-nfl-ensemble.js
const assert = require("assert");
const fs = require("fs"), os = require("os"), path = require("path");
const ENS = require("../lib/nfl-ensemble");
const G = require("../lib/nfl-ensemble-grade");
const PH = require("../lib/prediction-history");

const game = (id, day, home, away, hs, as, extra = {}) => ({ game_id: id, season: "2024", game_type: "REG", week: "1", gameday: day, gametime: "13:00",
  home_team: home, away_team: away, home_score: String(hs), away_score: String(as), home_qb_name: home + " QB", away_qb_name: away + " QB", location: "Home", ...extra });

// Elo: K = 20, the margin multiplier, home field 48, neutral sites none, team and QB move together.
{
  const s = ENS.eloRun([game("g1", "2024-09-08", "AAA", "BBB", 24, 17)], null, { log: true });
  const D0 = s.log[0].D;
  assert.strictEqual(D0, 48, "home field only before any game");
  const E = 1 / (1 + Math.pow(10, -48 / 400)), mult = Math.log(8) * 2.2 / (0.001 * 48 + 2.2);
  const delta = 20 * mult * (1 - E);
  assert.ok(Math.abs(s.team.AAA - (1500 + delta)) < 1e-9 && Math.abs(s.team.BBB - (1500 - delta)) < 1e-9);
  assert.ok(Math.abs(s.qb[ENS.qbKey("AAA QB")] - (1450 + delta)) < 1e-9, "a new QB enters at 1450");
  assert.ok(Math.abs(ENS.eloGap(s, "AAA", "BBB", "AAA QB", "BBB QB", true) - 4 * delta) < 1e-9, "neutral: no home field");
  // games on or after the cutoff are never used
  assert.strictEqual(ENS.eloRun([game("g1", "2024-09-08", "AAA", "BBB", 24, 17)], "2024-09-08").team.AAA, undefined);
}
// Ensemble: the simple average of the three; nothing when one is missing.
{
  const e = ENS.ensemble({ home_prob: 0.6, margin: 3 }, { home_prob: 0.7, margin: 6 }, { home_prob: 0.5, margin: 0 });
  assert.ok(Math.abs(e.home_prob - 0.6) < 1e-12 && Math.abs(e.margin - 3) < 1e-12);
  assert.strictEqual(ENS.ensemble({ home_prob: 0.6, margin: 3 }, null, { home_prob: 0.5, margin: 0 }), null);
}
// Efficiency model: no intercept, so a neutral site with level teams is a pick'em.
{
  const rows = [];
  for (let i = 0; i < 200; i++) { const x = (i % 20 - 10) / 100; rows.push({ epa_off_d: x, epa_def_d: -x, sr_off_d: x / 2, sr_def_d: 0, pace_d: i % 3, qb_diff: x * 10, home: 1, rest_d: 0, margin: 2 + 40 * x }); }
  const m = ENS.effFit(rows);
  const flat = { epa_off_d: 0, epa_def_d: 0, sr_off_d: 0, sr_def_d: 0, pace_d: 0, qb_diff: 0, rest_d: 0 };
  assert.strictEqual(ENS.effPredict(m, { ...flat, home: 0 }).margin, 0);
  assert.ok(Math.abs(ENS.effPredict(m, { ...flat, home: 1 }).margin - 2) < 0.3, "home field learned by the home input");
}
// Grading: Leo's call rules on the ensemble numbers, at the frozen line.
{
  const p = { date: "2026-12-06", game_id: "x", matchup: "AAA @ BBB", away: "AAA", home: "BBB", week: 13, pick: "BBB", model_prob: 0.58,
    raw_model_prob: 0.58, exp_margin: 2.5, spread_line: 3, ens_model: "leo-nfl-ens-v1", ens_pick: "BBB", ens_prob: 0.64,
    ens_home_prob: 0.64, ens_margin: 3.4, ens_price: -170, elo_home_prob: 0.7, elo_margin: 5, eff_home_prob: 0.64, eff_margin: 2.7 };
  const r = G.gradeRow(p, 27, 20, "t");
  assert.strictEqual(r.ens_ml_call, "BBB"); assert.strictEqual(r.ens_ml_result, "W");
  assert.strictEqual(r.ens_spread_call, "BBB", "within 1 point of the line, on the ensemble's side"); assert.strictEqual(r.ens_spread_result, "W");
  assert.strictEqual(r.ens_winner_right, 1); assert.strictEqual(r.single_winner_right, 1);
  assert.strictEqual(G.gradeRow({ ...p, ens_price: -230 }, 27, 20, "t").ens_ml_call, "", "-230 is a pass");
  assert.strictEqual(G.gradeRow({ ...p, ens_margin: 5 }, 27, 20, "t").ens_spread_call, "", "1 point or more off the line: no call");
  const s = G.summarize([r]);
  assert.strictEqual(s.label, "early read, 2 of 50"); assert.strictEqual(s.moneyline.w, 1); assert.strictEqual(s.spread.w, 1);
}
// End to end: the frozen read carries the ensemble columns; grade() appends once and never twice.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ens-"));
  const pick = { date: "2099-01-04", game_id: "2098_18_AAA_BBB", matchup: "AAA @ BBB", away: "AAA", home: "BBB", week: 18, kickoff: "13:00",
    model_version: "leo-nflml-v2.1", pick: "BBB", model_prob: 0.66, raw_model_prob: 0.66, exp_margin: 4.1, spread_line: 3.5, price: -180,
    ens_model: "leo-nfl-ens-v1", elo_home_prob: 0.7, elo_margin: 5.2, eff_home_prob: 0.62, eff_margin: 3.3,
    ens_home_prob: 0.66, ens_margin: 4.2, ens_pick: "BBB", ens_prob: 0.66, ens_price: -180 };
  PH.record(dir, [pick]);
  const fz = PH.frozenPredictions(path.join(dir, "prediction-history.csv"), "2099-01-04");
  assert.strictEqual(fz[0].ens_home_prob, 0.66); assert.strictEqual(fz[0].elo_margin, 5.2); assert.strictEqual(fz[0].ens_price, -180);
  const finals = new Map([["2098_18_AAA_BBB", { hs: 20, as: 24 }]]);
  const a = G.grade({ dir, finals }), b = G.grade({ dir, finals });
  assert.strictEqual(a.appended, 1); assert.strictEqual(b.appended, 0, "graded once, never rewritten");
  const S = JSON.parse(fs.readFileSync(path.join(dir, "ensemble-record.json"), "utf8"));
  assert.strictEqual(S.moneyline.l, 1); assert.strictEqual(S.early_read, true);
  fs.rmSync(dir, { recursive: true, force: true });
}
console.log("nfl ensemble: all assertions passed");
