/**
 * Leo NFL secondary models and the ensemble average (DEC pending; Lynold's
 * Nov 28 task "Add secondary models and an ensemble average to Leo").
 *
 * ONE COPY, shared by scripts/backtest-nfl-ensemble.js (walk-forward test),
 * scripts/train-nfl-ensemble.js (live fit) and scripts/generate-nfl-model.js
 * (live reads). Leo (single) is untouched: leo-nflml-v2.2 win chance (v2.1 before Dec 3) and
 * leo-nflmargin-v2.1 margin.
 *
 * Elo model (Secondary Model A, leo-nfl-elo-v1)
 *   Team Elo plus a separate QB Elo for the starting quarterback.
 *   Strength gap D = (home team Elo - away team Elo) + (home QB Elo - away QB Elo)
 *                    + home field (48 points; 0 at a neutral site).
 *   After each game both the team and the QB ratings move by
 *   K x MOV x (result - expected), K = 20, MOV = ln(|margin| + 1) x 2.2 / (0.001 x D_winner + 2.2).
 *   Between seasons team Elo moves a third of the way back to 1500, QB Elo a
 *   quarter. A QB with no starts enters at 1450 (below an average starter).
 *   Win chance = 1 / (1 + 10^(-a x D / 400)); margin = D / scale. a and scale
 *   are fitted on earlier seasons only.
 *
 * Efficiency model (Secondary Model B, leo-nfl-eff-v1)
 *   Ridge regression (standardized inputs, no intercept, lambda 1) of the final
 *   margin on home minus away:
 *     epa_off_d  offensive EPA per play     sr_off_d  offensive success rate
 *     epa_def_d  EPA per play allowed       sr_def_d  success rate allowed
 *     pace_d     offensive plays per game
 *     qb_diff    the live model's starting QB input (replacement prior)
 *     home       1 unless neutral site      rest_d    days of rest, capped at 14
 *   Recent form: each team's earlier games weighted 0.85 per game back, games
 *   from last season at half weight, shrunk toward the league with 120 plays.
 *   Win chance = normal(margin / residual SD of the fit).
 *
 * Ensemble: the simple average of the three win chances and the three margins.
 *
 * No sportsbook number (line, price, implied chance) is an input anywhere here.
 * Pure: rows in, numbers out.
 */
"use strict";
const ELO_VERSION = "leo-nfl-elo-v1";
const EFF_VERSION = "leo-nfl-eff-v1";
const ENS_VERSION = "leo-nfl-ens-v1";
const ELO = { K: 20, HFA: 48, START: 1500, TEAM_REVERT: 1 / 3, QB_REVERT: 1 / 4, QB_NEW: 1450, FROM: 2005 };
const EFF = { DECAY: 0.85, LAST_SEASON_W: 0.5, MAX_GAMES: 16, SHRINK_PLAYS: 120, REST_CAP: 14, LAMBDA: 1 };
const EFF_FEATURES = ["epa_off_d", "epa_def_d", "sr_off_d", "sr_def_d", "pace_d", "qb_diff", "home", "rest_d"];

const n = v => { const x = typeof v === "number" ? v : Number.parseFloat(v); return Number.isFinite(x) ? x : null; };
const qbKey = name => String(name || "").toLowerCase().replace(/\b(jr|sr|ii|iii|iv|v)\b\.?/g, "").replace(/[^a-z]/g, "");
function normCdf(z) {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const d = 0.3989423 * Math.exp(-z * z / 2);
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return z > 0 ? 1 - p : p;
}
const TEAM_ALIAS = { STL: "LA", SD: "LAC", OAK: "LV" };
const normTeam = t => TEAM_ALIAS[t] || t;
const done = g => ["REG", "WC", "DIV", "CON", "SB"].includes(g.game_type) && g.home_score !== "" && g.away_score !== "" && n(g.home_score) != null;
const byDate = (a, b) => (a.gameday || "").localeCompare(b.gameday || "") || (a.gametime || "").localeCompare(b.gametime || "") || a.game_id.localeCompare(b.game_id);

// ---------------------------------------------------------------- Elo model
/**
 * Runs Elo through every finished game before `cutoff` (a gameday string,
 * exclusive), from ELO.FROM. Returns { team, qb, season, log } where log holds
 * each game's pregame D (for fitting the scales) when opts.log is set.
 */
function eloRun(games, cutoff, opts = {}) {
  const team = {}, qb = {}, log = [];
  let season = null;
  const list = games.filter(g => done(g) && +g.season >= ELO.FROM && (!cutoff || g.gameday < cutoff)).sort(byDate);
  for (const g of list) {
    if (+g.season !== season) {
      if (season != null) {
        for (const t in team) team[t] = ELO.START + (team[t] - ELO.START) * (1 - ELO.TEAM_REVERT);
        for (const q in qb) qb[q] = ELO.QB_NEW + (qb[q] - ELO.QB_NEW) * (1 - ELO.QB_REVERT);
      }
      season = +g.season;
    }
    const h = normTeam(g.home_team), a = normTeam(g.away_team);
    const qh = qbKey(g.home_qb_name), qa = qbKey(g.away_qb_name);
    const D = eloGap({ team, qb }, h, a, g.home_qb_name, g.away_qb_name, g.location === "Neutral");
    const m = n(g.home_score) - n(g.away_score);
    if (opts.log) log.push({ season, gameday: g.gameday, game_id: g.game_id, D, margin: m, home_win: m > 0 ? 1 : m < 0 ? 0 : 0.5 });
    const E = 1 / (1 + Math.pow(10, -D / 400));
    const res = m > 0 ? 1 : m < 0 ? 0 : 0.5;
    const dW = m > 0 ? D : m < 0 ? -D : 0;
    const mult = m === 0 ? 1 : Math.log(Math.abs(m) + 1) * 2.2 / (0.001 * dW + 2.2);
    const delta = ELO.K * mult * (res - E);
    team[h] = (team[h] ?? ELO.START) + delta; team[a] = (team[a] ?? ELO.START) - delta;
    if (qh) qb[qh] = (qb[qh] ?? ELO.QB_NEW) + delta;
    if (qa) qb[qa] = (qb[qa] ?? ELO.QB_NEW) - delta;
  }
  return { team, qb, season, log };
}
/** Pregame strength gap, home minus away, in Elo points. */
function eloGap(state, home, away, homeQb, awayQb, neutral) {
  const t = x => state.team[normTeam(x)] ?? ELO.START;
  const q = x => { const k = qbKey(x); return k ? (state.qb[k] ?? ELO.QB_NEW) : ELO.QB_NEW; };
  return (t(home) - t(away)) + (q(homeQb) - q(awayQb)) + (neutral ? 0 : ELO.HFA);
}
/** Fit a (win chance slope) and scale (Elo points per point of margin) on logged games. */
function eloFit(log) {
  const rows = log.filter(r => r.home_win !== 0.5);
  let best = null;
  for (let a = 0.3; a <= 2.001; a += 0.01) {
    let ll = 0;
    for (const r of rows) { const p = 1 / (1 + Math.pow(10, -a * r.D / 400)); ll += r.home_win ? Math.log(p) : Math.log(1 - p); }
    if (!best || ll > best.ll) best = { a, ll };
  }
  const sxx = log.reduce((s, r) => s + r.D * r.D, 0), sxy = log.reduce((s, r) => s + r.D * r.margin, 0);
  return { a: +best.a.toFixed(2), scale: +(sxx / sxy).toFixed(3), n: log.length };
}
function eloPredict(fit, D) {
  return { home_prob: 1 / (1 + Math.pow(10, -fit.a * D / 400)), margin: D / fit.scale, gap: D };
}

// --------------------------------------------------------- efficiency model
/**
 * eff: team game rows from lib/nfl-pbp-efficiency.js. Returns the team's form
 * before `cutoff` (gameday, exclusive) in `season`: games this season and last.
 */
function teamForm(effByTeam, team, season, cutoff, league) {
  const rows = (effByTeam[team] || []).filter(r => (r.season === season && r.game_date < cutoff) || r.season === season - 1);
  const recent = rows.slice(-EFF.MAX_GAMES).reverse();
  let w = 0, p = 0, e = 0, s = 0, dp = 0, de = 0, ds = 0, games = 0;
  recent.forEach((r, i) => {
    const wt = Math.pow(EFF.DECAY, i) * (r.season === season ? 1 : EFF.LAST_SEASON_W);
    w += wt; p += wt * r.plays; e += wt * r.epa; s += wt * r.succ; dp += wt * r.d_plays; de += wt * r.d_epa; ds += wt * r.d_succ;
    if (r.season === season) games++;
  });
  const g0 = w ? w / recent.length : 1;                 // one average game, in the same weight units
  const k = EFF.SHRINK_PLAYS * g0, kg = 2 * g0;          // 120 plays; two games for pace
  return {
    epa_off: (e + k * league.epa) / (p + k), sr_off: (s + k * league.sr) / (p + k),
    epa_def: (de + k * league.epa) / (dp + k), sr_def: (ds + k * league.sr) / (dp + k),
    pace: (p + kg * league.pace) / (w + kg),
    games_this_season: games
  };
}
function leagueOf(effRows) {
  const pl = effRows.reduce((s, r) => s + r.plays, 0) || 1;
  return { epa: effRows.reduce((s, r) => s + r.epa, 0) / pl, sr: effRows.reduce((s, r) => s + r.succ, 0) / pl,
    pace: pl / (effRows.length || 1) };
}
function indexEff(effRows) {
  const by = {};
  for (const r of effRows) (by[r.team] = by[r.team] || []).push(r);
  for (const t in by) by[t].sort((a, b) => a.game_date.localeCompare(b.game_date));
  return by;
}
/** Feature row for one game (home minus away). qbDiff: the live moneyline input. */
function effRow(effByTeam, league, g, qbDiff) {
  const s = +g.season, H = teamForm(effByTeam, g.home_team, s, g.gameday, league), A = teamForm(effByTeam, g.away_team, s, g.gameday, league);
  const rest = x => Math.min(EFF.REST_CAP, n(x) ?? 7);
  return {
    epa_off_d: H.epa_off - A.epa_off, epa_def_d: H.epa_def - A.epa_def,
    sr_off_d: H.sr_off - A.sr_off, sr_def_d: H.sr_def - A.sr_def,
    pace_d: H.pace - A.pace, qb_diff: n(qbDiff) ?? 0,
    home: g.location === "Neutral" ? 0 : 1, rest_d: rest(g.home_rest) - rest(g.away_rest),
    _home: H, _away: A
  };
}
function solve(A, b) {
  const k = b.length; A = A.map(r => r.slice()); b = b.slice();
  for (let c = 0; c < k; c++) {
    let p = c; for (let r = c + 1; r < k; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    [A[c], A[p]] = [A[p], A[c]]; [b[c], b[p]] = [b[p], b[c]];
    for (let r = 0; r < k; r++) { if (r === c) continue; const f = A[r][c] / A[c][c]; for (let j = c; j < k; j++) A[r][j] -= f * A[c][j]; b[r] -= f * b[c]; }
  }
  return b.map((v, i) => v / A[i][i]);
}
/** rows: feature rows with .margin. Standardized scale (no centering, so 0 stays 0), no intercept. */
function effFit(rows, lambda = EFF.LAMBDA) {
  const F = EFF_FEATURES, k = F.length;
  const sd = F.map(f => Math.sqrt(rows.reduce((s, r) => s + r[f] * r[f], 0) / rows.length) || 1);
  const A = Array.from({ length: k }, () => new Array(k).fill(0)), b = new Array(k).fill(0);
  for (const r of rows) {
    const x = F.map((f, i) => r[f] / sd[i]);
    for (let i = 0; i < k; i++) { b[i] += x[i] * r.margin; for (let j = 0; j < k; j++) A[i][j] += x[i] * x[j]; }
  }
  for (let i = 0; i < k; i++) A[i][i] += lambda;
  const w = solve(A, b).map((v, i) => v / sd[i]);
  const model = { features: F, beta: w, coefficients: Object.fromEntries(F.map((f, i) => [f, w[i]])) };
  const res = rows.map(r => r.margin - effMargin(model, r));
  model.resid_sd = Math.sqrt(res.reduce((s, x) => s + x * x, 0) / Math.max(1, rows.length - k));
  return model;
}
function effMargin(model, r) { return model.features.reduce((s, f, i) => s + model.beta[i] * (n(r[f]) ?? 0), 0); }
function effPredict(model, r) { const m = effMargin(model, r); return { margin: m, home_prob: normCdf(m / model.resid_sd) }; }

// ------------------------------------------------------------------ ensemble
/** Each of single, elo, eff: { home_prob, margin }. Simple average of the three. */
function ensemble(single, elo, eff) {
  const parts = [single, elo, eff].filter(x => x && Number.isFinite(x.home_prob) && Number.isFinite(x.margin));
  if (parts.length < 3) return null;
  return { home_prob: parts.reduce((s, x) => s + x.home_prob, 0) / 3, margin: parts.reduce((s, x) => s + x.margin, 0) / 3 };
}

module.exports = { ELO_VERSION, EFF_VERSION, ENS_VERSION, ELO, EFF, EFF_FEATURES, qbKey, normCdf,
  eloRun, eloGap, eloFit, eloPredict, teamForm, leagueOf, indexEff, effRow, effFit, effMargin, effPredict, ensemble };
