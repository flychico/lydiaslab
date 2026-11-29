/**
 * Leo NBA secondary models and the ensemble (Lynold, 2026-11-28: "Add secondary models and an ensemble
 * average to Leo"). Leo (single) is the live leo-nba model in nba-model.js and does not change.
 *
 *   Elo model (Secondary A): team Elo with home court and a margin of victory multiplier. K, home court and
 *     the share of a rating carried into the next season are tuned on earlier seasons only. Elo points become
 *     a margin with a fit on earlier seasons. The star-player term is Leo's injury term, unchanged: the live
 *     model's coefficient times the value missing from the injury report (prior-season values, day-to-day 0.4).
 *
 *   Efficiency model (Secondary B): ridge regression of the home margin on recent offensive rating, defensive
 *     rating and pace (points and possessions per 100, two speeds: a 5 game and a 20 game half life), rest days,
 *     back to backs and home court, plus the same injury term.
 *
 *   Ensemble: the simple average of the three win chances and the three margins.
 *
 * Nothing here reads a betting line. The market is only what the calls are graded against.
 * Coefficients and each team's start of season ratings live in data/nba/ensemble-model.json, written by
 * scripts/train-nba-ensemble.js (which is also the walk-forward backtest).
 */
const M = require("./nba-model");

const ENS_VERSION = "leo-nba-ens-v1";
const ELO_MEAN = 1500;
const HL_FAST = 5, HL_SLOW = 20;          // half lives in games for the efficiency averages
const EFF_CARRY = 0.6;                    // share of last season's gap from league average carried into a new season
const LEAGUE = { off: 112, pace: 99 };    // only seeds the very first season of a run
const EFF_FEATURES = ["off_fast_d", "def_fast_d", "off_slow_d", "def_slow_d", "pace_d", "rest_d", "b2b_d"];
const NAMES = { single: "Leo (single)", elo: "Elo model", eff: "Efficiency model", ensemble: "Ensemble (average of the three)" };

const n = v => { const x = parseFloat(v); return Number.isFinite(x) ? x : null; };

/** Possessions per game from the team box score file: { game_id: possessions } (average of both teams' estimates). */
async function loadPossessions(season, opts) {
  const rows = M.parseCsv(await M.download("team", season, opts),
    ["game_id", "season_type", "team_abbreviation", "field_goals_attempted", "offensive_rebounds", "total_turnovers", "turnovers", "free_throws_attempted"]);
  const by = {};
  for (const r of rows) {
    if (r.season_type !== "2") continue;
    const fga = n(r.field_goals_attempted), orb = n(r.offensive_rebounds), tov = n(r.total_turnovers) ?? n(r.turnovers), fta = n(r.free_throws_attempted);
    if ([fga, orb, tov, fta].some(v => v == null)) continue;
    (by[r.game_id] = by[r.game_id] || []).push(fga - orb + tov + 0.44 * fta);
  }
  const out = {};
  for (const [id, v] of Object.entries(by)) if (v.length === 2 && v[0] > 60 && v[1] > 60) out[id] = (v[0] + v[1]) / 2;
  return out;
}

// ---------- Elo ----------
const eloP = d => 1 / (1 + Math.pow(10, -d / 400));
/** Carry ratings into a new season: mean + carry x (rating - mean). Teams not seen start at the mean. */
function eloCarry(ratings, teams, carry) {
  return Object.fromEntries(teams.map(t => [t, ELO_MEAN + carry * ((ratings[t] ?? ELO_MEAN) - ELO_MEAN)]));
}
/**
 * Run Elo over games in date order from start ratings. Each game gets g.elo_d (home minus away, before the game).
 * Margin of victory multiplier: ((|margin| + 3) ^ 0.8) / (7.5 + 0.006 x winner's Elo edge with home court).
 */
function eloRun(games, start, { K, H }, onGame) {
  const r = { ...start };
  for (const g of games) {
    const eh = r[g.home] ?? ELO_MEAN, ea = r[g.away] ?? ELO_MEAN, d = eh - ea + H;
    if (onGame) onGame(g, eh - ea, eloP(d));
    if (!Number.isFinite(g.margin) || g.margin === 0) continue;
    const y = g.margin > 0 ? 1 : 0, win = y ? d : -d;
    const mult = Math.pow(Math.abs(g.margin) + 3, 0.8) / (7.5 + 0.006 * win);
    const delta = K * mult * (y - eloP(d));
    r[g.home] = eh + delta; r[g.away] = ea - delta;
  }
  return r;
}

// ---------- efficiency ----------
const alpha = hl => 1 - Math.pow(0.5, 1 / hl);
function effStart(prevEnd, teams, carry = EFF_CARRY) {
  const lg = prevEnd && prevEnd._league ? prevEnd._league : { off: LEAGUE.off, pace: LEAGUE.pace };
  const s = { _league: { ...lg } };
  for (const t of teams) {
    const p = prevEnd && prevEnd[t];
    const off = p ? lg.off + carry * (p.slow.off - lg.off) : lg.off, def = p ? lg.off + carry * (p.slow.def - lg.off) : lg.off;
    const pace = p ? lg.pace + carry * (p.slow.pace - lg.pace) : lg.pace;
    s[t] = { fast: { off, def, pace }, slow: { off, def, pace } };
  }
  return s;
}
/**
 * Run the efficiency averages over games in date order. poss[game_id] gives possessions; a game without a box
 * score (an ESPN final the release file does not have yet) uses the two teams' slow pace.
 * onGame(g, home state, away state) is called before each game is added.
 */
function effRun(games, start, poss, onGame) {
  const s = JSON.parse(JSON.stringify(start)), lg = s._league, aF = alpha(HL_FAST), aS = alpha(HL_SLOW), aL = alpha(400);
  const team = t => s[t] || (s[t] = { fast: { off: lg.off, def: lg.off, pace: lg.pace }, slow: { off: lg.off, def: lg.off, pace: lg.pace } });
  for (const g of games) {
    const H = team(g.home), A = team(g.away);
    if (onGame) onGame(g, H, A, lg);
    if (!Number.isFinite(g.hs) || !Number.isFinite(g.as)) continue;
    const p = poss && poss[g.game_id] ? poss[g.game_id] : (H.slow.pace + A.slow.pace) / 2;
    const ho = 100 * g.hs / p, ao = 100 * g.as / p;
    for (const [T, o, d] of [[H, ho, ao], [A, ao, ho]]) for (const [k, a] of [["fast", aF], ["slow", aS]]) {
      T[k].off += a * (o - T[k].off); T[k].def += a * (d - T[k].def); T[k].pace += a * (p - T[k].pace);
    }
    lg.off += aL * ((ho + ao) / 2 - lg.off); lg.pace += aL * (p - lg.pace);
  }
  return s;
}
function effFeatures(H, A, rest_d, b2b_d) {
  return {
    off_fast_d: H.fast.off - A.fast.off, def_fast_d: H.fast.def - A.fast.def,
    off_slow_d: H.slow.off - A.slow.off, def_slow_d: H.slow.def - A.slow.def,
    pace_d: H.slow.pace - A.slow.pace, rest_d, b2b_d
  };
}

// ---------- fitting ----------
/** Least squares with an unpenalised intercept and a ridge penalty lambda on standardised features. y = row.target. */
function ridge(rows, X, lambda) {
  const mu = X.map(c => rows.reduce((s, r) => s + r[c], 0) / rows.length);
  const sd = X.map((c, i) => Math.sqrt(rows.reduce((s, r) => s + (r[c] - mu[i]) ** 2, 0) / rows.length) || 1);
  const k = X.length + 1, A = Array.from({ length: k }, () => new Array(k).fill(0)), b = new Array(k).fill(0);
  for (const r of rows) {
    const x = [1, ...X.map((c, i) => (r[c] - mu[i]) / sd[i])];
    for (let i = 0; i < k; i++) { b[i] += x[i] * r.target; for (let j = 0; j < k; j++) A[i][j] += x[i] * x[j]; }
  }
  for (let i = 1; i < k; i++) A[i][i] += lambda;
  for (let i = 0; i < k; i++) A[i][i] += 1e-9;
  const w = M.solve(A, b);
  const coef = {}; let icpt = w[0];
  X.forEach((c, i) => { coef[c] = w[i + 1] / sd[i]; icpt -= w[i + 1] * mu[i] / sd[i]; });
  coef.intercept = icpt;
  const pred = r => coef.intercept + X.reduce((s, c) => s + coef[c] * r[c], 0);
  const res = rows.map(r => r.target - pred(r)), m = res.reduce((s, v) => s + v, 0) / res.length;
  return { coef, pred, sd: Math.sqrt(res.reduce((s, v) => s + (v - m) ** 2, 0) / res.length) };
}

// ---------- prediction ----------
/** Elo model: margin = intercept + slope x Elo gap + Leo's injury term. */
function predictElo(em, elo_d, lost_d, injCoef) {
  const margin = em.intercept + em.slope * elo_d + injCoef * lost_d;
  return { home_margin: margin, p_home: M.normCdf(margin / em.resid_sd) };
}
function predictEff(fm, f, lost_d, injCoef) {
  const margin = fm.coef.intercept + EFF_FEATURES.reduce((s, c) => s + fm.coef[c] * f[c], 0) + injCoef * lost_d;
  return { home_margin: margin, p_home: M.normCdf(margin / fm.resid_sd) };
}
/** The ensemble: simple average of the three win chances and margins. */
function average(parts) {
  const xs = parts.filter(x => x && Number.isFinite(x.p_home) && Number.isFinite(x.home_margin));
  if (xs.length !== 3) return null;
  return { home_margin: xs.reduce((s, x) => s + x.home_margin, 0) / 3, p_home: xs.reduce((s, x) => s + x.p_home, 0) / 3 };
}

/**
 * Live: the Elo and efficiency state for a season up to (not including) date.
 * games: this season's finals (release file plus ESPN finals), each { game_id, date, home, away, hs, as, margin }.
 */
function liveState(ens, games, poss, date) {
  const prev = games.filter(g => g.date < date).sort((a, b) => a.date.localeCompare(b.date) || String(a.game_id).localeCompare(String(b.game_id)));
  const elo = eloRun(prev, ens.elo.start, ens.elo);
  const eff = effRun(prev, ens.eff.start, poss);
  return { elo, eff };
}
/** Live: the four rows for one game. leo = { home_margin, p_home } from Leo (single). */
function liveModels(ens, state, injCoef, g, f, leo) {
  const elo = predictElo(ens.elo, (state.elo[g.home] ?? ELO_MEAN) - (state.elo[g.away] ?? ELO_MEAN), f.lost_d, injCoef);
  const lg = state.eff._league, blank = { off: lg.off, def: lg.off, pace: lg.pace };
  const H = state.eff[g.home] || { fast: blank, slow: blank }, A = state.eff[g.away] || { fast: blank, slow: blank };
  const eff = predictEff(ens.eff, effFeatures(H, A, f.rest_d, f.b2b_d), f.lost_d, injCoef);
  const single = { home_margin: leo.home_margin, p_home: leo.p_home };
  const ensemble = average([single, elo, eff]);
  const r = x => ({ home_margin: Math.round(x.home_margin * 10) / 10, p_home: +x.p_home.toFixed(3) });
  return { version: ens.model_version, single: r(single), elo: r(elo), eff: r(eff), ensemble: r(ensemble) };
}

module.exports = {
  ENS_VERSION, NAMES, EFF_FEATURES, HL_FAST, HL_SLOW, EFF_CARRY, ELO_MEAN,
  loadPossessions, eloP, eloCarry, eloRun, effStart, effRun, effFeatures, ridge,
  predictElo, predictEff, average, liveState, liveModels
};
