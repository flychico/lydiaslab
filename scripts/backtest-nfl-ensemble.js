#!/usr/bin/env node
/**
 * Leo NFL ensemble walk-forward backtest, 2021 to 2025 regular seasons.
 *
 * Four numbers per game, each from data before that game only:
 *   single    Leo as live: leo-nflml-v2.1 win chance (qb_diff, off_diff,
 *             def_diff, QB replacement prior) and leo-nflmargin-v2.1 margin,
 *             refitted each season on the seasons before it (from 2018)
 *   elo       Secondary Model A (scripts/lib/nfl-ensemble.js), scales fitted
 *             on games before the season
 *   eff       Secondary Model B, ridge fitted on the seasons before (from 2018)
 *   ensemble  the simple average of the three win chances and margins
 *
 * Reported per season and pooled: winner right, average margin miss, Brier,
 * log loss; then Leo's call rules (scripts/lib/nfl-calls.js, thresholds
 * unchanged) applied to the single and the ensemble numbers. Lines and prices
 * from games.csv are used ONLY to decide and grade calls, never as an input.
 *
 * Usage: node scripts/backtest-nfl-ensemble.js   (LEO_NFL_CACHE=<dir> caches downloads)
 * Writes data/nfl/backtest-ensemble.json
 */
"use strict";
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { execFileSync } = require("child_process");
const ML = require("./lib/nfl-moneyline");
const MV = require("./lib/nfl-margin-v2");
const { fitRidge } = require("./lib/nfl-totals-model");
const ENS = require("./lib/nfl-ensemble");
const EFFP = require("./lib/nfl-pbp-efficiency");
const CALLS = require("./lib/nfl-calls");

const ROOT = path.join(__dirname, "..");
const FEED = "https://raw.githubusercontent.com/nflverse/nfldata/master/data/games.csv";
const REL = "https://github.com/nflverse/nflverse-data/releases/download";
const FIRST = 2018, TESTS = [2021, 2022, 2023, 2024, 2025];
const LAMBDAS = [0.1, 0.3, 1, 3, 10];
const CORE = ["qb_diff", "off_diff", "def_diff"];
const n = v => { const x = Number.parseFloat(v); return Number.isFinite(x) ? x : null; };

function parseCSV(text) {
  const rows = []; let row = [], f = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true; else if (c === ",") { row.push(f); f = ""; }
    else if (c === "\n") { row.push(f); rows.push(row); row = []; f = ""; } else if (c !== "\r") f += c;
  }
  if (f.length || row.length) { row.push(f); rows.push(row); }
  const head = rows.shift().map(x => x.trim());
  return rows.filter(r => r.length > 1).map(r => Object.fromEntries(head.map((h, i) => [h, (r[i] ?? "").trim()])));
}
function get(url) {
  const dir = process.env.LEO_NFL_CACHE;
  const file = dir && path.join(dir, crypto.createHash("md5").update(url).digest("hex") + ".csv");
  if (file && fs.existsSync(file)) return parseCSV(fs.readFileSync(file, "utf8"));
  const body = execFileSync("curl", ["-sSL", "--fail", "--max-time", "300", url], { maxBuffer: 1024 * 1024 * 512, encoding: "utf8" });
  if (file) { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(file, body); }
  return parseCSV(body);
}

const brierOf = rows => rows.reduce((s, r) => s + (r.p - r.y) ** 2, 0) / rows.length;
const llOf = rows => -rows.reduce((s, r) => { const p = Math.min(1 - 1e-6, Math.max(1e-6, r.p)); return s + (r.y ? Math.log(p) : Math.log(1 - p)); }, 0) / rows.length;
function chooseLambda(train) {
  const seasons = [...new Set(train.map(r => r.season))].sort((a, b) => a - b);
  const val = seasons[seasons.length - 1];
  const fitRows = train.filter(r => r.season < val), valRows = train.filter(r => r.season === val);
  if (fitRows.length < 100 || valRows.length < 50) return 1;
  let best = null;
  for (const lambda of LAMBDAS) {
    const m = ML.fitLogistic(fitRows, CORE, { lambda });
    const b = brierOf(valRows.map(r => ({ p: ML.predict(m, r), y: r.home_win })));
    if (!best || b < best.b) best = { lambda, b };
  }
  return best.lambda;
}

function main() {
  console.log("NFL ensemble backtest: loading nflverse data");
  const games = get(FEED);
  const stats = {}, snaps = {}, inj = {};
  for (let s = FIRST - 1; s <= 2025; s++) {
    stats[s] = get(`${REL}/stats_player/stats_player_week_${s}.csv`);
    snaps[s] = get(`${REL}/snap_counts/snap_counts_${s}.csv`);
    if (s >= FIRST) inj[s] = get(`${REL}/injuries/injuries_${s}.csv`);
  }
  const effRows = EFFP.readCsv(path.join(ROOT, "data/nfl/efficiency-games.csv"));
  const effBy = ENS.indexEff(effRows);
  const league = {};
  for (let s = FIRST - 1; s <= 2025; s++) league[s] = ENS.leagueOf(effRows.filter(r => r.season === s));

  // Elo: one pass, the gap logged before each game updates the ratings.
  const elo = ENS.eloRun(games, null, { log: true });
  const eloD = new Map(elo.log.map(r => [r.game_id, r.D]));

  // ---- pregame rows, 2018 to 2025 regular season --------------------------------
  const rows = [];
  for (let s = FIRST; s <= 2025; s++) {
    const gs = games.filter(g => +g.season === s && g.game_type === "REG" && g.home_score !== "" && g.away_score !== "");
    const all = MV.finished(games, s);
    const teams = [...new Set(all.flatMap(g => [g.home_team, g.away_team]))].sort();
    const prior = MV.finalRatings(games, s - 1);
    const ix = MV.snapIndex([...snaps[s - 1], ...snaps[s]]);
    const weeks = [...new Set(gs.map(g => +g.week))].sort((a, b) => a - b);
    for (const wk of weeks) {
      const pre = stats[s].filter(r => (n(r.week) || 0) < wk);
      const qb = ML.buildQbRatings(pre, stats[s - 1]), team = ML.buildTeamRatings(pre, stats[s - 1]);
      const Sx = MV.sosRatings(all.filter(g => +g.week < wk), teams, prior);
      for (const g of gs.filter(x => +x.week === wk)) {
        const hs = n(g.home_score), as = n(g.away_score);
        const f = ML.featureRow({ homeTeam: g.home_team, awayTeam: g.away_team, homeQb: g.home_qb_name, awayQb: g.away_qb_name,
          qbRatings: qb, teamRatings: team, h2h: ML.h2hRecord(games, g.away_team, g.home_team, g.gameday, 3) });
        const neutral = g.location === "Neutral";
        const e = ENS.effRow(effBy, league[s - 1], g, f.qb_diff);
        rows.push({ season: s, week: wk, game_id: g.game_id, gameday: g.gameday, away: g.away_team, neutral,
          margin: hs - as, home_win: hs > as ? 1 : 0, tie: hs === as,
          qb_diff: f.qb_diff, off_diff: f.off_diff, def_diff: f.def_diff,
          sos_d: (Sx.r[g.home_team] || 0) - (Sx.r[g.away_team] || 0), home: neutral ? 0 : 1,
          injr_all_d: MV.injuryTotal(ix, inj[s], s, g.home_team, wk).total - MV.injuryTotal(ix, inj[s], s, g.away_team, wk).total,
          epa_off_d: e.epa_off_d, epa_def_d: e.epa_def_d, sr_off_d: e.sr_off_d, sr_def_d: e.sr_def_d, pace_d: e.pace_d,
          rest_d: e.rest_d, elo_D: eloD.get(g.game_id),
          home_team: g.home_team,
          // evaluation only
          spread_line: n(g.spread_line), home_ml: n(g.home_moneyline), away_ml: n(g.away_moneyline),
          home_spread_odds: n(g.home_spread_odds), away_spread_odds: n(g.away_spread_odds) });
      }
    }
    console.log(`  ${s}: rows built (${rows.filter(r => r.season === s).length})`);
  }

  // ---- walk-forward ----------------------------------------------------------
  const out = [], fits = {};
  for (const s of TESTS) {
    const train = rows.filter(r => r.season < s && !r.tie), test = rows.filter(r => r.season === s);
    const mlm = ML.fitLogistic(train, CORE, { lambda: chooseLambda(train) });
    const mg = fitRidge(train.map(r => ({ ...r, y: r.margin })), MV.FEATURES, 1);
    const ef = ENS.effFit(train);
    const ef_fit = ENS.eloFit(elo.log.filter(r => r.season >= 2010 && r.season < s));
    fits[s] = { single_lambda: mlm.lambda, elo: ef_fit, eff: { coefficients: ef.coefficients, resid_sd: ef.resid_sd } };
    for (const r of test) {
      const single = {
        home_prob: r.neutral ? ML.predict({ ...mlm, intercept: 0 }, r) : ML.predict(mlm, r),
        margin: MV.predict(mg, r) - (r.neutral ? mg.intercept : 0) };
      const a = ENS.eloPredict(ef_fit, r.elo_D);
      const b = ENS.effPredict(ef, r);
      out.push({ ...r, single, elo: a, eff: b, ensemble: ENS.ensemble(single, a, b) });
    }
  }

  // ---- metrics ----------------------------------------------------------------
  const MODELS = ["single", "elo", "eff", "ensemble"];
  const metrics = rs => Object.fromEntries(MODELS.map(k => {
    const dec = rs.filter(r => !r.tie);
    const pr = dec.map(r => ({ p: r[k].home_prob, y: r.home_win }));
    return [k, {
      games: rs.length,
      winner_right: dec.filter(r => (r[k].home_prob >= 0.5 ? 1 : 0) === r.home_win).length / dec.length,
      margin_miss: rs.reduce((s, r) => s + Math.abs(r[k].margin - r.margin), 0) / rs.length,
      brier: brierOf(pr), log_loss: llOf(pr) }];
  }));
  const payout = (price, won) => won ? (price > 0 ? price / 100 : 100 / (-price)) : -1;
  function callRecord(rs, k, ruleDate) {
    const ml = { calls: 0, w: 0, l: 0, units: 0 }, sp = { calls: 0, w: 0, l: 0, p: 0, units: 0 };
    for (const r of rs) {
      const hp = r[k].home_prob, pick = hp >= 0.5 ? r.home_team : r.away;
      const g = { away: r.away, home: r.home_team, pick, model_prob: Math.max(hp, 1 - hp),
        price: pick === r.home_team ? r.home_ml : r.away_ml, exp_margin: r[k].margin, spread_line: r.spread_line,
        date: ruleDate, _plain: true };
      const c = CALLS.calls(g);
      if (c.ml.call && !r.tie) {
        const won = (c.ml.call === r.home_team) === (r.margin > 0);
        ml.calls++; won ? ml.w++ : ml.l++; ml.units += payout(g.price, won);
      }
      if (c.spread.call && r.spread_line != null) {
        const homeSide = c.spread.call === r.home_team;
        const cover = homeSide ? r.margin - r.spread_line : r.spread_line - r.margin;
        const price = (homeSide ? r.home_spread_odds : r.away_spread_odds) ?? -110;
        sp.calls++;
        if (cover === 0) sp.p++; else if (cover > 0) { sp.w++; sp.units += payout(price, true); } else { sp.l++; sp.units -= 1; }
      }
    }
    const fin = o => ({ ...o, units: +o.units.toFixed(2), hit: o.w + o.l ? +(o.w / (o.w + o.l)).toFixed(3) : null });
    return { moneyline: fin(ml), spread: fin(sp) };
  }
  const RULES = { agreement: "2026-12-03", off_line_1_5: "2026-11-22" };
  const callsFor = rs => Object.fromEntries(["single", "ensemble"].map(k => [k,
    Object.fromEntries(Object.entries(RULES).map(([nm, d]) => [nm, callRecord(rs, k, d)]))]));

  const per = {};
  for (const s of TESTS) { const rs = out.filter(r => r.season === s); per[s] = { metrics: metrics(rs), calls: callsFor(rs) }; }
  const pooled = { metrics: metrics(out), calls: callsFor(out) };
  const result = {
    generated_at: new Date().toISOString(),
    description: "Walk-forward, 2021 to 2025 regular seasons. Each season fitted only on earlier seasons; every number for a game uses only games before it. Lines and prices are used only to decide and grade calls, never as an input.",
    models: { single: "leo-nflml-v2.1 + leo-nflmargin-v2.1 (refitted per season from 2018)", elo: ENS.ELO_VERSION, eff: ENS.EFF_VERSION, ensemble: ENS.ENS_VERSION },
    rules: { agreement: "spread call when Leo's margin is within 1 point of the line, on his side (in force from Week 13)", off_line_1_5: "spread call 1.5+ points off the line on the win chance's side (Nov 22 to Week 12)", moneyline: "above 60%, priced better than -230" },
    per_season: per, pooled, fits
  };
  fs.writeFileSync(path.join(ROOT, "data/nfl/backtest-ensemble.json"), JSON.stringify(result, null, 2));

  // ---- live fit: everything through 2025, read by generate-nfl-model.js ------------
  const liveEff = ENS.effFit(rows.filter(r => !r.tie));
  const liveElo = ENS.eloFit(elo.log.filter(r => r.season >= 2010 && r.season <= 2025));
  const live = {
    model_version: ENS.ENS_VERSION, elo_version: ENS.ELO_VERSION, eff_version: ENS.EFF_VERSION,
    trained_at: new Date().toISOString(),
    elo: { ...ENS.ELO, a: liveElo.a, scale: liveElo.scale, fitted_games: liveElo.n, fitted_seasons: [2010, 2025] },
    eff: { ...ENS.EFF, features: liveEff.features, beta: liveEff.beta, coefficients: liveEff.coefficients,
      resid_sd: +liveEff.resid_sd.toFixed(3), fitted_games: rows.filter(r => !r.tie).length, fitted_seasons: [FIRST, 2025] },
    evidence: "data/nfl/backtest-ensemble.json",
    note: "No sportsbook number is an input. Leo (single) is unchanged and stays the primary number."
  };
  fs.writeFileSync(path.join(ROOT, "data/nfl/ensemble-model.json"), JSON.stringify(live, null, 2));
  console.log(`live fit written: Elo a ${liveElo.a}, scale ${liveElo.scale}; efficiency resid SD ${liveEff.resid_sd.toFixed(2)}`);
  const pct = x => (100 * x).toFixed(1) + "%";
  for (const [lab, blk] of [...TESTS.map(s => [String(s), per[s]]), ["pooled", pooled]]) {
    console.log(`\n${lab}`);
    for (const k of MODELS) { const m = blk.metrics[k];
      console.log(`  ${k.padEnd(9)} n ${m.games}  winner ${pct(m.winner_right)}  margin miss ${m.margin_miss.toFixed(2)}  Brier ${m.brier.toFixed(4)}  log loss ${m.log_loss.toFixed(4)}`); }
    for (const k of ["single", "ensemble"]) { const c = blk.calls[k];
      console.log(`  calls ${k.padEnd(9)} ML ${c.agreement.moneyline.w}-${c.agreement.moneyline.l} ${c.agreement.moneyline.units}u | spread agree ${c.agreement.spread.w}-${c.agreement.spread.l}-${c.agreement.spread.p} ${c.agreement.spread.units}u | spread 1.5 ${c.off_line_1_5.spread.w}-${c.off_line_1_5.spread.l}-${c.off_line_1_5.spread.p} ${c.off_line_1_5.spread.units}u`); }
  }
  console.log("\nfits", JSON.stringify(fits[2025].elo), JSON.stringify(fits[2025].eff));
}
main();
