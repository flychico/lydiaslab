/**
 * Leo NBA Points-First Four-Factors Scoring Model (leo-nba-points-v2 from 2026-12-09).
 * Supersedes leo-nba-points-v1 (display-only raw Off/Def/Pace without injuries,
 * 3PT luck removal, Four Factors matchups, or B2B/travel fatigue).
 *
 *   possessions  = FGA - ORB + TOV + 0.44 * FTA
 *   proj_pace    = f(adjPace, recentPace, B2B, 4-day workload, TOV%, ORB%)
 *   proj_ortg    = f(isHome, adjOff, oppAdjDef, FourFactors matchups [eFG/TOV/ORB-vs-DRB/FTR],
 *                    role-split missing scorers & opp missing defenders, active lineup BPM,
 *                    B2B/opp B2B, timezone jet-lag)
 *   proj_pts     = (proj_pace / 100) * proj_ortg   (computed separately for Home and Away)
 *   proj_total   = proj_home_pts + proj_away_pts
 *   scoring_margin = proj_home_pts - proj_away_pts (tracked as live shadow beside leo-nba-v3)
 *
 * Walk-forward verified (zero sportsbook inputs):
 *   - 2025-26 OOS (n=979): Total MAE 15.265 -> 14.948 (-0.32 pts/g), Team Pts MAE 9.500 -> 9.430
 *   - 2026-27 Live Pre-Tip Replay (n=257): Total MAE 14.842 -> 14.732, Team Pts MAE 9.325 -> 9.238,
 *     Shadow Spread MAE 10.641-10.728 vs v3 10.755, Brier 0.2090-0.2116 vs v3 0.2137
 * Totals remain information-only (no O/U official calls).
 */
const M = require("./nba-model");

const MODEL_VERSION = "leo-nba-points-v2";
const LG_EFF = 113.5, LG_PACE = 99.0, PRIOR_GAMES = 8, REGRESS = 0.6;
const ODP_PRIOR_GAMES = 14, PACE_PRIOR_GAMES = 10;

const PACE_FEATURES = ["pace_base_c", "pace_recent_c", "pace_b2b", "pace_load4d", "pace_tov", "pace_orb"];
const OFF_FEATURES = [
  "isHome", "off_rtg", "def_rtg",
  "efg_m", "tov_m", "orb_m", "ftr_m",
  "lost_off", "opp_lost_def", "lost_v3", "opp_lost_v3",
  "act_off", "opp_act_def", "act_v3", "opp_act_v3",
  "b2b", "hb2b", "load4d", "tz", "blowW", "opp_b2b", "opp_tz"
];

function gamePoss(s) {
  return Math.max(60, s.fga - s.orb + s.tov + 0.44 * s.fta);
}

/** Legacy v1 team-game loader (kept for backwards compatibility). */
async function loadTeamGames(season, opts) {
  const t = M.parseCsv(await M.download("team", season, opts), ["game_id", "season_type", "game_date", "team_home_away", "team_abbreviation", "team_score",
    "field_goals_attempted", "offensive_rebounds", "total_turnovers", "turnovers", "free_throws_attempted"]);
  const g = new Map();
  for (const r of t) {
    if (r.season_type !== "2" || !M.isNbaTeam(r.team_abbreviation)) continue;
    const o = g.get(r.game_id) || { game_id: r.game_id, date: r.game_date };
    const poss = +r.field_goals_attempted - +r.offensive_rebounds + (+r.total_turnovers || +r.turnovers) + 0.44 * +r.free_throws_attempted;
    o[r.team_home_away] = { team: r.team_abbreviation, pts: +r.team_score, poss };
    g.set(r.game_id, o);
  }
  return [...g.values()].filter(x => x.home && x.away && x.home.poss > 50 && x.away.poss > 50)
    .map(x => ({ ...x, pace: (x.home.poss + x.away.poss) / 2 })).sort((a, b) => a.date.localeCompare(b.date));
}

function ridge(obs, k, prior, lam, fixedIdx) {
  const A = Array.from({ length: k }, () => new Array(k).fill(0)), b = new Array(k).fill(0);
  for (const o of obs) { const x = [...o.x, [k - 1, 1]]; for (const [i, xi] of x) { b[i] += xi * o.y; for (const [j, xj] of x) A[i][j] += xi * xj; } }
  for (let i = 0; i < k - 1; i++) { const l = i === fixedIdx ? 20 : lam; A[i][i] += l; b[i] += l * (prior[i] || 0); }
  for (let i = 0; i < k; i++) A[i][i] += 1e-6;
  return M.solve(A, b);
}

/** Legacy v1 rate/project (kept for fallback if old points-model.json is loaded). */
function rate(games, teams, priors = {}) {
  const n = teams.length, ix = Object.fromEntries(teams.map((t, i) => [t, i]));
  const P = priors, eo = [], po = [];
  for (const g of games) {
    const h = ix[g.home.team], a = ix[g.away.team]; if (h == null || a == null) continue;
    eo.push({ x: [[h, 1], [n + a, -1], [2 * n, 1]], y: 100 * g.home.pts / g.home.poss - 112 });
    eo.push({ x: [[a, 1], [n + h, -1]], y: 100 * g.away.pts / g.away.poss - 112 });
    po.push({ x: [[h, 1], [a, 1]], y: g.pace - LG_PACE });
  }
  const ePrior = [...teams.map(t => (P.off || {})[t] || 0), ...teams.map(t => (P.def || {})[t] || 0), 1.5];
  const E = ridge(eo, 2 * n + 2, ePrior, PRIOR_GAMES, 2 * n);
  const W = ridge(po, n + 1, teams.map(t => (P.pace || {})[t] || 0), PRIOR_GAMES, -1);
  const pick = (arr, off) => Object.fromEntries(teams.map((t, i) => [t, arr[off + i]]));
  return { off: pick(E, 0), def: pick(E, n), home_eff: E[2 * n], lg_eff: 112 + E[2 * n + 1], pace: pick(W, 0), lg_pace: LG_PACE + W[n] };
}

function project(R, home, away) {
  const v = (o, t) => (o[t] || 0);
  const pace = R.lg_pace + v(R.pace, home) + v(R.pace, away);
  const effH = R.lg_eff + v(R.off, home) - v(R.def, away) + R.home_eff, effA = R.lg_eff + v(R.off, away) - v(R.def, home);
  return { pace, home: pace * effH / 100, away: pace * effA / 100, total: pace * (effH + effA) / 100 };
}

const toPriors = R => Object.fromEntries(["off", "def", "pace"].map(k => [k, Object.fromEntries(Object.entries(R[k]).map(([t, x]) => [t, +(REGRESS * x).toFixed(3)]))]));

// ---------- v2: Points-First Four-Factors Scoring Engine ----------

/** Load player boxscores with separate offensive (scoring/playmaking) and defensive (stocks/DRB) impact stats. */
async function loadRichPlayers(season, opts) {
  const n = v => { const x = parseFloat(v); return Number.isFinite(x) ? x : 0; };
  const pb = M.parseCsv(await M.download("player", season, opts), [
    "game_id", "season_type", "game_date", "athlete_id", "athlete_display_name", "team_abbreviation", "minutes", "points",
    "field_goals_made", "field_goals_attempted", "free_throws_made", "free_throws_attempted", "offensive_rebounds",
    "defensive_rebounds", "rebounds", "steals", "assists", "blocks", "fouls", "turnovers", "plus_minus", "starter"
  ]);
  return pb.filter(r => r.season_type === "2" && M.isNbaTeam(r.team_abbreviation)).map(r => {
    const minutes = n(r.minutes);
    const pts = n(r.points), fga = n(r.field_goals_attempted), fta = n(r.free_throws_attempted);
    const orb = n(r.offensive_rebounds), drb = n(r.defensive_rebounds);
    const ast = n(r.assists), stl = n(r.steals), blk = n(r.blocks), tov = n(r.turnovers), pf = n(r.fouls);
    return {
      game_id: r.game_id, date: r.game_date, id: r.athlete_id, name: r.athlete_display_name,
      team: r.team_abbreviation, minutes, played: minutes > 0 ? 1 : 0, pts,
      offStat: 0.90 * pts + 0.65 * ast - 0.55 * fga - 0.25 * fta - 0.95 * tov + 0.45 * orb,
      defStat: 1.40 * stl + 1.10 * blk + 0.35 * drb - 0.25 * pf
    };
  }).sort((a, b) => a.date.localeCompare(b.date));
}

/** 3PT-luck-adjusted, blowout-capped, injury-adjusted opponent-adjusted OffRtg / DefRtg / Pace ridge ratings. */
function fitOffDefPace(games, teams, priors = {}, opts = {}) {
  const { luck3W = 0.55, capPts = 20, injOffMap = null, injDefMap = null, priorGames = ODP_PRIOR_GAMES, pacePriorGames = PACE_PRIOR_GAMES } = opts;
  const n = teams.length, ix = Object.fromEntries(teams.map((t, i) => [t, i]));
  const eo = [], po = [];
  for (const g of games) {
    const h = ix[g.home], a = ix[g.away]; if (h == null || a == null || !g.h || !g.a) continue;
    const ph = gamePoss(g.h), pa = gamePoss(g.a), pace = (ph + pa) / 2;
    if (!(pace > 65 && pace < 130)) continue;
    let hs = g.hs, as = g.as;
    const rawM = hs - as;
    if (Math.abs(rawM) > capPts) {
      const adjM = Math.sign(rawM) * (capPts + 0.40 * (Math.abs(rawM) - capPts));
      const delta = (adjM - rawM) / 2;
      hs += delta; as -= delta;
    }
    const lg3 = g.lg3 || 0.36;
    const hLuck = g.h.tpa > 0 ? 3 * (g.h.tpm - g.h.tpa * lg3) : 0;
    const aLuck = g.a.tpa > 0 ? 3 * (g.a.tpm - g.a.tpa * lg3) : 0;
    let hEff = 100 * (hs - luck3W * hLuck) / ph;
    let aEff = 100 * (as - luck3W * aLuck) / pa;
    if (injOffMap) {
      hEff += (injOffMap.get(g.game_id + "|home") || 0);
      aEff += (injOffMap.get(g.game_id + "|away") || 0);
    }
    if (injDefMap) {
      hEff -= (injDefMap.get(g.game_id + "|away") || 0);
      aEff -= (injDefMap.get(g.game_id + "|home") || 0);
    }
    eo.push({ x: [[h, 1], [n + a, -1], [2 * n, 1]], y: hEff - LG_EFF });
    eo.push({ x: [[a, 1], [n + h, -1]], y: aEff - LG_EFF });
    po.push({ x: [[h, 1], [a, 1]], y: pace - LG_PACE });
  }
  const ePrior = [...teams.map(t => (priors.off || {})[t] || 0), ...teams.map(t => (priors.def || {})[t] || 0), 1.6];
  const E = ridge(eo, 2 * n + 2, ePrior, priorGames, 2 * n);
  const W = ridge(po, n + 1, teams.map(t => (priors.pace || {})[t] || 0), pacePriorGames, -1);
  const pick = (arr, off) => Object.fromEntries(teams.map((t, i) => [t, arr[off + i]]));
  return {
    off: pick(E, 0), def: pick(E, n), home_eff: E[2 * n], lg_eff: LG_EFF + E[2 * n + 1],
    pace: pick(W, 0), lg_pace: LG_PACE + W[n]
  };
}

/** Rolling shrunk Four Factors (offense & defense allowed) in percentage points (x100) + recent pace. */
function teamFourFactors(prevGames, team, K = 15, priorN = 12) {
  const tg = prevGames.filter(g => (g.home === team || g.away === team) && g.h && g.a).slice(-K);
  const n = tg.length;
  const LG = { efg: 54.5, tov: 13.2, orb: 24.5, drb: 75.5, ftr: 25.0, tpar: 39.5, pace: LG_PACE };
  if (!n) return { off: { ...LG }, def: { efg: LG.efg, tov: LG.tov, drb: LG.drb, ftr: LG.ftr, tpar: LG.tpar }, recentPace: LG.pace, n: 0 };
  let oFgm = 0, oTpm = 0, oFga = 0, oTpa = 0, oTov = 0, oOrb = 0, oFta = 0, oPoss = 0, oDrb = 0;
  let dFgm = 0, dTpm = 0, dFga = 0, dTpa = 0, dTov = 0, dOrb = 0, dDrb = 0, dFta = 0, dPoss = 0;
  let paceSum = 0;
  for (const g of tg) {
    const me = g.home === team ? g.h : g.a;
    const op = g.home === team ? g.a : g.h;
    const pm = gamePoss(me), po = gamePoss(op);
    paceSum += (pm + po) / 2;
    oFgm += me.fgm; oTpm += me.tpm; oFga += me.fga; oTpa += me.tpa; oTov += me.tov; oOrb += me.orb; oDrb += me.drb; oFta += me.fta; oPoss += pm;
    dFgm += op.fgm; dTpm += op.tpm; dFga += op.fga; dTpa += op.tpa; dTov += op.tov; dOrb += op.orb; dDrb += op.drb; dFta += op.fta; dPoss += po;
  }
  const sh = (val, base) => (n * val + priorN * base) / (n + priorN);
  const oEfg = oFga > 0 ? 100 * (oFgm + 0.5 * oTpm) / oFga : LG.efg;
  const oTovR = oPoss > 0 ? 100 * oTov / oPoss : LG.tov;
  const oOrbR = (oOrb + dDrb) > 0 ? 100 * oOrb / (oOrb + dDrb) : LG.orb;
  const oFtr = oFga > 0 ? 100 * oFta / oFga : LG.ftr;
  const oTpar = oFga > 0 ? 100 * oTpa / oFga : LG.tpar;
  const dEfg = dFga > 0 ? 100 * (dFgm + 0.5 * dTpm) / dFga : LG.efg;
  const dTovR = dPoss > 0 ? 100 * dTov / dPoss : LG.tov;
  const dDrbR = (oDrb + dOrb) > 0 ? 100 * oDrb / (oDrb + dOrb) : LG.drb;
  const dFtr = dFga > 0 ? 100 * dFta / dFga : LG.ftr;
  const dTpar = dFga > 0 ? 100 * dTpa / dFga : LG.tpar;
  return {
    off: { efg: sh(oEfg, LG.efg), tov: sh(oTovR, LG.tov), orb: sh(oOrbR, LG.orb), ftr: sh(oFtr, LG.ftr), tpar: sh(oTpar, LG.tpar) },
    def: { efg: sh(dEfg, LG.efg), tov: sh(dTovR, LG.tov), drb: sh(dDrbR, LG.drb), ftr: sh(dFtr, LG.ftr), tpar: sh(dTpar, LG.tpar) },
    recentPace: sh(paceSum / n, LG.pace),
    n
  };
}

/** Build role-split player offensive & defensive profiles up to beforeDate. */
function buildPlayerProfiles(richPlayers, beforeDate, priorProf) {
  const byP = new Map();
  for (const p of richPlayers) {
    if (p.date >= beforeDate) break;
    if (!byP.has(p.id)) byP.set(p.id, []);
    byP.get(p.id).push(p);
  }
  const byTeam = {};
  for (const [id, rows] of byP) {
    const latest = rows[rows.length - 1];
    const team = latest.team;
    const played = rows.filter(r => r.played && r.minutes > 0 && r.team === team);
    const g = played.slice(-12);
    const n = g.length;
    if (!n) continue;
    const mins = g.reduce((s, r) => s + r.minutes, 0), mpg = mins / n;
    if (mpg < 8) continue;
    const offPm = g.reduce((s, r) => s + r.offStat, 0) / mins;
    const defPm = g.reduce((s, r) => s + r.defStat, 0) / mins;
    const pr = priorProf && priorProf[id];
    const w = n / (n + 5);
    const offR = pr ? (w * offPm + (1 - w) * pr.offPm) : (w * offPm + (1 - w) * 0.22);
    const defR = pr ? (w * defPm + (1 - w) * pr.defPm) : (w * defPm + (1 - w) * 0.14);
    const offVal = n >= 3 ? Math.max(0, mpg * (offR - 0.16)) : (pr ? 0.7 * pr.offVal : 0);
    const defVal = n >= 3 ? Math.max(0, mpg * (defR - 0.10)) : (pr ? 0.7 * pr.defVal : 0);
    if (!byTeam[team]) byTeam[team] = [];
    byTeam[team].push({ id, name: latest.name, team, mpg, n, offPm: offR, defPm: defR, offVal, defVal });
  }
  return byTeam;
}

function summarizeLineup(teamList, missWeightFn) {
  const list = teamList || [];
  let lostOff = 0, lostDef = 0, actMin = 0, actOffSum = 0, actDefSum = 0;
  for (const p of list.slice().sort((a, b) => b.mpg - a.mpg)) {
    const mw = Math.max(0, Math.min(1, missWeightFn(p)));
    const pw = 1 - mw;
    if (p.mpg >= 10) { lostOff += mw * p.offVal; lostDef += mw * p.defVal; }
    const expM = pw * p.mpg;
    if (expM > 0) { actMin += expM; actOffSum += expM * (p.offPm - 0.22); actDefSum += expM * (p.defPm - 0.14); }
  }
  const scale = actMin > 80 ? Math.min(1.3, 240 / actMin) : 0;
  return { lostOff, lostDef, activeOffBpm: scale ? actOffSum * scale : 0, activeDefBpm: scale ? actDefSum * scale : 0 };
}

/** Build historical injury add-back maps for current-season Off/Def ridge ratings. */
function buildOffDefInjMaps(prevGames, richPlayers, beforeDate, priorProf) {
  const injOffMap = new Map(), injDefMap = new Map();
  const playedIn = new Map();
  for (const p of richPlayers) if (p.played) {
    const k = p.game_id + "|" + p.team;
    if (!playedIn.has(k)) playedIn.set(k, new Set());
    playedIn.get(k).add(p.id);
  }
  const dates = [...new Set(prevGames.filter(g => g.date < beforeDate).map(g => g.date))].sort();
  for (const d of dates) {
    const profByTeam = buildPlayerProfiles(richPlayers, d, priorProf);
    for (const g of prevGames.filter(x => x.date === d)) {
      const satH = playedIn.get(g.game_id + "|" + g.home) || new Set();
      const satA = playedIn.get(g.game_id + "|" + g.away) || new Set();
      const hS = summarizeLineup(profByTeam[g.home], p => satH.has(p.id) ? 0 : 1);
      const aS = summarizeLineup(profByTeam[g.away], p => satA.has(p.id) ? 0 : 1);
      injOffMap.set(g.game_id + "|home", 0.20 * hS.lostOff);
      injOffMap.set(g.game_id + "|away", 0.20 * aS.lostOff);
      injDefMap.set(g.game_id + "|home", 0.25 * hS.lostDef);
      injDefMap.set(g.game_id + "|away", 0.25 * aS.lostDef);
    }
  }
  return { injOffMap, injDefMap };
}

/** Standardized ridge regression returning raw-scale coefficients for clean live inference. */
function ridgeStdFit(rows, X, yKey, lam = 40) {
  const valid = rows.filter(r => Number.isFinite(r[yKey]));
  const mu = {}, sd = {};
  for (const c of X) {
    const vals = valid.map(r => Number.isFinite(r[c]) ? r[c] : 0);
    mu[c] = vals.reduce((s, v) => s + v, 0) / vals.length;
    sd[c] = Math.sqrt(vals.reduce((s, v) => s + (v - mu[c]) ** 2, 0) / vals.length) || 1;
  }
  const k = X.length + 1;
  const A = Array.from({ length: k }, () => new Array(k).fill(0)), b = new Array(k).fill(0);
  for (const r of valid) {
    const x = [1, ...X.map(c => ((Number.isFinite(r[c]) ? r[c] : 0) - mu[c]) / sd[c])];
    for (let i = 0; i < k; i++) { b[i] += x[i] * r[yKey]; for (let j = 0; j < k; j++) A[i][j] += x[i] * x[j]; }
  }
  for (let i = 1; i < k; i++) A[i][i] += lam + 1e-8;
  const ws = M.solve(A, b);
  const rawW = {};
  let rawInt = ws[0];
  X.forEach((c, i) => { rawW[c] = ws[i + 1] / sd[c]; rawInt -= rawW[c] * mu[c]; });
  return {
    coef: Object.fromEntries([["intercept", +rawInt.toFixed(5)], ...X.map(c => [c, +rawW[c].toFixed(5)])]),
    pred: r => rawInt + X.reduce((s, c) => s + rawW[c] * (Number.isFinite(r[c]) ? r[c] : 0), 0)
  };
}

function evalLinear(coef, row) {
  let s = coef.intercept || 0;
  for (const [k, w] of Object.entries(coef)) if (k !== "intercept") s += w * (Number.isFinite(row[k]) ? row[k] : 0);
  return s;
}

/**
 * Project a single game with leo-nba-points-v2 (Points-First Four-Factors Scoring).
 * Returns pace, home/away OffRtg, home/away raw points, total, shadow margin & win prob,
 * plus clean grouped breakdown components for transparent matchup display.
 */
function projectV2(state, modelJson, ctx) {
  const { odp, profByTeam, prevGames } = state;
  const { home, away, ch, ca, sitHome, sitAway, hLostV3, aLostV3, hActV3, aActV3 } = ctx;
  const fh = teamFourFactors(prevGames, home, 15, 12);
  const fa = teamFourFactors(prevGames, away, 15, 12);
  const hSum = summarizeLineup(profByTeam[home], sitHome);
  const aSum = summarizeLineup(profByTeam[away], sitAway);
  const tzH = Math.abs((M.ARENA_TZ[home] || 0) - (M.ARENA_TZ[ch.prevLoc] || 0));
  const tzA = Math.abs((M.ARENA_TZ[home] || 0) - (M.ARENA_TZ[ca.prevLoc] || 0));

  const paceRow = {
    pace_base_c: (odp.lg_pace + (odp.pace[home] || 0) + (odp.pace[away] || 0)) - LG_PACE,
    pace_recent_c: ((fh.recentPace + fa.recentPace) / 2) - LG_PACE,
    pace_b2b: ch.b2b + ca.b2b,
    pace_load4d: ch.load4d + ca.load4d,
    pace_tov: ((fh.off.tov + fa.off.tov) / 2) - 13.2,
    pace_orb: ((fh.off.orb + fa.off.orb) / 2) - 24.5
  };
  const pace = Math.max(85, Math.min(115, evalLinear(modelJson.pace_coef, paceRow)));

  const buildSide = (isHome) => {
    const me = isHome ? home : away, op = isHome ? away : home;
    const fMe = isHome ? fh : fa, fOp = isHome ? fa : fh;
    const cMe = isHome ? ch : ca, cOp = isHome ? ca : ch;
    const sMe = isHome ? hSum : aSum, sOp = isHome ? aSum : hSum;
    const tzMe = isHome ? tzH : tzA, tzOp = isHome ? tzA : tzH;
    const row = {
      isHome: isHome ? 1 : 0,
      off_rtg: odp.off[me] || 0,
      def_rtg: odp.def[op] || 0,
      efg_m: (fMe.off.efg - 54.5) + (fOp.def.efg - 54.5),
      tov_m: (fMe.off.tov - 13.2) + (fOp.def.tov - 13.2),
      orb_m: (fMe.off.orb - 24.5) - (fOp.def.drb - 75.5),
      ftr_m: (fMe.off.ftr - 25.0) + (fOp.def.ftr - 25.0),
      lost_off: sMe.lostOff,
      opp_lost_def: sOp.lostDef,
      lost_v3: isHome ? hLostV3 : aLostV3,
      opp_lost_v3: isHome ? aLostV3 : hLostV3,
      act_off: sMe.activeOffBpm,
      opp_act_def: sOp.activeDefBpm,
      act_v3: isHome ? hActV3 : aActV3,
      opp_act_v3: isHome ? aActV3 : hActV3,
      b2b: cMe.b2b, hb2b: cMe.heavyB2b, load4d: cMe.load4d, tz: tzMe, blowW: cMe.blowW,
      opp_b2b: cOp.b2b, opp_tz: tzOp
    };
    const C = modelJson.off_coef;
    const ortg = evalLinear(C, row);
    const pts = (pace / 100) * ortg;
    const r1 = x => Math.round(x * 10) / 10;
    const term = k => (C[k] || 0) * (row[k] || 0);
    return {
      ortg, pts,
      breakdown: {
        base_lg: r1(C.intercept || LG_EFF),
        team_off: r1(term("off_rtg")),
        opp_def: r1(term("def_rtg")),
        home_court: r1(term("isHome")),
        four_factors: r1(term("efg_m") + term("tov_m") + term("orb_m") + term("ftr_m")),
        injuries: r1(term("lost_off") + term("opp_lost_def") + term("lost_v3") + term("opp_lost_v3")),
        active_lineup: r1(term("act_off") + term("opp_act_def") + term("act_v3") + term("opp_act_v3")),
        fatigue_travel: r1(term("b2b") + term("hb2b") + term("load4d") + term("tz") + term("blowW") + term("opp_b2b") + term("opp_tz")),
        ortg: r1(ortg),
        pts: r1(pts),
        off_rtg_raw: r1(LG_EFF + (odp.off[me] || 0)),
        opp_def_raw: r1(LG_EFF - (odp.def[op] || 0)),
        efg_pct: r1(fMe.off.efg),
        opp_efg_pct: r1(fOp.def.efg),
        orb_pct: r1(fMe.off.orb),
        opp_drb_pct: r1(fOp.def.drb)
      }
    };
  };

  const H = buildSide(true), A = buildSide(false);
  const total_raw = H.pts + A.pts;
  const scoring_margin = H.pts - A.pts;
  const sdM = modelJson.resid_sd_margin || 13.8;
  const scoring_p_home = M.normCdf(scoring_margin / sdM);
  return {
    model: MODEL_VERSION,
    pace,
    home_ortg: H.ortg,
    away_ortg: A.ortg,
    home_pts_raw: H.pts,
    away_pts_raw: A.pts,
    total_raw,
    total: Math.round(total_raw),
    scoring_margin,
    scoring_p_home,
    breakdown: { home: H.breakdown, away: A.breakdown }
  };
}

module.exports = {
  MODEL_VERSION, LG_EFF, LG_PACE, PACE_FEATURES, OFF_FEATURES,
  gamePoss, loadTeamGames, rate, project, toPriors,
  loadRichPlayers, fitOffDefPace, teamFourFactors, buildPlayerProfiles,
  summarizeLineup, buildOffDefInjMaps, ridgeStdFit, projectV2
};
