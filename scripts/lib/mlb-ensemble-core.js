/*
  Leo MLB secondary models and ensemble (built 2026-11-28, Lynold's
  instruction: "Add secondary models and an ensemble average to Leo across
  NFL, NBA, and MLB"). Pure functions only, no network, no file writes, so the
  walk-forward backtest (scripts/backtest-mlb-ensemble.js) and the 2027 live
  path (scripts/lib/mlb-ensemble-live.js) run the exact same math.

  Three models, one shared input shape:

    Leo (single)     the live moneyline model in generate-member-lab.js. This
                     file does NOT reimplement it for live use; the live path
                     passes the published model_probability straight through.
                     singleCore() below is the backtest reproduction (see its
                     own comment for exactly what it does and does not carry).

    Elo model (A)    team Elo updated on results (margin-scaled, preseason
                     regression toward 1500), a flat home edge, plus a
                     starting pitcher rating: the starter's regressed runs-per-9
                     (half FIP, half ERA, this season plus half-weighted last
                     season, pulled toward league with 60 innings of average),
                     converted to Elo points.

    Run model (B)    Poisson regression (log link, ridge penalty) on runs for
                     each side: own offense (runs per game and a wOBA-style
                     rate from the team batting line, both shrunk toward last
                     season and league), opponent runs allowed per game, the
                     opposing starter's regressed FIP and ERA, home field, and
                     the league scoring level as an offset. Win chance comes
                     from a negative binomial on each side's expected runs
                     (dispersion fitted on training seasons).

    Ensemble         simple average of the three win chances and the three
                     projected run margins. No weights, no market input.

  The market line is never an input to any of this.
*/

const ELO_MEAN = 1500;
const PRESEASON_REGRESS = 1 / 3;
const SP_PRIOR_WEIGHT = 0.5;      // last season's innings count half
const SP_REGRESS_IP = 60;         // innings of league-average pulled in
const TEAM_SHRINK_GAMES = 35;     // games of prior pulled into team rates
const PRIOR_TO_LEAGUE = 0.4;      // last season's team rate regressed 40% to league

const logit = p => Math.log(p / (1 - p));
const sigmoid = x => 1 / (1 + Math.exp(-x));
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

// ---------- shared rate helpers ----------

// wOBA-style rate from a team batting line (2021-2025 average linear weights;
// exact season weights are not needed because it is used only relative to the
// league figure computed the same way).
function wobaFromLine(b) {
  const singles = b.h - b.d - b.t - b.hr;
  const ubb = b.bb - (b.ibb || 0);
  const den = b.ab + ubb + (b.sf || 0) + (b.hbp || 0);
  if (!(den > 0)) return null;
  return (0.69 * ubb + 0.72 * (b.hbp || 0) + 0.89 * singles + 1.27 * b.d + 1.62 * b.t + 2.10 * b.hr) / den;
}

// Pull a current-season rate toward a prior. prior is last season's figure for
// this team (or null for a new team), regressed PRIOR_TO_LEAGUE toward league.
function shrinkRate(cur, n, prior, league, k = TEAM_SHRINK_GAMES) {
  const p = Number.isFinite(prior) ? (1 - PRIOR_TO_LEAGUE) * prior + PRIOR_TO_LEAGUE * league : league;
  if (!(n > 0) || !Number.isFinite(cur)) return p;
  return (cur * n + p * k) / (n + k);
}

/*
  Starter rating. Inputs are plain totals so the live path can feed MLB
  statsapi season lines and the backtest can feed Retrosheet lines:
    cur / prev = { outs, er, so, bb, hbp, hr }   (prev may be null)
    league     = { era, fipConst }               (league ERA, FIP constant)
  Returns runs per 9 (lower is better) for FIP, ERA and their average, all
  regressed toward league by SP_REGRESS_IP innings.
*/
function starterRating(cur, prev, league) {
  const add = (a, b, w) => ({
    outs: (a.outs || 0) + w * (b ? b.outs || 0 : 0),
    er: (a.er || 0) + w * (b ? b.er || 0 : 0),
    so: (a.so || 0) + w * (b ? b.so || 0 : 0),
    bb: (a.bb || 0) + w * (b ? b.bb || 0 : 0),
    hbp: (a.hbp || 0) + w * (b ? b.hbp || 0 : 0),
    hr: (a.hr || 0) + w * (b ? b.hr || 0 : 0)
  });
  const t = add(cur || {}, prev, SP_PRIOR_WEIGHT);
  const ip = t.outs / 3;
  const lgFipRaw = league.era - league.fipConst;
  const fipRawSum = 13 * t.hr + 3 * (t.bb + t.hbp) - 2 * t.so; // per-inning numerator
  const fipRaw = (fipRawSum + lgFipRaw * SP_REGRESS_IP) / (ip + SP_REGRESS_IP);
  const fip = fipRaw + league.fipConst;
  const era = (9 * t.er + league.era * SP_REGRESS_IP) / (ip + SP_REGRESS_IP);
  return { fip, era, runs9: 0.5 * fip + 0.5 * era, ip_used: Math.round(ip * 10) / 10 };
}

// ---------- Model A: Elo ----------

function eloPregame(params, eloHome, eloAway, spHome, spAway, league) {
  // spAdj in Elo points: how many runs per 9 better than league, times c_sp.
  const adjH = params.c_sp * (league.era - spHome.runs9);
  const adjA = params.c_sp * (league.era - spAway.runs9);
  const diff = eloHome - eloAway + params.hfa + adjH - adjA;
  const p = 1 / (1 + Math.pow(10, -diff / 400));
  const margin = params.m0 + params.m1 * diff / 100;
  return { p, margin, diff };
}

function eloUpdate(params, ratings, home, away, pHome, homeRuns, awayRuns) {
  const homeWon = homeRuns > awayRuns ? 1 : 0;
  const m = Math.abs(homeRuns - awayRuns);
  const winnerDiff = (homeWon ? 1 : -1) * ((ratings[home] || ELO_MEAN) - (ratings[away] || ELO_MEAN));
  const mult = Math.log(m + 1) * (2.2 / (winnerDiff * 0.001 + 2.2));
  const delta = params.k * mult * (homeWon - pHome);
  ratings[home] = (ratings[home] || ELO_MEAN) + delta;
  ratings[away] = (ratings[away] || ELO_MEAN) - delta;
}

function eloNewSeason(ratings) {
  const out = {};
  for (const [t, r] of Object.entries(ratings)) out[t] = ELO_MEAN + (1 - PRESEASON_REGRESS) * (r - ELO_MEAN);
  return out;
}

// ---------- Model B: run model ----------

// Feature vector for one side's run expectation. All inputs already shrunk.
//   off  = { rpg, woba }      batting team
//   opp  = { rapg }           fielding team
//   sp   = starterRating()    fielding team's starter
//   lg   = { rpg, woba, era }
function runFeatures(off, opp, sp, isHome, lg) {
  return [
    1,
    Math.log(off.rpg / lg.rpg),
    Math.log(off.woba / lg.woba),
    Math.log(opp.rapg / lg.rpg),
    Math.log(sp.fip / lg.era),
    Math.log(sp.era / lg.era),
    isHome ? 1 : 0
  ];
}
const RUN_FEATURE_NAMES = ["intercept", "log_off_rpg", "log_off_woba", "log_opp_rapg", "log_sp_fip", "log_sp_era", "home"];

function runLambda(beta, x, lgRpg) {
  let z = Math.log(lgRpg);
  for (let i = 0; i < x.length; i++) z += beta[i] * x[i];
  return Math.exp(z);
}

// Negative binomial pmf table up to maxK. Var = mu + mu^2 / r.
function nbPmf(mu, r, maxK = 30) {
  const p = r / (r + mu);
  const out = new Array(maxK + 1);
  let v = Math.pow(p, r);
  out[0] = v;
  for (let k = 1; k <= maxK; k++) {
    v = v * ((k - 1 + r) / k) * (1 - p);
    out[k] = v;
  }
  return out;
}

function runWinProb(lamH, lamA, r) {
  const ph = nbPmf(lamH, r), pa = nbPmf(lamA, r);
  let win = 0, tie = 0;
  let cumA = 0;
  for (let k = 0; k < ph.length; k++) {
    tie += ph[k] * pa[k];
    win += ph[k] * cumA;
    cumA += pa[k];
  }
  const total = win + tie + (1 - win - tie);
  // A tie on the full-game distribution is an extra-innings game; split it in
  // proportion to each side's run expectation.
  return (win + tie * (lamH / (lamH + lamA))) / total;
}

// Poisson ridge regression via IRLS. rows: { x: [...], y, offset }.
function fitPoissonRidge(rows, lambda = 2, iters = 25) {
  const d = rows[0].x.length;
  let beta = new Array(d).fill(0);
  for (let it = 0; it < iters; it++) {
    const H = Array.from({ length: d }, () => new Array(d).fill(0));
    const g = new Array(d).fill(0);
    for (const row of rows) {
      let z = row.offset;
      for (let i = 0; i < d; i++) z += beta[i] * row.x[i];
      const mu = Math.exp(z);
      const resid = row.y - mu;
      for (let i = 0; i < d; i++) {
        g[i] += resid * row.x[i];
        for (let j = 0; j < d; j++) H[i][j] += mu * row.x[i] * row.x[j];
      }
    }
    for (let i = 1; i < d; i++) { g[i] -= lambda * beta[i]; H[i][i] += lambda; } // no penalty on intercept
    const step = solve(H, g);
    let maxStep = 0;
    for (let i = 0; i < d; i++) { beta[i] += step[i]; maxStep = Math.max(maxStep, Math.abs(step[i])); }
    if (maxStep < 1e-8) break;
  }
  return beta;
}

// Method-of-moments NB dispersion from training rows and fitted means.
function fitNbDispersion(pairs) {
  let num = 0, den = 0;
  for (const { y, mu } of pairs) { num += mu * mu; den += (y - mu) * (y - mu) - mu; }
  return den > 0 ? num / den : 50;
}

function solve(A, b) {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
    [M[c], M[piv]] = [M[piv], M[c]];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c] / M[c][c];
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((row, i) => row[n] / row[i]);
}

function runPregame(params, homeSide, awaySide, lg) {
  // homeSide/awaySide = { off: {rpg, woba}, def: {rapg}, sp: starterRating() }
  const xH = runFeatures(homeSide.off, awaySide.def, awaySide.sp, true, lg);
  const xA = runFeatures(awaySide.off, homeSide.def, homeSide.sp, false, lg);
  const lamH = runLambda(params.beta, xH, lg.rpg);
  const lamA = runLambda(params.beta, xA, lg.rpg);
  return { p: runWinProb(lamH, lamA, params.nb_r), margin: lamH - lamA, proj_home: lamH, proj_away: lamA };
}

// ---------- Leo single: margin bridge ----------

// Leo (single) publishes a win chance; its run projection carries zero weight
// in the live probability (RUN_MODEL_WEIGHT = 0). For the ensemble margin, the
// single's margin is its win chance mapped to runs by a line fitted on
// training seasons: margin = s0 + s1 * logit(p).
function singleMargin(params, p) {
  const q = clamp(p, 0.02, 0.98);
  return params.s0 + params.s1 * logit(q);
}

// ---------- Ensemble ----------

function ensemble(reads) {
  // reads: [{p, margin}, ...] -- any missing model drops out of the average
  // and the result says so, so a page never shows a three-model label over a
  // two-model number.
  const ok = reads.filter(r => r && Number.isFinite(r.p) && Number.isFinite(r.margin));
  if (!ok.length) return null;
  const p = ok.reduce((s, r) => s + r.p, 0) / ok.length;
  const margin = ok.reduce((s, r) => s + r.margin, 0) / ok.length;
  return { p, margin, models_used: ok.length };
}

// ---------- scoring ----------

function scoreRows(rows, key) {
  let n = 0, right = 0, brier = 0, ll = 0, mae = 0;
  for (const r of rows) {
    const m = r[key];
    if (!m || !Number.isFinite(m.p)) continue;
    const y = r.homeWon;
    const p = clamp(m.p, 1e-6, 1 - 1e-6);
    n++;
    right += (p >= 0.5 ? 1 : 0) === y ? 1 : 0;
    brier += (p - y) * (p - y);
    ll += -(y * Math.log(p) + (1 - y) * Math.log(1 - p));
    mae += Math.abs(m.margin - r.margin);
  }
  return n ? { n, winner_pct: right / n, margin_miss: mae / n, brier: brier / n, log_loss: ll / n } : null;
}

module.exports = {
  ELO_MEAN, PRESEASON_REGRESS, SP_PRIOR_WEIGHT, SP_REGRESS_IP, TEAM_SHRINK_GAMES, PRIOR_TO_LEAGUE,
  RUN_FEATURE_NAMES,
  logit, sigmoid, clamp,
  wobaFromLine, shrinkRate, starterRating,
  eloPregame, eloUpdate, eloNewSeason,
  runFeatures, runLambda, runWinProb, nbPmf, fitPoissonRidge, fitNbDispersion, runPregame,
  singleMargin, ensemble, scoreRows
};
