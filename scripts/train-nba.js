#!/usr/bin/env node
/**
 * Train and backtest Leo NBA v3 (scripts/lib/nba-model.js).
 *
 *   node scripts/train-nba.js            backtest only, prints the table
 *   node scripts/train-nba.js --audit    also prints calibration by bucket and pick rules
 *   node scripts/train-nba.js --write    writes data/nba/model.json & data/nba/backtest.json
 *
 * Walk-forward: each test season is predicted with coefficients fitted strictly
 * on earlier seasons (2024..<test), and every game only sees games with date < game.date.
 * DraftKings lines are strictly for grading and never a model input.
 */
const fs = require("fs");
const path = require("path");
const M = require("./lib/nba-model");

const SEASONS = [2023, 2024, 2025, 2026, 2027];
const TRAIN_FROM = 2024;
const ROOT = path.join(__dirname, "..");
const OUT = path.join(ROOT, "data", "nba");

function lines(season) {
  const f = path.join(OUT, `lines-${season}.jsonl`);
  const out = {};
  if (fs.existsSync(f)) {
    for (const l of fs.readFileSync(f, "utf8").split("\n").filter(Boolean)) {
      const j = JSON.parse(l); if (!j.lines || !j.lines.length) continue;
      out[String(j.game_id)] = j.lines.find(x => x.provider === "DraftKings") || j.lines[0];
    }
  }
  if (season === 2027) {
    for (const fn of fs.readdirSync(OUT).filter(x => /^picks-\d{4}-\d{2}-\d{2}\.json$/.test(x))) {
      try {
        const doc = JSON.parse(fs.readFileSync(path.join(OUT, fn), "utf8"));
        if (doc.early) continue;
        for (const g of doc.games || []) {
          if (g.market && g.market.home_spread != null && g.market.home_ml && g.market.away_ml) {
            out[String(g.game_id)] = { spread: g.market.home_spread, home_ml: g.market.home_ml, away_ml: g.market.away_ml };
          }
        }
      } catch (e) {}
    }
  }
  return out;
}

async function features() {
  const rows = [], finals = {}, endValues = {}, endBpm = {};
  let lastFinalBase = {}, lastFinalV3 = {}, lastLg3 = null, lastValues = null, lastBpm = null;

  for (const s of SEASONS) {
    const { games, players, lg3 } = await M.loadSeason(s, { maxAgeHours: 24 * 30, priorLg3: lastLg3 });
    const teams = [...new Set(games.flatMap(g => [g.home, g.away]))].sort();
    const priorBase = Object.fromEntries(teams.map(t => [t, M.PRIOR_REGRESS * (lastFinalBase[t] || 0)]));
    const priorV3 = Object.fromEntries(teams.map(t => [t, M.PRIOR_REGRESS * (lastFinalV3[t] || 0)]));
    const L = lines(s);
    const playedIn = new Map();
    for (const p of players) if (p.played) {
      const k = p.game_id + "|" + p.team;
      if (!playedIn.has(k)) playedIn.set(k, new Set());
      playedIn.get(k).add(p.id);
    }
    const top5Map = M.top5MinutesByGameTeam(players);
    const lastGame = {};
    const injMap = new Map();
    const dates = [...new Set(games.map(g => g.date))];

    for (const d of dates) {
      const prev = games.filter(g => g.date < d);
      const rBase = M.ratings(prev, teams, priorBase, { luck3W: 0.50, useCap: false, injMap: null }).r;
      const rV3 = M.ratings(prev, teams, priorV3, { luck3W: M.THREE_LUCK, useCap: true, injMap }).r;
      const regs = M.regulars(players, d, lastValues);
      const impacts = M.playerImpacts(players, d, lastBpm);
      const today = games.filter(g => g.date === d);
      const ctxCache = {};
      const ctxOf = tm => ctxCache[tm] || (ctxCache[tm] = M.teamContext(prev, top5Map, tm, d));

      for (const g of today) {
        const ch = ctxOf(g.home), ca = ctxOf(g.away);
        const f = {
          season: s, game_id: g.game_id, date: d, home: g.home, away: g.away, margin: g.margin,
          rating_diff_v2: rBase[g.home] - rBase[g.away],
          rating_diff: rV3[g.home] - rV3[g.away],
          b2b_d: ch.b2b - ca.b2b,
          rest_d: ch.rest - ca.rest,
          heavy_b2b_d: ch.heavyB2b - ca.heavyB2b,
          load4d_d: ch.load4d - ca.load4d,
          tz_d: Math.abs((M.ARENA_TZ[g.home] || 0) - (M.ARENA_TZ[ch.prevLoc] || 0))
              - Math.abs((M.ARENA_TZ[g.home] || 0) - (M.ARENA_TZ[ca.prevLoc] || 0)),
          orb_d: ch.orbD - ca.orbD,
          ftr_d: ch.ftrD - ca.ftrD,
          blowW_d: ch.blowW - ca.blowW
        };
        for (const side of ["home", "away"]) {
          const team = g[side], lg = lastGame[team];
          const sat = playedIn.get(g.game_id + "|" + team) || new Set();
          const prevSat = lg ? (playedIn.get(lg.game_id + "|" + team) || new Set()) : null;
          f[side + "_lost"] = M.lostValue(regs, team, x => sat.has(x.id) ? 0 : 1).lost;
          f[side + "_lost_prev"] = prevSat ? M.lostValue(regs, team, x => prevSat.has(x.id) ? 0 : 1).lost : 0;
          f[side + "_act"] = M.activeLineupImpact(impacts, team, x => sat.has(x.id) ? 0 : 1);
          f[side + "_act_prev"] = prevSat ? M.activeLineupImpact(impacts, team, x => prevSat.has(x.id) ? 0 : 1) : 0;
        }
        f.lost_d = f.home_lost - f.away_lost;
        f.lost_prev_d = f.home_lost_prev - f.away_lost_prev;
        f.active_bpm_d = f.home_act - f.away_act;
        f.active_bpm_prev_d = f.home_act_prev - f.away_act_prev;
        injMap.set(String(g.game_id), M.INJ_HIST_COEF * f.lost_d);

        const l = L[g.game_id];
        if (l && l.spread != null) { f.mkt_margin = -l.spread; f.home_ml = l.home_ml; f.away_ml = l.away_ml; }
        rows.push(f);
      }
      for (const g of today) { lastGame[g.home] = { date: d, game_id: g.game_id }; lastGame[g.away] = { date: d, game_id: g.game_id }; }
    }
    lastFinalBase = M.ratings(games, teams, priorBase, { luck3W: 0.50, useCap: false, injMap: null }).r;
    lastFinalV3 = M.ratings(games, teams, priorV3, { luck3W: M.THREE_LUCK, useCap: true, injMap }).r;
    finals[s] = lastFinalV3;
    lastLg3 = lg3;
    lastValues = M.seasonEndValues(players); endValues[s] = lastValues;
    lastBpm = M.seasonEndBpm(players); endBpm[s] = lastBpm;
    console.log(`  ${s}: ${games.length} games (${Object.keys(L).length} DK lines)`);
  }
  return { rows, finals, endValues, endBpm };
}

function ols(rows, X, lam = 0) {
  const k = X.length + 1, A = Array.from({ length: k }, () => new Array(k).fill(0)), b = new Array(k).fill(0);
  for (const r of rows) {
    const x = [1, ...X.map(c => Number.isFinite(r[c]) ? r[c] : 0)];
    for (let i = 0; i < k; i++) { b[i] += x[i] * r.margin; for (let j = 0; j < k; j++) A[i][j] += x[i] * x[j]; }
  }
  for (let i = 1; i < k; i++) A[i][i] += lam + 1e-8;
  const w = M.solve(A, b);
  const coef = Object.fromEntries([["intercept", w[0]], ...X.map((c, i) => [c, w[i + 1]])]);
  const pred = r => w[0] + X.reduce((s, c, i) => s + w[i + 1] * (Number.isFinite(r[c]) ? r[c] : 0), 0);
  const resid = rows.map(r => r.margin - pred(r)), mean = resid.reduce((s, v) => s + v, 0) / resid.length;
  const sd = Math.sqrt(resid.reduce((s, v) => s + (v - mean) ** 2, 0) / resid.length);
  return { coef, resid_sd: sd, pred };
}

const payout = ml => ml < 0 ? 100 / -ml : ml / 100;
function oosSd(rows, X, upTo, lam = 0) {
  const res = [];
  for (let t = TRAIN_FROM + 1; t < upTo; t++) {
    const fit = ols(rows.filter(r => r.season >= TRAIN_FROM && r.season < t), X, lam);
    for (const r of rows.filter(r => r.season === t)) res.push(r.margin - fit.pred(r));
  }
  if (!res.length) return null;
  const mean = res.reduce((s, v) => s + v, 0) / res.length;
  return Math.sqrt(res.reduce((s, v) => s + (v - mean) ** 2, 0) / res.length);
}

function evaluate(rows, X, label, opts = {}) {
  const lam = opts.lam || 0;
  const tested = [];
  for (const test of [2026, 2027]) {
    const fit = ols(rows.filter(r => r.season >= TRAIN_FROM && r.season < test), X, lam);
    const sd = (opts.oos !== false) ? (oosSd(rows, X, test, lam) || fit.resid_sd) : fit.resid_sd;
    for (const r of rows.filter(r => r.season === test)) {
      const m = fit.pred(r);
      tested.push({ ...r, pred: m, p_home: M.normCdf(m / sd), sd, sd_in: fit.resid_sd });
    }
  }
  const g = tested.filter(r => r.mkt_margin != null && r.home_ml && r.away_ml);
  const avg = a => a.reduce((s, v) => s + v, 0) / Math.max(1, a.length);
  const y = r => r.margin > 0 ? 1 : 0;
  g.forEach(r => { r.mkt_p = M.noVig(r.home_ml, r.away_ml); });
  const out = {
    label, games: g.length,
    miss_leo: +avg(g.map(r => Math.abs(r.pred - r.margin))).toFixed(3),
    miss_line: +avg(g.map(r => Math.abs(r.mkt_margin - r.margin))).toFixed(3),
    brier_leo: +avg(g.map(r => (r.p_home - y(r)) ** 2)).toFixed(4),
    brier_market: +avg(g.map(r => (r.mkt_p - y(r)) ** 2)).toFixed(4),
    winner_leo: +avg(g.map(r => +((r.p_home > 0.5) === !!y(r)))).toFixed(3),
    winner_market: +avg(g.map(r => +((r.mkt_p > 0.5) === !!y(r)))).toFixed(3),
    spread: [], moneyline: [], sd_used: +avg([...new Set(g.map(r => r.sd))]).toFixed(3)
  };
  out._tested = g;
  for (const t of [0, 2, 3, 4]) {
    let w = 0, l = 0, p = 0;
    for (const r of g) {
      const d = r.pred - r.mkt_margin; if (Math.abs(d) < t || d === 0) continue;
      const res = Math.sign(d) * (r.margin - r.mkt_margin); if (res > 0) w++; else if (res < 0) l++; else p++;
    }
    out.spread.push({ edge_pts: t, won: w, lost: l, push: p, pct: +(w / Math.max(1, w + l)).toFixed(3), roi_at_110: +((w * 100 / 110 - l) / Math.max(1, w + l + p)).toFixed(3) });
  }
  for (const e of [0.03, 0.05, 0.08]) {
    const res = [];
    for (const r of g) {
      const he = r.p_home - M.implied(r.home_ml), ae = (1 - r.p_home) - M.implied(r.away_ml);
      if (he >= e && he >= ae && r.home_ml >= -180 && r.home_ml <= 180) res.push(r.margin > 0 ? payout(r.home_ml) : -1);
      else if (ae >= e && ae > he && r.away_ml >= -180 && r.away_ml <= 180) res.push(r.margin < 0 ? payout(r.away_ml) : -1);
    }
    out.moneyline.push({ edge: e, bets: res.length, won: res.filter(v => v > 0).length, units: +res.reduce((s, v) => s + v, 0).toFixed(2), roi: res.length ? +avg(res).toFixed(3) : null });
  }
  return out;
}

function calibration(g) {
  const out = [];
  for (const [lo, hi] of [[0.5, 0.6], [0.6, 0.7], [0.7, 1.01]]) {
    const b = g.map(r => ({ p: Math.max(r.p_home, 1 - r.p_home), w: (r.p_home >= 0.5) === (r.margin > 0) ? 1 : 0 })).filter(x => x.p >= lo && x.p < hi);
    out.push({ bucket: `${Math.round(lo * 100)}-${hi > 1 ? "100" : Math.round(hi * 100)}%`, games: b.length,
      stated: b.length ? +(b.reduce((s, x) => s + x.p, 0) / b.length).toFixed(3) : null,
      won: b.length ? +(b.reduce((s, x) => s + x.w, 0) / b.length).toFixed(3) : null });
  }
  return out;
}

(async () => {
  console.log("Building walk-forward Leo NBA v3 features (no future data)...");
  const { rows, finals, endValues, endBpm } = await features();
  const V2_LIVE = ["rating_diff_v2", "b2b_d", "rest_d", "lost_prev_d"];
  const V2_EXACT = ["rating_diff_v2", "b2b_d", "rest_d", "lost_d"];
  const V3_LIVE = ["rating_diff", "active_bpm_prev_d", "b2b_d", "heavy_b2b_d", "load4d_d", "tz_d", "orb_d", "ftr_d", "blowW_d", "lost_prev_d"];
  const V3_EXACT = M.FEATURES;

  const variants = [
    ["v2.1 baseline (live-like)", V2_LIVE, 0],
    ["v3 book-lag model (live-like)", V3_LIVE, M.RIDGE_LAMBDA],
    ["v2.1 baseline (exact outs)", V2_EXACT, 0],
    ["v3 book-lag model (exact outs)", V3_EXACT, M.RIDGE_LAMBDA]
  ];
  const results = variants.map(([l, X, lam]) => evaluate(rows, X, l, { lam }));
  for (const r of results) {
    const s3 = r.spread.find(s => s.edge_pts === 3), m3 = r.moneyline.find(m => m.edge === 0.03);
    console.log(`${r.label.padEnd(36)} miss ${r.miss_leo}/${r.miss_line}  brier ${r.brier_leo}/${r.brier_market}  ATS3+ ${s3.won}-${s3.lost} (${(s3.pct * 100).toFixed(1)}%)  ML+3%(-180..+180) ${m3.won}-${m3.bets - m3.won} (${m3.units >= 0 ? "+" : ""}${m3.units}u)`);
  }

  let audit = null;
  if (process.argv.includes("--audit") || process.argv.includes("--write")) {
    const bySeason = r => [2026, 2027].map(t => {
      const g = r._tested.filter(x => x.season === t);
      return `${t}: miss ${(g.reduce((s, x) => s + Math.abs(x.margin - x.pred), 0) / g.length).toFixed(3)} brier ${(g.reduce((s, x) => s + (x.p_home - (x.margin > 0 ? 1 : 0)) ** 2, 0) / g.length).toFixed(4)}`;
    }).join("  ");
    console.log("\nBy test season:");
    for (const r of results) console.log(`  ${r.label.padEnd(36)} ${bySeason(r)}`);
    console.log("\nCalibration (v3 exact):");
    const cal = calibration(results[3]._tested);
    console.log("  " + cal.map(b => `${b.bucket}: ${b.games} games, said ${b.stated}, won ${b.won}`).join(" | "));
    audit = { calibration: cal };
  }

  for (const r of results) delete r._tested;
  if (!process.argv.includes("--write")) return;

  const current = Math.max(...SEASONS);
  const train = rows.filter(r => r.season >= TRAIN_FROM && r.season < current);
  const fit = ols(train, V3_EXACT, M.RIDGE_LAMBDA);
  const sdOos = oosSd(rows, V3_EXACT, current, M.RIDGE_LAMBDA);
  const prev = finals[current - 1];
  const model = {
    model_version: M.MODEL_VERSION,
    season: current,
    trained_on: `${TRAIN_FROM}-${current - 1} regular seasons`,
    trained_at: new Date().toISOString().slice(0, 10),
    ridge_lambda: M.RIDGE_LAMBDA,
    coef: Object.fromEntries(Object.entries(fit.coef).map(([k, v]) => [k, +v.toFixed(4)])),
    resid_sd: +(sdOos || fit.resid_sd).toFixed(3),
    resid_sd_in_sample: +fit.resid_sd.toFixed(3),
    resid_sd_source: sdOos ? "walk-forward residuals" : "in-sample fit",
    lean_edge_pts: M.LEAN_EDGE,
    status_weight: M.STATUS_WEIGHT,
    prior_ratings: Object.fromEntries(Object.entries(prev).filter(([t]) => M.isNbaTeam(t)).map(([t, v]) => [t, +(M.PRIOR_REGRESS * v).toFixed(3)])),
    prior_player_values: endValues[current - 1],
    prior_player_bpm: endBpm[current - 1],
    prior_value_share: M.PRIOR_VALUE_SHARE
  };
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, "model.json"), JSON.stringify(model, null, 1) + "\n");
  fs.writeFileSync(path.join(OUT, "backtest.json"), JSON.stringify({
    generated: new Date().toISOString().slice(0, 10),
    model_version: M.MODEL_VERSION,
    note: "Walk-forward Leo NBA v3. Test seasons 2025-26 and 2026-27 to date against DraftKings lines. Lines are never a model input.",
    variants: results, audit
  }, null, 1) + "\n");
  console.log("Wrote data/nba/model.json (" + model.model_version + ") and data/nba/backtest.json");
})().catch(e => { console.error(e); process.exit(1); });
