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
 * Pure: no network, filesystem or clock reads.
 */
(function () {
'use strict';

const MODEL_VERSION = "leo-nflprop-v3";

// Measured on 2025 walk-forward, verified OOS on 2026 Weeks 1-12.
// Re-derive with scripts/backtest-nfl-props.js.
const CALIBRATION = {
  QB_PASS_YARDS: -5.0,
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

// QB passing yards constants (v3)
const QB_PRIOR_GAMES = 4;       // anchors early-season noise longer (v2 was 2)
const QB_REAL_START_ATT = 15;   // a prior game counts only if he threw 15+
const QB_MIN_PRIOR_STARTS = 4;  // fewer than this -> league starter average

// WR receiving yards constants (v3)
const WR_SHARE_PRIOR_GAMES = 3;
const WR_ROOKIE_PRIOR_GAMES = 2;
const TEAM_TARGETS_PRIOR_GAMES = 3;
const WR_YPT_PRIOR_TARGETS = 45;
const WR_PRIOR_WEIGHT = 0.5;
const WR_ADOT_PRIOR_TARGETS = 25;
const WR_ADOT_SLOPE = 0.15;

// RB rushing yards constants (v3)
const RB_SHARE_PRIOR_GAMES = 1;      // last season's share = 1 game of evidence
const RB_ROOKIE_PRIOR_GAMES = 1;     // rookie share shrinks toward league RB share
const RB_RATE_PRIOR_CARRIES = 120;   // YPC is noisy week-to-week; shrink heavier toward league back
const TEAM_CARRIES_PRIOR_GAMES = 2;
const RB_ROLE_MIN_CARRIES = 8;       // a prior game counts as a real role at 8+
const RB_MATE_OUT_STRENGTH = 0.5;    // half of an absent mate's share transfers

/** Statuses that mean "will not play": never project, never pick as a starter. */
const SIDELINED = /^(out|doubtful)$/i;

const sum = a => a.reduce((s, x) => s + x, 0);
const mean = a => a.length ? sum(a) / a.length : 0;
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));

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
 * opponent adjustment and calibration. rate x att === yds, so the frozen
 * rate_used / expected_volume columns still multiply back to the projection.
 */
function qbProjection(cur, prior, league) {
  const real = prior.filter(g => g.att >= QB_REAL_START_ATT);
  const base = real.length >= QB_MIN_PRIOR_STARTS
    ? { yds: mean(real.map(g => g.pyds)), att: mean(real.map(g => g.att)) }
    : league;
  const k = QB_PRIOR_GAMES, n = cur.length;
  const yds = (k * base.yds + sum(cur.map(g => g.pyds))) / (k + n);
  const att = (k * base.att + sum(cur.map(g => g.att))) / (k + n);
  return { yds, att, rate: att ? yds / att : 0, prior_source: real.length >= QB_MIN_PRIOR_STARTS ? "player" : "league" };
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
 * games/prior: [{car, ryds, team_car}] this season / last season (REG).
 * teamGames: this team's carries per game this season. teamPriorAvg: last
 * season's team average. shareOut: combined share of backfield mates newly
 * listed Out or Doubtful; shareAvailable: combined share of those playing.
 * leagueRate: league yards per carry among real-role backs.
 * rookieShare: optional fallback carry-share prior for rookies without prior-season logs.
 * Returns {share, team_carries, carries, rate}.
 */
function rbCarries(games, prior, teamGames, teamPriorAvg, leagueRate, shareOut = 0, shareAvailable = 0, rookieShare = null) {
  const tMean = teamGames.length ? mean(teamGames) : teamPriorAvg;
  const car = sum(games.map(g => g.car)), tt = sum(games.map(g => g.team_car));
  const ptt = sum(prior.map(g => g.team_car));
  const hasPrior = ptt > 0;
  const pShare = hasPrior ? sum(prior.map(g => g.car)) / ptt : rookieShare;
  const K = hasPrior ? RB_SHARE_PRIOR_GAMES : (pShare != null ? RB_ROOKIE_PRIOR_GAMES : 0);
  let share = pShare != null && K > 0 ? (car + K * pShare * tMean) / (tt + K * tMean) : (tt > 0 ? car / tt : 0);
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
  RB_SHARE_PRIOR_GAMES, RB_ROOKIE_PRIOR_GAMES, RB_RATE_PRIOR_CARRIES, TEAM_CARRIES_PRIOR_GAMES, RB_ROLE_MIN_CARRIES, RB_MATE_OUT_STRENGTH,
  rbCarries, rbLeagueRate, rbRookieShare,
  WR_SHARE_PRIOR_GAMES, WR_ROOKIE_PRIOR_GAMES, TEAM_TARGETS_PRIOR_GAMES, WR_YPT_PRIOR_TARGETS, WR_PRIOR_WEIGHT, WR_ADOT_PRIOR_TARGETS, WR_ADOT_SLOPE,
  wrLeagueBaseline, wrTargets, wrRate,
  SIDELINED,
  QB_PRIOR_GAMES, QB_REAL_START_ATT, QB_MIN_PRIOR_STARTS, qbLeagueBaseline, qbProjection
};
if (typeof module === 'object' && module.exports) module.exports = api;
else (typeof window !== 'undefined' ? window : this).LeoProps = api;
})();
