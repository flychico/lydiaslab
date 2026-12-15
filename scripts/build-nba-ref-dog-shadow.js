#!/usr/bin/env node
/**
 * NBA Heavy-Favorite Ref-Opposes Dog ATS Shadow Tracker (private; Lynold, 2026-12-14).
 * Not on the site, not a Leo Pick, no X post, zero impact on live calls or official records.
 *
 * Rule (locked effective 2026-12-14, before live tracking):
 *   - Game has a heavy market favorite: |home_spread| >= 6.0 (spread <= -6.0 for the favorite)
 *     at Leo's pre-tip read of record.
 *   - Assigned Crew Chief has >= 20 strictly prior NBA games (date < game_date) with a Home ATS
 *     lean opposing the favorite:
 *       * Home is favorite (home_spread <= -6.0) AND chief prior Home ATS <= 46.0% (opposes Home)
 *       * Away is favorite (home_spread >= +6.0) AND chief prior Home ATS >= 54.0% (opposes Away)
 *   - Shadow play: Underdog ATS at the frozen pre-tip spread, flat 1u at -110 (+0.909u W / -1.000u L / 0u P).
 *
 * Sub-buckets tracked inside record.json:
 *   - all:         All qualifying heavy-fav games (spread <= -6.0 + chief opposes fav)
 *   - leo65:       Subset where Leo pre-tip win probability on the favorite >= 65%
 *   - crew_agrees: Subset where the full 3-ref crew prior average Home ATS also opposes the favorite
 *
 * Bar to consider going live (Mondays only, requires Lynold's explicit yes):
 *   After 50 graded shadow bets from 2026-12-14, positive units AND win rate >= 53.5%.
 *
 * Walk-forward OOS baseline that motivated the shadow test (2025-26 to 2026-27, 1,348 games):
 *   - All heavy favs (spread <= -6) + chief opposes fav -> Dog ATS: 60-52 (53.6%, +2.55u, +2.3% ROI)
 *   - Leo >= 65% favs + chief opposes fav -> Dog ATS:               20-15 (57.1%, +3.18u, +9.1% ROI)
 *
 * Usage:
 *   node scripts/build-nba-ref-dog-shadow.js
 *
 * Writes data/nba/ref-dog-shadow/{locks.json, record.json, bets.csv}.
 * Runs in nba-publish.yml (locks pre-tip) and nba-grade.yml (grades finals); never fails the caller.
 */
"use strict";
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const FROM = "2026-12-14";
const MIN_SPREAD = 6.0;
const MIN_PRIOR_N = 20;
const HOME_LEAN_MIN = 0.54;
const AWAY_LEAN_MAX = 0.46;
const LEO_FAV_MIN = 0.65;
const WIN_PAYOUT = 100 / 110; // standard -110 spread vig
const OUT = path.join(ROOT, "data/nba/ref-dog-shadow");

function readJson(p, fallback = null) {
  try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch { return fallback; }
}

function readCsv(f) {
  if (!fs.existsSync(f)) return [];
  const L = fs.readFileSync(f, "utf8").trim().split(/\r?\n/);
  if (L.length < 2) return [];
  const H = L[0].split(",");
  return L.slice(1).map(l => {
    const c = l.split(",");
    const o = {};
    H.forEach((h, i) => { o[h] = c[i]; });
    return o;
  });
}

function readJsonl(f) {
  if (!fs.existsSync(f)) return [];
  return fs.readFileSync(f, "utf8").trim().split(/\r?\n/).filter(Boolean).map(l => {
    try { return JSON.parse(l); } catch { return null; }
  }).filter(Boolean);
}

function loadSpreadMap(ledgerRows) {
  const map = new Map(); // game_id -> home_spread
  for (const fn of ["data/nba/lines-2026.jsonl", "data/nba/lines-2027.jsonl"]) {
    for (const row of readJsonl(path.join(ROOT, fn))) {
      const id = String(row.game_id || "");
      const sp = row.home_spread ?? row.lines?.[0]?.spread;
      if (id && Number.isFinite(+sp)) map.set(id, +sp);
    }
  }
  for (const r of ledgerRows) {
    const id = String(r.game_id || "");
    if (id && r.mkt_home_spread !== "" && Number.isFinite(+r.mkt_home_spread)) {
      map.set(id, +r.mkt_home_spread);
    }
  }
  return map;
}

/**
 * Compute strictly out-of-sample (date < targetDate) Home ATS stats for every official.
 * Returns a function priorStats(refName, targetDate) -> { n, w, l, pct }
 */
function buildPriorIndex(espnCache, spreadMap) {
  const byDate = [];
  for (const [gid, g] of Object.entries(espnCache || {})) {
    if (!g || !g.completed || !g.date || !Array.isArray(g.crew) || !g.crew.length) continue;
    const hs = spreadMap.get(String(gid));
    if (!Number.isFinite(hs)) continue;
    const homeScore = Number(g.hs), awayScore = Number(g.as);
    if (!Number.isFinite(homeScore) || !Number.isFinite(awayScore)) continue;
    const diff = (homeScore - awayScore) + hs; // > 0 home covers, < 0 away covers, 0 push
    if (diff === 0) continue; // pushes excluded from ATS% denominator
    byDate.push({ date: g.date, crew: g.crew, homeCover: diff > 0 ? 1 : 0 });
  }
  byDate.sort((a, b) => a.date.localeCompare(b.date));

  return function priorStatsForDate(targetDate) {
    const counts = new Map();
    for (const g of byDate) {
      if (g.date >= targetDate) break;
      for (const name of g.crew) {
        let s = counts.get(name);
        if (!s) { s = { w: 0, l: 0 }; counts.set(name, s); }
        if (g.homeCover) s.w++; else s.l++;
      }
    }
    return counts;
  };
}

function crewPriorAvg(crew, counts) {
  const pcts = [];
  for (const name of crew || []) {
    const s = counts.get(name);
    if (s && (s.w + s.l) >= MIN_PRIOR_N) pcts.push(s.w / (s.w + s.l));
  }
  if (!pcts.length) return null;
  return pcts.reduce((a, b) => a + b, 0) / pcts.length;
}

function evaluateCandidate({ date, game_id, away, home, home_spread, leo_p_home, crew, counts }) {
  if (!Number.isFinite(home_spread) || Math.abs(home_spread) < MIN_SPREAD) return null;
  if (!Array.isArray(crew) || !crew.length) return null;

  const chief = crew[0];
  const st = counts.get(chief);
  if (!st || (st.w + st.l) < MIN_PRIOR_N) return null;
  const chiefN = st.w + st.l;
  const chiefHomeAts = st.w / chiefN;

  const homeFav = home_spread < 0;
  const fav = homeFav ? home : away;
  const dog = homeFav ? away : home;
  const dogSpread = Math.abs(home_spread); // e.g., +9.5

  // Ref opposes favorite:
  //   - Home favorite -> chief leans AWAY (home_ats <= 0.46)
  //   - Away favorite -> chief leans HOME (home_ats >= 0.54)
  const opposesFav = homeFav ? (chiefHomeAts <= AWAY_LEAN_MAX) : (chiefHomeAts >= HOME_LEAN_MIN);
  if (!opposesFav) return null;

  const crewAvg = crewPriorAvg(crew, counts);
  const crewAgrees = crewAvg != null && (homeFav ? crewAvg <= AWAY_LEAN_MAX : crewAvg >= HOME_LEAN_MIN);
  const leoFavP = Number.isFinite(leo_p_home) ? (homeFav ? leo_p_home : 1 - leo_p_home) : null;

  return {
    date,
    game_id: String(game_id),
    matchup: `${away} @ ${home}`,
    away,
    home,
    fav,
    dog,
    home_spread: +home_spread.toFixed(1),
    dog_spread: +dogSpread.toFixed(1),
    leo_fav_p: leoFavP != null ? +leoFavP.toFixed(4) : null,
    leo65: leoFavP != null && leoFavP >= LEO_FAV_MIN,
    crew_chief: chief,
    crew: crew.slice(),
    chief_prior_n: chiefN,
    chief_prior_home_ats: +chiefHomeAts.toFixed(4),
    crew_prior_home_ats: crewAvg != null ? +crewAvg.toFixed(4) : null,
    crew_agrees: crewAgrees,
  };
}

function gradeBet(bet, ledgerRow) {
  if (!ledgerRow || ledgerRow.home_score === "" || ledgerRow.away_score === "") {
    return { ...bet, status: "pending", away_score: null, home_score: null, margin: null, result: "", units: null };
  }
  const hs = Number(ledgerRow.home_score), as = Number(ledgerRow.away_score);
  if (!Number.isFinite(hs) || !Number.isFinite(as)) {
    return { ...bet, status: "pending", away_score: null, home_score: null, margin: null, result: "", units: null };
  }
  const homeFav = bet.home_spread < 0;
  // Dog cover margin: if home is fav (dog is away), away covers when (as - hs) + dog_spread > 0
  const dogCoverMargin = homeFav ? ((as - hs) + bet.dog_spread) : ((hs - as) + bet.dog_spread);
  const result = dogCoverMargin > 0 ? "W" : (dogCoverMargin < 0 ? "L" : "P");
  const units = result === "W" ? +WIN_PAYOUT.toFixed(3) : (result === "L" ? -1 : 0);
  return {
    ...bet,
    status: "graded",
    away_score: as,
    home_score: hs,
    margin: hs - as,
    result,
    units,
  };
}

function summary(list) {
  const graded = list.filter(b => b.status === "graded");
  const pending = list.filter(b => b.status === "pending").length;
  const w = graded.filter(b => b.result === "W").length;
  const l = graded.filter(b => b.result === "L").length;
  const p = graded.filter(b => b.result === "P").length;
  const dec = w + l;
  const u = graded.reduce((s, b) => s + (b.units || 0), 0);
  return {
    bets: graded.length,
    pending,
    won: w,
    lost: l,
    pushed: p,
    units: +u.toFixed(2),
    roi: dec ? +(u / dec).toFixed(4) : null,
    win_rate: dec ? +(w / dec).toFixed(4) : null,
  };
}

function main() {
  const refs = readJson(path.join(ROOT, "data/nba/referees.json"));
  if (!refs) throw new Error("Missing data/nba/referees.json");
  const ledgerRows = readCsv(path.join(ROOT, "data/nba/results-ledger.csv"));
  const ledgerById = new Map();
  for (const r of ledgerRows) {
    if (r.game_id && !ledgerById.has(String(r.game_id))) ledgerById.set(String(r.game_id), r);
  }

  const spreadMap = loadSpreadMap(ledgerRows);
  const priorForDate = buildPriorIndex(refs.espn_cache, spreadMap);
  const priorCache = new Map();
  const getPrior = d => {
    if (!priorCache.has(d)) priorCache.set(d, priorForDate(d));
    return priorCache.get(d);
  };

  // Load existing pre-tip locks (>= FROM) so we never lose a frozen spread/crew when today rolls over
  fs.mkdirSync(OUT, { recursive: true });
  const locksFile = path.join(OUT, "locks.json");
  const locks = readJson(locksFile, {});

  // 1) Lock any qualifying pre-tip games from referees.json today.games (>= FROM)
  const todayDate = refs.today?.date;
  if (todayDate && todayDate >= FROM && Array.isArray(refs.today?.games)) {
    const picksDoc = readJson(path.join(ROOT, `data/nba/picks-${todayDate}.json`), { games: [] });
    const picksById = new Map((picksDoc.games || []).map(g => [String(g.game_id), g]));
    const counts = getPrior(todayDate);

    for (const g of refs.today.games) {
      const gid = String(g.game_id || "");
      if (!gid || locks[gid]) continue;
      const pk = picksById.get(gid) || {};
      const hs = g.market?.home_spread ?? pk.market?.home_spread;
      const ph = pk.leo?.p_home;
      const crew = Array.isArray(g.crew) && g.crew.length ? g.crew : (g.crew_chief ? [g.crew_chief] : []);
      const cand = evaluateCandidate({
        date: todayDate,
        game_id: gid,
        away: g.away || pk.away,
        home: g.home || pk.home,
        home_spread: hs != null ? Number(hs) : NaN,
        leo_p_home: ph != null ? Number(ph) : NaN,
        crew,
        counts,
      });
      if (cand) {
        locks[gid] = { ...cand, locked_at: new Date().toISOString() };
      }
    }
    fs.writeFileSync(locksFile, JSON.stringify(locks, null, 2) + "\n");
  }

  // 2) Build full list of live shadow bets (>= FROM) and pre-test reference bets (< FROM)
  const liveById = new Map();
  const beforeList = [];

  // First, add all locked games (>= FROM)
  for (const [gid, lock] of Object.entries(locks)) {
    if (lock.date >= FROM) {
      liveById.set(gid, gradeBet(lock, ledgerById.get(gid)));
    }
  }

  // Next, scan graded ledger rows joined with espn_cache (catches historical pre-test + any >= FROM game not pre-locked)
  for (const r of ledgerRows) {
    const gid = String(r.game_id || "");
    if (!gid || liveById.has(gid)) continue;
    const espn = refs.espn_cache?.[gid];
    if (!espn || !Array.isArray(espn.crew) || !espn.crew.length) continue;
    const hs = r.mkt_home_spread !== "" ? Number(r.mkt_home_spread) : NaN;
    const ph = r.leo_p_home !== "" ? Number(r.leo_p_home) : NaN;
    const counts = getPrior(r.date);
    const cand = evaluateCandidate({
      date: r.date,
      game_id: gid,
      away: r.away,
      home: r.home,
      home_spread: hs,
      leo_p_home: ph,
      crew: espn.crew,
      counts,
    });
    if (!cand) continue;
    const graded = gradeBet(cand, r);
    if (r.date >= FROM) {
      liveById.set(gid, graded);
    } else {
      beforeList.push(graded);
    }
  }

  const live = Array.from(liveById.values()).sort((a, b) => (a.date.localeCompare(b.date) || a.game_id.localeCompare(b.game_id)));
  beforeList.sort((a, b) => (a.date.localeCompare(b.date) || a.game_id.localeCompare(b.game_id)));

  const doc = {
    rule: `Heavy market favorite (|spread| >= ${MIN_SPREAD}) where assigned Crew Chief (prior n >= ${MIN_PRIOR_N}) opposes the favorite (Home ATS <= ${AWAY_LEAN_MAX * 100}% vs home fav, >= ${HOME_LEAN_MIN * 100}% vs away fav) -> Underdog ATS, flat 1u at -110`,
    from: FROM,
    status: "shadow_only",
    bar: "After 50 graded shadow bets from 2026-12-14: positive units AND win rate >= 53.5% (Monday-only promotion with Lynold's explicit yes)",
    updated: new Date().toISOString(),
    record: {
      all: summary(live),
      leo65: summary(live.filter(b => b.leo65)),
      crew_agrees: summary(live.filter(b => b.crew_agrees)),
    },
    before_test: {
      note: "2026-27 live season games prior to 2026-12-14 (strictly walk-forward OOS, seen before lock; reference only)",
      all: summary(beforeList),
      leo65: summary(beforeList.filter(b => b.leo65)),
      crew_agrees: summary(beforeList.filter(b => b.crew_agrees)),
    },
    bets: live,
  };

  const recFile = path.join(OUT, "record.json");
  const nextStr = JSON.stringify(doc, null, 2) + "\n";
  const oldStr = fs.existsSync(recFile) ? fs.readFileSync(recFile, "utf8").replace(/"updated": "[^"]*",?/, "") : "";
  if (oldStr !== nextStr.replace(/"updated": "[^"]*",?/, "")) {
    fs.writeFileSync(recFile, nextStr);
  }

  const H = [
    "date", "game_id", "matchup", "dog", "dog_spread", "fav", "leo_fav_p", "leo65",
    "crew_chief", "chief_prior_n", "chief_prior_home_ats", "crew_prior_home_ats", "crew_agrees",
    "status", "away_score", "home_score", "result", "units"
  ];
  const csvLines = [
    H.join(","),
    ...live.map(b => H.map(k => {
      const v = b[k];
      if (v === null || v === undefined) return "";
      const s = String(v);
      return s.includes(",") ? `"${s.replace(/"/g, '""')}"` : s;
    }).join(","))
  ];
  fs.writeFileSync(path.join(OUT, "bets.csv"), csvLines.join("\n") + "\n");

  const a = doc.record.all;
  const b = doc.before_test.all;
  console.log(`nba ref-dog shadow: ${a.bets} graded (${a.pending} pending) since ${FROM}, ${a.won}-${a.lost}${a.pushed ? "-" + a.pushed : ""}, ${a.units >= 0 ? "+" : ""}${a.units}u | pre-test 26-27: ${b.won}-${b.lost} (${b.units >= 0 ? "+" : ""}${b.units}u)`);
}

try { main(); } catch (e) { console.error("nba ref-dog shadow: " + e.message); }
