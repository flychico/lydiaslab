#!/usr/bin/env node
/**
 * Build data/nba/referees.json: NBA official assignments (pre-game daily 9 AM ET
 * from official.nba.com + historical 2025-26 & 2026-27 from ESPN summaries) and
 * Home ATS / Home ML / Over-Under / Fouls / FTA tendencies + walk-forward backtest.
 *
 * Sources (100% free, zero auth):
 *   1. data/nba/lines-2026.jsonl, data/nba/lines-2027.jsonl, data/nba/picks-*.json,
 *      data/nba/schedule.json, data/nba/results.json (lines & scores).
 *   2. ESPN NBA summary API (gameInfo.officials, scores, team fouls & FTAs):
 *      incrementally cached in data/nba/referees.json (espn_cache) so CI runs in ~1s.
 *   3. https://official.nba.com/referee-assignments/ (published 9:00 AM ET daily):
 *      pre-game Crew Chief, Referee, Umpire assignments.
 *
 * Usage:
 *   node scripts/build-nba-referees.js
 */
"use strict";
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const NBA_DIR = path.join(ROOT, "data", "nba");
const OUT = path.join(NBA_DIR, "referees.json");
const NBA_ASSIGN_URL = "https://official.nba.com/referee-assignments/";

// Honest rebuild (Lynold, 2026-12-19: "the ref calls and trends are flakey at best"). A split-half test on
// 1,391 games showed an official's home ATS record does not repeat (r about 0.05) and over/under repeats
// only weakly (about 0.2); the old 25 game / 55% rule was labeling noise (crew ATS follow 218-218).
// A lean now needs 60+ decided games AND a record at least 2 standard errors from a coin flip.
const MIN_GAMES = 60;
const LEAN_Z = 2.0;
const CREW_MIN_GAMES = 150;
// Whistle (fouls, free throws) is the one trait with some carry-over, so it is shrunk toward the league
// average by sample size before it is shown or used: adjusted = raw delta * n / (n + SHRINK_K).
const SHRINK_K = 40;
const zOf = (w, l) => (w + l) ? (w - l) / Math.sqrt(w + l) : 0;
const shrink = (delta, n) => delta == null ? null : delta * n / (n + SHRINK_K);
const HOME_LEAN_PCT = 0.55;
const AWAY_LEAN_PCT = 0.45;
const OVER_LEAN_PCT = 0.55;
const UNDER_LEAN_PCT = 0.45;

const r1 = x => Math.round(x * 10) / 10;
const r2 = x => Math.round(x * 100) / 100;
const r3 = x => Math.round(x * 1000) / 1000;
const num = v => { const x = Number.parseFloat(v); return Number.isFinite(x) ? x : null; };
const payout = ml => ml == null ? 0 : (ml > 0 ? ml / 100 : 100 / Math.abs(ml));
const imp = ml => ml == null ? 0.5 : (ml < 0 ? Math.abs(ml) / (Math.abs(ml) + 100) : 100 / (ml + 100));
const nyToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());

const CITY_TO_ABBR = {
  "atlanta": "ATL", "boston": "BOS", "brooklyn": "BKN", "charlotte": "CHA",
  "chicago": "CHI", "cleveland": "CLE", "dallas": "DAL", "denver": "DEN",
  "detroit": "DET", "golden state": "GS", "houston": "HOU", "indiana": "IND",
  "la clippers": "LAC", "l.a. clippers": "LAC", "clippers": "LAC",
  "la lakers": "LAL", "l.a. lakers": "LAL", "lakers": "LAL",
  "memphis": "MEM", "miami": "MIA", "milwaukee": "MIL", "minnesota": "MIN",
  "new orleans": "NO", "new york": "NY", "oklahoma city": "OKC", "orlando": "ORL",
  "philadelphia": "PHI", "phoenix": "PHX", "portland": "POR", "sacramento": "SAC",
  "san antonio": "SA", "toronto": "TOR", "utah": "UTAH", "washington": "WSH"
};
const ESPN_TO_LEO = { GSW: "GS", NOP: "NO", NYK: "NY", SAS: "SA", UTA: "UTAH", WAS: "WSH", PHO: "PHX", NOH: "NO" };
const toLeoAbbr = a => {
  const u = String(a || "").toUpperCase().trim();
  return ESPN_TO_LEO[u] || u;
};

function mapCity(s) {
  const c = String(s || "").toLowerCase().replace(/\./g, "").replace(/\s+/g, " ").trim();
  if (CITY_TO_ABBR[c]) return CITY_TO_ABBR[c];
  for (const [k, v] of Object.entries(CITY_TO_ABBR)) {
    if (c.includes(k)) return v;
  }
  return null;
}

function normalizeRef(name) {
  return String(name || "")
    .replace(/\s*\(#?\d+\)\s*/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function stripTags(html) {
  return String(html || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&nbsp;/g, " ")
    .replace(/&#8217;|&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, " ")
    .trim();
}

async function fetchText(url, timeoutMs = 12000) {
  let lastErr;
  for (let attempt = 0; attempt < 2; attempt++) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        signal: ctl.signal,
        headers: {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
          "Accept": "text/html,application/json,*/*"
        }
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.text();
    } catch (e) { lastErr = e; }
    finally { clearTimeout(t); }
  }
  throw lastErr;
}

async function fetchJson(url, timeoutMs = 10000) {
  return JSON.parse(await fetchText(url, timeoutMs));
}

async function fetchOfficialNbaAssignments() {
  const out = { date: null, games: [] };
  try {
    const html = await fetchText(NBA_ASSIGN_URL, 12000);
    // Date headline e.g. "Referee Assignments for December 6, 2026"
    const dm = html.match(/Referee Assignments(?:\s+for)?\s+([A-Z][a-z]+\s+\d{1,2},\s+\d{4})/i)
      || html.match(/(\d{1,2}\/\d{1,2}\/\d{4})/);
    if (dm) {
      const dt = new Date(dm[1]);
      if (!Number.isNaN(dt.getTime())) {
        out.date = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(dt);
      }
    }
    const tb = html.match(/<table[^>]*class="[^"]*table[^"]*"[^>]*>[\s\S]*?<\/table>/i) || html.match(/<table[\s\S]*?<\/table>/i);
    if (!tb) return out;
    const rows = tb[0].match(/<tr[^>]*>[\s\S]*?<\/tr>/gi) || [];
    for (const tr of rows) {
      const tds = (tr.match(/<td[^>]*>[\s\S]*?<\/td>/gi) || []).map(stripTags);
      if (tds.length < 4) continue;
      const gm = tds[0].match(/^(.+?)\s*@\s*(.+)$/);
      if (!gm) continue;
      const away = mapCity(gm[1]), home = mapCity(gm[2]);
      if (!away || !home) continue;
      const chief = normalizeRef(tds[1]);
      const ref2 = normalizeRef(tds[2]);
      const ref3 = normalizeRef(tds[3]);
      const crew = [chief, ref2, ref3].filter(Boolean);
      if (!crew.length) continue;
      out.games.push({ matchup: `${away} @ ${home}`, away, home, crew_chief: crew[0], crew });
    }
  } catch (e) {
    console.warn(`::warning::official.nba.com fetch failed: ${e.message}`);
  }
  return out;
}

function loadJsonlLines(file) {
  const map = new Map();
  if (!fs.existsSync(file)) return map;
  const lines = fs.readFileSync(file, "utf8").split("\n");
  for (const ln of lines) {
    if (!ln.trim()) continue;
    try {
      const obj = JSON.parse(ln);
      const l = Array.isArray(obj.lines) && obj.lines.length ? obj.lines[0] : null;
      if (!obj.game_id || !l) continue;
      map.set(String(obj.game_id), {
        home_spread: num(l.spread),
        total: num(l.ou),
        home_ml: num(l.home_ml),
        away_ml: num(l.away_ml)
      });
    } catch (e) {}
  }
  return map;
}

function summarize(list) {
  let atsW = 0, atsL = 0, atsP = 0, atsUnits = 0, atsDiff = 0, atsN = 0;
  let mlW = 0, mlL = 0, mlUnits = 0, mlExp = 0;
  let ovW = 0, ovL = 0, ovP = 0, ovUnits = 0, ouDiff = 0, ouN = 0;
  let favW = 0, favL = 0, dogW = 0, dogL = 0;
  let ptsSum = 0, foulSum = 0, foulN = 0, ftaSum = 0, ftaN = 0;
  let hFoulDiffSum = 0, hFoulDiffN = 0, hFtaDiffSum = 0, hFtaDiffN = 0;
  for (const g of list) {
    const margin = g.hs - g.as;
    const tot = g.hs + g.as;
    ptsSum += tot;
    if (g.fouls != null) { foulSum += g.fouls; foulN++; }
    if (g.fta != null) { ftaSum += g.fta; ftaN++; }
    if (g.home_fouls != null && g.away_fouls != null) { hFoulDiffSum += (g.home_fouls - g.away_fouls); hFoulDiffN++; }
    if (g.home_fta != null && g.away_fta != null) { hFtaDiffSum += (g.home_fta - g.away_fta); hFtaDiffN++; }
    if (g.home_spread != null) {
      // home_spread is standard betting notation (e.g. -5.5 = home favored by 5.5)
      const d = margin + g.home_spread;
      atsDiff += d;
      atsN++;
      if (d > 0) { atsW++; atsUnits += 100 / 110; }
      else if (d < 0) { atsL++; atsUnits -= 1; }
      else atsP++;
      if (g.home_spread < 0) { if (d > 0) favW++; else if (d < 0) favL++; }
      else if (g.home_spread > 0) { if (d > 0) dogW++; else if (d < 0) dogL++; }
    }
    if (margin > 0) { mlW++; if (g.home_ml != null) mlUnits += payout(g.home_ml); }
    else if (margin < 0) { mlL++; if (g.home_ml != null) mlUnits -= 1; }
    if (g.home_ml != null && g.away_ml != null) {
      const ih = imp(g.home_ml), ia = imp(g.away_ml);
      mlExp += ih / (ih + ia);
    } else mlExp += 0.5;
    if (g.total != null) {
      ouDiff += (tot - g.total);
      ouN++;
      if (tot > g.total) { ovW++; ovUnits += 100 / 110; }
      else if (tot < g.total) { ovL++; ovUnits -= 1; }
      else ovP++;
    }
  }
  const n = list.length;
  const atsDec = atsW + atsL;
  const mlDec = mlW + mlL;
  const ovDec = ovW + ovL;
  const atsPct = atsDec ? atsW / atsDec : 0.5;
  const mlPct = mlDec ? mlW / mlDec : 0.5;
  const ovPct = ovDec ? ovW / ovDec : 0.5;
  const atsZ = zOf(atsW, atsL), ouZ = zOf(ovW, ovL);
  const lean = atsDec >= MIN_GAMES
    ? (atsZ >= LEAN_Z ? "home" : atsZ <= -LEAN_Z ? "away" : "neutral")
    : "neutral";
  const ouLean = ovDec >= MIN_GAMES
    ? (ouZ >= LEAN_Z ? "over" : ouZ <= -LEAN_Z ? "under" : "neutral")
    : "neutral";
  return {
    n,
    lean,
    ou_lean: ouLean,
    ats_z: r2(atsZ),
    ou_z: r2(ouZ),
    sample: atsDec >= MIN_GAMES ? "full" : atsDec >= 25 ? "small" : "tiny",
    home_ats: `${atsW}-${atsL}${atsP ? "-" + atsP : ""}`,
    home_ats_w: atsW, home_ats_l: atsL, home_ats_p: atsP,
    home_ats_pct: r3(atsPct),
    home_ats_units: r2(atsUnits),
    home_ats_avg_diff: atsN ? r2(atsDiff / atsN) : 0,
    home_ml: `${mlW}-${mlL}`,
    home_ml_w: mlW, home_ml_l: mlL,
    home_ml_pct: r3(mlPct),
    home_ml_exp_pct: n ? r3(mlExp / n) : 0.5,
    home_ml_units: r2(mlUnits),
    home_fav_ats: `${favW}-${favL}`,
    home_dog_ats: `${dogW}-${dogL}`,
    home_fav_w: favW, home_fav_l: favL,
    home_dog_w: dogW, home_dog_l: dogL,
    over_under: `${ovW}-${ovL}${ovP ? "-" + ovP : ""}`,
    over_w: ovW, over_l: ovL, over_p: ovP,
    over_pct: r3(ovPct),
    over_units: r2(ovUnits),
    avg_ou_diff: ouN ? r2(ouDiff / ouN) : null,
    avg_total_pts: n ? r1(ptsSum / n) : null,
    avg_fouls: foulN ? r1(foulSum / foulN) : null,
    avg_fta: ftaN ? r1(ftaSum / ftaN) : null,
    avg_home_foul_diff: hFoulDiffN ? r2(hFoulDiffSum / hFoulDiffN) : null,
    avg_home_fta_diff: hFtaDiffN ? r2(hFtaDiffSum / hFtaDiffN) : null
  };
}

function parseBoxTeamSplit(teams, statName) {
  let homeVal = null, awayVal = null;
  for (const t of teams || []) {
    const s = (t.statistics || []).find(x => x.name === statName || String(x.label || "").toLowerCase() === statName);
    if (!s) continue;
    const val = String(s.displayValue || "");
    let v = null;
    if (statName === "freeThrowsMade-freeThrowsAttempted") {
      const m = val.match(/\d+\s*-\s*(\d+)/);
      if (m) v = Number(m[1]);
    } else {
      v = num(val);
    }
    if (v == null) continue;
    if (t.homeAway === "home") homeVal = v;
    else if (t.homeAway === "away") awayVal = v;
  }
  const total = homeVal != null && awayVal != null ? homeVal + awayVal : null;
  return { total, home: homeVal, away: awayVal };
}

function crewStats(crew, refSummaryMap, leagueAvg) {
  const members = (crew || []).map(nm => ({ name: nm, stats: refSummaryMap[nm] || null })).filter(x => x.stats && x.stats.n >= 10);
  if (!members.length) return null;
  const atsWAvg = members.reduce((s, m) => s + m.stats.home_ats_pct, 0) / members.length;
  const ovWAvg = members.reduce((s, m) => s + m.stats.over_pct, 0) / members.length;
  const fVals = members.map(m => m.stats.avg_fouls).filter(v => v != null);
  const ftaVals = members.map(m => m.stats.avg_fta).filter(v => v != null);
  const ftaDiffVals = members.map(m => m.stats.avg_home_fta_diff).filter(v => v != null);
  const ouDiffVals = members.map(m => m.stats.avg_ou_diff).filter(v => v != null);
  const totN = members.reduce((s, m) => s + m.stats.n, 0);
  // Crew lean: pool the members' records and require the pooled record to clear the same 2 standard error bar.
  const cAtsW = members.reduce((s, m) => s + (m.stats.home_ats_w || 0), 0), cAtsL = members.reduce((s, m) => s + (m.stats.home_ats_l || 0), 0);
  const cOvW = members.reduce((s, m) => s + (m.stats.over_w || 0), 0), cOvL = members.reduce((s, m) => s + (m.stats.over_l || 0), 0);
  const cAtsZ = zOf(cAtsW, cAtsL), cOuZ = zOf(cOvW, cOvL);
  const lean = totN >= CREW_MIN_GAMES ? (cAtsZ >= LEAN_Z ? "home" : cAtsZ <= -LEAN_Z ? "away" : "neutral") : "neutral";
  const ouLean = totN >= CREW_MIN_GAMES ? (cOuZ >= LEAN_Z ? "over" : cOuZ <= -LEAN_Z ? "under" : "neutral") : "neutral";
  const avgFouls = fVals.length ? r1(fVals.reduce((a, b) => a + b, 0) / fVals.length) : null;
  const avgFta = ftaVals.length ? r1(ftaVals.reduce((a, b) => a + b, 0) / ftaVals.length) : null;
  // Whistle: each member's delta is shrunk by his own sample, then averaged.
  const lgF = leagueAvg && leagueAvg.avg_fouls != null ? leagueAvg.avg_fouls : null;
  const lgT = leagueAvg && leagueAvg.avg_fta != null ? leagueAvg.avg_fta : null;
  const fAdj = lgF == null ? [] : members.filter(m => m.stats.avg_fouls != null).map(m => shrink(m.stats.avg_fouls - lgF, m.stats.n));
  const tAdj = lgT == null ? [] : members.filter(m => m.stats.avg_fta != null).map(m => shrink(m.stats.avg_fta - lgT, m.stats.n));
  const foulsDelta = fAdj.length ? r1(fAdj.reduce((a, b) => a + b, 0) / fAdj.length) : null;
  const ftaDelta = tAdj.length ? r1(tAdj.reduce((a, b) => a + b, 0) / tAdj.length) : null;
  let whistleTier = "avg";
  if ((foulsDelta != null && foulsDelta >= 0.8) || (ftaDelta != null && ftaDelta >= 1.2)) whistleTier = "hot";
  else if ((foulsDelta != null && foulsDelta <= -0.8) || (ftaDelta != null && ftaDelta <= -1.2)) whistleTier = "cold";
  return {
    crew_games: totN,
    ats_z: r2(cAtsZ),
    ou_z: r2(cOuZ),
    expected_fouls: lgF != null && foulsDelta != null ? r1(lgF + foulsDelta) : null,
    expected_fta: lgT != null && ftaDelta != null ? r1(lgT + ftaDelta) : null,
    n_members: members.length,
    avg_home_ats_pct: r3(atsWAvg),
    avg_over_pct: r3(ovWAvg),
    avg_ou_diff: ouDiffVals.length ? r2(ouDiffVals.reduce((a, b) => a + b, 0) / ouDiffVals.length) : null,
    avg_fouls: avgFouls,
    avg_fta: avgFta,
    fouls_delta: foulsDelta,
    fta_delta: ftaDelta,
    avg_home_fta_diff: ftaDiffVals.length ? r2(ftaDiffVals.reduce((a, b) => a + b, 0) / ftaDiffVals.length) : null,
    whistle_tier: whistleTier,
    lean,
    ou_lean: ouLean
  };
}

function runWalkForwardBacktest(completedGames, resultsByGameId) {
  // Strictly chronological expanding window: before each game date d, compute
  // every official's prior stats (strictly < d, zero lookahead).
  const sorted = completedGames.slice().sort((a, b) => a.date.localeCompare(b.date) || a.game_id.localeCompare(b.game_id));
  const priorByRef = {}; // name -> { atsW, atsL, ovW, ovL, ftaSum, ftaN }
  let cumFtaSum = 0, cumFtaN = 0;
  const dates = [...new Set(sorted.map(g => g.date))];

  const buckets = {
    crew_ats_follow: { w: 0, l: 0, p: 0, u: 0 },
    chief_ats_follow: { w: 0, l: 0, p: 0, u: 0 },
    crew_ou_follow: { w: 0, l: 0, p: 0, u: 0 },
    unanimous_ou_follow: { w: 0, l: 0, p: 0, u: 0 },
    whistle_ou_follow: { w: 0, l: 0, p: 0, u: 0 },
    chief_road_dog_fade: { w: 0, l: 0, p: 0, u: 0 },
    leo_ml_tailwind: { w: 0, l: 0, u: 0 },
    leo_ml_neutral: { w: 0, l: 0, u: 0 },
    leo_ml_headwind: { w: 0, l: 0, u: 0 }
  };

  for (const dt of dates) {
    const dayGames = sorted.filter(g => g.date === dt);
    const lgFtaPrior = cumFtaN >= 60 ? cumFtaSum / cumFtaN : null;
    // Evaluate dayGames using ONLY priorByRef (strictly < dt)
    for (const g of dayGames) {
      if (!g.crew || !g.crew.length) continue;
      const chiefSt = priorByRef[g.crew[0]];
      const mems = g.crew.map(nm => priorByRef[nm]).filter(s => s && (s.atsW + s.atsL) >= 20);

      // 1. Crew Chief ATS follow (>=55% home / <=45% away, n>=25)
      if (chiefSt && (chiefSt.atsW + chiefSt.atsL) >= 25 && g.home_spread != null) {
        const hp = chiefSt.atsW / (chiefSt.atsW + chiefSt.atsL);
        const side = hp >= 0.55 ? "home" : hp <= 0.45 ? "away" : null;
        if (side) {
          const d = (g.hs - g.as) + g.home_spread;
          if (d === 0) buckets.chief_ats_follow.p++;
          else if ((side === "home" && d > 0) || (side === "away" && d < 0)) { buckets.chief_ats_follow.w++; buckets.chief_ats_follow.u += 100 / 110; }
          else { buckets.chief_ats_follow.l++; buckets.chief_ats_follow.u -= 1; }
        }
        // Conditional angle: Road-leaning Crew Chief (<=45% Home ATS) on a Home Underdog -> back Road Favorite ATS
        if (hp <= 0.45 && g.home_spread > 0) {
          const d = (g.hs - g.as) + g.home_spread;
          if (d === 0) buckets.chief_road_dog_fade.p++;
          else if (d < 0) { buckets.chief_road_dog_fade.w++; buckets.chief_road_dog_fade.u += 100 / 110; }
          else { buckets.chief_road_dog_fade.l++; buckets.chief_road_dog_fade.u -= 1; }
        }
      }

      // 2. 3-man Crew Average ATS follow (>=54% home / <=46% away, >=2 qualified refs)
      let crewAtsLean = "neutral";
      if (mems.length >= 2) {
        const avgHp = mems.reduce((s, m) => s + m.atsW / (m.atsW + m.atsL), 0) / mems.length;
        if (avgHp >= 0.54) crewAtsLean = "home";
        else if (avgHp <= 0.46) crewAtsLean = "away";
        if (crewAtsLean !== "neutral" && g.home_spread != null) {
          const d = (g.hs - g.as) + g.home_spread;
          if (d === 0) buckets.crew_ats_follow.p++;
          else if ((crewAtsLean === "home" && d > 0) || (crewAtsLean === "away" && d < 0)) { buckets.crew_ats_follow.w++; buckets.crew_ats_follow.u += 100 / 110; }
          else { buckets.crew_ats_follow.l++; buckets.crew_ats_follow.u -= 1; }
        }
      }

      // 3. 3-man Crew O/U follow + Unanimous 3-man O/U Agreement
      const ouMems = g.crew.map(nm => priorByRef[nm]).filter(s => s && (s.ovW + s.ovL) >= 20);
      if (ouMems.length >= 2 && g.total != null) {
        const ovPcts = ouMems.map(m => m.ovW / (m.ovW + m.ovL));
        const avgOv = ovPcts.reduce((a, b) => a + b, 0) / ovPcts.length;
        const side = avgOv >= 0.54 ? "over" : avgOv <= 0.46 ? "under" : null;
        if (side) {
          const tot = g.hs + g.as;
          if (tot === g.total) buckets.crew_ou_follow.p++;
          else if ((side === "over" && tot > g.total) || (side === "under" && tot < g.total)) { buckets.crew_ou_follow.w++; buckets.crew_ou_follow.u += 100 / 110; }
          else { buckets.crew_ou_follow.l++; buckets.crew_ou_follow.u -= 1; }
          if (ouMems.length === 3) {
            const allOver = side === "over" && ovPcts.every(p => p > 0.50);
            const allUnder = side === "under" && ovPcts.every(p => p < 0.50);
            if (allOver || allUnder) {
              if (tot === g.total) buckets.unanimous_ou_follow.p++;
              else if ((side === "over" && tot > g.total) || (side === "under" && tot < g.total)) { buckets.unanimous_ou_follow.w++; buckets.unanimous_ou_follow.u += 100 / 110; }
              else { buckets.unanimous_ou_follow.l++; buckets.unanimous_ou_follow.u -= 1; }
            }
          }
        }
      }

      // 4. Whistle-driven O/U follow (high FTA crew >= lg+1.5 -> Over; low FTA crew <= lg-1.5 -> Under)
      const ftaMems = g.crew.map(nm => priorByRef[nm]).filter(s => s && s.ftaN >= 20);
      if (lgFtaPrior != null && ftaMems.length >= 2 && g.total != null) {
        const avgFta = ftaMems.reduce((s, m) => s + m.ftaSum / m.ftaN, 0) / ftaMems.length;
        const side = avgFta >= lgFtaPrior + 1.5 ? "over" : avgFta <= lgFtaPrior - 1.5 ? "under" : null;
        if (side) {
          const tot = g.hs + g.as;
          if (tot === g.total) buckets.whistle_ou_follow.p++;
          else if ((side === "over" && tot > g.total) || (side === "under" && tot < g.total)) { buckets.whistle_ou_follow.w++; buckets.whistle_ou_follow.u += 100 / 110; }
          else { buckets.whistle_ou_follow.l++; buckets.whistle_ou_follow.u -= 1; }
        }
      }

      // 5. Leo live graded ML picks vs crew ATS lean
      const res = resultsByGameId[g.game_id];
      if (res && res.pick_team && (res.pick_result === "win" || res.pick_result === "loss")) {
        const pickSide = res.pick_team === g.home ? "home" : "away";
        const align = crewAtsLean === "neutral" ? "leo_ml_neutral" : (crewAtsLean === pickSide ? "leo_ml_tailwind" : "leo_ml_headwind");
        if (res.pick_result === "win") { buckets[align].w++; buckets[align].u += Number(res.pick_units) || 0; }
        else { buckets[align].l++; buckets[align].u -= 1; }
      }
    }

    // Now update priorByRef with today's completed games
    for (const g of dayGames) {
      const margin = g.hs - g.as, tot = g.hs + g.as;
      const d = g.home_spread != null ? margin + g.home_spread : null;
      if (g.fta != null) { cumFtaSum += g.fta; cumFtaN++; }
      for (const nm of g.crew || []) {
        const st = priorByRef[nm] || (priorByRef[nm] = { atsW: 0, atsL: 0, ovW: 0, ovL: 0, ftaSum: 0, ftaN: 0 });
        if (d != null) { if (d > 0) st.atsW++; else if (d < 0) st.atsL++; }
        if (g.total != null) { if (tot > g.total) st.ovW++; else if (tot < g.total) st.ovL++; }
        if (g.fta != null) { st.ftaSum += g.fta; st.ftaN++; }
      }
    }
  }

  const fmt = b => {
    const dec = b.w + b.l;
    return {
      record: `${b.w}-${b.l}${b.p ? "-" + b.p : ""}`,
      n: dec,
      pct: dec ? r3(b.w / dec) : null,
      units: r2(b.u)
    };
  };
  return {
    method: "Strictly out-of-sample expanding window (2025-26 to 2026-27): each game evaluated using only prior dates.",
    crew_ats_follow: fmt(buckets.crew_ats_follow),
    chief_ats_follow: fmt(buckets.chief_ats_follow),
    crew_ou_follow: fmt(buckets.crew_ou_follow),
    unanimous_ou_follow: fmt(buckets.unanimous_ou_follow),
    whistle_ou_follow: fmt(buckets.whistle_ou_follow),
    chief_road_dog_fade: fmt(buckets.chief_road_dog_fade),
    leo_ml_by_alignment: {
      tailwind: fmt(buckets.leo_ml_tailwind),
      neutral: fmt(buckets.leo_ml_neutral),
      headwind: fmt(buckets.leo_ml_headwind)
    }
  };
}

async function main() {
  let prev = { espn_cache: {} };
  try { prev = JSON.parse(fs.readFileSync(OUT, "utf8")); } catch (e) {}
  const espnCache = prev.espn_cache || {};

  // 1. Collect all known NBA game IDs + lines from lines-2026.jsonl, lines-2027.jsonl, schedule.json, picks-*.json, results.json
  const lineMap = new Map();
  for (const [k, v] of loadJsonlLines(path.join(NBA_DIR, "lines-2026.jsonl"))) lineMap.set(k, { ...v, season: 2026 });
  for (const [k, v] of loadJsonlLines(path.join(NBA_DIR, "lines-2027.jsonl"))) lineMap.set(k, { ...v, season: 2027 });

  const pickMeta = new Map(); // game_id -> { date, away, home, market, leo }
  const pickByDateMatchup = new Map();
  for (const f of fs.readdirSync(NBA_DIR)) {
    const m = f.match(/^picks-(\d{4}-\d{2}-\d{2})\.json$/);
    if (!m) continue;
    try {
      const doc = JSON.parse(fs.readFileSync(path.join(NBA_DIR, f), "utf8"));
      for (const g of doc.games || []) {
        const gid = String(g.game_id || "");
        const dt = doc.date || m[1];
        const info = {
          date: dt, away: g.away, home: g.home,
          market: g.market || null,
          leo: g.leo || null,
          ensemble: g.ensemble || null
        };
        if (gid) pickMeta.set(gid, info);
        pickByDateMatchup.set(`${dt}|${g.away} @ ${g.home}`, info);
        if (gid && g.market && (g.market.home_spread != null || g.market.total != null)) {
          const prevL = lineMap.get(gid) || { season: 2027 };
          lineMap.set(gid, {
            season: 2027,
            home_spread: g.market.home_spread != null ? num(g.market.home_spread) : prevL.home_spread,
            total: g.market.total != null ? num(g.market.total) : prevL.total,
            home_ml: g.market.home_ml != null ? num(g.market.home_ml) : prevL.home_ml,
            away_ml: g.market.away_ml != null ? num(g.market.away_ml) : prevL.away_ml
          });
        }
      }
    } catch (e) {}
  }

  // Load today's NBA player props for High-Whistle / FT-Volume prop watch callouts
  let propsToday = null;
  try { propsToday = JSON.parse(fs.readFileSync(path.join(NBA_DIR, "props-today.json"), "utf8")); } catch (e) {}

  const schedById = new Map();
  const schedByDateMatchup = new Map();
  try {
    const sched = JSON.parse(fs.readFileSync(path.join(NBA_DIR, "schedule.json"), "utf8"));
    for (const day of sched.days || []) {
      for (const g of day.games || []) {
        const gid = String(g.game_id || "");
        if (!gid) continue;
        const row = { game_id: gid, date: day.date, away: g.away, home: g.home, final: !!g.final, as: g.as, hs: g.hs, tip_utc: g.tip_utc };
        schedById.set(gid, row);
        schedByDateMatchup.set(`${day.date}|${g.away} @ ${g.home}`, row);
      }
    }
  } catch (e) {}

  const resultsByGameId = {};
  try {
    const resDoc = JSON.parse(fs.readFileSync(path.join(NBA_DIR, "results.json"), "utf8"));
    for (const g of resDoc.games || []) resultsByGameId[String(g.game_id)] = g;
  } catch (e) {}

  // Build list of completed game IDs needing ESPN summary backfill (officials + scores + home/away fouls & FTA)
  const targetIds = new Set();
  for (const gid of lineMap.keys()) {
    const sc = schedById.get(gid);
    const pm = pickMeta.get(gid);
    const l = lineMap.get(gid);
    if (l.season === 2026) targetIds.add(gid);
    else if ((sc && sc.final) || resultsByGameId[gid] || (pm && pm.date <= nyToday())) targetIds.add(gid);
  }
  for (const [gid, sc] of schedById) {
    if (sc.final) targetIds.add(gid);
  }

  // Re-fetch any cached game missing home_fta / home_fouls split (one-time fast parallel backfill)
  const needFetch = [...targetIds].filter(gid => !espnCache[gid] || !espnCache[gid].completed || espnCache[gid].home_fta === undefined);
  console.log(`NBA referees: ${targetIds.size} target games, ${needFetch.length} to fetch from ESPN...`);
  let fetched = 0, failed = 0;
  const CONC = 45;
  for (let i = 0; i < needFetch.length; i += CONC) {
    const batch = needFetch.slice(i, i + CONC);
    await Promise.all(batch.map(async gid => {
      try {
        const d = await fetchJson(`https://site.api.espn.com/apis/site/v2/sports/basketball/nba/summary?event=${gid}`, 9000);
        const comp = (d.header && d.header.competitions && d.header.competitions[0]) || {};
        const st = (comp.status && comp.status.type) || {};
        const comps = comp.competitors || [];
        const home = comps.find(x => x.homeAway === "home");
        const away = comps.find(x => x.homeAway === "away");
        const offs = ((d.gameInfo && d.gameInfo.officials) || [])
          .slice()
          .sort((a, b) => (a.order || 99) - (b.order || 99))
          .map(o => normalizeRef(o.fullName || o.displayName || ""))
          .filter(Boolean);
        const dtIso = comp.date || (d.header && d.header.date) || "";
        const date = dtIso ? new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(dtIso)) : "";
        const teamsBox = (d.boxscore && d.boxscore.teams) || [];
        const foulsSp = parseBoxTeamSplit(teamsBox, "fouls");
        const ftaSp = parseBoxTeamSplit(teamsBox, "freeThrowsMade-freeThrowsAttempted");
        const season = Number((d.header && d.header.season && d.header.season.year) || (date >= "2026-09-01" ? 2027 : 2026));
        const completed = !!st.completed || st.state === "post";
        if (completed && home && away && offs.length) {
          espnCache[gid] = {
            date,
            season,
            away: toLeoAbbr(away.team && away.team.abbreviation),
            home: toLeoAbbr(home.team && home.team.abbreviation),
            as: Number(away.score),
            hs: Number(home.score),
            crew: offs,
            fouls: foulsSp.total,
            home_fouls: foulsSp.home,
            away_fouls: foulsSp.away,
            fta: ftaSp.total,
            home_fta: ftaSp.home,
            away_fta: ftaSp.away,
            completed: true
          };
          fetched++;
        }
      } catch (e) { failed++; }
    }));
  }
  console.log(`ESPN backfill complete: +${fetched} cached (${failed} skipped/upcoming), total cached=${Object.keys(espnCache).length}`);

  // 2. Build unified completed games list (2025-26 & 2026-27)
  const completedGames = [];
  for (const [gid, c] of Object.entries(espnCache)) {
    if (!c || !c.completed || !c.crew || !c.crew.length || !Number.isFinite(c.hs) || !Number.isFinite(c.as)) continue;
    const l = lineMap.get(gid) || {};
    const res = resultsByGameId[gid];
    const home_spread = l.home_spread != null ? l.home_spread : (res && res.mkt_home_spread != null ? num(res.mkt_home_spread) : null);
    completedGames.push({
      game_id: gid,
      date: c.date,
      season: c.season || (c.date >= "2026-09-01" ? 2027 : 2026),
      away: c.away,
      home: c.home,
      as: c.as,
      hs: c.hs,
      crew: c.crew,
      crew_chief: c.crew[0],
      fouls: c.fouls != null ? c.fouls : null,
      home_fouls: c.home_fouls != null ? c.home_fouls : null,
      away_fouls: c.away_fouls != null ? c.away_fouls : null,
      fta: c.fta != null ? c.fta : null,
      home_fta: c.home_fta != null ? c.home_fta : null,
      away_fta: c.away_fta != null ? c.away_fta : null,
      home_spread,
      total: l.total != null ? l.total : null,
      home_ml: l.home_ml != null ? l.home_ml : null,
      away_ml: l.away_ml != null ? l.away_ml : null
    });
  }
  completedGames.sort((a, b) => a.date.localeCompare(b.date) || a.game_id.localeCompare(b.game_id));

  // Compute true game-level league averages
  const lgFoulGs = completedGames.filter(g => g.fouls != null);
  const lgFtaGs = completedGames.filter(g => g.fta != null);
  const lgHFDGs = completedGames.filter(g => g.home_fouls != null && g.away_fouls != null);
  const lgHFTDGs = completedGames.filter(g => g.home_fta != null && g.away_fta != null);
  const leagueAvg = {
    avg_total_pts: completedGames.length ? r1(completedGames.reduce((s, g) => s + g.hs + g.as, 0) / completedGames.length) : null,
    avg_fouls: lgFoulGs.length ? r1(lgFoulGs.reduce((s, g) => s + g.fouls, 0) / lgFoulGs.length) : null,
    avg_fta: lgFtaGs.length ? r1(lgFtaGs.reduce((s, g) => s + g.fta, 0) / lgFtaGs.length) : null,
    avg_home_foul_diff: lgHFDGs.length ? r2(lgHFDGs.reduce((s, g) => s + (g.home_fouls - g.away_fouls), 0) / lgHFDGs.length) : null,
    avg_home_fta_diff: lgHFTDGs.length ? r2(lgHFTDGs.reduce((s, g) => s + (g.home_fta - g.away_fta), 0) / lgHFTDGs.length) : null
  };

  // 3. Aggregate per-official stats (overall + crew_chief + last10 + by_season + team_splits)
  const byRef = {};
  const byRefChief = {};
  const byRefSeason = {};
  const recentByRef = {};
  const byRefTeam = {}; // ref -> team -> { n, w, l, atsW, atsL, ouW, ouL, ftaDiffSum, ftaDiffN }
  for (const g of completedGames) {
    const margin = g.hs - g.as;
    const tot = g.hs + g.as;
    const atsDiff = g.home_spread != null ? margin + g.home_spread : null;
    const atsRes = atsDiff == null ? null : (atsDiff > 0 ? "H" : atsDiff < 0 ? "A" : "P");
    const ouRes = g.total == null ? null : (tot > g.total ? "O" : tot < g.total ? "U" : "P");
    for (let idx = 0; idx < g.crew.length; idx++) {
      const nm = g.crew[idx];
      (byRef[nm] = byRef[nm] || []).push(g);
      if (idx === 0) (byRefChief[nm] = byRefChief[nm] || []).push(g);
      byRefSeason[nm] = byRefSeason[nm] || {};
      (byRefSeason[nm][g.season] = byRefSeason[nm][g.season] || []).push(g);
      (recentByRef[nm] = recentByRef[nm] || []).push({
        game_id: g.game_id, date: g.date, season: g.season, away: g.away, home: g.home,
        as: g.as, hs: g.hs, role: idx === 0 ? "Crew Chief" : "Official",
        home_spread: g.home_spread, total: g.total, ats_res: atsRes, ou_res: ouRes,
        fouls: g.fouls, home_fouls: g.home_fouls, away_fouls: g.away_fouls,
        fta: g.fta, home_fta: g.home_fta, away_fta: g.away_fta
      });
      // Team-level splits (for Team x Ref lookup and profile team table)
      byRefTeam[nm] = byRefTeam[nm] || {};
      for (const [tm, isHome] of [[g.home, true], [g.away, false]]) {
        const ts = byRefTeam[nm][tm] || (byRefTeam[nm][tm] = { n: 0, su_w: 0, su_l: 0, ats_w: 0, ats_l: 0, ou_w: 0, ou_l: 0, fta_diff_sum: 0, fta_diff_n: 0 });
        ts.n++;
        const won = isHome ? margin > 0 : margin < 0;
        if (won) ts.su_w++; else ts.su_l++;
        if (atsRes === "H") { if (isHome) ts.ats_w++; else ts.ats_l++; }
        else if (atsRes === "A") { if (!isHome) ts.ats_w++; else ts.ats_l++; }
        if (ouRes === "O") ts.ou_w++;
        else if (ouRes === "U") ts.ou_l++;
        if (g.home_fta != null && g.away_fta != null) {
          ts.fta_diff_sum += isHome ? (g.home_fta - g.away_fta) : (g.away_fta - g.home_fta);
          ts.fta_diff_n++;
        }
      }
    }
  }

  const referees = {};
  const flatSummary = {};
  for (const [nm, list] of Object.entries(byRef)) {
    const overall = summarize(list);
    flatSummary[nm] = overall;
    const chief = byRefChief[nm] && byRefChief[nm].length ? summarize(byRefChief[nm]) : null;
    const last10 = list.length >= 5 ? summarize(list.slice(-10)) : null;
    const seasons = {};
    for (const [yr, sl] of Object.entries(byRefSeason[nm] || {})) seasons[yr] = summarize(sl);
    const recent = (recentByRef[nm] || []).slice(-25).reverse();
    const teamSplits = {};
    for (const [tm, ts] of Object.entries(byRefTeam[nm] || {})) {
      if (ts.n < 2) continue;
      const dec = ts.ats_w + ts.ats_l;
      const ouDec = ts.ou_w + ts.ou_l;
      teamSplits[tm] = {
        n: ts.n,
        su: `${ts.su_w}-${ts.su_l}`,
        ats: `${ts.ats_w}-${ts.ats_l}`,
        ats_w: ts.ats_w, ats_l: ts.ats_l,
        ats_pct: dec ? r3(ts.ats_w / dec) : null,
        ou: `${ts.ou_w}-${ts.ou_l}`,
        over_pct: ouDec ? r3(ts.ou_w / ouDec) : null,
        fta_diff: ts.fta_diff_n ? r1(ts.fta_diff_sum / ts.fta_diff_n) : null
      };
    }
    referees[nm] = { overall, crew_chief: chief, last10, by_season: seasons, team_splits: teamSplits, recent_games: recent };
  }

  // Compute percentile ranks (0..100) among qualified officials (>= 20 games) for fouls, FTA, pts, home_fta_diff
  const qualRefs = Object.entries(referees).filter(([, d]) => (d.overall.n || 0) >= 20);
  const pctile = (val, sortedAsc) => {
    if (val == null || !sortedAsc.length) return null;
    let lo = 0;
    for (const x of sortedAsc) if (x < val) lo++;
    return Math.round((lo / Math.max(1, sortedAsc.length - 1)) * 100);
  };
  const foulArr = qualRefs.map(([, d]) => d.overall.avg_fouls).filter(v => v != null).sort((a, b) => a - b);
  const ftaArr = qualRefs.map(([, d]) => d.overall.avg_fta).filter(v => v != null).sort((a, b) => a - b);
  const ptsArr = qualRefs.map(([, d]) => d.overall.avg_total_pts).filter(v => v != null).sort((a, b) => a - b);
  const hftArr = qualRefs.map(([, d]) => d.overall.avg_home_fta_diff).filter(v => v != null).sort((a, b) => a - b);
  for (const [, d] of Object.entries(referees)) {
    const o = d.overall;
    o.fouls_delta_raw = o.avg_fouls != null && leagueAvg.avg_fouls != null ? r1(o.avg_fouls - leagueAvg.avg_fouls) : null;
    o.fta_delta_raw = o.avg_fta != null && leagueAvg.avg_fta != null ? r1(o.avg_fta - leagueAvg.avg_fta) : null;
    o.fouls_delta = o.fouls_delta_raw != null ? r1(shrink(o.avg_fouls - leagueAvg.avg_fouls, o.n)) : null;
    o.fta_delta = o.fta_delta_raw != null ? r1(shrink(o.avg_fta - leagueAvg.avg_fta, o.n)) : null;
    o.fouls_pctile = pctile(o.avg_fouls, foulArr);
    o.fta_pctile = pctile(o.avg_fta, ftaArr);
    o.pts_pctile = pctile(o.avg_total_pts, ptsArr);
    o.home_fta_diff_pctile = pctile(o.avg_home_fta_diff, hftArr);
    o.whistle_tier = (o.fouls_delta != null && o.fouls_delta >= 0.8) || (o.fta_delta != null && o.fta_delta >= 1.2)
      ? "hot"
      : ((o.fouls_delta != null && o.fouls_delta <= -0.8) || (o.fta_delta != null && o.fta_delta <= -1.2) ? "cold" : "avg");
  }

  // Helper to enrich a slate game entry with market lines, Leo projection, alignment, chief team splits & prop spotlight
  function enrichSlateEntry(entry) {
    const pm = (entry.game_id && pickMeta.get(entry.game_id)) || pickByDateMatchup.get(`${entry.date}|${entry.matchup}`) || null;
    const mkt = pm && pm.market ? pm.market : (entry.game_id ? lineMap.get(entry.game_id) : null);
    const leo = pm && pm.leo ? pm.leo : null;
    const chiefRec = referees[entry.crew_chief];
    const awayChief = chiefRec && chiefRec.team_splits ? chiefRec.team_splits[entry.away] || null : null;
    const homeChief = chiefRec && chiefRec.team_splits ? chiefRec.team_splits[entry.home] || null : null;
    let alignment = null;
    if (leo && leo.p_home != null) {
      const leoSide = leo.p_home >= 0.5 ? "home" : "away";
      const leoTeam = leoSide === "home" ? entry.home : entry.away;
      const leoProb = leoSide === "home" ? leo.p_home : (1 - leo.p_home);
      const refLean = entry.lean !== "neutral" ? entry.lean : (entry.chief_stats && entry.chief_stats.lean !== "neutral" ? entry.chief_stats.lean : "neutral");
      const status = refLean === "neutral" ? "neutral" : (refLean === leoSide ? "tailwind" : "headwind");
      alignment = { leo_team: leoTeam, leo_side: leoSide, leo_prob: r3(leoProb), status, basis: entry.lean !== "neutral" ? "crew" : (refLean !== "neutral" ? "chief" : "none") };
    }
    // Top projected scorers in this game (from props-today.json) for High-Whistle / Over prop watch
    let propWatch = [];
    if (propsToday && Array.isArray(propsToday.players)) {
      propWatch = propsToday.players
        .filter(p => (p.team === entry.away || p.team === entry.home) && p.markets && p.markets.pts && p.markets.pts.proj != null)
        .sort((a, b) => (b.markets.pts.proj || 0) - (a.markets.pts.proj || 0))
        .slice(0, 3)
        .map(p => ({ player: p.player, team: p.team, pts_proj: r1(p.markets.pts.proj), pts_line: p.markets.pts.line ?? null }));
    }
    const crewMembers = (entry.crew || []).map((nm, i) => {
      const st = flatSummary[nm] || null;
      return {
        name: nm,
        role: i === 0 ? "CC" : "Ref",
        n: st ? st.n : 0,
        home_ats: st ? st.home_ats : "—",
        home_ats_pct: st ? st.home_ats_pct : null,
        over_under: st ? st.over_under : "—",
        over_pct: st ? st.over_pct : null,
        avg_fouls: st ? st.avg_fouls : null,
        avg_fta: st ? st.avg_fta : null,
        avg_home_fta_diff: st ? st.avg_home_fta_diff : null,
        lean: st ? st.lean : "neutral",
        ou_lean: st ? st.ou_lean : "neutral"
      };
    });
    return {
      ...entry,
      market: mkt ? {
        home_spread: mkt.home_spread ?? null,
        total: mkt.total ?? null,
        home_ml: mkt.home_ml ?? null,
        away_ml: mkt.away_ml ?? null
      } : null,
      alignment,
      chief_team_splits: { away: awayChief, home: homeChief },
      crew_members: crewMembers,
      prop_watch: propWatch
    };
  }

  // 4. Fetch today's official NBA assignments (9 AM ET daily)
  const liveAssign = await fetchOfficialNbaAssignments();
  const assignDate = liveAssign.date || nyToday();
  const todayAssignments = [];
  const gamesMap = {};

  // Populate gamesMap for all 2026-27 completed games first
  for (const g of completedGames) {
    if (g.season !== 2027) continue;
    const cs = crewStats(g.crew, flatSummary, leagueAvg);
    gamesMap[g.game_id] = {
      date: g.date,
      matchup: `${g.away} @ ${g.home}`,
      away: g.away,
      home: g.home,
      crew_chief: g.crew_chief,
      crew: g.crew,
      source: "espn_boxscore",
      chief_stats: flatSummary[g.crew_chief] || null,
      crew_stats: cs,
      lean: cs ? cs.lean : "neutral",
      ou_lean: cs ? cs.ou_lean : "neutral"
    };
  }

  // Attach/override with official.nba.com live pre-game assignments
  const ydDt = new Date(Date.now() - 864e5);
  const nyYesterday = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(ydDt);
  for (const a of liveAssign.games) {
    const sc = schedByDateMatchup.get(`${assignDate}|${a.matchup}`)
      || schedByDateMatchup.get(`${nyToday()}|${a.matchup}`)
      || schedByDateMatchup.get(`${nyYesterday}|${a.matchup}`)
      || null;
    const cs = crewStats(a.crew, flatSummary, leagueAvg);
    const entry = enrichSlateEntry({
      game_id: sc ? sc.game_id : null,
      date: sc ? sc.date : assignDate,
      matchup: a.matchup,
      away: a.away,
      home: a.home,
      crew_chief: a.crew_chief,
      crew: a.crew,
      source: "official_nba",
      chief_stats: flatSummary[a.crew_chief] || null,
      crew_stats: cs,
      lean: cs ? cs.lean : "neutral",
      ou_lean: cs ? cs.ou_lean : "neutral"
    });
    todayAssignments.push(entry);
    if (entry.game_id) gamesMap[entry.game_id] = entry;
  }

  let todayDateFinal = (todayAssignments[0] && todayAssignments[0].date) || assignDate;
  let todaySource = "official.nba.com";
  if (!todayAssignments.length) {
    const latestDate = Object.values(gamesMap).reduce((m, g) => (g.date && g.date > m ? g.date : m), "");
    if (latestDate) {
      todayDateFinal = latestDate;
      todaySource = "espn_latest_slate";
      for (const [gid, g] of Object.entries(gamesMap)) {
        if (g.date === latestDate) todayAssignments.push(enrichSlateEntry({ game_id: gid, ...g }));
      }
    }
  }

  // 5. Run strict expanding-window walk-forward backtest
  const backtest = runWalkForwardBacktest(completedGames, resultsByGameId);

  const outDoc = {
    updated_at: new Date().toISOString(),
    seasons: "2025-26 to 2026-27",
    total_games_analyzed: completedGames.length,
    total_officials: Object.keys(referees).length,
    league_avg: leagueAvg,
    rule_thresholds: {
      min_games: MIN_GAMES,
      home_ats_lean: HOME_LEAN_PCT,
      away_ats_lean: AWAY_LEAN_PCT,
      over_lean: OVER_LEAN_PCT,
      under_lean: UNDER_LEAN_PCT,
      lean_z: LEAN_Z,
      crew_min_games: CREW_MIN_GAMES,
      whistle_shrink_k: SHRINK_K,
      crew_home_lean: 0.54,
      crew_away_lean: 0.46
    },
    backtest,
    today: {
      date: todayDateFinal,
      source: todaySource,
      count: todayAssignments.length,
      games: todayAssignments
    },
    referees,
    games: gamesMap,
    espn_cache: espnCache
  };

  fs.writeFileSync(OUT, JSON.stringify(outDoc, null, 1));
  console.log(`Wrote ${OUT}: ${completedGames.length} games, ${Object.keys(referees).length} officials, ${todayAssignments.length} today assignments (${assignDate})`);
  console.log("League avg:", JSON.stringify(leagueAvg));
  console.log("Walk-forward backtest:", JSON.stringify(backtest, null, 2));
}

main().catch(e => { console.error(e); process.exit(1); });
