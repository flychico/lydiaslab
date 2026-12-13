/**
 * Leo NFL player-prop model: shared constants and projection methods (leo-nflprop-v3).
 *
 * ONE COPY. generate-nfl-props.js (live), backtest-nfl-props.js and the
 * public Model Tuner (/nfl/tools/model-tuner/) all load this file, so a
 * change here reaches all three at once. Do not re-type these numbers
 * anywhere else.
 *
 * v3 UPGRADES (2026-11-30, walk-forward backtested on 2025 full season + 2026 Weeks 1-12 OOS):
 *   1. Opponent defense:
 *      - Pass defense (QB/WR): dropped noisy 60% L3 weight on pass yards allowed;
 *        season-only shrunk heavily toward league average (OPP_PASS_PRIOR_GAMES=12,
 *        clamped [0.90, 1.10]). Cuts QB MAE -0.44 (2025) / -0.99 (2026 OOS).
 *      - Rush defense (RB): replaced L3 rush-yards-allowed with season opponent
 *        YPC allowed shrunk toward league YPC (OPP_RUSH_YPC_PRIOR_CARRIES=100,
 *        clamped [0.88, 1.12]). Cuts RB MAE -0.09 (2025) / -0.43 (2026 OOS).
 *   2. WR receiving yards:
 *      - Replaced unweighted 60% L3 / 40% season per-game YPT blend with volume-weighted
 *        Empirical-Bayes shrunk YPT (WR_YPT_PRIOR_TARGETS=45, prior weight 0.5) anchored
 *        by an air-yards-informed aDOT prior (shrunk receiving_air_yards/targets) + rookie
 *        target-share shrinkage (WR_ROOKIE_PRIOR_GAMES=2). Cuts WR MAE 27.39->25.18 (2025)
 *        and 27.41->26.11 (2026 OOS).
 *   3. QB passing yards:
 *      - Raised QB_PRIOR_GAMES 2 -> 4 so prior-season/league evidence anchors early-season
 *        noise longer. Cuts QB MAE 60.12->59.30 (2025) and 60.84->58.54 (2026 OOS).
 *   4. RB rushing yards:
 *      - Added rookie carry-share shrinkage (RB_ROOKIE_PRIOR_GAMES=1) and raised
 *        RB_RATE_PRIOR_CARRIES 80 -> 120. Cuts RB MAE 25.29->25.02 (2025) and 25.69->24.89 (2026 OOS).
 *   5. Calibration:
 *      - Removed the Oct 3 WR +3.6 bump (which overfit 78 rows and hurt OOS MAE) and
 *        zeroed RB +1.4; QB set to -5.0.
 *
 * v4 UPGRADES (2026-12-07, walk-forward backtested on 2025 full season + 2026 Weeks 1-13 OOS + 2026 live lined ledger):
 *   1. QB passing yards:
 *      - Filter current-season `cur` logs to real starts (att >= QB_REAL_START_ATT=15), matching `prior`.
 *        Fixes relief/mop-up snap distortion on mid-season/backup starters (e.g. Shedeur Sanders, Mason Rudolph, Tommy DeVito).
 *      - Add zero-odds game-environment multiplier `qbScriptAdj(margin, ptsDiff)` (pure pre-game scoring diff,
 *        no sportsbook lines) and re-center `CALIBRATION.QB_PASS_YARDS` to -3.0.
 *        2026 LIVE MAE 61.16->60.31, beat-line 43.5%->45.3%, lean 46.5%->50.8%, [10-30] gap 39.5%->53.0%.
 *   2. RB rushing yards:
 *      - Exponentially decay current-season backfield carry share (`RB_SHARE_DECAY=0.82`) so mid-season role flips
 *        (e.g. Corum over Kyren) register promptly while YPC remains heavily shrunk (k=120).
 *      - Add zero-odds projected-margin script multiplier `rbScriptAdj(margin)` (+0.012/pt, clamped [0.88, 1.12])
 *        and right-skew median scale (`RB_MEDIAN_SCALE=0.96`).
 *        Cuts MAE across all 3 sets: 2025 25.36->25.33, 2026 26.03->25.56, LIVE 24.85->24.41 (beat-line 41.6%->43.9%).
 *   3. WR receiving yards:
 *      - Add downside-only backup-QB guard `wrQbAdj(qbProj, teamPassAvg)` when starting QB projection falls
 *        below 88% of team shrunk passing average (scale 0.50, clamped [0.78, 1.0]), preventing backup-QB
 *        over-projections without perturbing normal WR1/WR2 reads.
 *        Improves 2025 MAE (25.40->25.37) and LIVE lean (53.4%->53.6%) while keeping WR1/WR2 [10-30] at 55.5%.
 *
 * Pure: no network, filesystem or clock reads.
 */
(function () {
'use strict';

const MODEL_VERSION = "leo-nflprop-v4.1";

// Measured on 2025 walk-forward, verified OOS on 2026 Weeks 1-13 + live lined ledger.
// Re-derive with scripts/backtest-nfl-props.js.
const CALIBRATION = {
  QB_PASS_YARDS: -3.0,
  RB_RUSH_YARDS:  0.0,
  WR_REC_YARDS:   0.0,
  ANYTIME_TD:     0.0
};

// Opponent adjustment constants (v3)
const OPP_PASS_PRIOR_GAMES = 12;
const OPP_PASS_LO = 0.90;
const OPP_PASS_HI = 1.10;
const OPP_RUSH_YPC_PRIOR_CARRIES = 100;
const OPP_RUSH_LO = 0.88;
const OPP_RUSH_HI = 1.12;

// Zero-odds game-environment script constants (v4 / v4.1)
const LEAGUE_TEAM_PPG = 22.5;
const HOME_MARGIN_PTS = 2.0;
const HOME_TEAM_PTS = 1.0;
const SCRIPT_MARGIN_CAP = 14.0;
const QB_SCRIPT_MARGIN_BETA = 0.004;
const QB_SCRIPT_PTS_BETA = 0.008;
const QB_SCRIPT_LO = 0.92;
const QB_SCRIPT_HI = 1.08;
const RB_SCRIPT_MARGIN_BETA = 0.012;
const RB_SCRIPT_LO = 0.88;
const RB_SCRIPT_HI = 1.12;
const WR_BIG_FAV_MARGIN = 7.0;  // asymmetric big-favorite blowout trim (v4.1, zero sportsbook lines)
const WR_BIG_FAV_MULT = 0.92;

// QB passing yards constants (v3/v4)
const QB_PRIOR_GAMES = 4;       // anchors early-season noise longer (v2 was 2)
const QB_REAL_START_ATT = 15;   // a game counts as a real start only if he threw 15+
const QB_MIN_PRIOR_STARTS = 4;  // fewer than this -> league starter average

// WR receiving yards constants (v3/v4)
const WR_SHARE_PRIOR_GAMES = 3;
const WR_ROOKIE_PRIOR_GAMES = 2;
const TEAM_TARGETS_PRIOR_GAMES = 3;
const TEAM_PASS_PRIOR_GAMES = 3;
const WR_YPT_PRIOR_TARGETS = 45;
const WR_PRIOR_WEIGHT = 0.5;
const WR_ADOT_PRIOR_TARGETS = 25;
const WR_ADOT_SLOPE = 0.15;
const WR_QB_DOWN_THRESH = 0.88;
const WR_QB_DOWN_SCALE = 0.50;
const WR_QB_DOWN_LO = 0.78;
const WR_MEDIAN_SCALE = 0.88;        // right-skew mean->median alignment for WR receiving yards (effective Mon 2026-12-14)
const WR_MEDIAN_SCALE_FROM = "2026-12-14";
const wrMedianScaleFor = date => (date && String(date).slice(0, 10) >= WR_MEDIAN_SCALE_FROM) ? WR_MEDIAN_SCALE : 1.0;

// RB rushing yards constants (v3/v4)
const RB_SHARE_PRIOR_GAMES = 1;      // last season's share = 1 game of evidence
const RB_ROOKIE_PRIOR_GAMES = 1;     // rookie share shrinks toward league RB share
const RB_SHARE_DECAY = 0.82;         // exponential per-game decay on current-season carry share (v4)
const RB_MEDIAN_SCALE = 0.96;        // right-skew mean->median alignment for RB rushing yards (v4)
const RB_RATE_PRIOR_CARRIES = 120;   // YPC is noisy week-to-week; shrink heavier toward league back
const TEAM_CARRIES_PRIOR_GAMES = 2;
const RB_ROLE_MIN_CARRIES = 8;       // a prior game counts as a real role at 8+
const RB_MATE_OUT_STRENGTH = 0.5;    // half of an absent mate's share transfers

/** Statuses that mean "will not play": never project, never pick as a starter. */
const SIDELINED = /^(out|doubtful)$/i;
const REST_INJURY_RE = /\b(rest|resting|not injury related|load management|personal)\b/i;

const sum = a => a.reduce((s, x) => s + x, 0);
const mean = a => a.length ? sum(a) / a.length : 0;
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));

/**
 * Zero-odds pre-game scoring environment from shrunk team PPG scored/allowed.
 * teamScoring / oppScoring: { ppg, allowed } strictly from weeks < slateWeek.
 * Returns { margin, ptsDiff } where margin is projected team point margin
 * (clamped [-14, +14]) and ptsDiff is projected team points minus league avg (22.5).
 */
function gameEnv(teamScoring, oppScoring, isHome) {
  if (!teamScoring || !oppScoring) return { margin: 0, ptsDiff: 0 };
  const tPpg = Number.isFinite(teamScoring.ppg) ? teamScoring.ppg : LEAGUE_TEAM_PPG;
  const tAll = Number.isFinite(teamScoring.allowed) ? teamScoring.allowed : LEAGUE_TEAM_PPG;
  const oPpg = Number.isFinite(oppScoring.ppg) ? oppScoring.ppg : LEAGUE_TEAM_PPG;
  const oAll = Number.isFinite(oppScoring.allowed) ? oppScoring.allowed : LEAGUE_TEAM_PPG;
  const margin = clamp((tPpg - tAll) - (oPpg - oAll) + (isHome ? HOME_MARGIN_PTS : -HOME_MARGIN_PTS), -SCRIPT_MARGIN_CAP, SCRIPT_MARGIN_CAP);
  const teamExpPts = (tPpg + oAll) / 2 + (isHome ? HOME_TEAM_PTS : -HOME_TEAM_PTS);
  return { margin, ptsDiff: teamExpPts - LEAGUE_TEAM_PPG };
}

/** Zero-odds QB game-environment multiplier from projected margin and team points. */
function qbScriptAdj(margin, ptsDiff) {
  const m = Number.isFinite(margin) ? margin : 0;
  const p = Number.isFinite(ptsDiff) ? ptsDiff : 0;
  const mMult = clamp(1 + QB_SCRIPT_MARGIN_BETA * m, QB_SCRIPT_LO, QB_SCRIPT_HI);
  const pMult = clamp(1 + QB_SCRIPT_PTS_BETA * p, QB_SCRIPT_LO, QB_SCRIPT_HI);
  return clamp(mMult * pMult, QB_SCRIPT_LO, QB_SCRIPT_HI);
}

/** Zero-odds RB game-script multiplier: projected favorites run more, heavy underdogs less. */
function rbScriptAdj(margin) {
  const m = Number.isFinite(margin) ? margin : 0;
  return clamp(1 + RB_SCRIPT_MARGIN_BETA * m, RB_SCRIPT_LO, RB_SCRIPT_HI);
}

/**
 * Zero-odds WR asymmetric big-favorite blowout trim (v4.1).
 * Walk-forward 2025+2026 showed big favorites (margin >= +7) drop -0.37 targets/g
 * from late clock-killing / resting starters, whereas linear dog boosts hurt MAE.
 * Trims WR receiving yards by 8% only when zero-odds projected margin >= +7.0.
 */
function wrScriptAdj(margin) {
  const m = Number.isFinite(margin) ? margin : 0;
  return m >= WR_BIG_FAV_MARGIN ? WR_BIG_FAV_MULT : 1.0;
}

/**
 * Downside-only backup-QB guard for WR receiving yards (v4).
 * Only triggers when starting QB's projected passing yards drop below 88% of the
 * team's shrunk passing average (e.g. a backup QB stepping in), scaling WR yards
 * down smoothly without altering normal starter projections.
 */
function wrQbAdj(qbProj, teamPassAvg) {
  if (!Number.isFinite(qbProj) || !Number.isFinite(teamPassAvg) || teamPassAvg <= 0 || qbProj <= 0) return 1.0;
  const ratio = qbProj / teamPassAvg;
  if (ratio >= WR_QB_DOWN_THRESH) return 1.0;
  return clamp(1 + WR_QB_DOWN_SCALE * (ratio - WR_QB_DOWN_THRESH), WR_QB_DOWN_LO, 1.0);
}

/**
 * Classify pre-game injury/practice availability for WR props (v4.1).
 * Accepts { status, practice, injury } (from data/nfl/injuries-<date>.json or nflverse).
 * Questionable or Rest/Not-injury-related designations flag `blocks_wr_over: true`.
 */
function classifyAvailability(inj) {
  if (!inj) return { flag: null, label: "", blocks_wr_over: false, status: "", practice: "", injury: "" };
  const status = String(inj.status || inj.report_status || "").trim();
  const practice = String(inj.practice || inj.practice_status || "").trim();
  const injury = String(inj.injury || inj.report_primary_injury || inj.practice_primary_injury || "").trim();
  if (/questionable/i.test(status)) {
    return { flag: "questionable", label: "Questionable", blocks_wr_over: true, status, practice, injury };
  }
  if (REST_INJURY_RE.test(injury)) {
    return { flag: "rest", label: "Rest", blocks_wr_over: true, status, practice, injury };
  }
  if (/limited|did not participate/i.test(practice)) {
    return { flag: "limited", label: "Limited", blocks_wr_over: false, status, practice, injury };
  }
  return { flag: null, label: "", blocks_wr_over: false, status, practice, injury };
}

/**
 * Empirical P10-P50-P90 target & yardage range for WR receiving yards (v4.1).
 * Calibrated from 2025+2026 walk-forward WR dispersion (n=2,169) by projected
 * target/yardage tier; purely informational display of tail risk (never alters proj).
 */
function wrRange(expTgt, proj) {
  const t = Number.isFinite(expTgt) && expTgt > 0 ? expTgt : 0;
  const p = Number.isFinite(proj) && proj > 0 ? proj : 0;
  // Target SD by volume tier (2025+2026 walk-forward empirical)
  const tSd = t >= 9 ? 3.85 : t >= 7 ? 3.42 : t >= 5 ? 2.88 : 2.42;
  const tP10 = Math.max(1, Math.round(t - 1.15 * tSd));
  const tP50 = Math.max(1, Math.round(t * 0.95));
  const tP90 = Math.max(tP50 + 1, Math.round(t + 1.25 * tSd));
  // Yardage quantile ratios by projected yardage tier (2025-fit Gamma shape k=1/CV^2)
  let r10, r50, r90;
  if (p >= 85)      { r10 = 0.36; r50 = 0.91; r90 = 1.66; }
  else if (p >= 65) { r10 = 0.29; r50 = 0.89; r90 = 1.72; }
  else if (p >= 40) { r10 = 0.20; r50 = 0.84; r90 = 1.85; }
  else              { r10 = 0.05; r50 = 0.72; r90 = 2.15; }
  return {
    targets: { p10: tP10, p50: tP50, p90: tP90 },
    yards: {
      p10: Math.max(0, Math.round(p * r10)),
      p50: Math.max(0, Math.round(p * r50)),
      p90: Math.max(Math.round(p), Math.round(p * r90))
    }
  };
}

/**
 * Season-only opponent pass defense multiplier (QB & WR).
 * Heavily shrunk toward league average (k=12 games) and clamped [0.90, 1.10];
 * drops the noisy 60% L3 weight used in v1/v2.
 */
function oppPassAdj(defSeasonAvg, leagueAvg, nGames) {
  if (!leagueAvg || !nGames) return 1.0;
  const regressed = ((nGames * defSeasonAvg) + (OPP_PASS_PRIOR_GAMES * leagueAvg)) / (nGames + OPP_PASS_PRIOR_GAMES);
  return clamp(regressed / leagueAvg, OPP_PASS_LO, OPP_PASS_HI);
}

/**
 * Season opponent rush defense multiplier (RB), based on yards-per-carry allowed.
 * Shrunk toward league YPC (k=100 carries) and clamped [0.88, 1.12].
 */
function oppRushAdj(totRushAllowed, totCarAllowed, leagueYpc) {
  if (!leagueYpc || !totCarAllowed) return 1.0;
  const regressedYpc = (totRushAllowed + OPP_RUSH_YPC_PRIOR_CARRIES * leagueYpc) / (totCarAllowed + OPP_RUSH_YPC_PRIOR_CARRIES);
  return clamp(regressedYpc / leagueYpc, OPP_RUSH_LO, OPP_RUSH_HI);
}

/** League-average QB start from last season: {yds, att}. games: [{att,pyds}] */
function qbLeagueBaseline(priorGames) {
  const real = priorGames.filter(g => g.att >= QB_REAL_START_ATT);
  return { yds: mean(real.map(g => g.pyds)), att: mean(real.map(g => g.att)) };
}

/**
 * cur: this season's games [{att,pyds}], prior: last season's regular-season
 * games, league: qbLeagueBaseline(). Returns {yds, att, rate} before the
 * opponent adjustment, script adjustment, and calibration.
 * v4 filters `cur` to real starts (att >= QB_REAL_START_ATT) just like `prior`
 * so relief/mop-up appearances never crater a mid-season starter's projection.
 */
function qbProjection(cur, prior, league) {
  const realPrior = prior.filter(g => g.att >= QB_REAL_START_ATT);
  const base = realPrior.length >= QB_MIN_PRIOR_STARTS
    ? { yds: mean(realPrior.map(g => g.pyds)), att: mean(realPrior.map(g => g.att)) }
    : league;
  const realCur = cur.filter(g => g.att >= QB_REAL_START_ATT);
  const k = QB_PRIOR_GAMES, n = realCur.length;
  const yds = (k * base.yds + sum(realCur.map(g => g.pyds))) / (k + n);
  const att = (k * base.att + sum(realCur.map(g => g.att))) / (k + n);
  return { yds, att, rate: att ? yds / att : 0, real_starts: n, prior_source: realPrior.length >= QB_MIN_PRIOR_STARTS ? "player" : "league" };
}

/**
 * League-average WR baseline from last season: {ypt, adot, rookieShare}.
 * priorGames: [{player, tgt, recy, rair, team_tgt}]
 */
function wrLeagueBaseline(priorGames) {
  const totTgt = sum(priorGames.map(g => g.tgt || 0));
  const totRecy = sum(priorGames.map(g => g.recy || 0));
  const totAir = sum(priorGames.map(g => g.rair || 0));
  const byP = {};
  for (const g of priorGames) {
    const key = g.id || g.player || "";
    if (!key) continue;
    const b = byP[key] || (byP[key] = { tgt: 0, tt: 0 });
    b.tgt += g.tgt || 0;
    b.tt += g.team_tgt || 0;
  }
  const shares = Object.values(byP).filter(b => b.tt >= 60).map(b => b.tgt / b.tt);
  return {
    ypt: totTgt > 0 ? totRecy / totTgt : 8.0,
    adot: totTgt > 0 ? totAir / totTgt : 11.0,
    rookieShare: shares.length ? mean(shares) : 0.14
  };
}

/**
 * games: this season [{tgt, team_tgt}], prior: last season (REG) [{tgt, team_tgt}],
 * teamGames: this team's targets per game this season [n], teamPriorAvg: the
 * team's (or league's) last-season targets per game, rookieShare: optional fallback share prior.
 * Returns {share, team_targets, targets}.
 */
function wrTargets(games, prior, teamGames, teamPriorAvg, rookieShare = null) {
  const tMean = teamGames.length ? mean(teamGames) : teamPriorAvg;
  const tg = sum(games.map(g => g.tgt)), tt = sum(games.map(g => g.team_tgt));
  const ptt = sum(prior.map(g => g.team_tgt));
  const hasPrior = ptt > 0;
  const pShare = hasPrior ? sum(prior.map(g => g.tgt)) / ptt : rookieShare;
  const K = hasPrior ? WR_SHARE_PRIOR_GAMES : (pShare != null ? WR_ROOKIE_PRIOR_GAMES : 0);
  const share = pShare != null && K > 0 ? (tg + K * pShare * tMean) / (tt + K * tMean) : (tt > 0 ? tg / tt : 0);
  const KT = TEAM_TARGETS_PRIOR_GAMES;
  const team_targets = (sum(teamGames) + KT * teamPriorAvg) / (teamGames.length + KT);
  return { share, team_targets, targets: share * team_targets };
}

/**
 * Volume-weighted Empirical-Bayes shrunk yards per target for WR (v3).
 * Replaces unweighted per-game 60% L3 / 40% season blend.
 * Uses receiving_air_yards (aDOT) to personalize the shrinkage prior for
 * small-sample/rookie receivers so deep threats shrink toward deep-threat YPT.
 * cur / prior: [{tgt, recy, rair}], wrLeague: wrLeagueBaseline().
 */
function wrRate(cur, prior, wrLeague) {
  const lgYpt = (wrLeague && wrLeague.ypt) || 8.0;
  const lgAdot = (wrLeague && wrLeague.adot) || 11.0;
  const pw = WR_PRIOR_WEIGHT;
  const totRecy = sum(cur.map(g => g.recy || 0)) + pw * sum(prior.map(g => g.recy || 0));
  const totTgt = sum(cur.map(g => g.tgt || 0)) + pw * sum(prior.map(g => g.tgt || 0));
  const totAir = sum(cur.map(g => g.rair || 0)) + pw * sum(prior.map(g => g.rair || 0));
  const hasAir = totAir > 0 && totTgt > 0;
  const shrunkAdot = hasAir
    ? (totAir + WR_ADOT_PRIOR_TARGETS * lgAdot) / (totTgt + WR_ADOT_PRIOR_TARGETS)
    : lgAdot;
  const priorYpt = lgYpt + WR_ADOT_SLOPE * (shrunkAdot - lgAdot);
  return (totRecy + WR_YPT_PRIOR_TARGETS * priorYpt) / (totTgt + WR_YPT_PRIOR_TARGETS);
}

/**
 * League RB baseline from last season: yards per carry + typical rookie carry share.
 * Keeps rbLeagueRate() returning a number for backward compatibility.
 */
function rbLeagueRate(priorGames) {
  const real = priorGames.filter(g => g.car >= RB_ROLE_MIN_CARRIES);
  const c = sum(real.map(g => g.car));
  return c ? sum(real.map(g => g.ryds)) / c : 4.2;
}

function rbRookieShare(priorGames) {
  const byP = {};
  for (const g of priorGames) {
    const key = g.id || g.player || "";
    if (!key) continue;
    const b = byP[key] || (byP[key] = { car: 0, tc: 0 });
    b.car += g.car || 0;
    b.tc += g.team_car || 0;
  }
  const shares = Object.values(byP).filter(b => b.tc >= 40).map(b => b.car / b.tc);
  return shares.length ? mean(shares) : 0.25;
}

/**
 * games/prior: [{car, ryds, team_car}] this season / last season (REG), oldest first.
 * teamGames: this team's carries per game this season. teamPriorAvg: last
 * season's team average. shareOut: combined share of backfield mates newly
 * listed Out or Doubtful; shareAvailable: combined share of those playing.
 * leagueRate: league yards per carry among real-role backs.
 * rookieShare: optional fallback carry-share prior for rookies without prior-season logs.
 * v4 applies exponential recency decay (RB_SHARE_DECAY=0.82) to current-season carry share
 * so mid-season backfield flips update quickly while YPC remains heavily shrunk (k=120).
 * Returns {share, team_carries, carries, rate}.
 */
function rbCarries(games, prior, teamGames, teamPriorAvg, leagueRate, shareOut = 0, shareAvailable = 0, rookieShare = null) {
  const tMean = teamGames.length ? mean(teamGames) : teamPriorAvg;
  const car = sum(games.map(g => g.car));
  const ptt = sum(prior.map(g => g.team_car));
  const hasPrior = ptt > 0;
  const pShare = hasPrior ? sum(prior.map(g => g.car)) / ptt : rookieShare;
  const K = hasPrior ? RB_SHARE_PRIOR_GAMES : (pShare != null ? RB_ROOKIE_PRIOR_GAMES : 0);
  let wCar = 0, wTt = 0;
  for (let i = 0; i < games.length; i++) {
    const w = Math.pow(RB_SHARE_DECAY, games.length - 1 - i);
    wCar += w * (games[i].car || 0);
    wTt += w * (games[i].team_car || 0);
  }
  let share = pShare != null && K > 0 ? (wCar + K * pShare * tMean) / (wTt + K * tMean) : (wTt > 0 ? wCar / wTt : 0);
  if (shareOut > 0 && shareAvailable > 0) share *= 1 + RB_MATE_OUT_STRENGTH * (shareOut / shareAvailable);

  const KT = TEAM_CARRIES_PRIOR_GAMES;
  const team_carries = (sum(teamGames) + KT * teamPriorAvg) / (teamGames.length + KT);

  const real = prior.filter(g => g.car >= RB_ROLE_MIN_CARRIES);
  const kR = RB_RATE_PRIOR_CARRIES;
  const yards = sum(games.map(g => g.ryds)) + sum(real.map(g => g.ryds));
  const carries = car + sum(real.map(g => g.car));
  const rate = (yards + kR * leagueRate) / (carries + kR);

  return { share, team_carries, carries: share * team_carries, rate };
}

const api = {
  MODEL_VERSION, CALIBRATION,
  OPP_PASS_PRIOR_GAMES, OPP_PASS_LO, OPP_PASS_HI,
  OPP_RUSH_YPC_PRIOR_CARRIES, OPP_RUSH_LO, OPP_RUSH_HI,
  oppPassAdj, oppRushAdj,
  LEAGUE_TEAM_PPG, HOME_MARGIN_PTS, HOME_TEAM_PTS, SCRIPT_MARGIN_CAP,
  QB_SCRIPT_MARGIN_BETA, QB_SCRIPT_PTS_BETA, QB_SCRIPT_LO, QB_SCRIPT_HI,
  RB_SCRIPT_MARGIN_BETA, RB_SCRIPT_LO, RB_SCRIPT_HI,
  WR_BIG_FAV_MARGIN, WR_BIG_FAV_MULT,
  gameEnv, qbScriptAdj, rbScriptAdj, wrScriptAdj, wrQbAdj, wrRange, classifyAvailability,
  RB_SHARE_PRIOR_GAMES, RB_ROOKIE_PRIOR_GAMES, RB_SHARE_DECAY, RB_MEDIAN_SCALE,
  RB_RATE_PRIOR_CARRIES, TEAM_CARRIES_PRIOR_GAMES, RB_ROLE_MIN_CARRIES, RB_MATE_OUT_STRENGTH,
  rbCarries, rbLeagueRate, rbRookieShare,
  WR_SHARE_PRIOR_GAMES, WR_ROOKIE_PRIOR_GAMES, TEAM_TARGETS_PRIOR_GAMES, TEAM_PASS_PRIOR_GAMES,
  WR_YPT_PRIOR_TARGETS, WR_PRIOR_WEIGHT, WR_ADOT_PRIOR_TARGETS, WR_ADOT_SLOPE,
  WR_QB_DOWN_THRESH, WR_QB_DOWN_SCALE, WR_QB_DOWN_LO,
  WR_MEDIAN_SCALE, WR_MEDIAN_SCALE_FROM, wrMedianScaleFor,
  wrLeagueBaseline, wrTargets, wrRate,
  SIDELINED, REST_INJURY_RE,
  QB_PRIOR_GAMES, QB_REAL_START_ATT, QB_MIN_PRIOR_STARTS, qbLeagueBaseline, qbProjection
};
if (typeof module === 'object' && module.exports) module.exports = api;
else (typeof window !== 'undefined' ? window : this).LeoProps = api;
})();
