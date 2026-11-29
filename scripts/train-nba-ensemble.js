#!/usr/bin/env node
/**
 * Walk-forward backtest and training for the NBA secondary models and the ensemble (scripts/lib/nba-ensemble.js).
 *
 *   node scripts/train-nba-ensemble.js            backtest, prints the tables
 *   node scripts/train-nba-ensemble.js --write    also writes data/nba/ensemble-model.json and
 *                                                 data/nba/backtest-ensemble.json
 *
 * Seasons (sportsdataverse files, named by the year a season ends): 2020 (2019-20) warms up Elo, the efficiency
 * averages and the team rating priors and is never trained on or tested. Test seasons are the 2021-22 to 2025-26
 * regular seasons (files 2022 to 2026), plus 2026-27 to date (file 2027), each predicted with everything fitted
 * only on earlier seasons (training from 2020-21, file 2021). Every game only sees games before its date.
 *
 * Leo (single) here is the live leo-nba-v2 recipe refitted the same way (team ratings with three point luck
 * taken out, home court, rest, back to backs, value missing). All four models get the same injury input:
 * "exact" is who actually sat (the training input, the closest stand-in for a good injury report) and
 * "previous game" only knows who sat the team's previous game (a pessimistic stand-in). Live results should
 * land between the two. The Elo and efficiency models use Leo's injury coefficient from the same fold,
 * not one of their own.
 *
 * Leo Picks (60%+ and better than -230, 1 unit at the price) are counted where DraftKings lines are saved
 * (data/nba/lines-2026.jsonl and lines-2027.jsonl, 2025-26 and 2026-27). The price never enters any model.
 */
const fs = require("fs");
const path = require("path");
const M = require("./lib/nba-model");
const E = require("./lib/nba-ensemble");
const PK = require("./lib/nba-picks");

const FILES = [2020, 2021, 2022, 2023, 2024, 2025, 2026, 2027];
const TRAIN_FROM = 2021, TESTS = [2022, 2023, 2024, 2025, 2026, 2027];
const LABEL = s => `${s - 1}-${String(s).slice(2)}`;
const ROOT = path.join(__dirname, "..");
const OUT = path.join(ROOT, "data", "nba");
const ELO_GRID = []; for (const K of [10, 15, 20, 25, 30]) for (const H of [20, 35, 50, 70, 90]) for (const carry of [0.35, 0.5, 0.65, 0.8]) ELO_GRID.push({ K, H, carry });
const LAMBDAS = [0.1, 1, 10, 100, 1000];

function lines(season) {
  const f = path.join(OUT, `lines-${season}.jsonl`), out = {};
  if (!fs.existsSync(f)) return out;
  for (const l of fs.readFileSync(f, "utf8").split("\n").filter(Boolean)) {
    const j = JSON.parse(l); if (!j.lines || !j.lines.length) continue;
    out[String(j.game_id)] = j.lines.find(x => x.provider === "DraftKings") || j.lines[0];
  }
  return out;
}

async function build() {
  const rows = [], seasons = {};
  let lastFinal = {}, lastLg3 = null;
  for (const s of FILES) {
    const { games, players, lg3 } = await M.loadSeason(s, { maxAgeHours: 24 * 30, priorLg3: lastLg3 });
    const poss = await E.loadPossessions(s, { maxAgeHours: 24 * 30 });
    const teams = [...new Set(games.flatMap(g => [g.home, g.away]))].sort();
    const prior = Object.fromEntries(teams.map(t => [t, M.PRIOR_REGRESS * (lastFinal[t] || 0)]));
    const L = lines(s);
    const playedIn = new Map();
    for (const p of players) if (p.played) { const k = p.game_id + "|" + p.team; if (!playedIn.has(k)) playedIn.set(k, new Set()); playedIn.get(k).add(p.id); }
    const lastGame = {};
    for (const d of [...new Set(games.map(g => g.date))]) {
      const { r } = M.ratings(games.filter(g => g.date < d), teams, prior);
      const regs = M.regulars(players, d);
      const today = games.filter(g => g.date === d);
      for (const g of today) {
        const f = { season: s, game_id: g.game_id, date: d, home: g.home, away: g.away, margin: g.margin, rating_diff: r[g.home] - r[g.away] };
        for (const side of ["home", "away"]) {
          const team = g[side], lg = lastGame[team], { rest, b2b } = M.restDays(lg && lg.date, d);
          f[side + "_rest"] = rest; f[side + "_b2b"] = b2b;
          const sat = playedIn.get(g.game_id + "|" + team) || new Set();
          f[side + "_lost"] = M.lostValue(regs, team, x => sat.has(x.id) ? 0 : 1).lost;
          const prevSat = lg ? (playedIn.get(lg.game_id + "|" + team) || new Set()) : null;
          f[side + "_lost_prev"] = prevSat ? M.lostValue(regs, team, x => prevSat.has(x.id) ? 0 : 1).lost : 0;
        }
        f.b2b_d = f.home_b2b - f.away_b2b; f.rest_d = f.home_rest - f.away_rest;
        f.lost_d = f.home_lost - f.away_lost; f.lost_prev_d = f.home_lost_prev - f.away_lost_prev;
        const l = L[g.game_id];
        if (l && l.home_ml && l.away_ml) { f.home_ml = l.home_ml; f.away_ml = l.away_ml; }
        rows.push(f);
      }
      for (const g of today) { lastGame[g.home] = { date: d, game_id: g.game_id }; lastGame[g.away] = { date: d, game_id: g.game_id }; }
    }
    lastFinal = M.ratings(games, teams, prior).r; lastLg3 = lg3;
    seasons[s] = { games, teams, poss };
    console.log(`  ${LABEL(s)}: ${games.length} games, ${Object.keys(poss).length} with possessions`);
  }
  return { rows, seasons };
}

/** Elo across every season for one setting: game_id -> Elo gap before the game; end ratings per season. */
function eloAll(seasons, prm) {
  const gap = {}, ends = {}; let r = {};
  for (const s of FILES) {
    const S = seasons[s];
    const start = s === FILES[0] ? E.eloCarry({}, S.teams, 0) : E.eloCarry(r, S.teams, prm.carry);
    r = E.eloRun(S.games, start, prm, (g, d) => { gap[g.game_id] = d; });
    ends[s] = { start, end: { ...r } };
  }
  return { gap, ends };
}
/** Efficiency averages across every season: game_id -> features (before rest and back to backs). */
function effAll(seasons) {
  const st = {}, ends = {}; let prevEnd = null;
  for (const s of FILES) {
    const S = seasons[s], start = E.effStart(prevEnd, S.teams);
    prevEnd = E.effRun(S.games, start, S.poss, (g, H, A) => {
      const { rest_d, b2b_d, ...effOnly } = E.effFeatures(H, A, 0, 0);
      st[g.game_id] = effOnly;
    });
    ends[s] = { start, end: prevEnd };
  }
  return { st, ends };
}

function ols(rows, X, y) {
  const fit = E.ridge(rows.map(r => ({ ...r, target: y(r) })), X, 0);
  return fit;
}
const avg = a => a.reduce((s, v) => s + v, 0) / Math.max(1, a.length);
const clip = p => Math.min(1 - 1e-6, Math.max(1e-6, p));

function metrics(rs, k) {
  const y = r => r.margin > 0 ? 1 : 0;
  return {
    games: rs.length,
    winner: +avg(rs.map(r => +((r[k].p > 0.5) === !!y(r)))).toFixed(4),
    miss: +avg(rs.map(r => Math.abs(r[k].m - r.margin))).toFixed(3),
    brier: +avg(rs.map(r => (r[k].p - y(r)) ** 2)).toFixed(4),
    logloss: +avg(rs.map(r => -(y(r) * Math.log(clip(r[k].p)) + (1 - y(r)) * Math.log(1 - clip(r[k].p))))).toFixed(4)
  };
}
function picks(rs, k) {
  const pk = [];
  for (const r of rs) {
    if (!r.home_ml) continue;
    const b = PK.pick({ p_home: r[k].p, home_ml: r.home_ml, away_ml: r.away_ml, home: r.home, away: r.away });
    if (!b || !b.ok) continue;
    const won = b.side === "home" ? r.margin > 0 : r.margin < 0;
    pk.push({ won, u: PK.units(won ? "win" : "loss", b.price), season: r.season });
  }
  const W = pk.filter(x => x.won).length, U = pk.reduce((s, x) => s + x.u, 0);
  return { picks: pk.length, won: W, lost: pk.length - W, units: +U.toFixed(2), roi: pk.length ? +(U / pk.length).toFixed(3) : null,
    by_season: Object.fromEntries([2026, 2027].map(s => { const a = pk.filter(x => x.season === s); return [LABEL(s), { picks: a.length, won: a.filter(x => x.won).length, units: +a.reduce((t, x) => t + x.u, 0).toFixed(2) }]; })) };
}

(async () => {
  console.log("Loading seasons (walk-forward, no future data)...");
  const { rows, seasons } = await build();
  console.log("Elo settings...");
  const elo = ELO_GRID.map(prm => ({ prm, ...eloAll(seasons, prm) }));
  const eff = effAll(seasons);
  for (const r of rows) Object.assign(r, eff.st[r.game_id]);
  const LEO = inj => ["rating_diff", "b2b_d", "rest_d", inj];
  const EFFX = E.EFF_FEATURES;
  const out = { exact: [], prev: [] }, folds = [];
  for (const T of TESTS) {
    const train = rows.filter(r => r.season >= TRAIN_FROM && r.season < T), test = rows.filter(r => r.season === T);
    // Elo setting: best Brier of Elo's own chance on the training seasons.
    let best = null;
    for (const e of elo) {
      const b = avg(train.map(r => (E.eloP(e.gap[r.game_id] + e.prm.H) - (r.margin > 0 ? 1 : 0)) ** 2));
      if (!best || b < best.b) best = { b, e };
    }
    const fold = { test: LABEL(T), trained_on: `${LABEL(TRAIN_FROM)} to ${LABEL(T - 1)}`, elo: best.e.prm };
    for (const [tag, inj] of [["exact", "lost_d"], ["prev", "lost_prev_d"]]) {
      const leo = ols(train, LEO(inj), r => r.margin);
      const c = leo.coef[inj];
      const tr = train.map(r => ({ ...r, elo_d: best.e.gap[r.game_id], inj: r[inj] }));
      const eloFit = ols(tr, ["elo_d"], r => r.margin - c * r.inj);
      // Ridge lambda: fit on seasons before the last training season, chosen by miss on the last one.
      let lambda = 10;
      if (T - 1 > TRAIN_FROM) {
        const a = tr.filter(r => r.season < T - 1), v = tr.filter(r => r.season === T - 1);
        let bm = Infinity;
        for (const lam of LAMBDAS) { const f = E.ridge(a.map(r => ({ ...r, target: r.margin - c * r.inj })), EFFX, lam);
          const m = avg(v.map(r => Math.abs(r.margin - c * r.inj - f.pred(r)))); if (m < bm) { bm = m; lambda = lam; } }
      }
      const effFit = E.ridge(tr.map(r => ({ ...r, target: r.margin - c * r.inj })), EFFX, lambda);
      fold[tag] = { injury_coef: +c.toFixed(4), elo: { intercept: +eloFit.coef.intercept.toFixed(3), slope: +eloFit.coef.elo_d.toFixed(5), sd: +eloFit.sd.toFixed(3) },
        eff: { lambda, sd: +effFit.sd.toFixed(3), coef: Object.fromEntries(Object.entries(effFit.coef).map(([k, v]) => [k, +v.toFixed(4)])) }, leo_sd: +leo.sd.toFixed(3) };
      for (const r of test) {
        const ls = leo.pred(r), single = { m: ls, p: M.normCdf(ls / leo.sd) };
        const em = eloFit.coef.intercept + eloFit.coef.elo_d * best.e.gap[r.game_id] + c * r[inj];
        const fm = effFit.pred(r) + c * r[inj];
        const A = { m: em, p: M.normCdf(em / eloFit.sd) }, B = { m: fm, p: M.normCdf(fm / effFit.sd) };
        const ens = { m: (single.m + A.m + B.m) / 3, p: (single.p + A.p + B.p) / 3 };
        out[tag].push({ season: T, game_id: r.game_id, home: r.home, away: r.away, margin: r.margin, home_ml: r.home_ml, away_ml: r.away_ml, single, A, B, ens });
      }
    }
    folds.push(fold);
  }
  const KEYS = [["single", "Leo (single)"], ["A", "Elo model"], ["B", "Efficiency model"], ["ens", "Ensemble"]];
  const report = {};
  for (const tag of ["exact", "prev"]) {
    const rs = out[tag], R = { by_season: {}, pooled_2122_to_2526: {}, pooled_all: {}, leo_picks: {} };
    for (const T of TESTS) R.by_season[LABEL(T)] = Object.fromEntries(KEYS.map(([k]) => [k, metrics(rs.filter(r => r.season === T), k)]));
    const five = rs.filter(r => r.season <= 2026);
    R.pooled_2122_to_2526 = Object.fromEntries(KEYS.map(([k]) => [k, metrics(five, k)]));
    R.pooled_all = Object.fromEntries(KEYS.map(([k]) => [k, metrics(rs, k)]));
    R.leo_picks = Object.fromEntries(KEYS.map(([k]) => [k, picks(rs, k)]));
    report[tag] = R;
    console.log(`\n=== Injury input: ${tag === "exact" ? "who actually sat (exact)" : "who sat the previous game"} ===`);
    console.log("season    model              games  winners  miss    brier   logloss");
    for (const [lab, m] of [...Object.entries(R.by_season), ["2021-26 pooled", R.pooled_2122_to_2526], ["all pooled", R.pooled_all]])
      for (const [k, name] of KEYS) { const x = m[k]; console.log(`${lab.padEnd(15)} ${name.padEnd(18)} ${String(x.games).padStart(5)}  ${(x.winner * 100).toFixed(1).padStart(6)}%  ${x.miss.toFixed(2).padStart(6)}  ${x.brier.toFixed(4)}  ${x.logloss.toFixed(4)}`); }
    console.log("Leo Picks (60%+, better than -230, 1 unit at the price; 2025-26 and 2026-27 lines):");
    for (const [k, name] of KEYS) { const p = R.leo_picks[k]; console.log(`  ${name.padEnd(18)} ${p.picks} picks ${p.won}-${p.lost} units ${p.units} roi ${p.roi}  ${JSON.stringify(p.by_season)}`); }
  }
  console.log("\nFolds:"); for (const f of folds) console.log(`  ${f.test}: Elo K ${f.elo.K} H ${f.elo.H} carry ${f.elo.carry}; ridge lambda ${f.exact.eff.lambda}; injury coef ${f.exact.injury_coef}`);
  if (!process.argv.includes("--write")) return;

  // Production fit for the current season: train on every completed season from 2020-21, Elo tuned on the
  // same seasons, the injury coefficient taken from the live model (data/nba/model.json), unchanged.
  const model = JSON.parse(fs.readFileSync(path.join(OUT, "model.json"), "utf8"));
  const cur = model.season, c = model.coef.lost_d;
  const train = rows.filter(r => r.season >= TRAIN_FROM && r.season < cur);
  let best = null;
  for (const e of elo) { const b = avg(train.map(r => (E.eloP(e.gap[r.game_id] + e.prm.H) - (r.margin > 0 ? 1 : 0)) ** 2)); if (!best || b < best.b) best = { b, e }; }
  const tr = train.map(r => ({ ...r, elo_d: best.e.gap[r.game_id], target: r.margin - c * r.lost_d }));
  const eloFit = E.ridge(tr, ["elo_d"], 0);
  let lambda = 10, bm = Infinity;
  { const a = tr.filter(r => r.season < cur - 1), v = tr.filter(r => r.season === cur - 1);
    for (const lam of LAMBDAS) { const f = E.ridge(a, E.EFF_FEATURES, lam); const m = avg(v.map(r => Math.abs(r.target - f.pred(r)))); if (m < bm) { bm = m; lambda = lam; } } }
  const effFit = E.ridge(tr, E.EFF_FEATURES, lambda);
  const r4 = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === "number" ? +v.toFixed(4) : v]));
  const effStart = eff.ends[cur].start, effOut = { _league: r4(effStart._league) };
  for (const [t, v] of Object.entries(effStart)) if (t !== "_league" && M.isNbaTeam(t)) effOut[t] = { fast: r4(v.fast), slow: r4(v.slow) };
  const ens = {
    model_version: E.ENS_VERSION, season: cur, trained_on: `${LABEL(TRAIN_FROM)} to ${LABEL(cur - 1)} regular seasons`, trained_at: new Date().toISOString().slice(0, 10),
    injury: { source: "data/nba/model.json coef.lost_d (Leo single, unchanged)", coef: c },
    elo: { K: best.e.prm.K, H: best.e.prm.H, carry: best.e.prm.carry, intercept: +eloFit.coef.intercept.toFixed(4), slope: +eloFit.coef.elo_d.toFixed(6), resid_sd: +eloFit.sd.toFixed(3),
      start: Object.fromEntries(Object.entries(best.e.ends[cur].start).filter(([t]) => M.isNbaTeam(t)).map(([t, v]) => [t, +v.toFixed(2)])) },
    eff: { half_life_games: { fast: E.HL_FAST, slow: E.HL_SLOW }, carry: E.EFF_CARRY, lambda, resid_sd: +effFit.sd.toFixed(3), coef: r4(effFit.coef), start: effOut },
    ensemble: "simple average of Leo (single), the Elo model and the Efficiency model: win chance and margin"
  };
  fs.writeFileSync(path.join(OUT, "ensemble-model.json"), JSON.stringify(ens, null, 1) + "\n");
  fs.writeFileSync(path.join(OUT, "backtest-ensemble.json"), JSON.stringify({
    generated: new Date().toISOString().slice(0, 10),
    note: "Walk-forward. Test seasons 2021-22 to 2025-26 and 2026-27 to date, each fitted only on earlier seasons (from 2020-21; 2019-20 warms up). Leo (single) is the live recipe refitted the same way. Leo Picks only where DraftKings lines are saved (2025-26, 2026-27). The price is never an input.",
    folds, results: report
  }, null, 1) + "\n");
  console.log("Wrote data/nba/ensemble-model.json and data/nba/backtest-ensemble.json");
})().catch(e => { console.error(e); process.exit(1); });
