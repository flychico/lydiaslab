#!/usr/bin/env node
/**
 * Build data/mlb/umpires.json: MLB Home Plate Umpire trends (2024-2026) —
 * Home Win %, Avg Total Runs, Run Environment vs League Avg, Over/Under record
 * (joined with Leo's 2026 closing totals & ML briefs), daily StatsAPI assignments,
 * and strict walk-forward backtest.
 *
 * Sources (100% free, zero auth):
 *   1. MLB StatsAPI schedule endpoint (sportId=1, hydrate=officials,linescore):
 *      2024, 2025, 2026 regular-season games (~7,200+ games, cached by completed season).
 *   2. data/totals/<date>.json & data/member-brief/<date>.json (2026 closing totals
 *      and Leo ML reads for O/U & ML backtesting).
 *
 * Usage:
 *   node scripts/build-mlb-umpires.js
 */
"use strict";
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const MLB_DIR = path.join(ROOT, "data", "mlb");
const OUT = path.join(MLB_DIR, "umpires.json");
const SEASONS = [2024, 2025, 2026];
const MIN_GAMES = 35;

const r1 = x => Math.round(x * 10) / 10;
const r2 = x => Math.round(x * 100) / 100;
const r3 = x => Math.round(x * 1000) / 1000;
const num = v => { const x = Number.parseFloat(v); return Number.isFinite(x) ? x : null; };

const TEAM_SHORT = {
  "Arizona Diamondbacks": "Diamondbacks", "Athletics": "Athletics", "Oakland Athletics": "Athletics",
  "Atlanta Braves": "Braves", "Baltimore Orioles": "Orioles", "Boston Red Sox": "Red Sox",
  "Chicago Cubs": "Cubs", "Chicago White Sox": "White Sox", "Cincinnati Reds": "Reds",
  "Cleveland Guardians": "Guardians", "Colorado Rockies": "Rockies", "Detroit Tigers": "Tigers",
  "Houston Astros": "Astros", "Kansas City Royals": "Royals", "Los Angeles Angels": "Angels",
  "Los Angeles Dodgers": "Dodgers", "Miami Marlins": "Marlins", "Milwaukee Brewers": "Brewers",
  "Minnesota Twins": "Twins", "New York Mets": "Mets", "New York Yankees": "Yankees",
  "Philadelphia Phillies": "Phillies", "Pittsburgh Pirates": "Pirates", "San Diego Padres": "Padres",
  "San Francisco Giants": "Giants", "Seattle Mariners": "Mariners", "St. Louis Cardinals": "Cardinals",
  "Tampa Bay Rays": "Rays", "Texas Rangers": "Rangers", "Toronto Blue Jays": "Blue Jays",
  "Washington Nationals": "Nationals"
};

async function fetchJson(url, timeoutMs = 25000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: ctl.signal,
      headers: { "User-Agent": "Mozilla/5.0 (compatible; NDHorizonLeo/1.0)" }
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally { clearTimeout(t); }
}

async function fetchSeasonGames(season) {
  const url = `https://statsapi.mlb.com/api/v1/schedule?sportId=1&season=${season}&gameType=R&hydrate=officials,linescore`;
  const d = await fetchJson(url, 30000);
  const out = [];
  for (const dt of d.dates || []) {
    for (const g of dt.games || []) {
      const state = g.status && g.status.abstractGameState;
      const offs = g.officials || [];
      const hp = offs.find(o => String(o.officialType || "").toLowerCase() === "home plate");
      const ump = hp && hp.official && hp.official.fullName ? hp.official.fullName.trim() : null;
      const away = g.teams && g.teams.away, home = g.teams && g.teams.home;
      if (!away || !home) continue;
      const as = num(away.score), hs = num(home.score);
      if (state === "Final" && ump && as != null && hs != null) {
        out.push({
          pk: String(g.gamePk),
          date: dt.date,
          season,
          away: away.team.name,
          home: home.team.name,
          as, hs,
          umpire: ump,
          umpire_id: hp.official.id || null
        });
      }
    }
  }
  return out;
}

function loadLocalTotalsAndBriefs() {
  const totalsByPk = {};
  const tDir = path.join(ROOT, "data", "totals");
  if (fs.existsSync(tDir)) {
    for (const f of fs.readdirSync(tDir)) {
      if (!/^\d{4}-\d{2}-\d{2}\.json$/.test(f)) continue;
      try {
        const doc = JSON.parse(fs.readFileSync(path.join(tDir, f), "utf8"));
        for (const [pk, gm] of Object.entries((doc && doc.games) || {})) {
          if (gm && Number.isFinite(gm.line)) {
            totalsByPk[String(pk)] = { line: Number(gm.line), proj: Number.isFinite(gm.projection) ? Number(gm.projection) : null };
          }
        }
      } catch (e) {}
    }
  }
  const briefByPk = {};
  const bDir = path.join(ROOT, "data", "member-brief");
  if (fs.existsSync(bDir)) {
    for (const f of fs.readdirSync(bDir)) {
      if (!/^\d{4}-\d{2}-\d{2}\.json$/.test(f)) continue;
      try {
        const doc = JSON.parse(fs.readFileSync(path.join(bDir, f), "utf8"));
        for (const g of (doc && doc.games) || []) {
          if (g && g.game_pk) {
            briefByPk[String(g.game_pk)] = {
              status: g.status,
              pick_team: g.pick_team,
              side: g.side,
              model_prob: num(g.model_probability)
            };
          }
        }
      } catch (e) {}
    }
  }
  return { totalsByPk, briefByPk };
}

function summarize(list, lgAvgRuns, lgHomePct) {
  let hw = 0, hl = 0, runs = 0, marginSum = 0;
  let ovW = 0, ovL = 0, ovP = 0, ovU = 0;
  for (const g of list) {
    runs += g.hs + g.as;
    marginSum += (g.hs - g.as);
    if (g.hs > g.as) hw++;
    else if (g.as > g.hs) hl++;
    if (g.total_line != null) {
      const tot = g.hs + g.as;
      if (tot > g.total_line) { ovW++; ovU += 100 / 110; }
      else if (tot < g.total_line) { ovL++; ovU -= 1; }
      else ovP++;
    }
  }
  const n = list.length;
  const hDec = hw + hl;
  const hPct = hDec ? hw / hDec : 0.5;
  const avgRuns = n ? runs / n : lgAvgRuns;
  const runsVsLg = avgRuns - lgAvgRuns;
  const homeVsLg = hPct - lgHomePct;
  const ovDec = ovW + ovL;
  const ovPct = ovDec ? ovW / ovDec : null;

  // Strict bar matching NBA/NFL honest rebuild (Lynold, 2026-12-20, Item 8): 60+ decided games and >= 2 SE.
  const homeZ = hDec ? (hPct - lgHomePct) / Math.sqrt(lgHomePct * (1 - lgHomePct) / hDec) : 0;
  const ouZ = ovDec ? (ovPct - 0.5) / Math.sqrt(0.25 / ovDec) : 0;
  const lean = (hDec >= 60 && Math.abs(homeZ) >= 2.0) ? (homeZ > 0 ? "home" : "away") : "neutral";
  const zoneLean = (ovDec >= 60 && Math.abs(ouZ) >= 2.0) ? (ouZ > 0 ? "over" : "under") : "neutral";

  return {
    n,
    lean,
    zone_lean: zoneLean,
    home_z: r2(homeZ),
    ou_z: r2(ouZ),
    home_ml: `${hw}-${hl}`,
    home_w: hw, home_l: hl,
    home_win_pct: r3(hPct),
    home_vs_lg: r3(homeVsLg),
    avg_runs: r2(avgRuns),
    runs_vs_lg: r2(runsVsLg),
    avg_home_margin: n ? r2(marginSum / n) : 0,
    over_under: ovDec ? `${ovW}-${ovL}${ovP ? "-" + ovP : ""}` : "—",
    over_w: ovW, over_l: ovL, over_p: ovP,
    over_pct: ovPct != null ? r3(ovPct) : null,
    over_units: ovDec ? r2(ovU) : null
  };
}

function runWalkForwardBacktest(games) {
  // Strictly chronological expanding window across 2024-2026:
  // Evaluate each game using ONLY that umpire's prior games (n >= 25).
  const sorted = games.slice().sort((a, b) => a.date.localeCompare(b.date) || a.pk.localeCompare(b.pk));
  const prior = {}; // umpire -> { n, runs, hw, hl }
  let cumN = 0, cumRuns = 0, cumHw = 0;

  const zoneOver = { n: 0, runs: 0, lgRuns: 0, ovW: 0, ovL: 0, ovP: 0, ovU: 0 };
  const zoneUnder = { n: 0, runs: 0, lgRuns: 0, ovW: 0, ovL: 0, ovP: 0, ovU: 0 };
  const homeLean = { hw: 0, hl: 0 };
  const roadLean = { hw: 0, hl: 0 };
  const leoMl = { tailwind: { w: 0, l: 0 }, neutral: { w: 0, l: 0 }, headwind: { w: 0, l: 0 } };

  const dates = [...new Set(sorted.map(g => g.date))];
  for (const dt of dates) {
    const dayGames = sorted.filter(g => g.date === dt);
    const lgRuns = cumN >= 200 ? cumRuns / cumN : null;
    const lgHome = cumN >= 200 ? cumHw / cumN : null;

    if (lgRuns != null) {
      for (const g of dayGames) {
        const st = prior[g.umpire];
        if (!st || st.n < 25) continue;
        const uRuns = st.runs / st.n;
        const uHome = st.hw / st.n;
        const tot = g.hs + g.as;
        if (uRuns - lgRuns >= 0.40) {
          zoneOver.n++; zoneOver.runs += tot; zoneOver.lgRuns += lgRuns;
          if (g.total_line != null) {
            if (tot > g.total_line) { zoneOver.ovW++; zoneOver.ovU += 100 / 110; }
            else if (tot < g.total_line) { zoneOver.ovL++; zoneOver.ovU -= 1; }
            else zoneOver.ovP++;
          }
        } else if (uRuns - lgRuns <= -0.40) {
          zoneUnder.n++; zoneUnder.runs += tot; zoneUnder.lgRuns += lgRuns;
          if (g.total_line != null) {
            if (tot < g.total_line) { zoneUnder.ovW++; zoneUnder.ovU += 100 / 110; }
            else if (tot > g.total_line) { zoneUnder.ovL++; zoneUnder.ovU -= 1; }
            else zoneUnder.ovP++;
          }
        }

        const uSide = (uHome - lgHome >= 0.045) ? "home" : (uHome - lgHome <= -0.045) ? "away" : "neutral";
        if (uSide === "home") { if (g.hs > g.as) homeLean.hw++; else homeLean.hl++; }
        else if (uSide === "away") { if (g.hs > g.as) roadLean.hw++; else roadLean.hl++; }

        if (g.brief && g.brief.side) {
          const won = (g.brief.side === "home" && g.hs > g.as) || (g.brief.side === "away" && g.as > g.hs);
          const bucket = uSide === "neutral" ? leoMl.neutral : (uSide === g.brief.side ? leoMl.tailwind : leoMl.headwind);
          if (won) bucket.w++; else bucket.l++;
        }
      }
    }

    for (const g of dayGames) {
      const st = prior[g.umpire] || (prior[g.umpire] = { n: 0, runs: 0, hw: 0, hl: 0 });
      st.n++; st.runs += g.hs + g.as;
      if (g.hs > g.as) st.hw++; else st.hl++;
      cumN++; cumRuns += g.hs + g.as;
      if (g.hs > g.as) cumHw++;
    }
  }

  const fmtZ = z => ({
    n_games: z.n,
    actual_avg_runs: z.n ? r2(z.runs / z.n) : null,
    expected_lg_runs: z.n ? r2(z.lgRuns / z.n) : null,
    run_diff: z.n ? r2((z.runs - z.lgRuns) / z.n) : null,
    ou_record: (z.ovW + z.ovL) ? `${z.ovW}-${z.ovL}${z.ovP ? "-" + z.ovP : ""}` : "—",
    ou_pct: (z.ovW + z.ovL) ? r3(z.ovW / (z.ovW + z.ovL)) : null,
    ou_units: (z.ovW + z.ovL) ? r2(z.ovU) : null
  });
  const fmtWl = b => ({ record: `${b.w ?? b.hw}-${b.l ?? b.hl}`, n: (b.w ?? b.hw) + (b.l ?? b.hl), pct: ((b.w ?? b.hw) + (b.l ?? b.hl)) ? r3((b.w ?? b.hw) / ((b.w ?? b.hw) + (b.l ?? b.hl))) : null });

  return {
    method: "Strictly out-of-sample expanding window (2024-2026): each game evaluated using only that umpire's prior games (n >= 25).",
    hitters_zone_over: fmtZ(zoneOver),
    pitchers_zone_under: fmtZ(zoneUnder),
    home_leaning_umps: fmtWl(homeLean),
    road_leaning_umps: fmtWl(roadLean),
    leo_2026_ml_by_ump: {
      tailwind: fmtWl(leoMl.tailwind),
      neutral: fmtWl(leoMl.neutral),
      headwind: fmtWl(leoMl.headwind)
    }
  };
}

async function main() {
  if (!fs.existsSync(MLB_DIR)) fs.mkdirSync(MLB_DIR, { recursive: true });
  let prev = { season_cache: {} };
  try { prev = JSON.parse(fs.readFileSync(OUT, "utf8")); } catch (e) {}
  const seasonCache = prev.season_cache || {};
  const curYear = new Date().getFullYear();

  const allGames = [];
  for (const yr of SEASONS) {
    // Cache completed seasons (and 2026 once past November)
    const isFinished = yr < curYear || (yr === curYear && new Date().getMonth() >= 10);
    if (isFinished && Array.isArray(seasonCache[yr]) && seasonCache[yr].length > 1000) {
      allGames.push(...seasonCache[yr]);
      console.log(`MLB ${yr}: loaded ${seasonCache[yr].length} games from cache`);
    } else {
      console.log(`MLB ${yr}: fetching from StatsAPI...`);
      const rows = await fetchSeasonGames(yr);
      seasonCache[yr] = rows;
      allGames.push(...rows);
      console.log(`MLB ${yr}: fetched ${rows.length} games with Home Plate umpires`);
    }
  }

  const { totalsByPk, briefByPk } = loadLocalTotalsAndBriefs();
  for (const g of allGames) {
    const t = totalsByPk[g.pk];
    g.total_line = t ? t.line : null;
    g.brief = briefByPk[g.pk] || null;
  }

  const lgAvgRuns = allGames.length ? allGames.reduce((s, g) => s + g.hs + g.as, 0) / allGames.length : 8.8;
  const lgHomePct = allGames.length ? allGames.filter(g => g.hs > g.as).length / allGames.length : 0.535;

  const byUmp = {};
  const byUmpSeason = {};
  const recentByUmp = {};
  for (const g of allGames) {
    (byUmp[g.umpire] = byUmp[g.umpire] || []).push(g);
    byUmpSeason[g.umpire] = byUmpSeason[g.umpire] || {};
    (byUmpSeason[g.umpire][g.season] = byUmpSeason[g.umpire][g.season] || []).push(g);
    (recentByUmp[g.umpire] = recentByUmp[g.umpire] || []).push({
      pk: g.pk, date: g.date, season: g.season,
      away: TEAM_SHORT[g.away] || g.away, home: TEAM_SHORT[g.home] || g.home,
      as: g.as, hs: g.hs, total_line: g.total_line
    });
  }

  const umpires = {};
  for (const [nm, list] of Object.entries(byUmp)) {
    const overall = summarize(list, lgAvgRuns, lgHomePct);
    const bySeason = {};
    for (const [yr, sl] of Object.entries(byUmpSeason[nm] || {})) {
      const yrGames = allGames.filter(x => x.season === Number(yr));
      const yrAvgR = yrGames.reduce((s, x) => s + x.hs + x.as, 0) / (yrGames.length || 1);
      const yrHome = yrGames.filter(x => x.hs > x.as).length / (yrGames.length || 1);
      bySeason[yr] = summarize(sl, yrAvgR, yrHome);
    }
    umpires[nm] = {
      overall,
      by_season: bySeason,
      recent_games: (recentByUmp[nm] || []).slice(-20).reverse()
    };
  }

  // Latest slate games (so offseason visitors still see real assignments from the latest regular-season day)
  const latestDate = allGames.length ? allGames.reduce((m, g) => g.date > m ? g.date : m, "") : "";
  const latestGames = allGames.filter(g => g.date === latestDate).map(g => ({
    pk: g.pk, date: g.date, away: g.away, home: g.home,
    away_short: TEAM_SHORT[g.away] || g.away, home_short: TEAM_SHORT[g.home] || g.home,
    as: g.as, hs: g.hs, umpire: g.umpire,
    stats: umpires[g.umpire] ? umpires[g.umpire].overall : null
  }));

  const backtest = runWalkForwardBacktest(allGames);

  const outDoc = {
    updated_at: new Date().toISOString(),
    seasons: "2024 to 2026",
    total_games_analyzed: allGames.length,
    total_umpires: Object.keys(umpires).length,
    league_baseline: {
      avg_runs: r2(lgAvgRuns),
      home_win_pct: r3(lgHomePct)
    },
    rule_thresholds: {
      min_games: MIN_GAMES,
      runs_vs_lg_zone: 0.40,
      home_vs_lg_lean: 0.045
    },
    backtest,
    latest_slate: {
      date: latestDate,
      count: latestGames.length,
      games: latestGames
    },
    umpires,
    season_cache: seasonCache
  };

  fs.writeFileSync(OUT, JSON.stringify(outDoc, null, 1));
  console.log(`Wrote ${OUT}: ${allGames.length} games, ${Object.keys(umpires).length} umpires, lgAvgRuns=${r2(lgAvgRuns)}, lgHomePct=${r3(lgHomePct)}`);
  console.log("Walk-forward backtest:", JSON.stringify(backtest, null, 2));
}

main().catch(e => { console.error(e); process.exit(1); });
